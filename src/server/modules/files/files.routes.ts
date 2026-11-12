import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { FilesService } from "./files.service.js";

type P = { id: string; fileId: string; rev: string };

export async function fileRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const s = new FilesService(db);
  const opts = { preHandler: [authGuard] };
  const ctx = (req: FastifyRequest) => ({ u: requireAuth(req).userId, p: req.params as P });

  app.get("/projects/:id/files", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.list(p.id, u) };
  });
  app.post("/projects/:id/files", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(201).send({ ok: true, data: await s.create(p.id, u, req.body) });
  });
  app.get("/projects/:id/files/:fileId", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.get(p.id, p.fileId, u) };
  });
  app.put("/projects/:id/files/:fileId", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.update(p.id, p.fileId, u, req.body) };
  });
  app.patch("/projects/:id/files/:fileId", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.rename(p.id, p.fileId, u, req.body) };
  });
  app.delete("/projects/:id/files/:fileId", opts, async (req) => {
    const { u, p } = ctx(req);
    await s.remove(p.id, p.fileId, u);
    return { ok: true, data: { deleted: true } };
  });
  app.get("/projects/:id/files/:fileId/revisions", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.revisions(p.id, p.fileId, u) };
  });
  app.get("/projects/:id/files/:fileId/revisions/:rev", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.revisionContent(p.id, p.fileId, Number(p.rev), u) };
  });
}
