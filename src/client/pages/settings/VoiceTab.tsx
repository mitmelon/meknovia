import { useEffect, useRef, useState } from "react";
import { Camera, Mic, Volume2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useVoiceStatus } from "../../hooks/useAiStatus.js";
import { Button } from "../../components/ui.js";
import { useVoicePrefs, type VoiceSource } from "../../state/voice-prefs.js";
import { recordingSupported } from "../../features/assistant/audio.js";
import { Group, Page, Row } from "./kit.js";

const OPTIONS: { id: VoiceSource; label: string }[] = [
  { id: "auto", label: "Automatic" },
  { id: "browser", label: "This browser" },
  { id: "provider", label: "AI provider" },
];

export function VoiceTab() {
  const prefs = useVoicePrefs();
  const status = useVoiceStatus();
  const stt = status.data?.speechToText;
  const tts = status.data?.textToSpeech;
  const providerText = (p: typeof stt) => (p ? `${p.provider}${p.model ? ` · ${p.model}` : ""}${p.source === "user" ? " (your key)" : ""}` : "none set up");
  const browserListen = typeof window !== "undefined" && !!((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition);
  const browserSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

  const select = (dir: "listen" | "speak") => (
    <select aria-label={dir === "listen" ? "Listening source" : "Speaking source"} className="input w-44" value={prefs[dir]} onChange={(e) => prefs.set({ [dir]: e.target.value as VoiceSource })}>
      {OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );

  return (
    <Page title="Voice & camera" intro="Talk to the assistant while your hands are busy, and show it what you're building. Choose where speech is processed, and check your devices.">
      <Group title="Where speech comes from" footer={<>Browser speech is free but isn't in every browser, and in Chrome the audio goes to Google's speech service. AI provider speech goes through this server to your provider's speech model and isn't stored. Add keys in <Link to="/app/settings/providers" className="text-accent-text underline">AI providers</Link>.</>}>
        <Row label="Listening" hint={`This browser: ${browserListen ? "available" : "not available"} · AI provider: ${providerText(stt)}`}>{select("listen")}</Row>
        <Row label="Speaking" hint={`This browser: ${browserSpeak ? "available" : "not available"} · AI provider: ${providerText(tts)}`}>{select("speak")}</Row>
      </Group>

      <Group title="Check your devices" footer="Tests run in your browser. Nothing is recorded or uploaded, except the voice test, which asks your provider to say one fixed sentence.">
        <MicTest />
        <SpeakerTest providerReady={!!tts} browserReady={browserSpeak} source={prefs.speak} />
        <CameraTest />
      </Group>
    </Page>
  );
}

function MicTest() {
  const [state, setState] = useState<"idle" | "listening" | "error">("idle");
  const [level, setLevel] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const stop = useRef<() => void>(() => undefined);
  useEffect(() => () => stop.current(), []);

  async function start() {
    setMsg(null);
    if (!recordingSupported()) {
      setState("error");
      return setMsg("This browser can't record audio here (it needs HTTPS or localhost).");
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(new ArrayBuffer(an.fftSize * 4));
      let peak = 0;
      const t = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 6);
        peak = Math.max(peak, lvl);
        setLevel(lvl);
      }, 50);
      const end = () => {
        clearInterval(t);
        stream.getTracks().forEach((x) => x.stop());
        void ctx.close();
        setLevel(0);
        setState("idle");
        setMsg(peak > 0.08 ? "Your microphone works." : "I couldn't hear anything. Check that the right microphone is selected and not muted.");
      };
      stop.current = end;
      setState("listening");
      setTimeout(() => stop.current === end && end(), 5000);
    } catch (e) {
      setState("error");
      setMsg((e as Error).name === "NotAllowedError" ? "Microphone permission was denied. Allow it in your browser's site settings." : `Microphone unavailable: ${(e as Error).message}`);
    }
  }

  return (
    <Row label={<span className="flex items-center gap-2"><Mic size={15} className="text-text-secondary" /> Microphone</span>} hint={state === "listening" ? "Say something for a few seconds…" : msg ?? "Check that your voice is picked up."}>
      <div className="flex items-center gap-3">
        {state === "listening" && (
          <div role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={1} aria-valuenow={Number(level.toFixed(2))} className="h-2 w-28 overflow-hidden rounded-full bg-bg-elevated">
            <div className="h-full rounded-full bg-success transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
        )}
        <Button size="sm" variant="secondary" disabled={state === "listening"} onClick={() => void start()}>Test microphone</Button>
      </div>
    </Row>
  );
}

function SpeakerTest({ providerReady, browserReady, source }: { providerReady: boolean; browserReady: boolean; source: VoiceSource }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const useProvider = source === "provider" || (source === "auto" && !browserReady);
  const unavailable = useProvider ? !providerReady : !browserReady;

  async function play() {
    setErr(null);
    setBusy(true);
    try {
      if (useProvider) {
        const res = await fetch("/api/v1/voice/test", { method: "POST", credentials: "include" });
        if (!res.ok) throw new Error(((await res.json()) as { error?: { message?: string } }).error?.message ?? `HTTP ${res.status}`);
        const url = URL.createObjectURL(await res.blob());
        const a = new Audio(url);
        a.onended = () => URL.revokeObjectURL(url);
        await a.play();
      } else {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance("This is how your build assistant will sound."));
      }
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Row label={<span className="flex items-center gap-2"><Volume2 size={15} className="text-text-secondary" /> Voice</span>} hint={unavailable ? (useProvider ? "No AI provider with a text-to-speech model is set up." : "This browser can't speak.") : `Plays one sentence using ${useProvider ? "your AI provider" : "this browser"}.`}>
      <div className="flex items-center gap-3">
        {err instanceof Error && <span role="alert" className="max-w-56 truncate text-xs text-error" title={err.message}>{err.message}</span>}
        <Button size="sm" variant="secondary" disabled={unavailable || busy} onClick={() => void play()}>Play test voice</Button>
      </div>
    </Row>
  );
}

function CameraTest() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);

  async function toggle() {
    if (on) {
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
      setOn(false);
      return;
    }
    setMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) return setMsg("This browser can't use a camera here (it needs HTTPS or localhost).");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 } } });
      setOn(true);
      requestAnimationFrame(() => {
        if (video.current) {
          video.current.srcObject = stream.current;
          void video.current.play();
        }
      });
    } catch (e) {
      setMsg((e as Error).name === "NotAllowedError" ? "Camera permission was denied. Allow it in your browser's site settings." : `Camera unavailable: ${(e as Error).message}`);
    }
  }

  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm"><Camera size={15} className="text-text-secondary" /> Camera</div>
          <div className="mt-0.5 text-xs text-text-muted">{msg ?? "Preview what the assistant will see when you point it at your build."}</div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void toggle()}>{on ? "Turn off" : "Test camera"}</Button>
      </div>
      {on && <video ref={video} muted playsInline aria-label="Camera test preview" className="anim-fade mt-3 aspect-video w-full max-w-sm rounded-xl bg-black object-cover" />}
    </div>
  );
}

