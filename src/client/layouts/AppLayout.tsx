import { Suspense, useEffect } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  Compass,
  Cpu,
  FolderKanban,
  HelpCircle,
  Home,
  Library as LibraryIcon,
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

const RAIL = [
  { to: "/app", icon: Home, label: "Home", end: true },
  { to: "/app/projects", icon: FolderKanban, label: "Projects" },
  { to: "/app/discover", icon: Compass, label: "Discover" },
  { to: "/app/library", icon: LibraryIcon, label: "Library" },
  { to: "/app/components", icon: Cpu, label: "Components" },
  { to: "/app/community", icon: Users, label: "Community" },
];

export function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, checked, fetchMe, logout } = useAuthStore();
  const { setOpen, register, unregister } = useCommands();
  const railCollapsed = useWorkspace((s) => s.railCollapsed);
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
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border-subtle bg-bg-sidebar px-2">
        <IconButton icon={PanelLeft} label={railCollapsed ? "Show activity rail" : "Hide activity rail"} onClick={() => toggle("railCollapsed")} className="hidden md:flex" />
        <Link to="/app" className="focus-ring rounded px-1" aria-label="MEKNOVIA home">
          <Wordmark />
        </Link>

        <button
          type="button"
          onClick={() => setOpen(true)}
          className="focus-ring mx-auto hidden h-7 w-full max-w-md items-center gap-2 rounded-md border border-border-subtle bg-bg-main px-3 text-xs text-text-muted transition-colors hover:border-text-muted hover:text-text-secondary sm:flex"
          aria-label="Search and run commands"
        >
          <Search size={13} />
          <span className="flex-1 text-left">Search projects, open sections, run commands…</span>
          <Kbd>{MOD}+K</Kbd>
        </button>

        <div className="ml-auto flex items-center gap-0.5 sm:ml-0">
          <IconButton icon={Search} label="Command palette" shortcut={`${MOD}+K`} onClick={() => setOpen(true)} className="sm:hidden" />
          <Tooltip label="New project">
            <Link to="/app/projects/new" aria-label="New project" className="focus-ring flex h-8 items-center gap-1.5 rounded-md bg-accent-primary px-2.5 text-xs font-medium text-bg-main transition-colors hover:bg-accent-secondary">
              <Plus size={14} /> <span className="hidden lg:inline">New</span>
            </Link>
          </Tooltip>
          <IconButton icon={Bell} label="Notifications: planned, not yet available" disabled />
          <IconButton icon={HelpCircle} label={`Keyboard shortcuts: ${MOD}+K commands · ${MOD}+B explorer · ${MOD}+J bottom panel · ${MOD}+I assistant`} />
          <Tooltip label={`${user.displayName ?? user.email} · Settings`}>
            <Link to="/app/settings" aria-label="Account settings" className="focus-ring ml-1 flex h-7 w-7 items-center justify-center rounded-full border border-accent-primary/40 bg-accent-primary/10 font-mono text-[10px] font-bold text-accent-primary transition-transform hover:scale-105">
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
            railCollapsed ? "w-0 overflow-hidden border-r-0 opacity-0" : "w-12 opacity-100",
          )}
        >
          {RAIL.map(({ to, icon: Icon, label, end }) => (
            <Tooltip key={to} label={label} side="right">
              <NavLink
                to={to}
                end={end}
                aria-label={label}
                className={({ isActive }) =>
                  cn(
                    "focus-ring relative flex h-10 w-10 items-center justify-center rounded-md transition-colors duration-150",
                    isActive
                      ? "text-accent-primary before:absolute before:-left-1 before:top-2 before:h-6 before:w-0.5 before:rounded before:bg-accent-primary"
                      : "text-text-muted hover:bg-bg-elevated hover:text-text-primary",
                  )
                }
              >
                <Icon size={19} />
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
                  isActive ? "text-accent-primary" : "text-text-muted hover:bg-bg-elevated hover:text-text-primary")
              }
            >
              <SettingsIcon size={19} />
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
            className={({ isActive }) => cn("flex flex-col items-center gap-0.5 rounded px-3 py-1 text-[10px]", isActive ? "text-accent-primary" : "text-text-muted")}>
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
