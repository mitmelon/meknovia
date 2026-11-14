import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bot, ChevronRight, Download, Hammer, Lock, PanelBottom, PanelLeft, PanelRight, ShieldX, Sparkles } from "lucide-react";
import { PROJECT_STATUS_LABELS, type Project } from "@meknovia/shared";
import { api, ApiError } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { MOD } from "../../lib/format.js";
import { useHotkeys } from "../../lib/hotkeys.js";
import { isFileTab, useWorkspace, type SectionId } from "../../state/workspace.js";
import { useCommands } from "../../state/commands.js";
import { useTaskStream } from "../../hooks/useTaskStream.js";
import { Badge, Button, EmptyState, IconButton, Spinner } from "../../components/ui.js";
import { Resizer } from "../../components/Resizer.js";
import { TypeIcon } from "../../pages/Dashboard.js";
import { SECTIONS, SECTION_BY_ID } from "./sections.js";
import { Explorer } from "./Explorer.js";
import { TabBar } from "./TabBar.js";
import { AssistantPanel } from "./AssistantPanel.js";
import { BottomPanel } from "./BottomPanel.js";
import { OverviewPanel } from "./panels/OverviewPanel.js";
import { FilesPanel } from "./panels/FilesPanel.js";
import { ResearchPanel } from "./panels/ResearchPanel.js";
import { HardwarePanel } from "./panels/HardwarePanel.js";
import { HistoryPanel } from "./panels/HistoryPanel.js";
import { PlannedPanel } from "./panels/PlannedPanel.js";
import { useFileList, useQueueTask } from "../files/useFiles.js";
import { TestingPanel, TroubleshootingPanel } from "../testing/TestingPanels.js";

// Heavy panels (Monaco, three.js, React Flow, avr8js) load on first use.
const FilePane = lazy(() => import("../files/FilePane.js").then((m) => ({ default: m.FilePane })));
const EngineeringPanel = lazy(() => import("../engineering/EngineeringPanel.js").then((m) => ({ default: m.EngineeringPanel })));
const DocumentationPanel = lazy(() => import("../engineering/EngineeringPanel.js").then((m) => ({ default: m.DocumentationPanel })));
const BuildPanel = lazy(() => import("../build/BuildPanel.js").then((m) => ({ default: m.BuildPanel })));
const FirmwarePanel = lazy(() => import("../firmware/FirmwarePanel.js").then((m) => ({ default: m.FirmwarePanel })));
const FlowPanel = lazy(() => import("../flow/FlowPanel.js").then((m) => ({ default: m.FlowPanel })));
const ExplorerPanel = lazy(() => import("../explorer/ExplorerPanel.js").then((m) => ({ default: m.ExplorerPanel })));
const ReviewPanel = lazy(() => import("../review/ReviewPanel.js").then((m) => ({ default: m.ReviewPanel })));
const ToolsPanel = lazy(() => import("../tools/ToolsPanel.js").then((m) => ({ default: m.ToolsPanel })));
const VerifyAndShare = lazy(() => import("../community/VerifyAndShare.js").then((m) => ({ default: m.VerifyAndShare })));
const SimulationPanel = lazy(() => import("../simulation/SimulationPanel.js").then((m) => ({ default: m.SimulationPanel })));

const PanelFallback = () => (
  <div className="flex h-full min-h-40 items-center justify-center" role="status" aria-label="Loading panel">
    <Spinner />
  </div>
);
import { Tooltip } from "../../components/Tooltip.js";

function useIsDesktop() {
  const q = "(min-width: 768px)";
  const [v, setV] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setV(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return v;
}

export function ProjectWorkspace() {
  const { projectId = "" } = useParams<{ projectId: string }>();
  const project = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => api.get<Project>(`/projects/${projectId}`),
    retry: (n, e) => !(e instanceof ApiError && (e.status === 403 || e.status === 404)) && n < 2,
  });

  if (project.isLoading) {
    return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  }
  if (project.isError || !project.data) {
    const e = project.error as ApiError | null;
    return (
      <EmptyState
        icon={e?.status === 403 ? Lock : ShieldX}
        title={e?.status === 403 ? "This project is private" : "Project not found"}
        action={<Link to="/app/projects"><Button size="sm" variant="secondary">Back to projects</Button></Link>}
        className="pt-24"
      >
        {e?.status === 403 ? "You don't have access to it." : "It may have been deleted, or the link is wrong."}
      </EmptyState>
    );
  }
  return <Workspace project={project.data} />;
}

