import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createProject, registerUser, setupApp, teardownApp } from "../helpers.js";
import { env } from "../../src/server/config/env.js";
import { extractPrices, singlePrice } from "../../src/server/modules/search/prices.js";

describe("reading prices from a page", () => {
  it("takes a price only when a currency is next to the number", () => {
    expect(extractPrices("Weller soldering iron $24.99 free shipping, 3 in stock")[0]).toMatchObject({ amount: 24.99, currency: "USD" });
    expect(extractPrices("Preis 1,299.00 EUR")[0]).toMatchObject({ amount: 1299, currency: "EUR" });
    expect(extractPrices("£8.50 each")[0]).toMatchObject({ amount: 8.5, currency: "GBP" });
    expect(extractPrices("Model 4000 with 60 W heater, 220 volts")).toEqual([]);
    expect(extractPrices("Costs $0")).toEqual([]);
  });
  it("gives no price when a page states several different ones", () => {
    expect(singlePrice("Iron $24.99. Tips $5.00. Stand $12.00").price).toBeNull();
    expect(singlePrice("Iron $24.99, now $24.99").price?.amount).toBe(24.99);
    expect(singlePrice("Iron $24.99. Stand $12.00").all).toHaveLength(2);
  });
});

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof registerUser>>;
let stranger: Awaited<ReturnType<typeof registerUser>>;
let pid: string;
const calls: { url: string; key: string | null; body: { objective: string; search_queries: string[]; advanced_settings?: { max_results?: number } } }[] = [];
let mode: "ok" | "rejected" = "ok";
const api = (u: typeof owner, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { cookie: u.cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
const file = async (path: string, content: unknown) => {
  const r = await api(owner, "POST", `/projects/${pid}/files`, { path, content: JSON.stringify(content) });
  expect(r.statusCode, r.body).toBe(201);
};

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
  pid = await createProject(app, owner.cookie, "Tools test");
  await file("bom/price-list.json", {
    format: "meknovia.price-list/1", currency: "USD", sourcedAt: null, sourcingNote: null,
    items: [
      { id: "iron", name: "Soldering iron", category: "tool", quantity: 1, specs: "", usedBy: [], offers: [], selectedOffer: null, userUnitPrice: null, owned: false, notes: "" },
      { id: "led", name: "Red LED", category: "component", quantity: 2, specs: "", usedBy: [], offers: [], selectedOffer: null, userUnitPrice: null, owned: false, notes: "" },
    ],
  });
  await file("build/plan.json", {
    format: "meknovia.build-plan/1", notes: "",
    stages: [{ id: "s1", title: "Build", summary: "", steps: [
      { id: "solder", title: "Solder the LED", instructions: "Solder it.", kind: "solder", tools: ["soldering iron", "Wire strippers"], parts: [], checklist: [] },
      { id: "check", title: "Check for shorts", instructions: "Check.", kind: "test", tools: ["Multimeter", "Soldering iron"], parts: [], checklist: [] },
    ] }],
  });
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.parallel.ai/")) return real(url, init);
    calls.push({ url: String(url), key: new Headers(init?.headers).get("x-api-key"), body: JSON.parse(String(init?.body)) });
    if (mode === "rejected") return new Response(JSON.stringify({ type: "error", error: { ref_id: "x", message: "bad key" } }), { status: 401 });
    return new Response(JSON.stringify({
      search_id: "s1", session_id: "x",
      results: [
        { url: "https://www.toolshop.example/weller-iron", title: "Weller 40 W iron", excerpts: ["Weller 40 W soldering iron. Our price: $24.99. In stock."] },
        { url: "https://parts.example/kits", title: "Soldering kits", excerpts: ["Iron kit $39.00, deluxe kit $79.00, tips $5.00"] },
        { url: "https://wiki.example/soldering", title: "Soldering basics", excerpts: ["A soldering iron heats the joint."] },
        { url: "javascript:alert(1)", title: "bad", excerpts: ["x"] },
      ],
    }), { status: 200, headers: { "content-type": "application/json" } });
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  env.PARALLEL_API_KEY = undefined;
  await teardownApp(app);
});

