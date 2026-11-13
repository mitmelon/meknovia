import type { Db, ObjectId } from "mongodb";
import { z } from "zod";
import { AiUnavailableError } from "../../ai/registry.js";
import { AiProviderError } from "../../ai/types.js";
import { createTaskRecord, updateTaskProgress } from "../../queues/index.js";
import { HttpError, badRequest } from "../../utils/index.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { FilesService } from "../files/files.service.js";
import { ProjectService } from "../projects/project.service.js";

/** ~2 minutes of 16 kHz mono 16-bit audio: one spoken turn, never a recording session. */
export const MAX_VOICE_AUDIO_BYTES = 4 * 1024 * 1024;

export const speakSchema = z.object({ text: z.string().trim().min(1).max(4000) }).strict();

/** Check it's a PCM WAV and return its duration in seconds. */
export function wavInfo(buf: Buffer): { seconds: number; sampleRate: number; channels: number } {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw badRequest("Audio must be a WAV file");
  let off = 12;
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") fmt = { format: buf.readUInt16LE(off + 8), channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    if (id === "data") {
      if (!fmt || fmt.format !== 1 || fmt.bits !== 16) throw badRequest("Audio must be 16-bit PCM WAV");
      const bytes = Math.min(size, buf.length - off - 8);
      return { seconds: bytes / (fmt.rate * fmt.channels * 2), sampleRate: fmt.rate, channels: fmt.channels };
    }
    off += 8 + size + (size % 2);
  }
  throw badRequest("WAV file has no audio data");
}

/**
 * Speech for the project assistant through the user's (or server's) AI
 * providers: used when the browser has no speech support, or the user picks
 * AI voices. Audio is processed per turn and never stored.
 */
export class VoiceService {
  private projects: ProjectService;
  private credentials: CredentialsService;
  constructor(private db: Db) {
    this.projects = new ProjectService(db);
    this.credentials = new CredentialsService(db);
  }

  async status(userId: string) {
    return (await this.credentials.registryFor(userId)).voiceStatus();
  }

  /** Project words the recogniser should expect (part names), so "ATmega" isn't heard as "at mega". */
  private async keywords(project: { _id: ObjectId; title: string }): Promise<string[]> {
    const files = new FilesService(this.db);
    const p = project;
    const words = new Set<string>(project.title.split(/\s+/).filter((w) => w.length > 2));
    {
      for (const path of ["bom/price-list.json", "hardware/circuit.json"]) {
        const f = await files.readByPath(p._id, path);
        if (!f) continue;
        try {
          const j = JSON.parse(f.content) as { items?: { name?: string }[]; components?: { label?: string; type?: string }[] };
          for (const i of j.items ?? []) if (i.name) words.add(i.name);
          for (const c of j.components ?? []) for (const v of [c.label, c.type]) if (v) words.add(v);
        } catch {
          /* not parseable: skip */
        }
      }
    }
    return [...words].map((w) => w.slice(0, 60)).slice(0, 40);
  }

  private async tracked<T extends { provider: string; model: string }>(projectId: string, userId: string, taskType: string, run: () => Promise<T>): Promise<T> {
    const taskId = await createTaskRecord({ projectId, userId, taskType });
    await updateTaskProgress(taskId, { status: "active", progress: 20 });
    try {
      const r = await run();
      await updateTaskProgress(taskId, { status: "completed", progress: 100, message: "Done", provider: r.provider as never, model: r.model });
      return r;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Voice request failed";
      await updateTaskProgress(taskId, { status: "failed", progress: 100, error: message });
      if (err instanceof AiUnavailableError) throw new HttpError(503, "AI_UNAVAILABLE", message);
      if (err instanceof AiProviderError) throw new HttpError(502, "AI_PROVIDER_ERROR", message, { provider: err.provider, retryable: err.retryable });
      throw err;
    }
  }

  /** Account-level voice check (Settings): speaks one fixed phrase, so it can't be used as a free TTS. */
  async testVoice(userId: string) {
    const registry = await this.credentials.registryFor(userId);
    try {
      return await registry.speak({ text: "This is how your build assistant will sound.", timeoutMs: 30_000 });
    } catch (err) {
      if (err instanceof AiUnavailableError) throw new HttpError(503, "AI_UNAVAILABLE", err.message);
      if (err instanceof AiProviderError) throw new HttpError(502, "AI_PROVIDER_ERROR", err.message, { provider: err.provider, retryable: err.retryable });
      throw err;
    }
  }

  async transcribe(projectId: string, userId: string, audio: Buffer, language?: string) {
    const project = await this.projects.assertReadable(projectId, userId);
    const info = wavInfo(audio);
    if (info.seconds > 120) throw badRequest("One spoken turn can be at most 2 minutes");
    if (info.seconds < 0.2) return { text: "", provider: null, model: null };
    const registry = await this.credentials.registryFor(userId);
    const keywords = await this.keywords(project);
    return this.tracked(projectId, userId, "voice-transcribe", () =>
      registry.transcribe({ audio, mimeType: "audio/wav", language, keywords, timeoutMs: 60_000 }),
    );
  }

  async speak(projectId: string, userId: string, input: unknown) {
    await this.projects.assertReadable(projectId, userId);
    const { text } = speakSchema.parse(input);
    const registry = await this.credentials.registryFor(userId);
    return this.tracked(projectId, userId, "voice-speak", () => registry.speak({ text, timeoutMs: 60_000 }));
  }
}
