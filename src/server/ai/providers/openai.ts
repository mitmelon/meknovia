import type { AiCapability } from "@meknovia/shared";
import { serverConfig, type ProviderConfig } from "../config.js";
import { openAiCompatibleChat } from "./openai-chat.js";
import {
  AiProviderError,
  type AiAdapter,
  type ChatRequest,
  type ChatResponse,
  type ProviderMeta,
} from "../types.js";

const CAPABILITIES: AiCapability[] = ["vision", "reasoning", "coding", "language", "document", "fast"];

/**
 * Generic OpenAI-compatible adapter. Works with any Chat Completions endpoint
 * via OPENAI_BASE_URL. The model must be set explicitly (OPENAI_MODEL) since
 * model names differ between endpoints; without it the adapter is
 * reported as not configured.
 */
export class OpenAiAdapter implements AiAdapter {
  constructor(private cfg: ProviderConfig = serverConfig.openai()) {}
  private get apiKey() {
    return this.cfg.apiKey;
  }

  meta(): ProviderMeta {
    const configured = Boolean(this.apiKey && this.cfg.model);
    return {
      provider: "openai",
      models: { primary: this.cfg.model ?? null, fast: this.cfg.fastModel ?? this.cfg.model ?? null, image: null },
      source: this.cfg.source,
      capabilities: CAPABILITIES,
      configured,
      available: configured,
    };
  }

  modelFor(capability: AiCapability): string | null {
    if (!CAPABILITIES.includes(capability)) return null;
    return capability === "fast" ? (this.cfg.fastModel ?? this.cfg.model ?? null) : (this.cfg.model ?? null);
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const model = this.modelFor(req.capability);
    if (!this.apiKey || !model) {
      throw new AiProviderError("OpenAI-compatible provider needs OPENAI_API_KEY and OPENAI_MODEL", "openai", null, false);
    }
    return openAiCompatibleChat({
      provider: "openai",
      baseUrl: this.cfg.baseUrl ?? "https://api.openai.com/v1",
      apiKey: this.apiKey,
      model,
      req,
      supportsJsonMode: true,
    });
  }
}
