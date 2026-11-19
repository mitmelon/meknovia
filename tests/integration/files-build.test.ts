import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { unzipSync, strFromU8 } from "fflate";
import { ObjectId } from "mongodb";
import { FIXTURES, createProject, multipart, registerUser, setupApp, teardownApp, fakeRegistry } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { env } from "../../src/server/config/env.js";
import { KitService, resolveBoard } from "../../src/server/modules/engineering/kit.service.js";
import { SourcingService } from "../../src/server/modules/procurement/sourcing.service.js";
import { FirmwareService } from "../../src/server/modules/firmware/firmware.service.js";
import { toolchainUnavailable } from "../../src/server/modules/firmware/compiler.js";
import { planFirmware } from "../../src/server/modules/firmware/firmware.planner.js";
import { ProjectRepository } from "../../src/server/modules/projects/project.repository.js";
import { firmwareBuildConfigSchema } from "../../src/shared/index.js";

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof registerUser>>;
let stranger: { cookie: string };
let projectId: string;

const api = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown, cookie = owner.cookie) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });

const BLINK = `void setup() {\n  pinMode(13, OUTPUT);\n  Serial.begin(9600);\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);\n  Serial.println("LED on");\n  delay(500);\n  digitalWrite(13, LOW);\n  delay(500);\n}\n`;

const KIT = {
  readme: "# Blinker\n\nBlinks an LED.",
  priceList: {
    format: "meknovia.price-list/1", currency: "USD", items: [
      { id: "led1", name: "Red LED 5mm", category: "component", quantity: 2, specs: "LED red 5mm", usedBy: ["led1"], offers: [{ supplier: "Made up", unitPrice: 0.01, currency: "USD", provenance: "ai_estimate" }], selectedOffer: 0, userUnitPrice: null, owned: false, notes: "" },
      { id: "r1", name: "220 ohm resistor", category: "component", quantity: 2, specs: "resistor 220 ohm 1/4W", usedBy: ["r1"], offers: [], selectedOffer: null, userUnitPrice: null, owned: false, notes: "" },
    ]
  },
  circuit: {
    format: "meknovia.circuit/1", board: "arduino-uno", components: [
      { id: "mcu", type: "arduino-uno", label: "Arduino Uno", pins: [{ id: "D13", name: "D13" }, { id: "GND", name: "GND" }], props: {} },
      { id: "r1", type: "resistor", label: "220Ω", pins: [{ id: "1", name: "1" }, { id: "2", name: "2" }], props: { ohms: 220 } },
      { id: "led1", type: "led", label: "Red LED", pins: [{ id: "A", name: "anode" }, { id: "K", name: "cathode" }], props: {} },
    ], nets: [
      { id: "n1", name: "LED drive", kind: "signal", mcuPin: "D13", connections: [{ component: "mcu", pin: "D13" }, { component: "r1", pin: "1" }] },
      { id: "n2", name: "LED anode", kind: "signal", mcuPin: null, connections: [{ component: "r1", pin: "2" }, { component: "led1", pin: "A" }] },
      { id: "n3", name: "GND", kind: "ground", mcuPin: null, connections: [{ component: "led1", pin: "K" }, { component: "mcu", pin: "GND" }] },
    ], notes: ""
  },
  assembly: {
    format: "meknovia.assembly/1", units: "mm", enclosure: { width: 80, depth: 60, height: 30, wall: 2, lidHeight: 3, holes: [{ face: "top", u: 0, v: 0, diameter: 5, label: "LED" }] },
    parts: [{ id: "mcu", model: "arduino-uno", label: "Arduino Uno", position: [0, 3, 0], rotation: [0, 0, 0], params: {} }]
  },
  tests: "1. LED blinks at 1 Hz.",
};

