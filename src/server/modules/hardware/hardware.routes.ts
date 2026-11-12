import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { HardwareService } from "./hardware.service.js";

type Params = { id: string; deviceId: string };

/** Thin HTTP layer: every rule lives in HardwareService. */
export async function hardwareRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const service = new HardwareService(db);
  const opts = { preHandler: [authGuard] };
  const ctx = (req: FastifyRequest) => ({ user: requireAuth(req), p: req.params as Params });

  app.get("/projects/:id/hardware", opts, async (req) => {
    const { user, p } = ctx(req);
    return { ok: true, data: await service.list(p.id, user.userId) };
  });
  app.post("/projects/:id/hardware", opts, async (req, reply) => {
    const { user, p } = ctx(req);
    return reply.status(201).send({ ok: true, data: await service.register(p.id, user.userId, req.body) });
  });
  app.patch("/projects/:id/hardware/:deviceId", opts, async (req) => {
    const { user, p } = ctx(req);
    return { ok: true, data: await service.update(p.id, p.deviceId, user.userId, req.body) };
  });
  app.delete("/projects/:id/hardware/:deviceId", opts, async (req) => {
    const { user, p } = ctx(req);
    await service.remove(p.id, p.deviceId, user.userId);
    return { ok: true, data: { deleted: true } };
  });
}
