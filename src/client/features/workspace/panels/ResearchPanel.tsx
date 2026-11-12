import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, Check, CircleDashed, Loader2, Play, Search, X } from "lucide-react";
import type { ResearchReport } from "@meknovia/shared";
import { api, ApiError } from "../../../lib/api.js";
import { timeAgo } from "../../../lib/format.js";
import { useAiStatus } from "../../../hooks/useAiStatus.js";
import type { TaskRow } from "../../../hooks/useTaskStream.js";
import { Badge, Button, EmptyState, PanelHeader, Skeleton } from "../../../components/ui.js";
import { Tooltip } from "../../../components/Tooltip.js";
import { useResearch } from "../useProjectData.js";

const FIELDS: { key: keyof ResearchReport; label: string }[] = [
  { key: "whatItIs", label: "What it is" },
  { key: "developer", label: "Who developed it" },
  { key: "historicalBackground", label: "Historical background" },
  { key: "howItWorked", label: "How it worked" },
  { key: "originalArchitecture", label: "Original design architecture" },
  { key: "knownImplementations", label: "Known implementations" },
  { key: "proposedApproach", label: "Proposed approach" },
];

export function ResearchPanel({ projectId, tasks }: { projectId: string; tasks: TaskRow[] }) {
  const qc = useQueryClient();
  const report = useResearch(projectId);
  const ai = useAiStatus();
  const active = tasks.find((t) => t.taskType === "research" && (t.status === "pending" || t.status === "active"));
  const lastFailed = !active ? tasks.find((t) => t.taskType === "research" && t.status === "failed") : undefined;

  const start = useMutation({
    mutationFn: () => api.post<{ taskId: string }>(`/projects/${projectId}/research`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks", projectId] }),
  });

  return (
    <div className="anim-rise mx-auto max-w-4xl">
      <PanelHeader
        icon={Search}
        title="Research"
        subtitle="Runs in the background. You can leave and come back; it keeps going."
        actions={
          <Tooltip label={ai.data?.anyAvailable ? "Investigate with your AI provider, using uploaded photos and PDFs as evidence" : "No AI provider: creates an outline for manual research"}>
            <Button size="sm" disabled={!!active || start.isPending} onClick={() => start.mutate()}>
              {active ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              {active ? "Running…" : report.data ? "Run again" : "Run research"}
            </Button>
          </Tooltip>
        }
      />

      {start.isError && <p role="alert" className="mb-4 text-xs text-error">{(start.error as ApiError).message}</p>}
      {active && <TaskProgress task={active} />}
      {lastFailed && !report.data && (
        <div className="anim-fade mb-4 flex gap-2 rounded-lg border border-error/30 bg-error/5 p-3 text-xs text-error">
          <X size={14} className="shrink-0" /> Last run failed: {lastFailed.error ?? "unknown error"}
        </div>
      )}

      {report.isLoading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : !report.data ? (
        !active && (
          <EmptyState icon={Search} title="No research yet">
            Research explains what the invention is, how it worked, what evidence exists and what is still unknown.
          </EmptyState>
        )
      ) : (
        <Report report={report.data} />
      )}
    </div>
  );
}

/** Step list driven by the real task progress, not a fake animation. */
function TaskProgress({ task }: { task: TaskRow }) {
  // Mirrors the progress values ResearchService reports.
  const steps = [
    { at: 5, label: "Reading the project brief" },
    { at: 20, label: "Preparing the request" },
    { at: 30, label: "Examining uploaded evidence" },
    { at: 40, label: "Generating the report" },
    { at: 80, label: "Validating and saving" },
  ];
  return (
    <div className="anim-rise mb-5 rounded-lg border border-accent-primary/30 bg-accent-primary/5 p-4">
      <div className="mb-3 flex items-center justify-between text-xs">
        <span className="font-medium text-text-primary">{task.message ?? "Queued"}</span>
        <span className="font-mono text-text-muted">{task.progress}%{task.retries ? ` · retry ${task.retries}` : ""}</span>
      </div>
      <div className="mb-3 h-1 overflow-hidden rounded-full bg-bg-elevated">
        <div className="h-full bg-accent-primary transition-[width] duration-500" style={{ width: `${Math.max(3, task.progress)}%` }} />
      </div>
      <ol className="space-y-1 text-xs">
        {steps.map((s, i) => {
          const next = steps[i + 1]?.at ?? 100;
          const state = task.progress >= next ? "done" : task.progress >= s.at ? "run" : "todo";
          return (
            <li key={s.label} className="flex items-center gap-2">
              {state === "done" ? <Check size={12} className="text-success" /> : state === "run" ? <Loader2 size={12} className="animate-spin text-accent-primary" /> : <CircleDashed size={12} className="text-text-muted" />}
              <span className={state === "todo" ? "text-text-muted" : "text-text-secondary"}>{s.label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Report({ report }: { report: ResearchReport }) {
  return (
    <div className="stagger space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={report.status === "completed" ? "success" : report.status === "failed" ? "error" : "warning"}>{report.status}</Badge>
        <span className="font-mono text-text-muted">revision {report.revision} · {timeAgo(report.updatedAt)}</span>
        {report.sources.length === 0 && (
          <Tooltip label="Treat every claim as unverified until it's backed by a source you can check.">
            <span tabIndex={0}><Badge tone="warning"><AlertTriangle size={11} /> No verified sources</Badge></span>
          </Tooltip>
        )}
      </div>

      {FIELDS.map(({ key, label }) => {
        const v = report[key];
        if (typeof v !== "string" || !v) return null;
        return (
          <section key={key} className="rounded-lg border border-border-subtle bg-bg-panel p-4">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">{label}</h3>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-text-secondary">{v}</p>
          </section>
        );
      })}

      {report.missingInformation.length > 0 && (
        <section className="rounded-lg border border-warning/30 bg-warning/5 p-4">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-warning">Missing information</h3>
          <ul className="list-inside list-disc space-y-1 text-sm text-text-secondary">{report.missingInformation.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </section>
      )}
      {report.knownLimitations.length > 0 && (
        <section className="rounded-lg border border-border-subtle bg-bg-panel p-4">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Known limitations</h3>
          <ul className="list-inside list-disc space-y-1 text-sm text-text-secondary">{report.knownLimitations.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </section>
      )}

      <section className="rounded-lg border border-border-subtle bg-bg-panel p-4">
        <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted"><BookOpen size={12} /> References</h3>
        {report.sources.length === 0 ? (
          <p className="text-sm text-text-muted">No sources recorded. MEKNOVIA doesn't invent citations; verified references appear here once research providers with real source retrieval are connected.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {report.sources.map((s) => (
              <li key={s.id}>
                {s.url ? <a href={s.url} target="_blank" rel="noreferrer noopener" className="text-information underline">{s.title}</a> : s.title}
                <Badge className="ml-2" tone={s.classification === "verified" ? "success" : "neutral"}>{s.classification.replace(/_/g, " ")}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
