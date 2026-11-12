import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, FolderOpen, LayoutDashboard, Loader2, Pencil, Search, ShieldAlert, Usb } from "lucide-react";
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  PROJECT_TYPE_LABELS,
  type Project,
  type ProjectStatus,
} from "@meknovia/shared";
import { api, ApiError } from "../../../lib/api.js";
import { timeAgo } from "../../../lib/format.js";
import { useWorkspace } from "../../../state/workspace.js";
import { Badge, Button, PanelHeader } from "../../../components/ui.js";
import { Tooltip } from "../../../components/Tooltip.js";
import { useAssets, useDevices, useResearch } from "../useProjectData.js";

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
            className="w-full cursor-pointer bg-transparent font-mono text-sm text-text-primary focus:outline-none"
          >
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s} disabled={s === "completed"}>
                {PROJECT_STATUS_LABELS[s]}{s === "completed" ? " (needs acceptance criteria)" : ""}
              </option>
            ))}
          </select>
        </Stat>
        <Stat label="Verification">
          <Tooltip label="Raised only by real evidence: simulation results, build photos, recorded tests.">
            <span tabIndex={0} className="focus-ring font-mono text-sm capitalize">{project.verification.level}</span>
          </Tooltip>
        </Stat>
        <Stat label="Revision"><span className="font-mono text-sm">rev {project.currentRevision}</span></Stat>
        <Stat label="Buildability">
          <Tooltip label="Buildability scoring arrives with the BOM and engineering modules (Phase 2).">
            <span tabIndex={0} className="focus-ring font-mono text-sm text-text-muted">{project.buildability ? `${project.buildability.score}/100` : "not assessed"}</span>
          </Tooltip>
        </Stat>
      </div>

      <div className="mb-6 rounded-lg border border-border-subtle bg-bg-panel">
        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Project brief</h3>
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

      {project.safetyHazards.length > 0 && (
        <div className="mt-6 flex gap-3 rounded-lg border border-warning/30 bg-warning/5 p-4 text-sm">
          <ShieldAlert size={18} className="shrink-0 text-warning" />
          <div>
            <div className="font-medium text-warning">Safety review required</div>
            <div className="mt-1 flex flex-wrap gap-1">{project.safetyHazards.map((h) => <Badge key={h} tone="warning">{h.replace(/_/g, " ")}</Badge>)}</div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border-subtle bg-bg-panel px-4 py-3 transition-colors hover:border-text-muted/40">
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">{label}</div>
      {children}
    </div>
  );
}

function Jump({ icon: Icon, label, value, onClick }: { icon: typeof Usb; label: string; value: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="focus-ring group flex items-center gap-3 rounded-lg border border-border-subtle bg-bg-panel p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-accent-primary/40">
      <Icon size={18} className="text-accent-primary transition-transform group-hover:scale-110" />
      <div>
        <div className="text-sm font-medium">{label}</div>
        <div className="font-mono text-[11px] text-text-muted">{value}</div>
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
