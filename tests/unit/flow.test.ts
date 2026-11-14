import fc from "fast-check";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cString, compileFlow, emptyFlowChart, flowChartSchema, isFlowPath, kindForPath, STRUCTURED_FILES, type FlowChart } from "../../src/shared/index.js";

const chain = (name: string, trigger: FlowChart["trigger"], nodes: object[], edges?: [string, string, string?][]): FlowChart => {
  const all = [{ id: "start", kind: "start" }, ...nodes] as FlowChart["nodes"];
  const ids = all.map((n) => n.id);
  return flowChartSchema.parse({
    format: "meknovia.flow/1", name, title: "", trigger, nodes: all,
    edges: (edges ?? ids.slice(1).map((id, i) => [ids[i]!, id] as [string, string])).map(([from, to, port], i) => ({ id: `e${i}`, from, to, ...(port ? { port } : {}) })),
  });
};

const blink = chain("blink", "loop", [
  { id: "on", kind: "set_pin", pin: "LED_BUILTIN", value: "HIGH" },
  { id: "w1", kind: "wait", ms: 500 },
  { id: "off", kind: "set_pin", pin: "LED_BUILTIN", value: "LOW" },
  { id: "w2", kind: "wait", ms: 500 },
]);

const STUB = `#pragma once
#include <stdint.h>
#define HIGH 1
#define LOW 0
#define INPUT 0
#define OUTPUT 1
#define LED_BUILTIN 13
#define A0 14
#define A1 15
void pinMode(int, int); void digitalWrite(int, int); int digitalRead(int); int analogRead(int);
void analogWrite(int, int); void delay(unsigned long);
struct SerialT { void begin(long); void print(const char*); void print(long); void println(const char*); void println(long); };
extern SerialT Serial;
void setup(); void loop();
`;

