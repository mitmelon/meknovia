import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVoiceStatus } from "../../hooks/useAiStatus.js";
import { useVoicePrefs } from "../../state/voice-prefs.js";
import { MicSegmenter, blobToWav16k, recordingSupported } from "./audio.js";

/**
 * Voice conversation with the assistant. Each direction uses one of two engines:
 *
 *  - "browser": the Web Speech API (SpeechRecognition / speechSynthesis). Free,
 *    but missing in some browsers (e.g. Firefox), and in Chrome the audio goes
 *    to the browser vendor's speech service.
 *  - "provider": the AI provider's speech models through the server
 *    (speech-to-text and text-to-speech with the user's own keys when set).
 *    Works in any browser that can record audio.
 *
 * Barge-in: while the assistant talks, listening continues. Speaking over it
 * stops it. Saying "continue" resumes where it stopped.
 */

// Minimal typings: SpeechRecognition isn't in TypeScript's DOM lib.
interface RecognitionAlternative { transcript: string }
interface RecognitionResult { isFinal: boolean; 0: RecognitionAlternative; length: number }
interface RecognitionEvent { resultIndex: number; results: { length: number;[i: number]: RecognitionResult } }
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const voiceSupport = () => ({
  listen: !!recognitionCtor(),
  speak: typeof window !== "undefined" && "speechSynthesis" in window,
});

const RESUME = /^\s*(continue|go on|resume|keep going|carry on)[\s.!]*$/i;
const STOP = /^\s*(stop|quiet|be quiet|pause|hold on|wait)[\s.!]*$/i;

/** Turn Markdown into something worth reading aloud. Code is summarised, not read. */
export function speakableText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " (code block shown on screen) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#>]+/g, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function splitSentences(text: string): string[] {
  return (text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

/** Group sentences into requests of ≤ `max` characters (fewer provider calls, still interruptible between chunks). */
export function chunkForSpeech(sentences: string[], max = 350): string[] {
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && cur.length + s.length + 1 > max) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? `${cur} ${s}` : s;
    while (cur.length > max * 2) {
      // A single very long sentence: split at a space.
      const cut = cur.lastIndexOf(" ", max * 2);
      out.push(cur.slice(0, cut > 0 ? cut : max * 2));
      cur = cur.slice(cut > 0 ? cut + 1 : max * 2);
    }
  }
  if (cur) out.push(cur);
  return out;
}

export type VoiceEngine = "browser" | "provider";

