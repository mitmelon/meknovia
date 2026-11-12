import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { FIXTURES, createProject, multipart, registerUser, setupApp, teardownApp } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { AiRegistry } from "../../src/server/ai/registry.js";
import { AssistantService } from "../../src/server/modules/assistant/assistant.service.js";
import { AiProviderError, type AiAdapter, type ChatRequest } from "../../src/server/ai/types.js";

let app: FastifyInstance;
let owner: { cookie: string; userId: string };
let stranger: { cookie: string };
let projectId: string;

/** A fake provider that records what it was sent. */
function fakeAdapter(behaviour: "ok" | "fail" = "ok") {
  const calls: ChatRequest[] = [];
  const adapter: AiAdapter = {
    meta: () => ({
      provider: "google",
      models: { primary: "fake-model", fast: "fake-fast", image: null },
      capabilities: ["vision", "reasoning", "coding", "fast", "language", "document", "video"],
      configured: true,
      available: true,
      source: "server",
    }),
    modelFor: () => "fake-model",
    chat: async (req) => {
      calls.push(req);
      if (behaviour === "fail") throw new AiProviderError("google returned HTTP 500", "google", 500, true);
      return { content: "Check the CH340 driver first.", model: "fake-model", provider: "google", tokensIn: 100, tokensOut: 10, costUsd: null };
    },
  };
  return { adapter, calls };
}

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
  projectId = await createProject(app, owner.cookie, "Weather station");
});
afterAll(async () => {
  await teardownApp(app);
});

describe("hardware devices", () => {
  it("registers a Web Serial device with a 'likely' USB description", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/hardware`,
      headers: { cookie: owner.cookie },
      payload: { label: "Dev board", usbVendorId: 0x1a86, usbProductId: 0x7523, baudRate: 115200 },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().data.detected).toMatch(/^WCH CH340\/CH9102 \(0x1a86\): likely/);
  });

  it("does not duplicate the same USB device", async () => {
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/hardware`,
      headers: { cookie: owner.cookie },
      payload: { label: "Dev board again", usbVendorId: 0x1a86, usbProductId: 0x7523, baudRate: 9600 },
    });
    const list = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/hardware`, headers: { cookie: owner.cookie } });
    expect(list.json().data).toHaveLength(1);
    expect(list.json().data[0].baudRate).toBe(9600);
  });

  it("lets the owner name the board and blocks other users", async () => {
    const list = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/hardware`, headers: { cookie: owner.cookie } });
    const id = list.json().data[0].id;
    const patch = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}/hardware/${id}`,
      headers: { cookie: owner.cookie },
      payload: { boardName: "ESP32-DevKitC" },
    });
    expect(patch.json().data.boardName).toBe("ESP32-DevKitC");

    const other = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/hardware`, headers: { cookie: stranger.cookie } });
    expect(other.statusCode).toBe(403);
  });
});

describe("assistant", () => {
  it("returns 503 AI_UNAVAILABLE (no fake reply) when no provider is configured", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/assistant/messages`,
      headers: { cookie: owner.cookie },
      payload: { message: "Why is my board not showing up?" },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("AI_UNAVAILABLE");
    const history = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assistant/messages`, headers: { cookie: owner.cookie } });
    expect(history.json().data).toEqual([]);
  });

  it("sends compact project context and attachments, then stores both turns", async () => {
    const body = multipart([{ name: "board.png", data: FIXTURES.png }]);
    const up = await app.inject({
      method: "POST", url: `/api/v1/projects/${projectId}/assets`,
      headers: { cookie: owner.cookie, ...body.headers }, payload: body.payload,
    });
    const assetId = up.json().data.uploaded[0].id;

    const { adapter, calls } = fakeAdapter();
    const service = new AssistantService(await getDb(), new AiRegistry([adapter]));
    const result = await service.send(projectId, owner.userId, {
      message: "Why is my board not showing up?",
      section: "build",
      assetIds: [assetId],
      serialLog: "ets Jun  8 2016 00:22:57\nrst:0x1 (POWERON_RESET)",
    });

    expect(result.reply).toMatchObject({ role: "assistant", content: "Check the CH340 driver first.", provider: "google", model: "fake-model" });
    const req = calls[0]!;
    const system = req.messages[0]!.content;
    expect(system).toContain("Weather station");
    expect(system).toContain("ESP32-DevKitC");
    expect(system).toContain("board.png");
    expect(system).toContain("POWERON_RESET");
    expect(system).toContain('"build" section');
    expect(system).toMatch(/Never invent/);
    expect(req.attachments?.[0]).toMatchObject({ mimeType: "image/png", name: "board.png" });

    const history = await service.history(projectId, owner.userId);
    expect(history.map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("includes only the last 10 messages of history", async () => {
    const { adapter, calls } = fakeAdapter();
    const service = new AssistantService(await getDb(), new AiRegistry([adapter]));
    for (let i = 0; i < 6; i++) await service.send(projectId, owner.userId, { message: `q${i}` });
    // system + 10 history + new user message
    expect(calls.at(-1)!.messages).toHaveLength(12);
  });

  it("stores nothing and reports a 502 when the provider fails", async () => {
    const db = await getDb();
    const before = (await new AssistantService(db).history(projectId, owner.userId)).length;
    const { adapter } = fakeAdapter("fail");
    await expect(new AssistantService(db, new AiRegistry([adapter])).send(projectId, owner.userId, { message: "hello" }))
      .rejects.toMatchObject({ statusCode: 502, code: "AI_PROVIDER_ERROR" });
    expect((await new AssistantService(db).history(projectId, owner.userId)).length).toBe(before);
  });

  it("blocks other users from the conversation", async () => {
    const res = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assistant/messages`, headers: { cookie: stranger.cookie } });
    expect(res.statusCode).toBe(403);
  });
});

describe("tasks and activity", () => {
  it("streams task updates over SSE", async () => {
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/projects/${projectId}/tasks/stream`, {
      headers: { cookie: owner.cookie },
      signal: ctrl.signal,
    });
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    const reader = res.body!.getReader();
    const { value } = await reader.read();
    ctrl.abort();
    const text = new TextDecoder().decode(value);
    expect(text).toMatch(/^event: tasks\ndata: \[/);
    expect(text).toContain('"taskType":"assistant"');
  });

  it("returns recent activity across the user's projects only", async () => {
    const mine = await app.inject({ method: "GET", url: "/api/v1/projects/activity", headers: { cookie: owner.cookie } });
    expect(mine.statusCode).toBe(200);
    expect(mine.json().data[0]).toMatchObject({ projectTitle: "Weather station" });
    const theirs = await app.inject({ method: "GET", url: "/api/v1/projects/activity", headers: { cookie: stranger.cookie } });
    expect(theirs.json().data).toEqual([]);
  });
});
