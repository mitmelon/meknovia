import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { GitFork, Share2, Users } from "lucide-react";
import type { Project, PublicationSummary } from "@meknovia/shared";
import { api } from "../lib/api.js";
import { timeAgo } from "../lib/format.js";
import { Badge, EmptyState, Skeleton } from "../components/ui.js";
import { LevelBadge } from "../features/community/bits.js";
import { Card } from "./Discover.js";

/** Your side of the network: what you've shared, and what you've forked from others. */
export function Community() {
  const mine = useQuery({ queryKey: ["community", "mine"], queryFn: () => api.get<PublicationSummary[]>("/community/mine") });
  const projects = useQuery({ queryKey: ["projects", "forks"], queryFn: () => api.get<{ items: Project[] }>("/projects?limit=100") });
  const forks = (projects.data?.items ?? []).filter((p) => p.forkedFrom);
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <div className="mb-8 flex items-center gap-3">
          <Users size={20} className="text-accent-text" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Community</h1>
            <p className="text-sm text-text-secondary">Your shared work and your forks. Everything is private until you publish it, and publishing is always your choice.</p>
          </div>
        </div>

        <section aria-labelledby="mine-h" className="mb-10">
          <h2 id="mine-h" className="mb-3 flex items-center gap-2 text-sm font-semibold"><Share2 size={14} /> What you've shared</h2>
          {mine.isPending ? <Skeleton className="h-24" /> : mine.data?.length ? (
            <ul className="space-y-3">{mine.data.map((p) => <Card key={p.id} p={p} />)}</ul>
          ) : (
            <EmptyState icon={Share2} title="You haven't shared anything">Open a project and use <b>Verify &amp; share</b> in its sidebar. <Link to="/app/discover" className="text-accent-text hover:underline">Browse what others shared</Link>.</EmptyState>
          )}
        </section>

        <section aria-labelledby="forks-h">
          <h2 id="forks-h" className="mb-3 flex items-center gap-2 text-sm font-semibold"><GitFork size={14} /> Your forks</h2>
          {projects.isPending ? <Skeleton className="h-24" /> : forks.length ? (
            <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-bg-panel">
              {forks.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                  <Link to={`/app/projects/${p.id}`} className="font-medium hover:underline">{p.title}</Link>
                  <LevelBadge level={p.verification.level} />
                  <span className="text-xs text-text-muted">from <Link className="text-accent-text hover:underline" to={`/app/discover/${p.forkedFrom!.slug}`}>{p.forkedFrom!.title}</Link> by {p.forkedFrom!.authorName}</span>
                  <Badge>{p.forkedFrom!.license}</Badge>
                  <span className="ml-auto text-xs text-text-muted">{timeAgo(p.updatedAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-text-muted">No forks yet. Fork something from <Link to="/app/discover" className="text-accent-text hover:underline">Discover</Link> and it will appear here.</p>
          )}
        </section>
      </div>
    </div>
  );
}
