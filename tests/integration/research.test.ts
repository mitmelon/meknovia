import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { setupApp, teardownApp, registerUser } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { ResearchService } from "../../src/server/modules/research/research.service.js";
import { getQueue, getTaskRecord } from "../../src/server/queues/index.js";

let app: FastifyInstance;
let owner: { cookie: string; userId: string };
let stranger: { cookie: string };
let projectId: string;

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    headers: { cookie: owner.cookie },
    payload: { title: "Coherer detector", description: "Early radio detector.", type: "reconstruction" },
  });
  projectId = res.json().data.id;
});
afterAll(async () => {
  await getQueue("research").obliterate({ force: true });
  await teardownApp(app);
});

describe("research", () => {
  it("reports honestly that no AI provider is configured", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/ai/status" });
    expect(res.json().data).toMatchObject({ anyAvailable: false, coreUsableWithoutAi: true });
  });

  it("blocks another user from starting research on a private project", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/research`,
      headers: { cookie: stranger.cookie },
      payload: {},
    });
    expect(res.statusCode).toBe(403);
  });

  it("queues research as a background job and tracks it in ai_tasks", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/research`,
      headers: { cookie: owner.cookie },
      payload: {},
    });
    expect(res.statusCode).toBe(202);
    const { taskId } = res.json().data;

    const task = await getTaskRecord(taskId);
    expect(task?.status).toBe("pending");

    const job = await getQueue("research").getJob(taskId);
    expect(job?.data).toMatchObject({ projectId, taskId });
    expect(job?.opts.attempts).toBe(3);
  });

  it("without a provider, writes an unavailable scaffold and never fabricates sources", async () => {
    const db = await getDb();
    const service = new ResearchService(db);
    const queued = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/research`,
      headers: { cookie: owner.cookie },
      payload: {},
    });
    const { taskId } = queued.json().data;

    // Run the job handler directly (what the worker does).
    await service.runResearch(projectId, owner.userId, taskId);

    const report = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/research`,
      headers: { cookie: owner.cookie },
    });
    const data = report.json().data;
    expect(data.status).toBe("completed");
    expect(data.sources).toEqual([]);
    expect(data.historicalBackground).toBeNull();
    expect(data.missingInformation.join(" ")).toMatch(/No AI research provider is configured/);

    const task = await getTaskRecord(taskId);
    expect(task).toMatchObject({ status: "completed", progress: 100 });
    expect(task?.startedAt).toBeInstanceOf(Date);
    expect(task?.completedAt).toBeInstanceOf(Date);
  });

  it("is idempotent: re-running the same task does not create extra report revisions", async () => {
    const db = await getDb();
    const service = new ResearchService(db);
    const queued = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/research`,
      headers: { cookie: owner.cookie },
      payload: {},
    });
    const { taskId } = queued.json().data;

    await service.runResearch(projectId, owner.userId, taskId);
    await service.runResearch(projectId, owner.userId, taskId, undefined, { current: 2, max: 3 });

    const count = await db.collection("research_reports").countDocuments({ sourceTaskId: taskId });
    expect(count).toBe(1);
  });
});
