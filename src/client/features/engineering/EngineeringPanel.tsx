import { useMemo, useState } from "react";
import { Box, CircuitBoard, Cpu, Download, FileText, Loader2, Receipt, ShieldCheck, Sparkles, X } from "lucide-react";
import { assemblySchema, priceListSchema, priceListTotals, type Assembly, type ProjectFileEntry } from "@meknovia/shared";
import { ApiError } from "../../lib/api.js";
import { useAiStatus } from "../../hooks/useAiStatus.js";
import { useWorkspace, fileTab } from "../../state/workspace.js";
import { Badge, Button, EmptyState, PanelHeader } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";
import type { TaskRow } from "../../hooks/useTaskStream.js";
import { FileStatus } from "../files/FileStatus.js";
import { useFileByPath, useFileList, useQueueTask } from "../files/useFiles.js";
import { ModelViewer } from "../cad/ModelViewer.js";
import { LIBRARY, PART_SOURCE_LABELS, partSource } from "../cad/library.js";

const KIT: { path: string; title: string; desc: string; icon: typeof Box; cls: string }[] = [
  { path: "README.md", title: "Project spec", desc: "How it works, wiring, assembly, flashing", icon: FileText, cls: "text-information" },
  { path: "bom/price-list.json", title: "Hardware price list", desc: "Parts, quantities, suppliers, buy links", icon: Receipt, cls: "text-success" },
  { path: "hardware/circuit.json", title: "Circuit", desc: "Components, pins and nets as a live diagram", icon: CircuitBoard, cls: "text-information" },
  { path: "cad/assembly.json", title: "3D assembly & enclosure", desc: "Part layout and a 3D-printable case", icon: Box, cls: "text-accent-text" },
  { path: "firmware/main/main.ino", title: "Firmware", desc: "Board code, compiled in a sandbox", icon: Cpu, cls: "text-accent-text" },
  { path: "docs/test-plan.md", title: "Test plan", desc: "What to check, simulated and on hardware", icon: ShieldCheck, cls: "text-warning" },
];

/** The project's engineering kit: every artifact as a real, editable file. */
export function EngineeringPanel({ projectId, tasks }: { projectId: string; tasks: TaskRow[] }) {
  const files = useFileList(projectId);
  const ai = useAiStatus();
  const gen = useQueueTask(projectId, "/generate-files");
  const set = useWorkspace((s) => s.set);
  const open = useWorkspace((s) => s.open);
  const running = tasks.find((t) => t.taskType === "engineering-generation" && (t.status === "pending" || t.status === "active"));
  const last = tasks.find((t) => t.taskType === "engineering-generation" && (t.status === "completed" || t.status === "failed"));
  const byPath = new Map((files.data ?? []).map((f) => [f.path, f]));

  return (
    <div className="anim-rise mx-auto max-w-5xl">
      <PanelHeader
        icon={CircuitBoard}
        title="Engineering"
        subtitle="Everything needed to build this project, as files you can open, edit, version and export."
        actions={
          <Tooltip label={ai.data?.anyAvailable ? "The agent designs the circuit, parts list, enclosure and firmware. Existing files get a new revision; nothing is lost." : "No AI provider: creates labelled starter templates you can fill in"}>
            <span>
              <Button size="sm" disabled={!!running || gen.isPending} onClick={() => gen.mutate(undefined, { onSuccess: () => set({ bottomOpen: true, bottomTab: "activity" }) })}>
                {running ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {running ? running.message ?? "Generating…" : byPath.size ? "Regenerate project files" : "Generate project files"}
              </Button>
            </span>
          </Tooltip>
        }
      />
      {gen.isError && <p role="alert" className="mb-4 text-xs text-error">{(gen.error as ApiError).message}</p>}
      {last && !running && <p className={`mb-4 text-xs ${last.status === "failed" ? "text-error" : "text-text-muted"}`}>Last run: {last.status === "failed" ? last.error : last.message}</p>}

      <div className="stagger mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {KIT.map((k) => {
          const f = byPath.get(k.path);
          return (
            <button
              key={k.path}
              type="button"
              disabled={!f}
              onClick={() => f && open(projectId, fileTab(f.id))}
              className="focus-ring group rounded-lg border border-border-subtle bg-bg-panel p-4 text-left transition-all duration-200 enabled:hover:-translate-y-0.5 enabled:hover:border-accent-primary/40 disabled:opacity-60"
            >
              <div className="flex items-center gap-2">
                <k.icon size={18} className={`${k.cls} transition-transform group-enabled:group-hover:scale-110`} />
                <span className="text-sm font-medium">{k.title}</span>
              </div>
              <p className="mt-1 text-xs text-text-secondary">{k.desc}</p>
              <div className="mt-3 flex items-center gap-2 text-[11px]">
                {f ? <><FileStatus verification={f.verification} origin={f.origin} /><span className="font-mono text-text-muted">r{f.revision}</span></> : <span className="text-text-muted">not created yet</span>}
              </div>
              {k.path === "bom/price-list.json" && f && <PriceSummary projectId={projectId} />}
            </button>
          );
        })}
      </div>

      <ComponentInspector projectId={projectId} />
    </div>
  );
}

