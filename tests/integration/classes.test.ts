import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProject, registerUser, setupApp, teardownApp } from "../helpers.js";
import { emptyReview, REVIEW_PATH } from "../../src/shared/index.js";
import { classify } from "../../src/server/plugins/request-limit.js";

let app: FastifyInstance;
type U = Awaited<ReturnType<typeof registerUser>>;
let teacher: U, sam: U, ana: U, outsider: U;
const api = (u: U, method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { cookie: u.cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });

beforeAll(async () => {
  app = await setupApp();
  [teacher, sam, ana, outsider] = [await registerUser(app), await registerUser(app), await registerUser(app), await registerUser(app)];
  await api(teacher, "PATCH", "/auth/profile", { displayName: "Ms Okafor" });
  await api(sam, "PATCH", "/auth/profile", { displayName: "Sam" });
  await api(ana, "PATCH", "/auth/profile", { displayName: "Ana" });
});
afterAll(async () => teardownApp(app));

describe("classes", () => {
  let classId = "", code = "", samProject = "", submissionId = "", teacherCopy = "";
  it("a teacher creates a class with a join code only they can see", async () => {
    const r = await api(teacher, "POST", "/classes", { name: "Year 10 Electronics" });
    expect(r.statusCode, r.body).toBe(201);
    ({ id: classId, joinCode: code } = r.json().data);
    expect(code).toMatch(/^[A-Z2-9]{8}$/);
    expect((await api(teacher, "POST", "/classes", { name: "" })).statusCode).toBe(400);
  });

  it("students join with the code; the code is hidden from them; strangers can't see the class", async () => {
    expect((await api(sam, "POST", "/classes/join", { code: code.toLowerCase() })).statusCode).toBe(200);
    expect((await api(ana, "POST", "/classes/join", { code })).statusCode).toBe(200);
    expect((await api(ana, "POST", "/classes/join", { code })).statusCode).toBe(200); // joining twice is harmless
    expect((await api(outsider, "POST", "/classes/join", { code: "AAAAAAAA" })).statusCode).toBe(404);
    expect((await api(teacher, "POST", "/classes/join", { code })).statusCode).toBe(400);
    const mine = (await api(sam, "GET", "/classes")).json().data;
    expect(mine).toEqual([expect.objectContaining({ id: classId, role: "student", joinCode: null, teacherName: "Ms Okafor" })]);
    expect((await api(outsider, "GET", `/classes/${classId}`)).statusCode).toBe(404);
    const d = (await api(teacher, "GET", `/classes/${classId}`)).json().data;
    expect(d.members.map((m: { name: string }) => m.name).sort()).toEqual(["Ana", "Sam"]);
  });

  it("a student hands in their own project; the teacher gets a private copy", async () => {
    samProject = await createProject(app, sam.cookie, "Doorbell");
    await api(sam, "POST", `/projects/${samProject}/files`, { path: "README.md", content: "# Doorbell\n" });
    // Not their project / not a student of the class.
    const anaProject = await createProject(app, ana.cookie, "Ana's");
    expect((await api(sam, "POST", `/classes/${classId}/submissions`, { projectId: anaProject })).statusCode).toBe(403);
    expect((await api(outsider, "POST", `/classes/${classId}/submissions`, { projectId: samProject })).statusCode).toBe(404);
    expect((await api(teacher, "POST", `/classes/${classId}/submissions`, { projectId: samProject })).statusCode).toBe(403);

    const r = await api(sam, "POST", `/classes/${classId}/submissions`, { projectId: samProject });
    expect(r.statusCode, r.body).toBe(201);
    submissionId = r.json().data.id;
    expect(r.json().data.teacherProjectId).toBeNull();
    const t = (await api(teacher, "GET", `/classes/${classId}`)).json().data;
    expect(t.submissions).toHaveLength(1);
    teacherCopy = t.submissions[0].teacherProjectId;
    const copy = (await api(teacher, "GET", `/projects/${teacherCopy}`)).json().data;
    expect(copy).toMatchObject({ title: "Doorbell", visibility: "private", verification: { level: "proposed" } });
    expect((await api(sam, "GET", `/projects/${teacherCopy}`)).statusCode).toBe(403);
    // Ana does not see Sam's submission.
    expect((await api(ana, "GET", `/classes/${classId}`)).json().data.submissions).toEqual([]);
  });

  it("the teacher marks the copy and returns the feedback into the student's project", async () => {
    const review = { ...emptyReview("Ms Okafor"), mark: { score: 17, outOf: 20, grade: "" }, summary: "Good wiring." };
    const w = await api(teacher, "POST", `/projects/${teacherCopy}/files`, { path: REVIEW_PATH, content: JSON.stringify(review) });
    expect(w.statusCode, w.body).toBe(201);
    expect((await api(sam, "POST", `/classes/${classId}/submissions/${submissionId}/return`)).statusCode).toBe(403);
    const r = await api(teacher, "POST", `/classes/${classId}/submissions/${submissionId}/return`);
    expect(r.statusCode, r.body).toBe(200);
    const files = (await api(sam, "GET", `/projects/${samProject}/files`)).json().data as { id: string; path: string }[];
    const fb = files.find((f) => f.path === REVIEW_PATH)!;
    const content = JSON.parse((await api(sam, "GET", `/projects/${samProject}/files/${fb.id}`)).json().data.content);
    expect(content).toMatchObject({ summary: "Good wiring.", mark: { score: 17 } });
    expect((await api(sam, "GET", `/classes/${classId}`)).json().data.submissions[0].returnedAt).not.toBeNull();
  });

  it("removing a student stops returns to them; join and hand-in are rate limited", async () => {
    expect((await api(teacher, "DELETE", `/classes/${classId}/members/${sam.userId}`)).statusCode).toBe(200);
    expect((await api(teacher, "POST", `/classes/${classId}/submissions/${submissionId}/return`)).statusCode).toBe(409);
    expect((await api(sam, "GET", `/classes/${classId}`)).statusCode).toBe(404);
    expect(classify("POST", "/api/v1/classes/join")).toBe("auth");
    expect(classify("POST", "/api/v1/classes/abc/submissions")).toBe("upload");
    expect(classify("POST", "/api/v1/projects/abc/modules/analyze")).toBe("ai");
  });
});
