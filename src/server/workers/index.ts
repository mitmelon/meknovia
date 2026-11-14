import { UnrecoverableError, Worker, type Job } from "bullmq";
import { env } from "../config/env.js";
import { closeDb, getDb } from "../db/mongo.js";
import { closeRedis } from "../db/redis.js";
import { closeQueues, getQueueConnection, updateTaskProgress } from "../queues/index.js";
import { ResearchService } from "../modules/research/research.service.js";
import { UploadService } from "../modules/uploads/upload.service.js";
import { KitService } from "../modules/engineering/kit.service.js";
import { SourcingService } from "../modules/procurement/sourcing.service.js";
import { FirmwareService } from "../modules/firmware/firmware.service.js";
import { ExplorerService } from "../modules/explorer/explorer.service.js";
import { BuildService } from "../modules/build/build.service.js";
import { HttpError } from "../utils/index.js";
import { AiUnavailableError } from "../ai/registry.js";
import { AiProviderError } from "../ai/types.js";

/**
 * Background worker process. Same codebase, config and root dependencies as
 * the HTTP server; run with `npm run worker` (or `npm run dev:worker`).
 */

interface BaseJob {
  projectId: string;
  userId: string;
  taskId: string;
}

/** Errors that will fail again on retry: stop retrying immediately. */
function asUnrecoverable(err: unknown): never {
  const permanent =
    err instanceof AiUnavailableError ||
    (err instanceof AiProviderError && !err.retryable) ||
    (err instanceof HttpError && err.statusCode < 500 && err.statusCode !== 429);
  if (permanent) throw new UnrecoverableError((err as Error).message);
  throw err;
}

const handlers: Record<string, (job: Job) => Promise<void>> = {
  research: async (job) => {
    const d = job.data as BaseJob & { prompt?: string };
    const db = await getDb();
    await updateTaskProgress(d.taskId, { retries: job.attemptsMade });
    // ResearchService records permanent failures itself and only rethrows retryable ones.
    await new ResearchService(db).runResearch(d.projectId, d.userId, d.taskId, d.prompt, {
      current: job.attemptsMade + 1,
      max: job.opts.attempts ?? 1,
    });
  },
  "image-generation": async (job) => {
    const d = job.data as BaseJob & { prompt: string; referenceAssetIds: string[] };
    const db = await getDb();
    await updateTaskProgress(d.taskId, { retries: job.attemptsMade });
    try {
      await new UploadService(db).runImageGeneration(d);
    } catch (err) {
      asUnrecoverable(err);
    }
  },
  "engineering-generation": async (job) => {
    const d = job.data as BaseJob;
    await updateTaskProgress(d.taskId, { retries: job.attemptsMade });
    try {
      await new KitService(await getDb()).run(d);
    } catch (err) {
      asUnrecoverable(err);
    }
  },
  "procurement-search": async (job) => {
    const d = job.data as BaseJob;
    await updateTaskProgress(d.taskId, { retries: job.attemptsMade });
    try {
      await new SourcingService(await getDb()).run(d);
    } catch (err) {
      asUnrecoverable(err);
    }
  },
  "firmware-build": async (job) => {
    // FirmwareService records compile failures itself; only infrastructure errors throw.
    await new FirmwareService(await getDb()).run(job.data as BaseJob & { buildId: string });
  },
  "build-planning": async (job) => {
    try {
      await new BuildService(await getDb()).runPlan(job.data as BaseJob & { instruction?: string });
    } catch (err) {
      asUnrecoverable(err);
    }
  },
  "module-analysis": async (job) => {
    try {
      await new ExplorerService(await getDb()).runAnalyze(job.data as BaseJob & { assetIds: string[]; instruction?: string });
    } catch (err) {
      asUnrecoverable(err);
    }
  },
  "firmware-planning": async (job) => {
    // Hardware identification (agent) or a plain toolchain check; records its own outcome.
    try {
      await new FirmwareService(await getDb()).runPlan(job.data as BaseJob & { mode: "plan" | "verify"; instruction?: string; buildLog?: string });
    } catch (err) {
      asUnrecoverable(err);
    }
  },
};

async function startWorkers() {
  await getDb();
  const connection = getQueueConnection();

  const workers = Object.entries(handlers).map(([queue, handler]) => {
    const worker = new Worker(queue, handler, { connection, concurrency: 2, prefix: env.QUEUE_PREFIX });
    worker.on("completed", (job) => console.log(`[worker] ${queue} job ${job.id} completed`));
    worker.on("failed", async (job, err) => {
      console.error(`[worker] ${queue} job ${job?.id} attempt failed:`, err.message);
      if (!job) return;
      // Mark the task failed only when no retry will follow.
      const final = err.name === "UnrecoverableError" || job.attemptsMade >= (job.opts.attempts ?? 1);
      if (final) {
        await updateTaskProgress((job.data as BaseJob).taskId, {
          status: "failed",
          progress: 100,
          error: err.message,
          retries: job.attemptsMade,
        }).catch((e) => console.error("[worker] could not record failure:", e));
      }
    });
    return worker;
  });

  console.log(`[worker] started: ${Object.keys(handlers).join(", ")}`);

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal} received, shutting down`);
    await Promise.allSettled(workers.map((w) => w.close()));
    await closeQueues();
    await Promise.allSettled([closeDb(), closeRedis()]);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startWorkers().catch((err) => {
  console.error("[worker] failed to start:", err);
  process.exit(1);
});
