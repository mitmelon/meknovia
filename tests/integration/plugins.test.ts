import type { FastifyInstance } from "fastify";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser, setupApp, teardownApp } from "../helpers.js";
import { MAX_PLUGINS_PER_USER, pluginSchema } from "../../src/shared/index.js";

let app: FastifyInstance;
type U = Awaited<ReturnType<typeof registerUser>>;
let a: U, b: U;
const api = (u: U | null, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, headers: u ? { cookie: u.cookie } : {}, ...(payload !== undefined ? { payload: payload as object } : {}) });
const sample = JSON.parse(readFileSync("examples/plugins/acme.sensor-pack.json", "utf8")) as Record<string, unknown>;

beforeAll(async () => {
  app = await setupApp();
  a = await registerUser(app);
  b = await registerUser(app);
});
afterAll(async () => teardownApp(app));

describe("data plugins", () => {
  it("the shipped example is valid", () => {
    expect(pluginSchema.safeParse(sample).success).toBe(true);
  });
  it("needs a signed-in user", async () => {
    expect((await api(null, "GET", "/plugins")).statusCode).toBe(401);
    expect((await api(null, "POST", "/plugins", sample)).statusCode).toBe(401);
  });
  it("installs, lists, disables and removes; each user sees only their own", async () => {
    const r = await api(a, "POST", "/plugins", sample);
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().data).toMatchObject({ id: "acme.sensor-pack", enabled: true });
    expect((await api(a, "GET", "/plugins")).json().data).toHaveLength(1);
    expect((await api(b, "GET", "/plugins")).json().data).toHaveLength(0);
    expect((await api(b, "PATCH", "/plugins/acme.sensor-pack", { enabled: false })).statusCode).toBe(404);
    expect((await api(b, "DELETE", "/plugins/acme.sensor-pack")).statusCode).toBe(404);
    expect((await api(a, "PATCH", "/plugins/acme.sensor-pack", { enabled: false })).json().data.enabled).toBe(false);
    // Updating the plugin keeps the user's on/off choice.
    const again = await api(a, "POST", "/plugins", { ...sample, version: "1.1.0" });
    expect(again.json().data).toMatchObject({ enabled: false, plugin: { version: "1.1.0" } });
    expect((await api(a, "GET", "/plugins")).json().data).toHaveLength(1);
    expect((await api(a, "DELETE", "/plugins/acme.sensor-pack")).statusCode).toBe(200);
    expect((await api(a, "GET", "/plugins")).json().data).toHaveLength(0);
  });
  it("refuses anything that is not plain data", async () => {
    const bad = async (patch: Record<string, unknown>) => (await api(a, "POST", "/plugins", { ...sample, ...patch })).statusCode;
    expect(await bad({ entry: "server/index.js" })).toBe(400); // code entry points do not exist in this tier
    expect(await bad({ provides: { parts: [], chips: [], scripts: ["x.js"] } })).toBe(400);
    expect(await bad({ id: "NoDots" })).toBe(400);
    expect(await bad({ version: "latest" })).toBe(400);
    expect(await bad({ format: "meknovia.plugin/2" })).toBe(400);
    expect(await bad({ provides: { parts: [{ type: "x1", label: "X", category: "module", pins: [{ id: "A", name: "A" }, { id: "A", name: "B" }] }] } })).toBe(400); // duplicate pin ids
    expect(await bad({ provides: { chips: [{ id: "c1", name: "C", pins: [], docs: [{ title: "d", url: "http://insecure.example/x" }] }] } })).toBe(400);
    expect(await bad({ provides: { chips: [{ id: "c1", name: "C", pins: [], docs: [{ title: "d", url: "javascript:alert(1)" }] }] } })).toBe(400);
    expect((await api(a, "PATCH", "/plugins/acme.sensor-pack", { enabled: "yes" })).statusCode).toBe(400);
    expect((await api(a, "GET", "/plugins")).json().data).toHaveLength(0);
  });
  it("caps how many plugins one user can install", async () => {
    for (let i = 0; i < MAX_PLUGINS_PER_USER; i++) expect((await api(b, "POST", "/plugins", { ...sample, id: `acme.p${i}` })).statusCode).toBe(201);
    expect((await api(b, "POST", "/plugins", { ...sample, id: "acme.one-too-many" })).statusCode).toBe(409);
  });
});
