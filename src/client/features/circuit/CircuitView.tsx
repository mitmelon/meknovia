import { memo, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Cpu } from "lucide-react";
import { connect, disconnect, moveComponent, removeComponent, type Circuit, type CircuitIssue } from "@meknovia/shared";
import { cn } from "../../lib/cn.js";
import { useResolvedTheme } from "../../state/theme.js";
import type { PinSnapshot } from "../simulation/avr-runner.js";

const NET_COLOR: Record<string, string> = { power: "#ef4444", ground: "#8a8a8a", signal: "#f5b301", data: "#3b82f6" };

type CompData = { label: string; type: string; pins: { id: string; name: string }[]; isMcu: boolean; lit: boolean; pinState?: PinSnapshot; issue?: "error" | "warning" | "info" };

/** Component card with its pins as connection handles (left half / right half). */
const ComponentNode = memo(function ComponentNode({ data }: NodeProps<Node<CompData>>) {
  const half = Math.ceil(data.pins.length / 2);
  const left = data.isMcu ? data.pins : data.pins.slice(0, half);
  const right = data.isMcu ? [] : data.pins.slice(half);
  const rowH = 18;
  const height = Math.max(left.length, right.length) * rowH + 36;
  return (
    <div
      className={cn(
        "rounded-md border bg-bg-panel text-[10px] shadow-lg transition-all duration-150",
        data.isMcu ? "border-accent-primary/60 min-w-[150px]" : "border-border-subtle min-w-[110px]",
        data.lit && "border-warning shadow-[0_0_18px_rgba(234,179,8,.55)]",
        data.issue === "error" && "border-error",
        data.issue === "warning" && "border-warning",
      )}
      style={{ height }}
    >
      <div className={cn("flex items-center gap-1.5 border-b px-2 py-1 font-medium", data.isMcu ? "border-accent-primary/30 text-accent-text" : "border-border-subtle text-text-primary")}>
        {data.isMcu && <Cpu size={11} />}
        <span className="truncate">{data.label}</span>
        {data.lit && <span className="ml-auto h-2 w-2 rounded-full bg-warning shadow-[0_0_8px_#eab308]" />}
      </div>
      <div className="px-1 font-mono text-[9px] text-text-muted">{data.type}</div>
      {left.map((p, i) => {
        const st = data.pinState?.[p.id];
        return (
          <div key={p.id}>
            <Handle id={p.id} type="source" position={Position.Left} style={{ top: 36 + i * rowH + 6, background: st === "high" ? "#22c55e" : "var(--color-text-muted)", width: 7, height: 7, border: "none" }} />
            <span className="absolute left-2 font-mono text-[9px] text-text-secondary" style={{ top: 36 + i * rowH }}>
              {p.name || p.id}
              {data.isMcu && st && st !== "input" && <span className={cn("ml-1", st === "high" ? "text-success" : "text-text-muted")}>{st === "high" ? "1" : "0"}</span>}
            </span>
          </div>
        );
      })}
      {right.map((p, i) => (
        <div key={p.id}>
          <Handle id={p.id} type="source" position={Position.Right} style={{ top: 36 + i * rowH + 6, background: "var(--color-text-muted)", width: 7, height: 7, border: "none" }} />
          <span className="absolute right-2 font-mono text-[9px] text-text-secondary" style={{ top: 36 + i * rowH }}>{p.name || p.id}</span>
        </div>
      ))}
    </div>
  );
});

const nodeTypes = { comp: ComponentNode };

