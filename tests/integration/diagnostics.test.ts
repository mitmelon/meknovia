import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProject, fakeRegistry, registerUser, setupApp, teardownApp } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { TestingService } from "../../src/server/modules/testing/testing.service.js";

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof registerUser>>;
let stranger: Awaited<ReturnType<typeof registerUser>>;
let pid = "";
const api = (method: "GET" | "POST", url: string, payload?: unknown, cookie = owner.cookie) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
const LOG = "rst:0xc (SW_CPU_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\nready\nBrownout detector was triggered\nrst:0xc (SW_CPU_RESET)\n";

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
  pid = await createProject(app, owner.cookie, "Weather station");
  const modules = { format: "meknovia.modules/1", source: "user", modules: [
    { id: "psu", name: "USB power and regulator", role: "power", evidence: "read" },
    { id: "mcu", name: "ESP32", role: "processing", evidence: "read" },
  ] };
  expect((await api("POST", `/projects/${pid}/files`, { path: "hardware/modules.json", content: JSON.stringify(modules) })).statusCode).toBe(201);
});
afterAll(async () => teardownApp(app));

describe("device diagnostics", () => {
  let issueId = "";
  it("a reported problem keeps the device log and the known failure messages in it, tied to the board's modules", async () => {
    const r = await api("POST", `/projects/${pid}/troubleshooting`, { stage: "testing", description: "It keeps rebooting when Wi-Fi starts", deviceLog: LOG });
    expect(r.statusCode, r.body).toBe(201);
    const issue = r.json().data;
    issueId = issue.id;
    expect(issue.deviceLog).toBe(LOG);
    expect(issue.logFindings).toEqual([expect.objectContaining({ id: "brownout", modules: ["psu"], evidence: ["Brownout detector was triggered"] })]);
    expect(issue.suspectModules).toEqual([]); // nothing is suspected until a diagnosis is asked for
  });

  it("the diagnosis sees the log and the modules, and only keeps module ids that exist", async () => {
    const seen: string[][] = [];
    const reply = JSON.stringify({ possibleCauses: ["Supply sags when Wi-Fi transmits"], suspectModules: ["psu", "made-up-module", "psu"], checks: [{ description: "Measure 3.3 V while Wi-Fi starts", how: "Multimeter on 3V3 and GND.", safety: null }] });
    const out = await new TestingService(await getDb(), fakeRegistry(reply, { seen })).diagnose(pid, issueId, owner.userId);
    expect(out.suspectModules).toEqual(["psu"]);
    const prompt = seen[0]!.join("\n");
    expect(prompt).toContain("Brownout detector was triggered");
    expect(prompt).toContain("psu: USB power and regulator (power)");
  });

  it("refuses an oversized log and strangers", async () => {
    expect((await api("POST", `/projects/${pid}/troubleshooting`, { stage: "testing", description: "x", deviceLog: "a".repeat(20_001) })).statusCode).toBe(400);
    expect((await api("POST", `/projects/${pid}/troubleshooting`, { stage: "testing", description: "x", deviceLog: LOG }, stranger.cookie)).statusCode).toBe(403);
  });

  it("works without a log or module model", async () => {
    const p2 = await createProject(app, owner.cookie, "Bare");
    const r = await api("POST", `/projects/${p2}/troubleshooting`, { stage: "build", description: "Nothing happens", deviceLog: "Brownout detector was triggered" });
    expect(r.json().data.logFindings[0]).toMatchObject({ id: "brownout", modules: [] });
    const plain = await api("POST", `/projects/${p2}/troubleshooting`, { stage: "build", description: "Nothing happens" });
    expect(plain.json().data).toMatchObject({ deviceLog: null, logFindings: [] });
  });
});
