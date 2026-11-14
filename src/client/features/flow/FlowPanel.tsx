import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { Background, BackgroundVariant, Controls, Handle, Position, ReactFlow, type Connection, type Edge, type Node, type NodeChange, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AlertTriangle, CircleAlert, Cpu, Play, Plus, RotateCcw, Save, SkipForward, Workflow } from "lucide-react";
import {
  FLOW_OPS, compileFlow, createFlowRunner, emptyFlowChart, flowChartSchema, flowNodeSchema, flowPath, isFlowPath,
  type FlowChart, type FlowNode, type FlowNodeKind, type FlowRunner, type FlowState, type ProjectFile,
} from "@meknovia/shared";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { useResolvedTheme } from "../../state/theme.js";
import { Badge, Button, EmptyState, PanelHeader } from "../../components/ui.js";
import { useCreateFile, useFileByPath, useFileList, useSaveFile } from "../files/useFiles.js";

const LABEL: Record<FlowNodeKind, string> = {
  start: "Start", set_pin: "Set pin", pwm: "Dim pin (PWM)", wait: "Wait", read_pin: "Read pin", set_var: "Set variable",
  change_var: "Change variable", if: "If", print: "Print to serial", call: "Run chart",
};
const PALETTE: FlowNodeKind[] = ["set_pin", "pwm", "wait", "read_pin", "set_var", "change_var", "if", "print", "call"];

function summary(n: FlowNode): string {
  switch (n.kind) {
    case "start": return "begin here";
    case "set_pin": return `pin ${n.pin} → ${n.value}`;
    case "pwm": return `pin ${n.pin} = ${n.value}/255`;
    case "wait": return `${n.ms} ms`;
    case "read_pin": return `${n.into} = ${n.mode} ${n.pin}`;
    case "set_var": return `${n.name} = ${n.value}`;
    case "change_var": return `${n.name} += ${n.by}`;
    case "if": return `${n.left} ${n.op} ${n.right}?`;
    case "print": return n.value ? `"${n.text}" ${n.value}` : `"${n.text}"`;
    case "call": return `→ ${n.chart}`;
  }
}

const DEFAULTS: Record<FlowNodeKind, object> = {
  start: {},
  set_pin: { pin: "13", value: "HIGH" },
  pwm: { pin: "9", value: 128 },
  wait: { ms: 500 },
  read_pin: { pin: "A0", mode: "analog", into: "light" },
  set_var: { name: "count", value: 0 },
  change_var: { name: "count", by: 1 },
  if: { left: "light", op: "<", right: 300 },
  print: { text: "hello" },
  call: { chart: "" },
};

type Field = { key: string; label: string; type: "text" | "number" | "select"; options?: readonly string[] };
const FIELDS: Record<FlowNodeKind, Field[]> = {
  start: [],
  set_pin: [{ key: "pin", label: "Pin", type: "text" }, { key: "value", label: "Value", type: "select", options: ["HIGH", "LOW"] }],
  pwm: [{ key: "pin", label: "Pin", type: "text" }, { key: "value", label: "Level (0-255)", type: "number" }],
  wait: [{ key: "ms", label: "Milliseconds", type: "number" }],
  read_pin: [{ key: "pin", label: "Pin", type: "text" }, { key: "mode", label: "Kind", type: "select", options: ["digital", "analog"] }, { key: "into", label: "Store in variable", type: "text" }],
  set_var: [{ key: "name", label: "Variable", type: "text" }, { key: "value", label: "Value", type: "number" }],
  change_var: [{ key: "name", label: "Variable", type: "text" }, { key: "by", label: "Add", type: "number" }],
  if: [{ key: "left", label: "Variable", type: "text" }, { key: "op", label: "Is", type: "select", options: FLOW_OPS }, { key: "right", label: "Number", type: "number" }],
  print: [{ key: "text", label: "Text", type: "text" }, { key: "value", label: "Then print variable (optional)", type: "text" }],
  call: [{ key: "chart", label: "Chart", type: "select" }],
};

