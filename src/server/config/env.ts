import { z } from "zod";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Minimal .env loader (no dotenv dependency). Loads a local .env file if
 * present and applies values for keys not already set in the real environment.
 */
function loadDotenv(file = ".env"): void {
  try {
    const content = readFileSync(resolve(process.cwd(), file), "utf8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([\w.-]+)\s*=\s*(.*)$/);
      const key = match?.[1];
      if (!match || !key) continue;
      let val = (match[2] ?? "").trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch {
    // No .env file — use real environment variables and schema defaults.
  }
}

loadDotenv();

/**
 * Centralized, validated environment configuration.
 * All secrets live here and never reach the browser.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default("0.0.0.0"),

  MONGODB_URI: z.string().default("mongodb://localhost:27017"),
  MONGODB_DATABASE: z.string().default("meknovia"),

  REDIS_URL: z.string().default("redis://localhost:6379"),
  /** BullMQ key prefix; tests use a separate prefix so jobs never reach a real worker. */
  QUEUE_PREFIX: z.string().default("meknovia"),

  SESSION_SECRET: z.string().min(16),

  /** Comma-separated emails of accounts that can review abuse reports and hide content. */
  MODERATOR_EMAILS: z.string().default(""),
  OBJECT_STORAGE_ENDPOINT: z.string().optional(),
  OBJECT_STORAGE_BUCKET: z.string().optional(),
  OBJECT_STORAGE_ACCESS_KEY: z.string().optional(),
  OBJECT_STORAGE_SECRET_KEY: z.string().optional(),
  OBJECT_STORAGE_REGION: z.string().optional(),
  LOCAL_STORAGE_DIR: z.string().default("./storage"),

  AI_DEFAULT_PROVIDER: z
    .enum(["google", "meta", "bedrock", "openai", "anthropic", "none"])
    .default("none"),
  /** 32-byte key (base64) for encrypting stored user credentials and 2FA secrets. */
  ENCRYPTION_KEY: z.string().optional(),

  // Amazon Bedrock (Converse API, API-key bearer auth)
  BEDROCK_API_KEY: z.string().optional(),
  BEDROCK_REGION: z.string().default("us-east-1"),
  BEDROCK_MODEL: z.string().default("global.anthropic.claude-sonnet-5-5"),
  BEDROCK_FAST_MODEL: z.string().default("global.amazon.nova-2-lite-v1:0"),

  // Parts sourcing
  MOUSER_API_KEY: z.string().optional(),
  // Web search (tools and equipment: where to buy, what it costs)
  PARALLEL_API_KEY: z.string().optional(),

  // Sandboxed firmware toolchains (see infrastructure/docker/*)
  FIRMWARE_ARDUINO_IMAGE: z.string().default("meknovia/arduino-cli:1.6.0"),
  FIRMWARE_PLATFORMIO_IMAGE: z.string().default("meknovia/platformio:6.2.0"),
  FIRMWARE_NATIVE_IMAGE: z.string().default("meknovia/native-toolchains:1"),
  FIRMWARE_COMPILE_TIMEOUT_MS: z.coerce.number().int().min(10_000).default(300_000),
  /** Installing a core/platform the first time (downloads can be large, e.g. ESP32). */
  FIRMWARE_SETUP_TIMEOUT_MS: z.coerce.number().int().min(60_000).default(1_800_000),
  // Voice models (used when the browser can't do speech, or the user picks AI voices)
  GOOGLE_TTS_MODEL: z.string().default("gemini-3.8-flash-tts"),
  GOOGLE_TTS_VOICE: z.string().default("Kore"),
  META_STT_MODEL: z.string().default("muse-voice-transcribe-1.0"),
  /** Defaults apply only to api.openai.com; other OpenAI-compatible endpoints must set these. */
  OPENAI_STT_MODEL: z.string().optional(),
  OPENAI_TTS_MODEL: z.string().optional(),
  OPENAI_TTS_VOICE: z.string().default("marin"),
  /**
   * Email (password reset, address confirmation). "auto" = SMTP if SMTP_URL is set, otherwise off.
   * "console" prints messages in the server log (development only). "memory" is for tests.
   */
  MAIL_TRANSPORT: z.enum(["auto", "smtp", "console", "memory", "none"]).default("auto"),
  /** e.g. smtps://user:pass@smtp.example.com:465 */
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default("MEKNOVIA <no-reply@localhost>"),
  /** Request rate limits (AI, builds, uploads, voice, sign-in). Turn off only for tests. */
  RATE_LIMITS: z.enum(["on", "off"]).default("on"),
  /** Trust X-Forwarded-For from a reverse proxy, so limits and the audit log see real client addresses. */
  TRUST_PROXY: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  /** Let users point providers at private/loopback addresses (e.g. a local model server). Off by default: SSRF risk. */
  ALLOW_PRIVATE_PROVIDER_URLS: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  /** Hard timeout for a single provider request. */
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(5_000).default(90_000),

  // Google Gemini (generativelanguage.googleapis.com)
  GOOGLE_API_KEY: z.string().optional(),
  GOOGLE_MODEL: z.string().default("gemini-3.8-flash"),
  GOOGLE_FAST_MODEL: z.string().default("gemini-3.5-flash-lite"),

  // Meta Model API (OpenAI-compatible, https://api.meta.ai/v1)
  META_API_KEY: z.string().optional(),
  META_BASE_URL: z.string().url().default("https://api.meta.ai/v1"),
  META_MODEL: z.string().default("muse-spark-1.3"),
  META_FAST_MODEL: z.string().default("muse-ember-1.0"),
  META_IMAGE_MODEL: z.string().default("muse-image-1.0"),

  // OpenAI-compatible (any endpoint via OPENAI_BASE_URL)
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  OPENAI_MODEL: z.string().optional(),
  OPENAI_FAST_MODEL: z.string().optional(),

  // Anthropic
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().optional(),
  ANTHROPIC_FAST_MODEL: z.string().optional(),

  APP_URL: z.string().url().default("http://localhost:5173"),
  API_URL: z.string().url().default("http://localhost:3000"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
});

type Env = z.infer<typeof envSchema>;

/** Empty strings in .env mean "not set" (so optional keys stay undefined). */
function cleanedEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && v !== "") out[k] = v;
  }
  return out;
}

/** Parse environment variables. Development gets a placeholder SESSION_SECRET. */
function parseEnv(): Env {
  const raw = cleanedEnv();
  if (raw.NODE_ENV !== "production") {
    raw.SESSION_SECRET ??= "dev-only-session-secret-change-me";
  }
  const parsed = envSchema.safeParse(raw);
  if (parsed.success) return parsed.data;

  console.error("Invalid environment configuration:");
  console.error(parsed.error.flatten().fieldErrors);
  if (parsed.error.issues.some((i) => i.path[0] === "SESSION_SECRET")) {
    console.error(
      [
        "",
        "SESSION_SECRET is required in production (npm start) and must be at least 16 characters.",
        "Add these two lines to .env, then start again:",
        "  SESSION_SECRET=<output of: openssl rand -hex 32>",
        "  ENCRYPTION_KEY=<output of: openssl rand -base64 32>",
        "Keep both private and backed up: changing them signs everyone out and makes saved API keys and 2FA unreadable.",
        "To try MEKNOVIA on your own computer without this, use: npm run dev",
        "",
      ].join("\n"),
    );
  }
  throw new Error("Invalid environment configuration");
}

export const env = parseEnv();

export type { Env };
