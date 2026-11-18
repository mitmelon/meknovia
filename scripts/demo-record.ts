/**
 * Records the MEKNOVIA demo video from the real app.
 *
 *   npm run build && npm run demo:record
 *
 * It starts the app on a private database (meknovia_demo_record, wiped first),
 * seeds the demo through the real API (compiling the firmware for real in the
 * sandbox), then drives Chrome through the story with captions on screen and
 * records it. Output: demo/meknovia-demo.mp4 (1440x900, no audio) plus the raw
 * .webm. Add a voice-over and a short clip of Kiro, and keep it under 3 minutes.
 *
 * Nothing in the recording is mocked: every screen is the app responding to
 * real clicks. The device log in the repair scene is a labelled sample,
 * because capturing one needs real hardware.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

process.env.MONGODB_DATABASE = "meknovia_demo_record";
process.env.QUEUE_PREFIX = "meknovia-demo-record";
process.env.LOCAL_STORAGE_DIR = "./.demo-record-storage";
process.env.RATE_LIMITS = "off";
process.env.NODE_ENV ??= "development";

const OUT_DIR = "demo";
const RAW_DIR = join(OUT_DIR, ".raw");
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const W = 1440, H = 900;

if (!existsSync("dist/client/index.html")) {
  console.error("Run `npm run build` first: the recording uses the production client.");
  process.exit(1);
}

const { chromium } = await import("playwright-core");
const { buildApp } = await import("../src/server/app.js");
const { getDb, closeDb } = await import("../src/server/db/mongo.js");
const { closeRedis } = await import("../src/server/db/redis.js");
const { closeQueues } = await import("../src/server/queues/index.js");
const { FirmwareService } = await import("../src/server/modules/firmware/firmware.service.js");
const { seedDemo, DEMO_PASSWORD, DEMO_USERS } = await import("./demo-seed.js");

const db = await getDb();
if (db.databaseName !== "meknovia_demo_record") throw new Error("Refusing to record against a database other than meknovia_demo_record");
await db.dropDatabase();
await rm(process.env.LOCAL_STORAGE_DIR, { recursive: true, force: true });

const app = await buildApp({ logger: false, serveClient: true });
await app.listen({ port: 0, host: "127.0.0.1" });
const addr = app.server.address();
const base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

console.log("Seeding the demo (compiles the firmware in the sandbox; the first run can take a few minutes)…");
const seed = await seedDemo(app, (job) => new FirmwareService(db).run(job));
for (const n of seed.notes) console.log(`  note: ${n}`);
if (seed.firmware === "unavailable") console.log("  The emulator scene will be skipped: build the toolchain images (install guide) to include it.");

await rm(RAW_DIR, { recursive: true, force: true });
await mkdir(RAW_DIR, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: RAW_DIR, size: { width: W, height: H } }, colorScheme: "dark" });
const page = await ctx.newPage();
page.setDefaultTimeout(60_000);

const sleep = (ms: number) => page.waitForTimeout(ms);
/** A caption bar at the bottom of the screen. Re-added after full page loads. */
async function caption(text: string, ms = 3500) {
  await page.evaluate((t) => {
    let el = document.getElementById("mek-demo-caption");
    if (!el) {
      el = document.createElement("div");
      el.id = "mek-demo-caption";
      el.setAttribute("aria-hidden", "true");
      Object.assign(el.style, {
        position: "fixed", left: "50%", bottom: "40px", transform: "translateX(-50%)", zIndex: "2147483647",
        maxWidth: "980px", padding: "14px 26px", borderRadius: "14px", background: "rgba(12,12,12,0.86)",
        color: "#fff", font: "600 22px/1.35 Geist, system-ui, sans-serif", textAlign: "center",
        boxShadow: "0 12px 40px rgba(0,0,0,.45)", border: "1px solid rgba(245,179,1,.55)", transition: "opacity .25s", pointerEvents: "none",
      });
      document.body.appendChild(el);
    }
    el.style.opacity = "0";
    el.textContent = t;
    requestAnimationFrame(() => (el!.style.opacity = "1"));
  }, text);
  await sleep(ms);
  // Fade out, so a caption never sits over the next scene while it loads.
  await page.evaluate(() => { const el = document.getElementById("mek-demo-caption"); if (el) el.style.opacity = "0"; });
  await sleep(300);
}
async function titleCard(title: string, sub: string, ms = 4000) {
  await page.evaluate(([t, s]) => {
    const el = document.createElement("div");
    el.id = "mek-demo-title";
    Object.assign(el.style, { position: "fixed", inset: "0", zIndex: "2147483647", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "18px", background: "#0b0b0b", color: "#fff", font: "600 54px/1.15 Geist, system-ui, sans-serif", textAlign: "center", padding: "40px" });
    el.innerHTML = `<div style="letter-spacing:.32em;color:#f5b301;font-size:20px">MEKNOVIA</div><div></div><div style="font:400 24px/1.5 Geist, system-ui, sans-serif;color:#bbb;max-width:900px"></div>`;
    (el.children[1] as HTMLElement).textContent = t!;
    (el.children[2] as HTMLElement).textContent = s!;
    document.body.appendChild(el);
  }, [title, sub]);
  await sleep(ms);
  await page.evaluate(() => document.getElementById("mek-demo-title")?.remove());
}
const setUser = async (cookie: string | null) => {
  await ctx.clearCookies();
  if (cookie) await ctx.addCookies([{ name: "mek_session", value: cookie.split("=")[1]!, url: base }]);
};
const sections = () => page.getByRole("tree", { name: "Workspace sections" });
const filesTree = () => page.getByRole("tree", { name: "Project files" });
const pin = (node: string, id: string) => page.locator(`.react-flow__handle[data-nodeid="${node}"][data-handleid="${id}"]`);
async function drag(from: ReturnType<typeof pin>, to: ReturnType<typeof pin>) {
  const a = (await from.boundingBox())!, b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 25 });
  await page.mouse.up();
}

