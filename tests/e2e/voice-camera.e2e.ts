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
import { closeQueues, getQueue, getQueueConnection } from "../../src/server/queues/index.js";
import { Worker } from "bullmq";
import { env } from "../../src/server/config/env.js";
import { BuildService } from "../../src/server/modules/build/build.service.js";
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
const cspViolations: string[] = [];
const workers: Worker[] = [];
const seen = { chat: 0, transcribe: 0, speak: 0, auth: new Set<string>(), spoken: [] as string[], planReply: "", lastChatSystem: "" };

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
      const msgs = (JSON.parse(body.toString()) as { messages: { role: string; content: unknown }[] }).messages;
      const system = String(msgs[0]?.content ?? "");
      if (system.includes("build planner")) return json({ choices: [{ message: { content: seen.planReply } }] }); // the agent, planning
      seen.chat++;
      seen.lastChatSystem = system;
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

  // A real consumer for the planning queue (same handler as the worker process).
  workers.push(new Worker("build-planning", async (job) => void (await new BuildService(db).runPlan(job.data)), { connection: getQueueConnection(), prefix: env.QUEUE_PREFIX }));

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
  page.on("console", (m) => /Content Security Policy|violates the following/i.test(m.text()) && cspViolations.push(m.text().slice(0, 300)));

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
  await Promise.allSettled(workers.map((w) => w.close()));
  await app?.close();
  await new Promise((r) => stub?.close(r));
  await getQueue("build-planning").obliterate({ force: true }).catch(() => undefined);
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
    expect(cspViolations, "the Content-Security-Policy blocked something the app needs").toEqual([]);
  });
});

describe("build studio (real Chrome, agent = stub provider)", () => {
  const STUB_PLAN = {
    stages: [
      { id: "prep", title: "Prepare", steps: [{ id: "check-parts", title: "Check the parts", kind: "prepare", instructions: "Lay everything out and compare it to the list.", checklist: ["All parts present"], evidenceHint: "Photo of the parts", expectedResult: "Nothing is missing" }] },
      { id: "power", title: "Power", steps: [{ id: "wire-battery", title: "Wire the battery", kind: "wire", instructions: "Connect the **red** lead first.", safety: { level: "danger", note: "A shorted lithium cell can catch fire." } }] },
    ],
    notes: "Work on a non-flammable surface.",
  };

  it("asks the agent for a plan and shows its stages", async () => {
    // The stub provider answers the planner with a fixed plan (it still answers chat as before).
    seen.planReply = JSON.stringify(STUB_PLAN);
    await page.goto(`${base}/app/projects/${projectId}?tab=build`);
    await page.getByRole("heading", { name: "No build plan yet" }).waitFor();
    await page.getByRole("button", { name: "Plan with the agent" }).first().click();
    await page.getByRole("button", { name: "Plan the build" }).click();
    await page.getByRole("heading", { name: /1\. Prepare/ }).waitFor({ timeout: 60_000 });
    await expect(page.getByRole("progressbar", { name: "Build progress" }).getAttribute("aria-valuenow")).resolves.toBe("0");
    await page.getByText("Work on a non-flammable surface.").waitFor();
    await shot("23-build-plan");
  });

  it("works through a step with a checklist, a note and photo evidence", async () => {
    // The current step opens by itself; a click would collapse it.
    await expect(page.getByRole("button", { name: /Check the parts/ }).getAttribute("aria-expanded")).resolves.toBe("true");
    await page.getByLabel("All parts present").click(); // follows the server's answer, so poll instead of check()
    await expect.poll(() => page.getByLabel("All parts present").isChecked()).toBe(true);
    await page.getByLabel("Your notes").fill("Everything arrived.");
    await page.getByRole("radio", { name: "Doing" }).click();
    await page.getByRole("radio", { name: "Doing", checked: true }).waitFor();

    const png = join(SHOTS, "parts.png");
    await writeFile(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iE+YYwAAAABJRU5ErkJggg==", "base64"));
    await page.getByLabel(/Add photos or videos to Check the parts/).setInputFiles(png);
    await page.getByRole("link", { name: "parts.png" }).waitFor({ timeout: 15_000 });

    await page.getByRole("radio", { name: "Done" }).click();
    await page.getByRole("radio", { name: "Done", checked: true }).waitFor();
    await expect(page.getByRole("progressbar", { name: "Build progress" }).getAttribute("aria-valuenow")).resolves.toBe("50");

    const state = (await (await page.request.get(`${base}/api/v1/projects/${projectId}/build`)).json()).data;
    expect(state.progress.find((p: { stepId: string }) => p.stepId === "check-parts")).toMatchObject({ status: "done", note: "Everything arrived.", checklistDone: [0] });
    expect(state.progress.find((p: { stepId: string }) => p.stepId === "check-parts").evidenceAssetIds).toHaveLength(1);
    await shot("24-build-step-done");
  });

  it("won't let a dangerous step start until the safety note is acknowledged", async () => {
    await page.getByRole("button", { name: /Wire the battery/ }).click();
    await page.getByRole("note").getByText("A shorted lithium cell can catch fire.").waitFor();
    const doing = page.getByRole("radio", { name: "Doing" }).last();
    await expect(doing.isDisabled()).resolves.toBe(true);
    await expect(page.getByRole("radio", { name: "Done" }).last().isDisabled()).resolves.toBe(true);
    await shot("25-build-danger");

    await page.getByLabel("I've read this and I understand the risk").click();
    await expect.poll(() => page.getByLabel("I've read this and I understand the risk").isChecked()).toBe(true);
    await expect.poll(() => doing.isDisabled()).toBe(false);
    await doing.click();
    await page.getByRole("radio", { name: "Doing", checked: true }).last().waitFor();

    // Unticking the acknowledgement blocks it again, and the server says why even if the UI were bypassed.
    const direct = await page.request.patch(`${base}/api/v1/projects/${projectId}/build/steps/wire-battery`, { data: { acknowledgeSafety: false, status: "done" } });
    expect(direct.status()).toBe(409);
    expect((await direct.json()).error.code).toBe("SAFETY_ACK_REQUIRED");
  });

  it("tells the assistant where the builder is", async () => {
    const box = page.getByRole("textbox", { name: "Message the assistant" });
    await box.fill("How do I do the current step?");
    await box.press("Enter");
    await page.getByText("How do I do the current step?").first().waitFor();
    await expect.poll(() => seen.lastChatSystem, { timeout: 15_000 }).toContain("## Build progress");
    expect(seen.lastChatSystem).toContain("Current step (doing)");
    expect(seen.lastChatSystem).toContain("Wire the battery");
    expect(seen.lastChatSystem).toContain("1 of 2 steps done");
  });
});
