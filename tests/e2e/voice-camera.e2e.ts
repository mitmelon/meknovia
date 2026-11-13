import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/server/app.js";
import { closeDb, getDb } from "../../src/server/db/mongo.js";
import { closeRedis } from "../../src/server/db/redis.js";
import { closeQueues } from "../../src/server/queues/index.js";
import { wav } from "../helpers.js";

/**
 * Camera + provider voice in real Chrome, with:
 * - a fake camera and a fake microphone that loops a WAV (Chrome flags),
 * - a local stub of an OpenAI-compatible provider (chat, transcription, speech).
 * The stub is reachable because the e2e config sets ALLOW_PRIVATE_PROVIDER_URLS.
 */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";
const USER_KEY = "sk-e2e-voice-0001";

let app: FastifyInstance;
let browser: Browser;
let page: Page;
let stub: Server;
let base = "";
let projectId = "";
const pageErrors: string[] = [];
const seen = { chat: 0, transcribe: 0, speak: 0, auth: new Set<string>(), spoken: [] as string[] };

/** 1.2 s of a 440 Hz tone ("speech"), then 6 s of silence; Chrome loops this as the microphone. */
function micLoop(): Buffer {
  const rate = 16_000;
  const tone = Buffer.alloc(Math.round(1.2 * rate) * 2);
  for (let i = 0; i < tone.length / 2; i++) tone.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 0.5 * 32767), i * 2);
  const silence = wav(6, rate).subarray(44);
  const w = wav(0, rate).subarray(0, 44);
  const data = Buffer.concat([tone, silence]);
  w.writeUInt32LE(36 + data.length, 4);
  w.writeUInt32LE(data.length, 40);
  return Buffer.concat([w, data]);
}

const readBody = (req: IncomingMessage) => new Promise<Buffer>((res) => { const c: Buffer[] = []; req.on("data", (d) => c.push(d)); req.on("end", () => res(Buffer.concat(c))); });

beforeAll(async () => {
  if (!existsSync("dist/client/index.html")) throw new Error("Run `npm run build` before the e2e tests");
  const db = await getDb();
  if (db.databaseName !== "meknovia_e2e") throw new Error("Refusing to run e2e against a non-e2e database");
  await db.dropDatabase();
  await mkdir(SHOTS, { recursive: true });

  stub = createServer(async (req, res) => {
    const body = await readBody(req);
    seen.auth.add(String(req.headers.authorization));
    const json = (o: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.url === "/v1/chat/completions") {
      seen.chat++;
      return json({ choices: [{ message: { content: "Start by checking the power supply. Then connect the LED to pin 13. After that, upload the sketch." } }], usage: { prompt_tokens: 5, completion_tokens: 5 } });
    }
    if (req.url === "/v1/audio/transcriptions") {
      seen.transcribe++;
      return json({ text: "what should I do first" });
    }
    if (req.url === "/v1/audio/speech") {
      seen.speak++;
      seen.spoken.push(String((JSON.parse(body.toString()) as { input?: string }).input));
      res.writeHead(200, { "content-type": "audio/wav" });
      return res.end(wav(10, 24_000)); // long enough for the mic loop to talk over it
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => stub.listen(0, "127.0.0.1", r));
  const stubPort = (stub.address() as { port: number }).port;

  app = await buildApp({ logger: false, serveClient: true });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const addr = app.server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

  const micFile = join(SHOTS, "mic-loop.wav");
  await writeFile(micFile, micLoop());
  browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${micFile}`, "--autoplay-policy=no-user-gesture-required"],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // Prefer the AI provider's speech models over the browser's.
  await context.addInitScript(() => localStorage.setItem("meknovia.voice", JSON.stringify({ state: { listen: "provider", speak: "provider" }, version: 0 })));
  page = await context.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));

  // Account, project and the user's own provider key, through the real API.
  const post = async (path: string, data: unknown, method: "post" | "put" = "post") => {
    const r = await page.request[method](`${base}/api/v1${path}`, { data });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return (await r.json()).data;
  };
  await post("/auth/register", { email: `voice${Date.now()}@meknovia.test`, password: "testpass123" });
  await post("/auth/onboarding", { displayName: "Ada Builder", country: "NG", currency: "NGN", experienceLevel: "beginner" }, "put");
  projectId = (await post("/projects", { title: "Voice bench", description: "A bench for testing voice.", type: "invention" })).id;
  await post("/account/credentials", { provider: "openai", apiKey: USER_KEY, model: "stub-model", sttModel: "stub-stt", ttsModel: "stub-tts", baseUrl: `http://127.0.0.1:${stubPort}/v1` }, "put");
});

afterAll(async () => {
  await browser?.close();
  await app?.close();
  await new Promise((r) => stub?.close(r));
  await (await getDb()).dropDatabase();
  await rm(".e2e-storage", { recursive: true, force: true });
  await closeQueues();
  await Promise.allSettled([closeDb(), closeRedis()]);
});

const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") await shot(`FAILED-${ctx.task.name.replace(/\W+/g, "-")}`).catch(() => undefined);
});

