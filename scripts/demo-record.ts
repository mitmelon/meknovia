/**
 * Records the narrated MEKNOVIA demo from the real app, with the real AI agents.
 *
 *   npm run build && npm run demo:record
 *
 * What happens:
 *  1. MEKNOVIA starts on a private database (meknovia_demo_record, wiped first),
 *     with a real background worker, using the AI, search and supplier keys in .env.
 *  2. Supporting data is seeded (classroom, repair case, plugin, flowchart project).
 *  3. Chrome builds a new project live: research, generated files, circuit, 3D,
 *     parts priced from real shops, a sandboxed compile, the emulator, a build plan
 *     and a board photo split into modules, all done by the real agents.
 *  4. Waits for agents are kept but shown as time-lapses with a live elapsed counter,
 *     so viewers can see they are sped up.
 *  5. The narration is synthesised offline with Piper (voice en_US-joe, CC0) and
 *     mixed in. Output: demo/meknovia-demo.mp4.
 *
 * The board photo is "Arduino Uno - R3" by SparkFun Electronics (CC BY 2.0), credited
 * on screen. The ESP32 serial log in the repair scene is a labelled sample, because
 * capturing one needs real hardware. Film the real board being flashed yourself and
 * cut it in at the time this script prints.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

process.env.MONGODB_DATABASE = "meknovia_demo_record";
process.env.QUEUE_PREFIX = "meknovia-demo-record";
process.env.LOCAL_STORAGE_DIR = "./.demo-record-storage";
process.env.RATE_LIMITS = "off";
process.env.NODE_ENV = "development";

const OUT_DIR = "demo";
const WORK = join(OUT_DIR, ".work");
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const PIPER_DIR = process.env.PIPER_DIR ?? join(homedir(), ".cache/meknovia/piper");
const VOICE = join(PIPER_DIR, "en_US-joe-medium.onnx");
const PHOTO_URL = "https://upload.wikimedia.org/wikipedia/commons/3/38/Arduino_Uno_-_R3.jpg";
const PHOTO = join(OUT_DIR, "assets/arduino-uno-r3.jpg");
const W = 1440, H = 900;

const NARRATION: Record<string, string> = {
  // Part 1: what MEKNOVIA is.
  what1: "MEKNOVIA is an open-source engineering workspace for real hardware. It runs on your own computer.",
  what2: "One project holds everything: research, circuit, 3D model, parts and prices, firmware, tests and repairs.",
  what3: "Firmware is compiled for real, and runs on an emulated chip, right in the browser.",
  what4: "Beginners can program with flowcharts, and teachers run whole classes in it.",
  what5: "AI agents do the heavy lifting, and every result says where it came from. Nothing is made up.",
  // Part 2: how Kiro built it.
  kiro1: "We built MEKNOVIA with Kiro, from a spec: requirements, a design, and tasks ticked off one by one.",
  kiro2: "Steering gave Kiro our rules once. Never invent a price, a datasheet or a test result. Every feature follows them.",
  kiro3: "Hooks guard the work. One blocks any commit that contains an API key.",
  kiro4: "And our MCP server gives Kiro's agents MEKNOVIA's own engineering rules, so anyone can build a checked plugin with Kiro.",
  // Part 3: resurrection.
  retro: "Now, resurrection. A MOS 6502 from 1975, the chip inside the Apple One. Its program was assembled in our sandbox, and it runs again, instruction by instruction.",
  create: "Now something older: Morse's 1844 telegraph. I describe it, and add a photo of my board.",
  research: "A research agent studies the original invention.",
  report: "Every finding is labelled as AI research, never presented as fact.",
  generate: "Then the engineering agent drafts the parts list, the circuit, a 3D model and the firmware.",
  circuit: "MEKNOVIA's own wiring rules check the circuit before it's saved.",
  model3d: "Click any part in 3D to see how to wire it.",
  sourcing: "The sourcing agent searches real shops.",
  prices: "Prices are quoted from each shop's own page. Nothing is chosen for me, and currencies are never mixed.",
  compile: "The firmware is compiled in a sandbox with no network.",
  emulate: "And the telegraph's new brain runs, on an emulated ATmega chip.",
  repair: "When something breaks, paste what it printed. MEKNOVIA spots the brownout and points at the power supply.",
  outro: "MEKNOVIA. Open source, and built with Kiro. Build what the world forgot.",
};

// ---------------------------------------------------------------------------------------------
// Preflight
// ---------------------------------------------------------------------------------------------
if (!existsSync("dist/client/index.html")) { console.error("Run `npm run build` first."); process.exit(1); }
const piper = () => spawnSync("python3", ["-m", "piper", "--help"], { env: { ...process.env, PYTHONPATH: join(PIPER_DIR, "py") }, stdio: "ignore" }).status === 0 && existsSync(VOICE);
if (!piper()) {
  console.error(`Narration needs Piper and the CC0 voice in ${PIPER_DIR}. Set it up once with:
  python3 -m pip install --target ${PIPER_DIR}/py piper-tts
  curl -L -o ${VOICE} https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/joe/medium/en_US-joe-medium.onnx
  curl -L -o ${VOICE}.json https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/joe/medium/en_US-joe-medium.onnx.json`);
  process.exit(1);
}
await rm(WORK, { recursive: true, force: true });
await mkdir(join(WORK, "voice"), { recursive: true });
await mkdir(join(OUT_DIR, "assets"), { recursive: true });
if (!existsSync(PHOTO)) execFileSync("curl", ["-sL", "--max-time", "60", "-A", "MEKNOVIA-demo/1.0 (https://github.com/mitmelon/meknovia)", "-o", PHOTO, PHOTO_URL]);

console.log("Synthesising narration…");
const voiceLen: Record<string, number> = {};
for (const [id, text] of Object.entries(NARRATION)) {
  const out = join(WORK, "voice", `${id}.wav`);
  execFileSync("python3", ["-m", "piper", "-m", VOICE, "-f", out, "--sentence-silence", "0.25"], { input: text, env: { ...process.env, PYTHONPATH: join(PIPER_DIR, "py") }, stdio: ["pipe", "ignore", "ignore"] });
  voiceLen[id] = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out], { encoding: "utf8" }).trim()) * 1000;
}

// ---------------------------------------------------------------------------------------------
// App, worker, seed
// ---------------------------------------------------------------------------------------------
const { chromium } = await import("playwright-core");
const { buildApp } = await import("../src/server/app.js");
const { getDb, closeDb } = await import("../src/server/db/mongo.js");
const { closeRedis } = await import("../src/server/db/redis.js");
const { closeQueues } = await import("../src/server/queues/index.js");
const { FirmwareService } = await import("../src/server/modules/firmware/firmware.service.js");
const { seedDemo } = await import("./demo-seed.js");

const db = await getDb();
if (db.databaseName !== "meknovia_demo_record") throw new Error("Refusing to record against another database");
await db.dropDatabase();
await rm(process.env.LOCAL_STORAGE_DIR!, { recursive: true, force: true });
const app = await buildApp({ logger: false, serveClient: true });
await app.listen({ port: 0, host: "127.0.0.1" });
const addr = app.server.address();
const base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
// A real worker process runs the agents, exactly as in production.
const worker = spawn("./node_modules/.bin/tsx", ["src/server/workers/index.ts"], { env: process.env, stdio: ["ignore", "ignore", "pipe"], detached: true });
// tsx starts a child node process; kill the whole group so no worker is left running.
const stopWorker = () => { try { process.kill(-worker.pid!, "SIGTERM"); } catch { /* already gone */ } };
process.on("exit", stopWorker);
process.on("SIGINT", () => { stopWorker(); process.exit(130); });
process.on("SIGTERM", () => { stopWorker(); process.exit(143); });
worker.stderr.on("data", (d) => { const t = String(d); if (/error|failed/i.test(t)) process.stderr.write(`[worker] ${t.slice(0, 400)}`); });

