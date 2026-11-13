import { env } from "../config/env.js";
import type { AiCapability, AiProvider, AiStatus, ProviderCapability } from "@meknovia/shared";
import type { AiAdapter, ChatRequest, ChatResponse, ImageRequest, ImageResponse, SpeakRequest, SpeakResponse, TranscribeRequest, TranscribeResponse } from "./types.js";
import { GoogleAdapter } from "./providers/google.js";
import { MetaAdapter } from "./providers/meta.js";
import { OpenAiAdapter } from "./providers/openai.js";
import { AnthropicAdapter } from "./providers/anthropic.js";
import { BedrockAdapter } from "./providers/bedrock.js";
import { serverConfig, withUserOverride, type ProviderConfig } from "./config.js";

export type UserProviderConfigs = Partial<Record<"google" | "meta" | "bedrock" | "openai" | "anthropic", Partial<ProviderConfig>>>;

/** Build adapters from server defaults, with the user's own keys overriding them. */
export function buildAdapters(user: UserProviderConfigs = {}): AiAdapter[] {
  return [
    new GoogleAdapter(withUserOverride(serverConfig.google(), user.google)),
    new MetaAdapter(withUserOverride(serverConfig.meta(), user.meta)),
    new BedrockAdapter(withUserOverride(serverConfig.bedrock(), user.bedrock)),
    new OpenAiAdapter(withUserOverride(serverConfig.openai(), user.openai)),
    new AnthropicAdapter(withUserOverride(serverConfig.anthropic(), user.anthropic)),
  ];
}

/** Thrown when no configured provider can satisfy a capability. */
export class AiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

/**
 * Provider registry. Routes each request to a provider that is configured AND
 * supports the required capability, preferring AI_DEFAULT_PROVIDER.
 * The rest of the app never talks to a provider directly.
 */
export class AiRegistry {
  private adapters = new Map<AiProvider, AiAdapter>();

  constructor(adapters?: AiAdapter[]) {
    for (const a of adapters ?? buildAdapters()) {
      this.adapters.set(a.meta().provider, a);
    }
  }

  /**
   * Configured adapters able to serve a capability. Order: the user's own
   * keys first, then AI_DEFAULT_PROVIDER, then the rest.
   */
  candidates(capability: AiCapability): AiAdapter[] {
    const usable = [...this.adapters.values()].filter(
      (a) => a.meta().available && a.meta().capabilities.includes(capability),
    );
    const preferred = env.AI_DEFAULT_PROVIDER;
    const rank = (a: AiAdapter) => (a.meta().source === "user" ? 2 : 0) + (a.meta().provider === preferred ? 1 : 0);
    return usable.sort((a, b) => rank(b) - rank(a));
  }

  pick(capability: AiCapability): AiAdapter | null {
    return this.candidates(capability)[0] ?? null;
  }

  supports(capability: AiCapability): boolean {
    return this.pick(capability) !== null;
  }

  anyAvailable(): boolean {
    return [...this.adapters.values()].some((a) => a.meta().available);
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    // Attachments narrow the choice to providers that can read them.
    let capability = req.capability;
    const hasVideo = req.attachments?.some((a) => a.mimeType.startsWith("video/"));
    const hasImageOrPdf = req.attachments?.some((a) => !a.mimeType.startsWith("video/"));
    if (hasVideo) capability = "video";
    else if (hasImageOrPdf && capability !== "fast") capability = "vision";

    const adapter = this.pick(capability);
    if (!adapter) {
      throw new AiUnavailableError(
        `No configured AI provider supports "${capability}". Add a provider key in the server environment.`,
      );
    }
    // Keep the requested model tier (e.g. coding) while routing on attachments.
    return adapter.chat({ ...req, capability: hasVideo || hasImageOrPdf ? capability : req.capability });
  }

  async generateImage(req: ImageRequest): Promise<ImageResponse> {
    const adapter = this.pick("image_generation");
    if (!adapter?.generateImage) {
      throw new AiUnavailableError(
        "No image-generation provider is configured. Set META_API_KEY to enable Muse Image.",
      );
    }
    return adapter.generateImage(req);
  }

  async transcribe(req: TranscribeRequest): Promise<TranscribeResponse> {
    const adapter = this.candidates("speech_to_text").find((a) => a.transcribe);
    if (!adapter?.transcribe) {
      throw new AiUnavailableError("No speech-to-text provider is configured (Gemini, OpenAI or Meta). Add a key in Settings → Your API keys.");
    }
    return adapter.transcribe(req);
  }

  async speak(req: SpeakRequest): Promise<SpeakResponse> {
    const adapter = this.candidates("text_to_speech").find((a) => a.speak);
    if (!adapter?.speak) {
      throw new AiUnavailableError("No text-to-speech provider is configured (Gemini or OpenAI). Add a key in Settings → Your API keys.");
    }
    return adapter.speak(req);
  }

  /** Which provider/model would serve speech, for the client. */
  voiceStatus() {
    const pick = (cap: "speech_to_text" | "text_to_speech") => {
      const a = this.candidates(cap)[0];
      return a ? { provider: a.meta().provider, model: a.modelFor(cap), source: a.meta().source } : null;
    };
    return { speechToText: pick("speech_to_text"), textToSpeech: pick("text_to_speech") };
  }

  /** Status for the client. Never includes keys. */
  getStatus(): AiStatus {
    const providers: ProviderCapability[] = [...this.adapters.values()].map((a) => {
      const m = a.meta();
      return {
        provider: m.provider,
        capabilities: m.capabilities,
        configured: m.configured,
        available: m.available,
        model: m.models.primary,
        fastModel: m.models.fast,
        imageModel: m.models.image,
        source: m.source,
      };
    });
    return {
      defaultProvider: env.AI_DEFAULT_PROVIDER,
      providers,
      anyAvailable: this.anyAvailable(),
      imageGeneration: this.supports("image_generation"),
      coreUsableWithoutAi: true,
    };
  }
}

let registry: AiRegistry | null = null;
export function getAiRegistry(): AiRegistry {
  registry ??= new AiRegistry();
  return registry;
}