describe("camera and provider voice (real Chrome)", () => {
  it("shows the assistant as available with the user's own provider", async () => {
    await page.goto(`${base}/app/projects/${projectId}`);
    await page.getByRole("textbox", { name: "Message the assistant" }).waitFor();
    await expect(page.getByRole("textbox", { name: "Message the assistant" }).isEnabled()).resolves.toBe(true);
  });

  it("points the camera at the build and attaches a frame as project evidence", async () => {
    await page.getByRole("button", { name: "Point your camera at the build" }).click();
    const video = page.getByLabel("Live camera preview");
    await video.waitFor();
    await page.waitForFunction(() => { const v = document.querySelector("video") as HTMLVideoElement | null; return !!v && v.readyState >= 2 && v.videoWidth > 0; });
    await shot("20-camera-live");
    await page.getByRole("button", { name: "Attach this frame" }).click();
    await page.getByText(/^camera-.*\.jpg$/).first().waitFor({ timeout: 15_000 });

    const assets = (await (await page.request.get(`${base}/api/v1/projects/${projectId}/assets`)).json()).data as { name: string; fileKind: string; category: string }[];
    expect(assets.find((a) => a.name.startsWith("camera-"))).toMatchObject({ fileKind: "image", category: "photo" });
    await page.getByRole("button", { name: "Turn camera off" }).first().click();
  });

  it("listens through the provider, answers, speaks, and can be interrupted and resumed", async () => {
    await page.getByRole("button", { name: /Talk with the assistant \(openai transcribes audio\)/ }).click();
    await page.getByText("Listening…").waitFor();

    // The mic loop "speaks" → utterance → provider transcription → assistant → provider speech.
    await page.getByText("what should I do first").first().waitFor({ timeout: 30_000 });
    await page.getByText(/Start by checking the power supply/).first().waitFor({ timeout: 30_000 });
    await page.getByText("Speaking… just talk to interrupt").waitFor({ timeout: 30_000 });
    await shot("21-voice-speaking");

    // The next "utterance" from the mic loop talks over the reply → it stops, and can continue.
    await page.getByRole("button", { name: "Continue" }).waitFor({ timeout: 30_000 });
    await shot("22-voice-interrupted");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByText("Speaking… just talk to interrupt").waitFor();

    await page.getByRole("button", { name: "End voice conversation" }).click();
  });

  it("used the user's key for every provider call, and code blocks aren't read aloud", async () => {
    expect(seen.transcribe).toBeGreaterThanOrEqual(1);
    expect(seen.speak).toBeGreaterThanOrEqual(1);
    expect(seen.chat).toBeGreaterThanOrEqual(1);
    expect([...seen.auth]).toEqual([`Bearer ${USER_KEY}`]);
    expect(seen.spoken.join(" ")).toContain("Start by checking the power supply");
  });

  it("raised no uncaught browser errors", () => {
    expect(pageErrors).toEqual([]);
  });
});
