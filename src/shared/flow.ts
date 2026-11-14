import type { FlowChart, FlowNode } from "./schemas/flow.js";

/**
 * Compile flowcharts to an Arduino sketch.
 *
 * Every parameter was validated by the schema (identifiers, pins, integers,
 * printable text), and the only free text, `print`, is escaped. No chart
 * content is ever emitted as raw code.
 */
export type FlowCompileResult = { ok: true; code: string; warnings: string[] } | { ok: false; errors: string[] };

const MAX_EMITTED_PER_CHART = 600;

/** Escape text for a C string literal. */
export function cString(text: string): string {
  let out = "";
  for (const ch of text) {
    if (ch === "\\" || ch === '"') out += `\\${ch}`;
    else if (ch === "?") out += "\\?"; // no trigraphs
    else out += ch;
  }
  return `"${out}"`;
}

type Ctx = { pinsOut: Set<string>; pinsIn: Set<string>; vars: Set<string>; prints: boolean };

export function compileFlow(charts: readonly FlowChart[]): FlowCompileResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (charts.length === 0) return { ok: false, errors: ["There are no flowcharts to compile."] };

  const byName = new Map<string, FlowChart>();
  for (const c of charts) {
    if (byName.has(c.name)) errors.push(`Two charts are named "${c.name}".`);
    byName.set(c.name, c);
  }

  // Structure checks per chart.
  for (const c of charts) {
    const where = `Chart "${c.name}"`;
    const ids = new Set<string>();
    for (const n of c.nodes) {
      if (ids.has(n.id)) errors.push(`${where}: block id "${n.id}" is used twice.`);
      ids.add(n.id);
    }
    const starts = c.nodes.filter((n) => n.kind === "start");
    if (starts.length !== 1) errors.push(`${where}: needs exactly one Start block (found ${starts.length}).`);
    const seenPort = new Set<string>();
    for (const e of c.edges) {
      const from = c.nodes.find((n) => n.id === e.from);
      if (!from || !ids.has(e.to)) {
        errors.push(`${where}: a connection points to a block that does not exist.`);
        continue;
      }
      if (e.to === starts[0]?.id) errors.push(`${where}: nothing can lead back into Start.`);
      const allowed = from.kind === "if" ? ["yes", "no"] : ["next"];
      if (!allowed.includes(e.port)) errors.push(`${where}: block "${e.from}" (${from.kind}) cannot have a "${e.port}" exit.`);
      const key = `${e.from}:${e.port}`;
      if (seenPort.has(key)) errors.push(`${where}: block "${e.from}" has two connections on its "${e.port}" exit.`);
      seenPort.add(key);
    }
    for (const n of c.nodes)
      if (n.kind === "call" && !byName.has(n.chart)) errors.push(`${where}: block "${n.id}" calls "${n.chart}", which does not exist.`);
  }
  if (errors.length) return { ok: false, errors };

  // Cycles inside a chart (a flowchart here is a one-way path; repeating is done by the loop trigger).
  for (const c of charts) {
    const next = (id: string) => c.edges.filter((e) => e.from === id).map((e) => e.to);
    const state = new Map<string, 1 | 2>();
    const visit = (id: string): boolean => {
      if (state.get(id) === 2) return false;
      if (state.get(id) === 1) return true;
      state.set(id, 1);
      for (const t of next(id)) if (visit(t)) return true;
      state.set(id, 2);
      return false;
    };
    const start = c.nodes.find((n) => n.kind === "start");
    if (start && visit(start.id)) errors.push(`Chart "${c.name}": the blocks loop back on themselves. Use the "loop" trigger to repeat a chart.`);
    const reached = new Set<string>();
    const walk = (id: string) => { if (!reached.has(id)) { reached.add(id); next(id).forEach(walk); } };
    if (start) walk(start.id);
    for (const n of c.nodes) if (!reached.has(n.id)) warnings.push(`Chart "${c.name}": block "${n.id}" is not connected to Start, so it never runs.`);
  }
  // Cycles between charts.
  const calls = (c: FlowChart) => c.nodes.flatMap((n) => (n.kind === "call" ? [n.chart] : []));
  const cstate = new Map<string, 1 | 2>();
  const cvisit = (name: string, path: string[]): boolean => {
    if (cstate.get(name) === 2) return false;
    if (cstate.get(name) === 1) { errors.push(`Charts call each other in a circle: ${[...path, name].join(" → ")}.`); return true; }
    cstate.set(name, 1);
    for (const t of calls(byName.get(name)!)) if (cvisit(t, [...path, name])) return true;
    cstate.set(name, 2);
    return false;
  };
  for (const c of charts) if (cvisit(c.name, [])) break;
  if (errors.length) return { ok: false, errors };

  const ctx: Ctx = { pinsOut: new Set(), pinsIn: new Set(), vars: new Set(), prints: false };
  const functions: string[] = [];
  for (const c of [...charts].sort((a, b) => a.name.localeCompare(b.name))) {
    const lines: string[] = [];
    let budget = MAX_EMITTED_PER_CHART;
    const emit = (id: string, indent: string): void => {
      const n = c.nodes.find((x) => x.id === id)!;
      if (--budget < 0) return;
      const nextOf = (port: "next" | "yes" | "no") => c.edges.find((e) => e.from === id && e.port === port)?.to;
      const line = (s: string) => lines.push(indent + s);
      switch (n.kind) {
        case "start": break;
        case "set_pin": ctx.pinsOut.add(n.pin); line(`digitalWrite(${n.pin}, ${n.value});`); break;
        case "pwm": ctx.pinsOut.add(n.pin); line(`analogWrite(${n.pin}, ${n.value});`); break;
        case "wait": line(`delay(${n.ms});`); break;
        case "read_pin":
          ctx.vars.add(n.into);
          if (n.mode === "digital") ctx.pinsIn.add(n.pin);
          line(`v_${n.into} = ${n.mode === "digital" ? "digitalRead" : "analogRead"}(${n.pin});`);
          break;
        case "set_var": ctx.vars.add(n.name); line(`v_${n.name} = ${n.value};`); break;
        case "change_var": ctx.vars.add(n.name); line(`v_${n.name} += ${n.by};`); break;
        case "print":
          ctx.prints = true;
          if (n.value) { ctx.vars.add(n.value); line(`Serial.print(${cString(n.text + " ")}); Serial.println(v_${n.value});`); }
          else line(`Serial.println(${cString(n.text)});`);
          break;
        case "call": line(`flow_${n.chart}();`); break;
        case "if": {
          ctx.vars.add(n.left);
          line(`if (v_${n.left} ${n.op} ${n.right}) {`);
          const y = nextOf("yes");
          if (y) emit(y, indent + "  ");
          const no = nextOf("no");
          if (no) { line("} else {"); emit(no, indent + "  "); }
          line("}");
          return; // an if ends the path: both branches are emitted inside it
        }
      }
      const nx = nextOf("next");
      if (nx) emit(nx, indent);
    };
    const start = c.nodes.find((n) => n.kind === "start") as FlowNode;
    emit(start.id, "  ");
    if (budget < 0) return { ok: false, errors: [`Chart "${c.name}" expands to more than ${MAX_EMITTED_PER_CHART} steps. Split it into smaller charts and call them.`] };
    functions.push(`// ${c.title ? c.title.replace(/[\r\n*/]/g, " ") : c.name}\nvoid flow_${c.name}() {\n${lines.join("\n") || "  // (empty)"}\n}`);
  }
  for (const p of ctx.pinsIn) if (ctx.pinsOut.has(p)) errors.push(`Pin ${p} is used both as an output and as an input.`);
  if (errors.length) return { ok: false, errors };

  const setups = charts.filter((c) => c.trigger === "setup").map((c) => c.name).sort();
  const loops = charts.filter((c) => c.trigger === "loop").map((c) => c.name).sort();
  if (loops.length === 0) warnings.push('No chart has the "loop" trigger, so nothing will repeat.');
  const setupBody = [
    ...(ctx.prints ? ["  Serial.begin(9600);"] : []),
    ...[...ctx.pinsOut].sort().map((p) => `  pinMode(${p}, OUTPUT);`),
    ...[...ctx.pinsIn].sort().map((p) => `  pinMode(${p}, INPUT);`),
    ...setups.map((n) => `  flow_${n}();`),
  ];
  const code = [
    "// Generated by MEKNOVIA from the flowcharts in software/charts/. Edit the charts, not this file.",
    "",
    ...[...ctx.vars].sort().map((v) => `long v_${v} = 0;`),
    ...(ctx.vars.size ? [""] : []),
    ...charts.map((c) => c.name).sort().map((n) => `void flow_${n}();`),
    "",
    functions.join("\n\n"),
    "",
    `void setup() {\n${setupBody.join("\n")}\n}`,
    "",
    `void loop() {\n${loops.map((n) => `  flow_${n}();`).join("\n")}\n}`,
    "",
  ].join("\n");
  return { ok: true, code, warnings };
}

