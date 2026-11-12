import type { FastifyRequest } from "fastify";
import { getRedis } from "../db/redis.js";
import { HttpError } from "../utils/index.js";
import { env } from "../config/env.js";

/**
 * Fixed-window failure counter in Redis (shared by all API processes).
 * Only failed attempts count, so normal users are never throttled.
 */
export class FailureLimiter {
  constructor(private name: string, private max: number, private windowSec: number) {}

  private key(parts: string[]) {
    return `${env.QUEUE_PREFIX}:rl:${this.name}:${parts.join(":").toLowerCase()}`;
  }

  async check(parts: string[]): Promise<void> {
    const n = Number((await getRedis().get(this.key(parts))) ?? 0);
    if (n >= this.max) {
      const ttl = await getRedis().ttl(this.key(parts));
      throw new HttpError(429, "TOO_MANY_ATTEMPTS", `Too many failed attempts. Try again in ${Math.max(1, Math.ceil(ttl / 60))} minute(s).`);
    }
  }

  async fail(parts: string[]): Promise<void> {
    const k = this.key(parts);
    const n = await getRedis().incr(k);
    if (n === 1) await getRedis().expire(k, this.windowSec);
  }

  async reset(parts: string[]): Promise<void> {
    await getRedis().del(this.key(parts));
  }
}

export const clientIp = (req: FastifyRequest) => req.ip || "unknown";