console.log("Seeding supporting data…");
const seed = await seedDemo(app, (job) => new FirmwareService(db).run(job));
const judge = seed.cookies.judge;
const api = async <T = any>(method: string, url: string, body?: unknown, cookie = judge): Promise<T> => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const r = await fetch(`${base}/api/v1${url}`, { method, headers: { cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return ((await r.json()) as { data: T }).data;
};

// ---------------------------------------------------------------------------------------------
// Recording helpers: narration cues and time-lapse segments, in raw video time
// ---------------------------------------------------------------------------------------------
await rm(join(WORK, "raw"), { recursive: true, force: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: join(WORK, "raw"), size: { width: W, height: H } }, colorScheme: "dark" });
await ctx.addCookies([{ name: "mek_session", value: judge.split("=")[1]!, url: base }]);
const page = await ctx.newPage();
const t0 = Date.now();
page.setDefaultTimeout(90_000);
const now = () => Date.now() - t0;
const cues: { id: string; at: number }[] = [];
const fast: { start: number; end: number; out: number }[] = [];
const sleep = (ms: number) => page.waitForTimeout(ms);

/** Show a caption and speak a line; holds at least as long as the line. */
async function say(id: string, extraMs = 400) {
  const text = NARRATION[id]!;
  cues.push({ id, at: now() });
  await page.evaluate((t) => {
    let el = document.getElementById("mek-cap");
    if (!el) {
      el = document.createElement("div");
      el.id = "mek-cap";
      Object.assign(el.style, { position: "fixed", left: "50%", bottom: "34px", transform: "translateX(-50%)", zIndex: "2147483647", maxWidth: "1040px", padding: "12px 24px", borderRadius: "14px", background: "rgba(10,10,10,.86)", color: "#fff", font: "600 21px/1.35 Geist, system-ui, sans-serif", textAlign: "center", border: "1px solid rgba(245,179,1,.55)", boxShadow: "0 12px 40px rgba(0,0,0,.45)", pointerEvents: "none", transition: "opacity .2s" });
      document.body.appendChild(el);
    }
    el.textContent = t;
    el.style.opacity = "1";
  }, text);
  await sleep(voiceLen[id]! + extraMs);
  await page.evaluate(() => { const el = document.getElementById("mek-cap"); if (el) el.style.opacity = "0"; });
}
/** Wait for an agent, recorded in real time, shown later as a time-lapse with a live counter. */
async function timelapse(label: string, done: () => Promise<boolean>, narrate?: string, maxMs = 8 * 60_000) {
  const start = now();
  if (narrate) cues.push({ id: narrate, at: start });
  // Plain-string script: tsx would wrap a named inner function in an `__name` helper the page lacks.
  await page.evaluate(`(() => {
    const el = document.createElement("div");
    el.id = "mek-tl";
    Object.assign(el.style, { position: "fixed", top: "60px", right: "24px", zIndex: "2147483647", padding: "10px 16px", borderRadius: "12px", background: "rgba(245,179,1,.95)", color: "#111", font: "700 17px/1.3 Geist, system-ui, sans-serif", boxShadow: "0 10px 30px rgba(0,0,0,.4)", pointerEvents: "none" });
    const t = Date.now();
    const label = ${JSON.stringify(label)};
    const tick = () => { el.textContent = "⏩ Time-lapse · " + label + " · " + Math.floor((Date.now() - t) / 1000) + " s of real time"; };
    tick();
    window.__tl = window.setInterval(tick, 250);
    document.body.appendChild(el);
  })()`);
  const out = Math.max(3500, narrate ? voiceLen[narrate]! + 300 : 3500);
  try {
    for (; ;) {
      if (await done()) break;
      if (now() - start > maxMs) throw new Error(`${label} took longer than ${maxMs / 60000} min`);
      await sleep(1500);
    }
  } catch (err) {
    // The wait is still compressed, but its narration is dropped: the scene didn't happen.
    const cue = cues.findIndex((c) => c.id === narrate && c.at === start);
    if (cue >= 0) cues.splice(cue, 1);
    fast.push({ start, end: now(), out: 1500 });
    throw err;
  } finally {
    await page.evaluate(() => { window.clearInterval((window as unknown as { __tl: number }).__tl); document.getElementById("mek-tl")?.remove(); }).catch(() => undefined);
  }
  const end = now();
  if (end - start > out * 1.2) fast.push({ start, end, out });
  else await sleep(Math.max(0, out - (end - start))); // short wait: keep it real-time, let the line finish
}
const skipped: string[] = [];
/** An optional scene: if the agent's output can't be shown, log why and carry on with the next one. */
async function scene(name: string, body: () => Promise<void>) {
  try { await body(); } catch (err) {
    const why = err instanceof Error ? err.message.split("\n")[0]! : String(err);
    skipped.push(`${name}: ${why}`);
    console.log(`  Skipped "${name}": ${why}`);
    await page.screenshot({ path: join(OUT_DIR, `demo-skip-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`) }).catch(() => undefined);
    await page.evaluate(() => document.getElementById("mek-cap")?.style.setProperty("opacity", "0")).catch(() => undefined);
  }
}
const filePaths = async (pid: string) => new Set((await api<{ path: string }[]>("GET", `/projects/${pid}/files`)).map((f) => f.path));
async function taskDone(projectId: string, type: string, since: number): Promise<boolean> {
  const tasks = await api<{ taskType: string; status: string; createdAt: string; message: string | null; error: string | null }[]>("GET", `/projects/${projectId}/tasks`);
  const t = tasks.find((x) => x.taskType === type && Date.parse(x.createdAt) >= since - 5000);
  if (t?.status === "failed") throw new Error(`${type} failed: ${t.error ?? t.message}`);
  return t?.status === "completed";
}
async function titleCard(title: string, sub: string, narration: string) {
  await page.evaluate(([t, s]) => {
    const el = document.createElement("div");
    el.id = "mek-title";
    Object.assign(el.style, { position: "fixed", inset: "0", zIndex: "2147483646", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "18px", background: "#0b0b0b", color: "#fff", font: "600 56px/1.15 Geist, system-ui, sans-serif", textAlign: "center", padding: "40px" });
    el.innerHTML = '<div style="letter-spacing:.32em;color:#f5b301;font-size:20px">MEKNOVIA</div><div></div><div style="font:400 23px/1.5 Geist, system-ui, sans-serif;color:#bbb;max-width:1080px;white-space:pre-line"></div>';
    (el.children[1] as HTMLElement).textContent = t!;
    (el.children[2] as HTMLElement).textContent = s!;
    document.body.appendChild(el);
  }, [title, sub]);
  await say(narration, 600);
  await page.evaluate(() => document.getElementById("mek-title")?.remove());
}
/** Start a narration line while the scene goes on; returns when (in raw time) it ends. */
function talk(id: string): number {
  if (voiceLen[id] === undefined) throw new Error(`No narration line "${id}"`);
  cues.push({ id, at: now() });
  return now() + voiceLen[id]! + 300;
}
/** Hold until a line started with talk() has finished (plus `extraMs`, which may be negative). */
const until = (end: number, extraMs = 0) => sleep(Math.max(0, end + extraMs - now()));

/** Facts for the Kiro cards, read from the repository's own .kiro files when recording. */
const KIRO = (() => {
  const tasks = readFileSync(".kiro/specs/meknovia/tasks.md", "utf8").split("\n");
  const done = tasks.filter((l) => /^\s*- \[x\]/.test(l));
  const product = readFileSync(".kiro/steering/product.md", "utf8").split("\n");
  const at = product.findIndex((l) => l.startsWith("- Never invent research results"));
  const rule = at >= 0 ? `${product[at]!} ${product[at + 1]!.trim()}` : "";
  const hooks = readdirSync(".kiro/hooks").filter((f) => f.endsWith(".json")).map((f) => {
    const h = (JSON.parse(readFileSync(join(".kiro/hooks", f), "utf8")) as { hooks: { name: string; trigger: string }[] }).hooks[0]!;
    return `${h.trigger.padEnd(14)} ${h.name}`;
  });
  const tools = [...readFileSync("src/server/mcp/index.ts", "utf8").matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1]!);
  const agents = readdirSync(".kiro/agents").filter((f) => f.endsWith(".md") && !f.includes(".prompt.")).map((f) => f.replace(/\.md$/, ""));
  if (!rule || hooks.length === 0 || tools.length === 0) throw new Error("Couldn't read the .kiro files for the Kiro cards");
  return {
    tasksDone: done.length, tasksTotal: tasks.filter((l) => /^\s*- \[[ x~]\]/.test(l)).length,
    taskSample: done.slice(-3).map((l) => l.trim().slice(0, 96)).join("\n"),
    rule, hooks: `.kiro/hooks/\n\n${hooks.join("\n")}`, tools: tools.join(", "), agents: agents.join(", "),
  };
})();
/** A full-screen card quoting real Kiro files. */
async function kiroCard(kicker: string, code: string, narration: string) {
  await page.evaluate(([k, c]) => {
    const el = document.createElement("div");
    el.id = "mek-title";
    Object.assign(el.style, { position: "fixed", inset: "0", zIndex: "2147483646", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "22px", background: "#0b0b0b", color: "#fff", padding: "60px" });
    el.innerHTML = '<div style="letter-spacing:.3em;color:#f5b301;font:600 18px Geist, system-ui, sans-serif">BUILT WITH KIRO</div><div style="font:600 46px/1.15 Geist, system-ui, sans-serif"></div><pre style="margin:0;max-width:1180px;white-space:pre-wrap;background:#151515;border:1px solid #333;border-radius:14px;padding:26px 30px;font:500 19px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace;color:#e6e6e6"></pre>';
    (el.children[1] as HTMLElement).textContent = k!;
    (el.children[2] as HTMLElement).textContent = c!;
    document.body.appendChild(el);
  }, [kicker, code]);
  await say(narration, 700);
  await page.evaluate(() => document.getElementById("mek-title")?.remove());
}
const sections = () => page.getByRole("tree", { name: "Workspace sections" });
const filesTree = () => page.getByRole("tree", { name: "Project files" });
const section = (name: string) => sections().getByText(name, { exact: true }).click();

