import { History } from "lucide-react";
import { timeAgo } from "../../../lib/format.js";
import { EmptyState, PanelHeader, Skeleton, StatusDot } from "../../../components/ui.js";
import { useTimeline } from "../useProjectData.js";

export function HistoryPanel({ projectId }: { projectId: string }) {
  const { data, isLoading } = useTimeline(projectId);
  const events = data?.events ?? [];
  return (
    <div className="anim-rise mx-auto max-w-3xl">
      <PanelHeader icon={History} title="Project history" subtitle={`${data?.total ?? 0} recorded events. Rebuilt from stored project data, not a chat log.`} />
      {isLoading ? (
        <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
      ) : events.length === 0 ? (
        <EmptyState icon={History} title="No history yet" />
      ) : (
        <ol className="stagger relative ml-2 border-l border-border-subtle">
          {events.map((e) => (
            <li key={e.id} className="relative pb-4 pl-5">
              <span className="absolute -left-[5px] top-1.5">
                <StatusDot tone={e.type.includes("failed") ? "error" : e.type.includes("completed") || e.type.includes("created") ? "success" : "accent"} />
              </span>
              <div className="text-sm text-text-primary">{e.message}</div>
              <div className="mt-0.5 flex gap-2 font-mono text-[11px] text-text-muted">
                <time dateTime={e.createdAt} title={new Date(e.createdAt).toLocaleString()}>{timeAgo(e.createdAt)}</time>
                <span>·</span>
                <span>{e.type}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
