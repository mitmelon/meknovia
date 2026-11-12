import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  Bot,
  ChevronDown,
  ChevronRight,
  Compass,
  FlaskConical,
  FolderOpen,
  Keyboard,
  Lightbulb,
  Plus,
  Search,
  Usb,
  Wrench,
  X,
} from "lucide-react";
import {
  AI_PROVIDER_LABELS,
  PROJECT_STATUS_LABELS,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
  describeUsbDevice,
  type Project,
  type ProjectType,
} from "@meknovia/shared";
import { api } from "../lib/api.js";
import { cn } from "../lib/cn.js";
import { MOD, hex4, timeAgo } from "../lib/format.js";
import { useAuthStore } from "../state/auth.js";
import { useAiStatus } from "../hooks/useAiStatus.js";
import { Badge, EmptyState, IconButton, Skeleton, StatusDot } from "../components/ui.js";
import { Tooltip } from "../components/Tooltip.js";
import { Kbd } from "../components/Kbd.js";

export const TYPE_META: Record<ProjectType, { icon: typeof Compass; tone: string; blurb: string }> = {
  reconstruction: { icon: Compass, tone: "text-accent-primary", blurb: "Rebuild a forgotten invention or historical device from evidence." },
  invention: { icon: Lightbulb, tone: "text-warning", blurb: "Turn your idea, sketch or photo into a buildable design." },
  restoration: { icon: Wrench, tone: "text-information", blurb: "Diagnose and repair broken hardware, even with missing parts." },
  experiment: { icon: FlaskConical, tone: "text-success", blurb: "Learn by building a small, guided experiment." },
};

interface ActivityItem {
  id: string;
  projectId: string;
  projectTitle: string;
  type: string;
  message: string;
  createdAt: string;
}

