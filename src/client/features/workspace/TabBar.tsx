import { useEffect, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import type { ProjectFileEntry } from "@meknovia/shared";
import { cn } from "../../lib/cn.js";
import { isFileTab, useWorkspace, type TabId } from "../../state/workspace.js";
import { IconButton } from "../../components/ui.js";
import { SECTION_BY_ID } from "./sections.js";
import { iconForFile } from "../files/FileTree.js";

/**
 * Editor tabs: sections and files. Like a code editor, every tab shows its
 * full name and the strip scrolls sideways when there are many (mouse wheel,
 * trackpad, or the list button). Middle-click or × closes; arrow keys move
 * between tabs.
 */
export function TabBar({ projectId, files }: { projectId: string; files: ProjectFileEntry[] }) {
  const { layout, open, close } = useWorkspace();
  const { tabs, active } = layout(projectId);
  const strip = useRef<HTMLDivElement>(null);
  const [list, setList] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const meta = (id: TabId) => {
    if (isFileTab(id)) {
      const f = files.find((x) => x.id === id.slice(5));
      if (!f) return null;
      const { icon, cls } = iconForFile(f.path);
      const parts = f.path.split("/");
      return { label: parts.pop()!, dir: parts.join("/"), title: f.path, icon, cls, isFile: true, dirty: f.verification === "draft" && f.origin === "user" };
    }
    const d = SECTION_BY_ID[id];
    return d ? { label: d.label, dir: "", title: d.label, icon: d.icon, cls: "", isFile: false, dirty: false } : null;
  };

  // Keep the active tab in view when it changes or a new one opens.
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs.length]);

  // Wheel scrolls the strip sideways (a mouse wheel only moves vertically).
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    if (!list) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setList(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setList(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [list]);

  return (
    <div className="flex h-10 shrink-0 items-stretch border-b border-border-subtle bg-bg-sidebar">
      <div ref={strip} role="tablist" aria-label="Open editors" className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                "focus-ring group relative flex shrink-0 cursor-pointer select-none items-center gap-2 whitespace-nowrap border-r border-border-subtle pl-3 pr-1.5 text-[13px] transition-colors",
                isActive ? "bg-bg-workspace text-text-primary" : "text-text-secondary hover:bg-bg-panel hover:text-text-primary",
              )}
            >
              {isActive && <span className="absolute inset-x-0 top-0 h-[2px] bg-accent-primary" />}
              <Icon size={14} className={cn("shrink-0", m.cls || (isActive ? "text-text-primary" : "text-text-muted"))} />
              <span>{m.label}</span>
              {m.dir && <span className="hidden text-xs text-text-muted xl:inline">{m.dir}</span>}
              {m.dirty && <span aria-label="Edited" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent-primary" />}
              <button
                type="button"
                aria-label={`Close ${m.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  close(projectId, id);
                }}
                className={cn("focus-ring ml-0.5 rounded p-1 transition-opacity hover:bg-bg-elevated hover:text-text-primary", isActive ? "opacity-70" : "opacity-0 group-hover:opacity-70 focus:opacity-70")}
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
      </div>

      {tabs.length > 1 && (
        <div ref={box} className="relative flex shrink-0 items-center border-l border-border-subtle px-1">
          <IconButton icon={ChevronDown} label={`All open tabs (${tabs.length})`} active={list} onClick={() => setList((v) => !v)} className="h-7 w-7" size={15} />
          {list && (
            <ul role="menu" aria-label="Open tabs" className="anim-pop absolute right-1 top-9 z-30 max-h-80 w-64 overflow-y-auto rounded-xl border border-border-subtle bg-bg-panel p-1 shadow-xl shadow-black/30">
              {tabs.map((id) => {
                const m = meta(id);
                if (!m) return null;
                const Icon = m.icon;
                return (
                  <li key={id} role="none" className="group flex items-center rounded-lg hover:bg-bg-elevated">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        open(projectId, id);
                        setList(false);
                      }}
                      className={cn("focus-ring flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]", id === active ? "text-text-primary" : "text-text-secondary")}
                    >
                      <Icon size={14} className={cn("shrink-0", m.cls)} />
                      <span className="truncate">{m.label}</span>
                      {m.dir && <span className="truncate text-xs text-text-muted">{m.dir}</span>}
                    </button>
                    <button type="button" aria-label={`Close ${m.label}`} onClick={() => close(projectId, id)} className="focus-ring mr-1 rounded p-1 text-text-muted opacity-0 hover:text-text-primary focus:opacity-100 group-hover:opacity-100">
                      <X size={12} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
