import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Colour theme: light, dark, or follow the operating system.
 * A UI preference only (stored in this browser, never on the server).
 * index.html applies the saved choice before first paint, so there's no flash.
 */
export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "meknovia.theme";

interface ThemeState {
  mode: ThemeMode;
  setMode(mode: ThemeMode): void;
}

export const useThemeStore = create<ThemeState>()(
  persist((set) => ({ mode: "system", setMode: (mode) => set({ mode }) }), {
    name: THEME_STORAGE_KEY,
    partialize: (s) => ({ mode: s.mode }),
  }),
);

const query = () => (typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null);

export const resolveTheme = (mode: ThemeMode, systemDark: boolean): ResolvedTheme => (mode === "system" ? (systemDark ? "dark" : "light") : mode);

function subscribeSystem(cb: () => void) {
  const q = query();
  q?.addEventListener("change", cb);
  return () => q?.removeEventListener("change", cb);
}
const systemPrefersDark = () => query()?.matches ?? true;

/** The theme actually in effect right now (follows the OS when mode is "system"). */
export function useResolvedTheme(): ResolvedTheme {
  const mode = useThemeStore((s) => s.mode);
  const systemDark = useSyncExternalStore(subscribeSystem, systemPrefersDark, () => true);
  return resolveTheme(mode, systemDark);
}

/** Keeps <html data-theme> in sync. Mount once, near the root. */
export function useApplyTheme() {
  const resolved = useResolvedTheme();
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", resolved);
  }, [resolved]);
}