function Workspace({ project }: { project: Project }) {
  const ws = useWorkspace();
  const { register, unregister } = useCommands();
  const [params, setParams] = useSearchParams();
  const isDesktop = useIsDesktop();
  const [mobilePane, setMobilePane] = useState<"explorer" | "editor" | "assistant">("editor");
  const tasks = useTaskStream(project.id).data ?? [];
  const { active } = ws.layout(project.id);

  // URL ⇄ active tab (deep links and refresh restore the same view).
  const files = useFileList(project.id);
  const genFiles = useQueueTask(project.id, "/generate-files");
  const compile = useQueueTask(project.id, "/firmware/build");

  // A file tab whose file was deleted closes itself.
  useEffect(() => {
    if (!files.data) return;
    for (const t of ws.layout(project.id).tabs) {
      if (isFileTab(t) && !files.data.some((f) => f.id === t.slice(5))) ws.close(project.id, t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files.data]);

  useEffect(() => {
    const t = params.get("tab") as SectionId | `file:${string}` | null;
    if (t && (isFileTab(t) || SECTION_BY_ID[t as SectionId]) && t !== active) ws.open(project.id, t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (params.get("tab") !== active) setParams({ tab: active }, { replace: true });
  }, [active, params, setParams]);

  useEffect(() => {
    register("workspace", [
      ...SECTIONS.map((s) => ({
        id: `open-${s.id}`,
        group: "Open in project",
        title: `Open ${s.label}${s.planned ? ` (planned)` : ""}`,
        icon: s.icon,
        run: () => (ws.open(project.id, s.id), setMobilePane("editor")),
      })),
      { id: "gen-files", group: "Agent", title: "Generate project files (spec, price list, circuit, CAD, firmware)", icon: Sparkles, run: () => genFiles.mutate(undefined, { onSuccess: () => ws.set({ bottomOpen: true, bottomTab: "activity" }) }) },
      { id: "compile", group: "Firmware", title: "Compile firmware", icon: Hammer, run: () => compile.mutate(undefined, { onSuccess: () => ws.open(project.id, "software") }) },
      { id: "export", group: "Project", title: "Export project (.zip)", icon: Download, run: () => window.location.assign(`/api/v1/projects/${project.id}/export`) },
      ...(files.data ?? []).map((f) => ({ id: `file-${f.id}`, group: "Files", title: f.path, icon: Download, keywords: "open file", run: () => (ws.open(project.id, `file:${f.id}`), setMobilePane("editor")) })),
      { id: "ask", group: "Assistant", title: "Ask the project assistant", icon: Bot, shortcut: `${MOD}+I`, run: () => ws.set({ assistantOpen: true }) },
      { id: "toggle-explorer", group: "View", title: "Toggle explorer", icon: PanelLeft, shortcut: `${MOD}+B`, run: () => ws.toggle("explorerOpen") },
      { id: "toggle-bottom", group: "View", title: "Toggle bottom panel", icon: PanelBottom, shortcut: `${MOD}+J`, run: () => ws.toggle("bottomOpen") },
      { id: "open-serial", group: "Hardware", title: "Open serial monitor", icon: PanelBottom, run: () => ws.set({ bottomOpen: true, bottomTab: "serial" }) },
      { id: "open-activity", group: "View", title: "Show AI activity", icon: PanelBottom, run: () => ws.set({ bottomOpen: true, bottomTab: "activity" }) },
    ]);
    return () => unregister("workspace");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, register, unregister, ws, files.data]);

  useHotkeys({
    "mod+b": () => ws.toggle("explorerOpen"),
    "mod+j": () => ws.toggle("bottomOpen"),
    "mod+i": () => ws.toggle("assistantOpen"),
    "alt+w": () => ws.close(project.id, active),
  });

  const fileId = isFileTab(active) ? active.slice(5) : null;
  const section = fileId ? SECTION_BY_ID.overview : SECTION_BY_ID[active as SectionId] ?? SECTION_BY_ID.overview;
  const sectionId = (fileId ? "overview" : active) as SectionId;
  const openFilePath = fileId ? files.data?.find((f) => f.id === fileId)?.path : undefined;
  const runningTasks = tasks.filter((t) => t.status === "pending" || t.status === "active").length;

  const editor = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <TabBar projectId={project.id} files={files.data ?? []} />
      {fileId ? (
        <div key={active} className="anim-fade min-h-0 flex-1 overflow-hidden bg-bg-workspace">
          <Suspense fallback={<PanelFallback />}>
            <FilePane projectId={project.id} fileId={fileId} />
          </Suspense>
        </div>
      ) : (
        <div key={active} className="blueprint anim-fade min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-8">
          <Suspense fallback={<PanelFallback />}>
            {section.planned ? (
              <PlannedPanel section={section} />
            ) : active === "overview" ? (
              <OverviewPanel project={project} />
            ) : active === "files" ? (
              <FilesPanel projectId={project.id} />
            ) : active === "research" ? (
              <ResearchPanel projectId={project.id} tasks={tasks} />
            ) : active === "hardware" ? (
              <HardwarePanel projectId={project.id} />
            ) : active === "engineering" || active === "components" ? (
              <EngineeringPanel projectId={project.id} tasks={tasks} />
            ) : active === "build" ? (
            <BuildPanel projectId={project.id} />
          ) : active === "software" ? (
              <FirmwarePanel projectId={project.id} />
            ) : active === "simulation" ? (
              <SimulationPanel projectId={project.id} />
            ) : active === "testing" ? (
              <TestingPanel projectId={project.id} />
            ) : active === "troubleshooting" ? (
              <TroubleshootingPanel projectId={project.id} />
            ) : active === "tools" ? (
              <ToolsPanel projectId={project.id} />
            ) : active === "explorer" ? (
              <ExplorerPanel projectId={project.id} />
            ) : active === "flow" ? (
              <FlowPanel projectId={project.id} />
            ) : active === "review" ? (
              <ReviewPanel projectId={project.id} />
            ) : active === "share" ? (
              <VerifyAndShare project={project} />
            ) : active === "documentation" ? (
              <DocumentationPanel projectId={project.id} entries={files.data ?? []} />
            ) : (
              <HistoryPanel projectId={project.id} />
            )}
          </Suspense>
        </div>
      )}
      {isDesktop && ws.bottomOpen && (
        <>
          <Resizer axis="y" edge="start" value={ws.bottomHeight} min={120} max={600} onChange={(v) => ws.set({ bottomHeight: v })} label="Resize bottom panel" />
          <div style={{ height: ws.bottomHeight }} className="anim-rise shrink-0">
            <BottomPanel projectId={project.id} tasks={tasks} />
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      {/* Project header / toolbar */}
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border-subtle bg-bg-panel px-3">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-xs">
          <Link to="/app/projects" className="focus-ring rounded text-text-muted hover:text-text-primary">Projects</Link>
          <ChevronRight size={12} className="text-text-muted" />
          <TypeIcon type={project.type} />
          <span className="truncate font-medium text-text-primary">{project.title}</span>
        </nav>
        <Badge tone="info" className="hidden sm:inline-flex">{PROJECT_STATUS_LABELS[project.status]}</Badge>
        <Badge className="hidden font-mono sm:inline-flex">rev {project.currentRevision}</Badge>
        {project.visibility === "private" && <Lock size={12} className="hidden text-text-muted sm:block" aria-label="Private" />}
        <div className="flex-1" />
        {runningTasks > 0 && (
          <button type="button" onClick={() => ws.set({ bottomOpen: true, bottomTab: "activity" })} className="focus-ring hidden items-center gap-2 rounded px-2 py-1 text-[11px] text-accent-text hover:bg-bg-elevated sm:flex">
            <span className="bar-indeterminate h-1 w-10 rounded-full bg-bg-elevated" /> {runningTasks} running
          </button>
        )}
        <Tooltip label="Agent writes the spec, price list, circuit, 3D assembly, enclosure and firmware as project files">
          <span className="hidden lg:block">
            <Button size="xs" variant="secondary" disabled={genFiles.isPending} onClick={() => genFiles.mutate(undefined, { onSuccess: () => ws.set({ bottomOpen: true, bottomTab: "activity" }) })}>
              <Sparkles size={12} /> Generate files
            </Button>
          </span>
        </Tooltip>
        <Tooltip label="Export project (.zip)">
          <a href={`/api/v1/projects/${project.id}/export`} aria-label="Export project" className="focus-ring hidden h-7 w-7 items-center justify-center rounded-md text-text-muted hover:bg-bg-elevated hover:text-text-primary sm:flex"><Download size={15} /></a>
        </Tooltip>
        {isDesktop && (
          <div className="flex items-center gap-0.5">
            <IconButton icon={PanelLeft} label="Toggle explorer" shortcut={`${MOD}+B`} active={ws.explorerOpen} onClick={() => ws.toggle("explorerOpen")} className="h-7 w-7" size={15} />
            <IconButton icon={PanelBottom} label="Toggle bottom panel" shortcut={`${MOD}+J`} active={ws.bottomOpen} onClick={() => ws.toggle("bottomOpen")} className="h-7 w-7" size={15} />
            <IconButton icon={PanelRight} label="Toggle assistant" shortcut={`${MOD}+I`} active={ws.assistantOpen} onClick={() => ws.toggle("assistantOpen")} className="h-7 w-7" size={15} />
          </div>
        )}
      </div>

      {isDesktop ? (
        <div className="flex min-h-0 flex-1">
          {ws.explorerOpen && (
            <>
              <div style={{ width: ws.explorerWidth }} className="anim-slide-right shrink-0 overflow-hidden border-r border-border-subtle">
                <Explorer project={project} tasks={tasks} />
              </div>
              <Resizer axis="x" edge="end" value={ws.explorerWidth} min={180} max={420} onChange={(v) => ws.set({ explorerWidth: v })} label="Resize explorer" />
            </>
          )}
          {editor}
          {ws.assistantOpen && (
            <>
              <Resizer axis="x" edge="start" value={ws.assistantWidth} min={300} max={720} onChange={(v) => ws.set({ assistantWidth: v })} label="Resize assistant" />
              <div style={{ width: ws.assistantWidth }} className="anim-slide-left shrink-0 overflow-hidden border-l border-border-subtle">
                <AssistantPanel projectId={project.id} section={sectionId} openFilePath={openFilePath} />
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <div role="tablist" aria-label="Workspace panes" className="flex shrink-0 border-b border-border-subtle bg-bg-sidebar">
            {(["explorer", "editor", "assistant"] as const).map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={mobilePane === p}
                onClick={() => setMobilePane(p)}
                className={cn("flex-1 py-2 text-xs capitalize transition-colors", mobilePane === p ? "border-b-2 border-accent-primary text-text-primary" : "text-text-muted")}
              >
                {p === "editor" ? (openFilePath?.split("/").pop() ?? section.label) : p}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1">
            {mobilePane === "explorer" ? (
              <div className="anim-slide-right h-full">
                <Explorer project={project} tasks={tasks} onNavigate={() => setMobilePane("editor")} />
              </div>
            ) : mobilePane === "assistant" ? (
              <div className="anim-slide-left h-full"><AssistantPanel projectId={project.id} section={sectionId} openFilePath={openFilePath} /></div>
            ) : (
              <div className="flex h-full flex-col">{editor}</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
