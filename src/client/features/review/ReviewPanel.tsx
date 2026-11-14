import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ClipboardCheck, Download, FileUp, MessageSquarePlus, Plus, Save, Trash2 } from "lucide-react";
import { REVIEW_PATH, emptyReview, reviewSchema, type Review } from "@meknovia/shared";
import { ApiError } from "../../lib/api.js";
import { importReview } from "../../lib/import.js";
import { timeAgo } from "../../lib/format.js";
import { useAuthStore } from "../../state/auth.js";
import { fileTab, useWorkspace } from "../../state/workspace.js";
import { Badge, Button, EmptyState, IconButton, PanelHeader, Skeleton } from "../../components/ui.js";
import { SaveState } from "../workspace/panels/OverviewPanel.js";
import { HandInToClass } from "../classes/HandInToClass.js";
import { useCreateFile, useFileByPath, useFileList, useSaveFile } from "../files/useFiles.js";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Marks and feedback live in the project as `review/feedback.json`, so they
 * travel with an export. A lecturer imports a hand-in, reviews it here,
 * exports it back; the student attaches the returned ZIP to their own project.
 */
export function ReviewPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const { entry, file, listLoading } = useFileByPath(projectId, REVIEW_PATH);
  const files = useFileList(projectId);
  const create = useCreateFile(projectId);
  const save = useSaveFile(projectId);
  const open = useWorkspace((s) => s.open);
  const zipInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Review | null>(null);
  const [base, setBase] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newComment, setNewComment] = useState({ text: "", path: "", line: "" });

  const parsed = useMemo(() => {
    if (!file.data) return null;
    try {
      return reviewSchema.safeParse(JSON.parse(file.data.content));
    } catch {
      return null;
    }
  }, [file.data]);
  const stored = parsed?.success ? parsed.data : null;

  useEffect(() => {
    if (stored && file.data && (draft === null || file.data.revision !== base) && (draft === null || same(draft, stored) || file.data.revision > base)) {
      setDraft(stored);
      setBase(file.data.revision);
    }
  }, [file.data?.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!draft && !!stored && !same(draft, stored);
  const set = (patch: Partial<Review>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const unresolved = draft?.comments.filter((c) => !c.resolved).length ?? 0;

  async function start() {
    setError(null);
    try {
      await create.mutateAsync({ path: REVIEW_PATH, content: `${JSON.stringify(emptyReview(user?.displayName ?? ""), null, 2)}\n` });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't start the review");
    }
  }
  async function persist(next: Review | null = draft) {
    if (!next || !file.data) return;
    setError(null);
    try {
      const out = await save.mutateAsync({ fileId: file.data.id, content: `${JSON.stringify({ ...next, updatedAt: new Date().toISOString() }, null, 2)}\n`, baseRevision: file.data.revision, message: "Updated review" });
      setBase(out.revision);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't save");
    }
  }
  async function attach(f: File | undefined) {
    if (!f) return;
    setError(null);
    setNote(null);
    try {
      const r = await importReview(projectId, f);
      setNote(`Feedback from ${r.reviewer.name || "the reviewer"} attached.`);
      setDraft(null);
      await qc.invalidateQueries({ queryKey: ["files", projectId] });
      await qc.invalidateQueries({ queryKey: ["file", projectId] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't read that ZIP");
    } finally {
      if (zipInput.current) zipInput.current.value = "";
    }
  }
  const exportLink = (
    <a href={`/api/v1/projects/${projectId}/export`} className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-full bg-bg-elevated px-3 text-xs font-medium hover:bg-bg-elevated/70">
      <Download size={13} /> Download ZIP
    </a>
  );

  return (
    <div className="anim-rise mx-auto max-w-3xl">
      <PanelHeader
        icon={ClipboardCheck}
        title="Review & feedback"
        subtitle="Marks and comments for this project. They are stored in the project (review/feedback.json), so they travel with the export: a lecturer imports a hand-in, marks it, and exports it back."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input ref={zipInput} type="file" accept=".zip,application/zip" hidden aria-label="Choose a returned ZIP with feedback" onChange={(e) => void attach(e.target.files?.[0])} />
            <Button size="sm" variant="secondary" onClick={() => zipInput.current?.click()}><FileUp size={14} /> Attach feedback from a ZIP</Button>
            {exportLink}
          </div>
        }
      />
      <HandInToClass projectId={projectId} />
      {note && <p role="status" className="mb-3 flex items-center gap-1.5 text-xs text-success"><Check size={13} /> {note}</p>}
      {error && <p role="alert" className="mb-3 text-xs text-error">{error}</p>}

      {listLoading || (entry && file.isPending) ? (
        <Skeleton className="h-48" />
      ) : !entry ? (
        <EmptyState icon={ClipboardCheck} title="No feedback on this project yet" action={<Button size="sm" onClick={() => void start()} disabled={create.isPending}>Start reviewing</Button>}>
          If you're a lecturer or mentor, import the student's ZIP, then start a review here. If you're the student, ask for the feedback ZIP back and attach it with the button above.
        </EmptyState>
      ) : !draft ? (
        <p role="alert" className="text-sm text-warning">The review file couldn't be read. It may have been edited by hand; open <button type="button" className="underline" onClick={() => entry && open(projectId, fileTab(entry.id))}>review/feedback.json</button> to fix it.</p>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={draft.status === "returned" ? "success" : "warning"}>{draft.status === "returned" ? "returned to the student" : "draft"}</Badge>
            {draft.mark && <span className="text-lg font-semibold">{draft.mark.score}/{draft.mark.outOf}{draft.mark.grade ? ` · ${draft.mark.grade}` : ""}</span>}
            <span className="text-xs text-text-muted">{unresolved} open comment{unresolved === 1 ? "" : "s"} · saved {stored ? timeAgo(stored.updatedAt) : ""}</span>
            <div className="flex-1" />
            <SaveState state={save.isPending ? "saving" : save.isError ? "error" : dirty ? "dirty" : "idle"} />
            <Button size="sm" disabled={!dirty || save.isPending} onClick={() => void persist()}><Save size={14} /> Save</Button>
          </div>

          <section className="rounded-xl border border-border-subtle bg-bg-panel p-4" aria-labelledby="rv-who">
            <h2 id="rv-who" className="mb-3 text-sm font-semibold">Reviewer</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs text-text-secondary">Name<input className="input mt-1" value={draft.reviewer.name} onChange={(e) => set({ reviewer: { ...draft.reviewer, name: e.target.value } })} maxLength={120} /></label>
              <label className="block text-xs text-text-secondary">Role<input className="input mt-1" placeholder="Lecturer, mentor…" value={draft.reviewer.role} onChange={(e) => set({ reviewer: { ...draft.reviewer, role: e.target.value } })} maxLength={80} /></label>
              <label className="block text-xs text-text-secondary">Status
                <select className="input mt-1" value={draft.status} onChange={(e) => set({ status: e.target.value as Review["status"] })}>
                  <option value="draft">Draft (still working)</option>
                  <option value="returned">Returned to the student</option>
                </select>
              </label>
            </div>
          </section>

          <section className="rounded-xl border border-border-subtle bg-bg-panel p-4" aria-labelledby="rv-mark">
            <h2 id="rv-mark" className="mb-3 text-sm font-semibold">Mark and summary</h2>
            <div className="mb-3 flex flex-wrap items-end gap-3">
              <label className="block text-xs text-text-secondary">Score<input type="number" min={0} className="input mt-1 w-24" aria-label="Score" value={draft.mark?.score ?? ""} onChange={(e) => set({ mark: e.target.value === "" ? null : { score: Number(e.target.value), outOf: draft.mark?.outOf ?? 100, grade: draft.mark?.grade ?? "" } })} /></label>
              <label className="block text-xs text-text-secondary">Out of<input type="number" min={1} className="input mt-1 w-24" aria-label="Out of" value={draft.mark?.outOf ?? 100} onChange={(e) => set({ mark: { score: draft.mark?.score ?? 0, outOf: Math.max(1, Number(e.target.value) || 100), grade: draft.mark?.grade ?? "" } })} /></label>
              <label className="block text-xs text-text-secondary">Grade<input className="input mt-1 w-24" aria-label="Grade" maxLength={20} value={draft.mark?.grade ?? ""} onChange={(e) => set({ mark: { score: draft.mark?.score ?? 0, outOf: draft.mark?.outOf ?? 100, grade: e.target.value } })} /></label>
              {draft.criteria.length > 0 && (
                <button type="button" className="focus-ring rounded px-2 py-1 text-xs text-accent-text hover:underline" onClick={() => {
                  const scored = draft.criteria.filter((c) => c.score != null);
                  set({ mark: { score: scored.reduce((n, c) => n + (c.score ?? 0), 0), outOf: draft.criteria.reduce((n, c) => n + c.outOf, 0) || 100, grade: draft.mark?.grade ?? "" } });
                }}>Total the criteria</button>
              )}
            </div>
            <label className="block text-xs text-text-secondary">Summary for the student
              <textarea className="input mt-1 min-h-[6rem] resize-y py-2" value={draft.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={8000} />
            </label>
          </section>

          <section className="rounded-xl border border-border-subtle bg-bg-panel p-4" aria-labelledby="rv-crit">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="rv-crit" className="text-sm font-semibold">Criteria</h2>
              <Button size="xs" variant="ghost" onClick={() => set({ criteria: [...draft.criteria, { name: "", score: null, outOf: 10, comment: "" }] })}><Plus size={12} /> Add criterion</Button>
            </div>
            {draft.criteria.length === 0 ? <p className="text-xs text-text-muted">Optional: mark against separate criteria, such as design, testing, safety, communication.</p> : (
              <ul className="space-y-2">
                {draft.criteria.map((c, i) => (
                  <li key={i} className="grid grid-cols-[1fr_5rem_5rem_auto] items-start gap-2">
                    <div>
                      <input className="input" aria-label="Criterion" placeholder="Criterion" value={c.name} onChange={(e) => set({ criteria: draft.criteria.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                      <input className="input mt-1" aria-label="Comment on criterion" placeholder="Comment" value={c.comment} onChange={(e) => set({ criteria: draft.criteria.map((x, j) => (j === i ? { ...x, comment: e.target.value } : x)) })} />
                    </div>
                    <input type="number" min={0} className="input" aria-label="Criterion score" placeholder="score" value={c.score ?? ""} onChange={(e) => set({ criteria: draft.criteria.map((x, j) => (j === i ? { ...x, score: e.target.value === "" ? null : Number(e.target.value) } : x)) })} />
                    <input type="number" min={0} className="input" aria-label="Criterion out of" value={c.outOf} onChange={(e) => set({ criteria: draft.criteria.map((x, j) => (j === i ? { ...x, outOf: Number(e.target.value) || 0 } : x)) })} />
                    <IconButton icon={Trash2} label="Remove criterion" className="h-9 w-9 hover:text-error" size={14} onClick={() => set({ criteria: draft.criteria.filter((_, j) => j !== i) })} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-border-subtle bg-bg-panel p-4" aria-labelledby="rv-cm">
            <h2 id="rv-cm" className="mb-3 text-sm font-semibold">Comments</h2>
            <ul className="mb-4 space-y-2">
              {draft.comments.map((c) => {
                const target = c.path ? files.data?.find((f) => f.path === c.path) : null;
                return (
                  <li key={c.id} className={`rounded-lg border border-border-subtle bg-bg-main p-3 text-sm ${c.resolved ? "opacity-60" : ""}`}>
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                      <span className="font-medium text-text-secondary">{c.author || draft.reviewer.name || "Reviewer"}</span>
                      <span>{timeAgo(c.createdAt)}</span>
                      {c.path && (
                        target
                          ? <button type="button" className="focus-ring rounded font-mono text-accent-text hover:underline" onClick={() => open(projectId, fileTab(target.id))}>{c.path}{c.line ? `:${c.line}` : ""}</button>
                          : <span className="font-mono">{c.path}{c.line ? `:${c.line}` : ""} (file not in this project)</span>
                      )}
                      <div className="flex-1" />
                      <label className="flex items-center gap-1"><input type="checkbox" checked={c.resolved} onChange={(e) => set({ comments: draft.comments.map((x) => (x.id === c.id ? { ...x, resolved: e.target.checked } : x)) })} className="h-3.5 w-3.5 accent-[var(--color-accent-primary)]" /> resolved</label>
                      <IconButton icon={Trash2} label="Delete comment" className="h-6 w-6 hover:text-error" size={12} onClick={() => set({ comments: draft.comments.filter((x) => x.id !== c.id) })} />
                    </div>
                    {/* Plain text on purpose: a comment shows exactly what was typed. */}
                    <p className="whitespace-pre-wrap break-words">{c.text}</p>
                  </li>
                );
              })}
              {draft.comments.length === 0 && <li className="text-xs text-text-muted">No comments yet.</li>}
            </ul>
            <form className="space-y-2" onSubmit={(e) => {
              e.preventDefault();
              if (!newComment.text.trim()) return;
              set({ comments: [...draft.comments, { id: uid(), path: newComment.path || null, line: newComment.line ? Math.max(1, Number(newComment.line) || 1) : null, text: newComment.text.trim(), author: draft.reviewer.name, createdAt: new Date().toISOString(), resolved: false }] });
              setNewComment({ text: "", path: "", line: "" });
            }}>
              <textarea aria-label="New comment" className="input min-h-[4rem] resize-y py-2" placeholder="Add a comment" value={newComment.text} onChange={(e) => setNewComment({ ...newComment, text: e.target.value })} maxLength={4000} />
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="About which file" className="input w-auto max-w-[16rem]" value={newComment.path} onChange={(e) => setNewComment({ ...newComment, path: e.target.value })}>
                  <option value="">The whole project</option>
                  {(files.data ?? []).filter((f) => f.path !== REVIEW_PATH).map((f) => <option key={f.id} value={f.path}>{f.path}</option>)}
                </select>
                <input aria-label="Line number" className="input w-24" inputMode="numeric" placeholder="line" disabled={!newComment.path} value={newComment.line} onChange={(e) => setNewComment({ ...newComment, line: e.target.value.replace(/\D/g, "") })} />
                <Button size="sm" type="submit" variant="secondary" disabled={!newComment.text.trim()}><MessageSquarePlus size={14} /> Add comment</Button>
              </div>
            </form>
          </section>
          <p className="text-[11px] text-text-muted">Marks and comments are whatever the reviewer typed. They aren't signed, so an exported review shows who it says it's from, not proof of who wrote it.</p>
        </div>
      )}
    </div>
  );
}
