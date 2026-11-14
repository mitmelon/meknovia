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

/** A student hands in a project, a lecturer imports and marks it, the student gets the feedback back. */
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
const shot = (p: Page, name: string) => p.screenshot({ path: join(SHOTS, `${name}.png`) });
const exportOf = async (m: Member, id: string) => Buffer.from(await (await fetch(`${base}/api/v1/projects/${id}/export`, { headers: { cookie: m.cookie } })).arrayBuffer());

let stella: Member, lee: Member;
let studentProject = "";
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
  stella = await member("Stella Student");
  lee = await member("Dr Lee");
  const post = async (m: Member, url: string, body: unknown) => (await (await fetch(`${base}/api/v1${url}`, { method: "POST", headers: { "content-type": "application/json", cookie: m.cookie }, body: JSON.stringify(body) })).json()) as { data: { id: string } };
  studentProject = (await post(stella, "/projects", { title: "Night light", description: "A light that turns on in the dark.", type: "invention" })).data.id;
  await post(stella, `/projects/${studentProject}/files`, { path: "README.md", content: "# Night light\n\nTurns an LED on when it gets dark.\n" });
  await post(stella, `/projects/${studentProject}/files`, { path: "firmware/main/main.ino", content: "void setup() {}\nvoid loop() {}\n" });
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
    await shot(lee.page, `FAILED-lee-${ctx.task.name.replace(/\W+/g, "-")}`).catch(() => undefined);
    await shot(stella.page, `FAILED-stella-${ctx.task.name.replace(/\W+/g, "-")}`).catch(() => undefined);
  }
});

describe("hand in, mark, return (two real browsers)", () => {
  let leeCopy = "";
  it("the lecturer imports the student's ZIP from the Projects page", async () => {
    const page = lee.page;
    await page.goto(`${base}/app/projects`);
    await page.getByLabel("Choose a project ZIP to import").setInputFiles({ name: "night-light.zip", mimeType: "application/zip", buffer: await exportOf(stella, studentProject) });
    await page.waitForURL(/\/app\/projects\/[a-f0-9]{24}/);
    leeCopy = page.url().split("/").pop()!;
    await page.getByText(/Imported from a ZIP/).waitFor();
    await page.getByText("Stella Student", { exact: true }).waitFor();
    await shot(page, "50-imported");
  });

  it("the lecturer marks it and returns it", async () => {
    const page = lee.page;
    await page.getByRole("tree", { name: "Workspace sections" }).getByRole("button", { name: "Review & feedback" }).click();
    await page.getByRole("button", { name: "Start reviewing" }).click();
    await page.getByRole("heading", { name: "Reviewer" }).waitFor();
    await page.getByLabel("Role").fill("Lecturer");
    await page.getByLabel("Score", { exact: true }).fill("75");
    await page.getByLabel("Grade", { exact: true }).fill("B");
    await page.getByLabel(/Summary for the student/).fill("A good start. Please explain setup() and add a resistor value to the README.");
    await page.getByLabel("About which file").selectOption("firmware/main/main.ino");
    await page.getByLabel("Line number").fill("1");
    await page.getByLabel("New comment").fill("Explain what setup() does <b>here</b>.");
    await page.getByRole("button", { name: "Add comment" }).click();
    await page.getByText("Explain what setup() does <b>here</b>.").waitFor(); // shown as text
    await page.locator("select").filter({ hasText: "Returned to the student" }).selectOption("returned");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("returned to the student").first().waitFor();
    await page.getByText("75/100 · B").waitFor();
    await shot(page, "51-review");
    // It is in the project's export.
    const zip = await exportOf(lee, leeCopy);
    expect(zip.length).toBeGreaterThan(500);
  });

  it("the student attaches the returned ZIP and sees the mark and comments", async () => {
    const page = stella.page;
    await page.goto(`${base}/app/projects/${studentProject}`);
    await page.getByRole("tree", { name: "Workspace sections" }).getByRole("button", { name: "Review & feedback" }).click();
    await page.getByLabel("Choose a returned ZIP with feedback").setInputFiles({ name: "returned.zip", mimeType: "application/zip", buffer: await exportOf(lee, leeCopy) });
    await page.getByText("Feedback from Dr Lee attached.").waitFor();
    await page.getByText("75/100 · B").waitFor();
    await page.getByText("A good start.", { exact: false }).first().waitFor();
    await page.getByText("Explain what setup() does <b>here</b>.").waitFor();
    // The student can mark a comment as dealt with.
    await page.getByRole("checkbox", { name: "resolved" }).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("0 open comments").waitFor();
    await shot(page, "52-student-feedback");
    // And the Overview points at it.
    await page.getByRole("tree", { name: "Workspace sections" }).getByRole("button", { name: "Overview" }).click();
    await page.getByText("75/100").first().waitFor();
    expect(pageErrors).toEqual([]);
    expect(cspViolations).toEqual([]);
  });
});
