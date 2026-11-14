import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { PluginService } from "./plugins.service.js";

export async function pluginRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const service = new PluginService(db);
  const opts = { preHandler: [authGuard] };
  const idOf = (req: { params: unknown }) => (req.params as { pluginId: string }).pluginId;
  app.get("/plugins", opts, async (req) => ({ ok: true, data: await service.list(requireAuth(req).userId) }));
  app.post("/plugins", { ...opts, bodyLimit: 512 * 1024 }, async (req, reply) => reply.code(201).send({ ok: true, data: await service.install(requireAuth(req).userId, req.body) }));
  app.patch("/plugins/:pluginId", opts, async (req) => ({ ok: true, data: await service.setEnabled(requireAuth(req).userId, idOf(req), req.body) }));
  app.delete("/plugins/:pluginId", opts, async (req) => {
    await service.remove(requireAuth(req).userId, idOf(req));
    return { ok: true, data: { deleted: true } };
  });
}
