import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import { FLAG_REASON_LABELS, type ContentFlag } from "@meknovia/shared";
import { api, ApiError } from "../lib/api.js";
import { timeAgo } from "../lib/format.js";
import { Badge, Button, EmptyState, Skeleton } from "../components/ui.js";

export const useModerator = () => useQuery({ queryKey: ["moderation", "status"], queryFn: () => api.get<{ moderator: boolean }>("/moderation/status"), staleTime: 5 * 60_000 });

/** Abuse reports, grouped per item, most reported first. Only accounts listed in MODERATOR_EMAILS can open it. */
export function Moderation() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["moderation", "flags"], queryFn: () => api.get<ContentFlag[]>("/moderation/flags"), retry: false });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const act = useMutation({
    mutationFn: (v: { id: string; action: string }) => api.post(`/moderation/flags/${v.id}`, { action: v.action, note: notes[v.id] ?? "" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["moderation", "flags"] }),
  });
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <div className="mb-6 flex items-center gap-3">
          <ShieldAlert size={20} className="text-accent-text" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Moderation</h1>
            <p className="text-sm text-text-secondary">Reports from members. Hiding keeps the work for its author and tells them why; nothing is deleted.</p>
          </div>
        </div>
        {q.isPending ? <Skeleton className="h-32" /> : q.isError ? (
          <p role="alert" className="text-sm text-error">{q.error instanceof ApiError ? q.error.message : "Couldn't load reports."}</p>
        ) : q.data.length === 0 ? (
          <EmptyState icon={ShieldAlert} title="No open reports">Nothing needs a decision right now.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {q.data.map((f) => (
              <li key={f.id} className="rounded-xl border border-border-subtle bg-bg-panel p-4 text-sm" aria-label={`Report about ${f.publication.title}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="warning">{FLAG_REASON_LABELS[f.reason]}</Badge>
                  <Badge>{f.reports} report{f.reports === 1 ? "" : "s"}</Badge>
                  <Link to={`/app/discover/${f.publication.slug}`} className="font-medium text-accent-text hover:underline">{f.publication.title}</Link>
                  {f.publication.status === "hidden" && <Badge tone="error">hidden</Badge>}
                  <span className="ml-auto text-xs text-text-muted">{timeAgo(f.createdAt)}</span>
                </div>
                {f.comment && <blockquote className="mt-2 border-l-2 border-border-subtle pl-3 text-text-secondary">{f.comment.body}</blockquote>}
                {f.details && <p className="mt-2 text-xs text-text-secondary">“{f.details}”</p>}
                <input aria-label="Note to the author" placeholder="Optional note to the author" className="input mt-3 h-8 w-full text-xs" value={notes[f.id] ?? ""} onChange={(e) => setNotes({ ...notes, [f.id]: e.target.value })} />
                <div className="mt-2 flex gap-2">
                  {f.targetType === "publication" ? (
                    f.publication.status === "hidden"
                      ? <Button size="xs" variant="secondary" onClick={() => act.mutate({ id: f.id, action: "restore" })}>Restore</Button>
                      : <Button size="xs" variant="danger" onClick={() => act.mutate({ id: f.id, action: "hide" })}>Hide publication</Button>
                  ) : (
                    <Button size="xs" variant="danger" onClick={() => act.mutate({ id: f.id, action: "remove_comment" })}>Remove comment</Button>
                  )}
                  <Button size="xs" variant="ghost" onClick={() => act.mutate({ id: f.id, action: "dismiss" })}>Dismiss</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {act.isError && <p role="alert" className="mt-2 text-xs text-error">{act.error instanceof ApiError ? act.error.message : "That didn't work."}</p>}
      </div>
    </div>
  );
}
