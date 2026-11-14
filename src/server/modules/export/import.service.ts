import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { unzipSync } from "fflate";
import { ObjectId, type Db } from "mongodb";
import {
  ASSET_CATEGORIES, REVIEW_PATH, exportManifestSchema, filePathSchema, reviewSchema,
  type ExportManifest, type ImportResult, type Review,
} from "@meknovia/shared";
import { ProjectService } from "../projects/project.service.js";
import { FilesService, validateFileContent } from "../files/files.service.js";
import { UploadService } from "../uploads/upload.service.js";
import { HttpError, badRequest, oid } from "../../utils/index.js";

export const MAX_IMPORT_ZIP_BYTES = 60 * 1024 * 1024;
const MAX_ENTRIES = 900;
const MAX_UNCOMPRESSED = 150 * 1024 * 1024;
const MAX_UPLOADS = 40;

const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const text = new TextDecoder("utf-8", { fatal: true });

/** Open a ZIP defensively: bounded entry count and total size, and only the entries we ask for. */
function open(zip: Buffer, want: (name: string) => boolean): Record<string, Uint8Array> {
  if (zip.length < 22 || zip.readUInt32LE(0) !== 0x04034b50) throw badRequest("That isn't a ZIP file. Import a ZIP exported from MEKNOVIA.");
  let entries = 0;
  let total = 0;
  try {
    return unzipSync(new Uint8Array(zip), {
      filter: (f) => {
        if (++entries > MAX_ENTRIES) throw new HttpError(413, "IMPORT_TOO_BIG", `That ZIP has more than ${MAX_ENTRIES} entries.`);
        if (!want(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_UNCOMPRESSED) throw new HttpError(413, "IMPORT_TOO_BIG", "That ZIP expands to more than 150 MB, which is more than a project needs.");
        return true;
      },
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw badRequest("That ZIP couldn't be read. It may be damaged.");
  }
}

function readManifest(zip: Buffer, extra: (name: string) => boolean = () => false): { manifest: ExportManifest; root: string; entries: Record<string, Uint8Array> } {
  const entries = open(zip, (n) => /^[^/]+\/meknovia-export\.json$/.test(n) || extra(n));
  const names = Object.keys(entries).filter((n) => /^[^/]+\/meknovia-export\.json$/.test(n));
  if (names.length !== 1) throw badRequest("This ZIP doesn't look like a MEKNOVIA export (no meknovia-export.json). Export the project from MEKNOVIA and import that ZIP.");
  let json: unknown;
  try {
    json = JSON.parse(text.decode(entries[names[0]!]!));
  } catch {
    throw badRequest("meknovia-export.json in this ZIP isn't valid.");
  }
  const parsed = exportManifestSchema.safeParse(json);
  if (!parsed.success) throw badRequest("meknovia-export.json is from a different version or is damaged.", parsed.error.issues.slice(0, 5).map((i) => ({ path: i.path.join("."), message: i.message })));
  return { manifest: parsed.data, root: names[0]!.split("/")[0]!, entries };
}

/**
 * Bring a ZIP exported from MEKNOVIA in as a NEW private project, or take only
 * the review out of one. Everything is validated again as if typed in by hand;
 * nothing from the ZIP is trusted, including the evidence level it claims.
 */
export class ImportService {
  private projects: ProjectService;
  private files: FilesService;
  private uploads: UploadService;
  constructor(db: Db) {
    this.projects = new ProjectService(db);
    this.files = new FilesService(db);
    this.uploads = new UploadService(db);
  }

  async importZip(userId: string, zip: Buffer): Promise<ImportResult> {
    const { manifest, root, entries } = readManifest(zip, (n) => n.startsWith(`${(/^[^/]+/.exec(n) ?? [""])[0]}/files/`) || /^[^/]+\/uploads\//.test(n));
    const skipped: ImportResult["skipped"] = [];
    const changed: string[] = [];

    // Project files: decode, check path and format exactly as a save would, then keep.
    const accepted: { path: string; content: string }[] = [];
    for (const f of manifest.files) {
      const path = filePathSchema.safeParse(f.path);
      if (!path.success) { skipped.push({ path: f.path, reason: "not a valid project path" }); continue; }
      const raw = entries[`${root}/files/${f.path}`];
      if (!raw) { skipped.push({ path: f.path, reason: "listed in the export but missing from the ZIP" }); continue; }
      let content: string;
      try {
        content = text.decode(raw);
      } catch {
        skipped.push({ path: f.path, reason: "not a text file" });
        continue;
      }
      try {
        validateFileContent(f.path, content);
      } catch (err) {
        skipped.push({ path: f.path, reason: err instanceof HttpError ? err.message : "invalid" });
        continue;
      }
      if (sha(raw) !== f.sha256) changed.push(f.path);
      accepted.push({ path: f.path, content });
    }
    if (accepted.length === 0) throw badRequest("None of the files in this ZIP could be imported.", skipped.slice(0, 10));

    const project = await this.projects.createFrom(userId, {
      title: manifest.project.title,
      description: manifest.project.description || manifest.project.title,
      type: manifest.project.type,
      tags: manifest.project.tags,
      safetyHazards: manifest.project.safetyHazards,
      importedFrom: { exportedBy: manifest.exportedBy, exportedAt: manifest.exportedAt, sourceTitle: manifest.project.title, importedAt: new Date().toISOString() },
    });
    const pid = project.id;
    const projectOid = new ObjectId(pid);
    for (const f of accepted) {
      await this.files.writeAsAgent({ projectId: projectOid, path: f.path, content: f.content, taskId: null, origin: "imported", verification: "draft", message: `Imported${manifest.exportedBy ? ` from ${manifest.exportedBy}` : ""}` });
    }

    // Uploads go through the same checks as any upload: type by content, size limits.
    let uploaded = 0;
    for (const u of manifest.uploads.slice(0, MAX_UPLOADS)) {
      const raw = entries[`${root}/${u.zipPath}`];
      if (!raw) { skipped.push({ path: u.zipPath, reason: "listed in the export but missing from the ZIP" }); continue; }
      try {
        await this.uploads.ingest(pid, userId, { filename: u.name, stream: Readable.from([Buffer.from(raw)]) }, {
          category: ASSET_CATEGORIES.includes(u.category as (typeof ASSET_CATEGORIES)[number]) ? u.category : undefined,
          description: u.description ?? undefined,
        });
        uploaded++;
      } catch (err) {
        skipped.push({ path: u.zipPath, reason: err instanceof HttpError ? err.message : "couldn't be stored" });
      }
    }
    if (manifest.uploads.length > MAX_UPLOADS) skipped.push({ path: "uploads", reason: `only the first ${MAX_UPLOADS} uploads are imported` });

    await this.projects.recordEvent(projectOid, "imported", `Imported "${manifest.project.title}"${manifest.exportedBy ? ` exported by ${manifest.exportedBy}` : ""}`, userId, { files: accepted.length, uploads: uploaded, skipped: skipped.length });
    return { projectId: pid, files: accepted.length, uploads: uploaded, skipped, changedSinceExport: changed, hasReview: accepted.some((f) => f.path === REVIEW_PATH) };
  }

  /** Take only the review (marks and feedback) from a returned ZIP into a project you already own. */
  async importReview(projectId: string, userId: string, zip: Buffer): Promise<Review> {
    const doc = await this.projects.assertWritable(projectId, userId);
    const { root, entries } = readManifest(zip, (n) => /^[^/]+\/files\/review\/feedback\.json$/.test(n));
    const raw = entries[`${root}/files/${REVIEW_PATH}`];
    if (!raw) throw badRequest("This ZIP has no review in it. The reviewer needs to add feedback in the Review section and export again.");
    let json: unknown;
    try {
      json = JSON.parse(text.decode(raw));
    } catch {
      throw badRequest("The review in this ZIP isn't valid.");
    }
    const parsed = reviewSchema.safeParse(json);
    if (!parsed.success) throw badRequest("The review in this ZIP doesn't match its format.", parsed.error.issues.slice(0, 5).map((i) => ({ path: i.path.join("."), message: i.message })));
    await this.files.writeAsAgent({ projectId: doc._id, path: REVIEW_PATH, content: `${JSON.stringify(parsed.data, null, 2)}\n`, taskId: null, origin: "imported", verification: "draft", message: `Feedback from ${parsed.data.reviewer.name || "a reviewer"}` });
    await this.projects.recordEvent(doc._id, "review_received", `Received feedback from ${parsed.data.reviewer.name || "a reviewer"}`, userId, { oid: oid(doc._id) });
    return parsed.data;
  }
}
