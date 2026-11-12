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

// Video is model-specific on Bedrock (Nova reads it, Claude doesn't), so it isn't declared.
const CAPABILITIES: AiCapability[] = ["vision", "reasoning", "coding", "language", "document", "fast"];

const IMAGE_FORMATS: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif", "image/webp": "webp",
};

interface ConverseResponse {
  output?: { message?: { content?: { text?: string }[] } };
  usage?: { inputTokens?: number; outputTokens?: number };
  stopReason?: string;
}

/**
 * Amazon Bedrock adapter using the Converse REST API with a Bedrock API key
 * (bearer token). Defaults: Claude Sonnet 5.5 (global inference profile) for
 * reasoning, Amazon Nova 2 Lite for fast tasks. Any Converse-capable model
 * ID or inference profile can be configured instead.
 */
export class BedrockAdapter implements AiAdapter {
  constructor(private cfg: ProviderConfig = serverConfig.bedrock()) {}

  meta(): ProviderMeta {
    const configured = Boolean(this.cfg.apiKey);
    return {
      provider: "bedrock",
      models: { primary: this.cfg.model ?? null, fast: this.cfg.fastModel ?? null, image: null },
      capabilities: CAPABILITIES,
      configured,
      available: configured,
      source: this.cfg.source,
    };
  }

  modelFor(capability: AiCapability): string | null {
    if (!CAPABILITIES.includes(capability)) return null;
    return (capability === "fast" || capability === "language" ? this.cfg.fastModel : this.cfg.model) ?? null;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    if (!this.cfg.apiKey) throw new AiProviderError("Amazon Bedrock is not configured", "bedrock", null, false);
    const model = this.modelFor(req.capability) ?? this.cfg.model!;
    const region = this.cfg.region ?? "us-east-1";

    const bad = (req.attachments ?? []).find((a) => !IMAGE_FORMATS[a.mimeType] && a.mimeType !== "application/pdf");
    if (bad) throw new AiProviderError(`Bedrock adapter does not send ${bad.mimeType} attachments`, "bedrock", null, false);

    const system = req.messages.filter((m) => m.role === "system").map((m) => ({ text: m.content }));
    const turns = req.messages.filter((m) => m.role !== "system");
    const messages = turns.map((m, i) => {
      const content: Record<string, unknown>[] = [];
      if (i === turns.length - 1 && m.role === "user") {
        (req.attachments ?? []).forEach((a, n) => {
          if (a.mimeType === "application/pdf") {
            content.push({ document: { format: "pdf", name: `document${n + 1}`, source: { bytes: a.data } } });
          } else {
            content.push({ image: { format: IMAGE_FORMATS[a.mimeType], source: { bytes: a.data } } });
          }
        });
      }
      content.push({ text: m.content });
      return { role: m.role, content };
    });

    const data = await postJson<ConverseResponse>(
      "bedrock",
      `https://bedrock-runtime.${region}.amazonaws.com/model/${encodeURIComponent(model)}/converse`,
      { Authorization: `Bearer ${this.cfg.apiKey}` },
      {
        messages,
        ...(system.length ? { system } : {}),
        inferenceConfig: {
          maxTokens: req.maxTokens ?? 4096,
          ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        },
      },
      req.timeoutMs,
    );
    const text = (data.output?.message?.content ?? []).map((c) => c.text ?? "").join("");
    if (!text) throw new AiProviderError(`Bedrock returned no text (stop reason: ${data.stopReason ?? "unknown"})`, "bedrock", null, true);
    return {
      content: text,
      model,
      provider: "bedrock",
      tokensIn: data.usage?.inputTokens ?? null,
      tokensOut: data.usage?.outputTokens ?? null,
      costUsd: null,
    };
  }
}
