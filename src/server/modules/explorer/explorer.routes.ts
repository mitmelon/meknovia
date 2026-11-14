import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { ExplorerService } from "./explorer.service.js";

export async function explorerRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const s = new ExplorerService(db);
  const opts = { preHandler: [authGuard] };
  /** Ask the agent to split a board photo into modules. The answer is saved as a proposal, never as the board's model. */
  app.post("/projects/:id/modules/analyze", opts, async (req, reply) =>
    reply.status(202).send({ ok: true, data: await s.queueAnalyze((req.params as { id: string }).id, requireAuth(req).userId, req.body) }),
  );
}
