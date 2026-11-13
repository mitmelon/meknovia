/**
 * Microphone capture for provider-based speech (used when the browser has no
 * speech recognition, or the user prefers AI voices).
 *
 *  mic → voice-activity detection → one recorded utterance → decode →
 *  16 kHz mono → 16-bit PCM WAV → POST /voice/transcribe
 *
 * The audio of one spoken turn is sent to the server and not kept.
 */

export const TARGET_RATE = 16_000;

export function rms(buf: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!;
  return Math.sqrt(sum / Math.max(1, buf.length));
}

/** 16-bit mono PCM WAV. */
export function encodeWav(samples: Float32Array, rate: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return out;
}

/** Average channels to mono. */
export function downmix(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]!;
  const out = new Float32Array(channels[0]!.length);
  for (const c of channels) for (let i = 0; i < out.length; i++) out[i]! += c[i]! / channels.length;
  return out;
}

/** Drop leading/trailing silence, keeping a little padding so words aren't clipped. */
export function trimSilence(samples: Float32Array, rate: number, opts: { threshold?: number; padMs?: number } = {}): Float32Array {
  const threshold = opts.threshold ?? 0.012;
  const pad = Math.round(((opts.padMs ?? 300) / 1000) * rate);
  const win = Math.round(rate * 0.02);
  let first = -1;
  let last = -1;
  for (let i = 0; i + win <= samples.length; i += win) {
    if (rms(samples.subarray(i, i + win)) > threshold) {
      if (first < 0) first = i;
      last = i + win;
    }
  }
  if (first < 0) return new Float32Array(0);
  return samples.slice(Math.max(0, first - pad), Math.min(samples.length, last + pad));
}

/** Decode a recorded blob (webm/ogg/mp4) and convert it to a 16 kHz mono WAV. Returns null when there's no speech in it. */
export async function blobToWav16k(blob: Blob): Promise<Uint8Array<ArrayBuffer> | null> {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * TARGET_RATE), TARGET_RATE);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination); // the offline context mixes down to mono and resamples
    src.start();
    const rendered = await off.startRendering();
    const trimmed = trimSilence(rendered.getChannelData(0), TARGET_RATE);
    return trimmed.length < TARGET_RATE * 0.2 ? null : encodeWav(trimmed, TARGET_RATE);
  } finally {
    void ctx.close();
  }
}

// ---------------------------------------------------------------------------
// Voice-activity detection + utterance recording
// ---------------------------------------------------------------------------

export interface SegmenterOptions {
  /** Speech detected (after ~160 ms of sustained voice). */
  onSpeechStart(): void;
  /** One complete utterance, ended by ~0.9 s of silence. */
  onUtterance(blob: Blob): void;
  onLevel?(level: number): void;
  /** Multiplier for the detection threshold, e.g. higher while the assistant is talking to ignore its echo. */
  thresholdBoost?(): number;
}

const TICK_MS = 40;
const START_AFTER_MS = 160;
const END_AFTER_MS = 900;
const MAX_UTTERANCE_MS = 60_000;
const IDLE_RESTART_MS = 20_000;

const RECORDER_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
export const recordingSupported = () =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined" && typeof AudioContext !== "undefined";

export class MicSegmenter {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private recorder: MediaRecorder | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private chunks: Blob[] = [];
  private floor = 0.004;
  private loudMs = 0;
  private quietMs = 0;
  private speakingMs = 0;
  private recorderAge = 0;
  private heard = false;
  private emit = false;
  private stopped = false;

  constructor(private o: SegmenterOptions) {}

  async start(): Promise<void> {
    // Echo cancellation matters: the assistant's own voice must not trigger "barge-in".
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.ctx = new AudioContext();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.ctx.createMediaStreamSource(this.stream).connect(this.analyser);
    this.startRecorder();
    const buf = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    this.timer = setInterval(() => this.tick(buf), TICK_MS);
  }

  private startRecorder() {
    if (this.stopped || !this.stream) return;
    const mimeType = RECORDER_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const r = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      const emit = this.emit;
      this.emit = false;
      if (emit && chunks.length) this.o.onUtterance(new Blob(chunks, { type: r.mimeType || mimeType || "audio/webm" }));
      this.startRecorder();
    };
    this.recorder = r;
    this.chunks = chunks;
    this.recorderAge = 0;
    this.heard = false;
    this.loudMs = 0;
    this.quietMs = 0;
    this.speakingMs = 0;
    r.start();
  }

  private tick(buf: Float32Array<ArrayBuffer>) {
    if (!this.analyser || this.stopped) return;
    this.analyser.getFloatTimeDomainData(buf);
    const level = rms(buf);
    this.o.onLevel?.(level);
    const threshold = Math.max(0.015, this.floor * 3) * (this.o.thresholdBoost?.() ?? 1);
    const loud = level > threshold;
    if (!loud && !this.heard) this.floor = this.floor * 0.95 + level * 0.05; // learn the room's noise

    this.recorderAge += TICK_MS;
    if (!this.heard) {
      this.loudMs = loud ? this.loudMs + TICK_MS : 0;
      if (this.loudMs >= START_AFTER_MS) {
        this.heard = true;
        this.quietMs = 0;
        this.o.onSpeechStart();
      } else if (this.recorderAge > IDLE_RESTART_MS) {
        // Nothing said for a while: drop the silent recording so it can't grow forever.
        this.recorder?.stop();
      }
      return;
    }
    this.speakingMs += TICK_MS;
    this.quietMs = loud ? 0 : this.quietMs + TICK_MS;
    if (this.quietMs >= END_AFTER_MS || this.speakingMs >= MAX_UTTERANCE_MS) {
      this.emit = true;
      this.recorder?.stop();
    }
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.emit = false;
    if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.stream = null;
    this.ctx = null;
  }
}
