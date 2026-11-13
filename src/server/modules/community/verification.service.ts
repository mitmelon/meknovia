import type { Db } from "mongodb";
import {
  VERIFICATION_LEVELS, flattenPlan, recordVerificationSchema,
  type VerificationAssessment, type VerificationLevel,
} from "@meknovia/shared";
import { ProjectService } from "../projects/project.service.js";
import { ProjectRepository } from "../projects/project.repository.js";
import { BuildService } from "../build/build.service.js";
import { TestingService } from "../testing/testing.service.js";
import { HttpError } from "../../utils/index.js";

const rank = (l: VerificationLevel) => VERIFICATION_LEVELS.indexOf(l);

/**
 * Verification levels are claims backed by records, never granted by a click:
 * the owner can only record a level the project's own evidence supports, and
 * nothing raises it automatically. "Reproduced" needs a report from a different
 * person on a published copy, so a project can never reach it by itself.
 */
export class VerificationService {
  private projects: ProjectService;
  private repo: ProjectRepository;
  private build: BuildService;
  private testing: TestingService;
  constructor(db: Db) {
    this.projects = new ProjectService(db);
    this.repo = new ProjectRepository(db);
    this.build = new BuildService(db);
    this.testing = new TestingService(db);
  }

  async assess(projectId: string, userId: string): Promise<VerificationAssessment> {
    const project = await this.projects.assertReadable(projectId, userId);
    const tests = await this.testing.listTests(projectId, userId);
    const state = await this.build.stateFor(project._id);

    const sims = tests.filter((t) => t.source === "simulation");
    const manualPass = tests.filter((t) => t.source === "manual" && t.outcome === "pass");

    const steps = state.plan ? flattenPlan(state.plan).map((x) => x.step) : [];
    const by = new Map(state.progress.map((p) => [p.stepId, p]));
    const finished = steps.length > 0 && steps.every((s) => ["done", "skipped"].includes(by.get(s.id)?.status ?? "todo"));
    const withEvidence = steps.filter((s) => by.get(s.id)?.status === "done" && (by.get(s.id)?.evidenceAssetIds.length ?? 0) > 0).length;
    const built = finished && withEvidence > 0;

    const checks = [
      { level: "proposed" as const, met: true, detail: "Every project starts here: a design that has not been checked." },
      {
        level: "simulated" as const,
        met: sims.length > 0,
        detail: sims.length ? `${sims.length} simulation run${sims.length === 1 ? "" : "s"} recorded in Testing.` : "Run the firmware in the Simulation panel and record the result in Testing.",
      },
      {
        level: "built" as const,
        met: built,
        detail: built
          ? `All ${steps.length} build steps are done or skipped, and ${withEvidence} have photos or other evidence attached.`
          : !steps.length ? "There is no build plan yet." : !finished ? "Some build steps are not finished." : "Attach a photo or file as evidence to at least one finished build step.",
      },
      {
        level: "tested" as const,
        met: built && manualPass.length > 0,
        detail: built && manualPass.length ? `${manualPass.length} hands-on test${manualPass.length === 1 ? "" : "s"} passed on the built project.` : !built ? "Needs the build to be finished with evidence first." : "Record at least one hands-on test with the outcome Pass in Testing.",
      },
      {
        level: "reproduced" as const,
        met: false,
        detail: "Needs a report from someone else who built it from your published version. You can't grant this yourself.",
      },
    ];
    let assessed: VerificationLevel = "proposed";
    for (const c of checks) if (c.met && rank(c.level) > rank(assessed)) assessed = c.level;
    return { recorded: project.verification.level, assessed, checks };
  }

  /** Record a level. Only up to what the evidence supports; going down is always allowed. */
  async record(projectId: string, userId: string, input: unknown): Promise<VerificationAssessment> {
    const { level } = recordVerificationSchema.parse(input);
    const project = await this.projects.assertWritable(projectId, userId);
    const now = await this.assess(projectId, userId);
    if (rank(level) > rank(now.assessed)) {
      throw new HttpError(409, "NO_EVIDENCE", `This project's records only support "${now.assessed}". ${now.checks.find((c) => c.level === level)?.detail ?? ""}`);
    }
    if (level === "reproduced") throw new HttpError(409, "NO_EVIDENCE", "Only independent reports can mark a project as reproduced.");
    await this.repo.update(project._id, { verification: { level } });
    await this.projects.recordEvent(project._id, "verification_recorded", `Verification recorded as ${level}`, userId, { level });
    return { ...now, recorded: level };
  }
}
