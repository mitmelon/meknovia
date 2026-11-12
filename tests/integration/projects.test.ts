import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { setupApp, teardownApp, registerUser } from "../helpers.js";

let app: FastifyInstance;
let owner: { cookie: string };
let stranger: { cookie: string };
let projectId: string;

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
});
afterAll(async () => {
  await teardownApp(app);
});

describe("projects", () => {
  it("requires authentication", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/projects" });
    expect(res.statusCode).toBe(401);
  });

  it("creates a private draft project from minimal input", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      headers: { cookie: owner.cookie },
      payload: {
        title: "Crystal radio receiver",
        description: "Rebuild a passive crystal radio.",
        type: "reconstruction",
      },
    });
    expect(res.statusCode).toBe(201);
    const p = res.json().data;
    expect(p).toMatchObject({ status: "draft", visibility: "private", currentRevision: 1 });
    expect(p.verification.level).toBe("proposed");
    projectId = p.id;
  });

  it("rejects unknown keys on input (strict schemas)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      headers: { cookie: owner.cookie },
      payload: { title: "x", description: "y", type: "invention", status: "completed" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("persists projects and lists them for the owner", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/projects",
      headers: { cookie: owner.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.items.map((p: { id: string }) => p.id)).toContain(projectId);
  });

  it("does not list another user's projects", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/projects",
      headers: { cookie: stranger.cookie },
    });
    expect(res.json().data.items).toHaveLength(0);
  });

  it("blocks another user from reading, editing, or deleting a private project", async () => {
    const read = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: stranger.cookie },
    });
    expect(read.statusCode).toBe(403);

    const edit = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: stranger.cookie },
      payload: { title: "hijacked" },
    });
    expect(edit.statusCode).toBe(403);

    const del = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: stranger.cookie },
    });
    expect(del.statusCode).toBe(403);

    const timeline = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/timeline`,
      headers: { cookie: stranger.cookie },
    });
    expect(timeline.statusCode).toBe(403);
  });

  it("lets the owner update the project and records history", async () => {
    const edit = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: owner.cookie },
      payload: { title: "Crystal radio receiver (1920s)", budget: 15000 },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json().data.budget).toBe(15000);

    const timeline = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/timeline`,
      headers: { cookie: owner.cookie },
    });
    const types = timeline.json().data.events.map((e: { type: string }) => e.type);
    expect(types).toEqual(expect.arrayContaining(["project_created", "project_updated"]));
  });

  it("returns 404 for a non-existent project", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/projects/0123456789abcdef01234567",
      headers: { cookie: owner.cookie },
    });
    expect(res.statusCode).toBe(404);
  });

  it("lets the owner delete the project", async () => {
    const del = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: owner.cookie },
    });
    expect(del.statusCode).toBe(200);
    const read = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: owner.cookie },
    });
    expect(read.statusCode).toBe(404);
  });
});
