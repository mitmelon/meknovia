import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { ClassesService } from "./classes.service.js";

type P = { id: string; submissionId: string; memberId: string };
export async function classRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const s = new ClassesService(db);
  const opts = { preHandler: [authGuard] };
  const ctx = (req: FastifyRequest) => ({ u: requireAuth(req).userId, p: req.params as P });
  app.get("/classes", opts, async (req) => ({ ok: true, data: await s.list(ctx(req).u) }));
  app.post("/classes", opts, async (req, reply) => reply.status(201).send({ ok: true, data: await s.create(ctx(req).u, req.body) }));
  app.post("/classes/join", opts, async (req) => ({ ok: true, data: await s.join(ctx(req).u, req.body) }));
  app.get("/classes/:id", opts, async (req) => { const { u, p } = ctx(req); return { ok: true, data: await s.detail(p.id, u) }; });
  app.post("/classes/:id/submissions", opts, async (req, reply) => { const { u, p } = ctx(req); return reply.status(201).send({ ok: true, data: await s.submit(p.id, u, req.body) }); });
  app.post("/classes/:id/submissions/:submissionId/return", opts, async (req) => { const { u, p } = ctx(req); return { ok: true, data: await s.returnFeedback(p.id, p.submissionId, u) }; });
  app.delete("/classes/:id/members/:memberId", opts, async (req) => { const { u, p } = ctx(req); await s.removeMember(p.id, p.memberId, u); return { ok: true, data: { removed: true } }; });
}
