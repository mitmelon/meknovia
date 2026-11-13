import type { FastifyInstance } from "fastify";
import { unzipSync, strFromU8 } from "fflate";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FIXTURES, createProject, multipart, registerUser, setupApp, teardownApp } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { AiRegistry } from "../../src/server/ai/registry.js";
import type { AiAdapter } from "../../src/server/ai/types.js";
import { BuildService } from "../../src/server/modules/build/build.service.js";
import { buildSystemPrompt } from "../../src/server/modules/assistant/assistant.context.js";

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof registerUser>>;
let stranger: Awaited<ReturnType<typeof registerUser>>;
let projectId: string;

const api = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown, cookie = owner.cookie) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });

const step = (id: string, extra: object = {}) => ({ id, title: `Step ${id}`, kind: "assemble", instructions: `Do ${id}.`, ...extra });
const PLAN = {
  format: "meknovia.build-plan/1",
  stages: [
    { id: "prep", title: "Prepare", steps: [step("check-parts", { checklist: ["All parts present", "No bent pins"], evidenceHint: "Photo of the parts laid out" })] },
    {
      id: "power", title: "Power",
      steps: [
        step("wire-battery", { safety: { level: "danger", note: "Lithium cell: a short can start a fire." } }),
        step("solder-header", { safety: { level: "caution", note: "Hot iron." } }),
      ],
    },
  ],
  notes: "",
};

const savePlan = async (plan: unknown, pid = projectId) => {
  const list = (await api("GET", `/projects/${pid}/files`)).json().data as { id: string; path: string; revision: number }[];
  const f = list.find((x) => x.path === "build/plan.json");
  const content = JSON.stringify(plan);
  return f
    ? api("PUT", `/projects/${pid}/files/${f.id}`, { content, baseRevision: f.revision })
    : api("POST", `/projects/${pid}/files`, { path: "build/plan.json", content });
};
const progress = (stepId: string, body: object, cookie = owner.cookie, pid = projectId) => api("PATCH", `/projects/${pid}/build/steps/${stepId}`, body, cookie);

function fakeRegistry(replies: (string | Error)[]): AiRegistry {
  let n = 0;
  const adapter: AiAdapter = {
    meta: () => ({ provider: "google", models: { primary: "fake", fast: "fake", image: null }, capabilities: ["reasoning", "coding", "fast", "vision"], configured: true, available: true, source: "server" }),
    modelFor: () => "fake",
    chat: async () => {
      const r = replies[Math.min(n++, replies.length - 1)]!;
      if (r instanceof Error) throw r;
      return { content: r, model: "fake", provider: "google", tokensIn: 1, tokensOut: 1, costUsd: null };
    },
  };
  return new AiRegistry([adapter]);
}

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
  projectId = await createProject(app, owner.cookie, "Battery lamp");
});
afterAll(async () => teardownApp(app));

describe("build plan file", () => {
  it("starts empty, honestly", async () => {
    const s = (await api("GET", `/projects/${projectId}/build`)).json().data;
    expect(s).toMatchObject({ plan: null, planProblem: null, progress: [], orphaned: 0 });
    expect((await progress("anything", { status: "done" })).json().error.code).toBe("NO_PLAN");
  });

  it("rejects invalid plans: duplicate ids, bad ids, missing steps", async () => {
    expect((await savePlan({ ...PLAN, stages: [PLAN.stages[0], { ...PLAN.stages[0], id: "other" }] })).statusCode).toBe(400);
    expect((await savePlan({ ...PLAN, stages: [{ id: "Bad Id", title: "x", steps: [step("a")] }] })).statusCode).toBe(400);
    expect((await savePlan({ ...PLAN, stages: [{ id: "empty", title: "x", steps: [] }] })).statusCode).toBe(400);
    expect((await savePlan({ format: "meknovia.build-plan/9", stages: [] })).statusCode).toBe(400);
  });

  it("accepts a valid plan and forces acknowledgement on dangerous steps", async () => {
    expect((await savePlan(PLAN)).statusCode).toBe(201);
    const s = (await api("GET", `/projects/${projectId}/build`)).json().data;
    const steps = s.plan.stages.flatMap((st: { steps: { id: string; safety: { requiresAck: boolean } }[] }) => st.steps);
    expect(steps.find((x: { id: string }) => x.id === "wire-battery").safety.requiresAck).toBe(true); // "danger" implies it
    expect(steps.find((x: { id: string }) => x.id === "solder-header").safety.requiresAck).toBe(false);
  });
});

