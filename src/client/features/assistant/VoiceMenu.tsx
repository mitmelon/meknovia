import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Settings2 } from "lucide-react";
import { useVoicePrefs, type VoiceSource } from "../../state/voice-prefs.js";
import type { VoiceStatus } from "../../hooks/useAiStatus.js";
import { IconButton } from "../../components/ui.js";
import type { VoiceEngine } from "./useVoice.js";

const OPTIONS: { id: VoiceSource; label: string }[] = [
  { id: "auto", label: "Automatic" },
  { id: "browser", label: "Browser" },
  { id: "provider", label: "AI provider" },
];

const engineText = (e: VoiceEngine | null, p: VoiceStatus["speechToText"], browserNote: string) =>
  e === "browser" ? browserNote : e === "provider" && p ? `${p.provider}${p.model ? ` · ${p.model}` : ""}${p.source === "user" ? " (your key)" : ""}` : "not available";

/** Pick where speech comes from, and see what each choice does with the audio. */
export function VoiceMenu({ providers, listenEngine, speakEngine }: { providers: VoiceStatus | null; listenEngine: VoiceEngine | null; speakEngine: VoiceEngine | null }) {
  const [open, setOpen] = useState(false);
  const prefs = useVoicePrefs();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const select = (dir: "listen" | "speak", label: string) => (
    <label className="block">
      <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-text-muted">{label}</span>
      <select value={prefs[dir]} onChange={(e) => prefs.set({ [dir]: e.target.value as VoiceSource })} className="input h-8 w-full text-xs">
        {OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  );

  return (
    <div className="relative" ref={box}>
      <IconButton icon={Settings2} label="Voice settings" active={open} onClick={() => setOpen((v) => !v)} className="h-7 w-7" size={14} />
      {open && (
        <div role="dialog" aria-label="Voice settings" className="anim-pop absolute bottom-9 left-0 z-20 w-72 space-y-3 rounded-lg border border-border-subtle bg-bg-elevated p-3 text-xs shadow-xl">
          {select("listen", "Listening (speech to text)")}
          <p className="-mt-2 text-[11px] text-text-muted">Now: {engineText(listenEngine, providers?.speechToText ?? null, "browser speech service")}</p>
          {select("speak", "Speaking (text to speech)")}
          <p className="-mt-2 text-[11px] text-text-muted">Now: {engineText(speakEngine, providers?.textToSpeech ?? null, "browser voice")}</p>
          <p className="border-t border-border-subtle pt-2 text-[11px] leading-snug text-text-muted">
            Browser: free, but not in every browser, and Chrome sends your audio to Google's speech service. AI provider: each spoken turn is sent through the server to your provider's speech model (Gemini, OpenAI or Meta) and isn't stored here. Add keys in{" "}
            <Link to="/app/settings" className="text-accent-primary underline">Settings</Link>.
          </p>
        </div>
      )}
    </div>
  );
}
