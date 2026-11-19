import type { Db } from "mongodb";
import {
  assemblySchema,
  circuitSchema,
  priceListSchema,
  type Circuit,
} from "@meknovia/shared";
import { ProjectRepository } from "../projects/project.repository.js";
import { ProjectService } from "../projects/project.service.js";
import { ResearchService, parseJsonObject } from "../research/research.service.js";
import { UploadService } from "../uploads/upload.service.js";
import { FilesService } from "../files/files.service.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { createTaskRecord, getQueue, updateTaskProgress } from "../../queues/index.js";
import { HttpError } from "../../utils/index.js";
import type { AiRegistry } from "../../ai/registry.js";
import { kitSystemPrompt, kitUserPrompt } from "./kit.prompt.js";
import { planFirmware, writePlan } from "../firmware/firmware.planner.js";

const pretty = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

/** Cross-references the schema can't express: connections must point at real components and pins. */
export function circuitProblems(c: Circuit): string[] {
  const problems: string[] = [];
  const pins = new Map(c.components.map((x) => [x.id, new Set(x.pins.map((p) => p.id))]));
  const seen = new Set<string>();
  for (const comp of c.components) {
    if (seen.has(comp.id)) problems.push(`duplicate component id "${comp.id}"`);
    seen.add(comp.id);
  }
  for (const n of c.nets) {
    for (const conn of n.connections) {
      const set = pins.get(conn.component);
      if (!set) problems.push(`net ${n.id}: unknown component "${conn.component}"`);
      else if (!set.has(conn.pin)) problems.push(`net ${n.id}: ${conn.component} has no pin "${conn.pin}"`);
    }
  }
  // "board" names the controller's component type; it must exist in this circuit (any hardware).
  if (c.board && !c.components.some((x) => x.type === c.board)) problems.push(`board "${c.board}" isn't the type of any component`);
  return problems;
}

/**
 * "board" only points at the controller component. Models often write the part's id or a
 * looser spelling of its type ("arduino-uno" for "Arduino Uno R3"). Repoint it when exactly
 * one component matches; otherwise leave it for circuitProblems to report.
 */
export function resolveBoard(c: Circuit): Circuit {
  if (!c.board || c.components.some((x) => x.type === c.board)) return c;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const want = norm(c.board);
  const byId = c.components.filter((x) => x.id === c.board);
  const byType = want ? c.components.filter((x) => { const t = norm(x.type); return t === want || (t.length > 0 && (t.includes(want) || want.includes(t))); }) : [];
  const types = new Set((byId.length ? byId : byType).map((x) => x.type));
  return types.size === 1 ? { ...c, board: [...types][0]! } : c;
}

/** Starter files written when no AI provider is configured. Clearly labelled; no fabricated content. */
function templates(title: string, currency: string) {
  return {
    "README.md": `# ${title}\n\n> Starter template. No AI provider was configured, so nothing here was generated.\n> Fill in each section, or configure a provider and run **Generate project files** again.\n\n## Overview\n\n## How it works\n\n## Requirements\n\n## Safety notes\n\n## Wiring\n\n## Assembly steps\n\n## Firmware & flashing\n\n## Testing checklist\n\n## Known unknowns\n`,
    "bom/price-list.json": pretty({ format: "meknovia.price-list/1", currency, items: [], sourcedAt: null, sourcingNote: null }),
    "hardware/circuit.json": pretty({ format: "meknovia.circuit/1", board: null, components: [], nets: [], notes: "" }),
    "cad/assembly.json": pretty({ format: "meknovia.assembly/1", units: "mm", enclosure: null, parts: [] }),
  };
}

export class KitService {
  private projects: ProjectService;
  private projectRepo: ProjectRepository;
  private files: FilesService;
  private credentials: CredentialsService;

  constructor(private db: Db, private injected?: AiRegistry) {
    this.projects = new ProjectService(db);
    this.projectRepo = new ProjectRepository(db);
    this.files = new FilesService(db);
    this.credentials = new CredentialsService(db);
  }

  async queue(projectId: string, userId: string): Promise<string> {
    await this.projects.assertWritable(projectId, userId);
    const taskId = await createTaskRecord({ projectId, userId, taskType: "engineering-generation" });
    await getQueue("engineering-generation").add(
      "engineering-generation",
      { projectId, userId, taskId },
      { jobId: taskId, attempts: 2, backoff: { type: "exponential", delay: 10_000 }, removeOnComplete: 100, removeOnFail: 500 },
    );
    await updateTaskProgress(taskId, { status: "pending", message: "Queued" });
    return taskId;
  }