const UNO_CONFIG = {
  format: "meknovia.firmware/2",
  hardware: { name: "Arduino Uno R3", mcu: "ATmega328P", architecture: "AVR 8-bit", clockHz: 16_000_000, identification: "From the brief" },
  sourceDir: "firmware/main",
  toolchain: { kind: "arduino-cli", platform: "arduino:avr", platformVersion: null, fqbn: "arduino:avr:uno", boardManagerUrls: [], libraries: [] },
  flashing: { method: "USB bootloader", steps: ["Connect USB", "arduino-cli upload -p <port> --fqbn arduino:avr:uno"] },
};
const PLAN = { config: UNO_CONFIG, files: { "main.ino": BLINK }, notes: "Uno from the brief" };

const kitAndPlan = (system: string) => (system.includes("hardware engineer") ? JSON.stringify(PLAN) : JSON.stringify(KIT));

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
  projectId = await createProject(app, owner.cookie, "Blinker");
});
afterAll(async () => {
  vi.unstubAllGlobals();
  env.MOUSER_API_KEY = undefined;
  await teardownApp(app);
});

describe("project files", () => {
  let fileId = "";
  it("creates, edits with revisions and rejects stale saves", async () => {
    const c = await api("POST", `/projects/${projectId}/files`, { path: "docs/notes.md", content: "# Notes\n" });
    expect(c.statusCode).toBe(201);
    expect(c.json().data).toMatchObject({ kind: "doc", language: "markdown", revision: 1, origin: "user" });
    fileId = c.json().data.id;

    const u = await api("PUT", `/projects/${projectId}/files/${fileId}`, { content: "# Notes\nv2\n", baseRevision: 1 });
    expect(u.json().data.revision).toBe(2);
    const stale = await api("PUT", `/projects/${projectId}/files/${fileId}`, { content: "lost update", baseRevision: 1 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("REVISION_CONFLICT");

    const revs = await api("GET", `/projects/${projectId}/files/${fileId}/revisions`);
    expect(revs.json().data.map((r: { revision: number }) => r.revision)).toEqual([2, 1]);
    const r1 = await api("GET", `/projects/${projectId}/files/${fileId}/revisions/1`);
    expect(r1.json().data.content).toBe("# Notes\n");
  });

  it("validates structured files and rejects unsafe paths", async () => {
    const bad = await api("POST", `/projects/${projectId}/files`, { path: "hardware/circuit.json", content: '{"format":"meknovia.circuit/1"}' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("INVALID_FILE_FORMAT");
    for (const path of ["../etc/passwd", "/abs.txt", "a//b.txt", "docs/../x.md"]) {
      expect((await api("POST", `/projects/${projectId}/files`, { path, content: "x" })).statusCode).toBe(400);
    }
  });

  it("blocks other users", async () => {
    expect((await api("GET", `/projects/${projectId}/files`, undefined, stranger.cookie)).statusCode).toBe(403);
    expect((await api("GET", `/projects/${projectId}/files/${fileId}`, undefined, stranger.cookie)).statusCode).toBe(403);
  });
});

describe("agent file generation", () => {
  it("without AI writes labelled templates only", async () => {
    const pid = await createProject(app, owner.cookie, "Template only");
    const written = await new KitService(await getDb()).run({ projectId: pid, userId: owner.userId, taskId: new ObjectId().toString() });
    expect(written).toEqual(expect.arrayContaining(["README.md", "bom/price-list.json", "hardware/circuit.json", "cad/assembly.json"]));
    const list = (await api("GET", `/projects/${pid}/files`)).json().data;
    expect(list.every((f: { origin: string }) => f.origin === "template")).toBe(true);
  });

  it("writes validated files and strips any model-invented prices", async () => {
    await new KitService(await getDb(), fakeRegistry(kitAndPlan)).run({ projectId, userId: owner.userId, taskId: new ObjectId().toString() });
    const files = (await api("GET", `/projects/${projectId}/files`)).json().data as { path: string; origin: string; verification: string; id: string }[];
    const paths = files.map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["README.md", "bom/price-list.json", "hardware/circuit.json", "cad/assembly.json", "firmware/main/main.ino", "firmware/build.json", "docs/test-plan.md"]));
    expect(files.find((f) => f.path === "firmware/main/main.ino")).toMatchObject({ origin: "agent", verification: "generated" });

    const pl = files.find((f) => f.path === "bom/price-list.json")!;
    const content = JSON.parse((await api("GET", `/projects/${projectId}/files/${pl.id}`)).json().data.content);
    expect(content.items[0].offers).toEqual([]);
    expect(content.items[0].selectedOffer).toBeNull();

    // The firmware step went through the hardware planner and was verified by the real toolchain.
    const cfg = files.find((f) => f.path === "firmware/build.json")!;
    expect(JSON.parse((await api("GET", `/projects/${projectId}/files/${cfg.id}`)).json().data.content)).toMatchObject({ format: "meknovia.firmware/2", hardware: { mcu: "ATmega328P" } });
  }, 900_000);

  it("rejects a circuit whose connections reference missing pins", async () => {
    const pid = await createProject(app, owner.cookie, "Bad circuit");
    const broken = { ...KIT, circuit: { ...KIT.circuit, nets: [{ id: "n1", name: "x", kind: "signal", mcuPin: null, connections: [{ component: "mcu", pin: "D99" }, { component: "ghost", pin: "1" }] }] } };
    await new KitService(await getDb(), fakeRegistry((sys) => (sys.includes("hardware engineer") ? JSON.stringify(PLAN) : JSON.stringify(broken)))).run({ projectId: pid, userId: owner.userId, taskId: new ObjectId().toString() });
    const paths = (await api("GET", `/projects/${pid}/files`)).json().data.map((f: { path: string }) => f.path);
    expect(paths).not.toContain("hardware/circuit.json");
    expect(paths).toContain("README.md");
  }, 900_000);

  it("repoints a loosely written board at its one matching component, and only then", () => {
    const c = (board: string, types = ["Arduino Uno R3", "resistor"]) =>
      ({ format: "meknovia.circuit/1", board, components: types.map((type, i) => ({ id: `c${i}`, type, label: type, pins: [], props: {} })), nets: [], notes: "" }) as never;
    expect(resolveBoard(c("arduino-uno")).board).toBe("Arduino Uno R3");
    expect(resolveBoard(c("c0")).board).toBe("Arduino Uno R3");
    expect(resolveBoard(c("Arduino Uno R3")).board).toBe("Arduino Uno R3");
    expect(resolveBoard(c("esp32")).board).toBe("esp32");
    expect(resolveBoard(c("arduino", ["Arduino Uno", "Arduino Nano"])).board).toBe("arduino");
  });

  it("gives the model one chance to fix a rejected circuit, telling it what was wrong", async () => {
    const pid = await createProject(app, owner.cookie, "Fixable circuit");
    const wrongBoard = { ...KIT, circuit: { ...KIT.circuit, board: "not-a-component-type" } };
    const seen: string[][] = [];
    let kitCalls = 0;
    const reg = fakeRegistry((sys) => {
      if (sys.includes("hardware engineer")) return JSON.stringify(PLAN);
      return JSON.stringify(kitCalls++ === 0 ? wrongBoard : { circuit: KIT.circuit });
    }, { seen });
    await new KitService(await getDb(), reg).run({ projectId: pid, userId: owner.userId, taskId: new ObjectId().toString() });
    const paths = (await api("GET", `/projects/${pid}/files`)).json().data.map((f: { path: string }) => f.path);
    expect(paths).toContain("hardware/circuit.json");
    expect(seen.some((m) => m.at(-1)!.includes('board "not-a-component-type"'))).toBe(true);
  }, 900_000);
});

describe("parts sourcing", () => {
  it("refuses honestly with no supplier configured", async () => {
    const res = await api("POST", `/projects/${projectId}/bom/source`);
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("SUPPLIER_UNAVAILABLE");
  });

  it("picks the cheapest in-stock Mouser listing at the needed quantity", async () => {
    env.MOUSER_API_KEY = "test-mouser-key";
    const realFetch = globalThis.fetch;
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith("https://api.mouser.com/")) return realFetch(url, init);
      calls.push(JSON.parse(String(init?.body)).SearchByKeywordRequest.keyword);
      return new Response(JSON.stringify({
        Errors: [], SearchResults: {
          NumberOfResult: 3, Parts: [
            { MouserPartNumber: "A-1", Manufacturer: "Acme", ManufacturerPartNumber: "A1", ProductDetailUrl: "https://www.mouser.com/a1", AvailabilityInStock: "500", Min: "1", PriceBreaks: [{ Quantity: 1, Price: "$0.30", Currency: "USD" }, { Quantity: 10, Price: "$0.20", Currency: "USD" }] },
            { MouserPartNumber: "B-1", Manufacturer: "Bolt", ManufacturerPartNumber: "B1", ProductDetailUrl: "https://www.mouser.com/b1", AvailabilityInStock: "1000", Min: "1", PriceBreaks: [{ Quantity: 1, Price: "$0.12", Currency: "USD" }] },
            { MouserPartNumber: "C-1", Manufacturer: "Cheap", ManufacturerPartNumber: "C1", ProductDetailUrl: "https://www.mouser.com/c1", AvailabilityInStock: "1", Min: "1", PriceBreaks: [{ Quantity: 1, Price: "$0.01", Currency: "USD" }] },
          ]
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 5000 });
    const q = await api("POST", `/projects/${projectId}/bom/source`);
    expect(q.statusCode).toBe(202);
    await new SourcingService(await getDb()).run({ projectId, userId: owner.userId, taskId: q.json().data.taskId });
    vi.useRealTimers();

    expect(calls).toEqual(["LED red 5mm", "resistor 220 ohm 1/4W"]);
    const files = (await api("GET", `/projects/${projectId}/files`)).json().data as { path: string; id: string }[];
    const pl = JSON.parse((await api("GET", `/projects/${projectId}/files/${files.find((f) => f.path === "bom/price-list.json")!.id}`)).json().data.content);
    const led = pl.items[0];
    // C-1 is cheapest but has 1 in stock and we need 2.
    expect(led.offers[led.selectedOffer]).toMatchObject({ supplier: "Mouser", sku: "B-1", unitPrice: 0.12, provenance: "verified_listing", url: "https://www.mouser.com/b1" });
    expect(led.offers.map((o: { sku: string }) => o.sku)).not.toContain("C-1");
    expect(pl.sourcedAt).toBeTruthy();
  });

  it("falls back to web search when Mouser rejects the key; web prices are never chosen for you", async () => {
    env.MOUSER_API_KEY = "bad-mouser-key";
    const savedParallel = env.PARALLEL_API_KEY;
    env.PARALLEL_API_KEY = "test-parallel-key";
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith("https://api.mouser.com/")) return realFetch(url, init);
      return new Response(JSON.stringify({ Errors: [{ Message: "Invalid unique identifier." }], SearchResults: null }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const searched: string[] = [];
    const fakeSearch = async (_key: string, input: { objective: string }) => {
      searched.push(input.objective);
      return [
        { url: "https://shop.example.com/led-red-5mm", title: "Red LED 5mm", publishDate: null, excerpts: ["Red LED 5 mm, diffused. Price: $0.15 each. In stock."] },
        { url: "https://other.example.org/leds", title: "LED assortment", publishDate: null, excerpts: ["Packs from $2.99 to $9.99"] },
      ];
    };
    // Start from a list with no offers, so what we see is the web results.
    const files0 = (await api("GET", `/projects/${projectId}/files`)).json().data as { path: string; id: string }[];
    const f0 = files0.find((f) => f.path === "bom/price-list.json")!;
    const cur = (await api("GET", `/projects/${projectId}/files/${f0.id}`)).json().data;
    const cleared = JSON.parse(cur.content);
    for (const it of cleared.items) { it.offers = []; it.selectedOffer = null; }
    expect((await api("PUT", `/projects/${projectId}/files/${f0.id}`, { content: JSON.stringify(cleared), baseRevision: cur.revision })).statusCode).toBe(200);

    const q = await api("POST", `/projects/${projectId}/bom/source`);
    expect(q.statusCode).toBe(202);
    await new SourcingService(await getDb(), fakeSearch).run({ projectId, userId: owner.userId, taskId: q.json().data.taskId });
    vi.unstubAllGlobals();
    env.PARALLEL_API_KEY = savedParallel;
    env.MOUSER_API_KEY = undefined;
    expect(searched).toHaveLength(2); // Mouser failed on the first part, so both parts were searched on the web
    const pl = JSON.parse((await api("GET", `/projects/${projectId}/files/${f0.id}`)).json().data.content);
    const led = pl.items[0];
    expect(led.offers[0]).toMatchObject({ supplier: "shop.example.com", unitPrice: 0.15, currency: "USD", provenance: "search_result" });
    expect(led.offers[1]).toMatchObject({ unitPrice: null, provenance: "search_result" }); // several prices on the page: none taken
    expect(led.selectedOffer).toBeNull();
    expect(pl.sourcingNote).toMatch(/web search/);
    expect(pl.sourcingNote).toMatch(/Switched to web search/);
    // Put back the Mouser-sourced list the export test below relies on.
    const now = (await api("GET", `/projects/${projectId}/files/${f0.id}`)).json().data;
    expect((await api("PUT", `/projects/${projectId}/files/${f0.id}`, { content: cur.content, baseRevision: now.revision })).statusCode).toBe(200);
  });
});

const buildAndRun = async (pid: string) => {
  const q = await api("POST", `/projects/${pid}/firmware/build`);
  expect(q.statusCode, q.body).toBe(202);
  const { taskId, buildId } = q.json().data;
  await new FirmwareService(await getDb()).run({ projectId: pid, userId: owner.userId, taskId, buildId });
  return { buildId, build: (await api("GET", `/projects/${pid}/firmware/builds`)).json().data[0] };
};
const projectWith = async (title: string, files: Record<string, unknown>) => {
  const pid = await createProject(app, owner.cookie, title);
  for (const [path, content] of Object.entries(files)) {
    const r = await api("POST", `/projects/${pid}/files`, { path, content: typeof content === "string" ? content : JSON.stringify(content) });
    expect(r.statusCode, r.body).toBe(201);
  }
  return pid;
};

describe("firmware build config (no board list)", () => {
  it("accepts any hardware and rejects unsafe toolchain values", () => {
    const ok = (t: object) => firmwareBuildConfigSchema.safeParse({ ...UNO_CONFIG, toolchain: t }).success;
    expect(ok({ kind: "platformio", platform: "intel_mcs51", board: "AT89S52" })).toBe(true);
    expect(ok({ kind: "native", commands: [["cl65", "-t", "c64", "main.c"]], artifacts: ["main"] })).toBe(true);
    expect(ok({ kind: "none", reason: "Mask-ROM calculator chip" })).toBe(true);
    // No URLs for PlatformIO platforms (they run Python), no paths or shell tricks for native tools.
    expect(ok({ kind: "platformio", platform: "https://evil.example/p.zip", board: "x" })).toBe(false);
    expect(ok({ kind: "platformio", platform: "atmelavr", board: "uno; rm -rf /" })).toBe(false);
    expect(ok({ kind: "native", commands: [["/bin/sh", "-c", "curl x"]], artifacts: ["a"] })).toBe(false);
    expect(ok({ kind: "native", commands: [["sdcc", "main.c"]], artifacts: ["../../etc/passwd"] })).toBe(false);
    expect(ok({ kind: "arduino-cli", platform: "esp32:esp32", fqbn: "esp32:esp32:esp32", boardManagerUrls: ["http://insecure.example/index.json"] })).toBe(false);
  });

  it("explains hardware with no automated build instead of faking one", async () => {
    const pid = await projectWith("Relay logic", {
      "firmware/main/README.md": "No code",
      "firmware/build.json": { ...UNO_CONFIG, hardware: { name: "Relay sequencer", mcu: "none" }, toolchain: { kind: "none", reason: "Discrete relay logic, nothing to program" } },
    });
    const q = await api("POST", `/projects/${pid}/firmware/build`);
    expect(q.statusCode).toBe(422);
    expect(q.json().error.code).toBe("NO_TOOLCHAIN");
  });
});

describe("firmware build in the sandbox", () => {
  it("compiles real firmware, stores the artifact and marks sources compiled", async () => {
    const unavailable = await toolchainUnavailable("arduino-cli");
    if (unavailable) return console.warn("Skipping real compile:", unavailable);
    const { buildId, build } = await buildAndRun(projectId);
    expect(build).toMatchObject({ status: "succeeded", hardware: "Arduino Uno R3", mcu: "ATmega328P", toolchainKind: "arduino-cli", artifactName: "main.ino.hex" });
    expect(build.sizes.flash).toBeGreaterThan(500);
    const hex = await api("GET", `/projects/${projectId}/firmware/builds/${buildId}/artifact`);
    expect(hex.statusCode).toBe(200);
    expect(hex.body.startsWith(":10000000")).toBe(true);
    // A retried job (same build) replaces its own artifact instead of failing on the write-once store.
    const tasks = (await api("GET", `/projects/${projectId}/tasks`)).json().data as { id: string; taskType: string }[];
    await new FirmwareService(await getDb()).run({ projectId, userId: owner.userId, taskId: tasks.find((t) => t.taskType === "firmware-build")!.id, buildId });
    expect((await api("GET", `/projects/${projectId}/firmware/builds`)).json().data[0]).toMatchObject({ id: buildId, status: "succeeded" });
    expect((await api("GET", `/projects/${projectId}/firmware/builds/${buildId}/artifact`)).body.startsWith(":10000000")).toBe(true);

    const files = (await api("GET", `/projects/${projectId}/files`)).json().data as { path: string; verification: string }[];
    expect(files.find((f) => f.path === "firmware/main/main.ino")!.verification).toBe("compiled");
  }, 900_000);

  it("fails honestly with a real error log for broken code", async () => {
    if (await toolchainUnavailable("arduino-cli")) return;
    const pid = await projectWith("Broken firmware", { "firmware/main/main.ino": "void setup() { undefinedThing(); }\nvoid loop() {}\n", "firmware/build.json": UNO_CONFIG });
    const { build } = await buildAndRun(pid);
    expect(build.status).toBe("failed");
    expect(build.log).toMatch(/undefinedThing/);
  }, 900_000);

  it("builds for old hardware: an 8051 with SDCC (native toolchain)", async () => {
    if (await toolchainUnavailable("native")) return;
    const pid = await projectWith("8051 trainer", {
      "firmware/main/main.c": "#include <8051.h>\nvoid main(void) { while (1) { P1 = ~P1; } }\n",
      "firmware/build.json": { ...UNO_CONFIG, hardware: { name: "8052 trainer board", mcu: "AT89S52" }, toolchain: { kind: "native", commands: [["sdcc", "-mmcs51", "main.c"], ["packihx", "main.ihx"]], artifacts: ["main.ihx"] } },
    });
    const { build } = await buildAndRun(pid);
    expect(build).toMatchObject({ status: "succeeded", toolchainKind: "native", artifactName: "main.ihx", mcu: "AT89S52" });
  }, 120_000);

  it("builds for a Commodore 64 (6502) with cc65", async () => {
    if (await toolchainUnavailable("native")) return;
    const pid = await projectWith("C64 controller", {
      "firmware/main/main.c": "#include <stdio.h>\nint main(void) { puts(\"HELLO\"); return 0; }\n",
      "firmware/build.json": { ...UNO_CONFIG, hardware: { name: "Commodore 64", mcu: "MOS 6510" }, toolchain: { kind: "native", commands: [["cl65", "-t", "c64", "-o", "main.prg", "main.c"]], artifacts: ["main.prg"] } },
    });
    const { build } = await buildAndRun(pid);
    expect(build).toMatchObject({ status: "succeeded", artifactName: "main.prg" });
  }, 120_000);
});

describe("agent hardware planning", () => {
  it("feeds real registry errors back to the model until the config verifies", async () => {
    if (await toolchainUnavailable("arduino-cli")) return;
    const seen: string[][] = [];
    const wrong = { ...PLAN, config: { ...UNO_CONFIG, toolchain: { ...UNO_CONFIG.toolchain, fqbn: "arduino:avr:arduino_uno" } } };
    const registry = fakeRegistry((_s, n) => JSON.stringify(n === 0 ? wrong : PLAN), { seen });
    const project = (await new ProjectRepository(await getDb()).findById(projectId))!;
    const plan = await planFirmware({ db: await getDb(), registry, project, taskId: new ObjectId().toString() });
    expect(plan.verification.ok).toBe(true);
    expect(plan.attempts).toBe(2);
    // The correction prompt contained the real board list from the installed core.
    const correction = seen[1]!.at(-1)!;
    expect(correction).toMatch(/doesn't exist in core arduino:avr/);
    expect(correction).toContain("arduino:avr:uno");
  }, 900_000);

  it("needs an AI provider to identify hardware, and says so", async () => {
    const r = await api("POST", `/projects/${projectId}/firmware/plan`, {});
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("AI_UNAVAILABLE");
  });
});

describe("export", () => {
  it("exports a ZIP with files, uploads, CSV price list and a status dossier", async () => {
    const body = multipart([{ name: "board.png", data: FIXTURES.png }]);
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/assets`, headers: { cookie: owner.cookie, ...body.headers }, payload: body.payload });
    const res = await api("GET", `/projects/${projectId}/export`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/zip");
    const entries = unzipSync(new Uint8Array(res.rawPayload));
    const names = Object.keys(entries);
    const root = names[0]!.split("/")[0];
    expect(names).toEqual(expect.arrayContaining([`${root}/DOSSIER.md`, `${root}/files/firmware/main/main.ino`, `${root}/files/bom/price-list.csv`]));
    expect(names.some((n) => n.startsWith(`${root}/uploads/`) && n.endsWith("board.png"))).toBe(true);
    const dossier = strFromU8(entries[`${root}/DOSSIER.md`]!);
    expect(dossier).toMatch(/firmware\/main\/main\.ino \| \d+ \| agent \| (compiled|generated)/);
    const csv = strFromU8(entries[`${root}/files/bom/price-list.csv`]!);
    expect(csv).toContain('"Mouser"');
  });

  it("is private", async () => {
    expect((await api("GET", `/projects/${projectId}/export`, undefined, stranger.cookie)).statusCode).toBe(403);
  });
});

describe("tests and troubleshooting", () => {
  it("records manual and simulated test results separately", async () => {
    const t = await api("POST", `/projects/${projectId}/tests`, { testName: "LED blinks", actualResult: "Blinks at ~1 Hz", outcome: "pass" });
    expect(t.json().data).toMatchObject({ source: "manual", outcome: "pass" });
    const s = await api("POST", `/projects/${projectId}/tests`, { testName: "D13 toggles", actualResult: "Toggled 4 times in 4 s", outcome: "pass", source: "simulation" });
    expect(s.json().data.source).toBe("simulation");
    expect((await api("GET", `/projects/${projectId}/tests`)).json().data).toHaveLength(2);
  });

  it("keeps an issue history and refuses AI diagnosis honestly without a provider", async () => {
    const i = await api("POST", `/projects/${projectId}/troubleshooting`, { stage: "build", description: "LED does not light" });
    expect(i.statusCode).toBe(201);
    const d = await api("POST", `/projects/${projectId}/troubleshooting/${i.json().data.id}/diagnose`);
    expect(d.statusCode).toBe(503);
    const r = await api("PATCH", `/projects/${projectId}/troubleshooting/${i.json().data.id}`, { status: "resolved", resolution: "LED was backwards" });
    expect(r.json().data).toMatchObject({ status: "resolved", resolution: "LED was backwards" });
  });
});
