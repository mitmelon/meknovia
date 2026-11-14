import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { startE2E, type E2E, type Member } from "./harness.js";
/** A student hands in a project, a lecturer imports and marks it, the student gets the feedback back. */
let e: E2E;
let base = "";
let pageErrors: string[] = [];
let cspViolations: string[] = [];
const shot = (p: Page, name: string) => e.shot(p, name);
const member = (name: string) => e.member(name);
const exportOf = async (m: Member, id: string) => Buffer.from(await (await fetch(`${base}/api/v1/projects/${id}/export`, { headers: { cookie: m.cookie } })).arrayBuffer());

let stella: Member, lee: Member;
let studentProject = "";
beforeAll(async () => {
  e = await startE2E();
  ({ base, pageErrors, cspViolations } = e);
  stella = await member("Stella Student");
  lee = await member("Dr Lee");
  const post = async (m: Member, url: string, body: unknown) => (await (await fetch(`${base}/api/v1${url}`, { method: "POST", headers: { "content-type": "application/json", cookie: m.cookie }, body: JSON.stringify(body) })).json()) as { data: { id: string } };
  studentProject = (await post(stella, "/projects", { title: "Night light", description: "A light that turns on in the dark.", type: "invention" })).data.id;
  await post(stella, `/projects/${studentProject}/files`, { path: "README.md", content: "# Night light\n\nTurns an LED on when it gets dark.\n" });
  await post(stella, `/projects/${studentProject}/files`, { path: "firmware/main/main.ino", content: "void setup() {}\nvoid loop() {}\n" });
});
afterAll(async () => e?.stop());
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") {
    await shot(lee.page, `FAILED-lee-${ctx.task.name.replace(/\W+/g, "-")}`).catch(() => undefined);
    await shot(stella.page, `FAILED-stella-${ctx.task.name.replace(/\W+/g, "-")}`).catch(() => undefined);
  }
});

describe("hand in, mark, return (two real browsers)", () => {
  let leeCopy = "";
  it("the lecturer imports the student's ZIP from the Projects page", async () => {
    const page = lee.page;
    await page.goto(`${base}/app/projects`);
    await page.getByLabel("Choose a project ZIP to import").setInputFiles({ name: "night-light.zip", mimeType: "application/zip", buffer: await exportOf(stella, studentProject) });
    await page.waitForURL(/\/app\/projects\/[a-f0-9]{24}/);
    leeCopy = page.url().split("/").pop()!;
    await page.getByText(/Imported from a ZIP/).waitFor();
    await page.getByText("Stella Student", { exact: true }).waitFor();
    await shot(page, "50-imported");
  });

  it("the lecturer marks it and returns it", async () => {
    const page = lee.page;
    await page.getByRole("tree", { name: "Workspace sections" }).getByRole("button", { name: "Review & feedback" }).click();
    await page.getByRole("button", { name: "Start reviewing" }).click();
    await page.getByRole("heading", { name: "Reviewer" }).waitFor();
    await page.getByLabel("Role").fill("Lecturer");
    await page.getByLabel("Score", { exact: true }).fill("75");
    await page.getByLabel("Grade", { exact: true }).fill("B");
    await page.getByLabel(/Summary for the student/).fill("A good start. Please explain setup() and add a resistor value to the README.");
    await page.getByLabel("About which file").selectOption("firmware/main/main.ino");
    await page.getByLabel("Line number").fill("1");
    await page.getByLabel("New comment").fill("Explain what setup() does <b>here</b>.");
    await page.getByRole("button", { name: "Add comment" }).click();
    await page.getByText("Explain what setup() does <b>here</b>.").waitFor(); // shown as text
    await page.locator("select").filter({ hasText: "Returned to the student" }).selectOption("returned");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("returned to the student").first().waitFor();
    await page.getByText("75/100 · B").waitFor();
    await shot(page, "51-review");
    // It is in the project's export.
    const zip = await exportOf(lee, leeCopy);
    expect(zip.length).toBeGreaterThan(500);
  });

  it("the student attaches the returned ZIP and sees the mark and comments", async () => {
    const page = stella.page;
    await page.goto(`${base}/app/projects/${studentProject}`);
    await page.getByRole("tree", { name: "Workspace sections" }).getByRole("button", { name: "Review & feedback" }).click();
    await page.getByLabel("Choose a returned ZIP with feedback").setInputFiles({ name: "returned.zip", mimeType: "application/zip", buffer: await exportOf(lee, leeCopy) });
    await page.getByText("Feedback from Dr Lee attached.").waitFor();
    await page.getByText("75/100 · B").waitFor();
    await page.getByText("A good start.", { exact: false }).first().waitFor();
    await page.getByText("Explain what setup() does <b>here</b>.").waitFor();
    // The student can mark a comment as dealt with.
    await page.getByRole("checkbox", { name: "resolved" }).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("0 open comments").waitFor();
    await shot(page, "52-student-feedback");
    // And the Overview points at it.
    await page.getByRole("tree", { name: "Workspace sections" }).getByRole("button", { name: "Overview" }).click();
    await page.getByText("75/100").first().waitFor();
    expect(pageErrors).toEqual([]);
    expect(cspViolations).toEqual([]);
  });
});
