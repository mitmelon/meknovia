import IORedis from "ioredis";
import { env } from "../config/env.js";

/**
 * Centralized Redis connection management.
 * A single connection is reused for caching and for BullMQ queues.
 *
 * NOTE: BullMQ requires a dedicated connection per worker. Worker/queue
 * connections are created in src/queues/index.ts where needed.
 */
let cacheClient: IORedis | null = null;

export function getRedis(): IORedis {
  if (!cacheClient) {
    cacheClient = new IORedis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: false,
    });
    cacheClient.on("error", (err) => {
      // Don't crash the process if Redis is unavailable — degrade gracefully.
      console.error("[redis] connection error:", err.message);
    });
  }
  return cacheClient;
}

export async function pingRedis(): Promise<boolean> {
  try {
    const client = getRedis();
    const res = await client.ping();
    return res === "PONG";
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  if (cacheClient) {
    await cacheClient.quit();
    cacheClient = null;
  }
}
