import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { ASSET_CATEGORIES, FILE_KINDS, type ProjectAsset } from "@meknovia/shared";
import { requireAuth } from "../../plugins/auth.js";
import { HttpError, badRequest } from "../../utils/index.js";
import type { UploadService } from "./upload.service.js";

type Params = { id: string; assetId: string };

const listQuery = z.object({
  fileKind: z.enum(FILE_KINDS).optional(),
  category: z.enum(ASSET_CATEGORIES).optional(),
  kind: z.enum(["original_upload", "generated"]).optional(),
});

/** Types the browser may render inline. Everything else is a download. */
const INLINE = /^(image\/(jpeg|png|webp|gif|svg\+xml)|application\/pdf|video\/|text\/|application\/json)/;

function contentDisposition(type: "inline" | "attachment", name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export class UploadController {
  constructor(private service: UploadService) { }

  /**
   * multipart/form-data: optional `category` and `description` fields, then
   * one or more `files`. Files are processed one at a time; each is accepted
   * or rejected on its own.
   */
  async upload(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const { id } = req.params as Params;
    await this.service.assertWritable(id, user.userId);
    if (!req.isMultipart()) throw badRequest("Expected multipart/form-data");

    const fields: Record<string, string> = {};
    const uploaded: ProjectAsset[] = [];
    const rejected: { name: string; code: string; message: string }[] = [];

    try {
      for await (const part of req.parts()) {
        if (part.type === "field") {
          if (typeof part.value === "string") fields[part.fieldname] = part.value;
          continue;
        }
        try {
          uploaded.push(
            await this.service.ingest(id, user.userId, { filename: part.filename, stream: part.file }, fields),
          );
        } catch (err) {
          if (!(err instanceof HttpError)) throw err;
          rejected.push({ name: part.filename, code: err.code, message: err.message });
        }
      }
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== "FST_FILES_LIMIT" && code !== "FST_PARTS_LIMIT") throw err;
      rejected.push({ name: "(remaining files)", code: "TOO_MANY_FILES", message: "Too many files in one upload" });
    }

    await this.service.recordUploadEvent(id, user.userId, uploaded);
    if (uploaded.length === 0) {
      throw new HttpError(
        rejected[0]?.code === "FILE_TOO_LARGE" ? 413 : rejected.length ? 415 : 400,
        rejected[0]?.code ?? "NO_FILES",
        rejected[0]?.message ?? "No files were uploaded",
        { rejected },
      );
    }
    return reply.status(201).send({ ok: true, data: { uploaded, rejected } });
  }

  async list(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const { id } = req.params as Params;
    const assets = await this.service.list(id, user.userId, listQuery.parse(req.query));
    return reply.send({ ok: true, data: assets });
  }

  /** Stream the file. Supports a single `Range: bytes=a-b` for video seeking. */
  async content(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const { id, assetId } = req.params as Params;
    const download = (req.query as { download?: string }).download === "1";
    const { asset, size, read } = await this.service.open(id, assetId, user.userId);

    const inline = !download && INLINE.test(asset.mimeType);
    reply
      .header("Content-Type", asset.mimeType)
      .header("X-Content-Type-Options", "nosniff")
      .header("Cache-Control", "private, max-age=3600")
      .header("Accept-Ranges", "bytes")
      .header("Content-Disposition", contentDisposition(inline ? "inline" : "attachment", asset.name));
    // SVG can contain script; neutralize it even when opened directly.
    if (asset.fileKind === "svg") {
      reply.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }

    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end || start >= size) {
        return reply.status(416).header("Content-Range", `bytes */${size}`).send();
      }
      return reply
        .status(206)
        .header("Content-Range", `bytes ${start}-${end}/${size}`)
        .header("Content-Length", String(end - start + 1))
        .send(read({ start, end }));
    }
    return reply.header("Content-Length", String(size)).send(read());
  }

  async update(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const { id, assetId } = req.params as Params;
    return reply.send({ ok: true, data: await this.service.update(id, assetId, user.userId, req.body) });
  }

  /** Queue an AI image render (Muse Image). Returns the task id. */
  async generate(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const { id } = req.params as Params;
    const taskId = await this.service.queueImageGeneration(id, user.userId, req.body);
    return reply.status(202).send({ ok: true, data: { taskId } });
  }

  async remove(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const { id, assetId } = req.params as Params;
    await this.service.remove(id, assetId, user.userId);
    return reply.send({ ok: true, data: { deleted: true } });
  }
}
