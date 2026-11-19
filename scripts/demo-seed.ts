/**
 * Demo data: accounts and projects that show MEKNOVIA end to end.
 *
 *   npm run demo:seed            (into the database in .env)
 *   npm run demo:record          (seeds its own database, then records a video)
 *
 * Everything goes through the real API in-process, with the same validation as
 * normal use, and it is idempotent. The firmware is compiled for real by the
 * sandboxed toolchain (Docker) when it's available. Data that stands in for
 * something only real hardware can produce (a device's serial log) is labelled
 * as a sample wherever it appears.
 *
 * The demo password is public. Never seed a database that has real users: in
 * production this refuses to run without --yes.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { compileFlow, emptyReview, flowChartSchema, REVIEW_PATH } from "../src/shared/index.js";

export const DEMO_PASSWORD = "meknovia-demo-2026";
export const DEMO_USERS = {
  judge: { email: "judge@meknovia.demo", name: "Demo Judge" },
  student: { email: "student@meknovia.demo", name: "Sam Student" },
  lecturer: { email: "lecturer@meknovia.demo", name: "Dr Lee" },
} as const;
export const SHOWCASE_TITLE = "Morse key: telegraph resurrection";
export const REPAIR_TITLE = "Weather station repair (ESP32)";
export const HANDIN_TITLE = "Night telegraph (hand-in)";
export const CLASS_NAME = "Electronics 101";

type InjectResult = Awaited<ReturnType<FastifyInstance["inject"]>> extends infer R ? (R extends { statusCode: number } ? R : never) : never;
type Inject = (cookie: string | null, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: unknown) => Promise<InjectResult>;

const pins = (...n: string[]) => n.map((x) => ({ id: x, name: x }));
const chart = (name: string, trigger: string, nodes: object[], chain: string[]) => ({
  format: "meknovia.flow/1", name, title: "", trigger,
  nodes: [{ id: "start", kind: "start", position: { x: 0, y: 0 } }, ...nodes],
  edges: chain.slice(1).map((to, i) => ({ id: `e${i}`, from: chain[i], port: "next", to })),
});

const README = `# Morse key (telegraph resurrection)

The electric telegraph carried the world's messages for a century, then vanished. This project brings back its key and sounder with parts a beginner can buy today.

**Stage 1, the practice beacon (this build):** the board sounds a Morse dot on a buzzer, again and again, and reports each one on the serial monitor. The program is drawn as two flowcharts (\`main\` and \`beep\`) and compiled to Arduino code.

**Stage 2:** the telegraph key on pin 2 sends your own dots and dashes.

- Key: push button between pin 2 and GND (the board's internal pull-up, so no resistor).
- Sounder: active buzzer on pin 8.

Low voltage only (USB, 5 V). Prices come only from a live supplier lookup.
`;

const CHARTS = {
  beep: chart("beep", "called", [
    { id: "on", kind: "set_pin", pin: "8", value: "HIGH", position: { x: 0, y: 90 } },
    { id: "w1", kind: "wait", ms: 200, position: { x: 0, y: 180 } },
    { id: "off", kind: "set_pin", pin: "8", value: "LOW", position: { x: 0, y: 270 } },
  ], ["start", "on", "w1", "off"]),
  main: chart("main", "loop", [
    { id: "go", kind: "call", chart: "beep", position: { x: 0, y: 90 } },
    { id: "say", kind: "change_var", name: "dots", by: 1, position: { x: 0, y: 180 } },
    { id: "log", kind: "print", text: "dot", value: "dots", position: { x: 0, y: 270 } },
    { id: "gap", kind: "wait", ms: 600, position: { x: 0, y: 360 } },
  ], ["start", "go", "say", "log", "gap"]),
};

const CIRCUIT = {
  format: "meknovia.circuit/1",
  board: "arduino-uno",
  components: [
    { id: "uno", type: "arduino-uno", label: "Arduino Uno", pins: pins("D2", "D8", "5V", "GND"), props: {}, position: { x: 0, y: 0 } },
    { id: "button1", type: "button", label: "Telegraph key", pins: pins("1", "2"), props: {}, position: { x: 340, y: -40 } },
    { id: "buzzer1", type: "buzzer", label: "Sounder (buzzer)", pins: pins("+", "-"), props: {}, position: { x: 340, y: 140 } },
  ],
  nets: [
    { id: "key", name: "D2", kind: "signal", mcuPin: "D2", connections: [{ component: "uno", pin: "D2" }, { component: "button1", pin: "1" }] },
    { id: "tone", name: "D8", kind: "signal", mcuPin: "D8", connections: [{ component: "uno", pin: "D8" }, { component: "buzzer1", pin: "+" }] },
    { id: "gnd", name: "GND", kind: "ground", mcuPin: null, connections: [{ component: "uno", pin: "GND" }, { component: "button1", pin: "2" }, { component: "buzzer1", pin: "-" }] },
  ],
  notes: "The key uses the board's internal pull-up, so it needs no resistor.",
};

const ASSEMBLY = {
  format: "meknovia.assembly/1",
  units: "mm",
  enclosure: { width: 120, depth: 90, height: 40, holes: [{ face: "top", u: 30, v: 0, diameter: 12, label: "Key" }] },
  parts: [
    { id: "uno", model: "arduino-uno", label: "Arduino Uno", position: [-20, 3, 0] },
    { id: "button1", model: "push-button", label: "Telegraph key", position: [38, 3, -18] },
    { id: "buzzer1", model: "buzzer", label: "Sounder (buzzer)", position: [38, 3, 18] },
  ],
};

const BUILD_CONFIG = {
  format: "meknovia.firmware/2",
  hardware: { name: "Arduino Uno R3", mcu: "ATmega328P", architecture: "AVR 8-bit", clockHz: 16_000_000, identification: "Named in the project brief." },
  sourceDir: "firmware/main",
  toolchain: { kind: "arduino-cli", platform: "arduino:avr", fqbn: "arduino:avr:uno" },
  flashing: { method: "USB bootloader (Optiboot)", protocol: "stk500v1", steps: ["Connect the Uno by USB.", "Firmware → Upload, choose the board's serial port."] },
};

const REPAIR_MODULES = {
  format: "meknovia.modules/1", board: "ESP32 weather station (home-built)", source: "user",
  modules: [
    { id: "psu", name: "USB power and 3.3 V regulator", role: "power", explanation: "Turns 5 V from USB into the 3.3 V the ESP32 and sensor run on.", hint: "Find the small three-legged regulator next to the USB socket; check it isn't hot.", parts: ["AMS1117-3.3"], evidence: "read", status: "unknown", notes: "" },
    { id: "mcu", name: "ESP32 module", role: "processing", explanation: "Runs the program and the Wi-Fi radio.", hint: "The metal-shielded module with the antenna.", parts: ["ESP32-WROOM-32"], evidence: "read", status: "unknown", notes: "" },
    { id: "sensor", name: "BME280 sensor", role: "sensing", explanation: "Measures temperature, humidity and pressure over I2C.", hint: "The small purple breakout board on four wires.", parts: ["BME280"], evidence: "read", status: "unknown", notes: "" },
  ],
  connections: [{ from: "psu", to: "mcu", signal: "3.3 V" }, { from: "psu", to: "sensor", signal: "3.3 V" }, { from: "mcu", to: "sensor", signal: "I2C" }],
  facts: [{ label: "Board", value: "ESP32-WROOM-32 module", evidence: "read" }],
};

/** What an ESP32 prints when its supply sags: used as a clearly labelled sample. */
const SAMPLE_ESP32_LOG = `ets Jun  8 2016 00:22:57

rst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)
load:0x3fff0030,len:1184
entry 0x400805e4
Weather station v2 starting
BME280 OK, 21.4 C 48 %
Connecting to Wi-Fi...
Brownout detector was triggered

ets Jun  8 2016 00:22:57

rst:0xc (SW_CPU_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)
Weather station v2 starting
BME280 OK, 21.4 C 48 %
Connecting to Wi-Fi...
Brownout detector was triggered
`;

