import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Where speech comes from. "auto" uses the browser's built-in speech when it
 * has it and falls back to the AI provider's speech models otherwise.
 * UI preference only: no account or project data is stored here.
 */
export type VoiceSource = "auto" | "browser" | "provider";

interface VoicePrefs {
  listen: VoiceSource;
  speak: VoiceSource;
  set(patch: Partial<Pick<VoicePrefs, "listen" | "speak">>): void;
}

export const useVoicePrefs = create<VoicePrefs>()(
  persist((set) => ({ listen: "auto", speak: "auto", set: (patch) => set(patch) }), {
    name: "meknovia.voice",
    partialize: (s) => ({ listen: s.listen, speak: s.speak }),
  }),
);