let realBoardAt = 0;
let failed: unknown;
try {
  // ---------------- Part 1: what MEKNOVIA is (prepared projects, no waits) ----------------
  const show = `${base}/app/projects/${seed.showcaseId}`;
  await page.goto(show);
  await filesTree().getByRole("button", { name: "circuit.json" }).click();
  await page.locator(".react-flow").waitFor();
  await titleCard("Build what the world forgot.", "An open-source workspace to research, design, build, program, test and repair real hardware.", "what1");
  let end = talk("what2");
  await sleep(2500);
  await filesTree().getByRole("button", { name: "assembly.json" }).click();
  await page.locator('[role="img"] canvas').waitFor();
  await until(end);
  end = talk("what3");
  await section("Simulation");
  await page.getByRole("radio", { name: /Run firmware/ }).click();
  await page.getByRole("button", { name: /^Run$/ }).click();
  await until(end, 600);
  await page.getByRole("button", { name: /Pause/ }).click({ timeout: 3000 }).catch(() => undefined);
  end = talk("what4");
  await section("Flowcharts");
  await page.getByRole("complementary", { name: "Charts" }).getByRole("button", { name: /^main/ }).click();
  const stepper = page.getByLabel("Step through");
  await stepper.waitFor();
  while (now() < end - 700) { await stepper.getByRole("button", { name: "Step", exact: true }).click(); await sleep(650); }
  await until(end);
  end = talk("what5");
  await section("Overview");
  await until(end, 500);

  // ---------------- Part 2: how Kiro built it (quoted from the real .kiro files) ----------------
  await kiroCard("Spec-driven development", `.kiro/specs/meknovia/  requirements.md · design.md · tasks.md\n\n${KIRO.tasksDone} of ${KIRO.tasksTotal} tasks done\n${KIRO.taskSample}`, "kiro1");
  await kiroCard("Steering", `.kiro/steering/product.md\n\n${KIRO.rule}`, "kiro2");
  await kiroCard("Agent hooks", KIRO.hooks, "kiro3");
  await kiroCard("MCP server, custom agents, a power", `npm run mcp  →  ${KIRO.tools}\n\n.kiro/agents/  ${KIRO.agents}`, "kiro4");

  // ---------------- Part 3: resurrection ----------------
  await page.goto(`${base}/app/projects/${seed.retroId}`);
  await section("Simulation");
  await page.getByRole("radio", { name: /Run firmware/ }).click();
  end = talk("retro");
  await page.getByRole("button", { name: /^Run$/ }).click();
  await until(end, 800);
  await page.getByRole("button", { name: /Pause/ }).click({ timeout: 3000 }).catch(() => undefined);

  // The 1844 telegraph, rebuilt live by the agents, starting from a photo of the board.
  await page.goto(`${base}/app/projects/new`);
  await page.getByRole("button", { name: /Reconstruct forgotten technology/ }).click();
  end = talk("create");
  await page.getByPlaceholder("e.g. Spark-gap transmitter").pressSequentially("1844 Morse telegraph", { delay: 30 });
  await page.locator("textarea").first().pressSequentially("Rebuild Samuel Morse's 1844 electric telegraph, key and sounder, for a classroom, on an Arduino Uno.", { delay: 8 });
  await page.locator('input[type="file"]').first().setInputFiles(PHOTO);
  await page.getByText("arduino-uno-r3.jpg").first().waitFor();
  await page.evaluate(() => { const el = document.createElement("div"); el.textContent = "Photo: “Arduino Uno - R3” by SparkFun Electronics, CC BY 2.0"; Object.assign(el.style, { position: "fixed", left: "16px", bottom: "8px", zIndex: "2147483647", font: "12px system-ui", color: "#aaa" }); el.id = "mek-credit"; document.body.appendChild(el); });
  await until(end, -1200);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Review" }).click();
  const researchBox = page.locator("#start-research");
  if (!(await researchBox.isChecked())) await researchBox.check();
  const since = Date.now();
  await page.getByRole("button", { name: "Confirm and create" }).click();
  await page.getByRole("button", { name: /Open workspace/ }).click();
  await page.waitForURL(/\/app\/projects\/[a-f0-9]{24}$/);
  await page.evaluate(() => document.getElementById("mek-credit")?.remove());
  const pid = page.url().split("/").pop()!;

  const projectUrl = `${base}/app/projects/${pid}`;
  const atProject = async () => { if (page.url() !== projectUrl) await page.goto(projectUrl); };

  // 3. Research agent.
  await scene("Research", async () => {
    await section("Research");
    await timelapse("Research agent", () => taskDone(pid, "research", since), "research");
    await page.reload();
    await section("Research");
    await page.getByText(/AI-generated|generated/i).first().waitFor().catch(() => undefined);
    await page.mouse.wheel(0, 500);
    await say("report");
  });

  // 4. Engineering agent drafts the project.
  await scene("Generated files", async () => {
    await atProject();
    const genSince = Date.now();
    await page.getByRole("button", { name: /Generate files/ }).click();
    await timelapse("Engineering agent", () => taskDone(pid, "engineering-generation", genSince), "generate");
    await page.reload();
  });
  const files = await filePaths(pid);
  if (files.has("hardware/circuit.json")) await scene("Circuit", async () => {
    await filesTree().getByRole("button", { name: "circuit.json" }).click();
    await page.locator(".react-flow").waitFor();
    await say("circuit");
  });
  else skipped.push("Circuit: the engineering agent's circuit was rejected by the wiring checks, so none was saved");
  if (files.has("cad/assembly.json")) await scene("3D", async () => {
    await filesTree().getByRole("button", { name: "assembly.json" }).click();
    await page.locator('[role="img"] canvas').waitFor();
    await sleep(800);
    const list = await api<{ id: string; path: string }[]>("GET", `/projects/${pid}/files`);
    const read = async (path: string) => JSON.parse((await api<{ content: string }>("GET", `/projects/${pid}/files/${list.find((f) => f.path === path)!.id}`)).content);
    const circuitIds = files.has("hardware/circuit.json") ? ((await read("hardware/circuit.json")).components as { id: string }[]) : [];
    const assembly = (await read("cad/assembly.json")) as { parts: { id: string; label: string }[] };
    const inCircuit = (p: { id: string }) => circuitIds.length === 0 || circuitIds.some((c) => c.id === p.id);
    const pick = assembly.parts.find((p) => inCircuit(p) && !/arduino|uno|board/i.test(p.label)) ?? assembly.parts.find(inCircuit);
    if (pick) await page.getByRole("complementary", { name: "Parts" }).getByRole("button", { name: pick.label, exact: true }).first().click({ timeout: 3000 }).catch(() => undefined);
    await say("model3d", 800);
  });

  // 5. Sourcing agent prices it on real shop pages.
  if (files.has("bom/price-list.json")) await scene("Prices", async () => {
    await atProject();
    await filesTree().getByRole("button", { name: "price-list.json" }).click();
    const srcSince = Date.now();
    await page.getByRole("button", { name: /Find cheapest parts/ }).click();
    await timelapse("Sourcing agent", () => taskDone(pid, "procurement-search", srcSince), "sourcing");
    await page.reload();
    await filesTree().getByRole("button", { name: "price-list.json" }).click();
    const selects = page.getByRole("combobox", { name: /^Supplier for / });
    const n = await selects.count();
    for (let i = 0; i < Math.min(n, 3); i++) {
      const sel = selects.nth(i);
      const opts = await sel.locator("option").allTextContents();
      const idx = opts.findIndex((o, k) => k > 0 && !/· \?$/.test(o));
      if (idx > 0) { await sel.selectOption({ index: idx }); await sleep(500); }
    }
    await say("prices");
  });

  // 6. Real compile in the sandbox, then the emulator (needs a saved circuit to wire the pins).
  let built = false;
  await scene("Compile", async () => {
    await atProject();
    await section("Firmware");
    const fwSince = Date.now();
    await page.getByRole("button", { name: "Build firmware" }).click();
    await timelapse("Sandboxed compiler", async () => {
      const b = await api<{ status: string; createdAt: string }[]>("GET", `/projects/${pid}/firmware/builds`);
      const latest = b.find((x) => Date.parse(x.createdAt) >= fwSince - 5000);
      return !!latest && ["succeeded", "failed", "unavailable"].includes(latest.status);
    }, "compile");
    built = (await api<{ status: string }[]>("GET", `/projects/${pid}/firmware/builds`))[0]?.status === "succeeded";
    await sleep(1200);
  });
  if (!built) skipped.push("Emulator: the generated firmware did not compile");
  else if (!files.has("hardware/circuit.json")) skipped.push("Emulator: no circuit was saved, so there is nothing to wire the firmware to");
  else await scene("Emulator", async () => {
    await section("Simulation");
    await page.getByRole("radio", { name: /Run firmware/ }).click({ timeout: 15_000 });
    await page.getByRole("button", { name: /^Run$/ }).click({ timeout: 15_000 });
    await say("emulate", 1500);
    await page.getByRole("button", { name: /Pause/ }).click({ timeout: 3000 }).catch(() => undefined);
    realBoardAt = now();
  });

  // 10. Repair with a device log (labelled sample).
  await scene("Repair", async () => {
    await page.goto(`${base}/app/projects/${seed.repairId}`);
    await section("Troubleshooting");
    await page.getByLabel("Found in the device log").waitFor();
    await say("repair");
  });

  // Close.
  await titleCard("Built with Kiro.", "Open source (MIT) · runs on your own computer · github.com/mitmelon/meknovia\nNarration: AI voice (Piper, en_US-joe, CC0) · Board photo: SparkFun Electronics, CC BY 2.0", "outro");
} catch (err) {
  failed = err;
  console.error("Recording stopped:", err);
  await page.screenshot({ path: join(OUT_DIR, "demo-record-failure.png") }).catch(() => undefined);
} finally {
  const video = page.video();
  await ctx.close();
  await browser.close();
  stopWorker();
  await app.close();
  await (await getDb()).dropDatabase();
  await rm(process.env.LOCAL_STORAGE_DIR!, { recursive: true, force: true });
  await closeQueues();
  await Promise.allSettled([closeDb(), closeRedis()]);
  const raw = video ? await video.path() : (await readdir(join(WORK, "raw"))).map((f) => join(WORK, "raw", f))[0];
  if (raw) await assemble(raw);
  if (failed) process.exit(1);
}

