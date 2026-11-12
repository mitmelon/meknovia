import { Readable } from "node:stream";
import { ObjectId, type Db } from "mongodb";
import { TARGET_BY_ID, firmwareBuildConfigSchema, type FirmwareBuild } from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { getStorage } from "../../storage/index.js";
import { HttpError, badRequest, notFound, oid } from "../../utils/index.js";
import { createTaskRecord, getQueue, updateTaskProgress } from "../../queues/index.js";
import { ProjectService } from "../projects/project.service.js";
import { FilesService } from "../files/files.service.js";
import { compileSketch, compilerAvailable } from "./compiler.js";

interface BuildDoc {
  _id: ObjectId;
  projectId: ObjectId;
  userId: ObjectId;
  taskId: string;
  target: string;
  fqbn: string;
  sketchDir: string;
  status: FirmwareBuild["status"];
  sources: { path: string; revision: number }[];
  toolchain: string | null;
  log: string;
  sizes: FirmwareBuild["sizes"];
  artifactKey: string | null;
  durationMs: number | null;
  createdAt: Date;
  finishedAt: Date | null;
}

const toBuild = (d: BuildDoc): FirmwareBuild => ({
  id: oid(d._id),
  projectId: oid(d.projectId),
  target: d.target,
  fqbn: d.fqbn,
  status: d.status,
  sources: d.sources,
  toolchain: d.toolchain,
  log: d.log,
  sizes: d.sizes,
  artifactAssetId: d.artifactKey ? oid(d._id) : null,
  durationMs: d.durationMs,
  createdAt: d.createdAt.toISOString(),
  finishedAt: d.finishedAt?.toISOString() ?? null,
});

/**
 * Firmware builds with a real toolchain in a sandbox. A build records exactly
 * which file revisions it compiled; source files are marked "compiled" only if
 * they are still at those revisions when the build succeeds.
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

  /** Read and validate firmware/build.json plus the sketch sources. */
  private async sources(projectId: ObjectId) {
    const cfgFile = await this.files.readByPath(projectId, "firmware/build.json");
    if (!cfgFile) throw badRequest("Missing firmware/build.json (generate project files or create it)");
    const cfg = firmwareBuildConfigSchema.parse(JSON.parse(cfgFile.content));
    const target = TARGET_BY_ID[cfg.target];
    if (!target) throw badRequest(`Unknown target "${cfg.target}"`);
    if (!target.compile.supported || !target.fqbn) {
      throw new HttpError(503, "TOOLCHAIN_UNAVAILABLE", `${target.name}: ${target.compile.note ?? "compilation is not supported yet"}`);
    }
    const sketchName = cfg.sketchDir.split("/").pop()!;
    const prefix = `${cfg.sketchDir}/`;
    const all = await this.files.listInternal(projectId);
    const src = all.filter((f) => f.path.startsWith(prefix));
    if (!src.some((f) => f.path === `${prefix}${sketchName}.ino`)) {
      throw badRequest(`Arduino needs ${prefix}${sketchName}.ino (the .ino name must match its folder)`);
    }
    return { cfg, target, sketchName, src, prefix };
  }

  async queue(projectId: string, userId: string): Promise<{ taskId: string; buildId: string }> {
    const p = await this.projects.assertWritable(projectId, userId);
    const { cfg, target, src } = await this.sources(p._id);
    const taskId = await createTaskRecord({ projectId, userId, taskType: "firmware-build" });
    const doc: BuildDoc = {
      _id: new ObjectId(), projectId: p._id, userId: new ObjectId(userId), taskId,
      target: cfg.target, fqbn: target.fqbn!, sketchDir: cfg.sketchDir, status: "queued",
      sources: src.map((f) => ({ path: f.path, revision: f.revision })),
      toolchain: target.compile.toolchain, log: "", sizes: null, artifactKey: null,
      durationMs: null, createdAt: new Date(), finishedAt: null,
    };
    await this.col().insertOne(doc);
    await getQueue("firmware-build").add("firmware-build", { projectId, userId, taskId, buildId: oid(doc._id) },
      { jobId: taskId, attempts: 1, removeOnComplete: 100, removeOnFail: 500 });
    await updateTaskProgress(taskId, { status: "pending", message: "Queued for compilation" });
    return { taskId, buildId: oid(doc._id) };
  }

  /** Worker handler. */
  async run(job: { projectId: string; userId: string; taskId: string; buildId: string }): Promise<void> {
    const build = await this.col().findOne({ _id: new ObjectId(job.buildId) });
    if (!build) throw new HttpError(404, "NOT_FOUND", "Build not found");
    await this.col().updateOne({ _id: build._id }, { $set: { status: "running" } });
    await updateTaskProgress(job.taskId, { status: "active", progress: 10, message: `Compiling for ${build.fqbn} in sandbox` });

    // Compile exactly the revisions recorded when the build was queued.
    const files: Record<string, string> = {};
    const prefix = `${build.sketchDir}/`;
    for (const s of build.sources) {
      const f = await this.files.readByPath(build.projectId, s.path);
      files[s.path.slice(prefix.length)] =
        f?.revision === s.revision ? f.content : await this.revisionContent(build.projectId, s.path, s.revision);
    }
    const sketchName = build.sketchDir.split("/").pop()!;

    const r = await compileSketch({ fqbn: build.fqbn, files, sketchName });
    let artifactKey: string | null = null;
    if (r.ok && r.hex) {
      artifactKey = `projects/${oid(build.projectId)}/builds/${oid(build._id)}.hex`;
      await getStorage().put(artifactKey, Readable.from(r.hex));
      for (const s of build.sources) await this.files.setVerification(build.projectId, s.path, s.revision, "compiled");
    }
    const status: BuildDoc["status"] = r.unavailable ? "unavailable" : r.ok ? "succeeded" : "failed";
    await this.col().updateOne({ _id: build._id }, {
      $set: { status, log: r.log, sizes: r.sizes, artifactKey, durationMs: r.durationMs, finishedAt: new Date() },
    });
    const msg = status === "succeeded"
      ? `Compiled for ${build.fqbn}${r.sizes?.flash ? ` (${r.sizes.flash} bytes flash)` : ""}`
      : status === "unavailable" ? r.unavailable! : "Compilation failed. See the build log.";
    await updateTaskProgress(job.taskId, { status: status === "succeeded" ? "completed" : "failed", progress: 100, message: msg, error: status === "succeeded" ? null : msg, resultRef: oid(build._id) });
    await this.projects.recordEvent(build.projectId, status === "succeeded" ? "firmware_compiled" : "firmware_build_failed", msg, oid(build.userId), { buildId: oid(build._id) });
  }

  private async revisionContent(projectId: ObjectId, path: string, revision: number): Promise<string> {
    const file = await this.db.collection(COLLECTIONS.projectFiles).findOne({ projectId, path });
    const rev = file && (await this.db.collection(COLLECTIONS.projectFileRevisions).findOne({ fileId: file._id, revision }));
    if (!rev) throw new HttpError(409, "SOURCE_CHANGED", `${path} revision ${revision} is no longer available`);
    return rev.content as string;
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
    return { build: toBuild(b), stream: getStorage().read(b.artifactKey), size: await getStorage().size(b.artifactKey) };
  }

  async status() {
    return { compilerUnavailable: await compilerAvailable() };
  }
}
