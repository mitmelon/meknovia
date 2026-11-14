import { useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Compass, GitFork, MessageSquare, Search, TriangleAlert } from "lucide-react";
import {
  CATEGORY_IDS, LICENSE_IDS, LICENSES, PUBLICATION_CATEGORIES, VERIFICATION_LABELS, VERIFICATION_LEVELS,
  type PublicationSummary,
} from "@meknovia/shared";
import { api } from "../lib/api.js";
import { timeAgo } from "../lib/format.js";
import { Badge, EmptyState, Skeleton } from "../components/ui.js";
import { LevelBadge } from "../features/community/bits.js";
import { useAuthStore } from "../state/auth.js";
import { useDiscoverBase } from "./Publication.js";

interface Page { items: PublicationSummary[]; total: number; hasMore: boolean }

export function Discover() {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [license, setLicense] = useState("");
  const [min, setMin] = useState("");
  const [sort, setSort] = useState<"recent" | "verified">("recent");
  const [page, setPage] = useState(1);
  const [following, setFollowing] = useState(false);
  const signedIn = !!useAuthStore((s) => s.user);
  const params = new URLSearchParams({ sort, page: String(page) });
  if (following && signedIn) params.set("following", "1");
  if (q.trim()) params.set("q", q.trim());
  if (category) params.set("category", category);
  if (license) params.set("license", license);
  if (min) params.set("minVerification", min);
  const list = useQuery({ queryKey: ["community", "list", params.toString()], queryFn: () => api.get<Page>(`/community/publications?${params}`), placeholderData: keepPreviousData });
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-6 py-8">
        <div className="mb-6 flex items-center gap-3">
          <Compass size={20} className="text-accent-text" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Discover</h1>
            <p className="text-sm text-text-secondary">Projects other members chose to share. Read them, fork them, and tell the author whether they worked.</p>
          </div>
        </div>

        <div className="mb-5 flex flex-wrap items-center gap-2" role="search">
          <label className="relative min-w-[14rem] flex-1">
            <span className="sr-only">Search shared projects</span>
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input className="input pl-9" placeholder="Search by name, summary or tag" value={q} onChange={(e) => reset(setQ)(e.target.value)} />
          </label>
          <Select label="Category" value={category} onChange={reset(setCategory)} options={CATEGORY_IDS.map((c) => [c, PUBLICATION_CATEGORIES[c]])} all="All categories" />
          <Select label="Licence" value={license} onChange={reset(setLicense)} options={LICENSE_IDS.map((l) => [l, LICENSES[l].label])} all="Any licence" />
          <Select label="Evidence" value={min} onChange={reset(setMin)} options={VERIFICATION_LEVELS.slice(1).map((l) => [l, `${VERIFICATION_LABELS[l].label} or better`])} all="Any evidence" />
          {signedIn && (
            <label className="flex items-center gap-1.5 text-xs text-text-secondary">
              <input type="checkbox" checked={following} onChange={(e) => { setFollowing(e.target.checked); setPage(1); }} /> Only people I follow
            </label>
          )}
          <Select label="Sort" value={sort} onChange={(v) => { setSort(v as typeof sort); setPage(1); }} options={[["recent", "Most recent"], ["verified", "Most verified"]]} />
        </div>

        {list.isPending ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>
        ) : list.isError ? (
          <p role="alert" className="text-sm text-error">Couldn't load the catalogue. Try again.</p>
        ) : list.data.items.length === 0 ? (
          <EmptyState icon={Compass} title={q || category || license || min ? "Nothing matches" : "Nothing has been shared yet"}>
            {q || category || license || min ? "Try fewer filters." : "Publish one of your projects from its Verify & share tab and it will show up here. Only real, member-published work is listed: there are no sample entries."}
          </EmptyState>
        ) : (
          <>
            <p className="mb-3 text-xs text-text-muted" aria-live="polite">{list.data.total} shared project{list.data.total === 1 ? "" : "s"}</p>
            <ul className="space-y-3">{list.data.items.map((p) => <Card key={p.id} p={p} />)}</ul>
            <div className="mt-6 flex items-center justify-between text-xs">
              <button type="button" className="focus-ring rounded px-2 py-1 text-text-secondary disabled:opacity-40" disabled={page === 1} onClick={() => setPage((n) => n - 1)}>Previous</button>
              <span className="text-text-muted">Page {page}</span>
              <button type="button" className="focus-ring rounded px-2 py-1 text-text-secondary disabled:opacity-40" disabled={!list.data.hasMore} onClick={() => setPage((n) => n + 1)}>Next</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Select({ label, value, onChange, options, all }: { label: string; value: string; onChange: (v: string) => void; options: (readonly [string, string])[]; all?: string }) {
  return (
    <label>
      <span className="sr-only">{label}</span>
      <select className="input w-auto" value={value} onChange={(e) => onChange(e.target.value)}>
        {all && <option value="">{all}</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

export function Card({ p }: { p: PublicationSummary }) {
  const base = useDiscoverBase();
  const hazards = p.hazards.filter((h) => h !== "none");
  return (
    <li>
      <Link to={`${base}/${p.slug}`} className="focus-ring block rounded-xl border border-border-subtle bg-bg-panel p-4 transition-colors hover:bg-bg-elevated">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">{p.title}</h2>
          <LevelBadge level={p.verification} />
          {p.status === "withdrawn" && <Badge tone="warning">withdrawn</Badge>}
        </div>
        <p className="mt-1 line-clamp-2 text-sm text-text-secondary">{p.summary}</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
          <span>by {p.author.name}</span>
          <span>{PUBLICATION_CATEGORIES[p.category]}</span>
          <span>{LICENSES[p.license].label}</span>
          <span>v{p.version} · {timeAgo(p.updatedAt)}</span>
          <span className="flex items-center gap-1"><GitFork size={12} /> {p.forks}</span>
          <span className="flex items-center gap-1"><MessageSquare size={12} /> {p.comments}</span>
          {p.reproductions.failed > 0 && <span className="text-warning">{p.reproductions.failed} failed report{p.reproductions.failed === 1 ? "" : "s"}</span>}
          {hazards.length > 0 && <span className="flex items-center gap-1 text-warning"><TriangleAlert size={12} /> {hazards.map((h) => h.replace(/_/g, " ")).join(", ")}</span>}
        </div>
      </Link>
    </li>
  );
}
