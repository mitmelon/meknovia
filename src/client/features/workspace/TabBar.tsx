import { X } from "lucide-react";
import type { ProjectFileEntry } from "@meknovia/shared";
import { cn } from "../../lib/cn.js";
import { isFileTab, useWorkspace, type TabId } from "../../state/workspace.js";
import { SECTION_BY_ID } from "./sections.js";
import { iconForFile } from "../files/FileTree.js";

/** Editor tabs: sections and files. Middle-click or × closes; arrow keys move between tabs. */
export function TabBar({ projectId, files }: { projectId: string; files: ProjectFileEntry[] }) {
  const { layout, open, close } = useWorkspace();
  const { tabs, active } = layout(projectId);

  const meta = (id: TabId) => {
    if (isFileTab(id)) {
      const f = files.find((x) => x.id === id.slice(5));
      if (!f) return null;
      const { icon, cls } = iconForFile(f.path);
      return { label: f.path.split("/").pop()!, title: f.path, icon, cls, dirtyDot: f.verification === "draft" && f.origin === "user" };
    }
    const d = SECTION_BY_ID[id];
    return d ? { label: d.label, title: d.label, icon: d.icon, cls: "", dirtyDot: false } : null;
  };

  return (
    <div role="tablist" aria-label="Open editors" className="flex h-9 shrink-0 items-stretch overflow-x-auto border-b border-border-subtle bg-bg-sidebar">
      {tabs.map((id, i) => {
        const m = meta(id);
        if (!m) return null;
        const Icon = m.icon;
        const isActive = id === active;
        return (
          <div
            key={id}
            role="tab"
            tabIndex={isActive ? 0 : -1}
            aria-selected={isActive}
            title={m.title}
            onClick={() => open(projectId, id)}
            onAuxClick={(e) => e.button === 1 && close(projectId, id)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") open(projectId, tabs[(i + 1) % tabs.length]!);
              if (e.key === "ArrowLeft") open(projectId, tabs[(i - 1 + tabs.length) % tabs.length]!);
            }}
            className={cn(
              "focus-ring group anim-fade relative flex min-w-0 max-w-[14rem] cursor-pointer select-none items-center gap-2 border-r border-border-subtle px-3 text-xs transition-colors",
              isActive ? "bg-bg-workspace text-text-primary" : "text-text-muted hover:bg-bg-panel hover:text-text-secondary",
            )}
          >
            {isActive && <span className="absolute inset-x-0 top-0 h-0.5 bg-accent-primary" />}
            <Icon size={13} className={isActive ? m.cls || "text-accent-primary" : m.cls} />
            <span className={cn("truncate", isFileTab(id) && "font-mono text-[11.5px]")}>{m.label}</span>
            <button
              type="button"
              aria-label={`Close ${m.label}`}
              onClick={(e) => {
                e.stopPropagation();
                close(projectId, id);
              }}
              className={cn("focus-ring -mr-1 rounded p-0.5 transition-opacity hover:bg-bg-elevated hover:text-text-primary", isActive ? "opacity-70" : "opacity-0 group-hover:opacity-70")}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
      <div className="flex-1" />
    </div>
  );
}