describe("tools and equipment", () => {
  it("gathers tools from the parts list and the build plan, once each", async () => {
    const v = (await api(owner, "GET", `/projects/${pid}/tools`)).json().data;
    expect(v.items.map((i: { name: string }) => i.name)).toEqual(["Soldering iron", "Wire strippers", "Multimeter"]);
    const iron = v.items[0];
    expect(iron).toMatchObject({ onList: true, itemId: "iron" });
    expect(iron.neededBy.map((s: { stepId: string }) => s.stepId)).toEqual(["solder", "check"]);
    expect(v.items[1]).toMatchObject({ onList: false, itemId: null });
    expect(v.totals).toMatchObject({ needed: 3, owned: 0, toBuy: 3, cost: 0, unpriced: 3 });
    expect(v.searchAvailable).toBe(false);
    expect(v.planPresent).toBe(true);
  });

  it("is private to the project's owner", async () => {
    expect((await api(stranger, "GET", `/projects/${pid}/tools`)).statusCode).toBe(403);
    expect((await api(stranger, "PATCH", `/projects/${pid}/tools/iron`, { owned: true })).statusCode).toBe(403);
    expect((await api(stranger, "POST", `/projects/${pid}/tools/iron/find`, {})).statusCode).toBe(403);
  });

  it("adds a tool the plan mentions to the list, and refuses a duplicate", async () => {
    const v = (await api(owner, "POST", `/projects/${pid}/tools`, { name: "Multimeter" })).json().data;
    const m = v.items.find((i: { name: string }) => i.name === "Multimeter");
    expect(m).toMatchObject({ onList: true });
    expect(m.neededBy).toHaveLength(1); // matched to the plan's step by name
    expect((await api(owner, "POST", `/projects/${pid}/tools`, { name: "multimeter" })).statusCode).toBe(400);
    expect((await api(owner, "POST", `/projects/${pid}/tools`, { name: "x" })).statusCode).toBe(400);
  });

  it("tracks ownership, quantity and your own price, and keeps the parts list valid", async () => {
    let v = (await api(owner, "PATCH", `/projects/${pid}/tools/iron`, { owned: true })).json().data;
    expect(v.totals).toMatchObject({ owned: 1, toBuy: 2 });
    v = (await api(owner, "PATCH", `/projects/${pid}/tools/multimeter`, { userUnitPrice: 18.5, quantity: 2 })).json().data;
    expect(v.totals.cost).toBe(37);
    expect(v.items.find((i: { itemId: string }) => i.itemId === "multimeter").price).toEqual({ unit: 18.5, source: "user_entered" });
    expect((await api(owner, "PATCH", `/projects/${pid}/tools/led`, { owned: true })).statusCode).toBe(404); // a component, not a tool
    expect((await api(owner, "PATCH", `/projects/${pid}/tools/iron`, { selectedOffer: 3 })).statusCode).toBe(400);
    expect((await api(owner, "PATCH", `/projects/${pid}/tools/iron`, { nope: 1 })).statusCode).toBe(400);
    expect((await api(owner, "PATCH", `/projects/${pid}/tools/iron`, { owned: false })).statusCode).toBe(200);
  });

  it("says plainly when web search isn't set up", async () => {
    const r = await api(owner, "POST", `/projects/${pid}/tools/iron/find`, {});
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("SEARCH_UNAVAILABLE");
    expect(calls).toHaveLength(0);
  });

  it("finds where to buy with the user's own key, and only states prices the pages state", async () => {
    expect((await api(owner, "PUT", "/account/credentials", { provider: "parallel", apiKey: "par-test-key-123" })).statusCode).toBe(200);
    const t = await api(owner, "POST", "/account/credentials/parallel/test");
    expect(t.statusCode, t.body).toBe(200);
    calls.length = 0;

    const r = await api(owner, "POST", `/projects/${pid}/tools/iron/find`, {});
    expect(r.statusCode, r.body).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.parallel.ai/v1/search");
    expect(calls[0]!.key).toBe("par-test-key-123");
    expect(calls[0]!.body.objective).toContain("Soldering iron");
    expect(calls[0]!.body.search_queries.length).toBeGreaterThan(1);

    const iron = r.json().data.items.find((i: { itemId: string }) => i.itemId === "iron");
    expect(iron.offers).toHaveLength(3); // the javascript: link was dropped
    const [a, b, c] = iron.offers;
    expect(a).toMatchObject({ supplier: "toolshop.example", unitPrice: 24.99, currency: "USD", provenance: "search_result", url: "https://www.toolshop.example/weller-iron" });
    expect(a.description).toMatch(/not a checked listing/);
    expect(b.unitPrice).toBeNull(); // the page lists several prices
    expect(b.description).toMatch(/several prices/);
    expect(c.unitPrice).toBeNull();
    expect(a.retrievedAt).toBeTruthy();
    // Nothing is chosen for you.
    expect(iron.selectedOffer).toBeNull();
    expect(iron.price.unit).toBeNull();
  });

  it("uses a found price only when you choose it", async () => {
    const v = (await api(owner, "PATCH", `/projects/${pid}/tools/iron`, { selectedOffer: 0 })).json().data;
    const iron = v.items.find((i: { itemId: string }) => i.itemId === "iron");
    expect(iron.price).toEqual({ unit: 24.99, source: "search_result" });
    expect(v.totals.cost).toBe(61.99);
    expect(v.searchAvailable).toBe(true);
  });

  it("searching again replaces old search results but keeps what you added", async () => {
    const files = (await api(owner, "GET", `/projects/${pid}/files`)).json().data as { path: string; id: string; revision: number }[];
    const f = files.find((x) => x.path === "bom/price-list.json")!;
    const cur = JSON.parse((await api(owner, "GET", `/projects/${pid}/files/${f.id}`)).json().data.content);
    cur.items[0].offers.push({ supplier: "Local shop", sku: null, manufacturer: null, mpn: null, description: null, url: null, unitPrice: 20, currency: "USD", stock: null, moq: null, provenance: "user_entered", retrievedAt: null });
    cur.items[0].selectedOffer = 3; // the one you added
    expect((await api(owner, "PUT", `/projects/${pid}/files/${f.id}`, { content: JSON.stringify(cur), baseRevision: f.revision })).statusCode).toBe(200);
    const r = await api(owner, "POST", `/projects/${pid}/tools/iron/find`, {});
    expect(r.statusCode, r.body).toBe(200);
    const iron = r.json().data.items.find((i: { itemId: string }) => i.itemId === "iron");
    const kinds = iron.offers.map((o: { provenance: string }) => o.provenance);
    expect(kinds.filter((k: string) => k === "user_entered")).toHaveLength(1);
    expect(kinds.filter((k: string) => k === "search_result")).toHaveLength(3);
    expect(iron.offers[iron.selectedOffer]).toMatchObject({ supplier: "Local shop" }); // your choice followed its offer
  });

  it("reports a rejected key plainly", async () => {
    mode = "rejected";
    const r = await api(owner, "POST", `/projects/${pid}/tools/iron/find`, {});
    expect(r.statusCode).toBe(502);
    expect(r.json().error.code).toBe("SEARCH_KEY_REJECTED");
    mode = "ok";
  });

  it("removes a tool from the list", async () => {
    const v = (await api(owner, "DELETE", `/projects/${pid}/tools/multimeter`)).json().data;
    const m = v.items.find((i: { name: string }) => i.name === "Multimeter");
    expect(m.onList).toBe(false); // still named by the plan, so still shown, but not on the list
    expect((await api(owner, "DELETE", `/projects/${pid}/tools/multimeter`)).statusCode).toBe(404);
  });
});