/** Parts reachable from an MCU pin through passive parts (resistors, wires). Used to light LEDs. */
export function drivenBy(circuit: Circuit): Map<string, string[]> {
  const passive = new Set(["resistor", "wire", "jumper", "jumper-wire"]);
  const netsByComp = new Map<string, Circuit["nets"]>();
  for (const n of circuit.nets) for (const c of n.connections) netsByComp.set(c.component, [...(netsByComp.get(c.component) ?? []), n]);
  const types = new Map(circuit.components.map((c) => [c.id, c.type]));
  const result = new Map<string, string[]>(); // component -> mcu pins driving it
  for (const net of circuit.nets.filter((n) => n.mcuPin)) {
    const seen = new Set<string>();
    const queue = net.connections.map((c) => c.component);
    while (queue.length) {
      const comp = queue.shift()!;
      if (seen.has(comp)) continue;
      seen.add(comp);
      result.set(comp, [...(result.get(comp) ?? []), net.mcuPin!]);
      if (passive.has(types.get(comp) ?? "")) {
        for (const n of netsByComp.get(comp) ?? []) {
          if (n.kind === "ground" || n.kind === "power") continue;
          for (const c of n.connections) queue.push(c.component);
        }
      }
    }
  }
  return result;
}

/** Simple layered layout when the file has no positions: MCU left, then by distance. */
function layout(circuit: Circuit): Record<string, { x: number; y: number }> {
  const mcu = circuit.components.find((c) => c.type === circuit.board) ?? circuit.components[0];
  const adj = new Map<string, Set<string>>();
  for (const n of circuit.nets) for (const a of n.connections) for (const b of n.connections) if (a.component !== b.component) {
    if (!adj.has(a.component)) adj.set(a.component, new Set());
    adj.get(a.component)!.add(b.component);
  }
  const depth = new Map<string, number>();
  if (mcu) {
    depth.set(mcu.id, 0);
    const q = [mcu.id];
    while (q.length) {
      const c = q.shift()!;
      for (const nb of adj.get(c) ?? []) if (!depth.has(nb)) (depth.set(nb, depth.get(c)! + 1), q.push(nb));
    }
  }
  const cols = new Map<number, string[]>();
  for (const c of circuit.components) {
    const d = depth.get(c.id) ?? 1;
    cols.set(d, [...(cols.get(d) ?? []), c.id]);
  }
  const pos: Record<string, { x: number; y: number }> = {};
  for (const [d, ids] of cols) ids.forEach((id, i) => (pos[id] = { x: d * 260, y: i * 170 - (ids.length - 1) * 85 }));
  return pos;
}

