import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleAdapter } from "../../src/server/ai/providers/google.js";
import { MetaAdapter } from "../../src/server/ai/providers/meta.js";
import { AiRegistry, AiUnavailableError } from "../../src/server/ai/registry.js";
import { AiProviderError } from "../../src/server/ai/types.js";
import { env } from "../../src/server/config/env.js";
import { parseJsonObject } from "../../src/server/modules/research/research.service.js";
import { describeUsbDevice } from "../../src/shared/constants.js";

/** Replace fetch, capture the request, and return a canned JSON response. */
function mockFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  env.GOOGLE_API_KEY = undefined;
  env.META_API_KEY = undefined;
});

describe("GoogleAdapter", () => {
  it("routes reasoning to gemini-3.8-flash and fast work to gemini-3.5-flash-lite", () => {
    const g = new GoogleAdapter();
    expect(g.modelFor("reasoning")).toBe("gemini-3.8-flash");
    expect(g.modelFor("video")).toBe("gemini-3.8-flash");
    expect(g.modelFor("fast")).toBe("gemini-3.5-flash-lite");
    expect(g.modelFor("image_generation")).toBeNull();
  });

  it("sends the key as a header (never in the URL) and inline attachments", async () => {
    env.GOOGLE_API_KEY = "test-key";
    const calls = mockFetch(200, {
      candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: "Answer" }] } }],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3 },
    });
    const res = await new GoogleAdapter().chat({
      capability: "reasoning",
      messages: [{ role: "system", content: "sys" }, { role: "user", content: "hi" }],
      attachments: [{ mimeType: "image/png", data: "aGVsbG8=" }],
    });
    expect(res).toMatchObject({ content: "Answer", model: "gemini-3.8-flash", tokensIn: 12, tokensOut: 3 });
    expect(calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(calls[0]!.url).not.toContain("test-key");
    expect((calls[0]!.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.systemInstruction.parts[0].text).toBe("sys");
    expect(body.contents[0].parts[0]).toEqual({ inlineData: { mimeType: "image/png", data: "aGVsbG8=" } });
  });

  it("marks 429 retryable and 400 permanent", async () => {
    env.GOOGLE_API_KEY = "k";
    mockFetch(429, { error: { message: "quota" } });
    await expect(new GoogleAdapter().chat({ capability: "fast", messages: [{ role: "user", content: "x" }] }))
      .rejects.toMatchObject({ retryable: true, status: 429 });
    mockFetch(400, { error: { message: "bad" } });
    await expect(new GoogleAdapter().chat({ capability: "fast", messages: [{ role: "user", content: "x" }] }))
      .rejects.toMatchObject({ retryable: false, status: 400 });
  });
});

describe("MetaAdapter", () => {
  it("uses Muse Spark for reasoning, Muse Ember for fast, Muse Image for images", () => {
    const m = new MetaAdapter();
    expect(m.modelFor("reasoning")).toBe("muse-spark-1.3");
    expect(m.modelFor("fast")).toBe("muse-ember-1.0");
    expect(m.modelFor("image_generation")).toBe("muse-image-1.0");
  });

  it("calls the OpenAI-compatible chat endpoint with image parts", async () => {
    env.META_API_KEY = "meta-key";
    const calls = mockFetch(200, { choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 5, completion_tokens: 1 } });
    await new MetaAdapter().chat({
      capability: "reasoning",
      messages: [{ role: "user", content: "what is this?" }],
      attachments: [{ mimeType: "image/jpeg", data: "abcd" }],
    });
    expect(calls[0]!.url).toBe("https://api.meta.ai/v1/chat/completions");
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.model).toBe("muse-spark-1.3");
    expect(body.messages[0].content[0]).toEqual({ type: "image_url", image_url: { url: "data:image/jpeg;base64,abcd" } });
  });

  it("generates images through the Responses API and decodes the result", async () => {
    env.META_API_KEY = "meta-key";
    const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(8)]);
    const calls = mockFetch(200, {
      status: "completed",
      output: [{ type: "reasoning" }, { type: "image_generation_call", result: webp.toString("base64") }],
      usage: { input_tokens: 10, output_tokens: 900 },
    });
    const img = await new MetaAdapter().generateImage({ prompt: "a crystal radio" });
    expect(calls[0]!.url).toBe("https://api.meta.ai/v1/responses");
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ model: "muse-image-1.0", input: "a crystal radio" });
    expect(img.mimeType).toBe("image/webp");
    expect(img.data.equals(webp)).toBe(true);
  });
});

describe("AiRegistry", () => {
  it("reports nothing available without keys and refuses honestly", async () => {
    const r = new AiRegistry();
    expect(r.getStatus()).toMatchObject({ anyAvailable: false, imageGeneration: false });
    await expect(r.chat({ capability: "reasoning", messages: [{ role: "user", content: "x" }] })).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it("routes video attachments only to providers that read video", async () => {
    env.META_API_KEY = "meta-key"; // Meta adapter does not declare `video`
    const r = new AiRegistry();
    await expect(
      r.chat({ capability: "reasoning", messages: [{ role: "user", content: "x" }], attachments: [{ mimeType: "video/mp4", data: "" }] }),
    ).rejects.toThrow(/"video"/);
  });

  it("never exposes keys in status", () => {
    env.GOOGLE_API_KEY = "secret-google-key";
    const status = JSON.stringify(new AiRegistry().getStatus());
    expect(status).not.toContain("secret-google-key");
    expect(status).toContain("gemini-3.8-flash");
  });
});

describe("helpers", () => {
  it("parses JSON from fenced or wrapped model output", () => {
    expect(parseJsonObject('```json\n{"whatItIs":"A coherer"}\n```')).toEqual({ whatItIs: "A coherer" });
    expect(parseJsonObject('Here you go: {"a":1} hope that helps')).toEqual({ a: 1 });
    expect(parseJsonObject("no json here")).toEqual({ whatItIs: "no json here" });
  });

  it("describes USB vendors as likely, never as a confirmed board", () => {
    expect(describeUsbDevice(0x2e8a)).toMatch(/likely Raspberry Pi Pico/);
    expect(describeUsbDevice(0xbeef)).toBe("Unrecognized USB vendor 0xbeef");
    expect(describeUsbDevice(null)).toBe("Unknown serial device");
  });

  it("AiProviderError carries provider and retryability", () => {
    const e = new AiProviderError("x", "meta", 503, true);
    expect(e).toMatchObject({ provider: "meta", status: 503, retryable: true });
  });
});
