import { ObjectId, type Db } from "mongodb";
import {
  saveCredentialSchema,
  type CredentialProvider,
  type CredentialSummary,
} from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { env } from "../../config/env.js";
import { decryptSecret, encryptSecret } from "../../utils/crypto.js";
import { HttpError, badRequest, notFound } from "../../utils/index.js";
import { AiRegistry, buildAdapters, getAiRegistry, type UserProviderConfigs } from "../../ai/registry.js";
import { AiProviderError } from "../../ai/types.js";
import { searchMouser } from "../procurement/mouser.js";
import { searchParallel } from "../search/parallel.js";
import { UnsafeUrlError, assertSafeProviderUrl } from "../../utils/safe-url.js";

interface CredentialDoc {
  _id: ObjectId;
  userId: ObjectId;
  provider: CredentialProvider;
  keyEnc: string;
  last4: string;
  model: string | null;
  fastModel: string | null;
  baseUrl: string | null;
  region: string | null;
  sttModel?: string | null;
  ttsModel?: string | null;
  ttsVoice?: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
}

const toSummary = (d: CredentialDoc): CredentialSummary => ({
  provider: d.provider,
  last4: d.last4,
  model: d.model,
  fastModel: d.fastModel,
  baseUrl: d.baseUrl,
  region: d.region,
  sttModel: d.sttModel ?? null,
  ttsModel: d.ttsModel ?? null,
  ttsVoice: d.ttsVoice ?? null,
  createdAt: d.createdAt.toISOString(),
  lastUsedAt: d.lastUsedAt?.toISOString() ?? null,
});

/**
 * Bring-your-own API keys. Keys are AES-GCM encrypted at rest, decrypted only
 * in the server process when a request needs them, and never returned to the
 * client. A user's key overrides the server default for that provider.
 */
export class CredentialsService {
  constructor(private db: Db) {}

  private col() {
    return this.db.collection<CredentialDoc>(COLLECTIONS.userCredentials);
  }

  /** Account deletion. */
  async purgeUser(userId: string): Promise<void> {
    await this.col().deleteMany({ userId: new ObjectId(userId) });
  }

  async list(userId: string): Promise<CredentialSummary[]> {
    return (await this.col().find({ userId: new ObjectId(userId) }).sort({ provider: 1 }).toArray()).map(toSummary);
  }

  async save(userId: string, input: unknown): Promise<CredentialSummary> {
    const p = saveCredentialSchema.parse(input);
    if ((p.provider === "openai" || p.provider === "anthropic") && !p.model) {
      throw badRequest(`A model name is required for ${p.provider}`);
    }
    if (p.baseUrl) {
      try {
        await assertSafeProviderUrl(p.baseUrl);
      } catch (e) {
        if (e instanceof UnsafeUrlError) throw badRequest(`Base URL: ${e.message}`);
        throw e;
      }
    }
    const key = p.apiKey.trim();
    const now = new Date();
    const doc = await this.col().findOneAndUpdate(
      { userId: new ObjectId(userId), provider: p.provider },
      {
        $set: {
          keyEnc: encryptSecret(key),
          last4: key.slice(-4),
          model: p.model ?? null,
          fastModel: p.fastModel ?? null,
          baseUrl: p.baseUrl ?? null,
          region: p.region ?? null,
          sttModel: p.sttModel ?? null,
          ttsModel: p.ttsModel ?? null,
          ttsVoice: p.ttsVoice ?? null,
        },
        $setOnInsert: { _id: new ObjectId(), userId: new ObjectId(userId), provider: p.provider, createdAt: now, lastUsedAt: null },
      },
      { upsert: true, returnDocument: "after" },
    );
    return toSummary(doc!);
  }

  async remove(userId: string, provider: string): Promise<void> {
    const res = await this.col().deleteOne({ userId: new ObjectId(userId), provider: provider as CredentialProvider });
    if (res.deletedCount === 0) throw notFound("No saved key for that provider");
  }