type NodeData = { node: FlowNode; valid: boolean; current?: boolean };
const FlowBlock = memo(function FlowBlock({ data, selected }: NodeProps<Node<NodeData>>) {
  const n = data.node;
  return (
    <div className={cn("min-w-[130px] rounded-md border bg-bg-panel px-2 py-1.5 text-[11px] shadow", n.kind === "start" ? "border-accent-primary/70" : "border-border-subtle", selected && "ring-2 ring-accent-primary", !data.valid && "border-error", data.current && "bg-accent-primary/15 shadow-[0_0_14px_rgba(245,179,1,.45)]")}>
      {n.kind !== "start" && <Handle type="target" position={Position.Top} />}
      <div className="font-medium text-text-primary">{LABEL[n.kind]}</div>
      <div className="font-mono text-[10px] text-text-secondary">{summary(n)}</div>
      {n.kind === "if" ? (
        <>
          <Handle id="yes" type="source" position={Position.Bottom} style={{ left: "28%" }} />
          <Handle id="no" type="source" position={Position.Bottom} style={{ left: "72%" }} />
          <div className="mt-1 flex justify-between text-[9px] text-text-muted"><span>yes</span><span>no</span></div>
        </>
      ) : (
        <Handle id="next" type="source" position={Position.Bottom} />
      )}
    </div>
  );
});
const nodeTypes = { block: FlowBlock };

const uid = (p: string) => `${p}${Math.random().toString(36).slice(2, 7)}`;

