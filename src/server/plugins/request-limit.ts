import type { FastifyInstance, FastifyRequest } from "fastify";
import { getRedis } from "../db/redis.js";
import { env } from "../config/env.js";
import { HttpError } from "../utils/index.js";

/**
 * Request rate limits. They protect the things that cost money or CPU (AI
 * calls, compiles, uploads, voice) and slow down abuse, without getting in a
 * normal person's way. Counters live in Redis, so every API process shares them.
 */

export interface Limit {
  /** Requests allowed per window. */
  max: number;
  windowSec: number;
}
export type Bucket = "ai" | "voice" | "build" | "upload" | "auth" | "register" | "social" | "write" | "read";

export type LimitTable = Record<Bucket, Limit[]>;

export const DEFAULT_LIMITS: LimitTable = {
  // Anything that calls an AI provider (your key, your money).
  ai: [{ max: 20, windowSec: 60 }, { max: 300, windowSec: 3600 }],
  // Speech: a spoken reply is several short requests.
  voice: [{ max: 90, windowSec: 60 }],
  // Docker compiles and toolchain checks.
  build: [{ max: 8, windowSec: 60 }, { max: 60, windowSec: 3600 }],
  upload: [{ max: 40, windowSec: 60 }],
  auth: [{ max: 30, windowSec: 60 }],
  register: [{ max: 10, windowSec: 3600 }],
  // Things other people see: comments, reports, forks, publishing.
  social: [{ max: 20, windowSec: 60 }, { max: 150, windowSec: 3600 }],
  write: [{ max: 300, windowSec: 60 }],
  read: [{ max: 1500, windowSec: 60 }],
};

const rules: [RegExp, Bucket][] = [
  [/^\/api\/v1\/auth\/register$/, "register"],
  [/^\/api\/v1\/auth\/(login(\/mfa)?|password\/(forgot|reset)|email\/verify)$/, "auth"],
  [/^\/api\/v1\/voice\/test$/, "voice"],
  [/^\/api\/v1\/community\/publications\/[^/]+\/(comments|fork|reports|flags)$/, "social"],
  [/^\/api\/v1\/community\/authors\/[^/]+\/follow$/, "social"],
  [/^\/api\/v1\/projects\/[^/]+\/(publish|unpublish)$/, "social"],
  [/^\/api\/v1\/projects\/[^/]+\/voice\/(transcribe|speak)$/, "voice"],
  [/^\/api\/v1\/projects\/[^/]+\/firmware\/(build|verify)$/, "build"],
  [/^\/api\/v1\/projects\/[^/]+\/assets$/, "upload"],
  [/^\/api\/v1\/projects\/(import|[^/]+\/review\/import)$/, "upload"],
  // Guessing join codes is limited like signing in; submitting and returning copy whole projects.
  [/^\/api\/v1\/classes\/join$/, "auth"],
  [/^\/api\/v1\/classes\/[^/]+\/submissions(\/[^/]+\/return)?$/, "upload"],
  [
    /^\/api\/v1\/(projects\/[^/]+\/(assistant\/messages|generate-files|research|firmware\/plan|build\/plan|bom\/(source|[^/]+\/(alternatives|swap))|tools\/[^/]+\/find|assets\/generate|troubleshooting\/[^/]+\/diagnose|modules\/analyze)|account\/credentials\/[^/]+\/test|parts\/search)$/,
    "ai",
  ],
];

/** Which limit applies to a request. Returns null for requests that aren't limited (health checks). */
export function classify(method: string, path: string): Bucket | null {
  if (path === "/api/v1/health") return null;
  if (!path.startsWith("/api/")) return null;
  const m = method.toUpperCase();
  if (m === "POST" || m === "PUT" || m === "PATCH" || m === "DELETE") {
    for (const [re, b] of rules) if (re.test(path)) return b;
    return "write";
  }
  return "read";
}

export interface Consumed {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
}

/** Count one request against every window of a bucket for one subject. */
export async function consume(bucket: Bucket, subject: string, limits: Limit[]): Promise<Consumed> {
  const redis = getRedis();
  let worst: Consumed = { allowed: true, limit: limits[0]?.max ?? 0, remaining: limits[0]?.max ?? 0, retryAfterSec: 0 };
  for (const l of limits) {
    const key = `${env.QUEUE_PREFIX}:req:${bucket}:${l.windowSec}:${subject}`;
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, l.windowSec);
    if (n > l.max) {
      const ttl = await redis.ttl(key);
      return { allowed: false, limit: l.max, remaining: 0, retryAfterSec: Math.max(1, ttl) };
    }
    if (l.max - n < worst.remaining || worst.limit === 0) worst = { allowed: true, limit: l.max, remaining: l.max - n, retryAfterSec: 0 };
  }
  return worst;
}

export interface RequestLimitOptions {
  enabled?: boolean;
  limits?: Partial<LimitTable>;
}

/** Who is being limited: the signed-in user, otherwise the IP address. */
const subjectOf = (req: FastifyRequest) => (req.user ? `u:${req.user.userId}` : `ip:${req.ip || "unknown"}`);

export async function requestLimitPlugin(app: FastifyInstance, opts: RequestLimitOptions = {}): Promise<void> {
  const enabled = opts.enabled ?? env.RATE_LIMITS === "on";
  if (!enabled) return;
  const table: LimitTable = { ...DEFAULT_LIMITS, ...opts.limits };
  app.addHook("onRequest", async (req, reply) => {
    const bucket = classify(req.method, req.url.split("?")[0]!);
    if (!bucket) return;
    // Sign-in and sign-up attempts are limited per address; everything else per person.
    const subject = bucket === "auth" || bucket === "register" ? `ip:${req.ip || "unknown"}` : subjectOf(req);
    const r = await consume(bucket, subject, table[bucket]);
    reply.header("RateLimit-Limit", String(r.limit));
    reply.header("RateLimit-Remaining", String(r.remaining));
    if (!r.allowed) {
      reply.header("Retry-After", String(r.retryAfterSec));
      throw new HttpError(429, "RATE_LIMITED", `You're doing that too fast. Try again in ${r.retryAfterSec} second${r.retryAfterSec === 1 ? "" : "s"}.`, { bucket, retryAfterSec: r.retryAfterSec });
    }
  });
}
