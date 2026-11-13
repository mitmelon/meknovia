import type { AiCapability } from "@meknovia/shared";
import { serverConfig, type ProviderConfig } from "../config.js";
import { postJson } from "../http.js";
import { openAiCompatibleChat } from "./openai-chat.js";
import { metaTranscribe } from "../voice.js";
import {
  AiProviderError,
  type AiAdapter,
  type ChatRequest,
  type ChatResponse,
  type ImageRequest,
  type ImageResponse,
  type ProviderMeta,
  type TranscribeRequest,
  type TranscribeResponse,
} from "../types.js";

const CAPABILITIES: AiCapability[] = [
  "vision", "reasoning", "coding", "language", "fast", "image_generation",
];

interface ResponsesOutput {
  status?: string;
  output?: { type: string; result?: string; status?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string } | null;
}

/** Detect the image format from decoded bytes (Muse Image returns WebP by default). */
function sniffImage(buf: Buffer): string {
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString("ascii") === "PNG") return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg";
  return "application/octet-stream";
}

/**
 * Meta Model API adapter (https://api.meta.ai/v1, OpenAI-compatible).
 * Text: muse-spark-1.3 (primary), muse-ember-1.0 (fast).
 * Images: muse-image-1.0 through the Responses API.
 */
export class MetaAdapter implements AiAdapter {
  constructor(private cfg: ProviderConfig = serverConfig.meta()) {}
  private get apiKey() {
    return this.cfg.apiKey;
  }
  private get base() {
    return (this.cfg.baseUrl ?? "https://api.meta.ai/v1").replace(/\/$/, "");
  }

  meta(): ProviderMeta {
    const configured = Boolean(this.apiKey);
    return {
      provider: "meta",
      models: { primary: this.cfg.model ?? null, fast: this.cfg.fastModel ?? null, image: this.cfg.imageModel ?? null },
      source: this.cfg.source,
      capabilities: this.capabilities(),
      configured,
      available: configured,
    };
  }

  private capabilities(): AiCapability[] {
    return this.cfg.sttModel ? [...CAPABILITIES, "speech_to_text"] : CAPABILITIES;
  }
  modelFor(capability: AiCapability): string | null {
    if (!this.capabilities().includes(capability)) return null;
    if (capability === "speech_to_text") return this.cfg.sttModel ?? null;
    if (capability === "image_generation") return this.cfg.imageModel ?? null;
    return (capability === "fast" ? this.cfg.fastModel : this.cfg.model) ?? null;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    if (!this.apiKey) throw new AiProviderError("Meta Model API is not configured", "meta", null, false);
    return openAiCompatibleChat({
      provider: "meta",
      baseUrl: this.base,
      apiKey: this.apiKey,
      model: this.modelFor(req.capability) ?? this.cfg.model ?? "muse-spark-1.3",
      req,
      // JSON mode is not documented for Muse models; callers parse defensively.
      supportsJsonMode: false,
    });
  }

  async generateImage(req: ImageRequest): Promise<ImageResponse> {
    if (!this.apiKey) throw new AiProviderError("Meta Model API is not configured", "meta", null, false);
    const input = req.references?.length
      ? [
          {
            role: "user",
            content: [
              { type: "input_text", text: req.prompt },
              ...req.references.map((r) => ({
                type: "input_image",
                image_url: `data:${r.mimeType};base64,${r.data}`,
              })),
            ],
          },
        ]
      : req.prompt;

    const data = await postJson<ResponsesOutput>(
      "meta",
      `${this.base}/responses`,
      { Authorization: `Bearer ${this.apiKey}` },
      { model: this.cfg.imageModel, input, store: false },
      req.timeoutMs ?? 180_000,
    );

    const item = data.output?.find((o) => o.type === "image_generation_call");
    if (!item?.result) {
      throw new AiProviderError(
        data.error?.message ? `Muse Image failed: ${data.error.message}` : "Muse Image returned no image",
        "meta",
        null,
        false,
      );
    }
    const buf = Buffer.from(item.result, "base64");
    return {
      data: buf,
      mimeType: sniffImage(buf),
      model: this.cfg.imageModel ?? "muse-image-1.0",
      provider: "meta",
      tokensIn: data.usage?.input_tokens ?? null,
      tokensOut: data.usage?.output_tokens ?? null,
      costUsd: null,
    };
  }

  async transcribe(req: TranscribeRequest): Promise<TranscribeResponse> {
    if (!this.apiKey || !this.cfg.sttModel) throw new AiProviderError("Meta speech-to-text is not configured", "meta", null, false);
    return metaTranscribe({ baseUrl: this.base, apiKey: this.apiKey, model: this.cfg.sttModel }, req);
  }
}