// ---------------------------------------------------------------------------
// Stepping through charts (logic preview)
// ---------------------------------------------------------------------------

/** Where the program is and what it has done. Pins are logical levels, not voltages. */
export type FlowState = {
  /** Chart name and block id about to run; null when setup has finished and nothing loops. */
  at: { chart: string; node: string } | null;
  stack: { chart: string; node: string | null }[];
  phase: "setup" | "loop";
  setupQueue: string[];
  loopIndex: number;
  vars: Record<string, number>;
  pins: Record<string, number>;
  serial: string[];
  /** Virtual milliseconds spent in wait blocks. */
  timeMs: number;
  steps: number;
};

export type FlowRunner = {
  state: () => FlowState;
  /** Run one block. Returns the block that ran, or null when there is nothing left to run. */
  step: () => { chart: string; node: string } | null;
};

/**
 * Interpret charts block by block, in the same order the generated sketch runs
 * them: setup charts once, then loop charts forever. `inputs` gives the value a
 * read_pin block sees (default 0). Only charts that compile can be run.
 */
export function createFlowRunner(charts: readonly FlowChart[], inputs: Record<string, number> = {}): { ok: true; runner: FlowRunner } | { ok: false; errors: string[] } {
  const compiled = compileFlow(charts);
  if (!compiled.ok) return compiled;
  const byName = new Map(charts.map((c) => [c.name, c]));
  const setups = charts.filter((c) => c.trigger === "setup").map((c) => c.name).sort();
  const loops = charts.filter((c) => c.trigger === "loop").map((c) => c.name).sort();
  const startOf = (name: string) => byName.get(name)!.nodes.find((n) => n.kind === "start")!.id;
  const next = (chart: string, id: string, port: "next" | "yes" | "no") => byName.get(chart)!.edges.find((e) => e.from === id && e.port === port)?.to ?? null;

  const s: FlowState = { at: null, stack: [], phase: "setup", setupQueue: [...setups], loopIndex: 0, vars: {}, pins: {}, serial: [], timeMs: 0, steps: 0 };
  const enterTop = () => {
    if (s.phase === "setup") {
      const first = s.setupQueue.shift();
      if (first) return void (s.at = { chart: first, node: startOf(first) });
      s.phase = "loop";
    }
    if (!loops.length) return void (s.at = null);
    const name = loops[s.loopIndex % loops.length]!;
    s.loopIndex++;
    s.at = { chart: name, node: startOf(name) };
  };
  /** Move on after a block; when a chart ends, return to its caller or start the next top-level chart. */
  const advance = (to: string | null) => {
    if (to) return void (s.at = { chart: s.at!.chart, node: to });
    for (;;) {
      const frame = s.stack.pop();
      if (!frame) return enterTop();
      if (frame.node) return void (s.at = { chart: frame.chart, node: frame.node });
    }
  };
  enterTop();

  const step = () => {
    const at = s.at;
    if (!at) return null;
    const n = byName.get(at.chart)!.nodes.find((x) => x.id === at.node)!;
    s.steps++;
    switch (n.kind) {
      case "start": break;
      case "set_pin": s.pins[n.pin] = n.value === "HIGH" ? 1 : 0; break;
      case "pwm": s.pins[n.pin] = n.value; break;
      case "wait": s.timeMs += n.ms; break;
      case "read_pin": s.vars[n.into] = inputs[n.pin] ?? 0; break;
      case "set_var": s.vars[n.name] = n.value; break;
      case "change_var": s.vars[n.name] = (s.vars[n.name] ?? 0) + n.by; break;
      case "print": s.serial = [...s.serial, n.value ? `${n.text} ${s.vars[n.value] ?? 0}` : n.text].slice(-200); break;
      case "call":
        s.stack.push({ chart: at.chart, node: next(at.chart, at.node, "next") });
        s.at = { chart: n.chart, node: startOf(n.chart) };
        return at;
      case "if": {
        const v = s.vars[n.left] ?? 0;
        const r = n.right;
        const ok = n.op === "==" ? v === r : n.op === "!=" ? v !== r : n.op === "<" ? v < r : n.op === ">" ? v > r : n.op === "<=" ? v <= r : v >= r;
        advance(next(at.chart, at.node, ok ? "yes" : "no"));
        return at;
      }
    }
    advance(next(at.chart, at.node, "next"));
    return at;
  };
  return { ok: true, runner: { state: () => ({ ...s, vars: { ...s.vars }, pins: { ...s.pins }, stack: [...s.stack] }), step } };
}
