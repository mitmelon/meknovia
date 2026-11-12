import { z } from "zod";
import { AI_PROVIDERS } from "../constants.js";
import { isoDateSchema } from "./common.js";

/** A persisted message in a project's assistant conversation. */
export const assistantMessageSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  /** Workspace section the user was in when asking (e.g. "research"). */
  section: z.string().nullable(),
  assetIds: z.array(z.string()),
  provider: z.enum(AI_PROVIDERS).nullable(),
  model: z.string().nullable(),
  createdAt: isoDateSchema,
});

export type AssistantMessage = z.infer<typeof assistantMessageSchema>;

/** Send a message to the project assistant. */
export const sendAssistantMessageSchema = z
  .object({
    message: z.string().min(1).max(10_000),
    section: z.string().max(60).optional(),
    /** Uploaded images/PDFs/videos the assistant should look at. */
    assetIds: z.array(z.string()).max(4).optional(),
    /** Project file the user has open (its content is sent as context). */
    filePath: z.string().max(200).optional(),
    /** Recent serial monitor output from a connected device (client-side). */
    serialLog: z.string().max(8_000).optional(),
    /** Preferred capability; defaults to reasoning. */
    mode: z.enum(["reasoning", "fast", "coding"]).optional(),
  })
  .strict();

export type SendAssistantMessageInput = z.infer<typeof sendAssistantMessageSchema>;

export const assistantReplySchema = z.object({
  userMessage: assistantMessageSchema,
  reply: assistantMessageSchema,
});

export type AssistantReply = z.infer<typeof assistantReplySchema>;
