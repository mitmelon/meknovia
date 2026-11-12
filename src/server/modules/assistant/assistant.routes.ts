import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { AssistantService } from "./assistant.service.js";

export async function assistantRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const service = new AssistantService(db);
  const opts = { preHandler: [authGuard] };

  app.get("/projects/:id/assistant/messages", opts, async (req) => {
    const user = requireAuth(req);
    return { ok: true, data: await service.history((req.params as { id: string }).id, user.userId) };
  });

  app.post("/projects/:id/assistant/messages", opts, async (req) => {
    const user = requireAuth(req);
    return { ok: true, data: await service.send((req.params as { id: string }).id, user.userId, req.body) };
  });

  app.delete("/projects/:id/assistant/messages", opts, async (req) => {
    const user = requireAuth(req);
    await service.clear((req.params as { id: string }).id, user.userId);
    return { ok: true, data: { cleared: true } };
  });
}
