import type { AiProvider } from "@meknovia/shared";
import { postJson } from "../http.js";
import { AiProviderError, type ChatRequest, type ChatResponse } from "../types.js";

interface ChatCompletion {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * Shared OpenAI Chat Completions call, used by every OpenAI-compatible
 * provider (OpenAI, Meta Model API, self-hosted endpoints).
 * Image attachments are sent as `image_url` data URLs on the last user turn.
 */
export async function openAiCompatibleChat(opts: {
  provider: AiProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  req: ChatRequest;
  supportsJsonMode: boolean;
}): Promise<ChatResponse> {
  const { req } = opts;
  const unsupported = (req.attachments ?? []).filter((a) => !a.mimeType.startsWith("image/"));
  if (unsupported.length > 0) {
    throw new AiProviderError(
      `${opts.provider} adapter only sends image attachments; ${unsupported[0]?.mimeType} is not supported here`,
      opts.provider,
      null,
      false,
    );
  }

  const lastUser = req.messages.map((m) => m.role).lastIndexOf("user");
  const messages = req.messages.map((m, i) => {
    if (i !== lastUser || !req.attachments?.length) return { role: m.role, content: m.content };
    return {
      role: m.role,
      content: [
        ...req.attachments.map((a) => ({
          type: "image_url",
          image_url: { url: `data:${a.mimeType};base64,${a.data}` },
        })),
        { type: "text", text: m.content },
      ],
    };
  });

  const data = await postJson<ChatCompletion>(
    opts.provider,
    `${opts.baseUrl.replace(/\/$/, "")}/chat/completions`,
    { Authorization: `Bearer ${opts.apiKey}` },
    {
      model: opts.model,
      messages,
      ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
      ...(req.json && opts.supportsJsonMode ? { response_format: { type: "json_object" } } : {}),
    },
    req.timeoutMs,
  );

  const content = data.choices?.[0]?.message?.content ?? "";
  if (!content) throw new AiProviderError(`${opts.provider} returned an empty response`, opts.provider, null, true);
  return {
    content,
    model: opts.model,
    provider: opts.provider,
    tokensIn: data.usage?.prompt_tokens ?? null,
    tokensOut: data.usage?.completion_tokens ?? null,
    costUsd: null,
  };
}
