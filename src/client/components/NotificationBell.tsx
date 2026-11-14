import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import type { Notification } from "@meknovia/shared";
import { api } from "../lib/api.js";
import { cn } from "../lib/cn.js";
import { timeAgo } from "../lib/format.js";
import { IconButton } from "./ui.js";

/** In-app notifications: comments, forks, reports, followers, class hand-ins and moderation. Checked every minute. */
export function NotificationBell() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notifications"], queryFn: () => api.get<{ items: Notification[]; unread: number }>("/notifications"), refetchInterval: 60_000 });
  const read = useMutation({ mutationFn: () => api.post("/notifications/read", {}), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const unread = q.data?.unread ?? 0;
  return (
    <div ref={box} className="relative">
      <IconButton icon={Bell} label={unread ? `Notifications: ${unread} unread` : "Notifications"} onClick={() => setOpen((v) => !v)} active={open} hideTooltip={open} aria-expanded={open} aria-haspopup="dialog" />
      {unread > 0 && <span className="pointer-events-none absolute right-1 top-1 h-2 w-2 rounded-full bg-accent-primary" />}
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 top-10 z-50 w-80 overflow-hidden rounded-xl border border-border-subtle bg-bg-panel shadow-xl">
          <div className="flex items-center border-b border-border-subtle px-3 py-2 text-xs">
            <span className="font-medium">Notifications</span>
            {unread > 0 && <button type="button" className="ml-auto text-accent-text hover:underline" onClick={() => read.mutate()}>Mark all read</button>}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {(q.data?.items ?? []).map((n) => {
              const body = <><p className="text-xs text-text-primary">{n.message}</p><p className="mt-0.5 text-[10px] text-text-muted">{timeAgo(n.createdAt)}</p></>;
              const cls = cn("block border-b border-border-subtle/60 px-3 py-2 last:border-0", !n.read && "bg-accent-primary/5");
              return <li key={n.id}>{n.link ? <Link to={n.link} className={cn(cls, "hover:bg-bg-elevated")} onClick={() => setOpen(false)}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
            })}
            {q.data?.items.length === 0 && <li className="px-3 py-6 text-center text-xs text-text-muted">Nothing yet.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
