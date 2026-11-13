import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { HttpError, badRequest } from "../../utils/index.js";
import { MAX_VOICE_AUDIO_BYTES, VoiceService } from "./voice.service.js";

export async function voiceRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const voice = new VoiceService(db);
  const opts = { preHandler: [authGuard] };

  /** Which provider would transcribe / speak for this user (their own keys first). */
  app.get("/voice/status", opts, async (req) => ({ ok: true, data: await voice.status(requireAuth(req).userId) }));

  /** Speak a fixed test phrase with the user's configured provider (Settings → Voice). */
  app.post("/voice/test", opts, async (req, reply) => {
    const r = await voice.testVoice(requireAuth(req).userId);
    return reply.header("Content-Type", r.mimeType).header("Cache-Control", "no-store").header("X-Voice-Provider", r.provider).header("X-Voice-Model", r.model).send(r.data);
  });

  /** multipart/form-data: `audio` = one spoken turn as 16-bit PCM WAV; optional `language`. */
  app.post("/projects/:id/voice/transcribe", opts, async (req) => {
    const { userId } = requireAuth(req);
    if (!req.isMultipart()) throw badRequest("Expected multipart/form-data");
    let audio: Buffer | null = null;
    let language: string | undefined;
    for await (const part of req.parts({ limits: { fileSize: MAX_VOICE_AUDIO_BYTES, files: 1 } })) {
      if (part.type === "file" && part.fieldname === "audio") {
        audio = await part.toBuffer();
        if (part.file.truncated) throw new HttpError(413, "AUDIO_TOO_LARGE", "Audio is too large for one spoken turn");
      } else if (part.type === "field" && part.fieldname === "language" && typeof part.value === "string" && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(part.value)) {
        language = part.value;
      }
    }
    if (!audio) throw badRequest("Missing audio");
    return { ok: true, data: await voice.transcribe((req.params as { id: string }).id, userId, audio, language) };
  });

  /** JSON { text } → spoken audio (WAV or MP3, per provider). */
  app.post("/projects/:id/voice/speak", opts, async (req, reply) => {
    const { userId } = requireAuth(req);
    const r = await voice.speak((req.params as { id: string }).id, userId, req.body);
    return reply
      .header("Content-Type", r.mimeType)
      .header("Cache-Control", "no-store")
      .header("X-Voice-Provider", r.provider)
      .header("X-Voice-Model", r.model)
      .send(r.data);
  });
}
