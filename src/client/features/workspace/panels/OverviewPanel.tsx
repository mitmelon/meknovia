import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ClipboardCheck, FileUp, FolderOpen, GitFork, LayoutDashboard, Loader2, Pencil, Search, ShieldAlert, Usb } from "lucide-react";
import {
  BUILDABILITY_LABELS,
  SAFETY_HAZARD_LABELS,
  type SafetyHazard,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  PROJECT_TYPE_LABELS,
  type Buildability,
  type Project,
  type ProjectStatus,
} from "@meknovia/shared";
import { api, ApiError } from "../../../lib/api.js";
import { timeAgo } from "../../../lib/format.js";
import { useWorkspace } from "../../../state/workspace.js";
import { Badge, Button, PanelHeader } from "../../../components/ui.js";
import { Tooltip } from "../../../components/Tooltip.js";
import { useAssets, useDevices, useResearch } from "../useProjectData.js";
import { LevelBadge } from "../../community/bits.js";
import { REVIEW_PATH, reviewSchema } from "@meknovia/shared";
import { useFileByPath } from "../../files/useFiles.js";
import { HazardPicker } from "../../safety/HazardPicker.js";

/** Editable project overview. Saves only what changed, with a visible save state. */
export function OverviewPanel({ project }: { project: Project }) {
  const qc = useQueryClient();
  const open = useWorkspace((s) => s.open);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(project.title);
  const [description, setDescription] = useState(project.description);
  const assets = useAssets(project.id);
  const devices = useDevices(project.id);
  const research = useResearch(project.id);
  const buildability = useQuery({ queryKey: ["buildability", project.id], queryFn: () => api.get<Buildability>(`/projects/${project.id}/buildability`) });
  const score = buildability.data ?? project.buildability;

  useEffect(() => {
    if (!editing) {
      setTitle(project.title);
      setDescription(project.description);
    }
  }, [project, editing]);

  const save = useMutation({
    mutationFn: (patch: Partial<Pick<Project, "title" | "description" | "status">>) => api.patch<Project>(`/projects/${project.id}`, patch),
    onSuccess: (p) => {
      qc.setQueryData(["project", project.id], p);
      qc.invalidateQueries({ queryKey: ["timeline", project.id] });
      qc.invalidateQueries({ queryKey: ["projects"] });
      setEditing(false);
    },
  });

  const dirty = title.trim() !== project.title || description.trim() !== project.description;

  return (
    <div className="anim-rise mx-auto max-w-4xl">
      <PanelHeader
        icon={LayoutDashboard}
        title="Overview"
        subtitle={<>{PROJECT_TYPE_LABELS[project.type]} · updated {timeAgo(project.updatedAt)}</>}
        actions={
          <SaveState state={save.isPending ? "saving" : save.isError ? "error" : save.isSuccess && !editing ? "saved" : dirty ? "dirty" : "idle"} />
        }
      />

      <div className="stagger mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Status">
          <select
            aria-label="Project status"
            value={project.status}
            onChange={(e) => save.mutate({ status: e.target.value as ProjectStatus })}
            className="w-full cursor-pointer bg-transparent text-[15px] font-medium text-text-primary focus:outline-none"
          >
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s} disabled={s === "completed"}>
                {PROJECT_STATUS_LABELS[s]}{s === "completed" ? " (needs acceptance criteria)" : ""}
              </option>
            ))}
          </select>
        </Stat>
        <Stat label="Verification">
          <span className="inline-flex"><LevelBadge level={project.verification.level} /></span>
        </Stat>
        <Stat label="Version"><span className="text-[15px] font-medium">Revision {project.currentRevision}</span></Stat>
        <Stat label="Buildability">
          <Tooltip label="How close the project is to buildable, from its parts, circuit, firmware and plan. It doesn't say whether the design works.">
            <span tabIndex={0} className="focus-ring text-[15px] font-medium">{score ? `${score.score}/100` : buildability.isPending ? "…" : "not assessed"}</span>
          </Tooltip>
        </Stat>
      </div>

      {project.importedFrom && (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-border-subtle bg-bg-panel p-4 text-sm">
          <FileUp size={16} className="mt-0.5 shrink-0 text-accent-text" />
          <div>
            Imported from a ZIP{project.importedFrom.exportedBy ? <> exported by <b>{project.importedFrom.exportedBy}</b></> : null} on {new Date(project.importedFrom.exportedAt).toLocaleDateString()}.
            <div className="mt-1 text-xs text-text-muted">This is your own copy. Nothing is shown as tested or verified until you've done it here. The sender's evidence level isn't carried over.</div>
          </div>
        </div>
      )}
      <ReviewBanner projectId={project.id} />
      {project.forkedFrom && (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-border-subtle bg-bg-panel p-4 text-sm">
          <GitFork size={16} className="mt-0.5 shrink-0 text-accent-text" />
          <div>
            Forked from{" "}
            <Link to={`/app/discover/${project.forkedFrom.slug}`} className="font-medium text-accent-text hover:underline">{project.forkedFrom.title}</Link>{" "}
            by {project.forkedFrom.authorName}, version {project.forkedFrom.version}, under {project.forkedFrom.license}.
            <div className="mt-1 text-xs text-text-muted">Nothing was inherited as tested or verified. Keep the attribution (docs/ATTRIBUTION.md) if you share your changes.</div>
          </div>
        </div>
      )}
      {score && (
        <div className="mb-6 rounded-lg border border-border-subtle bg-bg-panel p-4">
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="text-xs font-medium text-text-muted">What decides buildability</h3>
            <span className="text-[11px] text-text-muted">checked {timeAgo(score.assessedAt)}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(score.breakdown).map(([k, v]) => (
              <div key={k}>
                <div className="mb-1 flex justify-between text-xs"><span>{BUILDABILITY_LABELS[k] ?? k}</span><span className="text-text-muted">{v}%</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-bg-elevated" role="progressbar" aria-label={BUILDABILITY_LABELS[k] ?? k} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full bg-accent-primary" style={{ width: `${v}%` }} />
                </div>
              </div>
            ))}
          </div>
          {score.blockers.length > 0 ? (
            <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-text-secondary">
              {score.blockers.map((b) => <li key={b}>{b}</li>)}
            </ul>
          ) : (
            <p className="mt-4 text-xs text-text-secondary">Nothing is holding the build back. Only testing on real hardware shows whether it works.</p>
          )}
        </div>
      )}

      <div className="mb-6 rounded-lg border border-border-subtle bg-bg-panel">
        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-2.5">
          <h3 className="text-xs font-medium text-text-muted">Project brief</h3>
          {!editing ? (
            <Button size="xs" variant="ghost" onClick={() => setEditing(true)}><Pencil size={12} /> Edit</Button>
          ) : (
            <div className="flex gap-2">
              <Button size="xs" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              <Button size="xs" disabled={!dirty || !title.trim() || !description.trim() || save.isPending} onClick={() => save.mutate({ title: title.trim(), description: description.trim() })}>
                Save
              </Button>
            </div>
          )}
        </div>
        <div className="p-4">
          {editing ? (
            <div className="anim-fade space-y-3">
              <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Project title" className="input text-base font-semibold" maxLength={200} />
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} aria-label="Project description" rows={8} className="input min-h-[10rem] resize-y py-2 leading-relaxed" />
            </div>
          ) : (
            <>
              <h4 className="mb-2 text-lg font-semibold">{project.title}</h4>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-text-secondary">{project.description}</p>
            </>
          )}
          {save.isError && <p role="alert" className="mt-2 text-xs text-error">{(save.error as ApiError).message}</p>}
        </div>
      </div>

      <div className="stagger grid gap-3 sm:grid-cols-3">
        <Jump icon={FolderOpen} label="Files" value={assets.data ? `${assets.data.length} file${assets.data.length === 1 ? "" : "s"}` : "…"} onClick={() => open(project.id, "files")} />
        <Jump icon={Search} label="Research" value={research.data ? `rev ${research.data.revision} · ${research.data.status}` : "not started"} onClick={() => open(project.id, "research")} />
        <Jump icon={Usb} label="Hardware" value={devices.data ? `${devices.data.length} device${devices.data.length === 1 ? "" : "s"}` : "…"} onClick={() => open(project.id, "hardware")} />
      </div>

      <Hazards project={project} />
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border-subtle bg-bg-panel px-4 py-3 transition-colors hover:border-text-muted/40">
      <div className="mb-1 text-[11px] font-medium text-text-muted">{label}</div>
      {children}
    </div>
  );
}

