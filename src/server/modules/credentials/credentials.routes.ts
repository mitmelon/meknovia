import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { CREDENTIAL_PROVIDERS, type CredentialProvider } from "@meknovia/shared";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { notFound } from "../../utils/index.js";
import { CredentialsService } from "./credentials.service.js";
import { AuditService } from "../audit/audit.service.js";

export async function credentialRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const service = new CredentialsService(db);
  const audit = new AuditService(db);
  const opts = { preHandler: [authGuard] };
  const provider = (p: unknown): CredentialProvider => {
    if (!CREDENTIAL_PROVIDERS.includes(p as CredentialProvider)) throw notFound("Unknown provider");
    return p as CredentialProvider;
  };

  app.get("/account/credentials", opts, async (req) => ({ ok: true, data: await service.list(requireAuth(req).userId) }));
  app.put("/account/credentials", opts, async (req) => {
    const u = requireAuth(req).userId;
    const saved = await service.save(u, req.body);
    await audit.record(u, "api_key_saved", req, saved.provider); // the provider name only, never the key
    return { ok: true, data: saved };
  });
  app.delete("/account/credentials/:provider", opts, async (req) => {
    const u = requireAuth(req).userId;
    const p = provider((req.params as { provider: string }).provider);
    await service.remove(u, p);
    await audit.record(u, "api_key_removed", req, p);
    return { ok: true, data: { deleted: true } };
  });
  app.post("/account/credentials/:provider/test", opts, async (req) => ({
    ok: true,
    data: await service.test(requireAuth(req).userId, provider((req.params as { provider: string }).provider)),
  }));
}
