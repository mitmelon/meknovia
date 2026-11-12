import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { CREDENTIAL_PROVIDERS, type CredentialProvider } from "@meknovia/shared";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { notFound } from "../../utils/index.js";
import { CredentialsService } from "./credentials.service.js";

export async function credentialRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const service = new CredentialsService(db);
  const opts = { preHandler: [authGuard] };
  const provider = (p: unknown): CredentialProvider => {
    if (!CREDENTIAL_PROVIDERS.includes(p as CredentialProvider)) throw notFound("Unknown provider");
    return p as CredentialProvider;
  };

  app.get("/account/credentials", opts, async (req) => ({ ok: true, data: await service.list(requireAuth(req).userId) }));
  app.put("/account/credentials", opts, async (req) => ({ ok: true, data: await service.save(requireAuth(req).userId, req.body) }));
  app.delete("/account/credentials/:provider", opts, async (req) => {
    await service.remove(requireAuth(req).userId, provider((req.params as { provider: string }).provider));
    return { ok: true, data: { deleted: true } };
  });
  app.post("/account/credentials/:provider/test", opts, async (req) => ({
    ok: true,
    data: await service.test(requireAuth(req).userId, provider((req.params as { provider: string }).provider)),
  }));
}
