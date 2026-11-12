import { Queue, QueueEvents } from "bullmq";
import IORedis from "ioredis";
import { env } from "../config/env.js";
import { getDb, COLLECTIONS } from "../db/mongo.js";
import { oid } from "../utils/index.js";
import { ObjectId } from "mongodb";
import type { JobStatus } from "@meknovia/shared";

/**
 * Shared connection for queues. BullMQ requires lazyConnect=false
 * so it connects eagerly; we reuse one connection for all queues.
 */
let connection: IORedis | null = null;

export function getQueueConnection(): IORedis {
  if (!connection) {
    connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
    connection.on("error", (err) =>
      console.error("[queue-connection] error:", err.message),
    );
  }
  return connection;
}

/** All queues keyed by name. */
const queues = new Map<string, Queue>();

export function getQueue(name: string): Queue {
  if (!queues.has(name)) {
    queues.set(
      name,
      new Queue(name, { connection: getQueueConnection(), prefix: env.QUEUE_PREFIX }),
    );
  }
  return queues.get(name)!;
}

/** Track a job in the ai_tasks collection. */
export async function createTaskRecord(input: {
  projectId: string;
  userId: string;
  taskType: string;
}): Promise<string> {
  const db = await getDb();
  const now = new Date();
  const doc = {
    projectId: new ObjectId(input.projectId),
    userId: new ObjectId(input.userId),
    taskType: input.taskType,
    status: "pending" as JobStatus,
    progress: 0,
    message: null,
    resultRef: null,
    error: null,
    retries: 0,
    provider: null,
    model: null,
    tokensIn: null,
    tokensOut: null,
    costUsd: null,
    createdAt: now,
    startedAt: null,
    completedAt: null,
  };
  const result = await db.collection(COLLECTIONS.aiTasks).insertOne(doc);
  return oid(result.insertedId);
}

/** Update a task's progress and status. */
export async function updateTaskProgress(
  taskId: string,
  update: {
    status?: JobStatus;
    progress?: number;
    message?: string | null;
    resultRef?: string | null;
    error?: string | null;
    provider?: string | null;
    model?: string | null;
    tokensIn?: number | null;
    tokensOut?: number | null;
    costUsd?: number | null;
    retries?: number;
  },
): Promise<void> {
  const db = await getDb();
  const col = db.collection(COLLECTIONS.aiTasks);
  const _id = new ObjectId(taskId);
  const setDoc: Record<string, unknown> = { ...update };
  if (update.status === "completed" || update.status === "failed") {
    setDoc.completedAt = new Date();
  }
  await col.updateOne({ _id }, { $set: setDoc });
  // Record the first time the task became active (preserved across retries).
  if (update.status === "active") {
    await col.updateOne({ _id, startedAt: null }, { $set: { startedAt: new Date() } });
  }
}

/** Get a task record by id. */
export async function getTaskRecord(taskId: string) {
  const db = await getDb();
  return db.collection(COLLECTIONS.aiTasks).findOne({
    _id: new ObjectId(taskId),
  });
}

/** List active tasks for a project. */
export async function listProjectTasks(projectId: string) {
  const db = await getDb();
  const items = await db
    .collection(COLLECTIONS.aiTasks)
    .find({ projectId: new ObjectId(projectId) })
    .sort({ createdAt: -1 })
    .limit(20)
    .toArray();
  return items.map((t) => ({
    id: oid(t._id),
    projectId: oid(t.projectId),
    userId: oid(t.userId),
    taskType: t.taskType,
    status: t.status,
    progress: t.progress,
    message: t.message,
    resultRef: t.resultRef,
    error: t.error,
    retries: t.retries,
    createdAt: t.createdAt?.toISOString(),
    startedAt: t.startedAt?.toISOString() ?? null,
    completedAt: t.completedAt?.toISOString() ?? null,
  }));
}

/** Close all queues and the shared queue connection (shutdown and tests). */
export async function closeQueues(): Promise<void> {
  await Promise.allSettled([...queues.values()].map((q) => q.close()));
  queues.clear();
  if (connection) {
    await connection.quit().catch(() => undefined);
    connection = null;
  }
}

/** Queue events listener for progress (used by SSE endpoint). */
export function getQueueEvents(name: string): QueueEvents {
  return new QueueEvents(name, { connection: getQueueConnection() });
}