export function Dashboard() {
  const { user } = useAuthStore();
  const projects = useQuery({
    queryKey: ["projects", "all"],
    queryFn: () => api.get<{ items: Project[]; total: number }>("/projects?limit=100"),
  });
  const activity = useQuery({
    queryKey: ["activity"],
    queryFn: () => api.get<ActivityItem[]>("/projects/activity"),
  });

  const items = projects.data?.items ?? [];
  const latest = items[0];

  return (
    <div className="flex h-full min-h-0">
      <ProjectExplorer projects={items} loading={projects.isLoading} />

      {/* Editor area */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-end border-b border-border-subtle bg-bg-sidebar">
          <div className="flex h-full items-center gap-2 border-r border-border-subtle border-t-2 border-t-accent-primary bg-bg-workspace px-4 text-xs text-text-primary">
            <Activity size={13} className="text-accent-primary" /> Welcome
          </div>
        </div>

        <div className="blueprint min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-4xl px-6 py-8 md:px-10">
            <div className="anim-rise mb-8">
              <p className="font-mono text-xs text-accent-primary">// workspace</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight">
                Welcome back{user?.displayName ? `, ${user.displayName}` : ""}.
              </h1>
              <p className="mt-1 text-sm text-text-secondary">Pick up where you left off, or start something new.</p>
            </div>

            {latest && (
              <Link
                to={`/app/projects/${latest.id}`}
                className="anim-rise focus-ring group mb-8 block overflow-hidden rounded-lg border border-border-subtle bg-bg-panel transition-all duration-200 hover:-translate-y-0.5 hover:border-accent-primary/50 hover:shadow-lg hover:shadow-black/30"
              >
                <div className="h-0.5 bg-gradient-to-r from-accent-primary to-accent-secondary" />
                <div className="flex items-center gap-4 p-5">
                  <TypeIcon type={latest.type} large />
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Continue working</div>
                    <div className="mt-0.5 truncate text-base font-semibold">{latest.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                      <Badge tone="info">{PROJECT_STATUS_LABELS[latest.status]}</Badge>
                      <span className="font-mono">rev {latest.currentRevision}</span>
                      <span>·</span>
                      <span>updated {timeAgo(latest.updatedAt)}</span>
                    </div>
                  </div>
                  <span className="flex items-center gap-1 text-xs font-medium text-accent-primary">
                    Open <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
                  </span>
                </div>
              </Link>
            )}

            <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Start</h2>
            <div className="stagger mb-10 grid gap-3 sm:grid-cols-2">
              {PROJECT_TYPES.map((t) => (
                <Link
                  key={t}
                  to={`/app/projects/new?type=${t}`}
                  className="focus-ring group flex items-start gap-3 rounded-lg border border-border-subtle bg-bg-panel/80 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-accent-primary/40 hover:bg-bg-panel"
                >
                  <TypeIcon type={t} />
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{PROJECT_TYPE_LABELS[t]}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-text-secondary">{TYPE_META[t].blurb}</div>
                  </div>
                  <ArrowRight size={14} className="ml-auto mt-1 shrink-0 text-text-muted opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
                </Link>
              ))}
            </div>

            <h2 className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              <Activity size={12} /> Engineering activity
            </h2>
            <div className="overflow-hidden rounded-lg border border-border-subtle bg-bg-panel/80">
              {activity.isLoading ? (
                <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-5" />)}</div>
              ) : !activity.data?.length ? (
                <EmptyState icon={Activity} title="No activity yet">
                  Uploads, research runs, hardware connections and edits will show up here.
                </EmptyState>
              ) : (
                <ol className="stagger divide-y divide-border-subtle">
                  {activity.data.slice(0, 12).map((e) => (
                    <li key={e.id}>
                      <Link to={`/app/projects/${e.projectId}`} className="focus-ring flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-bg-elevated/60">
                        <StatusDot tone={e.type.includes("failed") ? "error" : e.type.includes("completed") ? "success" : "accent"} />
                        <span className="min-w-0 flex-1 truncate">
                          <span className="text-text-secondary">{e.projectTitle}</span>
                          <span className="mx-2 text-text-muted">›</span>
                          {e.message}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-text-muted">{timeAgo(e.createdAt)}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      </section>

      <SidePanel />
    </div>
  );
}

export function TypeIcon({ type, large }: { type: ProjectType; large?: boolean }) {
  const { icon: Icon, tone } = TYPE_META[type];
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-md border border-border-subtle bg-bg-elevated", large ? "h-11 w-11" : "h-8 w-8", tone)}>
      <Icon size={large ? 20 : 15} />
    </span>
  );
}

function ProjectExplorer({ projects, loading }: { projects: Project[]; loading: boolean }) {
  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const navigate = useNavigate();

  const groups = useMemo(() => {
    const q = filter.toLowerCase();
    return PROJECT_TYPES.map((t) => ({
      type: t,
      items: projects.filter((p) => p.type === t && (!q || p.title.toLowerCase().includes(q))),
    }));
  }, [projects, filter]);

  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r border-border-subtle bg-bg-sidebar lg:flex" aria-label="Project explorer">
      <div className="flex h-9 items-center justify-between px-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Explorer</span>
        <IconButton icon={Plus} label="New project" size={14} onClick={() => navigate("/app/projects/new")} className="h-6 w-6" />
      </div>
      <div className="px-2 pb-2">
        <div className="relative">
          <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter projects"
            aria-label="Filter projects"
            className="h-7 w-full rounded border border-border-subtle bg-bg-main pl-7 pr-6 text-xs placeholder:text-text-muted focus:border-accent-primary focus:outline-none"
          />
          {filter && (
            <button type="button" aria-label="Clear filter" onClick={() => setFilter("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary">
              <X size={12} />
            </button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-3" role="tree">
        {loading
          ? <div className="space-y-2 px-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} />)}</div>
          : groups.map(({ type, items }) => {
            const open = !collapsed[type];
            const Icon = TYPE_META[type].icon;
            return (
              <div key={type} role="treeitem" aria-expanded={open}>
                <button
                  type="button"
                  onClick={() => setCollapsed((c) => ({ ...c, [type]: open }))}
                  className="focus-ring flex w-full items-center gap-1 px-2 py-1 text-left text-xs font-medium text-text-secondary hover:bg-bg-elevated"
                >
                  {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <Icon size={13} className={TYPE_META[type].tone} />
                  <span className="flex-1 truncate capitalize">{type}</span>
                  <span className="font-mono text-[10px] text-text-muted">{items.length}</span>
                </button>
                {open && (
                  <ul role="group" className="anim-fade">
                    {items.map((p) => (
                      <li key={p.id}>
                        <Link
                          to={`/app/projects/${p.id}`}
                          className="focus-ring flex items-center gap-2 py-1 pl-8 pr-2 text-xs text-text-secondary transition-colors hover:bg-bg-elevated hover:text-text-primary"
                          title={p.title}
                        >
                          <FolderOpen size={12} className="shrink-0 text-text-muted" />
                          <span className="truncate">{p.title}</span>
                        </Link>
                      </li>
                    ))}
                    {items.length === 0 && <li className="py-1 pl-8 text-[11px] text-text-muted">empty</li>}
                  </ul>
                )}
              </div>
            );
          })}
      </div>
    </aside>
  );
}

/** Right panel: real hardware (authorized Web Serial ports) and AI provider state. */
function SidePanel() {
  const ai = useAiStatus();
  const [ports, setPorts] = useState<SerialPortInfo[] | null>(null);
  const serialSupported = typeof navigator !== "undefined" && !!navigator.serial;

  useEffect(() => {
    if (!navigator.serial) return;
    const load = () => navigator.serial!.getPorts().then((p) => setPorts(p.map((x) => x.getInfo())));
    void load();
    navigator.serial.addEventListener("connect", load);
    navigator.serial.addEventListener("disconnect", load);
    return () => {
      navigator.serial?.removeEventListener("connect", load);
      navigator.serial?.removeEventListener("disconnect", load);
    };
  }, []);

  return (
    <aside className="hidden w-72 shrink-0 flex-col overflow-y-auto border-l border-border-subtle bg-bg-sidebar xl:flex" aria-label="Workspace status">
      <PanelSection icon={Usb} title="Hardware">
        {!serialSupported ? (
          <p className="text-xs leading-relaxed text-text-secondary">
            Hardware connections use <span className="text-text-primary">Web Serial</span>, available in Chrome, Edge and Brave on desktop.
            This browser doesn't support it.
          </p>
        ) : ports === null ? (
          <Skeleton />
        ) : ports.length === 0 ? (
          <p className="text-xs leading-relaxed text-text-secondary">
            No boards authorized yet. Open a project and use <span className="text-text-primary">Hardware → Connect</span> to plug in an Arduino, ESP32, Pico or other USB-serial board.
          </p>
        ) : (
          <ul className="space-y-2">
            {ports.map((p, i) => (
              <li key={i} className="rounded-md border border-border-subtle bg-bg-panel p-2">
                <div className="flex items-center gap-2 text-xs">
                  <StatusDot tone="success" />
                  <span className="font-mono">{hex4(p.usbVendorId)}:{hex4(p.usbProductId)}</span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-text-muted">{describeUsbDevice(p.usbVendorId)}</p>
              </li>
            ))}
          </ul>
        )}
      </PanelSection>

      <PanelSection icon={Bot} title="AI providers">
        {ai.isLoading ? (
          <Skeleton />
        ) : (
          <ul className="space-y-1.5">
            {ai.data?.providers.map((p) => (
              <li key={p.provider}>
                <Tooltip side="left" label={p.available ? `Models: ${[p.model, p.fastModel, p.imageModel].filter(Boolean).join(", ")}` : "Not configured on the server"}>
                  <div tabIndex={0} className="focus-ring flex items-center gap-2 rounded px-1 py-1 text-xs">
                    <StatusDot tone={p.available ? "success" : "muted"} />
                    <span className={p.available ? "text-text-primary" : "text-text-muted"}>{AI_PROVIDER_LABELS[p.provider]}</span>
                    {p.available && <span className="ml-auto truncate font-mono text-[10px] text-text-muted">{p.model}</span>}
                  </div>
                </Tooltip>
              </li>
            ))}
          </ul>
        )}
        {ai.data && !ai.data.anyAvailable && (
          <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
            The workspace is fully usable without AI. Add a provider key on the server to enable research, the assistant and image generation.
          </p>
        )}
      </PanelSection>

      <PanelSection icon={Keyboard} title="Shortcuts">
        <dl className="space-y-1.5 text-xs">
          {[
            ["Command palette", `${MOD}+K`],
            ["Toggle explorer", `${MOD}+B`],
            ["Toggle bottom panel", `${MOD}+J`],
            ["Toggle assistant", `${MOD}+I`],
            ["Close tab", "Alt+W"],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between">
              <dt className="text-text-secondary">{k}</dt>
              <dd><Kbd>{v}</Kbd></dd>
            </div>
          ))}
        </dl>
      </PanelSection>
    </aside>
  );
}

function PanelSection({ icon: Icon, title, children }: { icon: typeof Usb; title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border-subtle px-3 py-3">
      <h2 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
        <Icon size={12} /> {title}
      </h2>
      {children}
    </section>
  );
}
