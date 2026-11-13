import { postJson, providerFetch } from "./http.js";
import { AiProviderError, type SpeakRequest, type SpeakResponse, type TranscribeRequest, type TranscribeResponse } from "./types.js";

/**
 * Speech models per provider. Request formats follow each provider's
 * published API docs (checked 2026-11):
 * - OpenAI: POST /audio/transcriptions (multipart, gpt-transcribe) and
 *   POST /audio/speech (gpt-4o-mini-tts; OpenAI lists it for shutdown on
 *   2027-01-06, so the model is configurable).
 * - Meta: POST /asr/transcribe (multipart "request" JSON + "audio" WAV,
 *   muse-voice-transcribe-1.0). Meta has no text-to-speech model.
 * - Google: transcription by sending the audio to the Gemini chat model;
 *   speech via the Interactions API with gemini-3.8-flash-tts (WAV out).
 * Bedrock and Anthropic have no speech models here.
 */

const TRANSCRIBE_INSTRUCTION =
  "Transcribe the speech in this audio exactly, in its original language. Output only the transcript text. If there is no intelligible speech, output nothing.";

const blob = (buf: Buffer, type: string) => new Blob([new Uint8Array(buf)], { type });

export async function openAiTranscribe(o: { baseUrl: string; apiKey: string; model: string }, req: TranscribeRequest): Promise<TranscribeResponse> {
  const form = new FormData();
  form.append("file", blob(req.audio, req.mimeType), "speech.wav");
  form.append("model", o.model);
  form.append("response_format", "json");
  if (req.keywords?.length) form.append("prompt", `Terms that may appear: ${req.keywords.slice(0, 40).join(", ")}`);
  const res = await providerFetch("openai", `${o.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, { headers: { Authorization: `Bearer ${o.apiKey}` }, body: form }, req.timeoutMs);
  const data = (await res.json()) as { text?: string };
  return { text: (data.text ?? "").trim(), model: o.model, provider: "openai" };
}

export async function openAiSpeak(o: { baseUrl: string; apiKey: string; model: string; voice: string }, req: SpeakRequest): Promise<SpeakResponse> {
  const res = await providerFetch(
    "openai",
    `${o.baseUrl.replace(/\/$/, "")}/audio/speech`,
    {
      headers: { Authorization: `Bearer ${o.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: o.model, input: req.text.slice(0, 4096), voice: o.voice, response_format: "mp3" }),
    },
    req.timeoutMs,
  );
  const data = Buffer.from(await res.arrayBuffer());
  if (!data.length) throw new AiProviderError("OpenAI returned empty audio", "openai", null, true);
  return { data, mimeType: "audio/mpeg", model: o.model, provider: "openai" };
}

export async function metaTranscribe(o: { baseUrl: string; apiKey: string; model: string }, req: TranscribeRequest): Promise<TranscribeResponse> {
  const form = new FormData();
  form.append(
    "request",
    blob(Buffer.from(JSON.stringify({ model: o.model, audioEncoding: "WAV", mode: "PUSH_TO_TALK", ...(req.keywords?.length ? { keywords: req.keywords.slice(0, 40) } : {}) })), "application/json"),
  );
  form.append("audio", blob(req.audio, "audio/wav"), "speech.wav");
  // text/plain returns the transcript as lines: no guessing at the JSON shape.
  const res = await providerFetch("meta", `${o.baseUrl.replace(/\/$/, "")}/asr/transcribe`, { headers: { Authorization: `Bearer ${o.apiKey}`, Accept: "text/plain" }, body: form }, req.timeoutMs);
  const text = (await res.text())
    .split("\n")
    .map((l) => l.replace(/^(?:[A-Z]|unknown):/, "").trim())
    .filter(Boolean)
    .join(" ");
  return { text, model: o.model, provider: "meta" };
}

interface GeminiGenerate {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
}
export async function geminiTranscribe(o: { apiKey: string; model: string }, req: TranscribeRequest): Promise<TranscribeResponse> {
  const data = await postJson<GeminiGenerate>(
    "google",
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(o.model)}:generateContent`,
    { "x-goog-api-key": o.apiKey },
    {
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: req.mimeType, data: req.audio.toString("base64") } }, { text: `${TRANSCRIBE_INSTRUCTION}${req.keywords?.length ? ` Terms that may appear: ${req.keywords.slice(0, 40).join(", ")}.` : ""}` }] }],
      generationConfig: { maxOutputTokens: 1024 },
    },
    req.timeoutMs,
  );
  const text = (data.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought && p.text).map((p) => p.text).join("").trim();
  return { text, model: o.model, provider: "google" };
}

interface GeminiInteraction {
  steps?: { type?: string; content?: { type?: string; data?: string; mime_type?: string }[] }[];
}
export async function geminiSpeak(o: { apiKey: string; model: string; voice: string }, req: SpeakRequest): Promise<SpeakResponse> {
  const data = await postJson<GeminiInteraction>(
    "google",
    "https://generativelanguage.googleapis.com/v1beta/interactions",
    { "x-goog-api-key": o.apiKey },
    {
      model: o.model,
      input: [{ type: "user_input", content: [{ type: "text", text: req.text.slice(0, 4000) }] }],
      response_format: { type: "audio" },
      generation_config: { speech_config: [{ voice: o.voice }] },
    },
    req.timeoutMs,
  );
  const audio = (data.steps ?? [])
    .filter((s) => s.type === "model_output")
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === "audio" && c.data)
    .at(-1);
  if (!audio?.data) throw new AiProviderError("Gemini TTS returned no audio", "google", null, true);
  // Unary responses are complete WAV files (24 kHz mono 16-bit PCM) by default.
  return { data: Buffer.from(audio.data, "base64"), mimeType: audio.mime_type ?? "audio/wav", model: o.model, provider: "google" };
}
