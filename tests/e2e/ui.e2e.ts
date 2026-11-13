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

/** Layout and theming in real Chrome: settings scroll, tab names, light/dark/system. */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";

let app: FastifyInstance;
let browser: Browser;
let page: Page;
let base = "";
let projectId = "";
const pageErrors: string[] = [];
const cspViolations: string[] = [];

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
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: "dark" });
  page = await context.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => /Content Security Policy|violates the following/i.test(m.text()) && cspViolations.push(m.text().slice(0, 300)));

  const call = async (method: "post" | "put", path: string, data: unknown) => {
    const r = await page.request[method](`${base}/api/v1${path}`, { data });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return (await r.json()).data;
  };
  await call("post", "/auth/register", { email: `ui${Date.now()}@meknovia.test`, password: "testpass123" });
  await call("put", "/auth/onboarding", { displayName: "Ada Builder", country: "NG", currency: "NGN", experienceLevel: "beginner" });
  projectId = (await call("post", "/projects", { title: "Layout bench", description: "For layout tests.", type: "invention" })).id;
  // Long file names make the tab strip crowded.
  for (const path of ["firmware/main/soil-moisture-alarm-main.ino", "docs/assembly-and-calibration-notes.md", "docs/parts-sourcing-and-substitutions.md", "docs/enclosure-printing-instructions.md"]) {
    await call("post", `/projects/${projectId}/files`, { path, content: "x" });
  }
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
  if (ctx.task.result?.state === "fail") await page.screenshot({ path: join(SHOTS, `FAILED-${ctx.task.name.replace(/\W+/g, "-")}.png`) }).catch(() => undefined);
});

const theme = () => page.evaluate(() => document.documentElement.getAttribute("data-theme"));
const bodyBg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

describe("settings", () => {
  it("opens on Account, and a long section scrolls to its last form", async () => {
    await page.goto(`${base}/app/settings`);
    await page.waitForURL(/\/app\/settings\/account$/);
    await page.goto(`${base}/app/settings/providers`);
    const pane = page.getByRole("main", { name: "AI providers & keys" });
    await pane.getByText("Mouser parts search").waitFor();
    const before = await pane.evaluate((el) => ({ scrollable: el.scrollHeight > el.clientHeight, top: el.scrollTop }));
    expect(before.scrollable, "taller than the window, so it has to scroll").toBe(true);
    await pane.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(before.top);
    const mouser = page.locator("div.rounded-xl", { hasText: "Mouser parts search" }).last();
    await mouser.getByRole("button", { name: "Add key" }).click();
    await expect(mouser.getByLabel("API key").isVisible()).resolves.toBe(true);
  });

  it("has every section at its own address", async () => {
    for (const [tab, heading] of [["account", "Account"], ["appearance", "Appearance"], ["security", "Security"], ["providers", "AI providers & keys"], ["voice", "Voice & camera"], ["system", "System"], ["shortcuts", "Keyboard shortcuts"], ["about", "About"]] as const) {
      await page.goto(`${base}/app/settings/${tab}`);
      await page.getByRole("heading", { name: heading, level: 1 }).waitFor();
    }
  });

  it("filters sections with search", async () => {
    await page.goto(`${base}/app/settings/account`);
    await page.getByPlaceholder("Search").fill("2fa");
    await expect(page.getByRole("link", { name: "Security" }).isVisible()).resolves.toBe(true);
    await expect(page.getByRole("link", { name: "Appearance" }).count()).resolves.toBe(0);
  });

  it("saves profile changes", async () => {
    await page.goto(`${base}/app/settings/account`);
    await page.getByLabel("Display name").fill("Ada the Maker");
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByText("Saved", { exact: true }).waitFor();
    await page.reload();
    await expect.poll(() => page.getByLabel("Display name").inputValue()).toBe("Ada the Maker");
  });
});

describe("editor tabs", () => {
  it("show full names, scroll sideways when crowded, and can be listed", async () => {
    await page.setViewportSize({ width: 1100, height: 720 });
    await page.goto(`${base}/app/projects/${projectId}`);
    const tree = page.getByRole("tree", { name: "Project files" });
    for (const name of ["soil-moisture-alarm-main.ino", "assembly-and-calibration-notes.md", "parts-sourcing-and-substitutions.md", "enclosure-printing-instructions.md"]) {
      await tree.getByRole("button", { name }).click();
    }
    const strip = page.getByRole("tablist", { name: "Open editors" });
    // Nothing is cut off: every tab is as wide as its content.
    const cut = await strip.locator('[role="tab"]').evaluateAll((tabs) =>
      tabs.map((t) => {
        const label = t.querySelector("span:not(.absolute)") as HTMLElement | null;
        return { text: label?.textContent ?? "", truncated: !!label && label.scrollWidth > label.clientWidth + 1 };
      }),
    );
    expect(cut.length).toBeGreaterThanOrEqual(5);
    expect(cut.filter((c) => c.truncated), "no tab name may be truncated").toEqual([]);
    // Crowded: the strip scrolls, and the last tab (the active one) is in view.
    expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const last = strip.getByRole("tab", { name: /enclosure-printing-instructions\.md/ });
    const [box, host] = await Promise.all([last.boundingBox(), strip.boundingBox()]);
    expect(box!.x + box!.width).toBeLessThanOrEqual(host!.x + host!.width + 1);

    await page.getByRole("button", { name: /All open tabs/ }).click();
    const menu = page.getByRole("menu", { name: "Open tabs" });
    await expect(menu.getByRole("menuitem").count()).resolves.toBeGreaterThanOrEqual(5);
    await menu.getByRole("menuitem", { name: /soil-moisture-alarm-main\.ino/ }).click();
    await expect(strip.getByRole("tab", { name: /soil-moisture-alarm-main\.ino/ }).getAttribute("aria-selected")).resolves.toBe("true");
    await page.screenshot({ path: join(SHOTS, "30-tabs.png") });
  });
});