function Jump({ icon: Icon, label, value, onClick }: { icon: typeof Usb; label: string; value: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="focus-ring group flex items-center gap-3 rounded-xl border border-border-subtle/70 bg-bg-panel p-4 text-left transition-colors hover:bg-bg-elevated">
      <Icon size={18} className="text-accent-text transition-transform group-hover:scale-110" />
      <div>
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-text-muted">{value}</div>
      </div>
    </button>
  );
}

export function SaveState({ state }: { state: "idle" | "dirty" | "saving" | "saved" | "error" }) {
  if (state === "idle") return null;
  const map = {
    dirty: { icon: Pencil, text: "Unsaved changes", cls: "text-warning" },
    saving: { icon: Loader2, text: "Saving…", cls: "text-text-secondary [&>svg]:animate-spin" },
    saved: { icon: Check, text: "Saved", cls: "text-success" },
    error: { icon: ShieldAlert, text: "Save failed", cls: "text-error" },
  }[state];
  const Icon = map.icon;
  return (
    <span role="status" className={`anim-fade flex items-center gap-1.5 text-xs ${map.cls}`}>
      <Icon size={12} /> {map.text}
    </span>
  );
}

/** Declared hazards: shown as a warning, and editable. They drive acknowledgements and what a published copy warns about. */
function Hazards({ project }: { project: Project }) {
  const qc = useQueryClient();
  const declared = project.safetyHazards.filter((h): h is Exclude<SafetyHazard, "none"> => h !== "none");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(declared);
  useEffect(() => {
    if (!editing) setDraft(declared);
  }, [project.safetyHazards.join(","), editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => api.patch<Project>(`/projects/${project.id}`, { safetyHazards: draft }),
    onSuccess: (p) => {
      qc.setQueryData(["project", project.id], p);
      setEditing(false);
    },
  });
  return (
    <section aria-labelledby="hz-h" className={`mt-6 rounded-lg border p-4 text-sm ${declared.length ? "border-warning/30 bg-warning/5" : "border-border-subtle bg-bg-panel"}`}>
      <div className="flex items-start gap-3">
        <ShieldAlert size={18} className={`mt-0.5 shrink-0 ${declared.length ? "text-warning" : "text-text-muted"}`} />
        <div className="min-w-0 flex-1">
          <h3 id="hz-h" className={`font-medium ${declared.length ? "text-warning" : ""}`}>{declared.length ? "Safety review required" : "Hazards"}</h3>
          {!editing && (
            declared.length ? (
              <>
                <div className="mt-1 flex flex-wrap gap-1">{declared.map((h) => <Badge key={h} tone="warning">{SAFETY_HAZARD_LABELS[h].label}</Badge>)}</div>
                <p className="mt-2 text-xs text-text-secondary">Build steps for these hazards need your acknowledgement, and the warnings stay attached if you share this project.</p>
              </>
            ) : (
              <p className="mt-1 text-xs text-text-secondary">None declared. If anything here involves mains power, high voltage, batteries, heat, lasers, moving parts or chemicals, say so: it switches on warnings.</p>
            )
          )}
          {editing && (
            <div className="mt-2 space-y-3">
              <HazardPicker value={draft} onChange={setDraft} />
              <div className="flex gap-2">
                <Button size="xs" onClick={() => save.mutate()} disabled={save.isPending}>Save</Button>
                <Button size="xs" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              </div>
              {save.isError && <p role="alert" className="text-xs text-error">{(save.error as ApiError).message}</p>}
            </div>
          )}
        </div>
        {!editing && <Button size="xs" variant="ghost" onClick={() => setEditing(true)}><Pencil size={12} /> {declared.length ? "Edit" : "Declare"}</Button>}
      </div>
    </section>
  );
}

