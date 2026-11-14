import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/server/app.js";
import { closeDb, getDb } from "../../src/server/db/mongo.js";
import { closeRedis } from "../../src/server/db/redis.js";
import { closeQueues } from "../../src/server/queues/index.js";

/** Build a circuit by adding a part and dragging wires between pins in a real browser. */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";
let app: FastifyInstance;
let browser: Browser;
let base: string;
let page: Page;
let cookie = "";
let projectId = "";
const pageErrors: string[] = [];
const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
const pin = (node: string, id: string) => page.locator(`.react-flow__handle[data-nodeid="${node}"][data-handleid="${id}"]`);

async function wire(from: [string, string], to: [string, string]) {
  const a = (await pin(...from).boundingBox())!;
  const b = (await pin(...to).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 - 3, b.y + b.height / 2, { steps: 8 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
}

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
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(`${base}/api/v1${url}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { res, json: (await res.json()) as { data: { id: string } } };
  };
  const reg = await call("POST", "/auth/register", { email: `circuit${Date.now()}@meknovia.test`, password: "testpass123" });
  cookie = reg.res.headers.getSetCookie().find((c) => c.startsWith("mek_session="))!.split(";")[0]!;
  await call("PUT", "/auth/onboarding", { displayName: "Circuit Builder", country: "NG", currency: "USD", experienceLevel: "beginner", explanationLevel: "detailed", interests: [] });
  projectId = (await call("POST", "/projects", { title: "Blink", description: "Wire an LED.", type: "invention" })).json.data.id;
  const circuit = {
    format: "meknovia.circuit/1",
    board: "arduino-uno",
    components: [
      { id: "uno", type: "arduino-uno", label: "Arduino Uno", pins: ["D13", "D2", "5V", "GND"].map((n) => ({ id: n, name: n })), props: {}, position: { x: 0, y: 0 } },
      { id: "r1", type: "resistor", label: "Resistor", pins: [{ id: "A", name: "A" }, { id: "B", name: "B" }], props: {}, position: { x: 0, y: 320 } },
    ],
    nets: [],
    notes: "",
  };
  await call("POST", `/projects/${projectId}/files`, { path: "hardware/circuit.json", content: JSON.stringify(circuit) });
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "mek_session", value: cookie.split("=")[1]!, url: base }]);
  page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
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
  if (ctx.task.result?.state === "fail") await shot("FAILED-circuit").catch(() => undefined);
});
describe("circuit builder", () => {
  it("adds an LED, wires it, sees a rule warning, fixes it, saves", async () => {
    await page.goto(`${base}/app/projects/${projectId}`);
    await page.getByRole("tree", { name: "Project files" }).getByRole("button", { name: "circuit.json" }).click();
    await page.locator(".react-flow").waitFor();
    await page.getByRole("button", { name: "Add part" }).click();
    await pin("led1", "A").waitFor();

    await wire(["uno", "D13"], ["led1", "A"]);
    await wire(["led1", "K"], ["uno", "GND"]);
    const checks = page.getByRole("complementary", { name: "Circuit checks" });
    await checks.getByText(/no series resistor/).waitFor();
    await page.waitForFunction(() => document.querySelectorAll(".react-flow__edge").length === 2);
    await shot("circuit-builder-warning");

    // Throw the draft away (nothing was saved), add the LED again and wire the resistor in series.
    await page.getByRole("button", { name: "Discard" }).click();
    await pin("led1", "A").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Add part" }).click();
    await pin("led1", "A").waitFor();
    await wire(["uno", "D13"], ["r1", "A"]);
    await wire(["r1", "B"], ["led1", "A"]);
    await wire(["led1", "K"], ["uno", "GND"]);
    await page.waitForFunction(() => document.querySelectorAll(".react-flow__edge").length === 3);
    await checks.getByText("No problems found by these rules.").waitFor();
    await shot("circuit-builder-fixed");

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "Saved" }).waitFor();
    const list = (await (await page.request.get(`${base}/api/v1/projects/${projectId}/files`)).json()).data as { id: string; path: string }[];
    const f = (await (await page.request.get(`${base}/api/v1/projects/${projectId}/files/${list.find((x) => x.path === "hardware/circuit.json")!.id}`)).json()).data as { content: string };
    const saved = JSON.parse(f.content) as { components: { id: string }[]; nets: { mcuPin: string | null; connections: { component: string; pin: string }[] }[] };
    expect(saved.components.map((c) => c.id)).toContain("led1");
    const drive = saved.nets.find((n) => n.mcuPin === "D13")!;
    expect(drive.connections.map((c) => `${c.component}.${c.pin}`).sort()).toEqual(["r1.A", "uno.D13"]);
    expect(saved.nets).toHaveLength(3);
    await shot("circuit-builder-saved");
    expect(pageErrors).toEqual([]);
  });

  it("a plugin installed in Settings adds its part to the circuit builder, labelled with its source", async () => {
    await page.goto(`${base}/app/settings/plugins`);
    await page.getByLabel("Choose a plugin file").setInputFiles({ name: "acme.sensor-pack.json", mimeType: "application/json", buffer: readFileSync("examples/plugins/acme.sensor-pack.json") });
    await page.getByText("Acme sensor pack").waitFor();
    await page.getByText("Adds 2 part(s) and 1 chip profile(s).").waitFor();
    await shot("settings-plugins");
    // A file that is not a plugin is refused with a message.
    await page.getByLabel("Choose a plugin file").setInputFiles({ name: "evil.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "meknovia.plugin/1", id: "evil.code", name: "Evil", version: "1.0.0", entry: "x.js" })) });
    await page.getByText(/not a valid MEKNOVIA plugin/).waitFor();

    await page.goto(`${base}/app/projects/${projectId}`);
    await page.getByRole("tree", { name: "Project files" }).getByRole("button", { name: "circuit.json" }).click();
    await page.locator(".react-flow").waitFor();
    await page.getByLabel("Part to add").selectOption({ label: "Soil moisture probe (Acme sensor pack)" });
    await page.getByRole("button", { name: "Add part" }).click();
    await pin("soil-moisture1", "AOUT").waitFor();

    // Turning the plugin off removes its parts from the list.
    await page.goto(`${base}/app/settings/plugins`);
    await page.getByRole("switch", { name: "Use Acme sensor pack" }).click();
    await page.getByText("Off", { exact: true }).waitFor();
    await page.goto(`${base}/app/projects/${projectId}`);
    await page.getByRole("tree", { name: "Project files" }).getByRole("button", { name: "circuit.json" }).click();
    await page.locator(".react-flow").waitFor();
    expect(await page.getByLabel("Part to add").locator("option", { hasText: "Soil moisture" }).count()).toBe(0);
    expect(pageErrors).toEqual([]);
  });
});
