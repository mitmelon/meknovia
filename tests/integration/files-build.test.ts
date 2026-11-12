import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { unzipSync, strFromU8 } from "fflate";
import { ObjectId } from "mongodb";
import { FIXTURES, createProject, multipart, registerUser, setupApp, teardownApp } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { env } from "../../src/server/config/env.js";
import { AiRegistry } from "../../src/server/ai/registry.js";
import type { AiAdapter } from "../../src/server/ai/types.js";
import { KitService } from "../../src/server/modules/engineering/kit.service.js";
import { SourcingService } from "../../src/server/modules/procurement/sourcing.service.js";
import { FirmwareService } from "../../src/server/modules/firmware/firmware.service.js";
import { compilerAvailable } from "../../src/server/modules/firmware/compiler.js";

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
  firmware: { target: "arduino-uno", code: BLINK, libraries: [] },
  tests: "1. LED blinks at 1 Hz.",
};

function fakeRegistry(content: string): AiRegistry {
  const adapter: AiAdapter = {
    meta: () => ({ provider: "google", models: { primary: "fake", fast: "fake", image: null }, capabilities: ["coding", "reasoning", "fast", "vision"], configured: true, available: true, source: "server" }),
    modelFor: () => "fake",
    chat: async () => ({ content, model: "fake", provider: "google", tokensIn: 1, tokensOut: 1, costUsd: null }),
  };
  return new AiRegistry([adapter]);
}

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
    await new KitService(await getDb(), fakeRegistry(JSON.stringify(KIT))).run({ projectId, userId: owner.userId, taskId: new ObjectId().toString() });
    const files = (await api("GET", `/projects/${projectId}/files`)).json().data as { path: string; origin: string; verification: string; id: string }[];
    const paths = files.map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["README.md", "bom/price-list.json", "hardware/circuit.json", "cad/assembly.json", "firmware/main/main.ino", "firmware/build.json", "docs/test-plan.md"]));
    expect(files.find((f) => f.path === "firmware/main/main.ino")).toMatchObject({ origin: "agent", verification: "generated" });

    const pl = files.find((f) => f.path === "bom/price-list.json")!;
    const content = JSON.parse((await api("GET", `/projects/${projectId}/files/${pl.id}`)).json().data.content);
    expect(content.items[0].offers).toEqual([]);
    expect(content.items[0].selectedOffer).toBeNull();
  });

  it("rejects a circuit whose connections reference missing pins", async () => {
    const pid = await createProject(app, owner.cookie, "Bad circuit");
    const broken = { ...KIT, circuit: { ...KIT.circuit, nets: [{ id: "n1", name: "x", kind: "signal", mcuPin: null, connections: [{ component: "mcu", pin: "D99" }, { component: "ghost", pin: "1" }] }] } };
    await new KitService(await getDb(), fakeRegistry(JSON.stringify(broken))).run({ projectId: pid, userId: owner.userId, taskId: new ObjectId().toString() });
    const paths = (await api("GET", `/projects/${pid}/files`)).json().data.map((f: { path: string }) => f.path);
    expect(paths).not.toContain("hardware/circuit.json");
    expect(paths).toContain("README.md");
  });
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
});

describe("firmware build in the sandbox", () => {
  it("compiles real firmware, stores the .hex and marks sources compiled", async () => {
    const unavailable = await compilerAvailable();
    if (unavailable) {
      console.warn("Skipping real compile:", unavailable);
      return;
    }
    const q = await api("POST", `/projects/${projectId}/firmware/build`);
    expect(q.statusCode).toBe(202);
    const { taskId, buildId } = q.json().data;
    await new FirmwareService(await getDb()).run({ projectId, userId: owner.userId, taskId, buildId });

    const builds = (await api("GET", `/projects/${projectId}/firmware/builds`)).json().data;
    expect(builds[0]).toMatchObject({ status: "succeeded", fqbn: "arduino:avr:uno" });
    expect(builds[0].sizes.flash).toBeGreaterThan(500);
    const hex = await api("GET", `/projects/${projectId}/firmware/builds/${buildId}/artifact`);
    expect(hex.statusCode).toBe(200);
    expect(hex.body.startsWith(":10000000")).toBe(true);

    const files = (await api("GET", `/projects/${projectId}/files`)).json().data as { path: string; verification: string }[];
    expect(files.find((f) => f.path === "firmware/main/main.ino")!.verification).toBe("compiled");
  }, 120_000);

  it("fails honestly with a real error log for broken code", async () => {
    if (await compilerAvailable()) return;
    const pid = await createProject(app, owner.cookie, "Broken firmware");
    await api("POST", `/projects/${pid}/files`, { path: "firmware/main/main.ino", content: "void setup() { undefinedThing(); }\nvoid loop() {}\n" });
    await api("POST", `/projects/${pid}/files`, { path: "firmware/build.json", content: JSON.stringify({ format: "meknovia.firmware/1", target: "arduino-uno", sketchDir: "firmware/main", libraries: [] }) });
    const q = await api("POST", `/projects/${pid}/firmware/build`);
    await new FirmwareService(await getDb()).run({ projectId: pid, userId: owner.userId, ...q.json().data });
    const b = (await api("GET", `/projects/${pid}/firmware/builds`)).json().data[0];
    expect(b.status).toBe("failed");
    expect(b.log).toMatch(/undefinedThing/);
  }, 120_000);

  it("refuses targets without a toolchain instead of faking a build", async () => {
    const pid = await createProject(app, owner.cookie, "ESP project");
    await api("POST", `/projects/${pid}/files`, { path: "firmware/main/main.ino", content: BLINK });
    await api("POST", `/projects/${pid}/files`, { path: "firmware/build.json", content: JSON.stringify({ format: "meknovia.firmware/1", target: "esp32", sketchDir: "firmware/main", libraries: [] }) });
    const q = await api("POST", `/projects/${pid}/firmware/build`);
    expect(q.statusCode).toBe(503);
    expect(q.json().error.code).toBe("TOOLCHAIN_UNAVAILABLE");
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
