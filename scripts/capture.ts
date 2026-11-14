/**
 * Captures screenshots of the real app in light and dark, for design review
 * and for the documentation.
 *
 *   npm run build && npm run docs:screenshots -- [outputDir] [only-name-substring]
 *
 * It starts the production build against a throw-away database
 * (meknovia_shots), seeds one realistic project through the real API (files,
 * a firmware build that is compiled for real if Docker and the toolchain image
 * exist, a build plan with progress), and drives Chrome (CHROME_PATH or
 * /usr/bin/google-chrome). Nothing it creates touches your normal database.
 */
process.env.MONGODB_DATABASE = "meknovia_shots";
process.env.QUEUE_PREFIX = "meknovia-shots";
process.env.LOCAL_STORAGE_DIR = "./.shots-storage";
process.env.AI_DEFAULT_PROVIDER = "none";
for (const k of ["GOOGLE_API_KEY", "META_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "BEDROCK_API_KEY", "MOUSER_API_KEY"]) process.env[k] = "";

import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";

const out = process.argv[2] ?? "docs/assets/screens";
const only = process.argv[3] ?? "";
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";

const { buildApp } = await import("../src/server/app.js");
const { getDb, closeDb } = await import("../src/server/db/mongo.js");
const { closeRedis } = await import("../src/server/db/redis.js");
const { closeQueues } = await import("../src/server/queues/index.js");
const { FirmwareService } = await import("../src/server/modules/firmware/firmware.service.js");
const { toolchainUnavailable } = await import("../src/server/modules/firmware/compiler.js");

if (!existsSync("dist/client/index.html")) throw new Error("Run `npm run build` first");
const db = await getDb();
if (db.databaseName !== "meknovia_shots") throw new Error("Refusing to run against another database");
await db.dropDatabase();
await rm(process.env.LOCAL_STORAGE_DIR!, { recursive: true, force: true });

const app = await buildApp({ logger: false, serveClient: true });
await app.listen({ port: 0, host: "127.0.0.1" });
const addr = app.server.address();
const base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();

const call = async (method: "post" | "put" | "patch", path: string, data?: unknown) => {
  const r = await page.request[method](`${base}/api/v1${path}`, data === undefined ? {} : { data });
  if (!r.ok()) throw new Error(`${method} ${path}: ${r.status()} ${await r.text()}`);
  return (await r.json()).data;
};

// ---------------------------------------------------------------------------
// Seed: one realistic project
// ---------------------------------------------------------------------------
const email = `maker${Date.now()}@example.com`;
await call("post", "/auth/register", { email, password: "correct-horse-battery" });
await call("put", "/auth/onboarding", { displayName: "Ada Okafor", country: "NG", currency: "NGN", experienceLevel: "maker", interests: ["sensors", "vintage radio"], explanationLevel: "detailed" });
const project = await call("post", "/projects", {
  title: "Soil moisture alarm",
  description: "A small device that beeps when my plant's soil gets too dry. Battery powered, with a buzzer and an LED, in a printed case.",
  type: "invention",
});
const pid: string = project.id;
const file = (path: string, content: unknown) => call("post", `/projects/${pid}/files`, { path, content: typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n` });

await file("README.md", `# Soil moisture alarm

A small device that beeps when a plant's soil is too dry.

## How it works
A resistive soil probe forms a voltage divider with a fixed resistor. The Arduino reads the voltage on **A0**. When the reading stays above a dry threshold for a few seconds, it lights the LED on **D13** and sounds the buzzer on **D8**.

## What you need
- Arduino Uno or compatible
- Resistive soil moisture probe
- Red LED and a 220 Ω resistor
- Piezo buzzer
- 9 V battery with clip

## Safety
Low voltage only. Don't leave the probe powered in wet soil for days: it corrodes. Never short a battery.

## Known unknowns
The dry threshold depends on your soil and probe. Calibrate it (see the test plan).
`);
await file("hardware/circuit.json", {
  format: "meknovia.circuit/1", board: "arduino-uno",
  components: [
    { id: "uno", type: "arduino-uno", label: "Arduino Uno", pins: [{ id: "D13", name: "D13" }, { id: "D8", name: "D8" }, { id: "A0", name: "A0" }, { id: "5V", name: "5V" }, { id: "GND", name: "GND" }], props: {} },
    { id: "r1", type: "resistor", label: "220 Ω", pins: [{ id: "1", name: "1" }, { id: "2", name: "2" }], props: { ohms: 220 } },
    { id: "led1", type: "led", label: "Status LED", pins: [{ id: "A", name: "anode" }, { id: "K", name: "cathode" }], props: {} },
    { id: "bz1", type: "buzzer", label: "Piezo buzzer", pins: [{ id: "+", name: "+" }, { id: "-", name: "−" }], props: {} },
    { id: "probe", type: "sensor-module", label: "Soil probe", pins: [{ id: "VCC", name: "VCC" }, { id: "SIG", name: "SIG" }, { id: "GND", name: "GND" }], props: {} },
  ],
  nets: [
    { id: "n1", name: "LED drive", kind: "signal", mcuPin: "D13", connections: [{ component: "uno", pin: "D13" }, { component: "r1", pin: "1" }] },
    { id: "n2", name: "LED anode", kind: "signal", mcuPin: null, connections: [{ component: "r1", pin: "2" }, { component: "led1", pin: "A" }] },
    { id: "n3", name: "Buzzer", kind: "signal", mcuPin: "D8", connections: [{ component: "uno", pin: "D8" }, { component: "bz1", pin: "+" }] },
    { id: "n4", name: "Moisture", kind: "signal", mcuPin: null, connections: [{ component: "probe", pin: "SIG" }, { component: "uno", pin: "A0" }] },
    { id: "n5", name: "5V", kind: "power", mcuPin: null, connections: [{ component: "uno", pin: "5V" }, { component: "probe", pin: "VCC" }] },
    { id: "n6", name: "GND", kind: "ground", mcuPin: null, connections: [{ component: "uno", pin: "GND" }, { component: "led1", pin: "K" }, { component: "bz1", pin: "-" }, { component: "probe", pin: "GND" }] },
  ],
  notes: "",
});
await file("cad/assembly.json", {
  format: "meknovia.assembly/1", units: "mm",
  enclosure: { width: 90, depth: 70, height: 32, wall: 2, lidHeight: 3, holes: [{ face: "front", u: -20, v: 0, diameter: 5, label: "LED" }, { face: "front", u: 20, v: 0, diameter: 12, label: "Buzzer" }, { face: "right", u: 0, v: 0, diameter: 8, label: "Probe lead" }] },
  parts: [
    { id: "uno", model: "arduino-uno", label: "Arduino Uno", position: [0, 3, 0] },
    { id: "led1", model: "led-5mm", label: "Status LED", position: [-20, 12, 30] },
    { id: "bz1", model: "buzzer", label: "Piezo buzzer", position: [20, 12, 28] },
  ],
});
await file("bom/price-list.json", {
  format: "meknovia.price-list/1", currency: "NGN", sourcedAt: null, sourcingNote: null,
  items: [
    { id: "uno", name: "Arduino Uno R3", category: "component", quantity: 1, specs: "Arduino Uno R3 ATmega328P", usedBy: ["uno"], offers: [], selectedOffer: null, userUnitPrice: 18500, owned: true, notes: "Already have one" },
    { id: "probe", name: "Resistive soil moisture probe", category: "component", quantity: 1, specs: "soil moisture sensor resistive 3 pin", usedBy: ["probe"], offers: [], selectedOffer: null, userUnitPrice: 1800, owned: false, notes: "" },
    { id: "led", name: "Red LED 5 mm", category: "component", quantity: 1, specs: "LED red 5mm through hole", usedBy: ["led1"], offers: [], selectedOffer: null, userUnitPrice: 50, owned: false, notes: "" },
    { id: "r220", name: "Resistor 220 Ω 1/4 W", category: "component", quantity: 1, specs: "resistor 220 ohm 1/4W", usedBy: ["r1"], offers: [], selectedOffer: null, userUnitPrice: null, owned: false, notes: "" },
    { id: "buzz", name: "Piezo buzzer 5 V", category: "component", quantity: 1, specs: "piezo buzzer active 5V", usedBy: ["bz1"], offers: [], selectedOffer: null, userUnitPrice: 400, owned: false, notes: "" },
    { id: "iron", name: "Soldering iron", category: "tool", quantity: 1, specs: "", usedBy: [], offers: [], selectedOffer: null, userUnitPrice: null, owned: true, notes: "" },
  ],
});
await file("firmware/main/main.ino", `// Soil moisture alarm
const int PROBE = A0, LED = 13, BUZZER = 8;
const int DRY = 600;          // calibrate for your soil
const unsigned long HOLD_MS = 3000;
unsigned long dryStart = 0;

void setup() {
  pinMode(LED, OUTPUT);
  pinMode(BUZZER, OUTPUT);
  Serial.begin(9600);
  Serial.println("ready");
}

void loop() {
  int v = analogRead(PROBE);
  bool dry = v > DRY;
  if (dry && dryStart == 0) dryStart = millis();
  if (!dry) dryStart = 0;
  bool alarm = dry && millis() - dryStart > HOLD_MS;
  digitalWrite(LED, alarm ? HIGH : LOW);
  digitalWrite(BUZZER, alarm && (millis() / 400) % 2 ? HIGH : LOW);
  delay(50);
}
`);
await file("firmware/build.json", {
  format: "meknovia.firmware/2",
  hardware: { name: "Arduino Uno R3", mcu: "ATmega328P", architecture: "AVR 8-bit", clockHz: 16000000, identification: "Named in the project brief." },
  sourceDir: "firmware/main",
  toolchain: { kind: "arduino-cli", platform: "arduino:avr", platformVersion: null, boardManagerUrls: [], fqbn: "arduino:avr:uno", libraries: [] },
  flashing: { method: "USB bootloader (stock Uno)", steps: ["Connect the Uno with a USB cable.", "Find its port with `arduino-cli board list`.", "Upload: `arduino-cli upload -p <port> --fqbn arduino:avr:uno --input-file main.ino.hex`."] },
});
const step = (id: string, title: string, extra: object = {}) => ({ id, title, kind: "assemble", instructions: `Do this carefully: **${title.toLowerCase()}**.`, ...extra });
await file("build/plan.json", {
  format: "meknovia.build-plan/1",
  notes: "Work at a clear table. Keep the battery disconnected until the final stage.",
  stages: [
    { id: "prepare", title: "Prepare", summary: "Check what you have before you start.", steps: [
      step("check-parts", "Check the parts against the list", { kind: "prepare", checklist: ["Everything on the parts list is here", "No bent pins on the Arduino"], expectedResult: "Nothing is missing or damaged.", evidenceHint: "Photo of the parts laid out" }),
      step("tools", "Set up your tools", { kind: "prepare", tools: ["soldering iron", "multimeter"] }),
    ] },
    { id: "wire", title: "Wire the circuit", steps: [
      step("led", "Wire the LED and resistor", { kind: "wire", instructions: "Connect **D13** to the 220 Ω resistor, then to the LED's longer leg. The shorter leg goes to **GND**.", expectedResult: "The LED is on the breadboard with its resistor.", evidenceHint: "Close-up of the LED wiring", safety: { level: "caution", note: "Check the LED direction. It only works one way round." } }),
      step("probe", "Connect the soil probe", { kind: "wire", parts: ["Resistive soil moisture probe"] }),
    ] },
    { id: "power", title: "Power up", steps: [
      step("battery", "Connect the battery", { kind: "wire", safety: { level: "danger", note: "A shorted battery can get hot and burn you. Check for shorts with the power off first.", requiresAck: true } }),
      step("flash", "Upload the firmware", { kind: "program" }),
    ] },
  ],
});

// Real compile (when the toolchain image is there), so the Firmware and Simulation screens show a real build.
let built = false;
const unavailable = await toolchainUnavailable("arduino-cli");
if (!unavailable) {
  const me = await (await page.request.get(`${base}/api/v1/auth/me`)).json();
  const q = await call("post", `/projects/${pid}/firmware/build`);
  await new FirmwareService(await getDb()).run({ projectId: pid, userId: me.data.id, ...q });
  built = true;
} else console.warn(`No firmware build in the screenshots: ${unavailable}`);

// Progress: two steps done, one in progress.
await page.request.patch(`${base}/api/v1/projects/${pid}/build/steps/check-parts`, { data: { status: "done", checklistDone: [0, 1], note: "All there. The probe is a bit longer than I expected." } });
await page.request.patch(`${base}/api/v1/projects/${pid}/build/steps/tools`, { data: { status: "done" } });
await page.request.patch(`${base}/api/v1/projects/${pid}/build/steps/led`, { data: { status: "doing" } });
await call("post", `/projects/${pid}/tests`, { testName: "LED lights when the probe is dry", procedure: "Hold the probe in air for 5 s.", expectedResult: "LED on after 3 s", actualResult: "LED came on after about 3 s.", outcome: "pass", measurements: [{ name: "A0 in air", value: "812", unit: "" }], source: "manual" });

// Evidence and sharing: a recorded simulation run supports "simulated"; then publish a snapshot.
await call("post", `/projects/${pid}/tests`, { testName: "Firmware simulation run", procedure: "Ran the build in the emulator for 5 s.", actualResult: "Serial printed ready; D13 stayed low while the probe was wet.", outcome: "inconclusive", source: "simulation" });
await call("put", `/projects/${pid}/verification`, { level: "simulated" });
await call("post", `/projects/${pid}/publish`, { title: "Soil moisture alarm", summary: "A battery-powered alarm that beeps and lights an LED when a plant's soil is too dry. Uses a resistive probe, an Arduino Uno and a printed case.", category: "education", license: "CC-BY-4.0", tags: ["plants", "sensor", "arduino"], rightsToShare: true });
const me = await (await page.request.get(`${base}/api/v1/auth/me`)).json();
void me;
await call("post", `/community/publications/${(await (await page.request.get(`${base}/api/v1/community/mine`)).json()).data[0].slug}/comments`, { body: "Which soil probe did you use? Mine corroded after a week." });
// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------
const dir = (theme: string) => join(out, theme);
const shot = async (theme: string, name: string) => {
  if (only && !name.includes(only)) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(dir(theme), `${name}.png`) });
  console.log(`  ${theme}/${name}`);
};
const go = async (path: string) => {
  await page.goto(`${base}${path}`);
  await page.waitForLoadState("networkidle").catch(() => undefined);
};
const openFile = async (name: string) => {
  await page.getByRole("tree", { name: "Project files" }).getByRole("button", { name }).click();
  await page.waitForTimeout(900);
};

for (const theme of ["dark", "light"] as const) {
  await mkdir(dir(theme), { recursive: true });
  await ctx.addInitScript((t) => localStorage.setItem("meknovia.theme", JSON.stringify({ state: { mode: t }, version: 0 })), theme);
  await page.emulateMedia({ colorScheme: theme });
  console.log(theme);

  // Signed-out pages
  await page.context().clearCookies();
  await go("/");
  await shot(theme, "01-landing");
  await go("/login");
  await shot(theme, "02-login");
  await page.goto(`${base}/register`);
  await shot(theme, "03-register");
  // Sign in
  await go("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(/\/app$/);

  await go("/app");
  await shot(theme, "10-dashboard");
  await go("/app/projects");
  await shot(theme, "11-projects");
  await go("/app/projects/new");
  await shot(theme, "12-new-project");

  const ws = `/app/projects/${pid}`;
  await go(`${ws}?tab=overview`);
  await shot(theme, "20-workspace-overview");
  await go(`${ws}?tab=files`);
  await shot(theme, "21-workspace-files");
  await go(`${ws}?tab=engineering`);
  await shot(theme, "22-engineering");
  await go(`${ws}?tab=build`);
  await page.getByRole("button", { name: /Wire the LED/ }).click().catch(() => undefined);
  await shot(theme, "23-build");
  await go(`${ws}?tab=software`);
  await shot(theme, "24-firmware");
  await go(`${ws}?tab=hardware`);
  await shot(theme, "25-hardware");
  await go(`${ws}?tab=testing`);
  await shot(theme, "26-testing");
  await go(`${ws}?tab=troubleshooting`);
  await shot(theme, "27-troubleshooting");
  await go(`${ws}?tab=documentation`);
  await shot(theme, "28-export");
  await go(`${ws}?tab=history`);
  await shot(theme, "29-history");

  // File editors
  await go(`${ws}?tab=overview`);
  await openFile("README.md");
  await shot(theme, "30-file-readme");
  await openFile("main.ino");
  await shot(theme, "31-file-firmware");
  await openFile("circuit.json");
  await page.waitForTimeout(700);
  await shot(theme, "32-file-circuit");
  await openFile("assembly.json");
  await page.waitForTimeout(1200);
  await shot(theme, "33-file-assembly-3d");
  await openFile("price-list.json");
  await shot(theme, "34-file-price-list");

  // Simulation (real emulator when a build exists)
  await go(`${ws}?tab=simulation`);
  if (built) {
    await page.getByRole("radio", { name: /Run firmware/ }).click().catch(() => undefined);
    await page.getByRole("button", { name: /^Run$/ }).click().catch(() => undefined);
    await page.waitForTimeout(1800);
  }
  await shot(theme, "35-simulation");

  // Verify, share and discover
  await go(`${ws}?tab=share`);
  await shot(theme, "50-verify-share");
  await go("/app/discover");
  await shot(theme, "51-discover");
  const slug = (await (await page.request.get(`${base}/api/v1/community/mine`)).json()).data[0].slug as string;
  await go(`/app/discover/${slug}`);
  await shot(theme, "52-publication");
  await go("/app/community");
  await shot(theme, "53-community");
  // Settings, one screen per section
  for (const tab of ["account", "appearance", "security", "providers", "voice", "system", "shortcuts", "about"]) {
    await go(`/app/settings/${tab}`);
    await shot(theme, `40-settings-${tab}`);
  }
}

await browser.close();
await app.close();
await (await getDb()).dropDatabase();
await rm(process.env.LOCAL_STORAGE_DIR!, { recursive: true, force: true });
await closeQueues();
await Promise.allSettled([closeDb(), closeRedis()]);
console.log(`Screenshots written to ${out}`);
