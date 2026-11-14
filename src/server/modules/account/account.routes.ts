import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { SESSION_COOKIE, authGuard, requireAuth } from "../../plugins/auth.js";
import { AuditService } from "../audit/audit.service.js";
import { AccountService } from "./account.service.js";

export async function accountRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const s = new AccountService(db);
  const opts = { preHandler: [authGuard] };
  app.get("/account/export", opts, async (req, reply) => {
    const u = requireAuth(req).userId;
    const { filename, data } = await s.export(u);
    await new AuditService(db).record(u, "account_exported", req);
    return reply.header("content-type", "application/zip").header("content-disposition", `attachment; filename="${filename}"`).send(Buffer.from(data));
  });
  app.post("/account/delete", opts, async (req, reply) => {
    const u = requireAuth(req).userId;
    const result = await s.delete(u, req.body);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true, data: { deleted: true, ...result } };
  });
}
