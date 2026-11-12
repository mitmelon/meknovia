import { ObjectId, type Db } from "mongodb";
import {
  MAX_FILE_BYTES,
  STRUCTURED_FILES,
  createProjectFileSchema,
  filePathSchema,
  kindForPath,
  languageForPath,
  renameProjectFileSchema,
  updateProjectFileSchema,
  type FileOrigin,
  type FileRevision,
  type FileVerification,
  type ProjectFile,
  type ProjectFileEntry,
  type ProjectFileKind,
} from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { HttpError, badRequest, conflict, notFound, oid } from "../../utils/index.js";
import { ProjectService } from "../projects/project.service.js";

export interface FileDoc {
  _id: ObjectId;
  projectId: ObjectId;
  path: string;
  kind: ProjectFileKind;
  language: string;
  content: string;
  size: number;
  revision: number;
  origin: FileOrigin;
  verification: FileVerification;
  sourceTaskId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface RevisionDoc {
  _id: ObjectId;
  fileId: ObjectId;
  projectId: ObjectId;
  revision: number;
  content: string;
  origin: FileOrigin;
  message: string | null;
  createdBy: ObjectId | null;
  createdAt: Date;
}

const MAX_FILES = 300;
const MAX_REVISIONS_KEPT = 50;

const toFile = (d: FileDoc): ProjectFile => ({
  id: oid(d._id),
  projectId: oid(d.projectId),
  path: d.path,
  kind: d.kind,
  language: d.language,
  content: d.content,
  size: d.size,
  revision: d.revision,
  origin: d.origin,
  verification: d.verification,
  sourceTaskId: d.sourceTaskId,
  updatedAt: d.updatedAt.toISOString(),
});

const toEntry = (d: FileDoc): ProjectFileEntry => {
  const { content: _c, ...rest } = toFile(d);
  return rest;
};

/** Validate structured files (price list, circuit, assembly, build config). */
export function validateFileContent(path: string, content: string): void {
  if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) {
    throw new HttpError(413, "FILE_TOO_LARGE", `Files are limited to ${MAX_FILE_BYTES / 1024} KB`);
  }
  const spec = STRUCTURED_FILES.find((s) => s.match(path));
  if (!spec) return;
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch (err) {
    throw new HttpError(400, "INVALID_JSON", `${path} is not valid JSON: ${(err as Error).message}`);
  }
  const res = spec.schema.safeParse(json);
  if (!res.success) {
    throw new HttpError(400, "INVALID_FILE_FORMAT", `${path} doesn't match its format`, res.error.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message })));
  }
}

/**
 * Project files: the project's editable source tree. Every save creates a
 * revision; saves carry the revision they were based on so concurrent edits
 * are rejected instead of silently overwritten.
 */
export class FilesService {
  private projects: ProjectService;
  constructor(private db: Db) {
    this.projects = new ProjectService(db);
  }

  private col() {
    return this.db.collection<FileDoc>(COLLECTIONS.projectFiles);
  }
  private revs() {
    return this.db.collection<RevisionDoc>(COLLECTIONS.projectFileRevisions);
  }

  async list(projectId: string, userId: string): Promise<ProjectFileEntry[]> {
    const p = await this.projects.assertReadable(projectId, userId);
    const docs = await this.col().find({ projectId: p._id }, { projection: { content: 0 } }).sort({ path: 1 }).toArray();
    return docs.map((d) => toEntry({ ...d, content: "" } as FileDoc));
  }

  private async doc(projectId: ObjectId, fileId: string): Promise<FileDoc> {
    if (!ObjectId.isValid(fileId)) throw notFound("File not found");
    const d = await this.col().findOne({ _id: new ObjectId(fileId), projectId });
    if (!d) throw notFound("File not found");
    return d;
  }

  async get(projectId: string, fileId: string, userId: string): Promise<ProjectFile> {
    const p = await this.projects.assertReadable(projectId, userId);
    return toFile(await this.doc(p._id, fileId));
  }

  /** Internal read by path (caller authorized). */
  async readByPath(projectId: ObjectId, path: string): Promise<ProjectFile | null> {
    const d = await this.col().findOne({ projectId, path });
    return d ? toFile(d) : null;
  }

  async listInternal(projectId: ObjectId): Promise<ProjectFile[]> {
    return (await this.col().find({ projectId }).sort({ path: 1 }).toArray()).map(toFile);
  }

  async create(projectId: string, userId: string, input: unknown): Promise<ProjectFile> {
    const p = await this.projects.assertWritable(projectId, userId);
    const { path, content } = createProjectFileSchema.parse(input);
    validateFileContent(path, content);
    if ((await this.col().countDocuments({ projectId: p._id })) >= MAX_FILES) throw badRequest(`Projects are limited to ${MAX_FILES} files`);
    if (await this.col().findOne({ projectId: p._id, path })) throw conflict(`${path} already exists`);
    const doc = await this.insert(p._id, path, content, "user", "draft", null, new ObjectId(userId), "Created");
    await this.projects.recordEvent(p._id, "file_created", `Created ${path}`, userId);
    return toFile(doc);
  }

  private async insert(projectId: ObjectId, path: string, content: string, origin: FileOrigin, verification: FileVerification, taskId: string | null, by: ObjectId | null, message: string) {
    const now = new Date();
    const doc: FileDoc = {
      _id: new ObjectId(), projectId, path, kind: kindForPath(path), language: languageForPath(path),
      content, size: Buffer.byteLength(content, "utf8"), revision: 1, origin, verification,
      sourceTaskId: taskId, createdAt: now, updatedAt: now,
    };
    await this.col().insertOne(doc);
    await this.snapshot(doc, by, message);
    return doc;
  }

