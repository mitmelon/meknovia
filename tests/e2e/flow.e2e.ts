import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { drag, fileContent, startE2E, type E2E, type Member } from "./harness.js";

/** Build a flowchart by clicking and dragging, compile it, use it as the firmware. */
let e: E2E;
let me: Member;
let projectId = "";
const page = () => me.page;
const nodeIds = async () => page().locator(".react-flow__node").evaluateAll((els) => els.map((el) => el.getAttribute("data-id")!));

beforeAll(async () => {
  e = await startE2E();
  me = await e.member("Flow Builder", { width: 1600, height: 1000 });
  projectId = (await me.call<{ id: string }>("POST", "/projects", { title: "Blinker", description: "Blink with flowcharts.", type: "invention" })).data.id;
  await me.call("POST", `/projects/${projectId}/files`, { path: "firmware/main/main.ino", content: "void setup() {}\nvoid loop() {}\n" });
});
afterAll(async () => e?.stop());
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") await e.shot(page(), "FAILED-flow").catch(() => undefined);
});

describe("flowcharts", () => {
  it("builds a blink chart, compiles it and uses it as the firmware", async () => {
    await page().goto(`${e.base}/app/projects/${projectId}`);
    await page().getByRole("tree", { name: "Workspace sections" }).getByText("Flowcharts", { exact: true }).click();
    await page().getByLabel("New chart name").fill("blink_led");
    await page().getByRole("button", { name: "New chart" }).click();
    await page().getByRole("button", { name: "Set pin", exact: true }).waitFor();

    await page().getByRole("button", { name: "Set pin", exact: true }).click();
    await page().getByRole("button", { name: "Wait", exact: true }).click();
    await page().waitForFunction(() => document.querySelectorAll(".react-flow__node").length === 3);
    const [start, setPin, wait] = await nodeIds();
    const out = (id: string) => page().locator(`.react-flow__handle.source[data-nodeid="${id}"]`);
    const into = (id: string) => page().locator(`.react-flow__handle.target[data-nodeid="${id}"]`);
    await drag(page(), out(start!), into(setPin!));
    await drag(page(), out(setPin!), into(wait!));
    await page().waitForFunction(() => document.querySelectorAll(".react-flow__edge").length === 2);

    const code = page().getByLabel("Generated sketch");
    await code.waitFor();
    await expect.poll(async () => await code.textContent()).toContain("digitalWrite(13, HIGH);");
    await expect.poll(async () => await code.textContent()).toContain("delay(500);");

    // Change the pin through the form.
    await page().locator(`.react-flow__node[data-id="${setPin}"]`).click();
    await page().getByLabel("Pin", { exact: true }).fill("8");
    await expect.poll(async () => await code.textContent()).toContain("digitalWrite(8, HIGH);");
    await e.shot(page(), "flowchart");

    // An invalid pin is refused: the block turns red and Save stays disabled.
    await page().getByLabel("Pin", { exact: true }).fill("13); evil(");
    await page().getByText("Fix the red blocks before saving.").waitFor();
    expect(await page().getByRole("button", { name: "Save", exact: true }).isDisabled()).toBe(true);
    await page().getByLabel("Pin", { exact: true }).fill("8");

    await page().getByRole("button", { name: "Save", exact: true }).click();
    await page().getByRole("button", { name: "Saved" }).waitFor();
    // Step through: start, then set pin 8 HIGH, then the wait.
    const stepper = page().getByLabel("Step through");
    await stepper.getByRole("button", { name: "Step", exact: true }).click();
    await stepper.getByRole("button", { name: "Step", exact: true }).click();
    await expect.poll(async () => await stepper.getByLabel("Program state").textContent()).toContain("8=1");
    await stepper.getByRole("button", { name: "Step", exact: true }).click();
    await expect.poll(async () => await stepper.getByLabel("Program state").textContent()).toContain("500 ms waited");
    await e.shot(page(), "flowchart-stepping");
    page().once("dialog", (d) => void d.accept());
    await page().getByRole("button", { name: "Use as main firmware" }).click();
    await expect.poll(() => fileContent(me, projectId, "firmware/main/main.ino")).toContain("digitalWrite(8, HIGH);");
    expect(e.pageErrors).toEqual([]);
  });

  it("the server refuses an invalid chart file", async () => {
    const res = await me.call("POST", `/projects/${projectId}/files`, { path: "software/charts/bad.json", content: JSON.stringify({ format: "meknovia.flow/1", name: "bad", trigger: "loop", nodes: [{ id: "a", kind: "set_pin", pin: "13); x(", value: "HIGH" }], edges: [] }) });
    expect(res.status).toBe(400);
  });
});
