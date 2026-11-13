import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FileText, GitFork, Trash2, TriangleAlert } from "lucide-react";
import {
  LICENSES, PUBLICATION_CATEGORIES, REPRODUCTION_RESULTS, VERIFICATION_LABELS,
  type PublicationComment, type PublicationDetail, type Reproduction,
} from "@meknovia/shared";
import { api, ApiError } from "../lib/api.js";
import { timeAgo } from "../lib/format.js";
import { Badge, Button, EmptyState, Skeleton } from "../components/ui.js";
import { Markdown } from "../components/Markdown.js";
import { LevelBadge } from "../features/community/bits.js";
import { useAuthStore } from "../state/auth.js";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : e ? "Something went wrong. Try again." : null);

export function Publication() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["community", "pub", slug], queryFn: () => api.get<PublicationDetail>(`/community/publications/${slug}`), retry: false });
  const [version, setVersion] = useState<number | undefined>();
  const [file, setFile] = useState<string | null>(null);
  const fork = useMutation({
    mutationFn: () => api.post<{ projectId: string }>(`/community/publications/${slug}/fork`, version ? { version } : {}),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["projects"] }); navigate(`/app/projects/${r.projectId}`); },
  });

  if (q.isPending) return <div className="mx-auto max-w-4xl space-y-4 p-8"><Skeleton className="h-10" /><Skeleton className="h-64" /></div>;
  if (q.isError) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <Link to="/app/discover" className="mb-6 inline-flex items-center gap-1 text-sm text-text-secondary hover:underline"><ArrowLeft size={14} /> Discover</Link>
        <EmptyState icon={FileText} title="This project isn't available">It may have been withdrawn by its author, or the link is wrong.</EmptyState>
      </div>
    );
  }
  const p = q.data;
  const hazards = p.hazards.filter((h) => h !== "none");
  const forkable = LICENSES[p.license].forkable;
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <Link to="/app/discover" className="mb-4 inline-flex items-center gap-1 text-sm text-text-secondary hover:underline"><ArrowLeft size={14} /> Discover</Link>
        <header className="mb-6">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{p.title}</h1>
            <LevelBadge level={p.verification} />
            {p.status === "withdrawn" && <Badge tone="warning">withdrawn: only you can see this</Badge>}
          </div>
          <p className="mt-2 text-sm text-text-secondary">{p.summary}</p>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
            <span>by {p.author.name}</span>
            <span>{PUBLICATION_CATEGORIES[p.category]}</span>
            <span>{LICENSES[p.license].label}</span>
            <span>version {p.version}, updated {timeAgo(p.updatedAt)}</span>
            {p.buildability != null && <span>buildability {p.buildability}/100</span>}
            {p.tags.map((t) => <Badge key={t}>{t}</Badge>)}
          </div>
          {p.forkedFrom && <p className="mt-3 text-xs text-text-secondary">Forked from <Link className="text-accent-text hover:underline" to={`/app/discover/${p.forkedFrom.slug}`}>{p.forkedFrom.title}</Link> by {p.forkedFrom.authorName} (version {p.forkedFrom.version}, {p.forkedFrom.license}).</p>}
        </header>

        {hazards.length > 0 && (
          <div role="note" className="mb-6 flex gap-3 rounded-lg border border-warning/30 bg-warning/5 p-4 text-sm">
            <TriangleAlert size={18} className="mt-0.5 shrink-0 text-warning" />
            <div>
              <div className="font-medium text-warning">Hazards flagged by the author</div>
              <div className="mt-1 flex flex-wrap gap-1">{hazards.map((h) => <Badge key={h} tone="warning">{h.replace(/_/g, " ")}</Badge>)}</div>
              <p className="mt-2 text-xs text-text-secondary">Shared designs aren't certified engineering advice. Don't build this unless you understand and can manage these hazards.</p>
            </div>
          </div>
        )}

        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-border-subtle bg-bg-panel p-4">
          <div className="min-w-0 flex-1 text-xs text-text-secondary">
            {forkable ? "Fork it to get your own private copy, with attribution kept. Nothing counts as tested or verified in your copy until you do it." : "The author published this as view-only, so it can't be forked."}
            <div className="mt-1 text-text-muted">{VERIFICATION_LABELS[p.verification].meaning}</div>
          </div>
          <select aria-label="Version to fork" className="input w-auto" value={version ?? p.version} onChange={(e) => setVersion(Number(e.target.value))}>
            {p.versions.map((v) => <option key={v.version} value={v.version}>Version {v.version}</option>)}
          </select>
          <Button disabled={!forkable || fork.isPending || p.status !== "published"} onClick={() => fork.mutate()}><GitFork size={14} /> Fork</Button>
          {fork.isError && <p role="alert" className="w-full text-xs text-error">{msg(fork.error)}</p>}
        </div>

        <section aria-labelledby="readme-h" className="mb-8">
          <h2 id="readme-h" className="mb-3 text-sm font-semibold">README</h2>
          <div className="prose-sm rounded-xl border border-border-subtle bg-bg-panel p-5 text-sm leading-relaxed">
            {p.readme ? <Markdown text={p.readme} /> : <span className="text-text-muted">No README.</span>}
          </div>
        </section>

        <section aria-labelledby="files-h" className="mb-8">
          <h2 id="files-h" className="mb-3 text-sm font-semibold">Files in this version</h2>
          <div className="grid gap-3 md:grid-cols-[16rem_1fr]">
            <ul className="max-h-72 overflow-y-auto rounded-xl border border-border-subtle bg-bg-panel p-1 text-xs">
              {p.files.map((f) => (
                <li key={f.path}>
                  <button type="button" onClick={() => setFile(f.path)} className={`focus-ring w-full truncate rounded px-2 py-1.5 text-left font-mono ${file === f.path ? "bg-bg-elevated text-accent-text" : "text-text-secondary hover:bg-bg-elevated"}`}>{f.path}</button>
                </li>
              ))}
            </ul>
            <FileView slug={slug} path={file} version={p.version} />
          </div>
        </section>

        <Versions p={p} />
        <Reports slug={slug} p={p} />
        <Discussion slug={slug} p={p} />
      </div>
    </div>
  );
}

