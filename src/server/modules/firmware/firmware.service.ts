import { Readable } from "node:stream";
import { ObjectId, type Db } from "mongodb";
import { firmwareBuildConfigSchema, sketchNameOf, type FirmwareBuild, type FirmwareBuildConfig, type FirmwareToolchain } from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { getStorage } from "../../storage/index.js";
import { HttpError, badRequest, notFound, oid } from "../../utils/index.js";
import { createTaskRecord, getQueue, updateTaskProgress } from "../../queues/index.js";
import { ProjectService } from "../projects/project.service.js";
import { ProjectRepository } from "../projects/project.repository.js";
import { FilesService } from "../files/files.service.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { compileFirmware, verifyToolchain } from "./compiler.js";
import { planFirmware, toolchainContext, writePlan } from "./firmware.planner.js";

const MAX_BUILDS_IN_FLIGHT = 3;

interface BuildDoc {
  _id: ObjectId;
  projectId: ObjectId;
  userId: ObjectId;
  taskId: string;
  hardware: string;
  mcu: string;
  toolchain: FirmwareToolchain;
  sourceDir: string;
  status: FirmwareBuild["status"];
  phase: FirmwareBuild["phase"];
  sources: { path: string; revision: number }[];
  log: string;
  sizes: FirmwareBuild["sizes"];
  artifactKey: string | null;
  artifactName: string | null;
  durationMs: number | null;
  createdAt: Date;
  finishedAt: Date | null;
}

/** One-line description of a toolchain config for logs and the UI. */
export function describeToolchain(t: FirmwareToolchain): string {
  switch (t.kind) {
    case "arduino-cli":
      return `arduino-cli ${t.fqbn}`;
    case "platformio":
      return `PlatformIO ${t.platform.split("@")[0]} / ${t.board}${t.framework ? ` / ${t.framework}` : ""}`;
    case "native":
      return `native: ${[...new Set(t.commands.map((c) => c[0]))].join(", ")}`;
    case "none":
      return "no automated build";
  }
}

const toBuild = (d: BuildDoc): FirmwareBuild => ({
  id: oid(d._id),
  projectId: oid(d.projectId),
  hardware: d.hardware,
  mcu: d.mcu,
  toolchainKind: d.toolchain.kind,
  target: describeToolchain(d.toolchain),
  status: d.status,
  phase: d.phase,
  artifactName: d.artifactName,
  sources: d.sources,
  toolchain: describeToolchain(d.toolchain),
  log: d.log,
  sizes: d.sizes,
  artifactAssetId: d.artifactKey ? oid(d._id) : null,
  durationMs: d.durationMs,
  createdAt: d.createdAt.toISOString(),
  finishedAt: d.finishedAt?.toISOString() ?? null,
});

/**
 * Firmware builds with real toolchains in a sandbox, configured per project
 * (firmware/build.json) for whatever hardware the project uses. A build
 * records exactly which file revisions it compiled; sources are marked
 * "compiled" only if they are still at those revisions when it succeeds.
 */
export class FirmwareService {
  private projects: ProjectService;
  private files: FilesService;
  constructor(private db: Db) {
    this.projects = new ProjectService(db);
    this.files = new FilesService(db);
  }

  private col() {
    return this.db.collection<BuildDoc>(COLLECTIONS.firmwareBuilds);
  }

