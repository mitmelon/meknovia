import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { BuildService } from "./build.service.js";

type P = { id: string; stepId: string };

export async function buildRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const s = new BuildService(db);
  const opts = { preHandler: [authGuard] };
  const ctx = (req: FastifyRequest) => ({ u: requireAuth(req).userId, p: req.params as P });

  /** The plan (validated) and the builder's progress. */
  app.get("/projects/:id/build", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.state(p.id, u) };
  });
  /** Ask the agent to plan the build from the project's own files. Replaces build/plan.json (old version stays in file history). */
  app.post("/projects/:id/build/plan", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(202).send({ ok: true, data: await s.queuePlan(p.id, u, req.body) });
  });
  app.patch("/projects/:id/build/steps/:stepId", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await s.update(p.id, p.stepId, u, req.body) };
  });
}