/** A line at the top of the Overview when this project has marks or feedback on it. */
function ReviewBanner({ projectId }: { projectId: string }) {
  const open = useWorkspace((s) => s.open);
  const { file } = useFileByPath(projectId, REVIEW_PATH);
  if (!file.data) return null;
  let review;
  try {
    const p = reviewSchema.safeParse(JSON.parse(file.data.content));
    review = p.success ? p.data : null;
  } catch {
    review = null;
  }
  if (!review) return null;
  const unresolved = review.comments.filter((c) => !c.resolved).length;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-accent-primary/30 bg-accent-primary/5 p-4 text-sm">
      <ClipboardCheck size={16} className="shrink-0 text-accent-text" />
      <div className="min-w-0 flex-1">
        <b>{review.status === "returned" ? "Feedback" : "Review in progress"}</b> from {review.reviewer.name || "a reviewer"}
        {review.mark ? <>: <b>{review.mark.score}/{review.mark.outOf}</b>{review.mark.grade ? ` (${review.mark.grade})` : ""}</> : null}
        <span className="text-text-muted"> · {unresolved} open comment{unresolved === 1 ? "" : "s"}</span>
      </div>
      <Button size="xs" variant="secondary" onClick={() => open(projectId, "review")}>Open review</Button>
    </div>
  );
}
