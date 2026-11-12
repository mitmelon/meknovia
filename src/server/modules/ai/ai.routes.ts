import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { CredentialsService } from "../credentials/credentials.service.js";

export async function aiRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const credentials = new CredentialsService(db);

  /** Report what AI providers are configured and available. */
  // Reflects the signed-in user's own keys when present; server defaults otherwise.
  app.get("/status", async (req, reply) => {
    const registry = await credentials.registryFor(req.user?.userId);
    return reply.send({ ok: true, data: registry.getStatus() });
  });
}
