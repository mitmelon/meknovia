import { ObjectId, type Db } from "mongodb";
import { firmwareBuildConfigSchema, flashTargetFor, type FirmwareBuildConfig } from "@meknovia/shared";
import type { AiRegistry } from "../../ai/registry.js";
import type { AiAttachment } from "../../ai/types.js";
import { updateTaskProgress } from "../../queues/index.js";
import { FilesService } from "../files/files.service.js";
import { ResearchService, parseJsonObject } from "../research/research.service.js";
import { UploadRepository } from "../uploads/upload.repository.js";
import { UploadService } from "../uploads/upload.service.js";
import type { ProjectDoc } from "../projects/project.repository.js";
import { nativeTools, toolchainStatus, verifyToolchain, type VerifyResult } from "./compiler.js";
import { plannerSystemPrompt, type ToolchainContext } from "./firmware.prompt.js";

const MAX_ATTEMPTS = 3;
const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024;

export interface PlanOutcome {
  config: FirmwareBuildConfig;
  files: Record<string, string>;
  notes: string;
  verification: VerifyResult;
  attempts: number;
}

export async function toolchainContext(): Promise<ToolchainContext> {
  const [status, tools] = await Promise.all([toolchainStatus(), nativeTools()]);
  return { status, nativeTools: tools };
}