export interface SeedResult {
  cookies: Record<keyof typeof DEMO_USERS, string>;
  showcaseId: string;
  retroId: string;
  retroFirmware: SeedResult["firmware"];
  repairId: string;
  handinId: string;
  classId: string;
  publicationSlug: string | null;
  firmware: "built" | "already-built" | "unavailable";
  notes: string[];
}

export const RETRO_TITLE = "Ben Eater 6502: a 1975 CPU, running again";
/** 6502 assembly for xa. (xa reads ':' as a statement separator, so comments avoid it.) */
const RETRO_ASM = "; MEKNOVIA demo - a 1975 MOS 6502 on a Ben Eater-style computer.\n; 6551 ACIA at $5000 (serial), 6522 VIA at $6000 (LEDs on port B).\nACIA_DATA = $5000\nACIA_STAT = $5001\nVIA_ORB   = $6000\nVIA_DDRB  = $6002\n\n        * = $8000\nreset   ldx #$ff\n        txs\n        lda #$ff\n        sta VIA_DDRB        ; port B all outputs (8 LEDs)\n        ldx #0\nbanner  lda msg,x\n        beq count\n        jsr putc\n        inx\n        bne banner\ncount   ldy #0\nloop    sty VIA_ORB         ; show the count on the LEDs\n        tya\n        jsr hex\n        lda #13\n        jsr putc\n        lda #10\n        jsr putc\n        jsr wait\n        iny\n        jmp loop\n\nputc    pha\ntxwait  lda ACIA_STAT\n        and #$10            ; transmit register empty?\n        beq txwait\n        pla\n        sta ACIA_DATA\n        rts\n\nhex     pha\n        lsr\n        lsr\n        lsr\n        lsr\n        jsr nyb\n        pla\n        and #$0f\nnyb     cmp #10\n        bcc dig\n        adc #6              ; carry is set, so 10-15 become A-F\ndig     adc #$30\n        jmp putc\n\nwait    txa                 ; about 0.2 s at 1 MHz\n        pha\n        ldx #160\nw1      lda #0\nw2      sec\n        sbc #1\n        bne w2\n        dex\n        bne w1\n        pla\n        tax\n        rts\n\nmsg     .asc \"MOS 6502 (1975) ONLINE. COUNTING ON PORT B:\", 13, 10, 0\n\n        .dsb $fffa-*, $ea\n        .word reset, reset, reset\n";
const RETRO_BUILD = {
  format: "meknovia.firmware/2",
  hardware: { name: "Ben Eater 6502 computer", mcu: "MOS 6502", architecture: "6502", clockHz: 1000000, identification: "demo seed" },
  sourceDir: "firmware/main",
  toolchain: { kind: "native", commands: [["xa", "-o", "rom.bin", "main.s"]], artifacts: ["rom.bin"] },
  flashing: { method: "programmer", steps: ["Write rom.bin to a 28C256 EEPROM with an EEPROM programmer (for example a TL866)", "Put the EEPROM back in the computer and reset it"] },
};
const RETRO_CIRCUIT = {
  format: "meknovia.circuit/1", board: "MOS 6502",
  components: [
    { id: "cpu", type: "MOS 6502", label: "6502 computer (CPU, 6522 VIA port B)", pins: [...[0, 1, 2, 3].map((b) => ({ id: `PB${b}`, name: `PB${b}` })), { id: "GND", name: "GND" }] },
    ...[0, 1, 2, 3].flatMap((b) => [
      { id: `r${b}`, type: "resistor", label: "330 Ω", pins: [{ id: "1", name: "1" }, { id: "2", name: "2" }], props: { ohms: 330 } },
      { id: `led${b}`, type: "led", label: `LED bit ${b}`, pins: [{ id: "A", name: "anode" }, { id: "K", name: "cathode" }] },
    ]),
  ],
  nets: [
    ...[0, 1, 2, 3].flatMap((b) => [
      { id: `pb${b}`, name: `PB${b}`, kind: "signal", mcuPin: `PB${b}`, connections: [{ component: "cpu", pin: `PB${b}` }, { component: `r${b}`, pin: "1" }] },
      { id: `a${b}`, name: `LED ${b} anode`, kind: "signal", connections: [{ component: `r${b}`, pin: "2" }, { component: `led${b}`, pin: "A" }] },
    ]),
    { id: "gnd", name: "GND", kind: "ground", connections: [{ component: "cpu", pin: "GND" }, ...[0, 1, 2, 3].map((b) => ({ component: `led${b}`, pin: "K" }))] },
  ],
  notes: "LEDs on the 6522's port B show the count the ROM prints over serial.",
};

