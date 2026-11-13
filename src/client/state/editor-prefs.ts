import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Code editor preferences (Settings → Appearance). Stored in this browser only. */
interface EditorPrefs {
  fontSize: number;
  minimap: boolean;
  wordWrap: boolean;
  set(patch: Partial<Pick<EditorPrefs, "fontSize" | "minimap" | "wordWrap">>): void;
}

export const useEditorPrefs = create<EditorPrefs>()(
  persist((set) => ({ fontSize: 13, minimap: true, wordWrap: false, set: (p) => set(p) }), {
    name: "meknovia.editor",
    partialize: (s) => ({ fontSize: s.fontSize, minimap: s.minimap, wordWrap: s.wordWrap }),
  }),
);
