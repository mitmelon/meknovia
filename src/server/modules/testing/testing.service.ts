import { ObjectId, type Db } from "mongodb";
import {
  MODULES_PATH,
  analyzeDeviceLog,
  moduleModelSchema,
  recordCheckResultSchema,
  recordTestResultSchema,
  reportIssueSchema,
  updateIssueSchema,
  type ModuleModel,
  type TestResult,
  type TroubleshootingIssue,
} from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { HttpError, notFound, oid } from "../../utils/index.js";
import { ProjectService } from "../projects/project.service.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { FilesService } from "../files/files.service.js";
import { parseJsonObject } from "../research/research.service.js";
import { AiUnavailableError, type AiRegistry } from "../../ai/registry.js";
import { AiProviderError } from "../../ai/types.js";

interface TestDoc extends Omit<TestResult, "id" | "projectId" | "performedAt" | "createdBy"> {
  _id: ObjectId;
  projectId: ObjectId;
  createdBy: ObjectId;
  performedAt: Date;
}

interface IssueDoc extends Omit<TroubleshootingIssue, "id" | "projectId" | "reportedAt" | "createdBy" | "deviceLog" | "logFindings" | "suspectModules"> {
  _id: ObjectId;
  projectId: ObjectId;
  createdBy: ObjectId;
  reportedAt: Date;
  measurements: { name: string; value: string }[];
  compilerOutput: string | null;
  deviceLog?: string | null;
  logFindings?: TroubleshootingIssue["logFindings"];
  suspectModules?: string[];
}

const toTest = (d: TestDoc): TestResult => ({
  ...d, id: oid(d._id), projectId: oid(d.projectId), createdBy: oid(d.createdBy), performedAt: d.performedAt.toISOString(),
});
const toIssue = (d: IssueDoc): TroubleshootingIssue => ({
  id: oid(d._id), projectId: oid(d.projectId), stage: d.stage, description: d.description,
  reportedAt: d.reportedAt.toISOString(), possibleCauses: d.possibleCauses, diagnosticChecks: d.diagnosticChecks,
  status: d.status, resolution: d.resolution, createdBy: oid(d.createdBy),
  deviceLog: d.deviceLog ?? null, logFindings: d.logFindings ?? [], suspectModules: d.suspectModules ?? [],
});

/**
 * Test records and troubleshooting history. Tests are only ever recorded by a
 * person (or labelled as simulation); nothing is auto-marked as passed.
 */
export class TestingService {
  private projects: ProjectService;
  constructor(private db: Db, private readonly injected?: AiRegistry) {
    this.projects = new ProjectService(db);
  }
  private tests() {
    return this.db.collection<TestDoc>(COLLECTIONS.testResults);
  }
  private issues() {
    return this.db.collection<IssueDoc>(COLLECTIONS.troubleshootingIssues);
  }

  async listTests(projectId: string, userId: string) {
    const p = await this.projects.assertReadable(projectId, userId);
    return (await this.tests().find({ projectId: p._id }).sort({ performedAt: -1 }).limit(200).toArray()).map(toTest);
  }

  async recordTest(projectId: string, userId: string, input: unknown): Promise<TestResult> {
    const p = await this.projects.assertWritable(projectId, userId);
    const t = recordTestResultSchema.parse(input);
    const doc: TestDoc = {
      _id: new ObjectId(), projectId: p._id, createdBy: new ObjectId(userId), performedAt: new Date(),
      testId: t.testId ?? null, testName: t.testName, procedure: t.procedure ?? null, expectedResult: t.expectedResult ?? null,
      actualResult: t.actualResult, outcome: t.outcome, measurements: t.measurements ?? [], userNotes: t.userNotes ?? null,
      evidenceAssets: t.evidenceAssets ?? [], relatedRevision: t.relatedRevision ?? p.currentRevision, source: t.source,
    };
    await this.tests().insertOne(doc);
    await this.projects.recordEvent(p._id, "test_recorded", `${t.source === "simulation" ? "Simulation" : "Test"}: ${t.testName}: ${t.outcome}`, userId);
    return toTest(doc);
  }

  async listIssues(projectId: string, userId: string) {
    const p = await this.projects.assertReadable(projectId, userId);
    return (await this.issues().find({ projectId: p._id }).sort({ reportedAt: -1 }).limit(200).toArray()).map(toIssue);
  }

  async reportIssue(projectId: string, userId: string, input: unknown): Promise<TroubleshootingIssue> {
    const p = await this.projects.assertWritable(projectId, userId);
    const r = reportIssueSchema.parse(input);
    const deviceLog = r.deviceLog?.trim() ? r.deviceLog : null;
    const doc: IssueDoc = {
      _id: new ObjectId(), projectId: p._id, createdBy: new ObjectId(userId), reportedAt: new Date(),
      stage: r.stage, description: r.description, measurements: r.measurements ?? [], compilerOutput: r.compilerOutput ?? null,
      possibleCauses: [], diagnosticChecks: [], status: "open", resolution: null,
      deviceLog, logFindings: deviceLog ? analyzeDeviceLog(deviceLog, await this.moduleModel(p._id)) : [], suspectModules: [],
    };
    await this.issues().insertOne(doc);
    await this.projects.recordEvent(p._id, "issue_reported", `Problem reported (${r.stage})`, userId);
    return toIssue(doc);
  }

  /** The board's module model, if the project has a valid one. */
  private async moduleModel(projectId: ObjectId): Promise<ModuleModel | null> {
    const f = await new FilesService(this.db).readByPath(projectId, MODULES_PATH);
    if (!f) return null;
    try {
      const r = moduleModelSchema.safeParse(JSON.parse(f.content));
      return r.success ? r.data : null;
    } catch {
      return null;
    }
  }

