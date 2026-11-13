import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Circle, ExternalLink, Share2, ShieldCheck, TriangleAlert } from "lucide-react";
import {
  CATEGORY_IDS, LICENSES, LICENSE_IDS, PUBLICATION_CATEGORIES, VERIFICATION_LABELS,
  type PublicationDetail, type PublicationSummary, type Project, type VerificationAssessment, type VerificationLevel,
} from "@meknovia/shared";
import { api, ApiError } from "../../lib/api.js";
import { timeAgo } from "../../lib/format.js";
import { Badge, Button, PanelHeader, Skeleton } from "../../components/ui.js";
import { useAuthStore } from "../../state/auth.js";
import { useFileList } from "../files/useFiles.js";
import { LevelBadge } from "./bits.js";

const err = (e: unknown) => (e instanceof ApiError ? e.message : e ? "Something went wrong. Try again." : null);

export function VerifyAndShare({ project }: { project: Project }) {
  return (
    <div className="anim-rise mx-auto max-w-3xl space-y-8">
      <PanelHeader icon={Share2} title="Verify & share" subtitle="Say how much of this project is backed by evidence, then decide whether to share a copy with the community. Your working project always stays private." />
      <Verification project={project} />
      <Publishing project={project} />
    </div>
  );
}

function Verification({ project }: { project: Project }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["verification", project.id], queryFn: () => api.get<VerificationAssessment>(`/projects/${project.id}/verification`) });
  const record = useMutation({
    mutationFn: (level: VerificationLevel) => api.put<VerificationAssessment>(`/projects/${project.id}/verification`, { level }),
    onSuccess: (data) => {
      qc.setQueryData(["verification", project.id], data);
      qc.invalidateQueries({ queryKey: ["project", project.id] });
    },
  });
  if (q.isPending) return <Skeleton className="h-48" />;
  if (q.isError) return <p role="alert" className="text-sm text-error">{err(q.error)}</p>;
  const a = q.data;
  return (
    <section aria-labelledby="verif-h" className="rounded-xl border border-border-subtle bg-bg-panel p-5">
      <div className="mb-1 flex items-center gap-2">
        <ShieldCheck size={16} className="text-accent-text" />
        <h2 id="verif-h" className="text-sm font-semibold">Verification</h2>
        <LevelBadge level={a.recorded} />
      </div>
      <p className="mb-4 text-xs text-text-secondary">The level only changes when you record it, and only up to what your project's records support. Nothing here is awarded automatically.</p>
      <ul className="divide-y divide-border-subtle">
        {a.checks.map((c) => (
          <li key={c.level} className="flex items-start gap-3 py-3">
            {c.met ? <Check size={16} className="mt-0.5 shrink-0 text-success" aria-label="supported" /> : <Circle size={16} className="mt-0.5 shrink-0 text-text-muted" aria-label="not supported yet" />}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{VERIFICATION_LABELS[c.level].label}</div>
              <div className="text-xs text-text-secondary">{c.detail}</div>
            </div>
            {c.met && c.level !== a.recorded && c.level !== "reproduced" && (
              <Button size="xs" variant="secondary" disabled={record.isPending} onClick={() => record.mutate(c.level)}>Record as {VERIFICATION_LABELS[c.level].label.toLowerCase()}</Button>
            )}
            {c.level === a.recorded && <Badge tone="accent">recorded</Badge>}
          </li>
        ))}
      </ul>
      {record.isError && <p role="alert" className="mt-3 text-xs text-error">{err(record.error)}</p>}
    </section>
  );
}

