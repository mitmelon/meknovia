import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/server/app.js";
import { closeDb, getDb } from "../../src/server/db/mongo.js";
import { closeRedis } from "../../src/server/db/redis.js";
import { closeQueues } from "../../src/server/queues/index.js";

/** Build a flowchart by clicking and dragging, compile it, use it as the firmware. */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";
let app: FastifyInstance;
let browser: Browser;
let base: string;
let page: Page;
let cookie = "";
let projectId = "";
const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });

async function drag(from: ReturnType<Page["locator"]>, to: ReturnType<Page["locator"]>) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 4, { steps: 8 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
}
const nodeIds = async () => page.locator(".react-flow__node").evaluateAll((els) => els.map((e) => e.getAttribute("data-id")!));

beforeAll(async () => {
  if (!existsSync("dist/client/index.html")) throw new Error("Run `npm run build` before the e2e tests");
  const db = await getDb();
  if (db.databaseName !== "meknovia_e2e") throw new Error("Refusing to run e2e against a non-e2e database");
  await db.dropDatabase();
  await mkdir(SHOTS, { recursive: true });
  app = await buildApp({ logger: false, serveClient: true });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const addr = app.server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(`${base}/api/v1${url}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { res, json: (await res.json()) as { data: { id: string } } };
  };
  const reg = await call("POST", "/auth/register", { email: `flow${Date.now()}@meknovia.test`, password: "testpass123" });
  cookie = reg.res.headers.getSetCookie().find((c) => c.startsWith("mek_session="))!.split(";")[0]!;
  await call("PUT", "/auth/onboarding", { displayName: "Flow Builder", country: "NG", currency: "USD", experienceLevel: "beginner", explanationLevel: "detailed", interests: [] });
  projectId = (await call("POST", "/projects", { title: "Blinker", description: "Blink with flowcharts.", type: "invention" })).json.data.id;
  await call("POST", `/projects/${projectId}/files`, { path: "firmware/main/main.ino", content: "void setup() {}\nvoid loop() {}\n" });
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await ctx.addCookies([{ name: "mek_session", value: cookie.split("=")[1]!, url: base }]);
  page = await ctx.newPage();
});
afterAll(async () => {
  await browser?.close();
  await app?.close();
  await (await getDb()).dropDatabase();
  await rm(".e2e-storage", { recursive: true, force: true });
  await closeQueues();
  await Promise.allSettled([closeDb(), closeRedis()]);
});
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") await shot("FAILED-flow").catch(() => undefined);
});

describe("flowcharts", () => {
  it("builds a blink chart, compiles it and uses it as the firmware", async () => {
    await page.goto(`${base}/app/projects/${projectId}`);
    await page.getByRole("tree", { name: "Workspace sections" }).getByText("Flowcharts", { exact: true }).click();
    await page.getByLabel("New chart name").fill("blink_led");
    await page.getByRole("button", { name: "New chart" }).click();
    await page.getByRole("button", { name: "Set pin" }).waitFor();

    await page.getByRole("button", { name: "Set pin", exact: true }).click();
    await page.getByRole("button", { name: "Wait", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".react-flow__node").length === 3);
    const [start, setPin, wait] = await nodeIds();
    const out = (id: string) => page.locator(`.react-flow__handle.source[data-nodeid="${id}"]`);
    const into = (id: string) => page.locator(`.react-flow__handle.target[data-nodeid="${id}"]`);
    await drag(out(start!), into(setPin!));
    await drag(out(setPin!), into(wait!));
    await page.waitForFunction(() => document.querySelectorAll(".react-flow__edge").length === 2);

    const code = page.getByLabel("Generated sketch");
    await code.waitFor();
    await expect.poll(async () => await code.textContent()).toContain("digitalWrite(13, HIGH);");
    await expect.poll(async () => await code.textContent()).toContain("delay(500);");

    // Change the pin through the form.
    await page.locator(`.react-flow__node[data-id="${setPin}"]`).click();
    await page.getByLabel("Pin", { exact: true }).fill("8");
    await expect.poll(async () => await code.textContent()).toContain("digitalWrite(8, HIGH);");
    await shot("flowchart");

    // An invalid pin is refused: the block turns red and Save stays disabled.
    await page.getByLabel("Pin", { exact: true }).fill("13); evil(");
    await page.getByText("Fix the red blocks before saving.").waitFor();
    expect(await page.getByRole("button", { name: "Save", exact: true }).isDisabled()).toBe(true);
    await page.getByLabel("Pin", { exact: true }).fill("8");

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "Saved" }).waitFor();
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Use as main firmware" }).click();
    await expect
      .poll(async () => {
        const list = (await (await page.request.get(`${base}/api/v1/projects/${projectId}/files`)).json()).data as { id: string; path: string }[];
        const f = list.find((x) => x.path === "firmware/main/main.ino")!;
        return ((await (await page.request.get(`${base}/api/v1/projects/${projectId}/files/${f.id}`)).json()).data as { content: string }).content;
      })
      .toContain("digitalWrite(8, HIGH);");
  });

  it("the server refuses an invalid chart file", async () => {
    const res = await page.request.post(`${base}/api/v1/projects/${projectId}/files`, { data: { path: "software/charts/bad.json", content: JSON.stringify({ format: "meknovia.flow/1", name: "bad", trigger: "loop", nodes: [{ id: "a", kind: "set_pin", pin: "13); x(", value: "HIGH" }], edges: [] }) } });
    expect(res.status()).toBe(400);
  });
});
