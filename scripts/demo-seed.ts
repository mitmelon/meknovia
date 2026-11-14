/**
 * Seeds demo accounts and projects so a judge can try MEKNOVIA in a minute.
 *
 *   npm run demo:seed
 *
 * It runs the real application in-process (no listening port) against the
 * database in MONGODB_URI, so everything goes through the same validation as
 * normal use. It is idempotent: existing accounts and projects are reused.
 *
 * It writes demo/student-handin.zip (a student's export) for the import demo.
 * The demo password is public on purpose. Do not seed a database that holds
 * real users: in production this refuses to run without --yes.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { buildApp } from "../src/server/app.js";
import { closeDb } from "../src/server/db/mongo.js";
import { closeRedis } from "../src/server/db/redis.js";
import { closeQueues } from "../src/server/queues/index.js";

export const DEMO_PASSWORD = "meknovia-demo-2026";
const USERS = {
  judge: { email: "judge@meknovia.demo", name: "Demo Judge" },
  student: { email: "student@meknovia.demo", name: "Sam Student" },
  lecturer: { email: "lecturer@meknovia.demo", name: "Dr Lee (lecturer)" },
} as const;

if (process.env["NODE_ENV"] === "production" && !process.argv.includes("--yes")) {
  console.error("Refusing to seed demo data in production without --yes.");
  process.exit(1);
}

const app = await buildApp({ logger: false, serveClient: false });

async function call(cookie: string | null, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: unknown) {
  return app.inject({
    method,
    url: `/api/v1${url}`,
    headers: cookie ? { cookie } : {},
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
}

function cookieOf(res: Awaited<ReturnType<typeof call>>): string {
  const raw = res.headers["set-cookie"];
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (!first) throw new Error(`no session cookie: ${res.statusCode} ${res.body}`);
  return first.split(";")[0] as string;
}

async function account(key: keyof typeof USERS): Promise<string> {
  const u = USERS[key];
  let res = await call(null, "POST", "/auth/login", { email: u.email, password: DEMO_PASSWORD });
  if (res.statusCode !== 200) {
    res = await call(null, "POST", "/auth/register", { email: u.email, password: DEMO_PASSWORD });
    if (res.statusCode !== 201 && res.statusCode !== 200) throw new Error(`register ${key}: ${res.body}`);
  }
  const cookie = cookieOf(res);
  const p = await call(cookie, "PATCH", "/auth/profile", { displayName: u.name });
  if (p.statusCode !== 200) throw new Error(`profile ${key}: ${p.body}`);
  return cookie;
}

const README = `# Morse key (telegraph resurrection)

A reconstruction of the 19th-century telegraph key: press the key, hear the tone.

- Press the key on pin 2: a buzzer on pin 8 sounds while it is held.
- Hold shorter than 200 ms for a dot, longer for a dash. The serial monitor prints the pattern.

This is a student-level build. Parts are listed in the project; prices come only from a live supplier lookup.
`;

const FIRMWARE = `// Morse key: key on pin 2 (to GND, internal pull-up), buzzer on pin 8.
const int KEY = 2;
const int BUZZER = 8;
unsigned long pressedAt = 0;
bool wasDown = false;

void setup() {
  pinMode(KEY, INPUT_PULLUP);
  pinMode(BUZZER, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool down = digitalRead(KEY) == LOW;
  if (down && !wasDown) {
    pressedAt = millis();
    tone(BUZZER, 600);
  } else if (!down && wasDown) {
    noTone(BUZZER);
    Serial.print(millis() - pressedAt < 200 ? "." : "-");
  }
  wasDown = down;
}
`;

async function project(cookie: string, title: string, type: string, description: string, extra: Record<string, unknown> = {}) {
  const list = await call(cookie, "GET", "/projects");
  const items = (list.json().data?.items ?? list.json().data ?? []) as { id: string; title: string }[];
  const found = items.find((p) => p.title === title);
  if (found) return found.id;
  const r = await call(cookie, "POST", "/projects", { title, description, type });
  if (r.statusCode !== 201) throw new Error(`project ${title}: ${r.body}`);
  const id = r.json().data.id as string;
  const patch = await call(cookie, "PATCH", `/projects/${id}`, extra);
  if (patch.statusCode !== 200) throw new Error(`patch ${title}: ${patch.body}`);
  await call(cookie, "POST", `/projects/${id}/files`, { path: "README.md", content: README });
  await call(cookie, "POST", `/projects/${id}/files`, { path: "firmware/main/main.ino", content: FIRMWARE });
  return id;
}


const pins = (...n: string[]) => n.map((x) => ({ id: x, name: x }));
const CIRCUIT = {
  format: "meknovia.circuit/1",
  board: "arduino-uno",
  components: [
    { id: "uno", type: "arduino-uno", label: "Arduino Uno", pins: pins("D2", "D8", "5V", "GND"), props: {}, position: { x: 0, y: 0 } },
    { id: "button1", type: "button", label: "Telegraph key", pins: pins("1", "2"), props: {}, position: { x: 320, y: 0 } },
    { id: "buzzer1", type: "buzzer", label: "Buzzer", pins: pins("+", "-"), props: {}, position: { x: 320, y: 160 } },
  ],
  nets: [
    { id: "key", name: "D2", kind: "signal", mcuPin: "D2", connections: [{ component: "uno", pin: "D2" }, { component: "button1", pin: "1" }] },
    { id: "tone", name: "D8", kind: "signal", mcuPin: "D8", connections: [{ component: "uno", pin: "D8" }, { component: "buzzer1", pin: "+" }] },
    { id: "gnd", name: "GND", kind: "ground", mcuPin: null, connections: [{ component: "uno", pin: "GND" }, { component: "button1", pin: "2" }, { component: "buzzer1", pin: "-" }] },
  ],
  notes: "The key uses the board's internal pull-up, so it needs no resistor.",
};
const chart = (name: string, trigger: string, nodes: object[], chain: string[]) => ({
  format: "meknovia.flow/1", name, title: "", trigger,
  nodes: [{ id: "start", kind: "start", position: { x: 0, y: 0 } }, ...nodes],
  edges: chain.slice(1).map((to, i) => ({ id: `e${i}`, from: chain[i], port: "next", to })),
});
const CHARTS = {
  beep: chart("beep", "called", [
    { id: "on", kind: "set_pin", pin: "8", value: "HIGH", position: { x: 0, y: 90 } },
    { id: "w1", kind: "wait", ms: 200, position: { x: 0, y: 180 } },
    { id: "off", kind: "set_pin", pin: "8", value: "LOW", position: { x: 0, y: 270 } },
    { id: "w2", kind: "wait", ms: 200, position: { x: 0, y: 360 } },
  ], ["start", "on", "w1", "off", "w2"]),
  main: chart("main", "loop", [
    { id: "go", kind: "call", chart: "beep", position: { x: 0, y: 90 } },
    { id: "gap", kind: "wait", ms: 800, position: { x: 0, y: 180 } },
  ], ["start", "go", "gap"]),
};
const MODULES = {
  format: "meknovia.modules/1", board: "Arduino Uno (general knowledge, not from a photo)", source: "user",
  modules: [
    { id: "power", name: "Power input", role: "power", explanation: "Takes USB or barrel-jack power and makes the steady 5 V the chip needs.", hint: "Look near the barrel jack for the voltage regulator.", parts: [], evidence: "assumed", status: "unknown", notes: "" },
    { id: "mcu", name: "Main chip", role: "processing", explanation: "Runs your program and reads and drives the pins.", hint: "The large black rectangle with writing on it.", parts: [], evidence: "assumed", status: "unknown", notes: "" },
    { id: "usb", name: "USB interface", role: "communication", explanation: "Lets the computer upload programs and talk to the board.", hint: "Next to the USB socket.", parts: [], evidence: "assumed", status: "unknown", notes: "" },
  ],
  connections: [{ from: "power", to: "mcu", signal: "5 V supply" }, { from: "usb", to: "mcu", signal: "serial" }],
  facts: [],
};
async function extras(cookie: string, id: string) {
  const put = async (path: string, content: unknown) => {
    const r = await call(cookie, "POST", `/projects/${id}/files`, { path, content: JSON.stringify(content, null, 2) });
    if (r.statusCode !== 201 && r.statusCode !== 409) throw new Error(`file ${path}: ${r.statusCode} ${r.body}`);
  };
  await put("hardware/circuit.json", CIRCUIT);
  await put("software/charts/beep.json", CHARTS.beep);
  await put("software/charts/main.json", CHARTS.main);
  await put("hardware/modules.json", MODULES);
}

try {
  const judge = await account("judge");
  const student = await account("student");
  await account("lecturer");

  const showcase = await project(
    judge,
    "Morse key: telegraph resurrection",
    "reconstruction",
    "Rebuild a 19th-century telegraph key with a button and a buzzer.",
    { tags: ["resurrection", "arduino"] },
  );
  await extras(judge, showcase);
  const handin = await project(student, "Night telegraph (hand-in)", "reconstruction", "My coursework: a telegraph key.", { tags: ["coursework"] });

  const pub = await call(judge, "POST", `/projects/${showcase}/publish`, {
    title: "Morse key: telegraph resurrection",
    summary: "A button and a buzzer bring the telegraph key back. Generated by hand, not yet verified on hardware.",
    category: "education",
    license: "CC-BY-4.0",
    tags: ["resurrection", "arduino"],
    rightsToShare: true,
    hazardsReviewed: true,
  });
  if (![200, 201, 409].includes(pub.statusCode)) console.warn(`publish: ${pub.statusCode} ${pub.body}`);

  const zip = await call(student, "GET", `/projects/${handin}/export`);
  if (zip.statusCode !== 200) throw new Error(`export: ${zip.body}`);
  await mkdir("demo", { recursive: true });
  await writeFile("demo/student-handin.zip", zip.rawPayload);

  console.log(`Seeded. Sign in with any of these (password: ${DEMO_PASSWORD}):`);
  for (const u of Object.values(USERS)) console.log(`  ${u.email}`);
  console.log("Wrote demo/student-handin.zip (import it as the lecturer to try the hand-in flow).");
} finally {
  await app.close();
  await closeQueues();
  await Promise.allSettled([closeDb(), closeRedis()]);
}
