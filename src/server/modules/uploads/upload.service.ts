import { createHash } from "node:crypto";
import { Readable, Transform, type TransformCallback } from "node:stream";
import { ObjectId, type Db } from "mongodb";
import {
  ASSET_CATEGORIES,
  UPLOAD_LIMITS,
  generateImageSchema,
  updateAssetSchema,
  type AssetCategory,
  type FileKind,
  type ProjectAsset,
} from "@meknovia/shared";
import { getStorage, type StorageAdapter } from "../../storage/index.js";
import { ProjectService } from "../projects/project.service.js";
import { HttpError, badRequest, notFound, oid } from "../../utils/index.js";
import { UploadRepository, type AssetDoc } from "./upload.repository.js";
import { SNIFF_BYTES, detectFileType, kindForExtension } from "./file-type.js";
import type { AiAttachment } from "../../ai/types.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { createTaskRecord, getQueue, updateTaskProgress } from "../../queues/index.js";

const MAX_IMAGE_REFERENCE_BYTES = 15 * 1024 * 1024;

export function toAsset(doc: AssetDoc): ProjectAsset {
  return {
    id: oid(doc._id),
    projectId: oid(doc.projectId),
    name: doc.name,
    mimeType: doc.mimeType,
    fileKind: doc.fileKind,
    size: doc.size,
    sha256: doc.sha256,
    category: doc.category,
    kind: doc.kind,
    description: doc.description,
    sourceTaskId: doc.sourceTaskId,
    uploadedBy: oid(doc.uploadedBy),
    uploadedAt: doc.uploadedAt.toISOString(),
  };
}

/** Display-safe filename: no path parts, no control characters. */
function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255) || "file";
}

function defaultCategory(kind: FileKind, filename: string): AssetCategory {
  if (kind === "image") return "photo";
  if (kind === "video") return "video";
  if (kind === "svg") return "drawing";
  if (kind === "pdf") return "document";
  return /\.(c|h|cpp|hpp|cc|ino|py|rs|js|ts|tsx|jsx|sh|go|java)$/i.test(filename) ? "source_code" : "document";
}

/** Counts bytes, hashes, keeps the first bytes for type detection, enforces a limit. */
class Meter extends Transform {
  size = 0;
  head = Buffer.alloc(0);
  private hash = createHash("sha256");
  constructor(private limit: number) {
    super();
  }
  override _transform(chunk: Buffer, _enc: BufferEncoding, cb: TransformCallback) {
    this.size += chunk.length;
    if (this.size > this.limit) {
      cb(new HttpError(413, "FILE_TOO_LARGE", `File exceeds the ${Math.round(this.limit / 1048576)} MB limit for this type`));
      return;
    }
    if (this.head.length < SNIFF_BYTES) {
      this.head = Buffer.concat([this.head, chunk.subarray(0, SNIFF_BYTES - this.head.length)]);
    }
    this.hash.update(chunk);
    cb(null, chunk);
  }
  digest() {
    return this.hash.digest("hex");
  }
}

export interface IncomingFile {
  filename: string;
  stream: Readable;
}

export class UploadService {
  private repo: UploadRepository;
  private projects: ProjectService;
  private storage: StorageAdapter;

  constructor(private db: Db, storage: StorageAdapter = getStorage()) {
    this.repo = new UploadRepository(db);
    this.projects = new ProjectService(db);
    this.storage = storage;
  }

  /** Throws unless the user may modify the project. */
  async assertWritable(projectId: string, userId: string) {
    return this.projects.assertWritable(projectId, userId);
  }