const started = Date.now();
try {
  // 1. The idea.
  await page.goto(`${base}/`);
  await titleCard("Build what the world forgot.", "An open-source engineering workspace to rebuild forgotten technology, repair broken hardware and invent new things, from first idea to a working, documented build.", 5000);
  await caption("It runs on your own computer, and works without any AI provider.", 3000);

  // 2. Sign in.
  await page.getByRole("link", { name: "Log in" }).first().click();
  await page.getByLabel("Email").pressSequentially(DEMO_USERS.judge.email, { delay: 25 });
  await page.getByLabel("Password").pressSequentially(DEMO_PASSWORD, { delay: 25 });
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await page.waitForURL(/\/app$/);
  await caption("Every project is a persistent workspace: research, parts, circuit, firmware, tests and history.", 3500);

  // 3. A reconstruction.
  await page.goto(`${base}/app/projects/${seed.showcaseId}`);
  await sections().waitFor();
  await caption("Resurrection: the 19th-century electric telegraph, rebuilt with a button, a buzzer and an Arduino.", 4000);
  await caption("Nothing counts as verified until it's proven. Every result is labelled: generated, simulated or physically tested.", 4000);

  // 4. Circuit builder with live checks.
  await filesTree().getByRole("button", { name: "circuit.json" }).click();
  await page.locator(".react-flow").waitFor();
  await caption("Design the circuit by dragging wires between pins.", 2500);
  await page.getByRole("button", { name: "Add part" }).click();
  await pin("led1", "A").waitFor();
  await drag(pin("uno", "5V"), pin("led1", "A"));
  await drag(pin("led1", "K"), pin("uno", "GND"));
  await page.getByRole("complementary", { name: "Circuit checks" }).getByText(/no series resistor/).waitFor();
  await caption("Live checks catch the mistakes beginners make: this LED would burn out without a resistor.", 4500);
  await page.getByRole("button", { name: "Discard" }).click();

  // 5. 3D wiring view.
  await filesTree().getByRole("button", { name: "assembly.json" }).click();
  await page.locator('[role="img"] canvas').waitFor();
  await sleep(1200);
  await page.getByRole("complementary", { name: "Parts" }).getByRole("button", { name: /Sounder/ }).click();
  await page.getByText("How to connect it").waitFor();
  await caption("In 3D, click a part to zoom in and get step-by-step wiring instructions.", 4500);

  // 6. Flowcharts → code.
  await sections().getByText("Flowcharts", { exact: true }).click();
  await page.getByRole("complementary", { name: "Charts" }).getByRole("button", { name: /^main/ }).click();
  await page.getByLabel("Generated sketch").waitFor();
  await caption("Program it with flowcharts. Each module is a chart; MEKNOVIA compiles them to real Arduino code.", 4000);
  const stepper = page.getByLabel("Step through");
  for (let i = 0; i < 6; i++) { await stepper.getByRole("button", { name: "Step", exact: true }).click(); await sleep(450); }
  await caption("Step through the logic block by block before touching hardware.", 3000);

  // 7. Real firmware in the emulator.
  if (seed.firmware !== "unavailable") {
    await sections().getByRole("button", { name: "Simulation", exact: true }).click();
    await page.getByRole("radio", { name: /Run firmware/ }).click();
    await page.getByRole("button", { name: /^Run$/ }).click();
    await page.getByRole("log").getByText("dot 3").waitFor({ timeout: 30_000 });
    await caption("That code was compiled in a sandbox. Here the real .hex runs on an emulated ATmega328P.", 5000);
    await page.getByRole("button", { name: /Pause/ }).click().catch(() => undefined);
  }

  // 8. Retro chips.
  await page.goto(`${base}/app/components`);
  await page.getByLabel("Chip name").pressSequentially("Z80", { delay: 60 });
  await page.getByLabel("Chip support").waitFor();
  await caption("Forgotten hardware too: 8051, 6502 and Z80 programs run in the browser, alongside AVR and RP2040.", 4500);

  // 9. Repair: a device log points at the module to check.
  await page.goto(`${base}/app/projects/${seed.repairId}`);
  await sections().getByText("Troubleshooting", { exact: true }).click();
  await page.getByLabel("Found in the device log").waitFor();
  await caption("Repair: attach what the board printed. MEKNOVIA finds the brownout and points at the power module.", 5000);
  await sections().getByText("Module explorer", { exact: true }).click();
  await sleep(800);
  await caption("The board is split into modules, each with what it does, what to check, and how we know.", 4000);

  // 10. Plugins, written with Kiro.
  await page.goto(`${base}/app/settings/plugins`);
  await page.getByText("BME280 breakout pack").waitFor();
  await caption("Anyone can add parts and chips with plugins. This one was written and checked by a Kiro agent.", 4000);

  // 11. The classroom.
  await setUser(seed.cookies.lecturer);
  await page.goto(`${base}/app/classes/${seed.classId}`);
  await page.getByText("by Sam Student").waitFor();
  await caption("In the classroom, students hand in projects. The teacher marks a private copy…", 3500);
  await page.getByRole("button", { name: "Return feedback" }).click();
  await page.getByText(/returned/).first().waitFor();
  await caption("…and returns the feedback straight into the student's project.", 3000);

  // 12. Open sharing.
  await setUser(null);
  await page.goto(`${base}/discover/${seed.publicationSlug}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await caption("Share it with the world: readable without an account, with hazard warnings, attribution and reproduction reports.", 4500);

  // 13. Close.
  await titleCard("Built with Kiro.", "Spec-driven development, steering, agent hooks, custom agents, and an MCP server and Kiro power that give AI agents MEKNOVIA's own engineering checks. Open source: github.com/mitmelon/meknovia", 6000);
} finally {
  const video = page.video();
  await ctx.close();
  await browser.close();
  await app.close();
  await (await getDb()).dropDatabase();
  await rm(process.env.LOCAL_STORAGE_DIR!, { recursive: true, force: true });
  await closeQueues();
  await Promise.allSettled([closeDb(), closeRedis()]);
  const raw = video ? await video.path() : (await readdir(RAW_DIR)).map((f) => join(RAW_DIR, f))[0];
  if (raw) {
    const webm = join(OUT_DIR, "meknovia-demo.webm");
    await rename(raw, webm);
    await rm(RAW_DIR, { recursive: true, force: true });
    if (spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0) {
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", webm, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", join(OUT_DIR, "meknovia-demo.mp4")]);
      console.log(`Wrote ${OUT_DIR}/meknovia-demo.mp4 and ${webm} (${Math.round((Date.now() - started) / 1000)} s of recording).`);
    } else console.log(`Wrote ${webm}. Install ffmpeg to also get an MP4.`);
  }
}
