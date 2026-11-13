import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { Worker } from "bullmq";
import { buildApp } from "../../src/server/app.js";
import { closeDb, getDb } from "../../src/server/db/mongo.js";
import { closeRedis } from "../../src/server/db/redis.js";
import { closeQueues, getQueue, getQueueConnection } from "../../src/server/queues/index.js";
import { env } from "../../src/server/config/env.js";
import { FirmwareService } from "../../src/server/modules/firmware/firmware.service.js";
import { toolchainUnavailable } from "../../src/server/modules/firmware/compiler.js";

/**
 * The emulators in a real browser: a program compiled by the app's own
 * toolchain (sdcc for an 8051; arduino-pico for a Pico, opt-in because it
 * downloads the board core) runs in the Simulation panel and its serial output
 * and pin changes show up. Needs `npm run build` and Docker.
 */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";
let app: FastifyInstance;
let browser: Browser;
let page: Page;
let base: string;
let cookie = "";
let worker: Worker;
const pageErrors: string[] = [];
const cspViolations: string[] = [];

async function api(method: string, url: string, body?: unknown) {
  const res = await fetch(`${base}/api/v1${url}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const set = res.headers.getSetCookie().find((c) => c.startsWith("mek_session="));
  if (set) cookie = set.split(";")[0]!;
  const json = (await res.json()) as { data: never };
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(json)}`);
  return json.data as Record<string, string>;
}
async function projectWith(title: string, files: Record<string, unknown>): Promise<string> {
  const id = (await api("POST", "/projects", { title, description: "Emulator e2e", type: "invention" }))!.id!;
  for (const [path, content] of Object.entries(files)) {
    await api("POST", `/projects/${id}/files`, { path, content: typeof content === "string" ? content : JSON.stringify(content) });
  }
  return id;
}
const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });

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
  worker = new Worker("firmware-build", async (job) => void (await new FirmwareService(db).run(job.data)), { connection: getQueueConnection(), prefix: env.QUEUE_PREFIX });
  await api("POST", "/auth/register", { email: `emu${Date.now()}@meknovia.test`, password: "testpass123" });
  await api("PUT", "/auth/onboarding", { displayName: "Emu Tester", country: "NG", currency: "USD", experienceLevel: "beginner", explanationLevel: "detailed", interests: [] });
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "mek_session", value: cookie.split("=")[1]!, url: base }]);
  page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => /Content Security Policy|violates the following/i.test(m.text()) && cspViolations.push(m.text().slice(0, 300)));
});
afterAll(async () => {
  await browser?.close();
  await worker?.close();
  await app?.close();
  await getQueue("firmware-build").obliterate({ force: true }).catch(() => undefined);
  await (await getDb()).dropDatabase();
  await rm(".e2e-storage", { recursive: true, force: true });
  await closeQueues();
  await Promise.allSettled([closeDb(), closeRedis()]);
});
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") await shot(`FAILED-${ctx.task.name.replace(/\W+/g, "-")}`).catch(() => undefined);
});

async function buildAndRun(projectId: string, hardwareText: string) {
  await page.goto(`${base}/app/projects/${projectId}`);
  const sections = page.getByRole("tree", { name: "Workspace sections" });
  await sections.getByRole("button", { name: "Firmware", exact: true }).click();
  await page.getByText(hardwareText).first().waitFor();
  await page.getByRole("button", { name: "Build firmware" }).click();
  const done = page.getByText(/^(Succeeded|Failed|Unavailable)$/i).first();
  await done.waitFor({ timeout: 600_000 });
  expect((await done.textContent())!.toLowerCase()).toBe("succeeded");
  await sections.getByRole("button", { name: "Simulation", exact: true }).click();
  await page.getByRole("radio", { name: /Run firmware/ }).click();
  await page.getByRole("button", { name: /^Run$/ }).click();
}

