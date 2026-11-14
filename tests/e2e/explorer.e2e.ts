import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { fileContent, solidPng, startE2E, uploadAsset, type E2E, type Member } from "./harness.js";

/** Mark modules on a board photo, save, review an agent proposal. */
let e: E2E;
let me: Member;
let projectId = "";
let assetId = "";
const page = () => me.page;
const openExplorer = () => page().getByRole("tree", { name: "Workspace sections" }).getByText("Module explorer", { exact: true }).click();

beforeAll(async () => {
  e = await startE2E();
  me = await e.member("Explorer", { width: 1600, height: 1000 });
  projectId = (await me.call<{ id: string }>("POST", "/projects", { title: "Old radio board", description: "Find out what is on it.", type: "restoration" })).data.id;
  expect(await uploadAsset(e, me, projectId, "board.png", solidPng(480, 300), "image/png")).toBe(201);
  assetId = (await me.call<{ id: string }[]>("GET", `/projects/${projectId}/assets`)).data[0]!.id;
});
afterAll(async () => e?.stop());
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") await e.shot(page(), "FAILED-explorer").catch(() => undefined);
});

describe("module explorer", () => {
  it("adds a module, marks it on the photo, saves it", async () => {
    await page().goto(`${e.base}/app/projects/${projectId}`);
    await openExplorer();
    await page().getByText("No modules yet").waitFor();
    await page().getByRole("button", { name: "Add a module" }).click();
    const panel = page().getByRole("complementary", { name: "Modules" });
    await panel.getByText("Name", { exact: true }).locator("..").locator("input").fill("Power input");
    await panel.getByText("What it does").locator("..").locator("textarea").fill("Brings power in and steadies it.");
    await page().getByRole("button", { name: "Mark where it is" }).click();
    const img = page().getByAltText("Board");
    await img.waitFor();
    const b = (await img.boundingBox())!;
    await page().mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.2);
    await page().mouse.down();
    await page().mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.5, { steps: 6 });
    await page().mouse.up();
    await page().getByRole("button", { name: "Module Power input" }).waitFor();
    await page().getByRole("button", { name: "Save", exact: true }).click();
    await page().getByRole("button", { name: "Saved" }).waitFor();
    const saved = JSON.parse((await fileContent(me, projectId, "hardware/modules.json"))!);
    expect(saved.source).toBe("user");
    expect(saved.modules[0]).toMatchObject({ name: "Power input", evidence: "assumed", status: "unknown", region: { asset: assetId } });
    expect(saved.modules[0].region.x).toBeCloseTo(0.1, 1);
    expect(saved.modules[0].region.w).toBeCloseTo(0.3, 1);
  });

  it("without an AI provider, asking the agent says so", async () => {
    await page().getByRole("button", { name: "Ask the agent to split this board" }).click();
    await page().getByRole("alert").getByText(/No AI provider/).waitFor();
  });

  it("an agent proposal changes nothing until it is accepted", async () => {
    const proposal = {
      format: "meknovia.modules/1", board: "Old radio", source: "agent",
      modules: [{ id: "tuner", name: "Tuner", role: "input", explanation: "Picks the station.", hint: "Look for the variable capacitor.", parts: [], evidence: "photo", status: "unknown", notes: "", region: { asset: assetId, x: 0.5, y: 0.1, w: 0.2, h: 0.3 } }],
      connections: [], facts: [{ label: "Clock", value: "none seen", evidence: "assumed" }],
    };
    expect((await me.call("POST", `/projects/${projectId}/files`, { path: "hardware/modules.proposal.json", content: JSON.stringify(proposal) })).status).toBe(201);
    await page().reload();
    await openExplorer();
    const banner = page().getByLabel("Agent proposal");
    await banner.getByText("The agent proposed 1 module(s)").waitFor();
    await e.shot(page(), "module-explorer-proposal");
    expect(JSON.parse((await fileContent(me, projectId, "hardware/modules.json"))!).modules.map((m: { id: string }) => m.id)).toEqual(["module"]);
    page().once("dialog", (d) => void d.accept());
    await banner.getByRole("button", { name: "Accept" }).click();
    await page().getByLabel("Agent proposal").waitFor({ state: "detached" });
    await expect.poll(async () => JSON.parse((await fileContent(me, projectId, "hardware/modules.json"))!).modules.map((m: { id: string }) => m.id)).toEqual(["tuner"]);
    expect(await fileContent(me, projectId, "hardware/modules.proposal.json")).toBeNull();
    await e.shot(page(), "module-explorer");
  });

  it("a problem reported with a device log shows the failure messages and points at a module the user can mark", async () => {
    const list = (await me.call<{ id: string; path: string; revision: number }[]>("GET", `/projects/${projectId}/files`)).data;
    const f = list.find((x) => x.path === "hardware/modules.json")!;
    const model = { format: "meknovia.modules/1", board: "Old radio", source: "user", modules: [{ id: "psu", name: "Power supply", role: "power", evidence: "photo", status: "unknown" }] };
    expect((await me.call("PUT", `/projects/${projectId}/files/${f.id}`, { content: JSON.stringify(model), baseRevision: f.revision })).status).toBe(200);
    const log = "rst:0xc (SW_CPU_RESET)\nBrownout detector was triggered\nrst:0xc (SW_CPU_RESET)\n";
    expect((await me.call("POST", `/projects/${projectId}/troubleshooting`, { stage: "testing", description: "Resets when the speaker plays", deviceLog: log })).status).toBe(201);
    await page().goto(`${e.base}/app/projects/${projectId}`);
    await page().getByRole("tree", { name: "Workspace sections" }).getByText("Troubleshooting", { exact: true }).click();
    const found = page().getByLabel("Found in the device log");
    await found.getByText("Brownout reset").waitFor();
    await found.getByText("Brownout detector was triggered").waitFor();
    const where = page().getByLabel("Where to look");
    await where.getByText("Power supply").waitFor();
    await e.shot(page(), "troubleshooting-device-log");
    await where.getByRole("button", { name: "Mark suspect" }).click();
    await where.getByText("suspect", { exact: true }).waitFor();
    expect(JSON.parse((await fileContent(me, projectId, "hardware/modules.json"))!).modules[0].status).toBe("suspect");
    expect(e.pageErrors).toEqual([]);
  });
});

