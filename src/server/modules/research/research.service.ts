import { ObjectId, type Db } from "mongodb";
import { ResearchRepository, type ResearchReportDoc } from "./research.repository.js";
import { ProjectRepository } from "../projects/project.repository.js";
import { AiUnavailableError } from "../../ai/registry.js";
import { AiProviderError, type AiAttachment } from "../../ai/types.js";
import { UploadService } from "../uploads/upload.service.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { updateTaskProgress } from "../../queues/index.js";
import { oid } from "../../utils/index.js";
import type { ResearchReport } from "@meknovia/shared";

function toReport(doc: ResearchReportDoc): ResearchReport {
  return {
    id: oid(doc._id),
    projectId: oid(doc.projectId),
    revision: doc.revision,
    whatItIs: doc.whatItIs,
    developer: doc.developer,
    historicalBackground: doc.historicalBackground,
    howItWorked: doc.howItWorked,
    originalArchitecture: doc.originalArchitecture,
    knownImplementations: doc.knownImplementations,
    availableDocuments: doc.availableDocuments,
    missingInformation: doc.missingInformation,
    knownLimitations: doc.knownLimitations,
    proposedApproach: doc.proposedApproach,
    sources: doc.sources,
    status: doc.status,
    sourceTaskId: doc.sourceTaskId,
    createdBy: oid(doc.createdBy),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

/**
 * Extract a JSON object from model output. Handles providers without a JSON
 * mode that wrap the object in prose or a ```json fence. Falls back to treating
 * the text as the "what it is" field rather than discarding it.
 */
export function parseJsonObject(text: string): Record<string, unknown> {
  const candidates = [text, text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1], text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)];
  for (const c of candidates) {
    if (!c) continue;
    try {
      const v = JSON.parse(c);
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* try the next candidate */
    }
  }
  return { whatItIs: text };
}

const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024;

export class ResearchService {
  private repo: ResearchRepository;
  private projectRepo: ProjectRepository;
  private uploads: UploadService;
  constructor(private db: Db) {
    this.repo = new ResearchRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.uploads = new UploadService(db);
  }

  /**
   * Up to 3 of the newest original photos/sketches/PDFs (≤ 15 MB total) for a
   * vision-capable provider. Failing to load evidence never fails the research.
   */
  private async loadEvidence(projectId: string, userId: string, vision: boolean): Promise<AiAttachment[]> {
    if (!vision) return [];
    try {
      const assets = await this.uploads.list(projectId, userId, { kind: "original_upload" });
      const picked: string[] = [];
      let bytes = 0;
      for (const a of assets) {
        if (picked.length === 3) break;
        if ((a.fileKind === "image" || a.fileKind === "pdf") && bytes + a.size <= MAX_EVIDENCE_BYTES) {
          picked.push(a.id);
          bytes += a.size;
        }
      }
      return await this.uploads.loadForAi(projectId, picked, MAX_EVIDENCE_BYTES);
    } catch (err) {
      console.error("[research] could not load uploaded evidence:", err);
      return [];
    }
  }

  async getLatest(projectId: string): Promise<ResearchReport | null> {
    if (!ObjectId.isValid(projectId)) return null;
    const doc = await this.repo.getLatest(new ObjectId(projectId));
    return doc ? toReport(doc) : null;
  }

