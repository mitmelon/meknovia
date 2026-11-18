/**
 * MEKNOVIA engineering tools over MCP (stdio).
 *
 *   npm run mcp
 *
 * Exposes the same pure functions the app uses (circuit checks, wiring steps,
 * flowchart compiler, file-format validation, flash targets, emulators) so an
 * AI agent, such as a Kiro custom agent, checks its work with the app's own
 * rules instead of guessing. It reads only what it is given: no database, no
 * network, no files, no keys. stdout carries the protocol; logs go to stderr.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  checkCircuit,
  checkFileContent,
  checkPlugin,
  circuitSchema,
  compileFlow,
  connectionSteps,
  emulatorFor,
  flashTargetFor,
  flowChartSchema,
  partCatalog,
  type FlowChart,
} from "@meknovia/shared";

const VERSION = "0.1.0";
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });
const failure = (message: string, details?: unknown) => ({ ...text({ error: message, ...(details ? { details } : {}) }), isError: true });

/** Parse JSON text, or say why not. */
function parseJson(label: string, raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch (e) {
    return { ok: false, error: `${label} is not valid JSON: ${(e as Error).message}` };
  }
}

export function createServer(): McpServer {
  const server = new McpServer({ name: "meknovia", version: VERSION });

  server.registerTool(
    "validate_project_file",
    {
      title: "Validate a project file",
      description: "Check a MEKNOVIA project file (hardware/circuit.json, cad/assembly.json, bom/price-list.json, firmware/build.json, build/plan.json, software/charts/*.json, hardware/modules.json, review/feedback.json) against the schema the app enforces on save. Other paths are free-form and always pass.",
      inputSchema: { path: z.string().min(1).max(200), content: z.string().max(512 * 1024) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ path, content }) => {
      const problem = checkFileContent(path, content);
      return problem ? failure(problem.message, problem.details) : text({ ok: true, path });
    },
  );

  server.registerTool(
    "check_circuit",
    {
      title: "Check a circuit's wiring",
      description: "Run MEKNOVIA's wiring rules on a meknovia.circuit/1 document: shorts, LEDs without a series resistor, unpowered modules, motors on board pins, dangling references. These are rules, not a simulation.",
      inputSchema: { circuit: z.string().describe("The circuit JSON text") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ circuit }) => {
      const j = parseJson("circuit", circuit);
      if (!j.ok) return failure(j.error);
      const c = circuitSchema.safeParse(j.value);
      if (!c.success) return failure("Not a valid meknovia.circuit/1 document", c.error.issues.slice(0, 10));
      return text({ issues: checkCircuit(c.data), note: "Wiring rules only. They do not prove the circuit works." });
    },
  );

  server.registerTool(
    "wiring_steps",
    {
      title: "Wiring steps for one part",
      description: "Plain-language steps to connect one part of a circuit, ground first, then power, then signals. The same steps the 3D view shows.",
      inputSchema: { circuit: z.string(), componentId: z.string().min(1).max(40) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ circuit, componentId }) => {
      const j = parseJson("circuit", circuit);
      if (!j.ok) return failure(j.error);
      const c = circuitSchema.safeParse(j.value);
      if (!c.success) return failure("Not a valid meknovia.circuit/1 document", c.error.issues.slice(0, 10));
      if (!c.data.components.some((x) => x.id === componentId)) return failure(`No part with id "${componentId}" in this circuit`);
      return text(connectionSteps(c.data, componentId));
    },
  );

  server.registerTool(
    "compile_flowcharts",
    {
      title: "Compile flowcharts to an Arduino sketch",
      description: "Compile meknovia.flow/1 charts (one per module) into one Arduino sketch, with the same structural checks as the Flowcharts panel. Does not run a C++ compiler.",
      inputSchema: { charts: z.array(z.string()).min(1).max(40).describe("Each chart's JSON text") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ charts }) => {
      const parsed: FlowChart[] = [];
      for (const [i, raw] of charts.entries()) {
        const j = parseJson(`chart ${i + 1}`, raw);
        if (!j.ok) return failure(j.error);
        const r = flowChartSchema.safeParse(j.value);
        if (!r.success) return failure(`Chart ${i + 1} is not a valid meknovia.flow/1 document`, r.error.issues.slice(0, 10));
        parsed.push(r.data);
      }
      const out = compileFlow(parsed);
      return out.ok ? text({ code: out.code, warnings: out.warnings }) : failure("The charts do not compile", out.errors);
    },
  );

  server.registerTool(
    "hardware_support",
    {
      title: "What MEKNOVIA can do for a chip",
      description: "For a microcontroller name (and optionally a firmware file name), report whether the browser can upload to it, with which protocols, and whether a built-in emulator can run it. Unknown chips are reported as unsupported, never guessed.",
      inputSchema: { mcu: z.string().min(1).max(60), artifactName: z.string().max(120).optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ mcu, artifactName }) => {
      const target = flashTargetFor(mcu);
      return text({
        mcu,
        browserUpload: target ? { name: target.name, protocols: target.protocols } : null,
        emulator: artifactName ? emulatorFor(mcu, artifactName) : "give artifactName (e.g. firmware.hex) to check",
        ...(target ? {} : { note: "The browser uploads to ATmega328P/168/88, ATmega2560, ATmega32U4, STM32 (UART bootloader), RP2040 and ESP32 families. Other chips need a manual upload." }),
      });
    },
  );

  server.registerTool(
    "validate_plugin",
    {
      title: "Validate a MEKNOVIA plugin",
      description: "Check a data plugin (meknovia.plugin/1 JSON: circuit parts and chip profiles) exactly as Settings → Plugins will on install, plus warnings the schema can't catch: parts that clash with built-in types, modules without supply/ground pins, chips without a datasheet link.",
      inputSchema: { plugin: z.string().max(512 * 1024).describe("The plugin JSON text") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ plugin }) => {
      const j = parseJson("plugin", plugin);
      if (!j.ok) return failure(j.error);
      const r = checkPlugin(j.value);
      if (!r.ok) return failure("Not a valid MEKNOVIA plugin; Settings → Plugins would refuse it", r.errors);
      return text({ ok: true, id: r.plugin.id, version: r.plugin.version, parts: r.plugin.provides.parts.map((p) => p.type), chips: r.plugin.provides.chips.map((c) => c.id), warnings: r.warnings });
    },
  );

  server.registerTool(
    "list_parts",
    {
      title: "Circuit builder parts",
      description: "The built-in circuit parts with their pin ids, to use in hardware/circuit.json.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => text(partCatalog()),
  );

  return server;
}

// Run as a process when started directly (tests import createServer instead).
if (import.meta.url === `file://${process.argv[1]}`) {
  const transport = new StdioServerTransport();
  createServer()
    .connect(transport)
    .then(() => console.error(`[meknovia-mcp] ready (v${VERSION})`))
    .catch((err) => {
      console.error("[meknovia-mcp] failed to start:", err);
      process.exit(1);
    });
}
