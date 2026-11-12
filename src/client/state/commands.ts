import { create } from "zustand";
import type { LucideIcon } from "lucide-react";

export interface Command {
  id: string;
  title: string;
  group: string;
  icon?: LucideIcon;
  shortcut?: string;
  keywords?: string;
  run: () => void;
}

/**
 * Command registry. Pages register their commands while mounted (e.g. the
 * project workspace adds "Open Research"); the palette lists whatever is
 * registered right now, so every command it shows actually works.
 */
interface CommandState {
  open: boolean;
  sources: Record<string, Command[]>;
  setOpen(open: boolean): void;
  register(source: string, commands: Command[]): void;
  unregister(source: string): void;
}

export const useCommands = create<CommandState>((set) => ({
  open: false,
  sources: {},
  setOpen: (open) => set({ open }),
  register: (source, commands) => set((s) => ({ sources: { ...s.sources, [source]: commands } })),
  unregister: (source) =>
    set((s) => {
      const { [source]: _removed, ...rest } = s.sources;
      return { sources: rest };
    }),
}));
