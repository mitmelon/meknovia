import type { AiCapability, AiProvider } from "@meknovia/shared";

/** A binary input sent to a multimodal model (base64 encoded). */
export interface AiAttachment {
  mimeType: string;
  data: string;
  name?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** A chat completion request. */
export interface ChatRequest {
  messages: ChatMessage[];
  /** Capability needed; used to pick both the provider and the model. */
  capability: AiCapability;
  /** Files attached to the final user message (images, PDFs, video). */
  attachments?: AiAttachment[];
  temperature?: number;
  maxTokens?: number;
  /** Request a JSON object response where the provider supports it. */
  json?: boolean;
  /** Overrides the default request timeout. */
  timeoutMs?: number;
}

export interface Usage {
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
}

export interface ChatResponse extends Usage {
  content: string;
  model: string;
  provider: AiProvider;
}

export interface ImageRequest {
  prompt: string;
  references?: AiAttachment[];
  timeoutMs?: number;
}

export interface ImageResponse extends Usage {
  data: Buffer;
  mimeType: string;
  model: string;
  provider: AiProvider;
}

/** Capability metadata for a provider. */
export interface ProviderMeta {
  provider: AiProvider;
  /** Primary model and the model used for `fast` tasks. */
  models: { primary: string | null; fast: string | null; image: string | null };
  capabilities: AiCapability[];
  configured: boolean;
  available: boolean;
  /** Whose key is in use: the server's default or the signed-in user's own. */
  source: "server" | "user";
}

/** The provider interface every adapter implements. */
export interface AiAdapter {
  meta(): ProviderMeta;
  /** Which model this adapter will use for a capability. */
  modelFor(capability: AiCapability): string | null;
  chat(req: ChatRequest): Promise<ChatResponse>;
  generateImage?(req: ImageRequest): Promise<ImageResponse>;
}

/** Error from a provider HTTP call. `retryable` drives job retries. */
export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly provider: AiProvider,
    readonly status: number | null,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}