export function CircuitView({
  circuit,
  pins,
  flow,
  className,
  onChange,
  issues,
}: {
  circuit: Circuit;
  /** Live MCU pin states from the emulator. */
  pins?: PinSnapshot | null;
  /** Illustrative current-flow animation. */
  flow?: boolean;
  className?: string;
  /** When set, the diagram is editable and every edit is reported here (not saved by this component). */
  onChange?: (circuit: Circuit) => void;
  /** Rule-check findings; parts with an error or warning are outlined. */
  issues?: CircuitIssue[];
}) {
  const theme = useResolvedTheme();
  const editing = !!onChange;
  const [dragPos, setDragPos] = useState<Record<string, { x: number; y: number }>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const worst = useMemo(() => {
    const m = new Map<string, "error" | "warning" | "info">();
    const rank = { error: 3, warning: 2, info: 1 } as const;
    for (const i of issues ?? []) for (const id of i.components) if (rank[i.severity] > (m.get(id) ? rank[m.get(id)!] : 0)) m.set(id, i.severity);
    return m;
  }, [issues]);
  const driven = useMemo(() => drivenBy(circuit), [circuit]);
  const { nodes, edges } = useMemo(() => {
    const auto = layout(circuit);
    const lit = (id: string) => {
      const comp = circuit.components.find((c) => c.id === id);
      if (!pins || !comp || !/led/i.test(comp.type)) return false;
      return (driven.get(id) ?? []).some((p) => pins[p] === "high");
    };
    const nodes: Node<CompData>[] = circuit.components.map((c) => ({
      id: c.id,
      type: "comp",
      position: dragPos[c.id] ?? c.position ?? auto[c.id] ?? { x: 0, y: 0 },
      deletable: c.type !== circuit.board,
      selected: selected.has(c.id),
      data: { label: c.label || c.id, type: c.type, pins: c.pins, isMcu: c.type === circuit.board, lit: lit(c.id), pinState: c.type === circuit.board ? pins ?? undefined : undefined, ...(worst.get(c.id) ? { issue: worst.get(c.id)! } : {}) },
    }));
    const edges: Edge[] = [];
    for (const n of circuit.nets) {
      const [first, ...rest] = n.connections;
      if (!first) continue;
      const active = pins ? (n.mcuPin ? pins[n.mcuPin] === "high" : n.kind === "power") : !!flow && n.kind !== "ground";
      for (const c of rest) {
        edges.push({
          id: `${n.id}-${first.component}.${first.pin}-${c.component}.${c.pin}`,
          selected: selected.has(`${n.id}-${first.component}.${first.pin}-${c.component}.${c.pin}`),
          source: first.component,
          sourceHandle: first.pin,
          target: c.component,
          targetHandle: c.pin,
          type: "smoothstep",
          animated: active,
          label: rest.length === 1 || c === rest[0] ? n.name : undefined,
          labelStyle: { fill: "var(--color-text-secondary)", fontSize: 10 },
          labelBgStyle: { fill: "var(--color-bg-workspace)" },
          style: { stroke: NET_COLOR[n.kind], strokeWidth: active ? 2.5 : 1.5, opacity: pins && !active && n.kind === "signal" ? 0.45 : 1 },
        });
      }
    }
    return { nodes, edges };
  }, [circuit, pins, flow, driven, dragPos, worst, selected]);

  const onNodesChange = (changes: NodeChange[]) => {
    if (!editing) return;
    for (const ch of changes) {
      if (ch.type === "select") setSelected((p) => { const n = new Set(p); if (ch.selected) n.add(ch.id); else n.delete(ch.id); return n; });
      if (ch.type === "position" && ch.position) {
        const pos = ch.position;
        if (ch.dragging) setDragPos((d) => ({ ...d, [ch.id]: pos }));
        else {
          setDragPos((d) => { const { [ch.id]: _drop, ...rest } = d; return rest; });
          onChange?.(moveComponent(circuit, ch.id, pos));
        }
      }
    }
  };
  const onEdgesChange = (changes: EdgeChange[]) => {
    for (const ch of changes) if (ch.type === "select") setSelected((p) => { const n = new Set(p); if (ch.selected) n.add(ch.id); else n.delete(ch.id); return n; });
  };
  const onConnect = (cn: Connection) => {
    if (!cn.sourceHandle || !cn.targetHandle) return;
    onChange?.(connect(circuit, { component: cn.source, pin: cn.sourceHandle }, { component: cn.target, pin: cn.targetHandle }));
  };

  return (
    <div className={cn("h-full w-full", className)}>
      <ReactFlow
        // Re-fit when parts are added or removed so a new part is never off screen.
        key={editing ? circuit.components.length : "view"}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        colorMode={theme}
        fitView
        // Small circuits would otherwise be blown up past 1:1 and clipped.
        fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
        nodesConnectable={editing}
        nodesDraggable={editing}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onEdgesDelete={(es) => {
          let next = circuit;
          for (const e of es) if (e.targetHandle) next = disconnect(next, { component: e.target, pin: e.targetHandle });
          onChange?.(next);
        }}
        onNodesDelete={(ns) => {
          let next = circuit;
          for (const n of ns) next = removeComponent(next, n.id);
          onChange?.(next);
        }}
        deleteKeyCode={editing ? ["Backspace", "Delete"] : null}
        // Pins are undirected: every handle is a "source", so edges must be allowed source→source.
        connectionMode={ConnectionMode.Loose}
        proOptions={{ hideAttribution: true }}
        minZoom={0.2}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color={theme === "dark" ? "#2a2a2a" : "#dcdcdc"} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable style={{ width: 140, height: 90 }} maskColor={theme === "dark" ? "rgba(10,10,10,.7)" : "rgba(255,255,255,.7)"} nodeColor={(n) => ((n.data as CompData).isMcu ? "#f5b301" : "#8a8a8a")} />
      </ReactFlow>
    </div>
  );
}