function PriceSummary({ projectId }: { projectId: string }) {
  const { file } = useFileByPath(projectId, "bom/price-list.json");
  const t = useMemo(() => {
    try {
      const pl = priceListSchema.parse(JSON.parse(file.data?.content ?? ""));
      return { ...priceListTotals(pl), currency: pl.currency, n: pl.items.length };
    } catch {
      return null;
    }
  }, [file.data]);
  if (!t) return null;
  return (
    <div className="mt-2 font-mono text-xs">
      <span className="text-accent-text">{t.total.toFixed(2)} {t.currency}</span>
      <span className="text-text-muted"> · {t.n} lines{t.unpriced ? ` · ${t.unpriced} unpriced` : ""}{t.otherCurrency.length ? ` · ${t.otherCurrency.length} in another currency (not totalled)` : ""}</span>
    </div>
  );
}

/** Inspect any part of the project in 3D on its own. */
function ComponentInspector({ projectId }: { projectId: string }) {
  const { file } = useFileByPath(projectId, "cad/assembly.json");
  const [inspect, setInspect] = useState<Assembly["parts"][number] | null>(null);
  const assembly = useMemo<Assembly | null>(() => {
    try {
      return assemblySchema.parse(JSON.parse(file.data?.content ?? ""));
    } catch {
      return null;
    }
  }, [file.data]);
  const parts = assembly?.parts ?? [];

  return (
    <section>
      <h3 className="mb-3 text-[11px] font-medium text-text-muted">Components in 3D</h3>
      {!parts.length ? (
        <EmptyState icon={Box} title="No 3D parts yet">Parts appear here once <code className="font-mono">cad/assembly.json</code> lists them.</EmptyState>
      ) : (
        <ul className="stagger grid grid-cols-2 gap-2 sm:grid-cols-4">
          {parts.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setInspect(p)} className="focus-ring w-full rounded-lg border border-border-subtle bg-bg-panel p-3 text-left text-xs transition-all hover:-translate-y-0.5 hover:border-accent-primary/40">
                <Box size={16} className="mb-1.5 text-accent-text" />
                <div className="truncate font-medium">{p.label}</div>
                <div className="truncate text-[10px] text-text-muted">{PART_SOURCE_LABELS[partSource(p)]}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {inspect && (
        <div className="anim-fade fixed inset-0 z-[80] flex bg-black/70 backdrop-blur-sm" onMouseDown={() => setInspect(null)} role="dialog" aria-modal="true" aria-label={`3D: ${inspect.label}`}>
          <div className="anim-pop m-auto flex h-[78vh] w-[min(1000px,94vw)] flex-col overflow-hidden rounded-xl border border-border-subtle bg-bg-panel" onMouseDown={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-border-subtle px-4 py-2 text-sm">
              <Box size={15} className="text-accent-text" /> {inspect.label}
              <Badge className="ml-2">
                {inspect.size ? `${inspect.size.join(" × ")} mm` : inspect.model && LIBRARY[inspect.model] ? LIBRARY[inspect.model]!.size : "size unknown"}
              </Badge>
              <button type="button" aria-label="Close" onClick={() => setInspect(null)} className="focus-ring ml-auto rounded p-1 text-text-muted hover:text-text-primary"><X size={16} /></button>
            </div>
            <div className="min-h-0 flex-1"><ModelViewer single={inspect} title={inspect.label} /></div>
          </div>
        </div>
      )}
    </section>
  );
}

/** Export the whole project as a ZIP dossier. */
export function DocumentationPanel({ projectId, entries }: { projectId: string; entries: ProjectFileEntry[] }) {
  const counts = entries.reduce<Record<string, number>>((acc, f) => ((acc[f.verification] = (acc[f.verification] ?? 0) + 1), acc), {});
  return (
    <div className="anim-rise mx-auto max-w-3xl">
      <PanelHeader icon={FileText} title="Documentation & export" subtitle="Download everything as one ZIP: project files, original uploads, research, a CSV price list and a dossier that states what is generated, compiled or verified." />
      <div className="rounded-lg border border-border-subtle bg-bg-panel p-5">
        <div className="mb-4 flex flex-wrap gap-2 text-xs">
          {Object.entries(counts).map(([k, n]) => <Badge key={k}>{n} {k}</Badge>)}
          {!entries.length && <span className="text-text-muted">No project files yet. The export will contain the brief, uploads and research only.</span>}
        </div>
        <a href={`/api/v1/projects/${projectId}/export`} className="focus-ring inline-flex h-9 items-center gap-2 rounded-md bg-accent-primary px-4 text-sm font-medium text-on-accent transition-colors hover:bg-accent-hover">
          <Download size={15} /> Export project (.zip)
        </a>
        <p className="mt-3 text-[11px] text-text-muted">Generated content is guidance, not certified engineering. The dossier says which files were checked and how.</p>
      </div>
    </div>
  );
}
