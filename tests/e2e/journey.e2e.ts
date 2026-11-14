import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/server/app.js";
import { closeDb, getDb } from "../../src/server/db/mongo.js";
import { closeRedis } from "../../src/server/db/redis.js";
import { closeQueues, getQueue, getQueueConnection } from "../../src/server/queues/index.js";
import { Worker } from "bullmq";
import { env } from "../../src/server/config/env.js";
import { KitService } from "../../src/server/modules/engineering/kit.service.js";
import { FirmwareService } from "../../src/server/modules/firmware/firmware.service.js";
import { base32Decode, hotp, totpStep } from "../../src/server/utils/crypto.js";
import { FIXTURES } from "../helpers.js";

/**
 * Real-browser journey against the production build served by Fastify.
 * Set CHROME_PATH to use a different Chrome/Chromium binary.
 */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";

let app: FastifyInstance;
let browser: Browser;
let page: Page;
let base: string;
let email: string;
const pageErrors: string[] = [];
const cspViolations: string[] = [];
const workers: Worker[] = [];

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

  // Real job consumers for the queues this journey uses (same handlers as the worker process).
  const connection = getQueueConnection();
  workers.push(
    new Worker("engineering-generation", async (job) => void (await new KitService(db).run(job.data)), { connection, prefix: env.QUEUE_PREFIX }),
    new Worker("firmware-build", async (job) => void (await new FirmwareService(db).run(job.data)), { connection, prefix: env.QUEUE_PREFIX }),
  );

  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => /Content Security Policy|violates the following/i.test(m.text()) && cspViolations.push(m.text().slice(0, 300)));
});

afterAll(async () => {
  await browser?.close();
  await Promise.allSettled(workers.map((w) => w.close()));
  await app?.close();
  for (const q of ["research", "engineering-generation", "firmware-build"]) {
    await getQueue(q).obliterate({ force: true }).catch(() => undefined);
  }
  await (await getDb()).dropDatabase();
  await rm(".e2e-storage", { recursive: true, force: true });
  await closeQueues();
  await Promise.allSettled([closeDb(), closeRedis()]);
});

const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });

afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") await shot(`FAILED-${ctx.task.name.replace(/\W+/g, "-")}`).catch(() => undefined);
});

