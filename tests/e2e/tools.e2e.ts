import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { chromium, type Browser, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/server/app.js";
import { closeDb, getDb } from "../../src/server/db/mongo.js";
import { closeRedis } from "../../src/server/db/redis.js";
import { closeQueues } from "../../src/server/queues/index.js";
import { env } from "../../src/server/config/env.js";

/** The Tools section in a real browser, with the web search service stubbed on the server side. */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";
let app: FastifyInstance;
let browser: Browser;
let page: Page;
let base: string;
let cookie = "";
const pageErrors: string[] = [];
const cspViolations: string[] = [];

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(`${base}/api/v1${url}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const set = res.headers.getSetCookie().find((c) => c.startsWith("mek_session="));
  if (set) cookie = set.split(";")[0]!;
  const json = (await res.json()) as { data: Record<string, string> };
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(json)}`);
  return json.data;
}

beforeAll(async () => {
  if (!existsSync("dist/client/index.html")) throw new Error("Run `npm run build` before the e2e tests");
  const db = await getDb();
  if (db.databaseName !== "meknovia_e2e") throw new Error("Refusing to run e2e against a non-e2e database");
  await db.dropDatabase();
  await mkdir(SHOTS, { recursive: true });
  env.PARALLEL_API_KEY = "e2e-parallel-key";
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.parallel.ai/")) return real(url, init);
    return new Response(JSON.stringify({
      search_id: "s", session_id: "x",
      results: [{ url: "https://www.toolshop.example/iron", title: "Weller 40 W iron", excerpts: ["Weller 40 W soldering iron. Our price: $24.99. In stock."] }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  });
  app = await buildApp({ logger: false, serveClient: true });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const addr = app.server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  await call("POST", "/auth/register", { email: `tools${Date.now()}@meknovia.test`, password: "testpass123" });
  await call("PUT", "/auth/onboarding", { displayName: "Tool Tester", country: "NG", currency: "USD", experienceLevel: "beginner", explanationLevel: "detailed", interests: [] });
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "mek_session", value: cookie.split("=")[1]!, url: base }]);
  page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => /Content Security Policy|violates the following/i.test(m.text()) && cspViolations.push(m.text().slice(0, 300)));
});
afterAll(async () => {
  vi.unstubAllGlobals();
  env.PARALLEL_API_KEY = undefined;
  await browser?.close();
  await app?.close();
  await (await getDb()).dropDatabase();
  await rm(".e2e-storage", { recursive: true, force: true });
  await closeQueues();
  await Promise.allSettled([closeDb(), closeRedis()]);
});
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") await page.screenshot({ path: join(SHOTS, `FAILED-${ctx.task.name.replace(/\W+/g, "-")}.png`) }).catch(() => undefined);
});

describe("tools and equipment (real browser)", () => {
  it("lists tools from the plan, finds where to buy, and totals only chosen prices", async () => {
    const id = (await call("POST", "/projects", { title: "Tools demo", description: "Needs a few tools.", type: "invention" }))!.id!;
    const put = (path: string, content: unknown) => call("POST", `/projects/${id}/files`, { path, content: JSON.stringify(content) });
    await put("bom/price-list.json", { format: "meknovia.price-list/1", currency: "USD", sourcedAt: null, sourcingNote: null, items: [
      { id: "iron", name: "Soldering iron", category: "tool", quantity: 1, specs: "", usedBy: [], offers: [], selectedOffer: null, userUnitPrice: null, owned: false, notes: "" },
    ] });
    await put("build/plan.json", { format: "meknovia.build-plan/1", notes: "", stages: [{ id: "s", title: "Build", summary: "", steps: [
      { id: "a", title: "Solder it", instructions: "Solder.", kind: "solder", tools: ["Soldering iron", "Multimeter"], parts: [], checklist: [] },
    ] }] });

    await page.goto(`${base}/app/projects/${id}`);
    await page.getByRole("tree", { name: "Workspace sections" }).getByRole("button", { name: "Tools", exact: true }).click();
    await page.getByRole("heading", { name: "Tools & equipment" }).waitFor();
    await page.getByRole("heading", { name: "Soldering iron" }).waitFor();
    await page.getByRole("heading", { name: "Multimeter" }).waitFor();
    await page.getByText("named by your plan, not on your list yet").waitFor();
    await page.getByText("Needed for: Solder it").first().waitFor();

    await page.getByRole("button", { name: "Add to my list" }).click();
    await page.getByRole("button", { name: "Find where to buy" }).first().click();
    const offers = page.getByRole("list", { name: "Where to get Soldering iron" });
    await offers.getByRole("link", { name: /toolshop\.example/ }).waitFor();
    await offers.getByText(/not a checked listing/).waitFor();
    // Found, but nothing is chosen for you.
    await expect(page.getByText("Using $24.99").count()).resolves.toBe(0);
    await offers.getByRole("button", { name: "Use this price" }).click();
    await page.getByText(/Using\s+\$24\.99/).waitFor();
    await page.getByLabel("Tool totals").getByText("$24.99").waitFor();
    await page.screenshot({ path: join(SHOTS, "40-tools.png") });
    expect(pageErrors).toEqual([]);
    expect(cspViolations).toEqual([]);
  });
});