function Publishing({ project }: { project: Project }) {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const files = useFileList(project.id);
  const current = useQuery({ queryKey: ["publication", project.id], queryFn: () => api.get<{ publication: PublicationSummary; versions: PublicationDetail["versions"] } | null>(`/projects/${project.id}/publication`) });
  const pub = current.data?.publication ?? null;
  const [form, setForm] = useState({ title: project.title, summary: "", category: "other" as keyof typeof PUBLICATION_CATEGORIES, license: "CC-BY-4.0" as keyof typeof LICENSES, tags: "", changeNote: "", rights: false, hazards: false });
  useEffect(() => {
    if (pub) setForm((f) => ({ ...f, title: pub.title, summary: pub.summary, category: pub.category, license: pub.license, tags: pub.tags.join(", ") }));
  }, [pub?.id, pub?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["publication", project.id] });
    qc.invalidateQueries({ queryKey: ["community"] });
  };
  const publish = useMutation({
    mutationFn: () => api.post<PublicationSummary>(`/projects/${project.id}/publish`, {
      title: form.title, summary: form.summary, category: form.category, license: form.license,
      tags: form.tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean), changeNote: form.changeNote || undefined,
      rightsToShare: form.rights, hazardsReviewed: form.hazards,
    }),
    onSuccess: () => { refresh(); setForm((f) => ({ ...f, rights: false, changeNote: "" })); },
  });
  const withdraw = useMutation({ mutationFn: () => api.post(`/projects/${project.id}/unpublish`), onSuccess: refresh });
  const hazards = project.safetyHazards.filter((h) => h !== "none");
  const textFiles = files.data ?? [];
  const live = pub?.status === "published";
  const valid = form.title.trim().length >= 3 && form.summary.trim().length >= 20 && form.rights && (hazards.length === 0 || form.hazards);

  return (
    <section aria-labelledby="share-h" className="rounded-xl border border-border-subtle bg-bg-panel p-5">
      <h2 id="share-h" className="mb-1 text-sm font-semibold">Share with the community</h2>
      <p className="mb-4 text-xs text-text-secondary">Publishing copies a snapshot of your project's text files (spec, price list, circuit, firmware, plan) for other members to read and fork. Later edits stay private until you publish a new version.</p>

      {current.isPending ? <Skeleton className="h-24" /> : (
        <>
          {pub && (
            <div className="mb-5 rounded-lg border border-border-subtle bg-bg-main p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={live ? "success" : "warning"}>{live ? `published · version ${pub.version}` : "withdrawn"}</Badge>
                <LevelBadge level={pub.verification} />
                <span className="text-xs text-text-muted">updated {timeAgo(pub.updatedAt)}</span>
                <div className="flex-1" />
                {live && <Link to={`/app/discover/${pub.slug}`} className="flex items-center gap-1 text-xs text-accent-text hover:underline">View public page <ExternalLink size={12} /></Link>}
                {live && <Button size="xs" variant="ghost" disabled={withdraw.isPending} onClick={() => withdraw.mutate()}>Withdraw</Button>}
              </div>
              <p className="mt-2 text-xs text-text-muted">{pub.forks} fork{pub.forks === 1 ? "" : "s"} · {pub.comments} comment{pub.comments === 1 ? "" : "s"} · {pub.reproductions.reproduced} reproduced, {pub.reproductions.failed} failed. Withdrawing hides it; people who already forked it keep their copy.</p>
              {withdraw.isError && <p role="alert" className="mt-2 text-xs text-error">{err(withdraw.error)}</p>}
            </div>
          )}

          {!user?.displayName && <p role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-warning"><TriangleAlert size={14} className="mt-px shrink-0" /> Set a display name in <Link to="/app/settings/account" className="underline">Settings</Link> first. Your work is published under that name, never your email.</p>}

          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid) publish.mutate(); }}>
            <Field label="Title"><input className="input" value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={120} required /></Field>
            <Field label="Summary" hint="One or two sentences for the catalogue.">
              <textarea className="input min-h-[4.5rem] resize-y py-2" value={form.summary} onChange={(e) => set("summary", e.target.value)} maxLength={500} required />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Category">
                <select className="input" value={form.category} onChange={(e) => set("category", e.target.value as typeof form.category)}>
                  {CATEGORY_IDS.map((c) => <option key={c} value={c}>{PUBLICATION_CATEGORIES[c]}</option>)}
                </select>
              </Field>
              <Field label="Licence" hint={LICENSES[form.license].hint}>
                <select className="input" value={form.license} onChange={(e) => set("license", e.target.value as typeof form.license)}>
                  {LICENSE_IDS.map((l) => <option key={l} value={l}>{LICENSES[l].label}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Tags" hint="Comma-separated, lowercase: servo, vintage-radio"><input className="input" value={form.tags} onChange={(e) => set("tags", e.target.value)} /></Field>
            {pub && <Field label="What changed in this version?"><input className="input" value={form.changeNote} onChange={(e) => set("changeNote", e.target.value)} maxLength={300} /></Field>}

            <div className="rounded-lg bg-bg-main p-3 text-xs text-text-secondary">
              <div className="mb-1 font-medium text-text-primary">What will be shared</div>
              {textFiles.length} project file{textFiles.length === 1 ? "" : "s"} (text only, as they are now), the build-readiness score and the verification level above.
              <div className="mt-1 text-text-muted">Never shared: your uploads, assistant conversations, test measurements, project history, API keys, or your email.</div>
            </div>

            {hazards.length > 0 && (
              <label className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs">
                <input type="checkbox" checked={form.hazards} onChange={(e) => set("hazards", e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent-primary)]" />
                <span>This project is flagged for <b>{hazards.map((h) => h.replace(/_/g, " ")).join(", ")}</b>. I've reviewed those hazards, and the warnings will be shown on the public page.</span>
              </label>
            )}
            <label className="flex items-start gap-2 text-xs text-text-secondary">
              <input type="checkbox" checked={form.rights} onChange={(e) => set("rights", e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent-primary)]" />
              <span>I have the right to share this work under the licence I chose, and it doesn't include other people's private or copyrighted material. MEKNOVIA doesn't give legal advice.</span>
            </label>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={!valid || publish.isPending || !user?.displayName}>{pub ? (live ? "Publish a new version" : "Publish again") : "Publish"}</Button>
              {publish.isSuccess && <span role="status" className="text-xs text-success">Published.</span>}
            </div>
            {publish.isError && <p role="alert" className="text-xs text-error">{err(publish.error)}</p>}
          </form>
        </>
      )}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-text-secondary">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-text-muted">{hint}</span>}
    </label>
  );
}