describe("emulators (real browser)", () => {
  it("runs a sdcc-built 8051 program: serial text and port pins", async () => {
    if (await toolchainUnavailable("native")) return;
    const pid = await projectWith("8051 blinker", {
      "firmware/main/main.c": `#include <8051.h>
static void putc(char c) { SBUF = c; while (!TI) {} TI = 0; }
static void puts(const char *s) { while (*s) putc(*s++); }
void main(void) {
  volatile unsigned int d;
  TMOD = 0x20; TH1 = 0xFD; SCON = 0x50; TR1 = 1; TI = 0;
  puts("hello 8051\\n");
  while (1) { P1_0 = !P1_0; for (d = 0; d < 3000; d++) {} puts("tick\\n"); }
}
`,
      "firmware/build.json": {
        format: "meknovia.firmware/2",
        hardware: { name: "8052 trainer board", mcu: "AT89S52", architecture: "8051", clockHz: 11059200, identification: "e2e" },
        sourceDir: "firmware/main",
        toolchain: { kind: "native", commands: [["sdcc", "-mmcs51", "main.c"], ["packihx", "main.ihx"]], artifacts: ["main.ihx"] },
        flashing: { method: "programmer", steps: ["Use your programmer"] },
      },
      "hardware/circuit.json": {
        format: "meknovia.circuit/1", board: "AT89S52",
        components: [
          { id: "u1", type: "AT89S52", label: "AT89S52", pins: [{ id: "P1.0", name: "P1.0" }, { id: "GND", name: "GND" }] },
          { id: "r1", type: "resistor", label: "330 Ω", pins: [{ id: "1", name: "1" }, { id: "2", name: "2" }] },
          { id: "led1", type: "led", label: "Status LED", pins: [{ id: "A", name: "anode" }, { id: "K", name: "cathode" }] },
        ],
        nets: [
          { id: "n1", name: "LED drive", kind: "signal", mcuPin: "P1.0", connections: [{ component: "u1", pin: "P1.0" }, { component: "r1", pin: "1" }] },
          { id: "n2", name: "LED anode", kind: "signal", connections: [{ component: "r1", pin: "2" }, { component: "led1", pin: "A" }] },
          { id: "n3", name: "GND", kind: "ground", connections: [{ component: "led1", pin: "K" }, { component: "u1", pin: "GND" }] },
        ],
        notes: "",
      },
    });
    await buildAndRun(pid, "8052 trainer board");
    const log = page.getByRole("log");
    await log.getByText("hello 8051").waitFor({ timeout: 20_000 });
    await log.getByText("tick").first().waitFor({ timeout: 20_000 });
    await page.getByText("Serial (UART)").waitFor();
    await page.getByText("P1.0", { exact: true }).first().waitFor();
    await page.getByText(/Emulated AT89S52/).waitFor();
    await shot("20-emulator-8051");
    expect(pageErrors).toEqual([]);
    expect(cspViolations).toEqual([]);
  });

  it.runIf(process.env.E2E_PICO === "1")("runs an arduino-pico sketch: USB serial and the LED pin", async () => {
    if (await toolchainUnavailable("arduino-cli")) return;
    const pid = await projectWith("Pico blinker", {
      "firmware/main/main.ino": 'void setup() {\n  pinMode(LED_BUILTIN, OUTPUT);\n  Serial.begin(115200);\n  delay(100);\n  Serial.println("pico alive");\n}\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(250);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(250);\n  Serial.println("tick");\n}\n',
      "firmware/build.json": {
        format: "meknovia.firmware/2",
        hardware: { name: "Raspberry Pi Pico", mcu: "RP2040", architecture: "ARM Cortex-M0+", clockHz: 125000000, identification: "e2e" },
        sourceDir: "firmware/main",
        toolchain: { kind: "arduino-cli", platform: "rp2040:rp2040", fqbn: "rp2040:rp2040:rpipico", boardManagerUrls: ["https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json"] },
        flashing: { method: "UF2 drive", steps: ["Hold BOOTSEL", "Copy the .uf2"], protocol: "uf2-drive" },
      },
      "hardware/circuit.json": {
        format: "meknovia.circuit/1", board: "pico",
        components: [
          { id: "pico", type: "pico", label: "Raspberry Pi Pico", pins: [{ id: "GP25", name: "GP25" }, { id: "GND", name: "GND" }] },
          { id: "led1", type: "led", label: "Onboard LED", pins: [{ id: "A", name: "anode" }, { id: "K", name: "cathode" }] },
        ],
        nets: [
          { id: "n1", name: "LED drive", kind: "signal", mcuPin: "GP25", connections: [{ component: "pico", pin: "GP25" }, { component: "led1", pin: "A" }] },
          { id: "n2", name: "GND", kind: "ground", connections: [{ component: "led1", pin: "K" }, { component: "pico", pin: "GND" }] },
        ],
        notes: "",
      },
    });
    await buildAndRun(pid, "Raspberry Pi Pico");
    const log = page.getByRole("log");
    await log.getByText("pico alive").waitFor({ timeout: 30_000 });
    await log.getByText("tick").first().waitFor({ timeout: 30_000 });
    await shot("21-emulator-pico");
    expect(pageErrors).toEqual([]);
    expect(cspViolations).toEqual([]);
  });
});
