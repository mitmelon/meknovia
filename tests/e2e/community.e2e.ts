import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/server/app.js";
import { closeDb, getDb } from "../../src/server/db/mongo.js";
import { closeRedis } from "../../src/server/db/redis.js";
import { closeQueues } from "../../src/server/queues/index.js";

/** Two members in two real browser sessions: one publishes, the other finds, forks, reports and comments. */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";
let app: FastifyInstance;
let browser: Browser;
let base: string;
const pageErrors: string[] = [];
const cspViolations: string[] = [];

interface Member { cookie: string; ctx: BrowserContext; page: Page }
async function member(name: string): Promise<Member> {
  const call = async (method: string, url: string, body?: unknown, cookie = "") => {
    const res = await fetch(`${base}/api/v1${url}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { res, json: (await res.json()) as { data: Record<string, string> } };
  };
  const reg = await call("POST", "/auth/register", { email: `${name.replace(/\W/g, "")}${Date.now()}@meknovia.test`, password: "testpass123" });
  const cookie = reg.res.headers.getSetCookie().find((c) => c.startsWith("mek_session="))!.split(";")[0]!;
  await call("PUT", "/auth/onboarding", { displayName: name, country: "NG", currency: "USD", experienceLevel: "beginner", explanationLevel: "detailed", interests: [] }, cookie);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "mek_session", value: cookie.split("=")[1]!, url: base }]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => /Content Security Policy|violates the following/i.test(m.text()) && cspViolations.push(m.text().slice(0, 300)));
  return { cookie, ctx, page };
}
async function seedProject(m: Member, title: string): Promise<string> {
  const post = async (url: string, body: unknown) => {
    const r = await fetch(`${base}/api/v1${url}`, { method: "POST", headers: { "content-type": "application/json", cookie: m.cookie }, body: JSON.stringify(body) });
    return (await r.json()) as { data: { id: string } };
  };
  const id = (await post("/projects", { title, description: "A community e2e project", type: "invention" })).data.id;
  await post(`/projects/${id}/files`, { path: "README.md", content: "# Window plant waterer\n\nA small pump that waters a plant when the soil is dry. Parts: pump, moisture sensor, relay.\n" });
  await post(`/projects/${id}/files`, { path: "firmware/main/main.ino", content: "void setup() {}\nvoid loop() {}\n" });
  return id;
}
const shot = (p: Page, name: string) => p.screenshot({ path: join(SHOTS, `${name}.png`) });

let ada: Member, bo: Member;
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
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  ada = await member("Ada Publisher");
  bo = await member("Bo Builder");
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
  if (ctx.task.result?.state === "fail") {
    await shot(ada.page, `FAILED-ada-${ctx.task.name.replace(/\W+/g, "-")}`).catch(() => undefined);
    await shot(bo.page, `FAILED-bo-${ctx.task.name.replace(/\W+/g, "-")}`).catch(() => undefined);
  }
});

describe("community (two real browsers)", () => {
  it("Ada checks the evidence and publishes a project", async () => {
    const id = await seedProject(ada, "Window plant waterer");
    const page = ada.page;
    await page.goto(`${base}/app/projects/${id}`);
    await page.getByRole("tree", { name: "Workspace sections" }).getByRole("button", { name: "Verify & share" }).click();
    await page.getByRole("heading", { name: "Verification" }).waitFor();
    // Nothing is supported beyond "proposed" yet, and the UI doesn't offer to record anything higher.
    await page.getByText("Run the firmware in the Simulation panel").waitFor();
    await expect(page.getByRole("button", { name: /^Record as/ }).count()).resolves.toBe(0);
    await page.getByLabel("Summary").fill("A small pump that waters a plant when its soil gets dry.");
    await page.getByLabel("Category").selectOption("education");
    await page.getByLabel("Tags").fill("pump, plants");
    await page.getByLabel(/right to share/).check();
    await shot(page, "30-publish-form");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page.getByText(/published · version 1/).waitFor();
    await shot(page, "31-published");
  });

  it("Bo finds it in Discover, reads it and forks it", async () => {
    const page = bo.page;
    await page.goto(`${base}/app/discover`);
    await page.getByRole("link", { name: /Window plant waterer/ }).waitFor();
    await page.getByLabel("Search shared projects").fill("pump");
    await page.getByRole("link", { name: /Window plant waterer/ }).waitFor();
    await page.getByLabel("Search shared projects").fill("zebra");
    await page.getByText("Nothing matches").waitFor();
    await page.getByLabel("Search shared projects").fill("");
    await page.getByRole("link", { name: /Window plant waterer/ }).click();
    await page.getByRole("heading", { name: "Window plant waterer" }).waitFor();
    await page.getByText("A small pump that waters a plant").first().waitFor();
    await page.getByText("by Ada Publisher").first().waitFor();
    await page.getByRole("button", { name: "firmware/main/main.ino" }).click();
    await page.getByText("void setup()").waitFor();
    await shot(page, "32-publication");
    await page.getByRole("button", { name: "Fork" }).click();
    await page.waitForURL(/\/app\/projects\/[a-f0-9]{24}/);
    await page.getByText("Nothing was inherited as tested or verified").waitFor();
    await page.getByText(/version 1, under CC-BY-4.0/).waitFor();
    await shot(page, "33-fork-overview");
  });

  it("Bo reports a result and comments; Ada sees both and can remove the comment", async () => {
    const page = bo.page;
    await page.goto(`${base}/app/discover`);
    await page.getByRole("link", { name: /Window plant waterer/ }).click();
    await page.getByLabel("What you built and what happened").fill("Built it with a spare pump; it waters the plant when the sensor reads dry.");
    await page.getByRole("button", { name: "Send report" }).click();
    await page.getByText("I built it and it worked").first().waitFor();
    await page.getByLabel("Add a comment").fill("Which relay did you use? <b>not bold</b>");
    await page.getByRole("button", { name: "Post comment" }).click();
    await page.getByText("Which relay did you use? <b>not bold</b>").waitFor(); // shown as text, not markup
    await shot(page, "34-report-and-comment");

    const ap = ada.page;
    await ap.goto(`${base}/app/community`);
    await ap.getByRole("link", { name: /Window plant waterer/ }).click();
    await ap.getByText("Bo Builder").first().waitFor();
    await ap.getByText("Reproduced").first().waitFor();
    await ap.getByRole("button", { name: /Remove comment by Bo Builder/ }).click();
    await ap.getByText("No comments yet.").waitFor();
    await shot(ap, "35-author-view");
  });

  it("Ada withdraws it and it disappears for Bo", async () => {
    const ap = ada.page;
    await ap.goto(`${base}/app/community`);
    await ap.getByRole("link", { name: /Window plant waterer/ }).waitFor();
    const projectId = (await (await fetch(`${base}/api/v1/community/mine`, { headers: { cookie: ada.cookie } })).json() as { data: unknown[] }).data.length;
    expect(projectId).toBe(1);
    const projects = (await (await fetch(`${base}/api/v1/projects`, { headers: { cookie: ada.cookie } })).json()) as { data: { items: { id: string; forkedFrom: unknown }[] } };
    await ap.goto(`${base}/app/projects/${projects.data.items.find((p) => !p.forkedFrom)!.id}`);
    await ap.getByRole("tree", { name: "Workspace sections" }).getByRole("button", { name: "Verify & share" }).click();
    await ap.getByRole("button", { name: "Withdraw" }).click();
    await ap.getByText("withdrawn", { exact: true }).waitFor();
    await bo.page.goto(`${base}/app/discover`);
    await bo.page.getByText("Nothing has been shared yet").waitFor();
    expect(pageErrors).toEqual([]);
    expect(cspViolations).toEqual([]);
  });
});
