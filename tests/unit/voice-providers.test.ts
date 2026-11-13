import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleAdapter } from "../../src/server/ai/providers/google.js";
import { MetaAdapter } from "../../src/server/ai/providers/meta.js";
import { OpenAiAdapter } from "../../src/server/ai/providers/openai.js";
import { BedrockAdapter } from "../../src/server/ai/providers/bedrock.js";
import { AiRegistry, AiUnavailableError } from "../../src/server/ai/registry.js";
import { wavInfo } from "../../src/server/modules/voice/voice.service.js";
import { wav } from "../helpers.js";

type Call = { url: string; init: RequestInit };
function mockFetch(respond: (url: string) => Response) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond(url);
  });
  return calls;
}
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
const cfg = (extra: object = {}) => ({ apiKey: "sk-test", model: "m", fastModel: "f", source: "user" as const, ...extra });

afterEach(() => vi.unstubAllGlobals());

describe("speech capabilities", () => {
  it("are advertised only by providers that have speech models", () => {
    expect(new GoogleAdapter(cfg({ sttModel: "gemini-3.5-flash-lite", ttsModel: "gemini-3.8-flash-tts" })).meta().capabilities).toEqual(expect.arrayContaining(["speech_to_text", "text_to_speech"]));
    expect(new MetaAdapter(cfg({ sttModel: "muse-voice-transcribe-1.0" })).meta().capabilities).toContain("speech_to_text");
    expect(new MetaAdapter(cfg({ sttModel: "muse-voice-transcribe-1.0" })).meta().capabilities).not.toContain("text_to_speech");
    expect(new BedrockAdapter(cfg({ region: "us-east-1" })).meta().capabilities).not.toContain("speech_to_text");
    // OpenAI defaults to its own speech models only on api.openai.com.
    expect(new OpenAiAdapter(cfg({ baseUrl: "https://api.openai.com/v1" })).modelFor("speech_to_text")).toBe("gpt-transcribe");
    expect(new OpenAiAdapter(cfg({ baseUrl: "https://llm.example.com/v1" })).modelFor("speech_to_text")).toBeNull();
  });

  it("registry says plainly when nothing can speak", async () => {
    const r = new AiRegistry([new BedrockAdapter(cfg({ region: "us-east-1" }))]);
    expect(r.voiceStatus()).toEqual({ speechToText: null, textToSpeech: null });
    await expect(r.speak({ text: "hi" })).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it("prefers the user's own key", () => {
    const server = new GoogleAdapter({ ...cfg({ sttModel: "g", ttsModel: "t" }), source: "server" });
    const user = new OpenAiAdapter(cfg({ baseUrl: "https://api.openai.com/v1" }));
    expect(new AiRegistry([server, user]).voiceStatus().speechToText).toMatchObject({ provider: "openai", source: "user" });
  });
});

describe("OpenAI speech", () => {
  it("uploads WAV to /audio/transcriptions with the key in a header", async () => {
    const calls = mockFetch(() => json({ text: " turn the LED on " }));
    const r = await new OpenAiAdapter(cfg({ baseUrl: "https://api.openai.com/v1" })).transcribe!({ audio: wav(), mimeType: "audio/wav", keywords: ["ATmega328P"] });
    expect(r).toEqual({ text: "turn the LED on", model: "gpt-transcribe", provider: "openai" });
    expect(calls[0]!.url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer sk-test");
    const form = calls[0]!.init.body as FormData;
    expect(form.get("model")).toBe("gpt-transcribe");
    expect((form.get("file") as File).type).toBe("audio/wav");
    expect(String(form.get("prompt"))).toContain("ATmega328P");
  });

  it("returns MP3 from /audio/speech", async () => {
    const calls = mockFetch(() => new Response(new Uint8Array([0xff, 0xfb, 1, 2]), { status: 200 }));
    const r = await new OpenAiAdapter(cfg({ baseUrl: "https://api.openai.com/v1", ttsVoice: "marin" })).speak!({ text: "Hello" });
    expect(r).toMatchObject({ mimeType: "audio/mpeg", model: "gpt-4o-mini-tts", provider: "openai" });
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ model: "gpt-4o-mini-tts", input: "Hello", voice: "marin", response_format: "mp3" });
  });
});

describe("Meta speech-to-text", () => {
  it("posts request JSON + WAV to /asr/transcribe and reads the plain-text transcript", async () => {
    const calls = mockFetch(() => new Response("Check the solder joint\non pin 13\n", { status: 200 }));
    const r = await new MetaAdapter(cfg({ sttModel: "muse-voice-transcribe-1.0" })).transcribe!({ audio: wav(), mimeType: "audio/wav" });
    expect(r.text).toBe("Check the solder joint on pin 13");
    expect(calls[0]!.url).toBe("https://api.meta.ai/v1/asr/transcribe");
    expect((calls[0]!.init.headers as Record<string, string>).Accept).toBe("text/plain");
    const form = calls[0]!.init.body as FormData;
    expect(JSON.parse(await (form.get("request") as Blob).text())).toEqual({ model: "muse-voice-transcribe-1.0", audioEncoding: "WAV", mode: "PUSH_TO_TALK" });
  });
});

describe("Gemini speech", () => {
  it("transcribes by sending the audio to the chat model", async () => {
    const calls = mockFetch(() => json({ candidates: [{ content: { parts: [{ text: "what is next" }] } }] }));
    const r = await new GoogleAdapter(cfg({ sttModel: "gemini-3.5-flash-lite" })).transcribe!({ audio: wav(), mimeType: "audio/wav" });
    expect(r).toMatchObject({ text: "what is next", model: "gemini-3.5-flash-lite" });
    expect(calls[0]!.url).toContain("/models/gemini-3.5-flash-lite:generateContent");
    expect(JSON.parse(calls[0]!.init.body as string).contents[0].parts[0].inlineData.mimeType).toBe("audio/wav");
  });

  it("speaks through the Interactions API and returns the WAV", async () => {
    const audio = wav(0.5, 24_000).toString("base64");
    const calls = mockFetch(() => json({ steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "audio", data: audio, mime_type: "audio/wav" }] }] }));
    const r = await new GoogleAdapter(cfg({ ttsModel: "gemini-3.8-flash-tts", ttsVoice: "Kore" })).speak!({ text: "Solder the header first." });
    expect(r.mimeType).toBe("audio/wav");
    expect(wavInfo(r.data).sampleRate).toBe(24_000);
    expect(calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ model: "gemini-3.8-flash-tts", response_format: { type: "audio" }, generation_config: { speech_config: [{ voice: "Kore" }] } });
  });
});

describe("WAV validation", () => {
  it("accepts 16-bit PCM and reports duration; rejects anything else", () => {
    expect(wavInfo(wav(1.5))).toMatchObject({ seconds: 1.5, sampleRate: 16_000, channels: 1 });
    expect(() => wavInfo(Buffer.from("OggS not a wav file at all, definitely not one"))).toThrow(/WAV/);
  });
});
