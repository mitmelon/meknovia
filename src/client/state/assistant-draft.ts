import { create } from "zustand";

/**
 * Lets any panel hand a question to the assistant ("Ask about this file",
 * "Ask about this board") without the panels knowing about each other.
 */
interface DraftState {
  text: string;
  assetIds: string[];
  includeSerial: boolean;
  /** Bumped on every handoff so the assistant can focus its input. */
  nonce: number;
  handoff(input: { text: string; assetIds?: string[]; includeSerial?: boolean }): void;
  setText(text: string): void;
  setAssetIds(ids: string[]): void;
  setIncludeSerial(v: boolean): void;
  reset(): void;
}

export const useAssistantDraft = create<DraftState>((set) => ({
  text: "",
  assetIds: [],
  includeSerial: false,
  nonce: 0,
  handoff: ({ text, assetIds = [], includeSerial = false }) =>
    set((s) => ({ text, assetIds, includeSerial, nonce: s.nonce + 1 })),
  setText: (text) => set({ text }),
  setAssetIds: (assetIds) => set({ assetIds }),
  setIncludeSerial: (includeSerial) => set({ includeSerial }),
  reset: () => set({ text: "", assetIds: [], includeSerial: false }),
}));
