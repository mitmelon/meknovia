import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Microscope, Plus, Save, ScanSearch, Square, Trash2, X } from "lucide-react";
import {
  MODULE_EVIDENCE, MODULE_ROLES, MODULE_STATUSES, MODULES_PATH, MODULES_PROPOSAL_PATH, emptyModuleModel, moduleModelSchema,
  type HardwareModule, type ModuleModel,
} from "@meknovia/shared";
import { api, ApiError } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { Badge, Button, EmptyState, PanelHeader } from "../../components/ui.js";
import { useAssets } from "../workspace/useProjectData.js";
import { useCreateFile, useFileByPath, useSaveFile } from "../files/useFiles.js";

const EVIDENCE_TEXT: Record<string, string> = {
  read: "read on the board or in a document",
  photo: "judged from the photo",
  assumed: "assumed: general knowledge, not checked",
  measured: "measured",
};
const EVIDENCE_TONE = { read: "success", photo: "info", assumed: "warning", measured: "success" } as const;
const STATUS_RING: Record<string, string> = { unknown: "border-accent-primary/70", ok: "border-success", suspect: "border-warning", failed: "border-error" };

function parse(content: string | undefined): ModuleModel | null {
  if (!content) return null;
  try {
    const r = moduleModelSchema.safeParse(JSON.parse(content));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}
const slug = (s: string, taken: Set<string>) => {
  const base = s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "module";
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
};

/**
 * Hardware explorer: a board split into modules, with an explanation and a hint
 * for each, and how each claim is known. An agent can propose the split from a
 * photo; nothing it proposes counts until the user accepts it.
 */
export function ExplorerPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const assets = useAssets(projectId);
  // Your own photos first: an AI render is not evidence of what the board looks like.
  const photos = useMemo(() => (assets.data ?? []).filter((a) => a.fileKind === "image").sort((a, b) => Number(a.kind !== "original_upload") - Number(b.kind !== "original_upload")), [assets.data]);
  const model = useFileByPath(projectId, MODULES_PATH);
  const proposal = useFileByPath(projectId, MODULES_PROPOSAL_PATH);
  const create = useCreateFile(projectId);
  const save = useSaveFile(projectId);

  const [draft, setDraft] = useState<ModuleModel>(emptyModuleModel());
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [rubber, setRubber] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<number | null>(null); // proposal revision when the request was made
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  const saved = useMemo(() => parse(model.file.data?.content), [model.file.data?.content]);
  const proposed = useMemo(() => parse(proposal.file.data?.content), [proposal.file.data?.content]);
  useEffect(() => {
    if (!dirty) setDraft(saved ?? emptyModuleModel());
  }, [saved, dirty]);
  useEffect(() => {
    if (!photo && photos[0]) setPhoto(photos[0].id);
  }, [photos, photo]);

  // After asking the agent, look for the proposal to appear.
  useEffect(() => {
    if (waiting === null) return;
    const started = Date.now();
    const t = setInterval(() => {
      void qc.invalidateQueries({ queryKey: ["files", projectId] });
      if (Date.now() - started > 4 * 60_000) { setWaiting(null); setError("The agent has not answered yet. Check the activity panel for the task."); }
    }, 3000);
    return () => clearInterval(t);
  }, [waiting, qc, projectId]);
  useEffect(() => {
    if (waiting !== null && (proposal.entry?.revision ?? 0) > waiting) { setWaiting(null); setNote("The agent's proposal is ready below. Nothing changes until you accept it."); }
  }, [proposal.entry?.revision, waiting]);

  const change = (m: ModuleModel) => { setDraft(m); setDirty(true); };
  const sel = draft.modules.find((m) => m.id === selected);
  const patch = (id: string, p: Partial<HardwareModule>) => change({ ...draft, modules: draft.modules.map((m) => (m.id === id ? { ...m, ...p } : m)) });
  const valid = moduleModelSchema.safeParse(draft);

  const addModule = () => {
    const id = slug("module", new Set(draft.modules.map((m) => m.id)));
    change({ ...draft, modules: [...draft.modules, { id, name: "New module", role: "other", explanation: "", hint: "", parts: [], evidence: "assumed", status: "unknown", notes: "" }] });
    setSelected(id);
  };
  const removeModule = (id: string) => {
    change({ ...draft, modules: draft.modules.filter((m) => m.id !== id), connections: draft.connections.filter((c) => c.from !== id && c.to !== id) });
    setSelected(null);
  };

  const persist = async (m: ModuleModel) => {
    const content = `${JSON.stringify(m, null, 2)}\n`;
    if (model.file.data) await save.mutateAsync({ fileId: model.file.data.id, content, baseRevision: model.file.data.revision, message: "Edit module model" });
    else await create.mutateAsync({ path: MODULES_PATH, content });
  };
  const doSave = async () => {
    setError(null);
    try { await persist({ ...draft, source: "user" }); setDirty(false); } catch (e) { setError(e instanceof Error ? e.message : "Could not save."); }
  };
  const accept = async () => {
    if (!proposed) return;
    if (saved && saved.modules.length && !window.confirm("Replace the current module model with the agent's proposal? The old version stays in the file's history.")) return;
    setError(null);
    try { await persist(proposed); setDirty(false); await dismiss(); setNote("Accepted. The agent's modules are now yours to edit; evidence labels stay as the agent set them."); } catch (e) { setError(e instanceof Error ? e.message : "Could not accept."); }
  };
  const dismiss = async () => {
    if (!proposal.entry) return;
    await api.delete(`/projects/${projectId}/files/${proposal.entry.id}`);
    await qc.invalidateQueries({ queryKey: ["files", projectId] });
  };
  const ask = async () => {
    setError(null); setNote(null);
    if (!photo) return setError("Upload a photo of the board first (Files → Photos & sketches).");
    try {
      setWaiting(proposal.entry?.revision ?? 0);
      await api.post(`/projects/${projectId}/modules/analyze`, { assetIds: [photo] });
    } catch (e) {
      setWaiting(null);
      setError(e instanceof ApiError ? e.message : "Could not ask the agent.");
    }
  };

  // Draw a region on the photo for the selected module.
  const point = (e: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const onDown = (e: React.PointerEvent) => { if (drawing && sel) { drag.current = point(e); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const p = point(e), a = drag.current;
    setRubber({ x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) });
  };
  const onUp = () => {
    if (drag.current && rubber && rubber.w > 0.01 && rubber.h > 0.01 && sel && photo) patch(sel.id, { region: { asset: photo, ...rubber } });
    drag.current = null; setRubber(null); setDrawing(false);
  };

  const visible = draft.modules.filter((m) => m.region?.asset === photo);
  const empty = draft.modules.length === 0 && !proposed;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader
        icon={Microscope}
        title="Module explorer"
        subtitle="Split a board into modules, learn what each does, and keep track of what you know and how you know it."
        actions={<Button size="sm" variant="secondary" onClick={ask} disabled={waiting !== null}><ScanSearch size={14} /> {waiting !== null ? "Agent is looking…" : "Ask the agent to split this board"}</Button>}
      />
      {(note || error) && <p role={error ? "alert" : "status"} className={cn("mx-4 mb-2 text-xs", error ? "text-error" : "text-text-secondary")}>{error ?? note}</p>}
      {proposed && (
        <div className="mx-4 mb-2 rounded-lg border border-accent-primary/40 bg-bg-panel p-3 text-xs" aria-label="Agent proposal">
          <div className="font-medium">The agent proposed {proposed.modules.length} module(s){proposed.board ? ` for "${proposed.board}"` : ""}</div>
          <p className="mt-0.5 text-text-muted">This is a suggestion from a photo, not a test of the board. Check it before accepting; you can edit everything afterwards.</p>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {proposed.modules.map((m) => (
              <li key={m.id} className="flex items-center gap-1.5"><Badge tone={EVIDENCE_TONE[m.evidence]}>{m.evidence}</Badge><span className="font-medium">{m.name}</span><span className="truncate text-text-muted">{m.explanation}</span></li>
            ))}
          </ul>
          <div className="mt-2 flex gap-1.5">
            <Button size="xs" variant="primary" onClick={accept}><Check size={12} /> Accept</Button>
            <Button size="xs" variant="ghost" onClick={() => void dismiss()}><X size={12} /> Dismiss</Button>
          </div>
        </div>
      )}
      {empty ? (
        <div className="flex-1">
          <EmptyState icon={Microscope} title="No modules yet" className="pt-16">
            Upload a photo of the board, then ask the agent to propose a split, or add modules yourself. Reading a connected device and finding the failing part is not built yet.
            <div className="mt-3"><Button size="sm" variant="secondary" onClick={addModule}><Plus size={14} /> Add a module</Button></div>
          </EmptyState>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col overflow-auto p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <select aria-label="Photo" value={photo ?? ""} onChange={(e) => setPhoto(e.target.value)} className="rounded border border-border-subtle bg-bg-workspace px-1.5 py-1">
                {photos.length === 0 && <option value="">No photos uploaded</option>}
                {photos.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <Button size="xs" variant={drawing ? "primary" : "secondary"} disabled={!sel || !photo} onClick={() => setDrawing((d) => !d)}><Square size={12} /> {drawing ? "Drag on the photo…" : "Mark where it is"}</Button>
              <span className="text-text-muted">{sel ? `Selected: ${sel.name}` : "Select a module to mark it on the photo."}</span>
            </div>
            {photo ? (
              <div ref={stage} className={cn("relative inline-block max-w-full select-none self-start", drawing && "cursor-crosshair")} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
                <img src={`/api/v1/projects/${projectId}/assets/${photo}/content`} alt="Board" draggable={false} className="block max-h-[70vh] max-w-full rounded border border-border-subtle" />
                {visible.map((m) => (
                  <button
                    key={m.id} type="button" onClick={(e) => { e.stopPropagation(); setSelected(m.id); }} aria-label={`Module ${m.name}`}
                    className={cn("absolute rounded-sm border-2 bg-black/0 hover:bg-white/10", STATUS_RING[m.status], selected === m.id && "bg-white/15 ring-2 ring-white")}
                    style={{ left: `${m.region!.x * 100}%`, top: `${m.region!.y * 100}%`, width: `${m.region!.w * 100}%`, height: `${m.region!.h * 100}%` }}
                  >
                    <span className="absolute -top-5 left-0 whitespace-nowrap rounded bg-black/75 px-1 text-[10px] text-white">{m.name}</span>
                  </button>
                ))}
                {rubber && <div className="pointer-events-none absolute border-2 border-dashed border-accent-primary" style={{ left: `${rubber.x * 100}%`, top: `${rubber.y * 100}%`, width: `${rubber.w * 100}%`, height: `${rubber.h * 100}%` }} />}
              </div>
            ) : (
              <p className="text-xs text-text-muted">Upload a photo of the board in Files to mark modules on it.</p>
            )}
            {draft.facts.length > 0 && (
              <table className="mt-3 w-full max-w-xl text-xs"><tbody>
                {draft.facts.map((f, i) => (
                  <tr key={i} className="border-t border-border-subtle"><td className="py-1 pr-2 text-text-muted">{f.label}</td><td className="py-1 pr-2 font-mono">{f.value}</td><td className="py-1"><Badge tone={EVIDENCE_TONE[f.evidence]}>{f.evidence}</Badge></td></tr>
                ))}
              </tbody></table>
            )}
          </div>

          <aside className="w-80 shrink-0 overflow-y-auto border-l border-border-subtle bg-bg-panel p-2 text-xs" aria-label="Modules">
            <div className="mb-1.5 flex items-center gap-1.5">
              <span className="font-medium">Modules ({draft.modules.length})</span>
              <div className="flex-1" />
              <Button size="xs" variant="ghost" onClick={addModule}><Plus size={12} /> Add</Button>
              <Button size="xs" variant="primary" disabled={!dirty || !valid.success || save.isPending || create.isPending} onClick={() => void doSave()}><Save size={12} /> {dirty ? "Save" : "Saved"}</Button>
            </div>
            <ul className="space-y-px">
              {draft.modules.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => setSelected(m.id)} className={cn("focus-ring flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left", selected === m.id ? "bg-bg-elevated" : "hover:bg-bg-elevated")}>
                    <span className="truncate">{m.name}</span>
                    <span className="ml-auto text-[10px] text-text-muted">{m.role}</span>
                  </button>
                </li>
              ))}
            </ul>
            {sel && (
              <div className="mt-3 space-y-1.5 border-t border-border-subtle pt-2">
                <Field label="Name"><input value={sel.name} onChange={(e) => patch(sel.id, { name: e.target.value })} className="input w-full" /></Field>
                <Field label="Role">
                  <select value={sel.role} onChange={(e) => patch(sel.id, { role: e.target.value as HardwareModule["role"] })} className="input w-full">{MODULE_ROLES.map((r) => <option key={r}>{r}</option>)}</select>
                </Field>
                <Field label="What it does"><textarea value={sel.explanation} onChange={(e) => patch(sel.id, { explanation: e.target.value })} rows={3} className="input w-full" /></Field>
                <Field label="What to look at or check"><textarea value={sel.hint} onChange={(e) => patch(sel.id, { hint: e.target.value })} rows={2} className="input w-full" /></Field>
                <Field label="Parts (comma separated)"><input value={sel.parts.join(", ")} onChange={(e) => patch(sel.id, { parts: e.target.value.split(",").map((p) => p.trim()).filter(Boolean).slice(0, 12) })} className="input w-full" /></Field>
                <Field label="How do you know?">
                  <select value={sel.evidence} onChange={(e) => patch(sel.id, { evidence: e.target.value as HardwareModule["evidence"] })} className="input w-full">{MODULE_EVIDENCE.map((r) => <option key={r} value={r}>{r}: {EVIDENCE_TEXT[r]}</option>)}</select>
                </Field>
                <Field label="Condition (your own finding)">
                  <select value={sel.status} onChange={(e) => patch(sel.id, { status: e.target.value as HardwareModule["status"] })} className="input w-full">{MODULE_STATUSES.map((r) => <option key={r}>{r}</option>)}</select>
                </Field>
                <Field label="Notes"><textarea value={sel.notes} onChange={(e) => patch(sel.id, { notes: e.target.value })} rows={2} className="input w-full" /></Field>
                <Connections draft={draft} id={sel.id} onChange={change} />
                <Button size="xs" variant="ghost" onClick={() => removeModule(sel.id)}><Trash2 size={12} /> Delete module</Button>
              </div>
            )}
            {!valid.success && <p className="mt-2 text-warning">{valid.error.issues[0]?.message}</p>}
          </aside>
        </div>
      )}
    </div>
  );
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block"><span className="text-text-muted">{label}</span>{children}</label>
);

