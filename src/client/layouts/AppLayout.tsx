import { Suspense, useEffect } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ShieldAlert,
  BookOpen,
  Compass,
  Cpu,
  FolderKanban,
  GraduationCap,
  HelpCircle,
  Home,
  LogOut,
  PanelLeft,
  Plus,
  Search,
  Settings as SettingsIcon,
  Users,
} from "lucide-react";
import { cn } from "../lib/cn.js";
import { MOD } from "../lib/format.js";
import { useHotkeys } from "../lib/hotkeys.js";
import { useAuthStore } from "../state/auth.js";
import { useCommands } from "../state/commands.js";
import { useWorkspace } from "../state/workspace.js";
import { CommandPalette } from "../components/CommandPalette.js";
import { StatusBar } from "../components/StatusBar.js";
import { Wordmark } from "../components/Logo.js";
import { Tooltip } from "../components/Tooltip.js";
import { IconButton, Spinner } from "../components/ui.js";
import { Kbd } from "../components/Kbd.js";
import { ThemeToggle } from "../components/ThemeToggle.js";
import { NotificationBell } from "../components/NotificationBell.js";
import { useModerator } from "../pages/Moderation.js";

const RAIL = [
  { to: "/app", icon: Home, label: "Home", end: true },
  { to: "/app/projects", icon: FolderKanban, label: "Projects" },
  { to: "/app/discover", icon: Compass, label: "Discover" },
  { to: "/app/components", icon: Cpu, label: "Components" },
  { to: "/app/community", icon: Users, label: "Community" },
  { to: "/app/classes", icon: GraduationCap, label: "Classes" },
];