  /** Worker handler. Returns the paths written. */
  async run(job: { projectId: string; userId: string; taskId: string }): Promise<string[]> {
    const { projectId, userId, taskId } = job;
    const project = await this.projectRepo.findById(projectId);
    if (!project) throw new HttpError(404, "NOT_FOUND", "Project not found");
    const pid = project._id;
    const registry = this.injected ?? (await this.credentials.registryFor(userId));
    const currency = project.currency ?? "USD";

    await updateTaskProgress(taskId, { status: "active", progress: 5, message: "Collecting project context" });

    if (!registry.anyAvailable()) {
      const written: string[] = [];
      for (const [path, content] of Object.entries(templates(project.title, currency))) {
        if (await this.files.readByPath(pid, path)) continue; // never overwrite user work with a template
        await this.files.writeAsAgent({ projectId: pid, path, content, taskId, origin: "template", verification: "draft", message: "Starter template" });
        written.push(path);
      }
      await updateTaskProgress(taskId, { status: "completed", progress: 100, message: `No AI provider: created ${written.length} starter template(s)` });
      await this.projects.recordEvent(pid, "files_generated", `Created ${written.length} starter templates (no AI provider)`, userId);
      return written;
    }

    const [research, assets] = await Promise.all([
      new ResearchService(this.db).getLatest(projectId),
      new UploadService(this.db).list(projectId, userId, { kind: "original_upload" }),
    ]);

    await updateTaskProgress(taskId, { progress: 20, message: "Designing circuit, parts list and enclosure" });
    const res = await registry.chat({
      capability: "coding",
      messages: [
        { role: "system", content: kitSystemPrompt() },
        { role: "user", content: kitUserPrompt(project, research, assets.map((a) => a.name)) },
      ],
      maxTokens: 16_000,
      json: true,
      timeoutMs: 240_000,
    });

    await updateTaskProgress(taskId, { progress: 75, message: "Validating generated files" });
    const out = parseJsonObject(res.content) as Record<string, unknown>;
    const written: string[] = [];
    const rejected: string[] = [];
    const msg = `Generated by ${res.model}`;
    const write = async (path: string, content: string) => {
      await this.files.writeAsAgent({ projectId: pid, path, content, taskId, message: msg });
      written.push(path);
    };

    if (typeof out.readme === "string" && out.readme.trim()) await write("README.md", out.readme);
    else rejected.push("README.md (missing)");

    const pl = priceListSchema.safeParse({ ...(out.priceList as object), currency, sourcedAt: null, sourcingNote: null });
    if (pl.success) {
      // Strip anything price-like the model may have added anyway.
      const clean = { ...pl.data, items: pl.data.items.map((i) => ({ ...i, offers: [], selectedOffer: null, userUnitPrice: null })) };
      await write("bom/price-list.json", pretty(clean));
    } else rejected.push(`bom/price-list.json (${pl.error.issues[0]?.message})`);

    const checkCircuit = (raw: unknown) => {
      const parsed = circuitSchema.safeParse(raw);
      return parsed.success ? { ...parsed, data: resolveBoard(parsed.data) } : parsed;
    };
    let circuit = checkCircuit(out.circuit);
    let problems = circuit.success ? circuitProblems(circuit.data) : [];
    if (!circuit.success || problems.length) {
      // One correction round: tell the model exactly what was wrong and ask for the circuit only.
      const why = circuit.success ? problems.slice(0, 6).join("; ") : circuit.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      await updateTaskProgress(taskId, { progress: 72, message: "Fixing the circuit" });
      try {
        const fix = await registry.chat({
          capability: "coding",
          messages: [
            { role: "system", content: kitSystemPrompt() },
            { role: "user", content: kitUserPrompt(project, research, assets.map((a) => a.name)) },
            { role: "assistant", content: res.content },
            { role: "user", content: `The circuit is invalid: ${why}.${circuit.success ? ` "board" must be exactly the "type" of the controlling component; the component types are: ${circuit.data.components.map((x) => JSON.stringify(x.type)).join(", ")}.` : ""} Return only {"circuit": {...}} with the corrected circuit, same format.` },
          ],
          maxTokens: 8_000, json: true, timeoutMs: 180_000,
        });
        circuit = checkCircuit((parseJsonObject(fix.content) as { circuit?: unknown }).circuit);
        problems = circuit.success ? circuitProblems(circuit.data) : [];
      } catch (err) {
        console.error("[kit] circuit correction failed:", err);
      }
    }
    if (circuit.success && problems.length === 0) await write("hardware/circuit.json", pretty(circuit.data));
    else rejected.push(`hardware/circuit.json (${circuit.success ? problems.slice(0, 3).join("; ") : circuit.error.issues[0]?.message})`);

    const assembly = assemblySchema.safeParse(out.assembly);
    if (assembly.success) await write("cad/assembly.json", pretty(assembly.data));
    else rejected.push(`cad/assembly.json (${assembly.error.issues[0]?.message})`);

    if (typeof out.tests === "string" && out.tests.trim()) await write("docs/test-plan.md", out.tests);

    // Firmware: the agent identifies the hardware (from the files just written,
    // photos and datasheets) and configures a real toolchain, verified for real.
    await updateTaskProgress(taskId, { progress: 80, message: "Identifying the hardware and configuring the firmware build" });
    try {
      const plan = await planFirmware({ db: this.db, registry, project, taskId });
      written.push(...(await writePlan(this.db, pid, plan, taskId, res.model)));
      if (!plan.verification.ok) rejected.push(`firmware build not verified (${plan.verification.problem})`);
    } catch (err) {
      console.error("[kit] firmware planning failed:", err);
      rejected.push(`firmware (${err instanceof Error ? err.message : "planning failed"})`);
    }

    const summary = `Wrote ${written.length} file(s)${rejected.length ? `; rejected ${rejected.length}: ${rejected.join(", ")}` : ""}`;
    await updateTaskProgress(taskId, {
      status: "completed", progress: 100, message: summary,
      provider: res.provider, model: res.model, tokensIn: res.tokensIn, tokensOut: res.tokensOut,
    });
    await this.projects.recordEvent(pid, "files_generated", summary, userId, { taskId, written, rejected });
    if (written.length === 0) throw new HttpError(502, "GENERATION_INVALID", `The model's output was unusable: ${rejected.join(", ")}`);
    return written;
  }
}