export interface VoiceOptions {
  projectId: string;
  /** Called with a finished utterance that should be sent to the assistant. */
  onUtterance(text: string): void;
  lang?: string;
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { message?: string } };
    return j.error?.message ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export function useVoice({ projectId, onUtterance, lang = navigator.language || "en-US" }: VoiceOptions) {
  const support = voiceSupport();
  const recording = recordingSupported();
  const status = useVoiceStatus();
  const prefs = useVoicePrefs();

  // Which engine serves each direction, and why one isn't available.
  const listenEngine = useMemo<VoiceEngine | null>(() => {
    const provider = recording && status.data?.speechToText ? "provider" : null;
    const browser = support.listen ? "browser" : null;
    return prefs.listen === "browser" ? browser : prefs.listen === "provider" ? provider : browser ?? provider;
  }, [prefs.listen, recording, support.listen, status.data]);
  const speakEngine = useMemo<VoiceEngine | null>(() => {
    const provider = status.data?.textToSpeech ? "provider" : null;
    const browser = support.speak ? "browser" : null;
    return prefs.speak === "browser" ? browser : prefs.speak === "provider" ? provider : browser ?? provider;
  }, [prefs.speak, support.speak, status.data]);

  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [interim, setInterim] = useState("");
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canResume, setCanResume] = useState(false);

  const onUtteranceRef = useRef(onUtterance);
  onUtteranceRef.current = onUtterance;
  const speakingRef = useRef(false);
  const wantListening = useRef(false);

  // ---- Speaking: queue of chunks, shared by both engines ----
  const queue = useRef<string[]>([]);
  const generation = useRef(0); // bumps on every new speak()/stop so late async results are ignored
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const prefetched = useRef<{ text: string; url: Promise<string> } | null>(null);

  const fetchSpeech = useCallback(
    async (text: string): Promise<string> => {
      const res = await fetch(`/api/v1/projects/${projectId}/voice/speak`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error(await errorMessage(res));
      return URL.createObjectURL(await res.blob());
    },
    [projectId],
  );

  const finishSpeaking = useCallback(() => {
    speakingRef.current = false;
    setSpeaking(false);
    setCanResume(false);
  }, []);

  const playNext = useCallback(
    async (engine: VoiceEngine, gen: number) => {
      const next = queue.current.shift();
      if (!next) return finishSpeaking();
      if (engine === "browser") {
        const u = new SpeechSynthesisUtterance(next);
        u.lang = lang;
        u.onend = () => gen === generation.current && speakingRef.current && void playNext(engine, gen);
        u.onerror = () => gen === generation.current && finishSpeaking();
        window.speechSynthesis.speak(u);
        return;
      }
      try {
        const pre = prefetched.current?.text === next ? prefetched.current.url : null;
        const url = await (pre ?? fetchSpeech(next));
        prefetched.current = null;
        if (gen !== generation.current) return URL.revokeObjectURL(url);
        // Fetch the following chunk while this one plays.
        const following = queue.current[0];
        if (following) prefetched.current = { text: following, url: fetchSpeech(following) };
        const audio = new Audio(url);
        audioEl.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          if (audioEl.current === audio) audioEl.current = null;
          if (gen === generation.current && speakingRef.current) void playNext(engine, gen);
        };
        await audio.play();
      } catch (e) {
        if (gen !== generation.current) return;
        setError(e instanceof Error ? `Couldn't speak the reply: ${e.message}` : "Couldn't speak the reply");
        queue.current = [];
        finishSpeaking();
      }
    },
    [fetchSpeech, finishSpeaking, lang],
  );

  const speak = useCallback(
    (markdown: string) => {
      if (!speakEngine) return;
      if (support.speak) window.speechSynthesis.cancel();
      audioEl.current?.pause();
      audioEl.current = null;
      prefetched.current = null;
      const gen = ++generation.current;
      queue.current = chunkForSpeech(splitSentences(speakableText(markdown)), speakEngine === "provider" ? 350 : 160);
      if (!queue.current.length) return;
      setError(null);
      speakingRef.current = true;
      setSpeaking(true);
      setCanResume(false);
      void playNext(speakEngine, gen);
    },
    [speakEngine, support.speak, playNext],
  );

  /** Stop talking but remember the rest so "continue" can resume. */
  const interrupt = useCallback(() => {
    if (!speakingRef.current) return;
    speakingRef.current = false;
    if (support.speak) window.speechSynthesis.cancel();
    audioEl.current?.pause(); // provider audio resumes from this exact spot
    setSpeaking(false);
    setCanResume(queue.current.length > 0 || !!audioEl.current);
  }, [support.speak]);

  const resume = useCallback(() => {
    if (speakingRef.current || !speakEngine) return;
    const audio = audioEl.current;
    if (audio) {
      speakingRef.current = true;
      setSpeaking(true);
      setCanResume(false);
      void audio.play();
      return;
    }
    if (!queue.current.length) return;
    speakingRef.current = true;
    setSpeaking(true);
    setCanResume(false);
    void playNext(speakEngine, generation.current);
  }, [speakEngine, playNext]);

  const stopSpeaking = useCallback(() => {
    generation.current++;
    queue.current = [];
    prefetched.current = null;
    if (support.speak) window.speechSynthesis.cancel();
    audioEl.current?.pause();
    audioEl.current = null;
    finishSpeaking();
  }, [support.speak, finishSpeaking]);

  // ---- Listening: browser recognition ----
  const rec = useRef<Recognition | null>(null);

  const handleText = useCallback(
    (text: string) => {
      if (RESUME.test(text)) resume();
      else if (STOP.test(text)) interrupt();
      else {
        interrupt();
        onUtteranceRef.current(text);
      }
    },
    [resume, interrupt],
  );

  const startBrowserListening = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    if (rec.current) return;
    const r = new Ctor();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        const text = res[0].transcript.trim();
        if (!text) continue;
        if (res.isFinal) {
          setInterim("");
          handleText(text);
        } else partial += `${text} `;
      }
      setInterim(partial.trim());
      // Barge-in: two or more words while the assistant talks stops it.
      if (speakingRef.current && partial.trim().split(/\s+/).length >= 2) interrupt();
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      setError(
        e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "Microphone permission was denied."
          : e.error === "network"
            ? "The browser's speech service couldn't be reached. You can switch to AI provider voice in the voice menu."
            : `Speech recognition error: ${e.error}`,
      );
      wantListening.current = false;
    };
    // Browsers end continuous sessions after silence; restart while wanted.
    r.onend = () => {
      rec.current = null;
      if (wantListening.current) {
        try {
          startBrowserListening();
        } catch {
          wantListening.current = false;
          setListening(false);
        }
      } else {
        setListening(false);
        setInterim("");
      }
    };
    rec.current = r;
    r.start();
    setListening(true);
  }, [lang, handleText, interrupt]);

  // ---- Listening: provider speech-to-text ----
  const segmenter = useRef<MicSegmenter | null>(null);

  const transcribeUtterance = useCallback(
    async (blob: Blob) => {
      setTranscribing(true);
      setInterim("");
      try {
        const wav = await blobToWav16k(blob);
        if (!wav) return; // nothing intelligible in it
        const form = new FormData();
        form.append("audio", new Blob([wav], { type: "audio/wav" }), "speech.wav");
        form.append("language", lang);
        const res = await fetch(`/api/v1/projects/${projectId}/voice/transcribe`, { method: "POST", credentials: "include", body: form });
        if (!res.ok) throw new Error(await errorMessage(res));
        const body = (await res.json()) as { data: { text: string } };
        const text = body.data.text.trim();
        if (text && wantListening.current) handleText(text);
      } catch (e) {
        setError(e instanceof Error ? `Couldn't transcribe: ${e.message}` : "Couldn't transcribe");
      } finally {
        setTranscribing(false);
      }
    },
    [projectId, lang, handleText],
  );

  const startProviderListening = useCallback(async () => {
    if (segmenter.current) return;
    const s = new MicSegmenter({
      onSpeechStart: () => {
        setInterim("…");
        // Voice over the assistant's voice stops it (echo cancellation + a higher threshold below keep it from hearing itself).
        interrupt();
      },
      onUtterance: (blob) => void transcribeUtterance(blob),
      thresholdBoost: () => (speakingRef.current ? 2.5 : 1),
    });
    try {
      await s.start();
    } catch (e) {
      s.stop();
      wantListening.current = false;
      setError((e as Error).name === "NotAllowedError" ? "Microphone permission was denied." : `Microphone unavailable: ${(e as Error).message}`);
      return;
    }
    segmenter.current = s;
    setListening(true);
  }, [interrupt, transcribeUtterance]);

  const startListening = useCallback(() => {
    if (!listenEngine) return;
    setError(null);
    wantListening.current = true;
    if (listenEngine === "browser") startBrowserListening();
    else void startProviderListening();
  }, [listenEngine, startBrowserListening, startProviderListening]);

  const stopListening = useCallback(() => {
    wantListening.current = false;
    rec.current?.stop();
    segmenter.current?.stop();
    segmenter.current = null;
    setListening(false);
    setInterim("");
  }, []);

  useEffect(
    () => () => {
      wantListening.current = false;
      generation.current++;
      rec.current?.abort();
      segmenter.current?.stop();
      audioEl.current?.pause();
      if (support.speak) window.speechSynthesis.cancel();
    },
    [support.speak],
  );

  const reason = (dir: "listen" | "speak") => {
    const pref = prefs[dir];
    if (pref === "provider") return "No AI speech provider is set up. Add a Gemini, OpenAI or Meta key in Settings → Your API keys.";
    if (pref === "browser") return "This browser doesn't support that. Try the AI provider option.";
    return dir === "listen"
      ? "This browser can't recognise speech, and no AI speech provider is set up (Settings → Your API keys: Gemini, OpenAI or Meta)."
      : "This browser can't speak, and no AI voice provider is set up (Settings → Your API keys: Gemini or OpenAI).";
  };

  return {
    listenEngine,
    speakEngine,
    listenUnavailable: listenEngine ? null : reason("listen"),
    speakUnavailable: speakEngine ? null : reason("speak"),
    providers: status.data ?? null,
    listening,
    speaking,
    transcribing,
    interim,
    error,
    canResume,
    startListening,
    stopListening,
    speak,
    interrupt,
    resume,
    stopSpeaking,
  };
}