function Connections({ draft, id, onChange }: { draft: ModuleModel; id: string; onChange: (m: ModuleModel) => void }) {
  const [to, setTo] = useState("");
  const [signal, setSignal] = useState("");
  const name = (i: string) => draft.modules.find((m) => m.id === i)?.name ?? i;
  const mine = draft.connections.filter((c) => c.from === id || c.to === id);
  return (
    <div>
      <div className="text-text-muted">Connected to</div>
      <ul className="space-y-0.5">
        {mine.map((c, i) => (
          <li key={i} className="flex items-center gap-1"><span>{c.from === id ? `→ ${name(c.to)}` : `← ${name(c.from)}`}{c.signal ? ` (${c.signal})` : ""}</span>
            <button type="button" aria-label="Remove connection" className="ml-auto text-text-muted hover:text-error" onClick={() => onChange({ ...draft, connections: draft.connections.filter((x) => x !== c) })}><X size={12} /></button></li>
        ))}
      </ul>
      <div className="mt-1 flex gap-1">
        <select aria-label="Connect to" value={to} onChange={(e) => setTo(e.target.value)} className="input min-w-0 flex-1"><option value="">Connect to…</option>{draft.modules.filter((m) => m.id !== id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <input aria-label="Signal" placeholder="signal" value={signal} onChange={(e) => setSignal(e.target.value)} className="input w-20" />
        <Button size="xs" variant="secondary" disabled={!to} onClick={() => { onChange({ ...draft, connections: [...draft.connections, { from: id, to, signal: signal.slice(0, 60) }] }); setTo(""); setSignal(""); }}>Add</Button>
      </div>
    </div>
  );
}
