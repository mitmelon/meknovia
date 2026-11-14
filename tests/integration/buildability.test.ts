import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createProject, registerUser, setupApp, teardownApp } from "../helpers.js";
import { env } from "../../src/server/config/env.js";
import { assessBuildability, type BuildabilityFacts, type PriceList } from "../../src/shared/index.js";

const item = (o: Partial<PriceList["items"][number]> & { id: string }): PriceList["items"][number] => ({
  name: o.id, category: "component", quantity: 2, specs: "", usedBy: [], offers: [], selectedOffer: null, userUnitPrice: null, owned: false, notes: "", ...o,
});
const list = (items: PriceList["items"]): PriceList => ({ format: "meknovia.price-list/1", currency: "USD", items, sourcedAt: null, sourcingNote: null });
const offer = (sku: string, price: number, stock = 100) => ({
  supplier: "Mouser", sku, manufacturer: "Acme", mpn: sku, description: null, url: null, unitPrice: price, currency: "USD", stock, moq: 1, provenance: "verified_listing" as const, retrievedAt: "2026-01-01T00:00:00.000Z",
});
const empty: BuildabilityFacts = { priceList: null, circuit: { present: false, problems: [] }, firmware: { configured: false, latest: null }, plan: { present: false, blockedSteps: 0 } };

describe("assessBuildability (pure)", () => {
  it("scores an empty project 0 and says why", () => {
    const r = assessBuildability(empty);
    expect(r.score).toBe(0);
    expect(r.blockers.join(" ")).toMatch(/parts list/);
    expect(r.breakdown.firmware).toBeUndefined();
  });
  it("is 100 when everything is priced, valid, compiled and planned", () => {
    const r = assessBuildability({
      priceList: list([item({ id: "a", offers: [offer("A", 1)], selectedOffer: 0 }), item({ id: "t", category: "tool" })]),
      circuit: { present: true, problems: [] },
      firmware: { configured: true, latest: { status: "succeeded", stale: false } },
      plan: { present: true, blockedSteps: 0 },
    });
    expect(r).toEqual({ score: 100, breakdown: { parts: 100, circuit: 100, firmware: 100, plan: 100 }, blockers: [] });
  });
  it("ignores tools, counts owned parts as available, and flags unpriced and short-stock parts", () => {
    const r = assessBuildability({
      ...empty,
      priceList: list([item({ id: "own", owned: true }), item({ id: "none" }), item({ id: "short", offers: [offer("S", 1, 1)], selectedOffer: 0, quantity: 5 })]),
    });
    expect(r.breakdown.parts).toBe(57); // 2 of 3 priced = 67, minus 10 for short stock
    expect(r.blockers.join(" ")).toMatch(/none/);
    expect(r.blockers.join(" ")).toMatch(/too little stock for: short/);
  });
  it("marks stale and failed firmware down, and leaves firmware out when none can be built", () => {
    const base = { ...empty, firmware: { configured: true, latest: { status: "succeeded" as const, stale: true } } };
    expect(assessBuildability(base).breakdown.firmware).toBe(60);
    expect(assessBuildability({ ...base, firmware: { configured: true, latest: { status: "failed", stale: false } } }).breakdown.firmware).toBe(10);
    expect(assessBuildability({ ...base, firmware: { configured: true, latest: null } }).breakdown.firmware).toBe(0);
  });
});

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof registerUser>>;
let other: Awaited<ReturnType<typeof registerUser>>;
let pid: string;
const api = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown, cookie = owner.cookie) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });

const part = (sku: string, mpn: string, price: number, stock: number) => ({
  MouserPartNumber: sku, Manufacturer: "Acme", ManufacturerPartNumber: mpn, ProductDetailUrl: `https://www.mouser.com/${sku}`, AvailabilityInStock: String(stock), Min: "1",
  PriceBreaks: [{ Quantity: 1, Price: `$${price}`, Currency: "USD" }],
});
const searches: string[] = [];

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  other = await registerUser(app);
  pid = await createProject(app, owner.cookie);
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.mouser.com/")) return realFetch(url, init);
    const kw = JSON.parse(String(init?.body)).SearchByKeywordRequest.keyword as string;
    searches.push(kw);
    const parts = kw === "LM-NEW" ? [part("LM-NEW", "LM317-X", 0.5, 40)] : [part("OLD-1", "LM7805", 1, 500), part("ALT-1", "LM2940", 0.9, 300), part("ALT-2", "AMS1117", 0.4, 900), part("ALT-3", "TINY", 0.1, 0)];
    return new Response(JSON.stringify({ Errors: [], SearchResults: { NumberOfResult: parts.length, Parts: parts } }), { status: 200, headers: { "content-type": "application/json" } });
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  env.MOUSER_API_KEY = undefined;
  await teardownApp(app);
});