function gpp(code: string): { ok: boolean; out: string } | null {
  if (spawnSync("g++", ["--version"]).status !== 0) return null;
  const dir = mkdtempSync(join(tmpdir(), "flow-"));
  try {
    writeFileSync(join(dir, "Arduino.h"), STUB);
    writeFileSync(join(dir, "s.cpp"), `#include "Arduino.h"\n${code}`);
    const r = spawnSync("g++", ["-fsyntax-only", "-Wall", "-Werror", "-trigraphs", "-I", dir, join(dir, "s.cpp")], { encoding: "utf8" });
    return { ok: r.status === 0, out: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("flowchart schema", () => {
  it("is registered as a structured file under software/charts/", () => {
    expect(isFlowPath("software/charts/blink.json")).toBe(true);
    expect(isFlowPath("software/charts/Blink.json")).toBe(false);
    expect(isFlowPath("software/charts/../x.json")).toBe(false);
    expect(STRUCTURED_FILES.some((s) => s.match("software/charts/blink.json"))).toBe(true);
    expect(kindForPath("software/charts/blink.json")).toBe("config");
  });
  it("refuses anything that could smuggle code", () => {
    const bad = (node: object) => flowChartSchema.safeParse({ ...emptyFlowChart("x", "loop"), nodes: [{ id: "start", kind: "start" }, node] }).success;
    expect(bad({ id: "a", kind: "set_pin", pin: "13); system(", value: "HIGH" })).toBe(false);
    expect(bad({ id: "a", kind: "set_var", name: "x; evil()", value: 1 })).toBe(false);
    expect(bad({ id: "a", kind: "set_var", name: "x", value: 1.5 })).toBe(false);
    expect(bad({ id: "a", kind: "print", text: "line\nbreak" })).toBe(false);
    expect(bad({ id: "a", kind: "wait", ms: 1, extra: true })).toBe(false);
    expect(bad({ id: "a", kind: "raw_code", code: "x" })).toBe(false);
    expect(bad({ id: "a", kind: "wait", ms: 10 })).toBe(true);
  });
});

describe("compileFlow", () => {
  it("compiles a blink chart to a sketch that a C++ compiler accepts", () => {
    const r = compileFlow([blink]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.code).toContain("pinMode(LED_BUILTIN, OUTPUT);");
    expect(r.code).toContain("delay(500);");
    const c = gpp(r.code);
    if (c) expect(c.ok, c.out).toBe(true);
  });

  it("handles branches, variables, serial output and calls between charts", () => {
    const sensor = chain("check_light", "called", [
      { id: "r", kind: "read_pin", pin: "A0", mode: "analog", into: "light" },
      { id: "i", kind: "if", left: "light", op: "<", right: 300 },
      { id: "on", kind: "set_pin", pin: "9", value: "HIGH" },
      { id: "off", kind: "set_pin", pin: "9", value: "LOW" },
      { id: "p", kind: "print", text: "light is?", value: "light" },
    ], [["start", "r"], ["r", "i"], ["i", "on", "yes"], ["i", "off", "no"], ["on", "p"], ["off", "p"]]);
    const main = chain("main", "loop", [{ id: "c", kind: "call", chart: "check_light" }, { id: "w", kind: "wait", ms: 100 }]);
    const r = compileFlow([main, sensor]);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(r.code).toContain("if (v_light < 300) {");
    expect(r.code).toContain("} else {");
    expect(r.code).toContain('"light is\\? "');
    expect(r.code).toContain("Serial.begin(9600);");
    const c = gpp(r.code);
    if (c) expect(c.ok, c.out).toBe(true);
  });

  it("refuses broken charts with a reason", () => {
    const fail = (charts: FlowChart[]) => { const r = compileFlow(charts); return r.ok ? [] : r.errors; };
    expect(fail([])).toHaveLength(1);
    expect(fail([chain("a", "loop", [{ id: "c", kind: "call", chart: "nope" }])]).join()).toContain("does not exist");
    // a loop back to an earlier block
    const cyc = chain("a", "loop", [{ id: "w", kind: "wait", ms: 1 }, { id: "x", kind: "wait", ms: 1 }], [["start", "w"], ["w", "x"], ["x", "w"]]);
    expect(fail([cyc]).join()).toContain("loop back");
    // charts calling each other in a circle
    const a = chain("a", "loop", [{ id: "c", kind: "call", chart: "b" }]);
    const b = chain("b", "called", [{ id: "c", kind: "call", chart: "a" }]);
    expect(fail([a, b]).join()).toContain("in a circle");
    // a pin that is both input and output
    const io = chain("io", "loop", [{ id: "r", kind: "read_pin", pin: "2", mode: "digital", into: "v" }, { id: "w", kind: "set_pin", pin: "2", value: "HIGH" }]);
    expect(fail([io]).join()).toContain("both as an output and as an input");
    // two exits on one port, and an exit on a block that can't have it
    const two = chain("t", "loop", [{ id: "w", kind: "wait", ms: 1 }, { id: "x", kind: "wait", ms: 1 }], [["start", "w"], ["start", "x"]]);
    expect(fail([two]).join()).toContain("two connections");
    const wrongPort = chain("p", "loop", [{ id: "w", kind: "wait", ms: 1 }], [["start", "w", "yes"]]);
    expect(fail([wrongPort]).join()).toContain("cannot have");
  });

  it("warns about disconnected blocks and a missing loop", () => {
    const c = chain("only", "setup", [{ id: "w", kind: "wait", ms: 1 }], []);
    const r = compileFlow([c]);
    expect(r.ok && r.warnings.join()).toContain("never runs");
    expect(r.ok && r.warnings.join()).toContain("nothing will repeat");
  });
});

describe("flow properties", () => {
  const printable = fc.string({ unit: fc.integer({ min: 0x20, max: 0x7e }).map((n) => String.fromCharCode(n)), maxLength: 80 });
  const unescape = (lit: string) => lit.slice(1, -1).replace(/\\(.)/g, "$1");

  it("cString round-trips any printable text and never leaves a raw quote or backslash", () => {
    fc.assert(
      fc.property(printable, (t) => {
        const lit = cString(t);
        expect(unescape(lit)).toBe(t);
        const inner = lit.slice(1, -1).replace(/\\./g, "");
        expect(inner).not.toMatch(/["\\?]/);
      }),
    );
  });

  it("random valid straight-line charts always compile, and print text cannot break out of its string", () => {
    const node = fc.oneof(
      fc.record({ kind: fc.constant("set_pin" as const), pin: fc.constantFrom("2", "3", "13", "LED_BUILTIN"), value: fc.constantFrom("HIGH" as const, "LOW" as const) }),
      fc.record({ kind: fc.constant("wait" as const), ms: fc.nat(10000) }),
      fc.record({ kind: fc.constant("set_var" as const), name: fc.constantFrom("a", "b", "count"), value: fc.integer({ min: -1000, max: 1000 }) }),
      fc.record({ kind: fc.constant("print" as const), text: printable }),
    );
    fc.assert(
      fc.property(fc.array(node, { minLength: 1, maxLength: 12 }), (ns) => {
        const c = chain("main", "loop", ns.map((n, i) => ({ id: `n${i}`, ...n })));
        const r = compileFlow([c]);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        // Every Serial line is one well-formed statement.
        for (const line of r.code.split("\n").filter((l) => l.includes("Serial.println(\""))) expect(line).toMatch(/^\s*Serial\.println\("([^"\\\n]|\\.)*"\);$/);
      }),
      { numRuns: 100 },
    );
  });

  it("generated code for tricky text still compiles", () => {
    const c = chain("main", "loop", [{ id: "p", kind: "print", text: '"; system("x"); // ??= \\' }]);
    const r = compileFlow([c]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const g = gpp(r.code);
    if (g) expect(g.ok, g.out).toBe(true);
  });
});

describe("stepping through charts", () => {
  it("runs setup once, then loops; calls return to the caller; branches follow the input", async () => {
    const { createFlowRunner } = await import("../../src/shared/index.js");
    const init = chain("init", "setup", [{ id: "p", kind: "print", text: "ready" }]);
    const sensor = chain("check_light", "called", [
      { id: "r", kind: "read_pin", pin: "A0", mode: "analog", into: "light" },
      { id: "i", kind: "if", left: "light", op: "<", right: 300 },
      { id: "on", kind: "set_pin", pin: "9", value: "HIGH" },
      { id: "off", kind: "set_pin", pin: "9", value: "LOW" },
    ], [["start", "r"], ["r", "i"], ["i", "on", "yes"], ["i", "off", "no"]]);
    const main = chain("main", "loop", [{ id: "c", kind: "call", chart: "check_light" }, { id: "w", kind: "wait", ms: 100 }, { id: "n", kind: "change_var", name: "count", by: 1 }]);
    const dark = createFlowRunner([main, sensor, init], { A0: 120 });
    expect(dark.ok).toBe(true);
    if (!dark.ok) return;
    const visited: string[] = [];
    for (let i = 0; i < 12; i++) visited.push(`${dark.runner.step()!.chart}.${dark.runner.state().at?.node ?? ""}`);
    const st = dark.runner.state();
    expect(st.serial).toEqual(["ready"]);
    expect(st.pins["9"]).toBe(1);
    expect(st.vars).toMatchObject({ light: 120 });
    expect(st.timeMs).toBe(100);
    expect(st.phase).toBe("loop");
    const bright = createFlowRunner([main, sensor, init], { A0: 800 });
    if (!bright.ok) return;
    for (let i = 0; i < 12; i++) bright.runner.step();
    expect(bright.runner.state().pins["9"]).toBe(0);
  });

  it("refuses charts that don't compile, and stops when nothing loops", async () => {
    const { createFlowRunner } = await import("../../src/shared/index.js");
    expect(createFlowRunner([chain("a", "loop", [{ id: "c", kind: "call", chart: "nope" }])]).ok).toBe(false);
    const once = createFlowRunner([chain("only", "setup", [{ id: "p", kind: "print", text: "hi" }])]);
    if (!once.ok) return;
    once.runner.step(); once.runner.step();
    expect(once.runner.step()).toBeNull();
    expect(once.runner.state().serial).toEqual(["hi"]);
  });

  it("property: a random straight-line loop chart does the same thing on every pass", async () => {
    const { createFlowRunner } = await import("../../src/shared/index.js");
    const node = fc.oneof(
      fc.record({ kind: fc.constant("set_pin" as const), pin: fc.constantFrom("2", "13"), value: fc.constantFrom("HIGH" as const, "LOW" as const) }),
      fc.record({ kind: fc.constant("wait" as const), ms: fc.nat(1000) }),
      fc.record({ kind: fc.constant("set_var" as const), name: fc.constantFrom("a", "b"), value: fc.integer({ min: -50, max: 50 }) }),
      fc.record({ kind: fc.constant("print" as const), text: fc.constantFrom("x", "y") }),
    );
    fc.assert(
      fc.property(fc.array(node, { minLength: 1, maxLength: 10 }), (ns) => {
        const r = createFlowRunner([chain("main", "loop", ns.map((n, i) => ({ id: `n${i}`, ...n })))]);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const pass = ns.length + 1; // start block + blocks
        for (let i = 0; i < pass; i++) r.runner.step();
        const a = r.runner.state();
        for (let i = 0; i < pass; i++) r.runner.step();
        const b = r.runner.state();
        expect(b.pins).toEqual(a.pins);
        expect(b.vars).toEqual(a.vars);
        expect(b.timeMs).toBe(a.timeMs * 2);
        expect(b.serial.length).toBe(Math.min(200, a.serial.length * 2));
      }),
      { numRuns: 200 },
    );
  });
});
