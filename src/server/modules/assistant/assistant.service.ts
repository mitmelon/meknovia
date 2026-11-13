import { ObjectId, type Db } from "mongodb";
import {
  sendAssistantMessageSchema,
  type AiProvider,
  type AssistantMessage,
  type AssistantReply,
} from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { AiUnavailableError, type AiRegistry } from "../../ai/registry.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { AiProviderError } from "../../ai/types.js";
import { BuildService } from "../build/build.service.js";
import { createTaskRecord, updateTaskProgress } from "../../queues/index.js";
import { HttpError, oid } from "../../utils/index.js";
import { ProjectService } from "../projects/project.service.js";
import { AuthService } from "../auth/auth.service.js";
import { ResearchService } from "../research/research.service.js";
import { UploadService } from "../uploads/upload.service.js";
import { HardwareService } from "../hardware/hardware.service.js";
import { FilesService } from "../files/files.service.js";
import { buildSystemPrompt } from "./assistant.context.js";

interface MessageDoc {
  _id: ObjectId;
  projectId: ObjectId;
  userId: ObjectId;
  role: "user" | "assistant";
  content: string;
  section: string | null;
  assetIds: string[];
  provider: AiProvider | null;
  model: string | null;
  createdAt: Date;
}

const HISTORY_TURNS = 10;
const MAX_ATTACHMENT_BYTES = 18 * 1024 * 1024;

function toMessage(d: MessageDoc): AssistantMessage {
  return {
    id: oid(d._id),
    projectId: oid(d.projectId),
    role: d.role,
    content: d.content,
    section: d.section,
    assetIds: d.assetIds,
    provider: d.provider,
    model: d.model,
    createdAt: d.createdAt.toISOString(),
  };
}

/**
 * The per-project assistant. Answers with the project's structured context
 * through the AI registry. If no provider is configured it says so (503)
 * instead of producing a placeholder reply. Messages are stored only after a
 * real answer, so the history never contains fake turns.
 */
export class AssistantService {
  private projects: ProjectService;
  private auth: AuthService;
  private research: ResearchService;
  private uploads: UploadService;
  private hardware: HardwareService;

  constructor(private db: Db, private injected?: AiRegistry) {
    this.projects = new ProjectService(db);
    this.auth = new AuthService(db);
    this.research = new ResearchService(db);
    this.uploads = new UploadService(db);
    this.hardware = new HardwareService(db);
  }

  private col() {
    return this.db.collection<MessageDoc>(COLLECTIONS.assistantMessages);
  }

  async history(projectId: string, userId: string): Promise<AssistantMessage[]> {
    const project = await this.projects.assertReadable(projectId, userId);
    const docs = await this.col().find({ projectId: project._id }).sort({ createdAt: -1 }).limit(100).toArray();
    return docs.reverse().map(toMessage);
  }

  async clear(projectId: string, userId: string): Promise<void> {
    const project = await this.projects.assertWritable(projectId, userId);
    await this.col().deleteMany({ projectId: project._id });
  }

  async send(projectId: string, userId: string, input: unknown): Promise<AssistantReply> {
    const project = await this.projects.assertWritable(projectId, userId);
    const p = sendAssistantMessageSchema.parse(input);

    const registry = this.injected ?? (await new CredentialsService(this.db).registryFor(userId));
    if (!registry.anyAvailable()) {
      throw new HttpError(
        503,
        "AI_UNAVAILABLE",
        "No AI provider is configured on the server. Add GOOGLE_API_KEY or META_API_KEY (or another provider) to enable the assistant.",
      );
    }

    const [user, research, assets, devices, recent, attachments] = await Promise.all([
      this.auth.getProfile(userId),
      this.research.getLatest(projectId),
      this.uploads.list(projectId, userId, {}),
      this.hardware.listForContext(project._id),
      this.col().find({ projectId: project._id }).sort({ createdAt: -1 }).limit(HISTORY_TURNS).toArray(),
      this.uploads.loadForAi(projectId, p.assetIds ?? [], MAX_ATTACHMENT_BYTES),
    ]);

    const files = await new FilesService(this.db).listInternal(project._id);
    const open = p.filePath ? files.find((f) => f.path === p.filePath) ?? null : null;
    const system = buildSystemPrompt({
      project, user, research, assets, devices, section: p.section, serialLog: p.serialLog,
      files: files.map((f) => ({ path: f.path, verification: f.verification, origin: f.origin })),
      openFile: open ? { path: open.path, revision: open.revision, content: open.content } : null,
      build: await new BuildService(this.db).contextFor(project._id),
    });

    const taskId = await createTaskRecord({ projectId, userId, taskType: "assistant" });
    await updateTaskProgress(taskId, { status: "active", progress: 10, message: "Asking the assistant" });

    try {
      const res = await registry.chat({
        capability: p.mode ?? "reasoning",
        messages: [
          { role: "system", content: system },
          ...recent.reverse().map((m) => ({ role: m.role, content: m.content })),
          { role: "user", content: p.message },
        ],
        attachments,
        maxTokens: 4096,
      });

      const now = Date.now();
      const userDoc: MessageDoc = {
        _id: new ObjectId(), projectId: project._id, userId: new ObjectId(userId), role: "user",
        content: p.message, section: p.section ?? null, assetIds: p.assetIds ?? [],
        provider: null, model: null, createdAt: new Date(now),
      };
      const replyDoc: MessageDoc = {
        _id: new ObjectId(), projectId: project._id, userId: new ObjectId(userId), role: "assistant",
        content: res.content, section: p.section ?? null, assetIds: [],
        provider: res.provider, model: res.model, createdAt: new Date(now + 1),
      };
      await this.col().insertMany([userDoc, replyDoc]);
      await updateTaskProgress(taskId, {
        status: "completed", progress: 100, message: "Answered",
        provider: res.provider, model: res.model, tokensIn: res.tokensIn, tokensOut: res.tokensOut, costUsd: res.costUsd,
      });
      return { userMessage: toMessage(userDoc), reply: toMessage(replyDoc) };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Assistant request failed";
      await updateTaskProgress(taskId, { status: "failed", progress: 100, error: message });
      if (err instanceof AiUnavailableError) throw new HttpError(503, "AI_UNAVAILABLE", message);
      if (err instanceof AiProviderError) throw new HttpError(502, "AI_PROVIDER_ERROR", message, { provider: err.provider, retryable: err.retryable });
      throw err;
    }
  }
}