/**
 * Seed the demo through `app` (a built MEKNOVIA app). `runBuild` compiles a
 * queued firmware build synchronously, so the seed doesn't need a worker.
 */
export async function seedDemo(app: FastifyInstance, runBuild?: (job: { projectId: string; userId: string; taskId: string; buildId: string }) => Promise<void>): Promise<SeedResult> {
  const call: Inject = (cookie, method, url, payload) =>
    app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload !== undefined ? { payload: payload as object } : {}) }) as Promise<InjectResult>;
  const notes: string[] = [];
  const must = async (what: string, p: ReturnType<Inject>, ok: number[] = [200, 201]) => {
    const r = await p;
    if (!ok.includes(r.statusCode)) throw new Error(`${what}: ${r.statusCode} ${r.body}`);
    return r;
  };

  // --- accounts (registered and onboarded, so they land in the app) ---
  const cookies = {} as Record<keyof typeof DEMO_USERS, string>;
  for (const key of Object.keys(DEMO_USERS) as (keyof typeof DEMO_USERS)[]) {
    const u = DEMO_USERS[key];
    let res = await call(null, "POST", "/auth/login", { email: u.email, password: DEMO_PASSWORD });
    if (res.statusCode !== 200) res = await must(`register ${key}`, call(null, "POST", "/auth/register", { email: u.email, password: DEMO_PASSWORD }));
    const raw = res.headers["set-cookie"];
    cookies[key] = String(Array.isArray(raw) ? raw[0] : raw).split(";")[0]!;
    await must(`onboard ${key}`, call(cookies[key], "PUT", "/auth/onboarding", { displayName: u.name, country: "GB", currency: "USD", experienceLevel: key === "lecturer" ? "engineer" : key === "student" ? "student" : "beginner", explanationLevel: "detailed", interests: ["retro computing", "electronics"] }));
  }

  const project = async (cookie: string, title: string, type: string, description: string, extra: Record<string, unknown>) => {
    const items = ((await call(cookie, "GET", "/projects?limit=100")).json().data?.items ?? []) as { id: string; title: string }[];
    const found = items.find((p) => p.title === title && !("forkedFrom" in p && (p as { forkedFrom?: unknown }).forkedFrom));
    if (found) return { id: found.id, created: false };
    const id = (await must(`project ${title}`, call(cookie, "POST", "/projects", { title, description, type }))).json().data.id as string;
    await must(`patch ${title}`, call(cookie, "PATCH", `/projects/${id}`, extra));
    return { id, created: true };
  };
  const file = async (cookie: string, pid: string, path: string, content: unknown) => {
    const text = typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`;
    await must(`file ${path}`, call(cookie, "POST", `/projects/${pid}/files`, { path, content: text }), [201, 409]);
  };

  // --- the showcase: a reconstruction, from flowcharts to emulated firmware ---
  const judge = cookies.judge;
  const show = await project(judge, SHOWCASE_TITLE, "reconstruction", "Rebuild the 19th-century telegraph key and sounder with a button, a buzzer and an Arduino.", { tags: ["resurrection", "telegraph", "arduino"] });
  const charts = [CHARTS.main, CHARTS.beep].map((c) => flowChartSchema.parse(c));
  const sketch = compileFlow(charts);
  if (!sketch.ok) throw new Error(`demo charts don't compile: ${sketch.errors.join("; ")}`);
  await file(judge, show.id, "README.md", README);
  await file(judge, show.id, "software/charts/main.json", CHARTS.main);
  await file(judge, show.id, "software/charts/beep.json", CHARTS.beep);
  await file(judge, show.id, "firmware/main/main.ino", sketch.code);
  await file(judge, show.id, "firmware/build.json", BUILD_CONFIG);
  await file(judge, show.id, "hardware/circuit.json", CIRCUIT);
  await file(judge, show.id, "cad/assembly.json", ASSEMBLY);

  // A real compile in the sandbox, so the emulator runs the real output.
  const compile = async (pid: string, label: string): Promise<SeedResult["firmware"]> => {
    const builds = (await call(judge, "GET", `/projects/${pid}/firmware/builds`)).json().data as { status: string }[];
    if (builds.some((b) => b.status === "succeeded")) return "already-built";
    if (!runBuild) {
      notes.push(`${label}: firmware not built. Run the worker and press Build in Firmware, or use npm run demo:record.`);
      return "unavailable";
    }
    const q = await call(judge, "POST", `/projects/${pid}/firmware/build`);
    if (q.statusCode !== 202) {
      notes.push(`${label}: build not queued: ${q.statusCode} ${q.body}`);
      return "unavailable";
    }
    const { taskId, buildId } = q.json().data as { taskId: string; buildId: string };
    const { getQueue } = await import("../src/server/queues/index.js");
    await getQueue("firmware-build").remove(taskId).catch(() => undefined); // built here, not by a worker
    const me = (await call(judge, "GET", "/auth/me")).json().data as { id: string };
    await runBuild({ projectId: pid, userId: me.id, taskId, buildId });
    const after = (await call(judge, "GET", `/projects/${pid}/firmware/builds`)).json().data as { status: string }[];
    if (after[0]?.status === "succeeded") return "built";
    notes.push(`${label}: firmware build ${after[0]?.status ?? "missing"}. The compiler image may not be built (see the install guide).`);
    return "unavailable";
  };
  const firmware = await compile(show.id, SHOWCASE_TITLE);

  // --- a 1975 CPU running again: a Ben Eater-style 6502 computer, assembled with xa ---
  const retro = await project(judge, RETRO_TITLE, "reconstruction", "The MOS 6502 from 1975, the CPU of the Apple I and the Commodore PET, on a Ben Eater-style breadboard computer. Assembly language, a 6551 serial port and LEDs on a 6522.", { tags: ["resurrection", "6502", "retro computing"] });
  await file(judge, retro.id, "README.md", "# Ben Eater 6502\n\nA MOS 6502 breadboard computer: 16 KB RAM, 32 KB ROM, a 6551 ACIA for serial and a 6522 VIA driving LEDs on port B.\nThe ROM is assembled with xa in MEKNOVIA's sandbox and runs in the browser on an emulated 6502.\n");
  await file(judge, retro.id, "firmware/main/main.s", RETRO_ASM);
  await file(judge, retro.id, "firmware/build.json", RETRO_BUILD);
  await file(judge, retro.id, "hardware/circuit.json", RETRO_CIRCUIT);
  const retroFirmware = await compile(retro.id, RETRO_TITLE);

  // --- a repair with a device log (a labelled sample) and a module model ---
  const repair = await project(judge, REPAIR_TITLE, "restoration", "A home-built ESP32 weather station that keeps rebooting. Find out why.", { tags: ["repair", "esp32"] });
  await file(judge, repair.id, "README.md", "# Weather station repair\n\nAn ESP32 weather station with a BME280 sensor. It restarts every time it connects to Wi-Fi.\n");
  await file(judge, repair.id, "hardware/modules.json", REPAIR_MODULES);
  if (repair.created) {
    await must("issue", call(judge, "POST", `/projects/${repair.id}/troubleshooting`, {
      stage: "testing",
      description: "Reboots every time it connects to Wi-Fi (demo: sample serial log)",
      deviceLog: SAMPLE_ESP32_LOG,
    }));
  }

  // --- publish the showcase (readable without an account) ---
  const existing = (await call(judge, "GET", `/projects/${show.id}/publication`)).json().data as { publication: { slug: string; status: string } } | null;
  const pub = existing?.publication.status === "published" ? null : await call(judge, "POST", `/projects/${show.id}/publish`, {
    title: SHOWCASE_TITLE,
    summary: "A button, a buzzer and an Arduino bring the telegraph key back, programmed with flowcharts. Built in the emulator; not yet verified on hardware.",
    category: "historical-computing", license: "CC-BY-4.0", tags: ["resurrection", "telegraph"], rightsToShare: true, hazardsReviewed: true,
  });
  const publicationSlug = pub ? (pub.statusCode < 300 ? (pub.json().data.slug as string) : null) : existing!.publication.slug;
  if (pub && !publicationSlug) notes.push(`publish: ${pub.statusCode} ${pub.body}`);

  // --- a plugin, written with the plugin-author agent and checked by plugin:check ---
  const plugin = JSON.parse(readFileSync("examples/plugins/demo.bme280-pack.json", "utf8"));
  await must("plugin", call(judge, "POST", "/plugins", plugin));

  // --- a class: the student hands in, the lecturer has marked the copy (returning it is left for the demo) ---
  const handin = await project(cookies.student, HANDIN_TITLE, "reconstruction", "My coursework: a telegraph key with a buzzer.", { tags: ["coursework"] });
  await file(cookies.student, handin.id, "README.md", "# Night telegraph\n\nMy coursework: a telegraph key on pin 2 and a buzzer on pin 8. Press the key, hear the tone.\n");
  await file(cookies.student, handin.id, "hardware/circuit.json", CIRCUIT);
  const lecturer = cookies.lecturer;
  const classes = (await call(lecturer, "GET", "/classes")).json().data as { id: string; name: string; role: string; joinCode: string }[];
  let cls = classes.find((c) => c.name === CLASS_NAME && c.role === "teacher");
  if (!cls) cls = (await must("class", call(lecturer, "POST", "/classes", { name: CLASS_NAME }))).json().data;
  await must("join", call(cookies.student, "POST", "/classes/join", { code: cls!.joinCode }));
  let detail = (await call(lecturer, "GET", `/classes/${cls!.id}`)).json().data as { submissions: { teacherProjectId: string }[] };
  if (!detail.submissions.length) {
    await must("hand in", call(cookies.student, "POST", `/classes/${cls!.id}/submissions`, { projectId: handin.id }));
    detail = (await call(lecturer, "GET", `/classes/${cls!.id}`)).json().data;
    const review = { ...emptyReview("Dr Lee"), status: "returned", mark: { score: 17, outOf: 20, grade: "A-" }, summary: "Clear circuit and a good write-up. Next: add a resistor guide for the buzzer's datasheet current, and record a real test." };
    await file(lecturer, detail.submissions[0]!.teacherProjectId, REVIEW_PATH, review);
  }

  // --- a ZIP hand-in, for the import demo between installations ---
  const zip = await call(cookies.student, "GET", `/projects/${handin.id}/export`);
  if (zip.statusCode === 200) {
    await mkdir("demo", { recursive: true });
    await writeFile("demo/student-handin.zip", zip.rawPayload);
  }

  return { cookies, showcaseId: show.id, retroId: retro.id, retroFirmware, repairId: repair.id, handinId: handin.id, classId: cls!.id, publicationSlug, firmware, notes };
}

