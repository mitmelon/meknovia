import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/server/app.js";
import { closeDb, getDb } from "../../src/server/db/mongo.js";
import { closeRedis } from "../../src/server/db/redis.js";
import { closeQueues } from "../../src/server/queues/index.js";

/** Mark modules on a board photo, save, review an agent-style proposal. */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";
let app: FastifyInstance;
let browser: Browser;
let base: string;
let page: Page;
let cookie = "";
let projectId = "";
let assetId = "";
const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });

function png(w: number, h: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x2f)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}
const call = async (method: string, url: string, body?: unknown) => {
  const res = await fetch(`${base}/api/v1${url}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { res, json: (await res.json()) as { data: any } };
};
const fileContent = async (path: string): Promise<string | null> => {
  const list = (await call("GET", `/projects/${projectId}/files`)).json.data as { id: string; path: string }[];
  const f = list.find((x) => x.path === path);
  return f ? (await call("GET", `/projects/${projectId}/files/${f.id}`)).json.data.content : null;
};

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
  const reg = await call("POST", "/auth/register", { email: `explorer${Date.now()}@meknovia.test`, password: "testpass123" });
  cookie = reg.res.headers.getSetCookie().find((c) => c.startsWith("mek_session="))!.split(";")[0]!;
  await call("PUT", "/auth/onboarding", { displayName: "Explorer", country: "NG", currency: "USD", experienceLevel: "beginner", explanationLevel: "detailed", interests: [] });
  projectId = (await call("POST", "/projects", { title: "Old radio board", description: "Find out what is on it.", type: "restoration" })).json.data.id;
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(png(480, 300))], { type: "image/png" }), "board.png");
  const up = await fetch(`${base}/api/v1/projects/${projectId}/assets`, { method: "POST", headers: { cookie }, body: form });
  expect(up.status).toBe(201);
  assetId = (await call("GET", `/projects/${projectId}/assets`)).json.data[0].id;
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
  if (ctx.task.result?.state === "fail") await shot("FAILED-explorer").catch(() => undefined);
});

describe("module explorer", () => {
  it("adds a module, marks it on the photo, saves it", async () => {
    await page.goto(`${base}/app/projects/${projectId}`);
    await page.getByRole("tree", { name: "Workspace sections" }).getByText("Module explorer", { exact: true }).click();
    await page.getByText("No modules yet").waitFor();
    await page.getByRole("button", { name: "Add a module" }).click();
    const panel = page.getByRole("complementary", { name: "Modules" });
    await panel.getByText("Name", { exact: true }).locator("..").locator("input").fill("Power input");
    await panel.getByText("What it does").locator("..").locator("textarea").fill("Brings power in and steadies it.");
    await page.getByRole("button", { name: "Mark where it is" }).click();
    const img = page.getByAltText("Board");
    await img.waitFor();
    const b = (await img.boundingBox())!;
    await page.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.5, { steps: 6 });
    await page.mouse.up();
    await page.getByRole("button", { name: "Module Power input" }).waitFor();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "Saved" }).waitFor();
    const saved = JSON.parse((await fileContent("hardware/modules.json"))!);
    expect(saved.source).toBe("user");
    expect(saved.modules[0]).toMatchObject({ name: "Power input", evidence: "assumed", status: "unknown", region: { asset: assetId } });
    expect(saved.modules[0].region.x).toBeCloseTo(0.1, 1);
    expect(saved.modules[0].region.w).toBeCloseTo(0.3, 1);
  });

  it("without an AI provider, asking the agent says so", async () => {
    await page.getByRole("button", { name: "Ask the agent to split this board" }).click();
    await page.getByRole("alert").getByText(/No AI provider/).waitFor();
  });

  it("an agent proposal changes nothing until it is accepted", async () => {
    const proposal = { format: "meknovia.modules/1", board: "Old radio", source: "agent", modules: [
      { id: "tuner", name: "Tuner", role: "input", explanation: "Picks the station.", hint: "Look for the variable capacitor.", parts: [], evidence: "photo", status: "unknown", notes: "", region: { asset: assetId, x: 0.5, y: 0.1, w: 0.2, h: 0.3 } },
    ], connections: [], facts: [{ label: "Clock", value: "none seen", evidence: "assumed" }] };
    const r = await call("POST", `/projects/${projectId}/files`, { path: "hardware/modules.proposal.json", content: JSON.stringify(proposal) });
    expect(r.res.status).toBe(201);
    await page.reload();
    await page.getByRole("tree", { name: "Workspace sections" }).getByText("Module explorer", { exact: true }).click();
    const banner = page.getByLabel("Agent proposal");
    await banner.getByText("The agent proposed 1 module(s)").waitFor();
    await shot("module-explorer-proposal");
    expect(JSON.parse((await fileContent("hardware/modules.json"))!).modules.map((m: { id: string }) => m.id)).toEqual(["module"]);
    page.once("dialog", (d) => void d.accept());
    await banner.getByRole("button", { name: "Accept" }).click();
    await page.getByLabel("Agent proposal").waitFor({ state: "detached" });
    await expect.poll(async () => JSON.parse((await fileContent("hardware/modules.json"))!).modules.map((m: { id: string }) => m.id)).toEqual(["tuner"]);
    expect(await fileContent("hardware/modules.proposal.json")).toBeNull();
    await shot("module-explorer");
  });
});
