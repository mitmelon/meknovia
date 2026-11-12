import type { AiCapability } from "@meknovia/shared";
import { serverConfig, type ProviderConfig } from "../config.js";
import { postJson } from "../http.js";
import {
  AiProviderError,
  type AiAdapter,
  type ChatRequest,
  type ChatResponse,
  type ProviderMeta,
} from "../types.js";

const CAPABILITIES: AiCapability[] = ["vision", "reasoning", "coding", "language", "document", "fast"];

interface MessagesResponse {
  content?: { type: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

/**
 * Anthropic Messages API adapter. The model must be set explicitly
 * (ANTHROPIC_MODEL); without it the adapter is reported as not configured.
 * Images and PDFs are sent as base64 content blocks.
 */
export class AnthropicAdapter implements AiAdapter {
  constructor(private cfg: ProviderConfig = serverConfig.anthropic()) {}
  private get apiKey() {
    return this.cfg.apiKey;
  }

  meta(): ProviderMeta {
    const configured = Boolean(this.apiKey && this.cfg.model);
    return {
      provider: "anthropic",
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
      throw new AiProviderError("Anthropic needs ANTHROPIC_API_KEY and ANTHROPIC_MODEL", "anthropic", null, false);
    }
    const unsupported = (req.attachments ?? []).find(
      (a) => !a.mimeType.startsWith("image/") && a.mimeType !== "application/pdf",
    );
    if (unsupported) {
      throw new AiProviderError(`Anthropic does not accept ${unsupported.mimeType} attachments`, "anthropic", null, false);
    }

    const system = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const turns = req.messages.filter((m) => m.role !== "system");
    const messages = turns.map((m, i) => {
      if (i !== turns.length - 1 || m.role !== "user" || !req.attachments?.length) {
        return { role: m.role, content: m.content };
      }
      return {
        role: m.role,
        content: [
          ...req.attachments.map((a) => ({
            type: a.mimeType === "application/pdf" ? "document" : "image",
            source: { type: "base64", media_type: a.mimeType, data: a.data },
          })),
          { type: "text", text: m.content },
        ],
      };
    });

    const data = await postJson<MessagesResponse>(
      "anthropic",
      "https://api.anthropic.com/v1/messages",
      { "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
      {
        model,
        max_tokens: req.maxTokens ?? 4096,
        ...(system ? { system } : {}),
        messages,
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      },
      req.timeoutMs,
    );
    const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    if (!text) throw new AiProviderError("Anthropic returned an empty response", "anthropic", null, true);
    return {
      content: text,
      model,
      provider: "anthropic",
      tokensIn: data.usage?.input_tokens ?? null,
      tokensOut: data.usage?.output_tokens ?? null,
      costUsd: null,
    };
  }
}