  private async snapshot(d: FileDoc, by: ObjectId | null, message: string | null) {
    await this.revs().insertOne({
      _id: new ObjectId(), fileId: d._id, projectId: d.projectId, revision: d.revision, content: d.content,
      origin: d.origin, message, createdBy: by, createdAt: d.updatedAt,
    });
    // Keep the newest N revisions per file.
    const old = await this.revs().find({ fileId: d._id }).sort({ revision: -1 }).skip(MAX_REVISIONS_KEPT).project({ _id: 1 }).toArray();
    if (old.length) await this.revs().deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }

  async update(projectId: string, fileId: string, userId: string, input: unknown): Promise<ProjectFile> {
    const p = await this.projects.assertWritable(projectId, userId);
    const u = updateProjectFileSchema.parse(input);
    const cur = await this.doc(p._id, fileId);
    validateFileContent(cur.path, u.content);
    if (u.content === cur.content) return toFile(cur);
    const next = await this.col().findOneAndUpdate(
      { _id: cur._id, revision: u.baseRevision },
      {
        $set: {
          content: u.content, size: Buffer.byteLength(u.content, "utf8"), origin: "user",
          // An edited file is no longer the thing that was compiled/simulated.
          verification: "draft", updatedAt: new Date(),
        },
        $inc: { revision: 1 },
      },
      { returnDocument: "after" },
    );
    if (!next) {
      throw new HttpError(409, "REVISION_CONFLICT", `This file changed since you opened it (now revision ${cur.revision}). Reload to see the latest version.`, { currentRevision: cur.revision });
    }
    await this.snapshot(next, new ObjectId(userId), u.message ?? null);
    return toFile(next);
  }

  async rename(projectId: string, fileId: string, userId: string, input: unknown): Promise<ProjectFile> {
    const p = await this.projects.assertWritable(projectId, userId);
    const { path } = renameProjectFileSchema.parse(input);
    const cur = await this.doc(p._id, fileId);
    if (path === cur.path) return toFile(cur);
    validateFileContent(path, cur.content);
    if (await this.col().findOne({ projectId: p._id, path })) throw conflict(`${path} already exists`);
    const next = await this.col().findOneAndUpdate(
      { _id: cur._id },
      { $set: { path, kind: kindForPath(path), language: languageForPath(path), updatedAt: new Date() } },
      { returnDocument: "after" },
    );
    await this.projects.recordEvent(p._id, "file_renamed", `Renamed ${cur.path} → ${path}`, userId);
    return toFile(next!);
  }

  async remove(projectId: string, fileId: string, userId: string): Promise<void> {
    const p = await this.projects.assertWritable(projectId, userId);
    const cur = await this.doc(p._id, fileId);
    await this.col().deleteOne({ _id: cur._id });
    await this.revs().deleteMany({ fileId: cur._id });
    await this.projects.recordEvent(p._id, "file_deleted", `Deleted ${cur.path}`, userId);
  }

  async revisions(projectId: string, fileId: string, userId: string): Promise<FileRevision[]> {
    const p = await this.projects.assertReadable(projectId, userId);
    const cur = await this.doc(p._id, fileId);
    const docs = await this.revs().find({ fileId: cur._id }).sort({ revision: -1 }).limit(MAX_REVISIONS_KEPT).toArray();
    return docs.map((r) => ({ revision: r.revision, origin: r.origin, message: r.message, size: Buffer.byteLength(r.content), createdAt: r.createdAt.toISOString() }));
  }

  async revisionContent(projectId: string, fileId: string, revision: number, userId: string): Promise<{ revision: number; content: string }> {
    const p = await this.projects.assertReadable(projectId, userId);
    const cur = await this.doc(p._id, fileId);
    const r = await this.revs().findOne({ fileId: cur._id, revision });
    if (!r) throw notFound("Revision not found");
    return { revision: r.revision, content: r.content };
  }

  /**
   * Agent/system write. Creates the file or adds a new revision. Content is
   * validated exactly like a user save, so invalid model output is rejected.
   */
  async writeAsAgent(input: {
    projectId: ObjectId; path: string; content: string; taskId: string | null;
    origin?: FileOrigin; verification?: FileVerification; message: string;
  }): Promise<ProjectFile> {
    filePathSchema.parse(input.path);
    validateFileContent(input.path, input.content);
    const origin = input.origin ?? "agent";
    const verification = input.verification ?? "generated";
    const cur = await this.col().findOne({ projectId: input.projectId, path: input.path });
    if (!cur) {
      return toFile(await this.insert(input.projectId, input.path, input.content, origin, verification, input.taskId, null, input.message));
    }
    if (cur.content === input.content) return toFile(cur);
    const next = await this.col().findOneAndUpdate(
      { _id: cur._id },
      {
        $set: { content: input.content, size: Buffer.byteLength(input.content), origin, verification, sourceTaskId: input.taskId, updatedAt: new Date() },
        $inc: { revision: 1 },
      },
      { returnDocument: "after" },
    );
    await this.snapshot(next!, null, input.message);
    return toFile(next!);
  }

  /** Raise verification only if the file is still at the revision that was checked. */
  async setVerification(projectId: ObjectId, path: string, revision: number, verification: FileVerification): Promise<boolean> {
    const res = await this.col().updateOne({ projectId, path, revision }, { $set: { verification } });
    return res.modifiedCount === 1;
  }
}
