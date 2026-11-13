import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "../lib/cn.js";
import { useThemeStore, type ThemeMode } from "../state/theme.js";
import { IconButton } from "./ui.js";

export const THEME_OPTIONS: { id: ThemeMode; label: string; icon: typeof Sun; hint: string }[] = [
  { id: "system", label: "System", icon: Monitor, hint: "Match your device" },
  { id: "light", label: "Light", icon: Sun, hint: "Always light" },
  { id: "dark", label: "Dark", icon: Moon, hint: "Always dark" },
];

/** One button that cycles system → light → dark. For app bars and the landing page. */
export function ThemeToggle({ className }: { className?: string }) {
  const { mode, setMode } = useThemeStore();
  const i = THEME_OPTIONS.findIndex((o) => o.id === mode);
  const next = THEME_OPTIONS[(i + 1) % THEME_OPTIONS.length]!;
  const cur = THEME_OPTIONS[i]!;
  return <IconButton icon={cur.icon} label={`Theme: ${cur.label}. Switch to ${next.label}`} onClick={() => setMode(next.id)} className={className} />;
}

/** Three-way picker (Settings → Appearance). */
export function ThemePicker() {
  const { mode, setMode } = useThemeStore();
  return (
    <div role="radiogroup" aria-label="Colour theme" className="grid grid-cols-3 gap-3">
      {THEME_OPTIONS.map(({ id, label, icon: Icon, hint }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={mode === id}
          onClick={() => setMode(id)}
          className={cn(
            "focus-ring group rounded-xl border p-3 text-left transition-colors",
            mode === id ? "border-accent-primary bg-accent-primary/5" : "border-border-subtle hover:bg-bg-panel",
          )}
        >
          <ThemeSwatch id={id} />
          <div className="mt-2.5 flex items-center gap-1.5 text-sm font-medium"><Icon size={14} className="text-text-secondary" /> {label}</div>
          <div className="text-xs text-text-muted">{hint}</div>
        </button>
      ))}
    </div>
  );
}

/** A tiny drawing of the workspace in each theme (colours are fixed here on purpose, so they preview the *other* theme too). */
function ThemeSwatch({ id }: { id: ThemeMode }) {
  const dark = { bg: "#0a0a0a", side: "#0e0e0e", panel: "#181818", line: "#2a2a2a", text: "#ededed" };
  const light = { bg: "#ffffff", side: "#f6f6f6", panel: "#f4f4f4", line: "#e2e2e2", text: "#0a0a0a" };
  const half = (c: typeof dark, w: number, x: number) => (
    <g>
      <rect x={x} y="0" width={w} height="64" fill={c.bg} />
      <rect x={x} y="0" width={Math.min(w, 22)} height="64" fill={c.side} />
      <rect x={x + 28} y="10" width="26" height="5" rx="2.5" fill={c.text} opacity=".85" />
      <rect x={x + 28} y="22" width={Math.max(0, w - 36)} height="14" rx="4" fill={c.panel} />
      <rect x={x + 28} y="42" width="22" height="5" rx="2.5" fill="#f5b301" />
    </g>
  );
  return (
    <svg viewBox="0 0 120 64" className="w-full overflow-hidden rounded-lg border border-border-subtle" aria-hidden>
      {id === "dark" && half(dark, 120, 0)}
      {id === "light" && half(light, 120, 0)}
      {id === "system" && (
        <>
          <clipPath id="sys-left"><rect x="0" y="0" width="60" height="64" /></clipPath>
          <clipPath id="sys-right"><rect x="60" y="0" width="60" height="64" /></clipPath>
          <g clipPath="url(#sys-left)">{half(light, 120, 0)}</g>
          <g clipPath="url(#sys-right)">{half(dark, 120, 0)}</g>
        </>
      )}
    </svg>
  );
}
