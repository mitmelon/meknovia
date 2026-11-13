import { env } from "../config/env.js";

/** Per-provider connection settings. Defaults come from the server env; a user's own key overrides them. */
export interface ProviderConfig {
  apiKey?: string;
  model?: string;
  fastModel?: string;
  imageModel?: string;
  baseUrl?: string;
  region?: string;
  /** Speech models (null/undefined = this provider offers none here). */
  sttModel?: string;
  ttsModel?: string;
  ttsVoice?: string;
  /** "user" when the key belongs to the signed-in user. */
  source: "server" | "user";
}

export const serverConfig = {
  google: (): ProviderConfig => ({
    apiKey: env.GOOGLE_API_KEY, model: env.GOOGLE_MODEL, fastModel: env.GOOGLE_FAST_MODEL,
    sttModel: env.GOOGLE_FAST_MODEL, ttsModel: env.GOOGLE_TTS_MODEL, ttsVoice: env.GOOGLE_TTS_VOICE, source: "server",
  }),
  meta: (): ProviderConfig => ({
    apiKey: env.META_API_KEY, model: env.META_MODEL, fastModel: env.META_FAST_MODEL,
    imageModel: env.META_IMAGE_MODEL, baseUrl: env.META_BASE_URL, sttModel: env.META_STT_MODEL, source: "server",
  }),
  bedrock: (): ProviderConfig => ({
    apiKey: env.BEDROCK_API_KEY, model: env.BEDROCK_MODEL, fastModel: env.BEDROCK_FAST_MODEL,
    region: env.BEDROCK_REGION, source: "server",
  }),
  openai: (): ProviderConfig => ({
    apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL, fastModel: env.OPENAI_FAST_MODEL ?? env.OPENAI_MODEL,
    baseUrl: env.OPENAI_BASE_URL, sttModel: env.OPENAI_STT_MODEL, ttsModel: env.OPENAI_TTS_MODEL, ttsVoice: env.OPENAI_TTS_VOICE, source: "server",
  }),
  anthropic: (): ProviderConfig => ({
    apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL, fastModel: env.ANTHROPIC_FAST_MODEL ?? env.ANTHROPIC_MODEL,
    source: "server",
  }),
};

/** Merge a user's saved settings over the server defaults (user key wins). */
export function withUserOverride(base: ProviderConfig, user?: Partial<ProviderConfig> | null): ProviderConfig {
  if (!user?.apiKey) return base;
  return {
    apiKey: user.apiKey,
    model: user.model || base.model,
    fastModel: user.fastModel || user.model || base.fastModel,
    imageModel: base.imageModel,
    baseUrl: user.baseUrl || base.baseUrl,
    region: user.region || base.region,
    // The user's speech models win; otherwise the server's model ids apply (billed to the user's key).
    sttModel: user.sttModel || base.sttModel,
    ttsModel: user.ttsModel || base.ttsModel,
    ttsVoice: user.ttsVoice || base.ttsVoice,
    source: "user",
  };
}
