import { ObjectId, type Db } from "mongodb";
import {
  BUILD_PLAN_PATH,
  buildPlanSchema,
  flattenPlan,
  generateBuildPlanSchema,
  updateStepProgressSchema,
  type BuildPlan,
  type StepProgress,
  type StepStatus,
} from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { createTaskRecord, getQueue, updateTaskProgress } from "../../queues/index.js";
import { HttpError, badRequest, notFound } from "../../utils/index.js";
import { AuthService } from "../auth/auth.service.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { FilesService } from "../files/files.service.js";
import { ProjectRepository } from "../projects/project.repository.js";
import { ProjectService } from "../projects/project.service.js";
import { ResearchService } from "../research/research.service.js";
import { UploadRepository } from "../uploads/upload.repository.js";
import { chatForValid, zodProblem } from "../../ai/structured.js";
import { BUILD_PLAN_SHAPE, buildPlanSystemPrompt } from "./build.prompt.js";

interface ProgressDoc {
  _id: ObjectId;
  projectId: ObjectId;
  stepId: string;
  status: StepStatus;
  note: string | null;
  evidenceAssetIds: string[];
  checklistDone: number[];
  safetyAcknowledgedAt: Date | null;
  completedAt: Date | null;
  updatedAt: Date;
  updatedBy: ObjectId;
}

const toProgress = (d: ProgressDoc): StepProgress => ({
  stepId: d.stepId,
  status: d.status,
  note: d.note,
  evidenceAssetIds: d.evidenceAssetIds,
  checklistDone: d.checklistDone,
  safetyAcknowledgedAt: d.safetyAcknowledgedAt?.toISOString() ?? null,
  completedAt: d.completedAt?.toISOString() ?? null,
  updatedAt: d.updatedAt.toISOString(),
});

export interface BuildState {
  plan: BuildPlan | null;
  /** Why the plan file can't be used (invalid JSON or format), if it exists but is broken. */
  planProblem: string | null;
  planRevision: number | null;
  progress: StepProgress[];
  /** Progress saved for steps that are no longer in the plan. */
  orphaned: number;
}

