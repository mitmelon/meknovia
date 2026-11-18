import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createServer } from "../../src/server/mcp/index.js";

async function connected(): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([createServer().connect(a), client.connect(b)]);
  return client;
}
const body = (r: Awaited<ReturnType<Client["callTool"]>>) => JSON.parse((r.content as { text: string }[])[0]!.text);

const circuit = JSON.stringify({
  format: "meknovia.circuit/1", board: "arduino-uno",
  components: [
    { id: "uno", type: "arduino-uno", label: "Arduino Uno", pins: [{ id: "D13", name: "D13" }, { id: "GND", name: "GND" }] },
    { id: "led1", type: "led", label: "LED", pins: [{ id: "A", name: "A" }, { id: "K", name: "K" }] },
  ],
  nets: [
    { id: "n1", name: "D13", kind: "signal", mcuPin: "D13", connections: [{ component: "uno", pin: "D13" }, { component: "led1", pin: "A" }] },
    { id: "n2", name: "GND", kind: "ground", connections: [{ component: "led1", pin: "K" }, { component: "uno", pin: "GND" }] },
  ],
});

describe("MCP server", () => {
  it("lists its tools, all read-only", async () => {
    const c = await connected();
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["check_circuit", "compile_flowcharts", "hardware_support", "list_parts", "validate_plugin", "validate_project_file", "wiring_steps"]);
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("checks circuits and gives wiring steps with the app's own rules", async () => {
    const c = await connected();
    const r = body(await c.callTool({ name: "check_circuit", arguments: { circuit } }));
    expect(r.issues.map((i: { id: string }) => i.id)).toContain("led-r:led1");
    const steps = body(await c.callTool({ name: "wiring_steps", arguments: { circuit, componentId: "led1" } }));
    expect(steps[0].text).toBe("Connect K to Arduino Uno pin GND.");
    const missing = await c.callTool({ name: "wiring_steps", arguments: { circuit, componentId: "ghost" } });
    expect(missing.isError).toBe(true);
  });

  it("validates project files exactly like a save", async () => {
    const c = await connected();
    expect((await c.callTool({ name: "validate_project_file", arguments: { path: "hardware/circuit.json", content: circuit } })).isError).toBeFalsy();
    const bad = await c.callTool({ name: "validate_project_file", arguments: { path: "hardware/circuit.json", content: "{\"format\":\"nope\"}" } });
    expect(bad.isError).toBe(true);
    expect(body(bad).error).toContain("doesn't match its format");
    expect((await c.callTool({ name: "validate_project_file", arguments: { path: "notes/todo.md", content: "anything" } })).isError).toBeFalsy();
  });

  it("compiles flowcharts and reports refusals", async () => {
    const c = await connected();
    const chart = { format: "meknovia.flow/1", name: "main", trigger: "loop", nodes: [{ id: "start", kind: "start" }, { id: "w", kind: "wait", ms: 10 }], edges: [{ id: "e", from: "start", to: "w" }] };
    const ok = body(await c.callTool({ name: "compile_flowcharts", arguments: { charts: [JSON.stringify(chart)] } }));
    expect(ok.code).toContain("delay(10);");
    const bad = await c.callTool({ name: "compile_flowcharts", arguments: { charts: [JSON.stringify({ ...chart, nodes: [...chart.nodes, { id: "x", kind: "call", chart: "nope" }] })] } });
    expect(bad.isError).toBe(true);
  });

  it("validates plugins like Settings → Plugins does, with warnings the schema can't catch", async () => {
    const c = await connected();
    const { readFileSync } = await import("node:fs");
    const good = body(await c.callTool({ name: "validate_plugin", arguments: { plugin: readFileSync("examples/plugins/acme.sensor-pack.json", "utf8") } }));
    expect(good).toMatchObject({ ok: true, id: "acme.sensor-pack", parts: ["soil-moisture", "tmp36"] });
    expect(good.warnings.every((w: string) => /datasheet/.test(w))).toBe(true); // the example's modules have no datasheet links
    const bme = body(await c.callTool({ name: "validate_plugin", arguments: { plugin: readFileSync("examples/plugins/demo.bme280-pack.json", "utf8") } }));
    expect(bme).toMatchObject({ ok: true, parts: ["demo-bme280-breakout"], warnings: [] });
    const clash = body(await c.callTool({ name: "validate_plugin", arguments: { plugin: JSON.stringify({ format: "meknovia.plugin/1", id: "me.pack", name: "Pack", version: "1.0.0", provides: { parts: [{ type: "led", label: "My LED", category: "module", pins: [{ id: "S", name: "S" }] }] } }) } }));
    expect(clash.warnings.join(" ")).toMatch(/built-in part/);
    expect(clash.warnings.join(" ")).toMatch(/supply/);
    expect(clash.warnings.join(" ")).toMatch(/license/);
    const bad = await c.callTool({ name: "validate_plugin", arguments: { plugin: JSON.stringify({ format: "meknovia.plugin/1", id: "x", name: "X", version: "1", entry: "x.js" }) } });
    expect(bad.isError).toBe(true);
    expect(body(bad).error).toMatch(/would refuse/);
  });

  it("reports hardware support without guessing", async () => {
    const c = await connected();
    const uno = body(await c.callTool({ name: "hardware_support", arguments: { mcu: "ATmega328P", artifactName: "fw.hex" } }));
    expect(uno.browserUpload.protocols).toEqual(["stk500v1"]);
    expect(uno.emulator.engine).toBe("avr8js");
    const z80 = body(await c.callTool({ name: "hardware_support", arguments: { mcu: "Z80" } }));
    expect(z80.browserUpload).toBeNull();
  });

  it("runs as a stdio process (how Kiro starts it)", async () => {
    const transport = new StdioClientTransport({ command: "./node_modules/.bin/tsx", args: ["src/server/mcp/index.ts"], stderr: "pipe" });
    const client = new Client({ name: "stdio-test", version: "1" });
    await client.connect(transport);
    const { tools } = await client.listTools();
    expect(tools.length).toBe(7);
    await client.close();
  }, 30_000);
});
