import { create } from "zustand";
import { persist } from "zustand/middleware";

export type SectionId =
  | "overview" | "files" | "research" | "engineering" | "components" | "build" | "tools"
  | "hardware" | "software" | "flow" | "explorer" | "simulation" | "testing" | "troubleshooting"
  | "documentation" | "share" | "review" | "history";

export type BottomTab = "serial" | "activity" | "logs" | "terminal" | "build" | "tests" | "diagnostics";

/** A tab is a section id or "file:<fileId>". */
export type TabId = SectionId | `file:${string}`;
export const fileTab = (fileId: string): TabId => `file:${fileId}`;
export const isFileTab = (t: string): t is `file:${string}` => t.startsWith("file:");

interface ProjectLayout {
  tabs: TabId[];
  active: TabId;
}

interface WorkspaceState {
  /** Open tabs per project, restored after refresh. */
  projects: Record<string, ProjectLayout>;
  explorerOpen: boolean;
  assistantOpen: boolean;
  bottomOpen: boolean;
  bottomTab: BottomTab;
  explorerWidth: number;
  assistantWidth: number;
  bottomHeight: number;
  railCollapsed: boolean;

  layout(projectId: string): ProjectLayout;
  open(projectId: string, tab: TabId): void;
  close(projectId: string, tab: TabId): void;
  toggle(panel: "explorerOpen" | "assistantOpen" | "bottomOpen" | "railCollapsed"): void;
  set(patch: Partial<Pick<WorkspaceState, "explorerWidth" | "assistantWidth" | "bottomHeight" | "bottomTab" | "bottomOpen" | "assistantOpen">>): void;
}

const DEFAULT_LAYOUT: ProjectLayout = { tabs: ["overview"], active: "overview" };

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      projects: {},
      explorerOpen: true,
      assistantOpen: true,
      bottomOpen: false,
      bottomTab: "activity",
      explorerWidth: 248,
      assistantWidth: 380,
      bottomHeight: 240,
      railCollapsed: false,

      layout: (projectId) => get().projects[projectId] ?? DEFAULT_LAYOUT,

      open: (projectId, section) =>
        set((s) => {
          const cur = s.projects[projectId] ?? DEFAULT_LAYOUT;
          const tabs = cur.tabs.includes(section) ? cur.tabs : [...cur.tabs, section];
          return { projects: { ...s.projects, [projectId]: { tabs, active: section } } };
        }),

      close: (projectId, section) =>
        set((s) => {
          const cur = s.projects[projectId] ?? DEFAULT_LAYOUT;
          const idx = cur.tabs.indexOf(section);
          const tabs = cur.tabs.filter((t) => t !== section);
          const next = tabs.length ? tabs : ["overview" as TabId];
          const active = cur.active === section ? (next[Math.max(0, idx - 1)] ?? "overview") : cur.active;
          return { projects: { ...s.projects, [projectId]: { tabs: next, active } } };
        }),

      toggle: (panel) => set((s) => ({ [panel]: !s[panel] }) as Partial<WorkspaceState>),
      set: (patch) => set(patch),
    }),
    {
      name: "meknovia.workspace",
      // UI layout only. No auth data or project content is persisted here.
      partialize: (s) => ({
        projects: s.projects, explorerOpen: s.explorerOpen, assistantOpen: s.assistantOpen,
        bottomOpen: s.bottomOpen, bottomTab: s.bottomTab, explorerWidth: s.explorerWidth,
        assistantWidth: s.assistantWidth, bottomHeight: s.bottomHeight, railCollapsed: s.railCollapsed,
      }),
    },
  ),
);
