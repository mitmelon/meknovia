import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createProject, multipart, registerUser, setupApp, teardownApp, wav } from "../helpers.js";

// Resolve api.openai.com without the network; everything else resolves like normal.
vi.mock("node:dns/promises", async (orig) => {
  const real = await orig<typeof import("node:dns/promises")>();
  return { ...real, lookup: async (host: string, o?: object) => (host === "api.openai.com" ? [{ address: "162.159.140.245", family: 4 }] : (real.lookup as (h: string, o?: object) => Promise<unknown>)(host, o)) };
});

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof registerUser>>;
let stranger: Awaited<ReturnType<typeof registerUser>>;
let projectId: string;

const transcribe = (audio: Buffer, cookie = owner.cookie) => {
  const body = multipart([{ field: "audio", name: "speech.wav", data: audio, type: "audio/wav" }], { language: "en-US" });
  return app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/voice/transcribe`, headers: { cookie, ...body.headers }, payload: body.payload });
};
const speak = (text: string, cookie = owner.cookie) =>
  app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/voice/speak`, headers: { cookie }, payload: { text } });

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
  projectId = await createProject(app, owner.cookie, "Voice bench");
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await teardownApp(app);
});

describe("provider endpoints", () => {
  it("refuses a base URL that points at an internal network", async () => {
    for (const baseUrl of ["https://127.0.0.1/v1", "http://api.openai.com/v1", "https://169.254.169.254/latest", "https://localhost:6379"]) {
      const r = await app.inject({ method: "PUT", url: "/api/v1/account/credentials", headers: { cookie: owner.cookie }, payload: { provider: "openai", apiKey: "sk-user-key-1234", model: "m", baseUrl } });
      expect(r.statusCode, baseUrl).toBe(400);
      expect(r.json().error.message).toMatch(/Base URL/);
    }
    const list = (await app.inject({ method: "GET", url: "/api/v1/account/credentials", headers: { cookie: owner.cookie } })).json().data;
    expect(list).toEqual([]);
  });
});

describe("provider voice", () => {
  it("reports no speech provider honestly", async () => {
    const r = await app.inject({ method: "GET", url: "/api/v1/voice/status", headers: { cookie: owner.cookie } });
    expect(r.json().data).toEqual({ speechToText: null, textToSpeech: null });
    expect((await transcribe(wav())).statusCode).toBe(503);
    expect((await speak("hello")).json().error.code).toBe("AI_UNAVAILABLE");
  });

  it("rejects non-WAV audio and protects the project", async () => {
    expect((await transcribe(Buffer.from("definitely not audio, just some bytes here......"))).statusCode).toBe(400);
    expect((await transcribe(wav(), stranger.cookie)).statusCode).toBe(403);
    expect((await speak("hi", stranger.cookie)).statusCode).toBe(403);
  });

  it("uses the user's own OpenAI key for both directions and records the tasks", async () => {
    const save = await app.inject({
      method: "PUT", url: "/api/v1/account/credentials", headers: { cookie: owner.cookie },
      payload: { provider: "openai", apiKey: "sk-user-voice-key", model: "gpt-5.5", baseUrl: "https://api.openai.com/v1" },
    });
    expect(save.statusCode, save.body).toBe(200);
    const status = (await app.inject({ method: "GET", url: "/api/v1/voice/status", headers: { cookie: owner.cookie } })).json().data;
    expect(status.speechToText).toMatchObject({ provider: "openai", model: "gpt-transcribe", source: "user" });

    const seen: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      seen.push(`${url} ${(init.headers as Record<string, string>).Authorization}`);
      return url.endsWith("/audio/transcriptions")
        ? new Response(JSON.stringify({ text: "next step please" }), { status: 200, headers: { "content-type": "application/json" } })
        : new Response(new Uint8Array([0xff, 0xfb, 0x90, 0x00]), { status: 200 });
    });
    const t = await transcribe(wav(1));
    expect(t.json().data).toMatchObject({ text: "next step please", provider: "openai" });
    const s = await speak("Solder the header first.");
    expect(s.headers["content-type"]).toBe("audio/mpeg");
    expect(s.rawPayload.length).toBe(4);
    vi.unstubAllGlobals();
    expect(seen.every((l) => l.endsWith("Bearer sk-user-voice-key"))).toBe(true);

    const tasks = (await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/tasks`, headers: { cookie: owner.cookie } })).json().data as { taskType: string; status: string }[];
    // Every attempt is tracked: the two successes here and the two refused earlier for lack of a provider.
    const voice = tasks.filter((x) => x.taskType.startsWith("voice-")).map((x) => x.status).sort();
    expect(voice).toEqual(["completed", "completed", "failed", "failed"]);
  });
});
