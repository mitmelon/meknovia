import type { FastifyInstance } from "fastify";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FIXTURES, createProject, multipart, registerUser, setupApp, teardownApp } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { AiRegistry } from "../../src/server/ai/registry.js";
import type { AiAdapter } from "../../src/server/ai/types.js";
import { ExplorerService, sanitizeAgentModel } from "../../src/server/modules/explorer/explorer.service.js";
import { moduleModelSchema, MODULES_PATH, MODULES_PROPOSAL_PATH } from "../../src/shared/index.js";

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof registerUser>>;
let stranger: Awaited<ReturnType<typeof registerUser>>;
let pid = "";
let assetId = "";
const api = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown, cookie = owner.cookie) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
async function uploadAsset(projectId: string): Promise<string> {
  const m = multipart([{ name: "board.png", data: FIXTURES.png, type: "image/png" }]);
  const up = await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/assets`, headers: { cookie: owner.cookie, ...m.headers }, payload: m.payload });
  expect(up.statusCode, up.body).toBe(201);
  return (await api("GET", `/projects/${projectId}/assets`)).json().data[0].id as string;
}
function fakeRegistry(replies: string[], vision = true): AiRegistry {
  let n = 0;
  const adapter: AiAdapter = {
    meta: () => ({ provider: "google", models: { primary: "fake", fast: "fake", image: null }, capabilities: vision ? ["reasoning", "coding", "fast", "vision"] : ["reasoning", "fast"], configured: true, available: true, source: "server" }),
    modelFor: () => "fake",
    chat: async () => ({ content: replies[Math.min(n++, replies.length - 1)]!, model: "fake", provider: "google", tokensIn: 1, tokensOut: 1, costUsd: null }),
  };
  return new AiRegistry([adapter]);
}
const answer = (over: object = {}) => JSON.stringify({
  board: "Mystery board",
  modules: [
    { id: "power-in", name: "Power input", role: "power", explanation: "Brings power in.", hint: "Look for the barrel jack.", parts: ["LM7805"], region: { asset: assetId, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, evidence: "read", status: "ok", notes: "works fine" },
    { id: "brain", name: "Main chip", role: "processing", explanation: "Runs the program.", hint: "", parts: [], region: { asset: "000000000000000000000000", x: 0.4, y: 0.4, w: 0.3, h: 0.3 }, evidence: "measured" },
  ],
  connections: [{ from: "power-in", to: "brain", signal: "5 V" }],
  facts: [{ label: "Clock", value: "16 MHz", evidence: "measured" }],
  ...over,
});

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
  pid = await createProject(app, owner.cookie, "Mystery board");
  assetId = await uploadAsset(pid);
});
afterAll(async () => teardownApp(app));

describe("module model", () => {
  it("is a structured file: valid models save, broken ones are refused", async () => {
    const good = { format: "meknovia.modules/1", board: "B", source: "user", modules: [{ id: "a", name: "A", role: "power", evidence: "measured", status: "ok" }], connections: [], facts: [] };
    expect((await api("POST", `/projects/${pid}/files`, { path: MODULES_PATH, content: JSON.stringify(good) })).statusCode).toBe(201);
    const bad = (m: object) => api("POST", `/projects/${pid}/files`, { path: MODULES_PROPOSAL_PATH, content: JSON.stringify({ ...good, ...m }) });
    expect((await bad({ modules: [good.modules[0], good.modules[0]] })).statusCode).toBe(400); // duplicate ids
    expect((await bad({ connections: [{ from: "a", to: "ghost" }] })).statusCode).toBe(400); // dangling connection
    expect((await bad({ modules: [{ ...good.modules[0], region: { asset: "x", x: 0.9, y: 0, w: 0.5, h: 0.1 } }] })).statusCode).toBe(400); // outside the photo
    expect((await bad({ extra: 1 })).statusCode).toBe(400);
  });
});

describe("agent analysis", () => {
  it("whatever the model says, an agent proposal can't claim measurements or health, or point at unknown photos", async () => {
    const taskId = new ObjectId().toString();
    await new ExplorerService(await getDb(), fakeRegistry([answer()])).runAnalyze({ projectId: pid, userId: owner.userId, taskId, assetIds: [assetId] });
    const files = (await api("GET", `/projects/${pid}/files`)).json().data as { id: string; path: string; origin: string }[];
    const entry = files.find((f) => f.path === MODULES_PROPOSAL_PATH)!;
    expect(entry.origin).toBe("agent");
    // The proposal is a separate file: the board's own model was not touched.
    const mine = (await api("GET", `/projects/${pid}/files/${files.find((f) => f.path === MODULES_PATH)!.id}`)).json().data;
    expect(JSON.parse(mine.content).modules[0]).toMatchObject({ evidence: "measured", status: "ok" });
    const prop = moduleModelSchema.parse(JSON.parse((await api("GET", `/projects/${pid}/files/${entry.id}`)).json().data.content));
    expect(prop.source).toBe("agent");
    expect(prop.modules.map((m) => [m.evidence, m.status, m.notes])).toEqual([["read", "unknown", ""], ["assumed", "unknown", ""]]);
    expect(prop.modules[0]!.region?.asset).toBe(assetId);
    expect(prop.modules[1]!.region).toBeUndefined();
    expect(prop.facts[0]!.evidence).toBe("assumed");
  });

  it("gives the model one chance to fix an invalid answer, then fails honestly", async () => {
    const bad = answer({ connections: [{ from: "power-in", to: "nowhere" }] });
    const p2 = await createProject(app, owner.cookie, "Second");
    const a2 = await uploadAsset(p2);
    await new ExplorerService(await getDb(), fakeRegistry([bad, answer()])).runAnalyze({ projectId: p2, userId: owner.userId, taskId: new ObjectId().toString(), assetIds: [a2] });
    expect(((await api("GET", `/projects/${p2}/files`)).json().data as { path: string }[]).some((f) => f.path === MODULES_PROPOSAL_PATH)).toBe(true);
    const p3 = await createProject(app, owner.cookie, "Third");
    const a3 = await uploadAsset(p3);
    await expect(new ExplorerService(await getDb(), fakeRegistry([bad])).runAnalyze({ projectId: p3, userId: owner.userId, taskId: new ObjectId().toString(), assetIds: [a3] })).rejects.toMatchObject({ code: "MODULES_INVALID" });
    expect(((await api("GET", `/projects/${p3}/files`)).json().data as { path: string }[]).some((f) => f.path === MODULES_PROPOSAL_PATH)).toBe(false);
  });

  it("is honest when no AI provider is configured, and refuses strangers and bad input", async () => {
    const r = await api("POST", `/projects/${pid}/modules/analyze`, { assetIds: [assetId] });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("AI_UNAVAILABLE");
    expect((await api("POST", `/projects/${pid}/modules/analyze`, { assetIds: [assetId] }, stranger.cookie)).statusCode).toBe(403);
    expect((await api("POST", `/projects/${pid}/modules/analyze`, { assetIds: [] })).statusCode).toBe(400);
    expect((await api("POST", `/projects/${pid}/modules/analyze`, { assetIds: ["nope"] })).statusCode).toBe(400);
    expect((await api("POST", `/projects/${pid}/modules/analyze`, { assetIds: [assetId], extra: true })).statusCode).toBe(400);
  });

  it("sanitizeAgentModel is idempotent", () => {
    const m = moduleModelSchema.parse({ format: "meknovia.modules/1", source: "user", modules: [{ id: "a", name: "A", role: "power", evidence: "measured", status: "failed" }] });
    const once = sanitizeAgentModel(m, new Set());
    expect(sanitizeAgentModel(once, new Set())).toEqual(once);
    expect(once.modules[0]).toMatchObject({ evidence: "assumed", status: "unknown" });
  });
});