  private async issue(projectId: ObjectId, issueId: string) {
    if (!ObjectId.isValid(issueId)) throw notFound("Issue not found");
    const d = await this.issues().findOne({ _id: new ObjectId(issueId), projectId });
    if (!d) throw notFound("Issue not found");
    return d;
  }

  /** Ask the AI for ranked causes and checks, using the project's circuit and firmware as context. */
  async diagnose(projectId: string, issueId: string, userId: string): Promise<TroubleshootingIssue> {
    const p = await this.projects.assertWritable(projectId, userId);
    const d = await this.issue(p._id, issueId);
    const registry = this.injected ?? (await new CredentialsService(this.db).registryFor(userId));
    if (!registry.anyAvailable()) throw new HttpError(503, "AI_UNAVAILABLE", "No AI provider configured. You can still record checks and results manually.");
    const files = await new FilesService(this.db).listInternal(p._id);
    const pick = (path: string) => files.find((f) => f.path === path)?.content.slice(0, 6000) ?? "(none)";
    const model = await this.moduleModel(p._id);
    const modules = model?.modules.map((m) => `- ${m.id}: ${m.name} (${m.role})${m.status !== "unknown" ? `, user says ${m.status}` : ""}${m.parts.length ? `, parts ${m.parts.join(", ")}` : ""}`).join("\n");
    const findings = (d.logFindings ?? []).map((f) => `- ${f.title}: ${f.evidence.join(" | ")}`).join("\n");
    const prompt = `Project: ${p.title}\nBrief: ${p.description.slice(0, 1500)}\nStage: ${d.stage}\nProblem: ${d.description}\nMeasurements: ${JSON.stringify(d.measurements)}\n${d.compilerOutput ? `Compiler output:\n${d.compilerOutput.slice(0, 4000)}\n` : ""}${d.deviceLog ? `Device serial log (last part, read from the device):\n${d.deviceLog.slice(-6000)}\n` : ""}${findings ? `Known failure messages found in the log:\n${findings}\n` : ""}${modules ? `Board modules (hardware/modules.json):\n${modules}\n` : ""}Circuit (JSON):\n${pick("hardware/circuit.json")}\nFirmware:\n${pick("firmware/main/main.ino")}\n\nReturn JSON: {"possibleCauses": ["most likely first"], "suspectModules": ["module ids from the list above, most likely first; empty if there is no list"], "checks": [{"description": "what to check", "how": "step-by-step, with expected readings", "safety": "warning or null"}]}. Base causes on the log lines where you can and quote them. Rank checks from safest/cheapest to most involved. Never suggest probing mains voltage; if the problem involves mains, batteries over 12 V, or heat, put a safety warning and recommend a qualified person.`;
    try {
      const res = await registry.chat({
        capability: "reasoning",
        messages: [{ role: "system", content: "You are a careful hardware troubleshooting assistant. Be concrete. Do not invent measurements." }, { role: "user", content: prompt }],
        json: true, maxTokens: 3000,
      });
      const out = parseJsonObject(res.content) as { possibleCauses?: unknown[]; suspectModules?: unknown[]; checks?: { description?: unknown; how?: unknown; safety?: unknown }[] };
      // Only module ids that really exist on this board; anything else the model made up is dropped.
      const known = new Set(model?.modules.map((m) => m.id) ?? []);
      const suspectModules = [...new Set((Array.isArray(out.suspectModules) ? out.suspectModules : []).map(String))].filter((id) => known.has(id)).slice(0, 5);
      const causes = (out.possibleCauses ?? []).map(String).slice(0, 10);
      const checks = (out.checks ?? []).filter((c) => c?.description).slice(0, 12).map((c, i) => ({
        id: `c${i + 1}`, description: String(c.description).slice(0, 500), how: String(c.how ?? "").slice(0, 2000),
        safety: c.safety ? String(c.safety).slice(0, 500) : null, result: null,
      }));
      if (!checks.length) throw new HttpError(502, "AI_PROVIDER_ERROR", "The model did not return any diagnostic checks");
      const next = await this.issues().findOneAndUpdate({ _id: d._id }, { $set: { possibleCauses: causes, diagnosticChecks: checks, suspectModules, status: "diagnosing" } }, { returnDocument: "after" });
      return toIssue(next!);
    } catch (err) {
      if (err instanceof AiUnavailableError) throw new HttpError(503, "AI_UNAVAILABLE", err.message);
      if (err instanceof AiProviderError) throw new HttpError(502, "AI_PROVIDER_ERROR", err.message);
      throw err;
    }
  }

  async recordCheck(projectId: string, issueId: string, checkId: string, userId: string, input: unknown) {
    const p = await this.projects.assertWritable(projectId, userId);
    const { result } = recordCheckResultSchema.parse(input);
    const d = await this.issue(p._id, issueId);
    if (!d.diagnosticChecks.some((c) => c.id === checkId)) throw notFound("Check not found");
    const next = await this.issues().findOneAndUpdate(
      { _id: d._id, "diagnosticChecks.id": checkId },
      { $set: { "diagnosticChecks.$.result": result } },
      { returnDocument: "after" },
    );
    return toIssue(next!);
  }

  async updateIssue(projectId: string, issueId: string, userId: string, input: unknown) {
    const p = await this.projects.assertWritable(projectId, userId);
    const u = updateIssueSchema.parse(input);
    const d = await this.issue(p._id, issueId);
    const next = await this.issues().findOneAndUpdate({ _id: d._id }, { $set: { status: u.status, resolution: u.resolution ?? d.resolution } }, { returnDocument: "after" });
    if (u.status === "resolved") await this.projects.recordEvent(p._id, "issue_resolved", `Problem resolved: ${d.description.slice(0, 80)}`, userId);
    return toIssue(next!);
  }
}