export function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, checked, fetchMe, logout } = useAuthStore();
  const { setOpen, register, unregister } = useCommands();
  const railCollapsed = useWorkspace((s) => s.railCollapsed);
  const moderator = useModerator().data?.moderator ?? false;
  const rail = moderator ? [...RAIL, { to: "/app/moderation", icon: ShieldAlert, label: "Moderation" }] : RAIL;
  const toggle = useWorkspace((s) => s.toggle);

  // Restore the session from the HTTP-only cookie (survives refresh).
  useEffect(() => {
    if (!checked) void fetchMe();
  }, [checked, fetchMe]);

  useEffect(() => {
    register("global", [
      { id: "nav-home", group: "Go to", title: "Home", icon: Home, run: () => navigate("/app") },
      { id: "nav-projects", group: "Go to", title: "Projects", icon: FolderKanban, run: () => navigate("/app/projects") },
      { id: "new-project", group: "Project", title: "Create project", icon: Plus, keywords: "new start invention reconstruction repair", run: () => navigate("/app/projects/new") },
      { id: "nav-discover", group: "Go to", title: "Discover", icon: Compass, run: () => navigate("/app/discover") },
      { id: "nav-components", group: "Go to", title: "Components", icon: Cpu, keywords: "parts bom", run: () => navigate("/app/components") },
      { id: "nav-settings", group: "Go to", title: "Settings", icon: SettingsIcon, run: () => navigate("/app/settings") },
      { id: "toggle-rail", group: "View", title: "Toggle activity rail", icon: PanelLeft, run: () => toggle("railCollapsed") },
    ]);
    return () => unregister("global");
  }, [navigate, register, unregister, toggle]);

  useHotkeys({
    "mod+k": () => setOpen(true),
    "mod+shift+p": () => setOpen(true),
  });

  if (!checked) {
    return (
      <div className="flex h-full items-center justify-center bg-bg-main">
        <Spinner />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!user.onboarded) return <Navigate to="/onboarding" replace />;

  const initials = (user.displayName ?? user.email).slice(0, 2).toUpperCase();

  return (
    <div className="flex h-full flex-col bg-bg-main text-text-primary">
      {/* Top application bar */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border-subtle bg-bg-sidebar px-3">
        <IconButton icon={PanelLeft} label={railCollapsed ? "Show activity rail" : "Hide activity rail"} onClick={() => toggle("railCollapsed")} className="hidden md:flex" />
        <Link to="/app" className="focus-ring rounded px-1" aria-label="MEKNOVIA home">
          <Wordmark />
        </Link>

        <button
          type="button"
          onClick={() => setOpen(true)}
          className="focus-ring mx-auto hidden h-8 w-full max-w-lg items-center gap-2 rounded-full bg-bg-panel px-3.5 text-[13px] text-text-muted transition-colors hover:bg-bg-elevated hover:text-text-secondary sm:flex"
          aria-label="Search and run commands"
        >
          <Search size={13} />
          <span className="flex-1 text-left">Search projects, open sections, run commands…</span>
          <Kbd>{MOD}+K</Kbd>
        </button>

        <div className="ml-auto flex items-center gap-0.5 sm:ml-0">
          <IconButton icon={Search} label="Command palette" shortcut={`${MOD}+K`} onClick={() => setOpen(true)} className="sm:hidden" />
          <Tooltip label="New project">
            <Link to="/app/projects/new" aria-label="New project" className="focus-ring flex h-8 items-center gap-1.5 rounded-full bg-accent-primary px-3.5 text-[13px] font-medium text-on-accent transition-colors hover:bg-accent-hover">
              <Plus size={14} /> <span className="hidden lg:inline">New</span>
            </Link>
          </Tooltip>
          <ThemeToggle />
          <NotificationBell />
          <IconButton icon={HelpCircle} label={`Keyboard shortcuts: ${MOD}+K commands · ${MOD}+B explorer · ${MOD}+J bottom panel · ${MOD}+I assistant`} />
          <Tooltip label="Documentation">
            <a href="https://zionmatrix.gitbook.io/meknovia/" target="_blank" rel="noopener noreferrer" aria-label="Documentation" className="focus-ring flex h-8 w-8 items-center justify-center rounded text-text-muted hover:text-text-primary">
              <BookOpen size={16} />
            </a>
          </Tooltip>
          <Tooltip label={`${user.displayName ?? user.email} · Settings`}>
            <Link to="/app/settings" aria-label="Account settings" className="focus-ring ml-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-bg-elevated text-[11px] font-semibold text-text-primary transition-colors hover:bg-border-subtle">
              {initials}
            </Link>
          </Tooltip>
          <IconButton
            icon={LogOut}
            label="Log out"
            onClick={async () => {
              await logout();
              navigate("/login");
            }}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Left activity rail (desktop) */}
        <nav
          aria-label="Primary"
          className={cn(
            "hidden shrink-0 flex-col items-center gap-1 border-r border-border-subtle bg-bg-sidebar py-2 transition-[width,opacity] duration-200 md:flex",
            railCollapsed ? "w-0 overflow-hidden border-r-0 opacity-0" : "w-14 opacity-100",
          )}
        >
          {rail.map(({ to, icon: Icon, label, ...rest }) => (
            <Tooltip key={to} label={label} side="right">
              <NavLink
                to={to}
                end={"end" in rest ? rest.end : undefined}
                aria-label={label}
                className={({ isActive }) =>
                  cn(
                    "focus-ring relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors duration-150",
                    isActive
                      ? "bg-bg-elevated text-text-primary before:absolute before:-left-2 before:top-2.5 before:h-5 before:w-[3px] before:rounded-r before:bg-accent-primary"
                      : "text-text-muted hover:bg-bg-panel hover:text-text-primary",
                  )
                }
              >
                <Icon size={20} strokeWidth={1.75} />
              </NavLink>
            </Tooltip>
          ))}
          <div className="flex-1" />
          <Tooltip label="Settings" side="right">
            <NavLink
              to="/app/settings"
              aria-label="Settings"
              className={({ isActive }) =>
                cn("focus-ring flex h-10 w-10 items-center justify-center rounded-md transition-colors",
                  isActive ? "bg-bg-elevated text-text-primary" : "text-text-muted hover:bg-bg-panel hover:text-text-primary")
              }
            >
              <SettingsIcon size={20} strokeWidth={1.75} />
            </NavLink>
          </Tooltip>
        </nav>

        <main className="min-w-0 flex-1 overflow-hidden bg-bg-workspace">
          <Suspense fallback={<div className="flex h-full items-center justify-center"><Spinner /></div>}>
            <div key={location.pathname.split("/").slice(0, 4).join("/")} className="anim-fade h-full">
              <Outlet />
            </div>
          </Suspense>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav aria-label="Primary" className="flex shrink-0 justify-around border-t border-border-subtle bg-bg-sidebar py-1 md:hidden">
        {[...RAIL.slice(0, 4), { to: "/app/settings", icon: SettingsIcon, label: "Settings", end: false }].map(({ to, icon: Icon, label, end }) => (
          <NavLink key={to} to={to} end={end} aria-label={label}
            className={({ isActive }) => cn("flex flex-col items-center gap-0.5 rounded px-3 py-1 text-[10px]", isActive ? "text-accent-text" : "text-text-muted")}>
            <Icon size={18} />
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="hidden md:block"><StatusBar /></div>
      <CommandPalette />
    </div>
  );
}
