import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { TestingService } from "./testing.service.js";

type P = { id: string; issueId: string; checkId: string };

export async function testingRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const s = new TestingService(db);
  const opts = { preHandler: [authGuard] };
  const ctx = (req: FastifyRequest) => ({ u: requireAuth(req).userId, p: req.params as P });

  app.get("/projects/:id/tests", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.listTests(p.id, u) };
  });
  app.post("/projects/:id/tests", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(201).send({ ok: true, data: await s.recordTest(p.id, u, req.body) });
  });
  app.get("/projects/:id/troubleshooting", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.listIssues(p.id, u) };
  });
  app.post("/projects/:id/troubleshooting", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(201).send({ ok: true, data: await s.reportIssue(p.id, u, req.body) });
  });
  app.post("/projects/:id/troubleshooting/:issueId/diagnose", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.diagnose(p.id, p.issueId, u) };
  });
  app.put("/projects/:id/troubleshooting/:issueId/checks/:checkId", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.recordCheck(p.id, p.issueId, p.checkId, u, req.body) };
  });
  app.patch("/projects/:id/troubleshooting/:issueId", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.updateIssue(p.id, p.issueId, u, req.body) };
  });
}
