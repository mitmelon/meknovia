import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Voice conversation with the assistant using the browser's Web Speech API.
 *
 * - Listening: SpeechRecognition (Chrome/Edge/Safari). In Chrome the audio is
 *   processed by the browser vendor's speech service, not by Meknovia.
 * - Speaking: speechSynthesis, sentence by sentence so it can be interrupted
 *   and resumed.
 * - Barge-in: while the assistant is speaking, recognition stays on. As soon
 *   as the user says a couple of words, speech stops ("interrupt"). Saying
 *   "continue" / "go on" / "resume" picks up where it stopped.
 */

// Minimal typings: SpeechRecognition isn't in TypeScript's DOM lib.
interface RecognitionAlternative { transcript: string }
interface RecognitionResult { isFinal: boolean; 0: RecognitionAlternative; length: number }
interface RecognitionEvent { resultIndex: number; results: { length: number; [i: number]: RecognitionResult } }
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

export interface VoiceOptions {
  /** Called with a finished utterance that should be sent to the assistant. */
  onUtterance(text: string): void;
  lang?: string;
}

export function useVoice({ onUtterance, lang = navigator.language || "en-US" }: VoiceOptions) {
  const support = voiceSupport();
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [canResume, setCanResume] = useState(false);

  const rec = useRef<Recognition | null>(null);
  const wantListening = useRef(false);
  const queue = useRef<string[]>([]);
  const speakingRef = useRef(false);
  const onUtteranceRef = useRef(onUtterance);
  onUtteranceRef.current = onUtterance;

  const speakNext = useCallback(() => {
    const next = queue.current.shift();
    if (!next) {
      speakingRef.current = false;
      setSpeaking(false);
      setCanResume(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(next);
    u.lang = lang;
    u.onend = () => speakingRef.current && speakNext();
    u.onerror = () => {
      speakingRef.current = false;
      setSpeaking(false);
    };
    window.speechSynthesis.speak(u);
  }, [lang]);

  const speak = useCallback(
    (markdown: string) => {
      if (!support.speak) return;
      window.speechSynthesis.cancel();
      queue.current = splitSentences(speakableText(markdown));
      if (!queue.current.length) return;
      speakingRef.current = true;
      setSpeaking(true);
      setCanResume(false);
      speakNext();
    },
    [support.speak, speakNext],
  );

  /** Stop talking but remember the rest so "continue" can resume. */
  const interrupt = useCallback(() => {
    if (!speakingRef.current) return;
    speakingRef.current = false;
    window.speechSynthesis.cancel();
    setSpeaking(false);
    setCanResume(queue.current.length > 0);
  }, []);

  const resume = useCallback(() => {
    if (!queue.current.length) return;
    speakingRef.current = true;
    setSpeaking(true);
    setCanResume(false);
    speakNext();
  }, [speakNext]);

  const stopSpeaking = useCallback(() => {
    queue.current = [];
    interrupt();
    setCanResume(false);
  }, [interrupt]);

  const startListening = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    setError(null);
    wantListening.current = true;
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
          if (RESUME.test(text)) {
            resume();
          } else if (STOP.test(text)) {
            interrupt();
          } else {
            interrupt();
            onUtteranceRef.current(text);
          }
        } else {
          partial += `${text} `;
        }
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
            ? "The browser's speech service couldn't be reached."
            : `Speech recognition error: ${e.error}`,
      );
      wantListening.current = false;
    };
    // Browsers end continuous sessions after silence; restart while wanted.
    r.onend = () => {
      rec.current = null;
      if (wantListening.current) {
        try {
          startListening();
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
  }, [lang, interrupt, resume]);

  const stopListening = useCallback(() => {
    wantListening.current = false;
    rec.current?.stop();
    setListening(false);
    setInterim("");
  }, []);

  useEffect(
    () => () => {
      wantListening.current = false;
      rec.current?.abort();
      if (support.speak) window.speechSynthesis.cancel();
    },
    [support.speak],
  );

  return { support, listening, speaking, interim, error, canResume, startListening, stopListening, speak, interrupt, resume, stopSpeaking };
}
