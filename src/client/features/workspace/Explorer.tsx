import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { Project } from "@meknovia/shared";
import { cn } from "../../lib/cn.js";
import { useSerial } from "../../state/serial.js";
import { useWorkspace, type SectionId } from "../../state/workspace.js";
import { create } from "zustand";
import { Tooltip } from "../../components/Tooltip.js";
import { StatusDot } from "../../components/ui.js";
import { SECTIONS } from "./sections.js";
import { useAssets, useDevices, useResearch } from "./useProjectData.js";
import type { TaskRow } from "../../hooks/useTaskStream.js";
import { FileTree } from "../files/FileTree.js";
import { useFileList } from "../files/useFiles.js";
import { isFileTab } from "../../state/workspace.js";

/** View filters set from the explorer's child items (not persisted). */
export const useViewFilters = create<{ files: string; setFiles(f: string): void }>((set) => ({
  files: "all",
  setFiles: (files) => set({ files }),
}));

export function Explorer({ project, tasks, onNavigate }: { project: Project; tasks: TaskRow[]; onNavigate?: () => void }) {
  const { layout, set } = useWorkspace();
  const openSection = useWorkspace((s) => s.open);
  const open = (projectId: string, id: SectionId) => {
    openSection(projectId, id);
    onNavigate?.();
  };
  const active = layout(project.id).active;
  const setFilesFilter = useViewFilters((s) => s.setFiles);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ files: true, research: true, hardware: true });
  const assets = useAssets(project.id);
  const research = useResearch(project.id);
  const devices = useDevices(project.id);
  const serial = useSerial();
  const files = useFileList(project.id);
  const activeFileId = isFileTab(active) ? active.slice(5) : null;

  const researchRunning = tasks.some((t) => t.taskType === "research" && (t.status === "pending" || t.status === "active"));

  function status(id: SectionId) {
    switch (id) {
      case "files":
        return assets.data?.length ? <Count n={assets.data.length} /> : null;
      case "research":
        if (researchRunning) return <Tip label="Research running"><StatusDot tone="accent" live /></Tip>;
        if (research.data?.status === "completed") return <Tip label={`Report revision ${research.data.revision}`}><StatusDot tone="success" /></Tip>;
        if (research.data?.status === "failed") return <Tip label="Last research run failed"><StatusDot tone="error" /></Tip>;
        return null;
      case "hardware":
        if (serial.status === "connected" && serial.projectId === project.id) return <Tip label="Device connected"><StatusDot tone="success" live /></Tip>;
        return devices.data?.length ? <Count n={devices.data.length} /> : null;
      default:
        return null;
    }
  }

  return (
    <nav className="flex h-full flex-col bg-bg-sidebar" aria-label="Project explorer">
      <div className="flex h-9 shrink-0 items-center px-3 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Explorer</div>
      <div className="truncate px-3 pb-2 font-mono text-[11px] text-accent-primary" title={project.title}>
        ▾ {project.slug}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
      <FileTree projectId={project.id} entries={files.data ?? []} activeFileId={activeFileId} onOpen={onNavigate} />
      <div className="mt-2 flex h-7 items-center px-3 text-[10.5px] font-semibold uppercase tracking-wider text-text-muted">Workspace</div>
      <ul role="tree" aria-label="Workspace sections">
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          const isOpen = !!expanded[s.id];
          const isActive = active === s.id;
          return (
            <li key={s.id} role="treeitem" aria-expanded={s.children ? isOpen : undefined} aria-selected={isActive}>
              <div
                className={cn(
                  "group flex items-center pr-2 text-[13px] transition-colors",
                  isActive ? "bg-accent-primary/10 text-text-primary" : "text-text-secondary hover:bg-bg-elevated hover:text-text-primary",
                )}
              >
                <button
                  type="button"
                  aria-label={s.children ? (isOpen ? `Collapse ${s.label}` : `Expand ${s.label}`) : undefined}
                  tabIndex={s.children ? 0 : -1}
                  onClick={() => s.children && setExpanded((e) => ({ ...e, [s.id]: !isOpen }))}
                  className="focus-ring flex h-7 w-6 shrink-0 items-center justify-center text-text-muted"
                >
                  {s.children ? isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} /> : null}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (s.id === "files") setFilesFilter("all");
                    open(project.id, s.id);
                  }}
                  className="focus-ring flex h-7 min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <Icon size={14} className={isActive ? "text-accent-primary" : "text-text-muted group-hover:text-text-secondary"} />
                  <span className={cn("truncate", s.planned && "text-text-muted")}>{s.label}</span>
                </button>
                {s.planned ? (
                  <Tip label={`Planned for ${s.planned}. Not available yet.`}>
                    <span className="rounded border border-border-subtle px-1 font-mono text-[9px] uppercase text-text-muted">soon</span>
                  </Tip>
                ) : (
                  status(s.id)
                )}
              </div>
              {s.children && isOpen && (
                <ul role="group" className="anim-fade">
                  {s.children.map((c) => (
                    <li key={c.label}>
                      <button
                        type="button"
                        onClick={() => {
                          if (s.id === "files") setFilesFilter(c.filter ?? "all");
                          if (c.filter === "serial") set({ bottomOpen: true, bottomTab: "serial" });
                          open(project.id, s.id);
                        }}
                        className="focus-ring flex h-6 w-full items-center gap-2 pl-[3.25rem] pr-2 text-left text-xs text-text-muted transition-colors hover:bg-bg-elevated hover:text-text-secondary"
                      >
                        <span className="h-px w-2 bg-border-subtle" />
                        <span className="truncate">{c.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      </div>
    </nav>
  );
}

function Count({ n }: { n: number }) {
  return <span className="rounded bg-bg-elevated px-1.5 font-mono text-[10px] text-text-muted">{n}</span>;
}

function Tip({ label, children }: { label: string; children: React.ReactElement<Record<string, unknown>> }) {
  return (
    <Tooltip label={label} side="right">
      <span tabIndex={0} className="focus-ring flex items-center rounded">{children}</span>
    </Tooltip>
  );
}
