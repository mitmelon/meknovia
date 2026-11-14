import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { drag, fileContent, startE2E, type E2E, type Member } from "./harness.js";

/** Build a circuit by adding parts and dragging wires between pins; plugins add parts. */
let e: E2E;
let me: Member;
let projectId = "";
const page = () => me.page;
const pin = (node: string, id: string) => page().locator(`.react-flow__handle[data-nodeid="${node}"][data-handleid="${id}"]`);
const wire = (from: [string, string], to: [string, string]) => drag(page(), pin(...from), pin(...to));
const openCircuit = async () => {
  await page().goto(`${e.base}/app/projects/${projectId}`);
  await page().getByRole("tree", { name: "Project files" }).getByRole("button", { name: "circuit.json" }).click();
  await page().locator(".react-flow").waitFor();
};

beforeAll(async () => {
  e = await startE2E();
  me = await e.member("Circuit Builder");
  projectId = (await me.call<{ id: string }>("POST", "/projects", { title: "Blink", description: "Wire an LED.", type: "invention" })).data.id;
  const circuit = {
    format: "meknovia.circuit/1",
    board: "arduino-uno",
    components: [
      { id: "uno", type: "arduino-uno", label: "Arduino Uno", pins: ["D13", "D2", "5V", "GND"].map((n) => ({ id: n, name: n })), props: {}, position: { x: 0, y: 0 } },
      { id: "r1", type: "resistor", label: "Resistor", pins: [{ id: "A", name: "A" }, { id: "B", name: "B" }], props: {}, position: { x: 0, y: 320 } },
    ],
    nets: [],
    notes: "",
  };
  await me.call("POST", `/projects/${projectId}/files`, { path: "hardware/circuit.json", content: JSON.stringify(circuit) });
});
afterAll(async () => e?.stop());
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") await e.shot(page(), "FAILED-circuit").catch(() => undefined);
});

describe("circuit builder", () => {
  it("adds an LED, wires it, sees a rule warning, fixes it, saves", async () => {
    await openCircuit();
    await page().getByRole("button", { name: "Add part" }).click();
    await pin("led1", "A").waitFor();

    await wire(["uno", "D13"], ["led1", "A"]);
    await wire(["led1", "K"], ["uno", "GND"]);
    const checks = page().getByRole("complementary", { name: "Circuit checks" });
    await checks.getByText(/no series resistor/).waitFor();
    await page().waitForFunction(() => document.querySelectorAll(".react-flow__edge").length === 2);
    await e.shot(page(), "circuit-builder-warning");

    // Throw the draft away (nothing was saved), add the LED again and wire the resistor in series.
    await page().getByRole("button", { name: "Discard" }).click();
    await pin("led1", "A").waitFor({ state: "detached" });
    await page().getByRole("button", { name: "Add part" }).click();
    await pin("led1", "A").waitFor();
    await wire(["uno", "D13"], ["r1", "A"]);
    await wire(["r1", "B"], ["led1", "A"]);
    await wire(["led1", "K"], ["uno", "GND"]);
    await page().waitForFunction(() => document.querySelectorAll(".react-flow__edge").length === 3);
    await checks.getByText("No problems found by these rules.").waitFor();
    await e.shot(page(), "circuit-builder-fixed");

    await page().getByRole("button", { name: "Save", exact: true }).click();
    await page().getByRole("button", { name: "Saved" }).waitFor();
    const saved = JSON.parse((await fileContent(me, projectId, "hardware/circuit.json"))!) as { components: { id: string }[]; nets: { mcuPin: string | null; connections: { component: string; pin: string }[] }[] };
    expect(saved.components.map((c) => c.id)).toContain("led1");
    const drive = saved.nets.find((n) => n.mcuPin === "D13")!;
    expect(drive.connections.map((c) => `${c.component}.${c.pin}`).sort()).toEqual(["r1.A", "uno.D13"]);
    expect(saved.nets).toHaveLength(3);
    expect(e.pageErrors).toEqual([]);
  });

  it("a plugin installed in Settings adds its part to the circuit builder, labelled with its source", async () => {
    await page().goto(`${e.base}/app/settings/plugins`);
    await page().getByLabel("Choose a plugin file").setInputFiles({ name: "acme.sensor-pack.json", mimeType: "application/json", buffer: readFileSync("examples/plugins/acme.sensor-pack.json") });
    await page().getByText("Acme sensor pack").waitFor();
    await page().getByText("Adds 2 part(s) and 1 chip profile(s).").waitFor();
    await e.shot(page(), "settings-plugins");
    // A file that is not a plugin is refused with a message.
    await page().getByLabel("Choose a plugin file").setInputFiles({ name: "evil.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "meknovia.plugin/1", id: "evil.code", name: "Evil", version: "1.0.0", entry: "x.js" })) });
    await page().getByText(/not a valid MEKNOVIA plugin/).waitFor();

    await openCircuit();
    await page().getByLabel("Part to add").selectOption({ label: "Soil moisture probe (Acme sensor pack)" });
    await page().getByRole("button", { name: "Add part" }).click();
    await pin("soil-moisture1", "AOUT").waitFor();

    // Turning the plugin off removes its parts from the list.
    await page().goto(`${e.base}/app/settings/plugins`);
    await page().getByRole("switch", { name: "Use Acme sensor pack" }).click();
    await page().getByText("Off", { exact: true }).waitFor();
    await openCircuit();
    expect(await page().getByLabel("Part to add").locator("option", { hasText: "Soil moisture" }).count()).toBe(0);
    expect(e.pageErrors).toEqual([]);
  });

  it("the Components page checks chips, lists parts and is honest without a supplier key; Library goes to Discover", async () => {
    await page().goto(`${e.base}/app/components`);
    await page().getByLabel("Chip name").fill("ATmega328P");
    const support = page().getByLabel("Chip support");
    await support.getByText(/using stk500v1/).waitFor();
    await support.getByText(/avr8js|ATmega328P-family emulation/i).waitFor();
    await page().getByLabel("Chip name").fill("Z80");
    await support.getByText("Not for this chip.", { exact: false }).waitFor();
    await page().getByText("Light sensor (LDR)").waitFor();
    await page().getByPlaceholder(/Part number or description/).fill("LM7805");
    await page().getByRole("button", { name: "Search Mouser" }).click();
    await page().getByRole("alert").getByText(/No parts supplier is set up/).waitFor();
    await e.shot(page(), "components");
    await page().goto(`${e.base}/app/library`);
    await page().waitForURL(/\/app\/discover$/);
    expect(e.pageErrors).toEqual([]);
  });
});

