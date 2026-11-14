import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CircleAlert, Info, Plus, RotateCcw, Save } from "lucide-react";
import { addComponent, checkCircuit, partCatalog, type Circuit, type CircuitIssue, type PartDef, type ProjectFile } from "@meknovia/shared";
import { Badge, Button } from "../../components/ui.js";
import { cn } from "../../lib/cn.js";
import { useSaveFile } from "../files/useFiles.js";
import { usePluginParts } from "../plugins/usePlugins.js";
import { CircuitView } from "./CircuitView.js";

const ICON = { error: CircleAlert, warning: AlertTriangle, info: Info } as const;
const TONE = { error: "text-error", warning: "text-warning", info: "text-text-muted" } as const;

/**
 * Edit hardware/circuit.json: add parts, drag to wire pins, Delete removes the
 * selection. Findings are rule checks, not a simulation.
 */
export function CircuitEditor({ projectId, file, circuit, extraParts: extra }: { projectId: string; file: ProjectFile; circuit: Circuit; extraParts?: PartDef[] }) {
  const pluginParts = usePluginParts();
  const extraParts = useMemo(() => extra ?? pluginParts, [extra, pluginParts]);
  const [draft, setDraft] = useState<Circuit>(circuit);
  const [dirty, setDirty] = useState(false);
  const [type, setType] = useState("led");
  const save = useSaveFile(projectId);
  const catalog = useMemo(() => partCatalog(extraParts), [extraParts]);

  // A newer saved revision (from elsewhere) replaces the draft only when nothing is unsaved.
  useEffect(() => {
    if (!dirty) setDraft(circuit);
  }, [circuit, dirty]);

  const issues: CircuitIssue[] = useMemo(() => checkCircuit(draft), [draft]);
  const change = (c: Circuit) => { setDraft(c); setDirty(true); };
  const add = () => {
    const def = catalog.find((d) => d.type === type);
    if (!def) return;
    const n = draft.components.length;
    try {
      const k = Math.max(0, n - 1);
      change(addComponent(draft, def, { x: 300 + Math.floor(k / 4) * 200, y: (k % 4) * 120 }).circuit);
    } catch (e) {
      console.error(e);
    }
  };
  const doSave = () =>
    save.mutate(
      { fileId: file.id, content: JSON.stringify(draft, null, 2), baseRevision: file.revision, message: "Edit circuit" },
      { onSuccess: () => setDirty(false) },
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-subtle bg-bg-panel px-3 py-1.5 text-xs">
        <select
          aria-label="Part to add"
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="rounded border border-border-subtle bg-bg-workspace px-1.5 py-1 text-xs"
        >
          {catalog.map((d) => <option key={d.type} value={d.type}>{d.label}{d.source ? ` (${d.source})` : ""}</option>)}
        </select>
        <Button size="xs" variant="secondary" onClick={add}><Plus size={12} /> Add part</Button>
        <span className="text-text-muted">Drag from a pin to another pin to wire. Select + Delete removes.</span>
        <div className="flex-1" />
        {save.isError && <Badge tone="error">{save.error instanceof Error ? save.error.message : "Save failed"}</Badge>}
        {dirty && <Button size="xs" variant="ghost" onClick={() => { setDraft(circuit); setDirty(false); }}><RotateCcw size={12} /> Discard</Button>}
        <Button size="xs" variant="primary" disabled={!dirty || save.isPending} onClick={doSave}><Save size={12} /> {save.isPending ? "Saving…" : dirty ? "Save" : "Saved"}</Button>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <CircuitView circuit={draft} flow onChange={change} issues={issues} />
        </div>
        <aside className="w-64 shrink-0 overflow-y-auto border-l border-border-subtle bg-bg-panel p-2 text-xs" aria-label="Circuit checks">
          <div className="mb-1 font-medium text-text-primary">Checks</div>
          <p className="mb-2 text-[11px] text-text-muted">Wiring rules only. This does not simulate the circuit or prove it works.</p>
          {issues.length === 0 && <p className="text-text-secondary">No problems found by these rules.</p>}
          <ul className="space-y-1.5">
            {issues.map((i) => {
              const Icon = ICON[i.severity];
              return (
                <li key={i.id} className="flex gap-1.5">
                  <Icon size={13} className={cn("mt-0.5 shrink-0", TONE[i.severity])} />
                  <span className="text-text-secondary">{i.message}</span>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </div>
  );
}
