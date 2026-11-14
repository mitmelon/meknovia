import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, Box, CircuitBoard, ClipboardCheck, FlaskConical, Pause, Play, RotateCcw, Waves } from "lucide-react";
import { assemblySchema, circuitSchema, emulatorFor, type Assembly, type Circuit } from "@meknovia/shared";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { Badge, Button, EmptyState, IconButton, Spinner } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";
import { CircuitView, drivenBy } from "../circuit/CircuitView.js";
import { ModelViewer } from "../cad/ModelViewer.js";
import { useFileByPath } from "../files/useFiles.js";
import { useBuildConfig, useBuilds } from "../firmware/FirmwarePanel.js";
import { createEngine } from "./create-engine.js";
import type { Engine, PinSnapshot } from "./engine.js";

function parse<T>(content: string | undefined, schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }): T | null {
  if (!content) return null;
  try {
    const r = schema.safeParse(JSON.parse(content));
    return r.success ? (r.data as T) : null;
  } catch {
    return null;
  }
}

/**
 * Simulation lab. Two clearly separated modes:
 * - Flow: an illustrative animation of how parts connect (not physics).
 * - Firmware: the build runs in an emulator chosen from the identified chip
 *   (AVR, RP2040, 8051); wires and LEDs follow real emulated pin states.
 */
