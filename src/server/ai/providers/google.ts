import type { AiCapability } from "@meknovia/shared";
import { serverConfig, type ProviderConfig } from "../config.js";
import { postJson } from "../http.js";
import { geminiSpeak, geminiTranscribe } from "../voice.js";
import {
  AiProviderError,
  type AiAdapter,
  type ChatRequest,
  type ChatResponse,
  type ProviderMeta,
  type SpeakRequest,
  type SpeakResponse,
  type TranscribeRequest,
  type TranscribeResponse,
} from "../types.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
/** Inline request payloads above ~20 MB require the Files API (not yet wired). */
const MAX_INLINE_BYTES = 18 * 1024 * 1024;

const CAPABILITIES: AiCapability[] = [
  "vision", "video", "reasoning", "coding", "language", "document", "fast",
];

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  promptFeedback?: { blockReason?: string };
}

/**
 * Google Gemini adapter (generateContent REST API).
 * Primary model: gemini-3.8-flash. Fast model: gemini-3.5-flash-lite.
 * Both accept text, image, video, audio and PDF input.
 */
export class GoogleAdapter implements AiAdapter {
  constructor(private cfg: ProviderConfig = serverConfig.google()) {}
  private get apiKey() {
    return this.cfg.apiKey;
  }

  meta(): ProviderMeta {
    const configured = Boolean(this.apiKey);
    return {
      provider: "google",
      models: { primary: this.cfg.model ?? null, fast: this.cfg.fastModel ?? null, image: null },
      source: this.cfg.source,
      capabilities: this.capabilities(),
      configured,
      available: configured,
    };
  }

  private capabilities(): AiCapability[] {
    return [...CAPABILITIES, ...(this.cfg.sttModel ? (["speech_to_text"] as const) : []), ...(this.cfg.ttsModel ? (["text_to_speech"] as const) : [])];
  }

  modelFor(capability: AiCapability): string | null {
    if (capability === "speech_to_text") return this.cfg.sttModel ?? null;
    if (capability === "text_to_speech") return this.cfg.ttsModel ?? null;
    if (!CAPABILITIES.includes(capability)) return null;
    return (capability === "fast" || capability === "language" ? this.cfg.fastModel : this.cfg.model) ?? null;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    if (!this.apiKey) throw new AiProviderError("Google Gemini is not configured", "google", null, false);
    const model = this.modelFor(req.capability) ?? this.cfg.model ?? "gemini-3.8-flash";

    const bytes = (req.attachments ?? []).reduce((n, a) => n + (a.data.length * 3) / 4, 0);
    if (bytes > MAX_INLINE_BYTES) {
      throw new AiProviderError(
        "Attachments exceed the 18 MB inline limit for Gemini; large videos need the Files API (not yet supported)",
        "google",
        null,
        false,
      );
    }

    const system = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const turns = req.messages.filter((m) => m.role !== "system");
    const contents = turns.map((m, i) => {
      const parts: Record<string, unknown>[] = [{ text: m.content }];
      if (i === turns.length - 1 && m.role === "user") {
        for (const a of req.attachments ?? []) {
          parts.unshift({ inlineData: { mimeType: a.mimeType, data: a.data } });
        }
      }
      return { role: m.role === "assistant" ? "model" : "user", parts };
    });

    // Gemini 3 models are tuned for their default temperature; we only send
    // output limits and the JSON response type.
    const data = await postJson<GeminiResponse>(
      "google",
      `${BASE}/models/${encodeURIComponent(model)}:generateContent`,
      { "x-goog-api-key": this.apiKey },
      {
        contents,
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        generationConfig: {
          ...(req.maxTokens ? { maxOutputTokens: req.maxTokens } : {}),
          ...(req.json ? { responseMimeType: "application/json" } : {}),
        },
      },
      req.timeoutMs,
    );

    if (data.promptFeedback?.blockReason) {
      throw new AiProviderError(`Gemini blocked the request (${data.promptFeedback.blockReason})`, "google", null, false);
    }
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("");
    if (!text) throw new AiProviderError("Gemini returned an empty response", "google", null, true);

    return {
      content: text,
      model,
      provider: "google",
      tokensIn: data.usageMetadata?.promptTokenCount ?? null,
      tokensOut: data.usageMetadata?.candidatesTokenCount ?? null,
      costUsd: null,
    };
  }

  async transcribe(req: TranscribeRequest): Promise<TranscribeResponse> {
    if (!this.apiKey || !this.cfg.sttModel) throw new AiProviderError("Gemini transcription is not configured", "google", null, false);
    return geminiTranscribe({ apiKey: this.apiKey, model: this.cfg.sttModel }, req);
  }
  async speak(req: SpeakRequest): Promise<SpeakResponse> {
    if (!this.apiKey || !this.cfg.ttsModel) throw new AiProviderError("Gemini TTS is not configured", "google", null, false);
    return geminiSpeak({ apiKey: this.apiKey, model: this.cfg.ttsModel, voice: this.cfg.ttsVoice ?? "Kore" }, req);
  }
}