/** Flowcharts: one chart per module; charts call each other; compile to an Arduino sketch. */
export function FlowPanel({ projectId }: { projectId: string }) {
  const list = useFileList(projectId);
  const create = useCreateFile(projectId);
  const save = useSaveFile(projectId);
  const entries = useMemo(() => (list.data ?? []).filter((f) => isFlowPath(f.path)), [list.data]);
  const loaded = useQueries({
    queries: entries.map((e) => ({ queryKey: ["file", projectId, e.id], queryFn: () => api.get<ProjectFile>(`/projects/${projectId}/files/${e.id}`) })),
  });
  const files = loaded.map((q) => q.data).filter((f): f is ProjectFile => !!f);
  const saved = useMemo(() => {
    const m = new Map<string, { file: ProjectFile; chart: FlowChart | null }>();
    for (const f of files) {
      try {
        const r = flowChartSchema.safeParse(JSON.parse(f.content));
        m.set(f.path, { file: f, chart: r.success ? r.data : null });
      } catch {
        m.set(f.path, { file: f, chart: null });
      }
    }
    return m;
  }, [files.map((f) => `${f.id}:${f.revision}`).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const [current, setCurrent] = useState<string | null>(null);
  const [draft, setDraft] = useState<FlowChart | null>(null);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newTrigger, setNewTrigger] = useState<FlowChart["trigger"]>("loop");
  const [error, setError] = useState<string | null>(null);
  const theme = useResolvedTheme();
  const mainIno = useFileByPath(projectId, "firmware/main/main.ino");

  const entry = current ? saved.get(current) : undefined;
  useEffect(() => {
    if (!dirty) setDraft(entry?.chart ?? null);
  }, [entry?.file.id, entry?.file.revision, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!current && entries[0]) setCurrent(entries[0].path);
  }, [entries, current]);

  const validation = useMemo(() => (draft ? flowChartSchema.safeParse(draft) : null), [draft]);
  const nodeValid = (n: FlowNode) => flowNodeSchema.safeParse(n).success;

  // Compile from the saved charts, with the draft in place of the one being edited.
  const allCharts = useMemo(() => {
    const charts: FlowChart[] = [];
    for (const [path, v] of saved) {
      if (path === current && validation?.success) charts.push(validation.data);
      else if (v.chart) charts.push(v.chart);
    }
    return charts;
  }, [saved, current, validation]);
  const compiled = useMemo(() => (allCharts.length ? compileFlow(allCharts) : null), [allCharts]);

  // Stepping: a logic preview of the charts, block by block.
  const readPins = useMemo(() => [...new Set(allCharts.flatMap((c) => c.nodes.flatMap((n) => (n.kind === "read_pin" ? [n.pin] : []))))], [allCharts]);
  const [inputs, setInputs] = useState<Record<string, number>>({});
  const runner = useRef<FlowRunner | null>(null);
  const [run, setRun] = useState<FlowState | null>(null);
  const resetRun = () => {
    const r = compiled?.ok ? createFlowRunner(allCharts, inputs) : null;
    runner.current = r?.ok ? r.runner : null;
    setRun(runner.current?.state() ?? null);
  };
  useEffect(resetRun, [allCharts, inputs]); // eslint-disable-line react-hooks/exhaustive-deps
  const stepRun = (n: number) => {
    for (let i = 0; i < n; i++) if (!runner.current?.step()) break;
    setRun(runner.current?.state() ?? null);
  };

  const update = (next: FlowChart) => { setDraft(next); setDirty(true); };
  const addNode = (kind: FlowNodeKind) => {
    if (!draft) return;
    const n = draft.nodes.length;
    const node = { id: uid("b"), kind, position: { x: 0, y: n * 90 }, ...DEFAULTS[kind] } as FlowNode;
    update({ ...draft, nodes: [...draft.nodes, node] });
    setSelected(node.id);
  };
  const patchNode = (id: string, patch: Record<string, unknown>) => {
    if (!draft) return;
    update({ ...draft, nodes: draft.nodes.map((n) => (n.id === id ? ({ ...n, ...patch } as FlowNode) : n)) });
  };

  const rfNodes: Node<NodeData>[] = (draft?.nodes ?? []).map((n, i) => ({
    id: n.id, type: "block", position: n.position ?? { x: 40, y: i * 90 }, selected: n.id === selected, deletable: n.kind !== "start",
    data: { node: n, valid: nodeValid(n), current: run?.at?.chart === draft?.name && run?.at?.node === n.id },
  }));
  const rfEdges: Edge[] = (draft?.edges ?? []).map((e) => ({
    id: e.id, source: e.from, target: e.to, sourceHandle: e.port, label: e.port === "next" ? undefined : e.port, type: "smoothstep",
    labelStyle: { fill: "var(--color-text-secondary)", fontSize: 10 }, style: { stroke: "var(--color-text-muted)" },
  }));
  const onNodesChange = (changes: NodeChange[]) => {
    if (!draft) return;
    let next = draft;
    for (const ch of changes) {
      if (ch.type === "select") setSelected((s) => (ch.selected ? ch.id : s === ch.id ? null : s));
      if (ch.type === "position" && ch.position) next = { ...next, nodes: next.nodes.map((n) => (n.id === ch.id ? { ...n, position: ch.position! } : n)) };
    }
    if (next !== draft) { setDraft(next); setDirty(true); }
  };
  const onConnect = (c: Connection) => {
    if (!draft || !c.source || !c.target || c.source === c.target) return;
    const port = (c.sourceHandle ?? "next") as "next" | "yes" | "no";
    const edges = draft.edges.filter((e) => !(e.from === c.source && e.port === port));
    update({ ...draft, edges: [...edges, { id: uid("e"), from: c.source, port, to: c.target }] });
  };

  const createChart = async () => {
    setError(null);
    const name = newName.trim();
    const chart = emptyFlowChart(name, newTrigger);
    const r = flowChartSchema.safeParse(chart);
    if (!r.success) return setError("Use lowercase letters, digits and underscores, starting with a letter (for example: blink_led).");
    if (entries.some((e) => e.path === flowPath(name))) return setError("A chart with that name already exists.");
    try {
      await create.mutateAsync({ path: flowPath(name), content: JSON.stringify(chart, null, 2) });
      setNewName("");
      setDirty(false);
      setCurrent(flowPath(name));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the chart.");
    }
  };
  const doSave = () => {
    if (!entry || !validation?.success) return;
    save.mutate({ fileId: entry.file.id, content: JSON.stringify(validation.data, null, 2), baseRevision: entry.file.revision, message: "Edit flowchart" }, { onSuccess: () => setDirty(false) });
  };
  const useAsFirmware = async () => {
    if (!compiled?.ok) return;
    if (!window.confirm("Replace firmware/main/main.ino with the generated sketch? The old version stays in the file's history.")) return;
    try {
      if (mainIno.file.data) await save.mutateAsync({ fileId: mainIno.file.data.id, content: compiled.code, baseRevision: mainIno.file.data.revision, message: "Generated from flowcharts" });
      else await create.mutateAsync({ path: "firmware/main/main.ino", content: compiled.code });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the firmware.");
    }
  };

  const sel = draft?.nodes.find((n) => n.id === selected);
  const otherCharts = [...saved.values()].map((v) => v.chart?.name).filter((n): n is string => !!n && n !== draft?.name);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader
        icon={Workflow}
        title="Flowcharts"
        subtitle="One chart per module. Charts can run each other. Compile them to an Arduino sketch."
        actions={<Badge tone="neutral">{entries.length} chart{entries.length === 1 ? "" : "s"}</Badge>}
      />
      <div className="flex min-h-0 flex-1">
        <aside className="w-52 shrink-0 overflow-y-auto border-r border-border-subtle bg-bg-sidebar p-2 text-xs" aria-label="Charts">
          <ul className="space-y-px">
            {entries.map((e) => {
              const v = saved.get(e.path);
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => { setDirty(false); setSelected(null); setCurrent(e.path); }} className={cn("focus-ring flex w-full items-center gap-1 rounded px-1.5 py-1 text-left", current === e.path ? "bg-bg-elevated" : "hover:bg-bg-elevated")}>
                    <span className="truncate font-mono">{e.path.slice("software/charts/".length, -5)}</span>
                    <span className="ml-auto text-[10px] text-text-muted">{v?.chart ? v.chart.trigger : "invalid"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 space-y-1.5 border-t border-border-subtle pt-2">
            <input aria-label="New chart name" placeholder="new_chart" value={newName} onChange={(e) => setNewName(e.target.value)} className="w-full rounded border border-border-subtle bg-bg-workspace px-1.5 py-1 font-mono" />
            <select aria-label="Chart trigger" value={newTrigger} onChange={(e) => setNewTrigger(e.target.value as FlowChart["trigger"])} className="w-full rounded border border-border-subtle bg-bg-workspace px-1.5 py-1">
              <option value="loop">Runs forever (loop)</option>
              <option value="setup">Runs once at start (setup)</option>
              <option value="called">Runs when another chart calls it</option>
            </select>
            <Button size="xs" variant="secondary" onClick={createChart} disabled={!newName || create.isPending}><Plus size={12} /> New chart</Button>
            {error && <p className="text-error">{error}</p>}
          </div>
        </aside>

        {!draft ? (
          <div className="flex-1">
            <EmptyState icon={Workflow} title={entries.length ? "This chart has an invalid format" : "No flowcharts yet"} className="pt-24">
              {entries.length ? "Open the file in the editor to fix its JSON." : "Create a chart on the left, for example one called blink_led. Each chart is one module of your program."}
            </EmptyState>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border-subtle bg-bg-panel px-3 py-1.5 text-xs">
              <span className="font-mono text-text-secondary">{draft.name}</span>
              <Badge tone="neutral">{draft.trigger}</Badge>
              <span className="mx-1 text-text-muted">Add:</span>
              {PALETTE.map((k) => <Button key={k} size="xs" variant="ghost" onClick={() => addNode(k)}>{LABEL[k]}</Button>)}
              <div className="flex-1" />
              {dirty && <Button size="xs" variant="ghost" onClick={() => { setDirty(false); setDraft(entry?.chart ?? null); }}><RotateCcw size={12} /> Discard</Button>}
              <Button size="xs" variant="primary" disabled={!dirty || !validation?.success || save.isPending} onClick={doSave}><Save size={12} /> {dirty ? "Save" : "Saved"}</Button>
            </div>
            <div className="flex min-h-0 flex-1">
              <div className="min-w-0 flex-1">
                <ReactFlow
                  key={`${draft.name}:${draft.nodes.length}`}
                  nodes={rfNodes} edges={rfEdges} nodeTypes={nodeTypes} colorMode={theme} fitView fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
                  onNodesChange={onNodesChange} onConnect={onConnect}
                  onEdgesDelete={(es) => draft && update({ ...draft, edges: draft.edges.filter((e) => !es.some((x) => x.id === e.id)) })}
                  onNodesDelete={(ns) => draft && update({ ...draft, nodes: draft.nodes.filter((n) => !ns.some((x) => x.id === n.id)), edges: draft.edges.filter((e) => !ns.some((x) => x.id === e.from || x.id === e.to)) })}
                  deleteKeyCode={["Backspace", "Delete"]} proOptions={{ hideAttribution: true }} minZoom={0.3}
                >
                  <Background variant={BackgroundVariant.Dots} gap={20} size={1} color={theme === "dark" ? "#2a2a2a" : "#dcdcdc"} />
                  <Controls showInteractive={false} />
                </ReactFlow>
              </div>
              <aside className="w-72 shrink-0 overflow-y-auto border-l border-border-subtle bg-bg-panel p-2 text-xs" aria-label="Block settings and code">
                <div className="mb-1 font-medium">{sel ? LABEL[sel.kind] : "Block settings"}</div>
                {!sel && <p className="mb-2 text-text-muted">Click a block to edit it. Drag from the dot under a block to the dot above another to connect them. Select and press Delete to remove.</p>}
                {sel && FIELDS[sel.kind].map((f) => {
                  const value = (sel as Record<string, unknown>)[f.key];
                  const opts = f.key === "chart" ? otherCharts : f.options;
                  return (
                    <label key={f.key} className="mb-1.5 block">
                      <span className="text-text-muted">{f.label}</span>
                      {f.type === "select" ? (
                        <select value={String(value ?? "")} onChange={(e) => patchNode(sel.id, { [f.key]: e.target.value })} className="mt-0.5 w-full rounded border border-border-subtle bg-bg-workspace px-1.5 py-1">
                          {f.key === "chart" && !value && <option value="">Choose…</option>}
                          {(opts ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : (
                        <input
                          type={f.type === "number" ? "number" : "text"} value={String(value ?? "")}
                          onChange={(e) => patchNode(sel.id, { [f.key]: f.type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value === "" && f.key === "value" ? undefined : e.target.value })}
                          className="mt-0.5 w-full rounded border border-border-subtle bg-bg-workspace px-1.5 py-1 font-mono"
                        />
                      )}
                    </label>
                  );
                })}
                {sel && !nodeValid(sel) && <p className="mb-2 flex gap-1 text-error"><CircleAlert size={13} className="mt-0.5 shrink-0" />{flowNodeSchema.safeParse(sel).error?.issues[0]?.message ?? "Invalid"}</p>}
                {validation && !validation.success && <p className="mb-2 text-warning">Fix the red blocks before saving.</p>}

                <div className="mt-3 border-t border-border-subtle pt-2">
                  <div className="mb-1 flex items-center gap-1 font-medium"><Cpu size={13} /> Generated sketch</div>
                  {!compiled && <p className="text-text-muted">Nothing to compile yet.</p>}
                  {compiled && !compiled.ok && (
                    <ul className="space-y-1">{compiled.errors.map((e, i) => <li key={i} className="flex gap-1 text-error"><CircleAlert size={13} className="mt-0.5 shrink-0" />{e}</li>)}</ul>
                  )}
                  {compiled?.ok && (
                    <>
                      {compiled.warnings.map((w, i) => <p key={i} className="mb-1 flex gap-1 text-warning"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{w}</p>)}
                      <pre aria-label="Generated sketch" className="max-h-72 overflow-auto rounded border border-border-subtle bg-bg-workspace p-2 font-mono text-[10px] leading-snug">{compiled.code}</pre>
                      <p className="mt-1 text-[10px] text-text-muted">Checked for structure only. Compile it in Firmware to find out whether it builds for your board.</p>
                      <Button size="xs" variant="secondary" className="mt-1.5" disabled={dirty || save.isPending} onClick={useAsFirmware}>Use as main firmware</Button>
                      {dirty && <p className="mt-1 text-[10px] text-text-muted">Save the chart first.</p>}
                    </>
                  )}
                </div>

                {compiled?.ok && run && (
                  <div className="mt-3 border-t border-border-subtle pt-2" aria-label="Step through">
                    <div className="mb-1 font-medium">Step through</div>
                    <p className="mb-2 text-[10px] text-text-muted">A logic preview of what the charts do, block by block. Pins are on/off levels, not voltages; waits pass instantly.</p>
                    {readPins.map((pin) => (
                      <label key={pin} className="mb-1 flex items-center gap-2">
                        <span className="w-24 text-text-muted">Pin {pin} reads</span>
                        <input type="number" aria-label={`Value read on pin ${pin}`} value={inputs[pin] ?? 0} onChange={(e) => setInputs({ ...inputs, [pin]: Number(e.target.value) || 0 })} className="input h-7 w-24 font-mono text-xs" />
                      </label>
                    ))}
                    <div className="my-2 flex gap-1.5">
                      <Button size="xs" variant="secondary" onClick={() => stepRun(1)} disabled={!run.at}><SkipForward size={12} /> Step</Button>
                      <Button size="xs" variant="ghost" onClick={() => stepRun(20)} disabled={!run.at}><Play size={12} /> Run 20 steps</Button>
                      <Button size="xs" variant="ghost" onClick={resetRun}><RotateCcw size={12} /> Reset</Button>
                    </div>
                    <dl className="grid grid-cols-[5rem_1fr] gap-x-2 gap-y-0.5 font-mono text-[10px]" aria-label="Program state">
                      <dt className="text-text-muted">next</dt><dd>{run.at ? `${run.at.chart} › ${run.at.node}` : "finished"}</dd>
                      <dt className="text-text-muted">steps</dt><dd>{run.steps} · {run.timeMs} ms waited</dd>
                      <dt className="text-text-muted">pins</dt><dd>{Object.entries(run.pins).map(([p, v]) => `${p}=${v}`).join("  ") || "—"}</dd>
                      <dt className="text-text-muted">variables</dt><dd>{Object.entries(run.vars).map(([k, v]) => `${k}=${v}`).join("  ") || "—"}</dd>
                    </dl>
                    {run.serial.length > 0 && <pre aria-label="Serial output" className="mt-2 max-h-24 overflow-auto rounded border border-border-subtle bg-bg-workspace p-1.5 font-mono text-[10px]">{run.serial.slice(-12).join("\n")}</pre>}
                  </div>
                )}
              </aside>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