  async readConfig(projectId: ObjectId): Promise<FirmwareBuildConfig> {
    const cfgFile = await this.files.readByPath(projectId, "firmware/build.json");
    if (!cfgFile) throw badRequest("No firmware/build.json yet. Use \"Identify hardware\" or create it.");
    let raw: unknown;
    try {
      raw = JSON.parse(cfgFile.content);
    } catch {
      throw badRequest("firmware/build.json isn't valid JSON");
    }
    const r = firmwareBuildConfigSchema.safeParse(raw);
    if (!r.success) {
      throw new HttpError(422, "INVALID_BUILD_CONFIG", `firmware/build.json: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    }
    return r.data;
  }

  private async sources(projectId: ObjectId, cfg: FirmwareBuildConfig) {
    if (cfg.toolchain.kind === "none") {
      throw new HttpError(422, "NO_TOOLCHAIN", `This hardware has no automated build: ${cfg.toolchain.reason}`);
    }
    const prefix = `${cfg.sourceDir}/`;
    const src = (await this.files.listInternal(projectId)).filter((f) => f.path.startsWith(prefix));
    if (!src.length) throw badRequest(`No source files in ${cfg.sourceDir}/`);
    if (cfg.toolchain.kind === "arduino-cli") {
      const sketch = sketchNameOf(cfg);
      if (!src.some((f) => f.path === `${prefix}${sketch}.ino`)) {
        throw badRequest(`Arduino needs ${prefix}${sketch}.ino (the .ino name must match its folder)`);
      }
    }
    return src;
  }

  async queue(projectId: string, userId: string): Promise<{ taskId: string; buildId: string }> {
    const p = await this.projects.assertWritable(projectId, userId);
    const cfg = await this.readConfig(p._id);
    const src = await this.sources(p._id, cfg);
    // Each build is a Docker container: cap how many one person can have waiting or running.
    // Builds older than 30 minutes are treated as dead (a crashed worker), so they can't lock you out.
    const inFlight = await this.col().countDocuments({ userId: new ObjectId(userId), status: { $in: ["queued", "running"] }, createdAt: { $gt: new Date(Date.now() - 30 * 60_000) } });
    if (inFlight >= MAX_BUILDS_IN_FLIGHT) {
      throw new HttpError(429, "TOO_MANY_BUILDS", `You already have ${inFlight} builds waiting or running. Wait for one to finish.`);
    }
    const taskId = await createTaskRecord({ projectId, userId, taskType: "firmware-build" });
    const doc: BuildDoc = {
      _id: new ObjectId(), projectId: p._id, userId: new ObjectId(userId), taskId,
      hardware: cfg.hardware.name, mcu: cfg.hardware.mcu, toolchain: cfg.toolchain, sourceDir: cfg.sourceDir,
      status: "queued", phase: null, sources: src.map((f) => ({ path: f.path, revision: f.revision })),
      log: "", sizes: null, artifactKey: null, artifactName: null, durationMs: null, createdAt: new Date(), finishedAt: null,
    };
    await this.col().insertOne(doc);
    await getQueue("firmware-build").add("firmware-build", { projectId, userId, taskId, buildId: oid(doc._id) },
      { jobId: taskId, attempts: 1, removeOnComplete: 100, removeOnFail: 500 });
    await updateTaskProgress(taskId, { status: "pending", message: "Queued for compilation" });
    return { taskId, buildId: oid(doc._id) };
  }

  /** Worker handler for builds. */
  async run(job: { projectId: string; userId: string; taskId: string; buildId: string }): Promise<void> {
    const build = await this.col().findOne({ _id: new ObjectId(job.buildId) });
    if (!build) throw new HttpError(404, "NOT_FOUND", "Build not found");
    if (build.toolchain.kind === "none") throw new HttpError(422, "NO_TOOLCHAIN", "No automated build");
    await this.col().updateOne({ _id: build._id }, { $set: { status: "running" } });
    await updateTaskProgress(job.taskId, { status: "active", progress: 10, message: `Building for ${build.hardware} (${describeToolchain(build.toolchain)})` });

    // Compile exactly the revisions recorded when the build was queued.
    const files: Record<string, string> = {};
    const prefix = `${build.sourceDir}/`;
    for (const s of build.sources) {
      const f = await this.files.readByPath(build.projectId, s.path);
      files[s.path.slice(prefix.length)] =
        f?.revision === s.revision ? f.content : await this.revisionContent(build.projectId, s.path, s.revision);
    }

    const r = await compileFirmware({
      toolchain: build.toolchain,
      files,
      sourceName: build.sourceDir.split("/").pop()!,
      onPhase: async (phase, message) => {
        await this.col().updateOne({ _id: build._id }, { $set: { phase } });
        await updateTaskProgress(job.taskId, { progress: phase === "setup" ? 20 : 60, message });
      },
    });
    let artifactKey: string | null = null;
    if (r.ok && r.artifact) {
      artifactKey = `projects/${oid(build.projectId)}/builds/${oid(build._id)}-${r.artifact.name}`;
      // Idempotent retries: this key belongs to this build, which always compiles the same
      // recorded revisions, so an artifact left by an earlier attempt is replaced, not an error.
      const storage = getStorage();
      if ((await storage.size(artifactKey)) !== null) await storage.delete(artifactKey);
      await storage.put(artifactKey, Readable.from(r.artifact.data));
      for (const s of build.sources) await this.files.setVerification(build.projectId, s.path, s.revision, "compiled");
    }
    const status: BuildDoc["status"] = r.unavailable ? "unavailable" : r.ok ? "succeeded" : "failed";
    await this.col().updateOne({ _id: build._id }, {
      $set: { status, phase: null, log: r.log, sizes: r.sizes, artifactKey, artifactName: r.artifact?.name ?? null, durationMs: r.durationMs, finishedAt: new Date() },
    });
    const msg = status === "succeeded"
      ? `Built ${r.artifact!.name} for ${build.hardware}${r.sizes?.flash ? ` (${r.sizes.flash} bytes flash)` : ""}`
      : status === "unavailable" ? r.unavailable! : "Build failed. See the build log.";
    await updateTaskProgress(job.taskId, { status: status === "succeeded" ? "completed" : "failed", progress: 100, message: msg, error: status === "succeeded" ? null : msg, resultRef: oid(build._id) });
    await this.projects.recordEvent(build.projectId, status === "succeeded" ? "firmware_compiled" : "firmware_build_failed", msg, oid(build.userId), { buildId: oid(build._id) });
  }

  private async revisionContent(projectId: ObjectId, path: string, revision: number): Promise<string> {
    const file = await this.db.collection(COLLECTIONS.projectFiles).findOne({ projectId, path });
    const rev = file && (await this.db.collection(COLLECTIONS.projectFileRevisions).findOne({ fileId: file._id, revision }));
    if (!rev) throw new HttpError(409, "SOURCE_CHANGED", `${path} revision ${revision} is no longer available`);
    return rev.content as string;
  }

  // ---------------------------------------------------------------------------
  // Hardware identification / toolchain checks (background jobs)
  // ---------------------------------------------------------------------------

  /** Ask the agent to identify the hardware and configure the build ("plan"), or just check the current config ("verify"). */
  async queuePlan(projectId: string, userId: string, input: { mode: "plan" | "verify"; instruction?: string; buildId?: string }): Promise<{ taskId: string }> {
    const p = await this.projects.assertWritable(projectId, userId);
    if (input.mode === "verify") await this.readConfig(p._id); // fail fast on an invalid file
    if (input.mode === "plan") {
      const registry = await new CredentialsService(this.db).registryFor(userId);
      if (!registry.anyAvailable()) {
        throw new HttpError(503, "AI_UNAVAILABLE", "No AI provider is configured. Add a key in Settings, or edit firmware/build.json yourself and use \"Check toolchain\".");
      }
    }
    let buildLog: string | undefined;
    if (input.buildId && ObjectId.isValid(input.buildId)) {
      buildLog = (await this.col().findOne({ _id: new ObjectId(input.buildId), projectId: p._id }))?.log;
    }
    const taskType = input.mode === "plan" ? "firmware-planning" : "toolchain-check";
    const taskId = await createTaskRecord({ projectId, userId, taskType });
    await getQueue("firmware-planning").add(taskType, { projectId, userId, taskId, mode: input.mode, instruction: input.instruction?.slice(0, 2000), buildLog },
      { jobId: taskId, attempts: 1, removeOnComplete: 100, removeOnFail: 500 });
    await updateTaskProgress(taskId, { status: "pending", message: input.mode === "plan" ? "Queued: identify hardware" : "Queued: check toolchain" });
    return { taskId };
  }

  /** Worker handler for plan/verify jobs. */
  async runPlan(job: { projectId: string; userId: string; taskId: string; mode: "plan" | "verify"; instruction?: string; buildLog?: string }): Promise<void> {
    const project = await new ProjectRepository(this.db).findById(job.projectId);
    if (!project) throw new HttpError(404, "NOT_FOUND", "Project not found");
    await updateTaskProgress(job.taskId, { status: "active", progress: 5 });

    if (job.mode === "verify") {
      const cfg = await this.readConfig(project._id);
      await updateTaskProgress(job.taskId, { progress: 20, message: `Checking ${describeToolchain(cfg.toolchain)} (installs it on first use)` });
      const v = await verifyToolchain(cfg.toolchain, `${cfg.hardware.mcu} ${cfg.hardware.name}`);
      const message = v.ok ? v.detail : `${v.problem}${v.suggestions.length ? `. Options: ${v.suggestions.slice(0, 12).join(", ")}` : ""}`;
      await updateTaskProgress(job.taskId, { status: v.ok ? "completed" : "failed", progress: 100, message: message.slice(0, 1500), error: v.ok ? null : message.slice(0, 1500) });
      return;
    }

    const registry = await new CredentialsService(this.db).registryFor(job.userId);
    const plan = await planFirmware({ db: this.db, registry, project, taskId: job.taskId, instruction: job.instruction, buildLog: job.buildLog });
    const model = registry.pick("reasoning")?.modelFor("reasoning") ?? "agent";
    const written = await writePlan(this.db, project._id, plan, job.taskId, model);
    const v = plan.verification;
    const summary = `${plan.config.hardware.name} (${plan.config.hardware.mcu}) → ${describeToolchain(plan.config.toolchain)}`;
    const message = v.ok
      ? `${summary}. Verified: ${v.detail}. Wrote ${written.length} file(s).`
      : `${summary}. Not verified: ${v.problem}. Wrote ${written.length} file(s); review firmware/build.json.`;
    await updateTaskProgress(job.taskId, { status: v.ok ? "completed" : "failed", progress: 100, message: message.slice(0, 1500), error: v.ok ? null : message.slice(0, 1500) });
    await this.projects.recordEvent(project._id, "firmware_planned", message.slice(0, 300), job.userId);
  }

  async list(projectId: string, userId: string): Promise<FirmwareBuild[]> {
    const p = await this.projects.assertReadable(projectId, userId);
    return (await this.col().find({ projectId: p._id }).sort({ createdAt: -1 }).limit(20).toArray()).map(toBuild);
  }

  async artifact(projectId: string, buildId: string, userId: string) {
    const p = await this.projects.assertReadable(projectId, userId);
    if (!ObjectId.isValid(buildId)) throw notFound("Build not found");
    const b = await this.col().findOne({ _id: new ObjectId(buildId), projectId: p._id });
    if (!b?.artifactKey) throw notFound("This build has no firmware file");
    return { build: toBuild(b), name: b.artifactName ?? "firmware.bin", stream: getStorage().read(b.artifactKey), size: await getStorage().size(b.artifactKey) };
  }

  /** Which toolchains this server can run and which native tools exist. */
  async status() {
    return toolchainContext();
  }
}
