import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { HttpError, badRequest } from "../../utils/index.js";
import { ImportService, MAX_IMPORT_ZIP_BYTES } from "./import.service.js";

async function readZip(req: FastifyRequest): Promise<Buffer> {
  if (!req.isMultipart()) throw badRequest("Send the ZIP as a file upload.");
  const part = await req.file({ limits: { fileSize: MAX_IMPORT_ZIP_BYTES } });
  if (!part) throw badRequest("No file was sent.");
  const buf = await part.toBuffer();
  if (part.file.truncated) throw new HttpError(413, "IMPORT_TOO_BIG", `ZIP files can be up to ${MAX_IMPORT_ZIP_BYTES / 1024 / 1024} MB.`);
  return buf;
}

/** Importing projects and reviews from ZIP exports. */
export async function importRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const importer = new ImportService(db);
  const opts = { preHandler: [authGuard] };
  app.post("/projects/import", opts, async (req, reply) => {
    const u = requireAuth(req).userId;
    return reply.status(201).send({ ok: true, data: await importer.importZip(u, await readZip(req)) });
  });
  app.post("/projects/:id/review/import", opts, async (req, reply) => {
    const u = requireAuth(req).userId;
    const { id } = req.params as { id: string };
    return reply.send({ ok: true, data: await importer.importReview(id, u, await readZip(req)) });
  });
}
