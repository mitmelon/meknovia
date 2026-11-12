import { z } from "zod";
import { AI_CAPABILITIES, AI_PROVIDERS, JOB_STATUSES } from "../constants.js";
import { isoDateSchema } from "./common.js";

/** A background AI task record (ai_tasks collection). */
export const aiTaskSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  userId: z.string(),
  taskType: z.string(),
  status: z.enum(JOB_STATUSES),
  progress: z.number().min(0).max(100),
  message: z.string().nullable(),
  resultRef: z.string().nullable(),
  error: z.string().nullable(),
  retries: z.number().int().min(0),
  provider: z.enum(AI_PROVIDERS).nullable(),
  model: z.string().nullable(),
  tokensIn: z.number().int().nullable(),
  tokensOut: z.number().int().nullable(),
  costUsd: z.number().nullable(),
  createdAt: isoDateSchema,
  startedAt: isoDateSchema.nullable(),
  completedAt: isoDateSchema.nullable(),
});

export type AiTask = z.infer<typeof aiTaskSchema>;

/** One provider's configuration as reported to the client (never includes keys). */
export const providerCapabilitySchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  capabilities: z.array(z.enum(AI_CAPABILITIES)),
  configured: z.boolean(),
  available: z.boolean(),
  model: z.string().nullable(),
  fastModel: z.string().nullable(),
  imageModel: z.string().nullable(),
  /** "user" when the signed-in user's own key is in use. */
  source: z.enum(["server", "user"]),
});

export type ProviderCapability = z.infer<typeof providerCapabilitySchema>;

/** Real-time job progress event (SSE). */
export const jobProgressEventSchema = z.object({
  taskId: z.string(),
  projectId: z.string(),
  taskType: z.string(),
  status: z.enum(JOB_STATUSES),
  progress: z.number(),
  message: z.string().nullable(),
});

export type JobProgressEvent = z.infer<typeof jobProgressEventSchema>;

/** Which AI providers are available. */
export const aiStatusSchema = z.object({
  defaultProvider: z.enum(AI_PROVIDERS),
  providers: z.array(providerCapabilitySchema),
  anyAvailable: z.boolean(),
  imageGeneration: z.boolean(),
  coreUsableWithoutAi: z.literal(true),
});

export type AiStatus = z.infer<typeof aiStatusSchema>;