describe("user journey (real browser)", () => {
  it("registers and onboards", async () => {
    await page.goto(`${base}/`);
    await page.getByRole("heading", { name: /Build what the world forgot/ }).waitFor();
    await shot("01-landing");

    await page.goto(`${base}/register`);
    email = `e2e${Date.now()}@meknovia.test`;
    await page.getByLabel("Email").fill(email);
    await page.getByLabel(/Password/).fill("testpass123");
    await page.getByRole("button", { name: "Create account" }).click();

    await page.waitForURL(/\/onboarding$/);
    // Navigation is a transition: the old page stays visible until the lazy route loads.
    await page.getByRole("heading", { name: "Welcome to Meknovia" }).waitFor();
    await page.getByLabel("Display name").fill("Ada Builder");
    await page.getByLabel(/Country/).fill("NG");
    await page.getByLabel(/Currency/).fill("NGN");
    await page.getByRole("button", { name: "Continue to workspace" }).click();

    await page.waitForURL(/\/app$/);
    await page.getByRole("heading", { name: /Welcome back, Ada Builder/ }).waitFor();
    await shot("02-dashboard");
  });

  it("creates a project through the conversational flow with an uploaded photo", async () => {
    await page.getByRole("link", { name: "New project" }).first().click();
    await page.getByRole("button", { name: /Build my invention/ }).click();
    await page.getByLabel("Project name").fill("Soil moisture alarm");
    await page.getByLabel("Description").fill("A sensor that beeps when my plant's soil is dry.");

    const png = join(SHOTS, "prototype.png");
    await writeFile(png, FIXTURES.png);
    await page.locator('input[type="file"]').setInputFiles(png);
    await page.getByText("prototype.png").waitFor();
    await shot("03-new-project");

    await page.getByRole("button", { name: /Continue/ }).click();
    await page.getByRole("button", { name: "Multimeter" }).click();
    await page.getByRole("button", { name: /Review/ }).click();
    await page.getByText("Here's what MEKNOVIA will do").waitFor();
    await page.getByRole("button", { name: "Confirm and create" }).click();
    await page.getByRole("button", { name: /Open workspace/ }).waitFor({ timeout: 20_000 });
    await shot("04-review-done");
    await page.getByRole("button", { name: /Open workspace/ }).click();
    await page.waitForURL(/\/app\/projects\/[a-f0-9]{24}/);
  });

  it("shows the IDE workspace with files, assistant state and working navigation", async () => {
    await page.getByRole("heading", { name: "Overview" }).waitFor();
    await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByText("Soil moisture alarm").isVisible()).resolves.toBe(true);

    // Explorer → Files shows the uploaded photo; the lightbox opens and closes.
    await page.getByRole("tree").getByRole("button", { name: "Files", exact: true }).click();
    await page.getByText("prototype.png").first().waitFor();
    await page.getByRole("button", { name: /prototype\.png/ }).first().click();
    await page.getByRole("dialog", { name: "prototype.png" }).waitFor();
    await page.keyboard.press("Escape");

    // Assistant reports the real no-provider state.
    await page.getByText("Assistant unavailable").first().waitFor();
    await shot("05-workspace-files");

    // Research was queued during creation and is visible as a real task.
    await page.getByRole("tree").getByRole("button", { name: "Research", exact: true }).click();
    await page.getByRole("heading", { name: "Research" }).waitFor();

    // Command palette opens a section.
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Command palette" }).waitFor();
    await page.keyboard.type("project history");
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Project history" }).waitFor();

    // Hardware panel renders (Web Serial availability depends on the browser).
    await page.getByRole("tree").getByRole("button", { name: "Hardware", exact: true }).click();
    await page.getByRole("heading", { name: "Hardware" }).waitFor();

    // Bottom panel toggles with the keyboard and shows AI activity.
    await page.keyboard.press("Control+j");
    await page.getByRole("tab", { name: /AI activity/ }).click();
    await page.getByText("research").first().waitFor();
    await shot("06-workspace-hardware");
  });

  it("restores the project, open tab and session after a browser refresh", async () => {
    await page.reload();
    await page.getByRole("heading", { name: "Hardware" }).waitFor();
    expect(page.url()).toContain("tab=hardware");
    await expect(page.getByRole("tab", { name: /Overview/ }).isVisible()).resolves.toBe(true);
  });

  it("tooltips appear on keyboard focus", async () => {
    await page.getByRole("button", { name: "Toggle explorer" }).focus();
    await page.getByRole("tooltip").waitFor();
  });

  it("generates starter project files without an AI provider (honest templates)", async () => {
    await page.getByRole("button", { name: "Generate files", exact: true }).click();
    const tree = page.getByRole("tree", { name: "Project files" });
    await tree.getByRole("button", { name: "price-list.json" }).waitFor({ timeout: 20_000 });
    await tree.getByRole("button", { name: "README.md" }).click();
    await page.getByText("Starter template. No AI provider was configured").first().waitFor();
    await shot("07-files-readme");
  });

  it("edits structured files and shows the circuit, 3D assembly and code editor", async () => {
    const projectId = page.url().match(/projects\/([a-f0-9]{24})/)![1]!;
    const api = `${base}/api/v1/projects/${projectId}/files`;
    const list = (await (await page.request.get(api)).json()).data as { id: string; path: string; revision: number }[];
    const put = async (path: string, content: unknown) => {
      const f = list.find((x) => x.path === path);
      const body = typeof content === "string" ? content : JSON.stringify(content, null, 2);
      const res = f
        ? await page.request.put(`${api}/${f.id}`, { data: { content: body, baseRevision: f.revision } })
        : await page.request.post(api, { data: { path, content: body } });
      expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    };
    await put("hardware/circuit.json", {
      format: "meknovia.circuit/1",
      board: "arduino-uno",
      components: [
        { id: "uno", type: "arduino-uno", label: "Arduino Uno", pins: [{ id: "D13", name: "D13" }, { id: "GND", name: "GND" }] },
        { id: "r1", type: "resistor", label: "220 Ω", pins: [{ id: "1", name: "1" }, { id: "2", name: "2" }] },
        { id: "led1", type: "led", label: "Status LED", pins: [{ id: "A", name: "anode" }, { id: "K", name: "cathode" }] },
      ],
      nets: [
        { id: "n1", name: "LED drive", kind: "signal", mcuPin: "D13", connections: [{ component: "uno", pin: "D13" }, { component: "r1", pin: "1" }] },
        { id: "n2", name: "LED anode", kind: "signal", connections: [{ component: "r1", pin: "2" }, { component: "led1", pin: "A" }] },
        { id: "n3", name: "GND", kind: "ground", connections: [{ component: "led1", pin: "K" }, { component: "uno", pin: "GND" }] },
      ],
    });
    await put("cad/assembly.json", {
      format: "meknovia.assembly/1",
      units: "mm",
      enclosure: { width: 90, depth: 70, height: 30, holes: [{ face: "front", u: 0, v: 0, diameter: 5, label: "LED" }] },
      parts: [
        { id: "uno", model: "arduino-uno", label: "Arduino Uno", position: [0, 3, 0] },
        { id: "led1", model: "led-5mm", label: "Status LED", position: [0, 10, 30] },
      ],
    });
    await put("firmware/main/main.ino", 'void setup() {\n  pinMode(13, OUTPUT);\n  Serial.begin(9600);\n  Serial.println("ready");\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(200);\n  digitalWrite(13, LOW);\n  delay(200);\n}\n');
    await put("firmware/build.json", {
      format: "meknovia.firmware/2",
      hardware: { name: "Arduino Uno R3", mcu: "ATmega328P", architecture: "AVR 8-bit", clockHz: 16000000, identification: "e2e" },
      sourceDir: "firmware/main",
      toolchain: { kind: "arduino-cli", platform: "arduino:avr", fqbn: "arduino:avr:uno" },
      flashing: { method: "USB bootloader", steps: ["Connect the board", "arduino-cli upload"] },
    });

    await page.reload();
    const tree = page.getByRole("tree", { name: "Project files" });
    await tree.getByRole("button", { name: "circuit.json" }).click();
    await page.locator(".react-flow").waitFor();
    await page.getByText("Status LED").first().waitFor();
    // One edge per connection after the first in each net: 3 nets × 1 = 3 wires.
    await page.waitForFunction(() => document.querySelectorAll(".react-flow__edge").length === 3);
    await shot("08-circuit");

    await tree.getByRole("button", { name: "assembly.json" }).click();
    await page.locator('[role="img"] canvas').waitFor();
    await page.getByRole("complementary", { name: "Parts" }).getByText("Status LED").waitFor();
    await page.waitForTimeout(800);
    await shot("09-assembly-3d");
    // Wiring view: picking a part zooms to it and lists how to wire it (from the circuit's nets).
    await page.getByText("Wire ends are approximate").waitFor();
    await page.getByRole("complementary", { name: "Parts" }).getByRole("button", { name: /Status LED/ }).click();
    await page.getByText("How to connect it").waitFor();
    await page.getByText("Connect cathode to Arduino Uno pin GND.").waitFor();
    await page.getByText("Connect anode to 220 Ω pin 2 (board pin D13).").waitFor().catch(() => page.getByText(/Connect anode to 220/).waitFor());
    await page.waitForTimeout(700);
    await shot("09b-assembly-wiring");

    await tree.getByRole("button", { name: "main.ino" }).click();
    await page.locator(".monaco-editor").waitFor();
    await page.getByText("digitalWrite").first().waitFor();
    await shot("10-firmware-editor");
  });

  it("compiles the firmware in the sandbox and runs it in the emulator", async () => {
    const sections = page.getByRole("tree", { name: "Workspace sections" });
    await sections.getByRole("button", { name: "Firmware", exact: true }).click();
    await page.getByText("Arduino Uno R3").first().waitFor();
    await page.getByRole("button", { name: "Build firmware" }).click();
    // Real compile (docker) or an honest "unavailable" when the compiler image is missing.
    const done = page.getByText(/^(Succeeded|Failed|Unavailable)$/i).first();
    await done.waitFor({ timeout: 90_000 });
    const status = (await done.textContent())!.toLowerCase();
    await shot("11-firmware-build");
    expect(["succeeded", "unavailable"]).toContain(status);
    if (status !== "succeeded") return;

    await sections.getByRole("button", { name: "Simulation", exact: true }).click();
    await page.getByRole("radio", { name: /Run firmware/ }).click();
    await page.getByRole("button", { name: /^Run$/ }).click();
    await page.getByRole("log").getByText("ready").waitFor({ timeout: 20_000 });
    await page.waitForFunction(() => /t = (?!0\.00)\d+\.\d\d s/.test(document.body.innerText), undefined, { timeout: 20_000 });
    await shot("12-simulation");
    await page.getByRole("button", { name: /Pause/ }).click();
    await page.getByRole("button", { name: /Record result/ }).click();
    await page.getByRole("button", { name: /Recorded/ }).waitFor();
  });

  it("turns on two-factor auth in Settings and requires the code at login", async () => {
    await page.goto(`${base}/app/settings/security`);
    await page.getByRole("button", { name: "Set up two-factor" }).click();
    const secret = (await page.locator("code").filter({ hasText: /^[A-Z2-7]{16,}$/ }).first().textContent())!.trim();
    const code = () => hotp(base32Decode(secret), totpStep());
    await page.getByLabel("Code from the app").fill(code());
    await page.getByRole("button", { name: "Turn on" }).click();
    await page.getByRole("list", { name: "Recovery codes" }).waitFor();
    await shot("13-2fa-recovery-codes");
    await page.getByRole("button", { name: "I've saved them" }).click();
    await page.getByText("10 recovery codes left").waitFor();

    await page.context().clearCookies();
    await page.goto(`${base}/login`);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("testpass123");
    await page.getByRole("button", { name: "Log in" }).click();
    await page.getByRole("heading", { name: "Two-factor check" }).waitFor();
    // A new step so the code isn't a replay of the one used during setup.
    const step = totpStep();
    await page.waitForFunction((s) => Math.floor(Date.now() / 30_000) > s, step, { timeout: 35_000, polling: 500 });
    await page.getByLabel("Authentication code").fill(code());
    await page.getByRole("button", { name: "Verify and log in" }).click();
    await page.waitForURL(/\/app$/);
  });

  it("stores a personal API key without ever showing it again", async () => {
    await page.goto(`${base}/app/settings/providers`);
    const card = page.locator("div.rounded-xl", { hasText: "Mouser parts search" }).last();
    await card.getByRole("button", { name: "Add key" }).click();
    await card.getByLabel("API key").fill("e2e-fake-key-1234ABCD");
    await card.getByRole("button", { name: "Save key" }).click();
    await card.getByText("•••• ABCD").waitFor();
    expect(await page.content()).not.toContain("e2e-fake-key-1234ABCD");
    await shot("14-api-keys");
    await card.getByRole("button", { name: "Remove Mouser parts search key" }).click();
    await card.getByText("Not set").waitFor();
  });

  it("raised no uncaught browser errors", () => {
    expect(pageErrors).toEqual([]);
    expect(cspViolations, "the Content-Security-Policy blocked something the app needs").toEqual([]);
  });
});