// --- CLI: npm run demo:seed ---
if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.env["NODE_ENV"] === "production" && !process.argv.includes("--yes")) {
    console.error("Refusing to seed demo data in production without --yes.");
    process.exit(1);
  }
  const { buildApp } = await import("../src/server/app.js");
  const { getDb, closeDb } = await import("../src/server/db/mongo.js");
  const { closeRedis } = await import("../src/server/db/redis.js");
  const { closeQueues } = await import("../src/server/queues/index.js");
  const { FirmwareService } = await import("../src/server/modules/firmware/firmware.service.js");
  const app = await buildApp({ logger: false, serveClient: false });
  try {
    const db = await getDb();
    const r = await seedDemo(app, (job) => new FirmwareService(db).run(job));
    console.log(`Seeded. Sign in with any of these (password: ${DEMO_PASSWORD}):`);
    for (const u of Object.values(DEMO_USERS)) console.log(`  ${u.email}  (${u.name})`);
    console.log(`Firmware: ${r.firmware}. Published: ${r.publicationSlug ? `/discover/${r.publicationSlug}` : "no"}.`);
    for (const n of r.notes) console.log(`  note: ${n}`);
    console.log("Wrote demo/student-handin.zip (import it as the lecturer to try ZIP hand-in).");
  } finally {
    await app.close();
    await closeQueues();
    await Promise.allSettled([closeDb(), closeRedis()]);
  }
}