  /** Decrypted settings for the user's saved providers (server-side use only). */
  async configsFor(userId: string | null | undefined): Promise<{ ai: UserProviderConfigs; mouserKey: string | null; parallelKey: string | null }> {
    if (!userId || !ObjectId.isValid(userId)) return { ai: {}, mouserKey: env.MOUSER_API_KEY ?? null, parallelKey: env.PARALLEL_API_KEY ?? null };
    const docs = await this.col().find({ userId: new ObjectId(userId) }).toArray();
    const ai: UserProviderConfigs = {};
    let mouserKey = env.MOUSER_API_KEY ?? null;
    let parallelKey = env.PARALLEL_API_KEY ?? null;
    for (const d of docs) {
      let apiKey: string;
      try {
        apiKey = decryptSecret(d.keyEnc);
      } catch (err) {
        console.error(`[credentials] could not decrypt ${d.provider} key for user ${userId} (encryption key changed?)`, err);
        continue;
      }
      if (d.provider === "mouser") {
        mouserKey = apiKey;
        continue;
      }
      if (d.provider === "parallel") {
        parallelKey = apiKey;
        continue;
      }
      // Re-check on every use: DNS can change after the URL was saved.
      if (d.baseUrl) {
        try {
          await assertSafeProviderUrl(d.baseUrl);
        } catch (err) {
          console.error(`[credentials] ignoring ${d.provider} settings for user ${userId}: unsafe base URL (${err instanceof Error ? err.message : "invalid"})`);
          continue;
        }
      }
      ai[d.provider] = {
        apiKey,
        model: d.model ?? undefined,
        fastModel: d.fastModel ?? undefined,
        baseUrl: d.baseUrl ?? undefined,
        region: d.region ?? undefined,
        sttModel: d.sttModel ?? undefined,
        ttsModel: d.ttsModel ?? undefined,
        ttsVoice: d.ttsVoice ?? undefined,
      };
    }
    return { ai, mouserKey, parallelKey };
  }

  /** The AI registry for this user: their keys first, server defaults otherwise. */
  async registryFor(userId: string | null | undefined): Promise<AiRegistry> {
    if (!userId) return getAiRegistry();
    const { ai } = await this.configsFor(userId);
    return Object.keys(ai).length ? new AiRegistry(buildAdapters(ai)) : getAiRegistry();
  }

  async markUsed(userId: string, provider: string) {
    await this.col().updateOne({ userId: new ObjectId(userId), provider: provider as CredentialProvider }, { $set: { lastUsedAt: new Date() } });
  }

  /** Make one minimal real call with the user's saved key. */
  async test(userId: string, provider: CredentialProvider): Promise<{ ok: true; detail: string }> {
    const { ai, mouserKey, parallelKey } = await this.configsFor(userId);
    if (provider === "parallel") {
      const saved = await this.col().findOne({ userId: new ObjectId(userId), provider: "parallel" });
      if (!saved || !parallelKey) throw notFound("No saved Parallel key");
      const r = await searchParallel(parallelKey, { objective: "Find where to buy a soldering iron", queries: ["soldering iron buy"], maxResults: 1 });
      return { ok: true, detail: `Parallel responded (${r.length} result${r.length === 1 ? "" : "s"} for a sample search)` };
    }
    if (provider === "mouser") {
      const saved = await this.col().findOne({ userId: new ObjectId(userId), provider: "mouser" });
      if (!saved || !mouserKey) throw notFound("No saved Mouser key");
      const r = await searchMouser(mouserKey, "10k resistor", 1);
      return { ok: true, detail: `Mouser responded (${r.total} results for a sample search)` };
    }
    if (!ai[provider]) throw notFound("No saved key for that provider");
    const adapter = buildAdapters({ [provider]: ai[provider] }).find((a) => a.meta().provider === provider && a.meta().source === "user");
    if (!adapter?.meta().available) throw badRequest("This key is missing a required setting (e.g. model)");
    try {
      const res = await adapter.chat({
        capability: "fast",
        messages: [{ role: "user", content: "Reply with the single word: OK" }],
        maxTokens: 16,
        timeoutMs: 30_000,
      });
      await this.markUsed(userId, provider);
      return { ok: true, detail: `${res.model} responded` };
    } catch (err) {
      if (err instanceof AiProviderError) throw new HttpError(502, "KEY_TEST_FAILED", err.message);
      throw err;
    }
  }
}
