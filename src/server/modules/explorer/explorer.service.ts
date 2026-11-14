import { ObjectId, type Db } from "mongodb";
import { MODULES_FORMAT, MODULES_PROPOSAL_PATH, analyzeBoardSchema, moduleModelSchema, type ModuleModel } from "@meknovia/shared";
import { AiProviderError } from "../../ai/types.js";
import { AiUnavailableError, type AiRegistry } from "../../ai/registry.js";
import { createTaskRecord, getQueue, updateTaskProgress } from "../../queues/index.js";
import { HttpError, badRequest } from "../../utils/index.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { FilesService } from "../files/files.service.js";
import { ProjectRepository } from "../projects/project.repository.js";
import { ProjectService } from "../projects/project.service.js";
import { parseJsonObject } from "../research/research.service.js";
import { UploadRepository } from "../uploads/upload.repository.js";
import { UploadService } from "../uploads/upload.service.js";
import { EXPLORER_SHAPE, EXPLORER_SYSTEM_PROMPT } from "./explorer.prompt.js";

const MAX_BYTES = 15 * 1024 * 1024;

/**
 * Whatever the model returned, make it into something an agent is allowed to
 * claim: it can't have measured anything, can't say a module works or is
 * broken, and can only point at photos it was actually given.
 */
export function sanitizeAgentModel(model: ModuleModel, allowedAssets: ReadonlySet<string>): ModuleModel {
  return {
    ...model,
    source: "agent",
    modules: model.modules.map((m) => {
      const { region, ...rest } = m;
      return {
        ...rest,
        evidence: m.evidence === "measured" ? "assumed" : m.evidence,
        status: "unknown" as const,
        notes: "",
        ...(region && allowedAssets.has(region.asset) ? { region } : {}),
      };
    }),
    facts: model.facts.map((f) => ({ ...f, evidence: f.evidence === "measured" ? ("assumed" as const) : f.evidence })),
  };
}

export class ExplorerService {
  private readonly projects: ProjectService;
  private readonly files: FilesService;
  constructor(private readonly db: Db, private readonly injected?: AiRegistry) {
    this.projects = new ProjectService(db);
    this.files = new FilesService(db);
  }

  async queueAnalyze(projectId: string, userId: string, input: unknown): Promise<{ taskId: string }> {
    const project = await this.projects.assertWritable(projectId, userId);
    const body = analyzeBoardSchema.parse(input ?? {});
    const registry = this.injected ?? (await new CredentialsService(this.db).registryFor(userId));
    if (!registry.anyAvailable() || !registry.supports("vision")) {
      throw new HttpError(503, "AI_UNAVAILABLE", "No AI provider that can read images is configured. Add a key in Settings, or describe the modules yourself.");
    }
    const found = await new UploadRepository(this.db).findMany(project._id, body.assetIds.map((i) => new ObjectId(i)));
    if (found.length !== body.assetIds.length) throw badRequest("One or more photos were not found in this project");
    if (found.some((a) => a.fileKind !== "image" && a.fileKind !== "pdf")) throw badRequest("Only photos and PDFs can be analysed");
    const taskId = await createTaskRecord({ projectId, userId, taskType: "module-analysis" });
    await getQueue("module-analysis").add("module-analysis", { projectId, userId, taskId, assetIds: body.assetIds, instruction: body.instruction },
      { jobId: taskId, attempts: 1, removeOnComplete: 100, removeOnFail: 500 });
    await updateTaskProgress(taskId, { status: "pending", message: "Queued: split the board into modules" });
    return { taskId };
  }

  /** Worker handler. The result is a proposal file; the user decides whether it becomes the board's module model. */
  async runAnalyze(job: { projectId: string; userId: string; taskId: string; assetIds: string[]; instruction?: string }): Promise<void> {
    const project = await new ProjectRepository(this.db).findById(job.projectId);
    if (!project) throw new HttpError(404, "NOT_FOUND", "Project not found");
    const registry = this.injected ?? (await new CredentialsService(this.db).registryFor(job.userId));
    await updateTaskProgress(job.taskId, { status: "active", progress: 10, message: "Looking at the photos" });
    const attachments = await new UploadService(this.db).loadForAi(job.projectId, job.assetIds, MAX_BYTES);
    const allowed = new Set(job.assetIds);
    const context = `Project: ${project.title}\nBrief: ${project.description.slice(0, 1200)}
Photos you can point at, by id: ${job.assetIds.map((id, i) => `${id} (${attachments[i]?.name ?? "file"})`).join("; ")}
${job.instruction ? `The user adds: ${job.instruction}\n` : ""}Return JSON of this shape:\n${EXPLORER_SHAPE}`;
    const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
      { role: "system", content: EXPLORER_SYSTEM_PROMPT },
      { role: "user", content: context },
    ];
    let model: ModuleModel | null = null;
    let problem = "";
    let modelName = "agent";
    try {
      for (let attempt = 1; attempt <= 2 && !model; attempt++) {
        await updateTaskProgress(job.taskId, { progress: attempt === 1 ? 35 : 70, message: attempt === 1 ? "Splitting the board into modules" : "Fixing problems in the answer" });
        const res = await registry.chat({ capability: "reasoning", messages, attachments: attempt === 1 ? attachments : undefined, json: true, maxTokens: 10_000, timeoutMs: 240_000 });
        modelName = res.model;
        messages.push({ role: "assistant", content: res.content });
        const out = parseJsonObject(res.content);
        const r = moduleModelSchema.safeParse({ format: MODULES_FORMAT, board: out.board ?? "", source: "agent", modules: out.modules ?? [], connections: out.connections ?? [], facts: out.facts ?? [] });
        if (r.success && r.data.modules.length) model = r.data;
        else {
          problem = r.success ? "There are no modules" : r.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
          messages.push({ role: "user", content: `That is not valid: ${problem}. Return the corrected JSON object.` });
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Analysis failed";
      await updateTaskProgress(job.taskId, { status: "failed", progress: 100, error: message });
      if (err instanceof AiUnavailableError || (err instanceof AiProviderError && !err.retryable)) throw new HttpError(err instanceof AiUnavailableError ? 503 : 502, err instanceof AiUnavailableError ? "AI_UNAVAILABLE" : "AI_PROVIDER_ERROR", message);
      throw err;
    }
    if (!model) {
      const message = `The model couldn't produce a valid module list: ${problem}`;
      await updateTaskProgress(job.taskId, { status: "failed", progress: 100, error: message, message });
      throw new HttpError(502, "MODULES_INVALID", message);
    }
    const clean = sanitizeAgentModel(model, allowed);
    await this.files.writeAsAgent({ projectId: project._id, path: MODULES_PROPOSAL_PATH, content: `${JSON.stringify(clean, null, 2)}\n`, taskId: job.taskId, message: `Module proposal by ${modelName}` });
    const message = `Proposed ${clean.modules.length} modules. Review them in the module explorer before accepting.`;
    await updateTaskProgress(job.taskId, { status: "completed", progress: 100, message });
    await this.projects.recordEvent(project._id, "modules_proposed", message, job.userId);
  }
}