  /**
   * Store one uploaded file. The extension decides the allowed kind and size
   * limit; the content must then match that kind or the file is discarded.
   * Original uploads are never modified after this point.
   */
  async ingest(
    projectId: string,
    userId: string,
    file: IncomingFile,
    opts: { category?: string; description?: string } = {},
  ): Promise<ProjectAsset> {
    const name = cleanName(file.filename);
    const claimed = kindForExtension(name);
    if (!claimed) {
      file.stream.resume(); // drain so the multipart parser can continue
      throw new HttpError(415, "UNSUPPORTED_FILE_TYPE", `"${name}" is not a supported file type`);
    }
    const category = ASSET_CATEGORIES.includes(opts.category as AssetCategory)
      ? (opts.category as AssetCategory)
      : undefined;

    const assetId = new ObjectId();
    const storageKey = `projects/${projectId}/${oid(assetId)}`;
    const meter = new Meter(UPLOAD_LIMITS[claimed]);
    file.stream.on("error", (err) => meter.destroy(err));

    try {
      await this.storage.put(storageKey, file.stream.pipe(meter));
    } catch (err) {
      await this.storage.delete(storageKey);
      file.stream.resume();
      if ((err as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") {
        throw new HttpError(413, "FILE_TOO_LARGE", `"${name}" exceeds the maximum upload size`);
      }
      throw err;
    }

    const detected = detectFileType(name, meter.head);
    if (!detected || meter.size === 0) {
      await this.storage.delete(storageKey);
      throw new HttpError(
        415,
        "FILE_CONTENT_MISMATCH",
        meter.size === 0 ? `"${name}" is empty` : `"${name}" does not contain valid ${claimed} data`,
      );
    }

    const doc = await this.repo.insert({
      _id: assetId,
      projectId: new ObjectId(projectId),
      name,
      storageKey,
      mimeType: detected.mimeType,
      fileKind: detected.kind,
      size: meter.size,
      sha256: meter.digest(),
      category: category ?? defaultCategory(detected.kind, name),
      kind: "original_upload",
      description: opts.description?.slice(0, 2000) || null,
      sourceTaskId: null,
      uploadedBy: new ObjectId(userId),
      uploadedAt: new Date(),
    });
    return toAsset(doc);
  }

  /** Validate and enqueue an image render. Refuses up front if no provider can do it. */
  async queueImageGeneration(projectId: string, userId: string, input: unknown): Promise<string> {
    await this.projects.assertWritable(projectId, userId);
    const p = generateImageSchema.parse(input);
    if (!(await new CredentialsService(this.db).registryFor(userId)).supports("image_generation")) {
      throw new HttpError(503, "AI_UNAVAILABLE", "Image generation needs Muse Image: set META_API_KEY on the server.");
    }
    // Validate references now so the job doesn't fail later on a bad id.
    await this.loadForAi(projectId, p.referenceAssetIds ?? [], MAX_IMAGE_REFERENCE_BYTES);

    const taskId = await createTaskRecord({ projectId, userId, taskType: "image-generation" });
    await getQueue("image-generation").add(
      "image-generation",
      { projectId, userId, taskId, prompt: p.prompt, referenceAssetIds: p.referenceAssetIds ?? [] },
      { jobId: taskId, attempts: 2, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: 100, removeOnFail: 500 },
    );
    await updateTaskProgress(taskId, { status: "pending", message: "Queued for rendering" });
    return taskId;
  }

  /** Worker handler: render the image and store it as a generated asset. */
  async runImageGeneration(job: {
    projectId: string; userId: string; taskId: string; prompt: string; referenceAssetIds: string[];
  }): Promise<void> {
    const { projectId, userId, taskId } = job;
    await updateTaskProgress(taskId, { status: "active", progress: 15, message: "Rendering with Muse Image" });
    const references = await this.loadForAi(projectId, job.referenceAssetIds, MAX_IMAGE_REFERENCE_BYTES);
    const registry = await new CredentialsService(this.db).registryFor(userId);
    const image = await registry.generateImage({ prompt: job.prompt, references });
    await updateTaskProgress(taskId, { progress: 85, message: "Saving render" });
    const ext = image.mimeType.split("/")[1] ?? "img";
    const asset = await this.storeGenerated({
      projectId, userId, taskId,
      name: `concept-render-${Date.now()}.${ext}`,
      data: image.data,
      mimeType: image.mimeType,
      description: `AI-generated concept (${image.model}). Prompt: ${job.prompt}`,
    });
    await this.projects.recordEvent(new ObjectId(projectId), "image_generated", `Generated concept image ${asset.name}`, userId, { assetId: asset.id, taskId });
    await updateTaskProgress(taskId, {
      status: "completed", progress: 100, message: "Render saved to project files", resultRef: asset.id,
      provider: image.provider, model: image.model, tokensIn: image.tokensIn, tokensOut: image.tokensOut,
    });
  }

  /** Store a generated (non-original) file, e.g. a Muse Image render. */
  async storeGenerated(input: {
    projectId: string;
    userId: string;
    name: string;
    data: Buffer;
    mimeType: string;
    description: string;
    taskId: string;
  }): Promise<ProjectAsset> {
    const assetId = new ObjectId();
    const storageKey = `projects/${input.projectId}/${oid(assetId)}`;
    await this.storage.put(storageKey, Readable.from(input.data));
    const doc = await this.repo.insert({
      _id: assetId,
      projectId: new ObjectId(input.projectId),
      name: cleanName(input.name),
      storageKey,
      mimeType: input.mimeType,
      fileKind: "image",
      size: input.data.length,
      sha256: createHash("sha256").update(input.data).digest("hex"),
      category: "drawing",
      kind: "generated",
      description: input.description.slice(0, 2000),
      sourceTaskId: input.taskId,
      uploadedBy: new ObjectId(input.userId),
      uploadedAt: new Date(),
    });
    return toAsset(doc);
  }

  async recordUploadEvent(projectId: string, userId: string, assets: ProjectAsset[]) {
    if (assets.length === 0) return;
    await this.projects.recordEvent(
      new ObjectId(projectId),
      "assets_uploaded",
      assets.length === 1 ? `Uploaded ${assets[0]!.name}` : `Uploaded ${assets.length} files`,
      userId,
      { assetIds: assets.map((a) => a.id) },
    );
  }

  async list(projectId: string, userId: string, filter: Parameters<UploadRepository["list"]>[1]) {
    const project = await this.projects.assertReadable(projectId, userId);
    return (await this.repo.list(project._id, filter)).map(toAsset);
  }

  private async getDoc(projectId: string, assetId: string): Promise<AssetDoc> {
    if (!ObjectId.isValid(assetId)) throw notFound("Asset not found");
    const doc = await this.repo.findById(new ObjectId(projectId), new ObjectId(assetId));
    if (!doc) throw notFound("Asset not found");
    return doc;
  }

  /** Authorized access to an asset's bytes, with optional byte range. */
  async open(projectId: string, assetId: string, userId: string) {
    await this.projects.assertReadable(projectId, userId);
    const doc = await this.getDoc(projectId, assetId);
    const size = await this.storage.size(doc.storageKey);
    if (size === null) throw notFound("Asset file is missing from storage");
    return {
      asset: toAsset(doc),
      size,
      read: (range?: { start: number; end: number }) => this.storage.read(doc.storageKey, range),
    };
  }

  async update(projectId: string, assetId: string, userId: string, input: unknown): Promise<ProjectAsset> {
    const project = await this.projects.assertWritable(projectId, userId);
    const parsed = updateAssetSchema.parse(input);
    await this.getDoc(projectId, assetId);
    const updated = await this.repo.update(project._id, new ObjectId(assetId), parsed);
    if (!updated) throw notFound("Asset not found");
    return toAsset(updated);
  }

  async remove(projectId: string, assetId: string, userId: string): Promise<void> {
    const project = await this.projects.assertWritable(projectId, userId);
    const doc = await this.getDoc(projectId, assetId);
    await this.repo.delete(project._id, doc._id);
    await this.storage.delete(doc.storageKey);
    await this.projects.recordEvent(project._id, "asset_deleted", `Deleted ${doc.name}`, userId);
  }

  /**
   * Load assets as base64 attachments for an AI request. Only images, PDFs and
   * videos are sent; the caller's provider decides whether it can read them.
   */
  async loadForAi(projectId: string, assetIds: string[], maxTotalBytes: number): Promise<AiAttachment[]> {
    const ids = assetIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
    if (ids.length === 0) return [];
    const docs = await this.repo.findMany(new ObjectId(projectId), ids);
    if (docs.length !== ids.length) throw badRequest("One or more attached files were not found in this project");

    const total = docs.reduce((n, d) => n + d.size, 0);
    if (total > maxTotalBytes) {
      throw new HttpError(413, "ATTACHMENTS_TOO_LARGE", `Attached files total ${Math.round(total / 1048576)} MB; the limit is ${Math.round(maxTotalBytes / 1048576)} MB`);
    }
    const out: AiAttachment[] = [];
    for (const d of docs) {
      if (!["image", "pdf", "video"].includes(d.fileKind)) {
        throw badRequest(`"${d.name}" cannot be sent to the assistant (only images, PDFs and videos)`);
      }
      const chunks: Buffer[] = [];
      for await (const chunk of this.storage.read(d.storageKey)) chunks.push(chunk as Buffer);
      out.push({ mimeType: d.mimeType, data: Buffer.concat(chunks).toString("base64"), name: d.name });
    }
    return out;
  }
}