describe("theme", () => {
  it("follows the system by default, and the choice sticks across reloads", async () => {
    await page.goto(`${base}/app/settings/appearance`);
    await page.emulateMedia({ colorScheme: "dark" });
    expect(await theme()).toBe("dark");
    const dark = await bodyBg();

    await page.getByRole("radio", { name: /Light/ }).click();
    expect(await theme()).toBe("light");
    expect(await bodyBg()).not.toBe(dark);
    await page.reload();
    expect(await theme(), "saved choice is applied before the page paints").toBe("light");

    await page.getByRole("radio", { name: /System/ }).click();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(theme).toBe("dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(theme).toBe("light");
  });

  it("the toolbar button cycles system, light and dark", async () => {
    await page.goto(`${base}/app/settings/appearance`);
    await page.getByRole("radio", { name: /System/ }).click();
    const toggle = () => page.getByRole("button", { name: /^Theme: / });
    await expect(toggle().getAttribute("aria-label")).resolves.toMatch(/Theme: System\. Switch to Light/);
    await toggle().click();
    await expect(toggle().getAttribute("aria-label")).resolves.toMatch(/Theme: Light\. Switch to Dark/);
    await toggle().click();
    expect(await theme()).toBe("dark");
    await page.getByRole("radio", { name: /System/ }).click();
  });

  it("code editor and 3D view follow the theme", async () => {
    await page.getByRole("radio", { name: /Dark/ }).click();
    await page.goto(`${base}/app/projects/${projectId}`);
    await page.getByRole("tree", { name: "Project files" }).getByRole("button", { name: "soil-moisture-alarm-main.ino" }).click();
    await page.locator(".monaco-editor").waitFor();
    const editorBg = () => page.locator(".monaco-editor .monaco-editor-background").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    const darkBg = await editorBg();
    await page.getByRole("button", { name: /^Theme: /, }).click(); // dark → system (dark here)
    await page.getByRole("button", { name: /^Theme: /, }).click(); // → light
    await expect.poll(theme).toBe("light");
    await expect.poll(editorBg).not.toBe(darkBg);
    await page.screenshot({ path: join(SHOTS, "31-editor-light.png") });
  });
});

describe("content security policy", () => {
  it("blocks injected inline scripts (and our detector notices)", async () => {
    await page.goto(`${base}/app/settings/about`);
    await page.getByRole("heading", { name: "About", level: 1 }).waitFor();
    const before = cspViolations.length;
    const ran = await page.evaluate(() => {
      (window as unknown as { __xss?: boolean }).__xss = false;
      const s = document.createElement("script");
      s.textContent = "window.__xss = true";
      document.body.appendChild(s);
      return (window as unknown as { __xss?: boolean }).__xss;
    });
    expect(ran, "an injected inline script must not run").toBe(false);
    await expect.poll(() => cspViolations.length).toBeGreaterThan(before);
    cspViolations.length = 0; // expected violation; don't fail the final check
  });

  it("is sent with the page and with static files", async () => {
    for (const path of ["/", "/theme-init.js"]) {
      const r = await page.request.get(`${base}${path}`);
      expect(r.headers()["content-security-policy"], path).toContain("script-src 'self'");
      expect(r.headers()["x-content-type-options"], path).toBe("nosniff");
    }
  });
});

describe("login form", () => {
  it("inputs are visible in both themes (not the same colour as the card)", async () => {
    await page.context().clearCookies();
    for (const scheme of ["dark", "light"] as const) {
      await page.evaluate((s) => localStorage.setItem("meknovia.theme", JSON.stringify({ state: { mode: s }, version: 0 })), scheme);
      await page.goto(`${base}/login`);
      await page.getByLabel("Email").waitFor();
      const colours = await page.evaluate(() => {
        const input = document.querySelector("input[type=email]") as HTMLElement;
        const card = input.closest("div.rounded-xl") as HTMLElement;
        const cs = getComputedStyle(input);
        return { input: cs.backgroundColor, border: cs.borderTopColor, card: getComputedStyle(card).backgroundColor };
      });
      expect(colours.input, `${scheme}: input fill differs from the card`).not.toBe(colours.card);
      expect(colours.border).not.toBe("rgba(0, 0, 0, 0)");
    }
  });

  it("raised no uncaught browser errors", () => {
    expect(pageErrors).toEqual([]);
    expect(cspViolations, "the Content-Security-Policy blocked something the app needs").toEqual([]);
  });
});