export function SimulationPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const circuitF = useFileByPath(projectId, "hardware/circuit.json");
  const assemblyF = useFileByPath(projectId, "cad/assembly.json");
  const { cfg } = useBuildConfig(projectId);
  const builds = useBuilds(projectId);

  const circuit = useMemo(() => parse<Circuit>(circuitF.file.data?.content, circuitSchema), [circuitF.file.data]);
  const assembly = useMemo(() => parse<Assembly>(assemblyF.file.data?.content, assemblySchema), [assemblyF.file.data]);
  const build = builds.data?.find((b) => b.status === "succeeded");
  // Which emulator fits is decided from the identified chip and the built file, not a board list.
  const emulator = cfg && build ? emulatorFor(build.mcu || cfg.hardware.mcu, build.artifactName) : null;

  const [mode, setMode] = useState<"flow" | "firmware">("flow");
  const [view, setView] = useState<"circuit" | "3d">("circuit");
  const [pins, setPins] = useState<PinSnapshot | null>(null);
  const [serial, setSerial] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [simTime, setSimTime] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const runner = useRef<Engine | null>(null);
  const consoleRef = useRef<HTMLDivElement>(null);

  const stop = () => {
    runner.current?.stop();
    setRunning(false);
  };
  useEffect(() => () => runner.current?.stop(), []);
  useEffect(() => {
    if (runner.current) runner.current.speed = speed;
  }, [speed]);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setSimTime(runner.current?.seconds ?? 0), 200);
    return () => clearInterval(t);
  }, [running]);
  useEffect(() => {
    consoleRef.current?.scrollTo({ top: consoleRef.current.scrollHeight });
  }, [serial]);

  async function start(fresh = false) {
    if (!build) return;
    setError(null);
    if (!runner.current || fresh) {
      setLoading(true);
      try {
        const res = await fetch(`/api/v1/projects/${projectId}/firmware/builds/${build.id}/artifact`, { credentials: "include" });
        if (!res.ok) throw new Error(`Could not load firmware (HTTP ${res.status})`);
        const artifact = new Uint8Array(await res.arrayBuffer());
        runner.current?.stop();
        setSerial([]);
        runner.current = await createEngine(emulator!.engine, { artifact, artifactName: build.artifactName, clockHz: cfg?.hardware.clockHz ?? null }, { onPins: setPins, onSerial: (line) => setSerial((s) => [...s.slice(-499), line]) });
        runner.current.speed = speed;
      } catch (e) {
        setError((e as Error).message);
        setLoading(false);
        return;
      }
      setLoading(false);
    }
    runner.current.start();
    setRunning(true);
  }

  const lit = useMemo(() => {
    if (!circuit || !pins) return new Set<string>();
    const d = drivenBy(circuit);
    return new Set(circuit.components.filter((c) => /led/i.test(c.type) && (d.get(c.id) ?? []).some((p) => pins[p] === "high")).map((c) => c.id));
  }, [circuit, pins]);

  const record = useMutation({
    mutationFn: () => {
      const toggles = runner.current?.toggles ?? {};
      const active = Object.entries(toggles).filter(([, n]) => n > 0);
      return api.post(`/projects/${projectId}/tests`, {
        testName: "Firmware simulation run",
        procedure: `Ran build ${build?.id.slice(-6)} (${build?.artifactName}, ${build?.target}) for ${build?.hardware} in the ${emulator?.engine} emulator (${build?.mcu}) for ${simTime.toFixed(1)} s of simulated time.`,
        actualResult: `${active.length ? `Pins toggled: ${active.map(([p, n]) => `${p}×${n}`).join(", ")}.` : "No digital output pin changed state."} Serial lines: ${serial.length}${serial.length ? ` (last: "${serial.at(-1)}")` : ""}.`,
        outcome: "inconclusive",
        userNotes: "Recorded from the emulator: digital GPIO and Serial only. Confirm on real hardware before marking this as passed.",
        source: "simulation",
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tests", projectId] }),
  });

  if (circuitF.listLoading) return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  if (!circuit) {
    return <EmptyState icon={FlaskConical} title="Nothing to simulate yet" className="pt-16">Generate project files (or create <code className="font-mono">hardware/circuit.json</code>) to see how the parts connect and run the firmware.</EmptyState>;
  }

  const canRun = !!emulator && !!build;
  const pinCount = pins ? Object.values(pins).filter((v) => v === "high").length : 0;

  return (
    <div className="-mx-4 -my-6 flex h-[calc(100%+3rem)] min-h-[520px] flex-col md:-mx-8">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-subtle bg-bg-panel px-4 py-2">
        <FlaskConical size={15} className="text-accent-text" />
        <span className="text-sm font-semibold">Simulation</span>
        <div className="ml-2 flex rounded-md border border-border-subtle p-0.5" role="radiogroup" aria-label="Simulation mode">
          {(["flow", "firmware"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => { setMode(m); if (m === "flow") stop(); }}
              className={cn("focus-ring flex items-center gap-1 rounded px-2 py-0.5 text-xs transition-colors", mode === m ? "bg-bg-elevated text-accent-text" : "text-text-muted hover:text-text-secondary")}>
              {m === "flow" ? <Waves size={12} /> : <Activity size={12} />} {m === "flow" ? "Flow" : "Run firmware"}
            </button>
          ))}
        </div>
        <div className="flex rounded-md border border-border-subtle p-0.5" role="radiogroup" aria-label="View">
          <IconButton icon={CircuitBoard} label="Circuit view" active={view === "circuit"} onClick={() => setView("circuit")} className="h-6 w-6" size={13} />
          <IconButton icon={Box} label="3D view" active={view === "3d"} disabled={!assembly} onClick={() => setView("3d")} className="h-6 w-6" size={13} />
        </div>
        {mode === "flow" ? (
          <Badge tone="warning">Illustrative only: shows how parts connect, not real electrical behaviour</Badge>
        ) : canRun ? (
          <>
            <Button size="xs" onClick={() => (running ? stop() : void start())} disabled={loading}>
              {loading ? <Spinner className="h-3 w-3" /> : running ? <Pause size={12} /> : <Play size={12} />} {running ? "Pause" : "Run"}
            </Button>
            <IconButton icon={RotateCcw} label="Reset (reload firmware)" onClick={() => { stop(); setPins(null); setSimTime(0); void start(true); }} className="h-7 w-7" size={13} />
            <label className="flex items-center gap-1 text-[11px] text-text-muted">
              speed
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="h-6 rounded border border-border-subtle bg-bg-main px-1 font-mono text-[11px]">
                {[0.25, 0.5, 1, 2].map((s) => <option key={s} value={s}>{s}×</option>)}
              </select>
            </label>
            <span className="font-mono text-[11px] text-text-muted">t = {simTime.toFixed(2)} s · {pinCount} pin(s) high</span>
            <Tooltip label={emulator!.note}>
              <span tabIndex={0}><Badge tone="info">Emulated {build!.mcu} running build {build!.id.slice(-6)}</Badge></span>
            </Tooltip>
            <Tooltip label="Save what the emulator showed as a test record (marked as simulation, outcome inconclusive)">
              <span><Button size="xs" variant="secondary" disabled={!runner.current || record.isPending} onClick={() => record.mutate()}><ClipboardCheck size={12} /> {record.isSuccess ? "Recorded" : "Record result"}</Button></span>
            </Tooltip>
          </>
        ) : (
          <Badge tone="warning">
            {!cfg
              ? "Hardware not identified yet (Firmware → Identify hardware)"
              : !build
                ? "Build the firmware first (Firmware → Build)"
                : `No emulator for ${build.mcu} (${build.artifactName ?? "no artifact"}) yet. Flow view still works; test on the real hardware.`}
          </Badge>
        )}
      </div>
      {error && <div role="alert" className="border-b border-error/30 bg-error/10 px-4 py-2 text-xs text-error">{error}</div>}

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          {view === "circuit" ? (
            <CircuitView circuit={circuit} flow={mode === "flow"} pins={mode === "firmware" ? pins : null} />
          ) : (
            <ModelViewer assembly={assembly} litParts={mode === "firmware" ? lit : undefined} title="simulation" />
          )}
        </div>
        {mode === "firmware" && (
          <aside className="flex w-72 shrink-0 flex-col border-l border-border-subtle bg-bg-sidebar" aria-label="Simulator output">
            <div className="px-3 py-2 text-[11px] font-medium text-text-muted">Pins</div>
            <div className="grid max-h-56 grid-cols-5 gap-1 overflow-y-auto px-3 pb-3 font-mono text-[10px]">
              {(runner.current?.pinNames ?? []).map((p) => (
                <span key={p} className={cn("rounded px-1 py-0.5 text-center transition-colors duration-100", pins?.[p] === "high" ? "bg-success/20 text-success" : pins?.[p] === "low" ? "bg-bg-elevated text-text-secondary" : "text-text-muted")}>{p}</span>
              ))}
            </div>
            <div className="border-t border-border-subtle px-3 py-2 text-[11px] font-medium text-text-muted">{runner.current?.serialLabel ?? "Serial"} (any baud rate)</div>
            <div ref={consoleRef} role="log" aria-live="polite" className="min-h-0 flex-1 overflow-y-auto bg-bg-main px-3 py-2 font-mono text-[11px] leading-5 text-text-primary">
              {serial.length ? serial.map((l, i) => <div key={i} className="whitespace-pre-wrap break-all">{l}</div>) : <span className="text-text-muted">{running ? "No serial output yet" : "Run the firmware to see Serial output"}</span>}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
