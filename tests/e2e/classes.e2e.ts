import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { fileContent, startE2E, type E2E, type Member } from "./harness.js";
import { emptyReview } from "../../src/shared/index.js";

/** A teacher runs a class; a student joins, hands in from the project, and gets the marks back. Two real browsers. */
let e: E2E;
let teacher: Member, student: Member;
let projectId = "";

beforeAll(async () => {
  e = await startE2E();
  teacher = await e.member("Ms Okafor");
  student = await e.member("Sam Student");
  projectId = (await student.call<{ id: string }>("POST", "/projects", { title: "Doorbell", description: "A doorbell with a buzzer.", type: "invention" })).data.id;
  await student.call("POST", `/projects/${projectId}/files`, { path: "README.md", content: "# Doorbell\n" });
});
afterAll(async () => e?.stop());
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") {
    await e.shot(teacher.page, "FAILED-classes-teacher").catch(() => undefined);
    await e.shot(student.page, "FAILED-classes-student").catch(() => undefined);
  }
});

describe("classes", () => {
  it("create, join, hand in, mark, return", async () => {
    const t = teacher.page, s = student.page;
    await t.goto(`${e.base}/app/classes`);
    await t.getByLabel("Class name").fill("Year 10 Electronics");
    await t.getByRole("button", { name: "Create" }).click();
    await t.getByRole("link", { name: /Year 10 Electronics/ }).click();
    const codeEl = t.getByLabel("Join code", { exact: true });
    await expect.poll(async () => ((await codeEl.textContent()) ?? "").trim()).toMatch(/^[A-Z2-9]{8}$/);
    const code = (await codeEl.textContent())!.trim();
    expect(code).toMatch(/^[A-Z2-9]{8}$/);

    await s.goto(`${e.base}/app/classes`);
    await s.getByLabel("Join code").fill(code);
    await s.getByRole("button", { name: "Join" }).click();
    await s.getByText("with Ms Okafor").waitFor();

    await s.goto(`${e.base}/app/projects/${projectId}`);
    await s.getByRole("tree", { name: "Workspace sections" }).getByText("Review & feedback", { exact: true }).click();
    const box = s.getByLabel("Hand in to a class");
    await box.getByLabel("Class").selectOption({ label: "Year 10 Electronics (Ms Okafor)" });
    await box.getByRole("button", { name: "Hand in" }).click();
    await box.getByText(/Handed in/).waitFor();

    await t.reload();
    await t.getByText("by Sam Student").waitFor();
    await e.shot(t, "classes-teacher");
    // Mark the teacher's copy (through the API, as the Review panel would save it), then return it from the class page.
    const classes = (await teacher.call<{ id: string }[]>("GET", "/classes")).data;
    const detail = (await teacher.call<{ submissions: { teacherProjectId: string }[] }>("GET", `/classes/${classes[0]!.id}`)).data;
    const copy = detail.submissions[0]!.teacherProjectId;
    const review = { ...emptyReview("Ms Okafor"), status: "returned", mark: { score: 18, outOf: 20, grade: "A" }, summary: "Clear wiring, good notes." };
    expect((await teacher.call("POST", `/projects/${copy}/files`, { path: "review/feedback.json", content: JSON.stringify(review) })).status).toBe(201);
    await t.getByRole("button", { name: "Return feedback" }).click();
    await t.getByText(/returned/).waitFor();

    await expect.poll(async () => (await fileContent(student, projectId, "review/feedback.json")) ?? "").toContain("Clear wiring, good notes.");
    await s.goto(`${e.base}/app/classes/${classes[0]!.id}`);
    await s.getByText(/returned/).waitFor();
    await e.shot(s, "classes-student");
    expect(e.pageErrors).toEqual([]);
    expect(e.cspViolations).toEqual([]);
  });
});