const clip = (s: string | null | undefined, n: number) => (!s ? "" : s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * Build studio: a plan (a project file) plus the builder's progress. Progress
 * is only ever set by a person. Steps that need a safety acknowledgement can't
 * be started or finished without one, enforced here, not just in the UI.
 */
export class BuildService {
  private projects: ProjectService;
  private files: FilesService;
  private uploads: UploadRepository;
  constructor(private db: Db, private injected?: import("../../ai/registry.js").AiRegistry) {
    this.projects = new ProjectService(db);
    this.files = new FilesService(db);
    this.uploads = new UploadRepository(db);
  }

  private col() {
    return this.db.collection<ProgressDoc>(COLLECTIONS.buildProgress);
  }

  /** The plan from build/plan.json, validated. */
  async readPlan(projectId: ObjectId): Promise<{ plan: BuildPlan | null; problem: string | null; revision: number | null }> {
    const f = await this.files.readByPath(projectId, BUILD_PLAN_PATH);
    if (!f) return { plan: null, problem: null, revision: null };
    let raw: unknown;
    try {
      raw = JSON.parse(f.content);
    } catch {
      return { plan: null, problem: "build/plan.json isn't valid JSON", revision: f.revision };
    }
    const r = buildPlanSchema.safeParse(raw);
    if (!r.success) {
      return { plan: null, problem: r.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "plan"}: ${i.message}`).join("; "), revision: f.revision };
    }
    return { plan: r.data, problem: null, revision: f.revision };
  }

  async state(projectId: string, userId: string): Promise<BuildState> {
    const p = await this.projects.assertReadable(projectId, userId);
    return this.stateFor(p._id);
  }

  async stateFor(projectId: ObjectId): Promise<BuildState> {
    const { plan, problem, revision } = await this.readPlan(projectId);
    const docs = await this.col().find({ projectId }).toArray();
    const ids = new Set(plan ? flattenPlan(plan).map((x) => x.step.id) : []);
    const progress = docs.filter((d) => ids.has(d.stepId)).map(toProgress);
    return { plan, planProblem: problem, planRevision: revision, progress, orphaned: docs.length - progress.length };
  }

  async update(projectId: string, stepId: string, userId: string, input: unknown): Promise<StepProgress> {
    const p = await this.projects.assertWritable(projectId, userId);
    const body = updateStepProgressSchema.parse(input);
    const { plan, problem } = await this.readPlan(p._id);
    if (!plan) throw new HttpError(409, "NO_PLAN", problem ?? "There is no build plan yet");
    const found = flattenPlan(plan).find((x) => x.step.id === stepId);
    if (!found) throw notFound("That step isn't in the build plan");
    const { step } = found;

    const cur = await this.col().findOne({ projectId: p._id, stepId });
    const now = new Date();
    const ackAt = body.acknowledgeSafety === undefined ? cur?.safetyAcknowledgedAt ?? null : body.acknowledgeSafety ? cur?.safetyAcknowledgedAt ?? now : null;
    const status = body.status ?? cur?.status ?? "todo";

    // Dangerous work: the builder must have acknowledged the warning before starting or finishing.
    if (step.safety.requiresAck && (status === "doing" || status === "done") && !ackAt) {
      throw new HttpError(409, "SAFETY_ACK_REQUIRED", `Read and acknowledge the safety note before starting this step: ${step.safety.note || "this step involves a hazard."}`);
    }

    // Write only the fields this request changes: saving a note and changing the
    // status can arrive at the same time, and must not overwrite each other.
    const set: Partial<ProgressDoc> = { updatedAt: now, updatedBy: new ObjectId(userId) };
    if (body.status !== undefined) {
      set.status = status;
      set.completedAt = status === "done" ? cur?.completedAt ?? now : null;
    }
    if (body.acknowledgeSafety !== undefined) set.safetyAcknowledgedAt = ackAt;
    if (body.note !== undefined) set.note = body.note?.trim() || null;
    if (body.evidenceAssetIds) {
      const unique = [...new Set(body.evidenceAssetIds)];
      const valid = unique.filter((id) => ObjectId.isValid(id));
      const found = valid.length ? await this.uploads.findMany(p._id, valid.map((id) => new ObjectId(id))) : [];
      if (found.length !== unique.length) throw badRequest("One or more evidence files weren't found in this project");
      set.evidenceAssetIds = unique;
    }
    if (body.checklistDone) set.checklistDone = [...new Set(body.checklistDone)].filter((i) => i < step.checklist.length).sort((a, b) => a - b);
    // Defaults for a record's first write; fields set above must not also appear here.
    const defaults: Partial<ProgressDoc> = { status: "todo", note: null, evidenceAssetIds: [], checklistDone: [], safetyAcknowledgedAt: null, completedAt: null };
    for (const k of Object.keys(set)) delete (defaults as Record<string, unknown>)[k];
    const doc = await this.col().findOneAndUpdate(
      { projectId: p._id, stepId },
      { $set: set, $setOnInsert: { _id: new ObjectId(), projectId: p._id, stepId, ...defaults } },
      { upsert: true, returnDocument: "after" },
    );
    if (cur?.status !== status && (status === "done" || status === "blocked")) {
      await this.projects.recordEvent(p._id, status === "done" ? "build_step_done" : "build_step_blocked", `${status === "done" ? "Done" : "Blocked"}: ${step.title}`, userId, { stepId });
    }
    return toProgress(doc!);
  }

  // ---------------------------------------------------------------------------
  // Plan generation (agent)
  // ---------------------------------------------------------------------------

  async queuePlan(projectId: string, userId: string, input: unknown): Promise<{ taskId: string }> {
    await this.projects.assertWritable(projectId, userId);
    const body = generateBuildPlanSchema.parse(input ?? {});
    const registry = this.injected ?? (await new CredentialsService(this.db).registryFor(userId));
    if (!registry.anyAvailable()) {
      throw new HttpError(503, "AI_UNAVAILABLE", "No AI provider is configured. Add a key in Settings, or write build/plan.json yourself.");
    }
    const taskId = await createTaskRecord({ projectId, userId, taskType: "build-planning" });
    await getQueue("build-planning").add("build-planning", { projectId, userId, taskId, instruction: body.instruction },
      { jobId: taskId, attempts: 1, removeOnComplete: 100, removeOnFail: 500 });
    await updateTaskProgress(taskId, { status: "pending", message: "Queued: plan the build" });
    return { taskId };
  }

  /** Worker handler. */
  async runPlan(job: { projectId: string; userId: string; taskId: string; instruction?: string }): Promise<string> {
    const project = await new ProjectRepository(this.db).findById(job.projectId);
    if (!project) throw new HttpError(404, "NOT_FOUND", "Project not found");
    const registry = this.injected ?? (await new CredentialsService(this.db).registryFor(job.userId));
    await updateTaskProgress(job.taskId, { status: "active", progress: 10, message: "Reading the project's spec, circuit and parts" });

    const all = await this.files.listInternal(project._id);
    const read = (p: string) => all.find((f) => f.path === p)?.content ?? null;
    const user = await new AuthService(this.db).getProfile(job.userId);
    const research = await new ResearchService(this.db).getLatest(job.projectId);
    const state = await this.stateFor(project._id);

    const summarise = <T,>(path: string, fn: (j: T) => string): string => {
      const c = read(path);
      if (!c) return "";
      try {
        return fn(JSON.parse(c) as T);
      } catch {
        return `(${path} couldn't be read)`;
      }
    };
    const parts = summarise<{ items?: { name: string; quantity: number; specs?: string; owned?: boolean }[] }>("bom/price-list.json", (j) =>
      (j.items ?? []).map((i) => `- ${i.name} ×${i.quantity}${i.owned ? " (owned)" : ""}${i.specs ? `: ${clip(i.specs, 100)}` : ""}`).join("\n"));
    const circuit = summarise<{ components?: { id: string; label: string; type: string }[]; nets?: { name: string; kind: string; connections: { component: string; pin: string }[] }[] }>("hardware/circuit.json", (j) =>
      [
        ...(j.components ?? []).map((c) => `- ${c.id}: ${c.label} (${c.type})`),
        ...(j.nets ?? []).map((n) => `  net "${n.name}" [${n.kind}]: ${n.connections.map((c) => `${c.component}.${c.pin}`).join(" – ")}`),
      ].join("\n"));
    const firmware = summarise<{ hardware?: { name: string; mcu: string }; toolchain?: { kind: string }; flashing?: { method: string; steps: string[] } }>("firmware/build.json", (j) =>
      `Hardware: ${j.hardware?.name} (${j.hardware?.mcu}); toolchain: ${j.toolchain?.kind}\nFlashing: ${j.flashing?.method ?? ""}\n${(j.flashing?.steps ?? []).map((s, i) => `${i + 1}. ${s}`).join("\n")}`);
    const existing = state.plan
      ? flattenPlan(state.plan).map(({ step }) => `- ${step.id}: ${step.title} [${state.progress.find((p) => p.stepId === step.id)?.status ?? "todo"}]`).join("\n")
      : "";

    const context = `Project: ${project.title}
Type: ${project.type}
Brief: ${clip(project.description, 1500)}
Declared hazards: ${project.safetyHazards.length ? project.safetyHazards.join(", ") : "none declared (still assess the parts yourself)"}
Builder: ${user.experienceLevel ?? "beginner"}, explanation level ${user.explanationLevel ?? "detailed"}
${research?.proposedApproach ? `Approach: ${clip(research.proposedApproach, 800)}` : ""}

## Spec (README.md)
${clip(read("README.md"), 6000) || "(none yet)"}

## Parts list
${parts || "(none yet)"}

## Circuit
${clip(circuit, 5000) || "(none yet)"}

## Firmware
${firmware || "(none yet)"}

${read("docs/test-plan.md") ? `## Test plan\n${clip(read("docs/test-plan.md"), 2500)}` : ""}

${existing ? `## Existing plan (keep ids of unchanged steps; status in brackets)\n${existing}` : "No plan exists yet."}
${job.instruction ? `\nThe builder adds: ${job.instruction}` : ""}

Return JSON of this shape:
${BUILD_PLAN_SHAPE}`;

    const { value: plan, model } = await chatForValid<BuildPlan>({
      registry,
      messages: [
        { role: "system", content: buildPlanSystemPrompt },
        { role: "user", content: context },
      ],
      taskId: job.taskId,
      progress: (attempt) => ({ progress: attempt === 1 ? 30 : 70, message: attempt === 1 ? "Planning stages and steps" : "Fixing problems in the plan" }),
      accept: (out) => {
        const r = buildPlanSchema.safeParse({ format: "meknovia.build-plan/1", stages: out.stages ?? [], notes: typeof out.notes === "string" ? out.notes : "" });
        if (!r.success) return { ok: false, problem: zodProblem(r.error.issues) };
        return r.data.stages.length ? { ok: true, value: r.data } : { ok: false, problem: "The plan has no stages" };
      },
      correction: (problem) => `The plan is invalid: ${problem}. Return the corrected JSON object.`,
      invalid: { code: "PLAN_INVALID", message: (problem) => `The model couldn't produce a valid plan: ${problem}` },
      maxTokens: 14_000,
      timeoutMs: 240_000,
    });
    await this.files.writeAsAgent({ projectId: project._id, path: BUILD_PLAN_PATH, content: `${JSON.stringify(plan, null, 2)}\n`, taskId: job.taskId, message: `Build plan by ${model}` });
    const steps = flattenPlan(plan).length;
    const message = `Planned ${plan.stages.length} stages, ${steps} steps`;
    await updateTaskProgress(job.taskId, { status: "completed", progress: 100, message });
    await this.projects.recordEvent(project._id, "build_planned", message, job.userId);
    return message;
  }

  // ---------------------------------------------------------------------------
  // Summaries for the assistant and the export
  // ---------------------------------------------------------------------------

  /** Compact status for the assistant: where the builder is and what they've said. */
  async contextFor(projectId: ObjectId): Promise<string | null> {
    const s = await this.stateFor(projectId);
    if (!s.plan) return null;
    const flat = flattenPlan(s.plan);
    const by = new Map(s.progress.map((p) => [p.stepId, p]));
    const done = flat.filter((x) => by.get(x.step.id)?.status === "done").length;
    const current = flat.find((x) => by.get(x.step.id)?.status === "doing") ?? flat.find((x) => !["done", "skipped"].includes(by.get(x.step.id)?.status ?? "todo"));
    const lines = [`Build progress: ${done} of ${flat.length} steps done.`];
    const blocked = flat.filter((x) => by.get(x.step.id)?.status === "blocked");
    if (blocked.length) lines.push(`Blocked: ${blocked.map((x) => x.step.title).join("; ")}`);
    if (current) {
      const pr = by.get(current.step.id);
      const st = current.step;
      lines.push(
        `Current step (${pr?.status ?? "todo"}) in stage "${current.stage.title}": ${st.title}`,
        `Instructions: ${clip(st.instructions, 1200)}`,
        st.expectedResult ? `Expected result: ${clip(st.expectedResult, 300)}` : "",
        st.checklist.length ? `Checklist: ${st.checklist.map((c, i) => `${pr?.checklistDone.includes(i) ? "[x]" : "[ ]"} ${c}`).join(" ")}` : "",
        st.safety.level !== "none" ? `Safety (${st.safety.level}): ${clip(st.safety.note, 400)}` : "",
        pr?.note ? `Builder's note: ${clip(pr.note, 400)}` : "",
      );
    }
    return lines.filter(Boolean).join("\n");
  }

  /** Markdown table of progress for the exported dossier. */
  async exportSection(projectId: ObjectId, assetNames: Map<string, string>): Promise<string[]> {
    const s = await this.stateFor(projectId);
    if (!s.plan) return [];
    const by = new Map(s.progress.map((p) => [p.stepId, p]));
    const rows = flattenPlan(s.plan).map(({ stage, step }) => {
      const p = by.get(step.id);
      const ev = (p?.evidenceAssetIds ?? []).map((id) => assetNames.get(id)).filter(Boolean).join(", ");
      return `| ${stage.title} | ${step.title.replace(/\|/g, "/")} | ${p?.status ?? "todo"} | ${p?.completedAt?.slice(0, 10) ?? ""} | ${ev} | ${step.safety.level !== "none" ? `${step.safety.level}${p?.safetyAcknowledgedAt ? ", acknowledged" : ""}` : ""} |`;
    });
    return ["## Build progress", "", "Set by the builder. Nothing here is marked automatically.", "", "| Stage | Step | Status | Done | Evidence | Safety |", "|---|---|---|---|---|---|", ...rows, ""];
  }
}