describe("progress", () => {
  it("is set only by the builder and tracks completion time", async () => {
    const todo = (await progress("check-parts", { status: "doing", note: "  Parts arrived  " })).json().data;
    expect(todo).toMatchObject({ stepId: "check-parts", status: "doing", note: "Parts arrived", completedAt: null });
    const done = (await progress("check-parts", { status: "done", checklistDone: [1, 0, 0, 7] })).json().data;
    expect(done.status).toBe("done");
    expect(done.completedAt).toBeTruthy();
    expect(done.checklistDone).toEqual([0, 1]); // deduped, sorted, out-of-range dropped
    const reopened = (await progress("check-parts", { status: "doing" })).json().data;
    expect(reopened.completedAt).toBeNull();
  });

  it("keeps both changes when a note and a status arrive at the same time", async () => {
    for (let i = 0; i < 8; i++) {
      await progress("solder-header", { status: "todo", note: null, checklistDone: [] });
      await Promise.all([progress("solder-header", { note: `note ${i}` }), progress("solder-header", { status: "doing" }), progress("solder-header", { checklistDone: [] })]);
      const p = (await api("GET", `/projects/${projectId}/build`)).json().data.progress.find((x: { stepId: string }) => x.stepId === "solder-header");
      expect(p, `round ${i}`).toMatchObject({ status: "doing", note: `note ${i}` });
    }
  });

  it("refuses to start or finish a dangerous step without an acknowledgement", async () => {
    for (const status of ["doing", "done"]) {
      const r = await progress("wire-battery", { status });
      expect(r.statusCode).toBe(409);
      expect(r.json().error.code).toBe("SAFETY_ACK_REQUIRED");
      expect(r.json().error.message).toContain("Lithium cell");
    }
    expect((await progress("wire-battery", { status: "blocked" })).statusCode).toBe(200); // saying "I'm stuck" is always allowed
    const ok = await progress("wire-battery", { status: "doing", acknowledgeSafety: true });
    expect(ok.json().data).toMatchObject({ status: "doing" });
    expect(ok.json().data.safetyAcknowledgedAt).toBeTruthy();
    // Withdrawing the acknowledgement blocks it again.
    expect((await progress("wire-battery", { status: "done", acknowledgeSafety: false })).statusCode).toBe(409);
  });

  it("only accepts evidence from this project's own uploads", async () => {
    const mine = multipart([{ name: "parts.png", data: FIXTURES.png }]);
    const up = await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/assets`, headers: { cookie: owner.cookie, ...mine.headers }, payload: mine.payload });
    const assetId = up.json().data.uploaded[0].id as string;

    const otherProject = await createProject(app, owner.cookie, "Another");
    const theirs = multipart([{ name: "x.png", data: FIXTURES.png }]);
    const up2 = await app.inject({ method: "POST", url: `/api/v1/projects/${otherProject}/assets`, headers: { cookie: owner.cookie, ...theirs.headers }, payload: theirs.payload });
    const foreign = up2.json().data.uploaded[0].id as string;

    expect((await progress("check-parts", { evidenceAssetIds: [foreign] })).statusCode).toBe(400);
    expect((await progress("check-parts", { evidenceAssetIds: [new ObjectId().toString()] })).statusCode).toBe(400);
    const ok = await progress("check-parts", { evidenceAssetIds: [assetId, assetId] });
    expect(ok.json().data.evidenceAssetIds).toEqual([assetId]);
  });

  it("rejects unknown steps and unknown fields", async () => {
    expect((await progress("nope", { status: "done" })).statusCode).toBe(404);
    expect((await progress("check-parts", { status: "finished" })).statusCode).toBe(400);
    expect((await progress("check-parts", { completedAt: "2020-01-01" })).statusCode).toBe(400);
  });

  it("is private and read-only for others", async () => {
    expect((await api("GET", `/projects/${projectId}/build`, undefined, stranger.cookie)).statusCode).toBe(403);
    expect((await progress("check-parts", { status: "done" }, stranger.cookie)).statusCode).toBe(403);
    expect((await api("POST", `/projects/${projectId}/build/plan`, {}, stranger.cookie)).statusCode).toBe(403);
  });
});

describe("planning with the agent", () => {
  it("needs an AI provider and says so", async () => {
    const r = await api("POST", `/projects/${projectId}/build/plan`, {});
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("AI_UNAVAILABLE");
  });

  it("regenerates the plan and keeps progress on steps whose ids are unchanged", async () => {
    const before = (await api("GET", `/projects/${projectId}/build`)).json().data;
    const done = before.progress.find((p: { stepId: string }) => p.stepId === "check-parts");
    const regenerated = {
      stages: [
        { id: "prep", title: "Prepare (revised)", steps: [step("check-parts"), step("label-wires")] },
        { id: "power", title: "Power", steps: [step("solder-header")] }, // wire-battery removed
      ],
      notes: "Revised",
    };
    await new BuildService(await getDb(), fakeRegistry([JSON.stringify(regenerated)])).runPlan({ projectId, userId: owner.userId, taskId: new ObjectId().toString() });
    const s = (await api("GET", `/projects/${projectId}/build`)).json().data;
    expect(s.plan.stages[0].title).toBe("Prepare (revised)");
    expect(s.progress.find((p: { stepId: string }) => p.stepId === "check-parts")).toMatchObject({ status: done.status, evidenceAssetIds: done.evidenceAssetIds });
    expect(s.orphaned).toBe(1); // wire-battery's progress is kept but no longer shown
    const file = (await api("GET", `/projects/${projectId}/files`)).json().data.find((f: { path: string }) => f.path === "build/plan.json");
    expect(file).toMatchObject({ origin: "agent", verification: "generated" });
  });

  it("gives the model one chance to fix an invalid plan, then fails honestly", async () => {
    const pid = await createProject(app, owner.cookie, "Repair test");
    const good = { stages: [{ id: "one", title: "One", steps: [step("a")] }] };
    const bad = { stages: [{ id: "one", title: "One", steps: [step("a"), step("a")] }] }; // duplicate step ids
    await new BuildService(await getDb(), fakeRegistry([JSON.stringify(bad), JSON.stringify(good)])).runPlan({ projectId: pid, userId: owner.userId, taskId: new ObjectId().toString() });
    expect((await api("GET", `/projects/${pid}/build`)).json().data.plan.stages).toHaveLength(1);

    const pid2 = await createProject(app, owner.cookie, "Always wrong");
    await expect(
      new BuildService(await getDb(), fakeRegistry([JSON.stringify(bad)])).runPlan({ projectId: pid2, userId: owner.userId, taskId: new ObjectId().toString() }),
    ).rejects.toMatchObject({ code: "PLAN_INVALID" });
    expect((await api("GET", `/projects/${pid2}/build`)).json().data.plan).toBeNull(); // nothing half-written
  });
});

describe("where the plan shows up", () => {
  it("tells the assistant which step the builder is on", async () => {
    await progress("check-parts", { status: "done" });
    await progress("label-wires", { status: "doing", note: "Ran out of heat-shrink" });
    const db = await getDb();
    const project = (await db.collection("projects").findOne({ _id: new ObjectId(projectId) }))!;
    const ctx = await new BuildService(db).contextFor(project._id);
    expect(ctx).toContain("1 of 3 steps done");
    expect(ctx).toContain("Current step (doing)");
    expect(ctx).toContain("Step label-wires");
    expect(ctx).toContain("Ran out of heat-shrink");
    const prompt = buildSystemPrompt({ project: project as never, user: { experienceLevel: "beginner", explanationLevel: "detailed" } as never, research: null, assets: [], devices: [], build: ctx });
    expect(prompt).toContain("## Build progress");
    expect(prompt).toContain("never confirm that something works electrically from a picture alone");
  });

  it("is included in the exported dossier", async () => {
    const res = await api("GET", `/projects/${projectId}/export`);
    const entries = unzipSync(new Uint8Array(res.rawPayload));
    const dossier = strFromU8(entries[Object.keys(entries).find((n) => n.endsWith("DOSSIER.md"))!]!);
    expect(dossier).toContain("## Build progress");
    expect(dossier).toMatch(/\| Prepare \(revised\) \| Step check-parts \| done \|/);
    expect(dossier).toContain("Nothing here is marked automatically");
  });
});