  /**
   * Run research for a project. If an AI provider is configured, it generates
   * a structured report. If not, it produces an honest "unavailable" scaffold
   * that clearly labels the result as not researched — never fabricated.
   */
  async runResearch(
    projectId: string,
    userId: string,
    taskId: string,
    prompt?: string,
    attempt: { current: number; max: number } = { current: 1, max: 1 },
  ): Promise<void> {
    const project = await this.projectRepo.findById(projectId);
    if (!project) {
      // Permanent failure — not worth retrying.
      await updateTaskProgress(taskId, { status: "failed", error: "Project not found" });
      return;
    }

    // Idempotent across retries: reuse this task's report instead of adding
    // a new revision for each attempt.
    const report =
      (await this.repo.findByTaskId(taskId)) ??
      (await this.repo.createPending(new ObjectId(projectId), new ObjectId(userId)));
    await updateTaskProgress(taskId, {
      status: "active",
      progress: 5,
      message:
        attempt.current > 1
          ? `Retrying (attempt ${attempt.current} of ${attempt.max})`
          : "Reading project description",
    });
    await this.repo.update(report._id, { status: "running", sourceTaskId: taskId });
    if (attempt.current === 1) {
      await this.projectRepo.logEvent(new ObjectId(projectId), "research_started", "Research task started", new ObjectId(userId), { taskId });
    }

    const registry = await new CredentialsService(this.db).registryFor(userId);

    if (!registry.anyAvailable()) {
      // Honest unavailable state — never fabricate citations or historical facts.
      await updateTaskProgress(taskId, { progress: 50, message: "No AI provider configured" });
      await this.repo.update(report._id, {
        status: "completed",
        whatItIs: project.title,
        historicalBackground: null,
        howItWorked: null,
        missingInformation: [
          "No AI research provider is configured. Configure an AI provider key (OpenAI, Anthropic, or Google) to generate automated research.",
        ],
        proposedApproach: `To research "${project.title}", configure an AI provider in Settings or add your own findings manually in this report.`,
        sources: [],
      });
      await updateTaskProgress(taskId, {
        status: "completed",
        progress: 100,
        message: "Research scaffold created (no AI provider — manual research required)",
      });
      await this.projectRepo.logEvent(new ObjectId(projectId), "research_completed", "Research scaffold created (AI unavailable)", new ObjectId(userId));
      return;
    }

    try {
      await updateTaskProgress(taskId, { progress: 20, message: "Preparing the research request" });
      const systemPrompt = `You are Meknovia's research engine. Produce a structured research report about the user's project as JSON. Never fabricate citations, dates, or historical facts. Classify every claim. If information is unknown, say so explicitly.`;
      const userPrompt = `Project title: ${project.title}\nType: ${project.type}\nDescription: ${project.description}${prompt ? `\nAdditional request: ${prompt}` : ""}\n\nReturn JSON with keys: whatItIs, developer, historicalBackground, howItWorked, originalArchitecture, knownImplementations, availableDocuments (array), missingInformation (array), knownLimitations (array), proposedApproach. Mark uncertainty in the text.`;

      // Let the model look at what the user uploaded (photos, sketches, patents).
      const evidence = await this.loadEvidence(projectId, userId, registry.supports("vision"));
      if (evidence.length) {
        await updateTaskProgress(taskId, { progress: 30, message: `Examining ${evidence.length} uploaded file(s)` });
      }
      const evidenceNote = evidence.length
        ? `\n\nAttached are ${evidence.length} file(s) the user uploaded: ${evidence.map((e) => e.name).join(", ")}. Describe what they show and use them as evidence. State uncertainty about anything unclear (e.g. component values in a blurry photo).`
        : "";

      await updateTaskProgress(taskId, { progress: 40, message: "Generating the research report" });
      const response = await registry.chat({
        capability: "reasoning",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt + evidenceNote },
        ],
        attachments: evidence,
        maxTokens: 4096,
        json: true,
      });

      await updateTaskProgress(taskId, { progress: 80, message: "Processing research results" });
      const parsed = parseJsonObject(response.content);

      await this.repo.update(report._id, {
        status: "completed",
        whatItIs: String(parsed.whatItIs ?? project.title),
        developer: parsed.developer ? String(parsed.developer) : null,
        historicalBackground: parsed.historicalBackground ? String(parsed.historicalBackground) : null,
        howItWorked: parsed.howItWorked ? String(parsed.howItWorked) : null,
        originalArchitecture: parsed.originalArchitecture ? String(parsed.originalArchitecture) : null,
        knownImplementations: parsed.knownImplementations ? String(parsed.knownImplementations) : null,
        availableDocuments: Array.isArray(parsed.availableDocuments) ? parsed.availableDocuments.map(String) : [],
        missingInformation: Array.isArray(parsed.missingInformation) ? parsed.missingInformation.map(String) : ["Verify all AI-generated claims against primary sources."],
        knownLimitations: Array.isArray(parsed.knownLimitations) ? parsed.knownLimitations.map(String) : [],
        proposedApproach: parsed.proposedApproach ? String(parsed.proposedApproach) : null,
        sources: [],
      });

      await updateTaskProgress(taskId, {
        status: "completed",
        progress: 100,
        message: "Research report generated",
        provider: response.provider,
        model: response.model,
        tokensIn: response.tokensIn,
        tokensOut: response.tokensOut,
        costUsd: response.costUsd,
      });
      await this.projectRepo.logEvent(new ObjectId(projectId), "research_completed", "Research report generated", new ObjectId(userId), { taskId });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Research failed";
      // Missing provider, bad key, or bad request are permanent; timeouts,
      // rate limits and 5xx are retryable.
      const transient =
        err instanceof AiProviderError ? err.retryable : !(err instanceof AiUnavailableError);
      const retryable = transient && attempt.current < attempt.max;
      if (retryable) {
        await updateTaskProgress(taskId, {
          status: "active",
          message: `Attempt ${attempt.current} failed: ${message}. Will retry.`,
          error: message,
        });
        throw err; // Let BullMQ retry with exponential backoff.
      }
      // Final failure: the project itself is untouched; only this report is marked failed.
      await this.repo.update(report._id, { status: "failed" });
      await updateTaskProgress(taskId, { status: "failed", progress: 100, error: message });
      await this.projectRepo.logEvent(new ObjectId(projectId), "research_failed", `Research failed: ${message}`, new ObjectId(userId));
    }
  }
}
