import type { Db, ObjectId } from "mongodb";
import {
  assessBuildability, circuitSchema, firmwareBuildConfigSchema, priceListSchema,
  type Buildability, type BuildabilityFacts,
} from "@meknovia/shared";
import { ProjectService } from "../projects/project.service.js";
import { ProjectRepository } from "../projects/project.repository.js";
import { FilesService } from "../files/files.service.js";
import { BuildService } from "../build/build.service.js";
import { FirmwareService } from "../firmware/firmware.service.js";
import { circuitProblems } from "../engineering/kit.service.js";
import { HttpError } from "../../utils/index.js";

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } }, content: string | undefined): T | null {
  if (content == null) return null;
  try {
    const r = schema.safeParse(JSON.parse(content));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Reads the project's real records and scores them. The pure scoring lives in `@meknovia/shared`. */
export class BuildabilityService {
  private projects: ProjectService;
  private repo: ProjectRepository;
  private files: FilesService;
  private build: BuildService;
  private firmware: FirmwareService;
  constructor(db: Db) {
    this.projects = new ProjectService(db);
    this.repo = new ProjectRepository(db);
    this.files = new FilesService(db);
    this.build = new BuildService(db);
    this.firmware = new FirmwareService(db);
  }

  async facts(projectId: ObjectId, projectIdStr: string, userId: string): Promise<BuildabilityFacts> {
    const [priceFile, circuitFile, fwFile] = await Promise.all([
      this.files.readByPath(projectId, "bom/price-list.json"),
      this.files.readByPath(projectId, "hardware/circuit.json"),
      this.files.readByPath(projectId, "firmware/build.json"),
    ]);
    const circuit = parse(circuitSchema, circuitFile?.content);
    const fwCfg = parse(firmwareBuildConfigSchema, fwFile?.content);
    const configured = !!fwCfg && fwCfg.toolchain.kind !== "none";
    let latest: BuildabilityFacts["firmware"]["latest"] = null;
    if (configured) {
      const b = (await this.firmware.list(projectIdStr, userId))[0];
      if (b) {
        let stale = false;
        if (b.status === "succeeded") {
          for (const s of b.sources) {
            const cur = await this.files.readByPath(projectId, s.path);
            if (!cur || cur.revision !== s.revision) stale = true;
          }
        }
        latest = { status: b.status, stale };
      }
    }
    const state = await this.build.stateFor(projectId);
    return {
      priceList: parse(priceListSchema, priceFile?.content),
      circuit: { present: !!circuit, problems: circuit ? circuitProblems(circuit) : [] },
      firmware: { configured, latest },
      plan: { present: !!state.plan, blockedSteps: state.progress.filter((p) => p.status === "blocked").length },
    };
  }

  /** Score now and keep the result on the project (when the caller may write). */
  async assess(projectId: string, userId: string): Promise<Buildability> {
    const project = await this.projects.assertReadable(projectId, userId);
    const result = assessBuildability(await this.facts(project._id, projectId, userId));
    const assessedAt = new Date();
    try {
      await this.projects.assertWritable(projectId, userId);
      await this.repo.update(project._id, { buildability: { ...result, assessedAt } });
    } catch (err) {
      // A read-only viewer still gets the score; it just isn't saved.
      if (!(err instanceof HttpError)) throw err;
    }
    return { ...result, assessedAt: assessedAt.toISOString() };
  }
}