/** Problems with a candidate config, or null when it is valid for the schema. */
function schemaProblems(raw: unknown): { config: FirmwareBuildConfig | null; problem: string | null } {
  const r = firmwareBuildConfigSchema.safeParse(raw);
  if (r.success) {
    // A protocol the browser would apply to the wrong chip is a mistake to correct now, not at upload time.
    const p = r.data.flashing.protocol;
    if (p) {
      const t = flashTargetFor(r.data.hardware.mcu);
      if (!t) return { config: null, problem: `flashing.protocol "${p}" is set, but the browser can't upload to hardware.mcu "${r.data.hardware.mcu}". Set protocol to null and write manual steps, or give the exact chip name.` };
      if (!t.protocols.includes(p)) return { config: null, problem: `flashing.protocol "${p}" doesn't fit ${t.name}; use ${t.protocols.map((x) => `"${x}"`).join(" or ")}, or null with manual steps.` };
    }
    return { config: r.data, problem: null };
  }
  return { config: null, problem: r.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "config"}: ${i.message}`).join("; ") };
}

/**
 * Agent loop: identify the hardware, propose a build config, then check it
 * against the real registries/toolchains and feed concrete problems back
 * until it verifies (or attempts run out). Nothing the model says is trusted
 * until the toolchain itself accepts it.
 */
export async function planFirmware(opts: {
  db: Db;
  registry: AiRegistry;
  project: ProjectDoc;
  taskId: string;
  /** Extra instruction from the user, e.g. "it's an old 8052 trainer board". */
  instruction?: string;
  /** A failing build log to fix, if the plan was requested after a failure. */
  buildLog?: string;
}): Promise<PlanOutcome> {
  const { db, registry, project, taskId } = opts;
  const files = new FilesService(db);
  const ctx = await toolchainContext();

  const all = await files.listInternal(project._id);
  const read = (p: string) => all.find((f) => f.path === p)?.content ?? null;
  const existingCfg = read("firmware/build.json");
  const existingSources = all.filter((f) => f.path.startsWith("firmware/") && f.path !== "firmware/build.json");
  const sourceDump = existingSources
    .map((f) => `--- ${f.path} ---\n${f.content}`)
    .join("\n")
    .slice(0, 12_000);
  const research = await new ResearchService(db).getLatest(project._id.toString());

  // Let the model look at the evidence: board photos and datasheets.
  let evidence: AiAttachment[] = [];
  if (registry.supports("vision")) {
    const assets = (await new UploadRepository(db).list(project._id))
      .filter((a) => a.kind === "original_upload" && (a.fileKind === "image" || a.fileKind === "pdf"))
      .slice(0, 8);
    let total = 0;
    const pick = assets.filter((a) => (total += a.size) <= MAX_EVIDENCE_BYTES).map((a) => a._id.toString());
    if (pick.length) evidence = await new UploadService(db).loadForAi(project._id.toString(), pick, MAX_EVIDENCE_BYTES);
  }

  const context = `Project: ${project.title}
Type: ${project.type}
Brief: ${project.description}
${research?.whatItIs ? `Research: ${research.whatItIs}\n${research.originalArchitecture ?? ""}` : "No research yet."}
${read("hardware/circuit.json") ? `Circuit (hardware/circuit.json):\n${read("hardware/circuit.json")!.slice(0, 6000)}` : "No circuit yet."}
${read("bom/price-list.json") ? `Parts list items: ${(() => { try { return (JSON.parse(read("bom/price-list.json")!).items as { name: string }[]).map((i) => i.name).join("; "); } catch { return "unreadable"; } })()}` : ""}
${existingCfg ? `Current firmware/build.json:\n${existingCfg}` : "No firmware/build.json yet."}
${sourceDump ? `Existing firmware sources:\n${sourceDump}` : "No firmware sources yet."}
${evidence.length ? `Attached evidence: ${evidence.map((e) => e.name).join(", ")}. Read part numbers and markings from them.` : ""}
${opts.instruction ? `User says: ${opts.instruction}` : ""}
${opts.buildLog ? `The last build failed with:\n${opts.buildLog.slice(-4000)}` : ""}`;

  const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
    { role: "system", content: plannerSystemPrompt(ctx) },
    { role: "user", content: context },
  ];

  let last: PlanOutcome | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    await updateTaskProgress(taskId, {
      progress: Math.min(90, 10 + attempt * 25),
      message: attempt === 1 ? "Identifying the hardware and choosing a toolchain" : `Correcting the build configuration (attempt ${attempt})`,
    });
    const res = await registry.chat({ capability: "reasoning", messages, attachments: attempt === 1 ? evidence : undefined, json: true, maxTokens: 12_000, timeoutMs: 180_000 });
    const out = parseJsonObject(res.content) as { config?: unknown; files?: unknown; notes?: unknown };
    messages.push({ role: "assistant", content: res.content });

    const { config, problem } = schemaProblems(out.config);
    if (!config) {
      messages.push({ role: "user", content: `The config is invalid: ${problem}. Return the corrected JSON object.` });
      continue;
    }
    const proposedFiles: Record<string, string> = {};
    if (out.files && typeof out.files === "object") {
      for (const [k, v] of Object.entries(out.files as Record<string, unknown>)) {
        if (typeof v === "string" && /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(k)) proposedFiles[k] = v;
      }
    }
    await updateTaskProgress(taskId, { message: `Checking ${config.toolchain.kind} configuration against the real toolchain` });
    const verification = await verifyToolchain(config.toolchain, `${config.hardware.mcu} ${config.hardware.name}`);
    last = { config, files: proposedFiles, notes: typeof out.notes === "string" ? out.notes : "", verification, attempts: attempt };
    if (verification.ok) return last;
    // The toolchain itself being off on this server isn't something the model can fix.
    if (/isn't built|isn't available to the worker/.test(verification.problem)) return last;
    messages.push({
      role: "user",
      content: `The toolchain rejected this configuration: ${verification.problem}.${verification.suggestions.length ? `\nValid options from the registry: ${verification.suggestions.join(", ")}` : ""}\nReturn the corrected JSON object (keep "files" unless they must change).`,
    });
  }
  if (last) return last;
  throw new Error("The model didn't produce a valid firmware configuration");
}

/** Write a plan's results without overwriting user work. */
export async function writePlan(db: Db, projectId: ObjectId, plan: PlanOutcome, taskId: string, model: string): Promise<string[]> {
  const files = new FilesService(db);
  const written: string[] = [];
  const message = `${plan.verification.ok ? "Verified" : "Unverified"} plan by ${model}`;
  await files.writeAsAgent({ projectId, path: "firmware/build.json", content: `${JSON.stringify(plan.config, null, 2)}\n`, taskId, message });
  written.push("firmware/build.json");
  for (const [rel, content] of Object.entries(plan.files)) {
    const path = `${plan.config.sourceDir}/${rel}`;
    const existing = await files.readByPath(projectId, path);
    // Agent code never replaces a file the user has edited.
    if (existing && existing.origin === "user") continue;
    await files.writeAsAgent({ projectId, path, content, taskId, message });
    written.push(path);
  }
  return written;
}
