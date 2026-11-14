import { useMemo, useState } from "react";
import { NavLink, Navigate, useParams } from "react-router-dom";
import { Activity, Info, Puzzle, Keyboard, KeyRound, Mic, Palette, Search, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import { cn } from "../lib/cn.js";
import { AccountTab } from "./settings/AccountTab.js";
import { AppearanceTab } from "./settings/AppearanceTab.js";
import { SecurityTab } from "./settings/SecurityTab.js";
import { ProvidersTab } from "./settings/ProvidersTab.js";
import { VoiceTab } from "./settings/VoiceTab.js";
import { SystemTab } from "./settings/SystemTab.js";
import { PluginsTab } from "./settings/PluginsTab.js";
import { AboutTab, ShortcutsTab } from "./settings/InfoTabs.js";

interface Tab {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Extra words the search box matches. */
  keywords: string;
  Component: () => React.JSX.Element;
}

const GROUPS: { title: string; tabs: Tab[] }[] = [
  {
    title: "You",
    tabs: [
      { id: "account", label: "Account", icon: UserRound, keywords: "profile name email country currency experience level interests", Component: AccountTab },
      { id: "appearance", label: "Appearance", icon: Palette, keywords: "theme dark light system colour color font editor minimap motion", Component: AppearanceTab },
      { id: "security", label: "Security", icon: ShieldCheck, keywords: "password two factor 2fa authenticator recovery sessions sign out", Component: SecurityTab },
    ],
  },
  {
    title: "Tools",
    tabs: [
      { id: "providers", label: "AI providers & keys", icon: KeyRound, keywords: "api key gemini openai anthropic meta bedrock mouser model byok", Component: ProvidersTab },
      { id: "voice", label: "Voice & camera", icon: Mic, keywords: "speech microphone speaker camera talk listen text to speech stt tts", Component: VoiceTab },
      { id: "plugins", label: "Plugins", icon: Puzzle, keywords: "plugin extension add parts chips data json install", Component: PluginsTab },
      { id: "system", label: "System", icon: Activity, keywords: "status server docker toolchain browser webgl serial health", Component: SystemTab },
    ],
  },
  {
    title: "Help",
    tabs: [
      { id: "shortcuts", label: "Keyboard shortcuts", icon: Keyboard, keywords: "keys hotkeys commands", Component: ShortcutsTab },
      { id: "about", label: "About", icon: Info, keywords: "version docs help honesty", Component: AboutTab },
    ],
  },
];
const ALL = GROUPS.flatMap((g) => g.tabs);

/**
 * Settings: a list of sections on the left (with search), the chosen section
 * on the right. Each section has its own address (/app/settings/security) so
 * it can be linked to. The right side scrolls on its own.
 */
export function Settings() {
  const { tab } = useParams();
  const [q, setQ] = useState("");
  const current = ALL.find((t) => t.id === tab);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return GROUPS;
    return GROUPS.map((g) => ({ ...g, tabs: g.tabs.filter((t) => `${t.label} ${t.keywords}`.toLowerCase().includes(needle)) })).filter((g) => g.tabs.length);
  }, [q]);

  if (!current) return <Navigate to="/app/settings/account" replace />;
  const { Component } = current;

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <aside aria-label="Settings sections" className="flex shrink-0 flex-col border-b border-border-subtle bg-bg-sidebar md:w-64 md:border-b-0 md:border-r">
        <div className="p-3 md:p-4">
          <h1 className="mb-3 hidden px-1 text-lg font-semibold tracking-tight md:block">Settings</h1>
          <label className="relative block">
            <span className="sr-only">Search settings</span>
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="input h-9 rounded-full pl-9" />
          </label>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:block md:flex-1 md:space-y-5 md:overflow-y-auto md:overflow-x-visible md:px-4 md:pb-6">
          {groups.length === 0 && <p className="px-2 py-3 text-sm text-text-muted">Nothing matches "{q}".</p>}
          {groups.map((g) => (
            <div key={g.title} className="flex gap-1 md:block md:space-y-0.5">
              <div className="mb-1 hidden px-2 text-xs font-medium text-text-muted md:block">{g.title}</div>
              {g.tabs.map(({ id, label, icon: Icon }) => (
                <NavLink
                  key={id}
                  to={`/app/settings/${id}`}
                  className={({ isActive }) =>
                    cn(
                      "focus-ring flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13.5px] transition-colors",
                      isActive ? "bg-bg-elevated font-medium text-text-primary" : "text-text-secondary hover:bg-bg-panel hover:text-text-primary",
                    )
                  }
                >
                  <Icon size={16} strokeWidth={1.75} className="shrink-0" />
                  {label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-bg-workspace" aria-label={current.label}>
        <div className="mx-auto max-w-2xl px-5 py-8 md:px-10 md:py-12">
          <Component />
        </div>
      </main>
    </div>
  );
}
