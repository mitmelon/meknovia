import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { NotificationService } from "./notifications.service.js";

export async function notificationRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const s = new NotificationService(db);
  const opts = { preHandler: [authGuard] };
  app.get("/notifications", opts, async (req) => ({ ok: true, data: await s.list(requireAuth(req).userId) }));
  app.post("/notifications/read", opts, async (req) => ({ ok: true, data: await s.markRead(requireAuth(req).userId, req.body) }));
}