// ---------------------------------------------------------------------------------------------
// Edit: time-lapse the agent waits, lay the narration on the edited timeline
// ---------------------------------------------------------------------------------------------
async function assemble(raw: string) {
  const total = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", raw], { encoding: "utf8" }).trim()) * 1000;
  const segs: { start: number; end: number; factor: number }[] = [];
  let cursor = 0;
  for (const f of [...fast].sort((a, b) => a.start - b.start)) {
    if (f.start > cursor) segs.push({ start: cursor, end: f.start, factor: 1 });
    segs.push({ start: f.start, end: f.end, factor: (f.end - f.start) / f.out });
    cursor = f.end;
  }
  if (cursor < total) segs.push({ start: cursor, end: total, factor: 1 });
  const outTime = (t: number) => {
    let acc = 0;
    for (const s of segs) {
      if (t >= s.end) { acc += (s.end - s.start) / s.factor; continue; }
      if (t > s.start) acc += (t - s.start) / s.factor;
      return acc;
    }
    return acc;
  };
  // One streaming pass: a piecewise setpts maps raw time to edited time, then fps drops the extra
  // frames. (trim+concat on one input buffers every later segment's raw frames in RAM: many GB.)
  const sec = (ms: number) => (ms / 1000).toFixed(3);
  const piece = (s: (typeof segs)[number]) => `${sec(outTime(s.start))}+(T-${sec(s.start)})/${s.factor.toFixed(4)}`;
  const expr = segs.slice(0, -1).reduceRight((rest, s) => `if(lt(T,${sec(s.end)}),${piece(s)},${rest})`, piece(segs.at(-1)!));
  const vf = `[0:v]setpts='(${expr})/TB',fps=25[v]`;
  const inputs = ["-i", raw];
  const af: string[] = [];
  cues.forEach((c, i) => {
    inputs.push("-i", join(WORK, "voice", `${c.id}.wav`));
    const ms = Math.round(outTime(c.at));
    af.push(`[${i + 1}:a]adelay=${ms}|${ms}[a${i}]`);
  });
  const mix = `${cues.map((_, i) => `[a${i}]`).join("")}amix=inputs=${cues.length}:normalize=0:duration=longest,apad[a]`;
  const filter = [vf, ...af, mix].join(";");
  await writeFile(join(WORK, "filter.txt"), filter);
  const mp4 = join(OUT_DIR, "meknovia-demo.mp4");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-filter_complex_script", join(WORK, "filter.txt"), "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-t", (outTime(total) / 1000).toFixed(3), "-movflags", "+faststart", mp4]);
  await rename(raw, join(OUT_DIR, "meknovia-demo-raw.webm"));
  const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp4], { encoding: "utf8" }).trim());
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  console.log(`Wrote ${mp4} (${mmss(dur)}, narrated). Raw take: ${OUT_DIR}/meknovia-demo-raw.webm.`);
  if (dur > 178) console.log(`WARNING: ${mmss(dur)} is over the 3-minute limit's safe margin (2:58). Shorten a scene before uploading.`);
  console.log(`Agent waits shown as time-lapses: ${fast.map((f) => `${Math.round((f.end - f.start) / 1000)}s→${Math.round(f.out / 1000)}s`).join(", ") || "none"}.`);
  if (skipped.length) console.log(`Scenes left out:\n${skipped.map((x) => `  - ${x}`).join("\n")}`);
  if (realBoardAt) console.log(`Cut your real-board clip in at ${mmss(outTime(realBoardAt) / 1000)} (right after the emulator).`);
  await rm(WORK, { recursive: true, force: true });
}
