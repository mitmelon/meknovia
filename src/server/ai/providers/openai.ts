import type { AiCapability } from "@meknovia/shared";
import { serverConfig, type ProviderConfig } from "../config.js";
import { openAiCompatibleChat } from "./openai-chat.js";
import { openAiSpeak, openAiTranscribe } from "../voice.js";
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
      capabilities: this.capabilities(),
      configured,
      available: configured,
    };
  }

  private get base() {
    return (this.cfg.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
  }
  /** OpenAI's own speech model ids are defaults only for api.openai.com; other compatible endpoints must configure them. */
  private speech() {
    const official = /^https:\/\/api\.openai\.com\//.test(`${this.base}/`);
    return { stt: this.cfg.sttModel ?? (official ? "gpt-transcribe" : null), tts: this.cfg.ttsModel ?? (official ? "gpt-4o-mini-tts" : null) };
  }
  private capabilities(): AiCapability[] {
    const s = this.speech();
    return [...CAPABILITIES, ...(s.stt ? (["speech_to_text"] as const) : []), ...(s.tts ? (["text_to_speech"] as const) : [])];
  }
  modelFor(capability: AiCapability): string | null {
    if (capability === "speech_to_text") return this.speech().stt;
    if (capability === "text_to_speech") return this.speech().tts;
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

  async transcribe(req: TranscribeRequest): Promise<TranscribeResponse> {
    const model = this.speech().stt;
    if (!this.apiKey || !model) throw new AiProviderError("OpenAI speech-to-text is not configured", "openai", null, false);
    return openAiTranscribe({ baseUrl: this.base, apiKey: this.apiKey, model }, req);
  }
  async speak(req: SpeakRequest): Promise<SpeakResponse> {
    const model = this.speech().tts;
    if (!this.apiKey || !model) throw new AiProviderError("OpenAI text-to-speech is not configured", "openai", null, false);
    return openAiSpeak({ baseUrl: this.base, apiKey: this.apiKey, model, voice: this.cfg.ttsVoice ?? "marin" }, req);
  }
}