function FileView({ slug, path, version }: { slug: string; path: string | null; version: number }) {
  const q = useQuery({
    queryKey: ["community", "file", slug, path, version],
    queryFn: () => api.get<{ content: string }>(`/community/publications/${slug}/file?path=${encodeURIComponent(path!)}&version=${version}`),
    enabled: !!path,
  });
  return (
    <pre className="max-h-72 overflow-auto rounded-xl border border-border-subtle bg-bg-main p-3 font-mono text-[11px] leading-5 text-text-primary" tabIndex={0} aria-label={path ? `Contents of ${path}` : "File contents"}>
      {!path ? <span className="text-text-muted">Choose a file to read it. This is a copy: nothing here runs.</span> : q.isPending ? "Loading…" : q.isError ? "Couldn't load this file." : q.data.content}
    </pre>
  );
}

function Versions({ p }: { p: PublicationDetail }) {
  if (p.versions.length < 2) return null;
  return (
    <section aria-labelledby="ver-h" className="mb-8">
      <h2 id="ver-h" className="mb-3 text-sm font-semibold">Versions</h2>
      <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-bg-panel text-xs">
        {p.versions.map((v) => (
          <li key={v.version} className="flex items-center gap-3 px-4 py-2.5">
            <span className="font-medium">Version {v.version}</span>
            <LevelBadge level={v.verification} />
            <span className="flex-1 text-text-secondary">{v.changeNote ?? ""}</span>
            <span className="text-text-muted">{timeAgo(v.publishedAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Reports({ slug, p }: { slug: string; p: PublicationDetail }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["community", "reports", slug], queryFn: () => api.get<Reproduction[]>(`/community/publications/${slug}/reports`) });
  const [result, setResult] = useState<(typeof REPRODUCTION_RESULTS)[number]>("reproduced");
  const [notes, setNotes] = useState("");
  const send = useMutation({
    mutationFn: () => api.put<Reproduction[]>(`/community/publications/${slug}/reports`, { result, notes }),
    onSuccess: (data) => { qc.setQueryData(["community", "reports", slug], data); qc.invalidateQueries({ queryKey: ["community", "pub", slug] }); setNotes(""); },
  });
  const label = { reproduced: "I built it and it worked", partial: "It partly worked", failed: "I built it and it didn't work" } as const;
  return (
    <section aria-labelledby="rep-h" className="mb-8">
      <h2 id="rep-h" className="mb-1 text-sm font-semibold">Did anyone build it?</h2>
      <p className="mb-3 text-xs text-text-secondary">Reports from people other than the author are what move a project to "Reproduced". {p.reproductions.reproduced} reproduced · {p.reproductions.partial} partly · {p.reproductions.failed} failed.</p>
      <ul className="mb-4 space-y-2">
        {(q.data ?? []).map((r) => (
          <li key={r.id} className="rounded-lg border border-border-subtle bg-bg-panel p-3 text-xs">
            <div className="mb-1 flex items-center gap-2"><Badge tone={r.result === "reproduced" ? "success" : r.result === "partial" ? "warning" : "error"}>{label[r.result]}</Badge><span className="text-text-muted">{r.author.name} · version {r.version} · {timeAgo(r.createdAt)}</span></div>
            <p className="whitespace-pre-wrap text-text-secondary">{r.notes}</p>
          </li>
        ))}
        {q.data?.length === 0 && <li className="text-xs text-text-muted">No reports yet.</li>}
      </ul>
      {!p.mine && (
        <form className="space-y-2 rounded-xl border border-border-subtle bg-bg-panel p-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
          <div className="text-xs font-medium text-text-secondary">Report your own attempt (you need to have forked it)</div>
          <select aria-label="Result" className="input w-auto" value={result} onChange={(e) => setResult(e.target.value as typeof result)}>
            {REPRODUCTION_RESULTS.map((r) => <option key={r} value={r}>{label[r]}</option>)}
          </select>
          <textarea aria-label="What you built and what happened" className="input min-h-[4.5rem] resize-y py-2" placeholder="What did you build, with which parts, and what happened?" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          <Button size="sm" type="submit" disabled={notes.trim().length < 10 || send.isPending}>Send report</Button>
          {send.isError && <p role="alert" className="text-xs text-error">{msg(send.error)}</p>}
        </form>
      )}
    </section>
  );
}

function Discussion({ slug, p }: { slug: string; p: PublicationDetail }) {
  const qc = useQueryClient();
  const me = useAuthStore((s) => s.user);
  const q = useQuery({ queryKey: ["community", "comments", slug], queryFn: () => api.get<PublicationComment[]>(`/community/publications/${slug}/comments`) });
  const [body, setBody] = useState("");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["community", "comments", slug] }); qc.invalidateQueries({ queryKey: ["community", "pub", slug] }); };
  const add = useMutation({ mutationFn: () => api.post(`/community/publications/${slug}/comments`, { body }), onSuccess: () => { setBody(""); refresh(); } });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/community/publications/${slug}/comments/${id}`), onSuccess: refresh });
  return (
    <section aria-labelledby="disc-h" className="mb-12">
      <h2 id="disc-h" className="mb-3 text-sm font-semibold">Discussion</h2>
      <ul className="mb-4 space-y-3">
        {(q.data ?? []).map((c) => (
          <li key={c.id} className="rounded-lg border border-border-subtle bg-bg-panel p-3 text-sm">
            <div className="mb-1 flex items-center gap-2 text-xs text-text-muted">
              <span className="font-medium text-text-secondary">{c.author.name}</span>
              {c.author.id === p.author.id && <Badge tone="accent">author</Badge>}
              <span>{timeAgo(c.createdAt)}</span>
              <div className="flex-1" />
              {(c.mine || p.mine) && (
                <button type="button" aria-label={`Remove comment by ${c.author.name}`} className="focus-ring rounded p-1 hover:text-error" onClick={() => del.mutate(c.id)}><Trash2 size={13} /></button>
              )}
            </div>
            {/* Plain text on purpose: what was typed is exactly what is shown. */}
            <p className="whitespace-pre-wrap break-words">{c.body}</p>
          </li>
        ))}
        {q.data?.length === 0 && <li className="text-xs text-text-muted">No comments yet.</li>}
      </ul>
      {p.status === "published" ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (body.trim()) add.mutate(); }}>
          <textarea aria-label="Add a comment" className="input min-h-[4.5rem] resize-y py-2" placeholder={me?.displayName ? `Comment as ${me.displayName}` : "Comment"} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} />
          <Button size="sm" type="submit" disabled={!body.trim() || add.isPending}>Post comment</Button>
          {add.isError && <p role="alert" className="text-xs text-error">{msg(add.error)}</p>}
        </form>
      ) : <p className="text-xs text-text-muted">This publication is withdrawn, so it no longer takes comments.</p>}
    </section>
  );
}