describe("buildability endpoint", () => {
  it("starts at 0, then follows the real records and is saved on the project", async () => {
    const r0 = await api("GET", `/projects/${pid}/buildability`);
    expect(r0.statusCode).toBe(200);
    expect(r0.json().data.score).toBe(0);
    const pl = list([item({ id: "reg", name: "Regulator", specs: "5V regulator", quantity: 1, offers: [offer("OLD-1", 1)], selectedOffer: 0 })]);
    const c = await api("POST", `/projects/${pid}/files`, { path: "bom/price-list.json", content: JSON.stringify(pl) });
    expect(c.statusCode).toBe(201);
    const r1 = (await api("GET", `/projects/${pid}/buildability`)).json().data;
    expect(r1.breakdown.parts).toBe(100);
    expect(r1.score).toBeGreaterThan(0);
    expect(r1.blockers.join(" ")).toMatch(/circuit/);
    const project = (await api("GET", `/projects/${pid}`)).json().data;
    expect(project.buildability.score).toBe(r1.score);
  });
  it("is private", async () => {
    expect((await api("GET", `/projects/${pid}/buildability`, undefined, other.cookie)).statusCode).toBe(403);
  });
});

describe("component alternatives", () => {
  it("says so when no supplier is configured", async () => {
    env.MOUSER_API_KEY = undefined;
    const res = await api("POST", `/projects/${pid}/bom/reg/alternatives`, {});
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("SUPPLIER_UNAVAILABLE");
  });

  it("lists real in-stock listings, excluding the current part and anything short on stock", async () => {
    env.MOUSER_API_KEY = "test-mouser-key";
    const res = await api("POST", `/projects/${pid}/bom/reg/alternatives`, {});
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json().data;
    expect(searches.at(-1)).toBe("5V regulator");
    expect(d.alternatives.map((a: { sku: string }) => a.sku)).toEqual(["ALT-2", "ALT-1"]);
    expect(d.alternatives[0]).toMatchObject({ provenance: "verified_listing", priceDelta: -0.6 });
    expect(d.current.sku).toBe("OLD-1");
  });

  it("404s for an unknown line, refuses strangers, and validates input", async () => {
    expect((await api("POST", `/projects/${pid}/bom/nope/alternatives`, {})).statusCode).toBe(404);
    expect((await api("POST", `/projects/${pid}/bom/reg/alternatives`, {}, other.cookie)).statusCode).toBe(403);
    expect((await api("POST", `/projects/${pid}/bom/reg/alternatives`, { query: "x", extra: 1 })).statusCode).toBe(400);
  });

  it("swaps using a listing the server looked up itself, and reports the re-plan honestly", async () => {
    // A forged price from the browser is ignored: only the sku is accepted.
    const forged = await api("POST", `/projects/${pid}/bom/reg/swap`, { sku: "LM-NEW", unitPrice: 0.0001 });
    expect(forged.statusCode).toBe(400);

    const res = await api("POST", `/projects/${pid}/bom/reg/swap`, { sku: "LM-NEW" });
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json().data;
    expect(d.swapped).toEqual({ itemId: "reg", from: "OLD-1", to: "LM317-X" });
    expect(d.replanTaskId).toBeNull();
    expect(d.replanSkipped).toMatch(/AI provider/i);
    expect(d.warning).toMatch(/datasheet/);

    const files = (await api("GET", `/projects/${pid}/files`)).json().data as { path: string; id: string }[];
    const saved = JSON.parse((await api("GET", `/projects/${pid}/files/${files.find((f) => f.path === "bom/price-list.json")!.id}`)).json().data.content);
    const it0 = saved.items[0];
    expect(it0.selectedOffer).toBe(0);
    expect(it0.offers[0]).toMatchObject({ sku: "LM-NEW", mpn: "LM317-X", unitPrice: 0.5, provenance: "verified_listing" });
    expect(it0.offers.map((o: { sku: string }) => o.sku)).toContain("OLD-1");
    expect(it0.notes).toMatch(/Swapped from OLD-1 to LM317-X/);
  });

  it("refuses a listing that isn't returned by the supplier", async () => {
    const res = await api("POST", `/projects/${pid}/bom/reg/swap`, { sku: "GHOST-9" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("LISTING_UNAVAILABLE");
  });
});

describe("parts search (Components page)", () => {
  it("says the supplier is unavailable without a key, and returns live listings with a key", async () => {
    const saved = env.MOUSER_API_KEY;
    env.MOUSER_API_KEY = undefined;
    const none = await api("POST", "/parts/search", { q: "5V regulator" });
    expect(none.statusCode).toBe(503);
    expect(none.json().error.code).toBe("SUPPLIER_UNAVAILABLE");
    env.MOUSER_API_KEY = "test-mouser-key";
    const r = await api("POST", "/parts/search", { q: "5V regulator" });
    expect(r.statusCode, r.body).toBe(200);
    const d = r.json().data;
    expect(d.listings[0]).toMatchObject({ supplier: "Mouser", sku: "OLD-1", mpn: "LM7805", unitPrice: { amount: 1, currency: "USD" } });
    expect(d.listings.find((l: { sku: string }) => l.sku === "ALT-3").stock).toBe(0);
    expect(typeof d.listings[0].retrievedAt).toBe("string");
    expect((await api("POST", "/parts/search", { q: "x" })).statusCode).toBe(400);
    env.MOUSER_API_KEY = saved;
  });
});
