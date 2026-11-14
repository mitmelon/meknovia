import type { AiAttachment, ChatMessage } from "./types.js";
import { AiProviderError } from "./types.js";
import { AiUnavailableError, type AiRegistry } from "./registry.js";
import { updateTaskProgress } from "../queues/index.js";
import { HttpError } from "../utils/index.js";
import { parseJsonObject } from "../modules/research/research.service.js";

export type Accept<T> = (out: Record<string, unknown>) => { ok: true; value: T } | { ok: false; problem: string };

/**
 * Ask the model for a JSON object and accept it only when `accept` validates it.
 * An invalid answer is sent back once (by default) with the concrete problem.
 * On failure the task is marked failed and an HttpError is thrown; nothing is
 * written by this function, so a failed run leaves the project unchanged.
 */
export async function chatForValid<T>(opts: {
  registry: AiRegistry;
  messages: ChatMessage[];
  attachments?: AiAttachment[];
  taskId: string;
  accept: Accept<T>;
  /** Progress shown for each attempt (1-based). */
  progress: (attempt: number) => { progress: number; message: string };
  /** Error code and wording when the model never produces a valid answer. */
  invalid: { code: string; message: (problem: string) => string };
  correction?: (problem: string) => string;
  attempts?: number;
  maxTokens: number;
  timeoutMs: number;
}): Promise<{ value: T; model: string }> {
  const messages = [...opts.messages];
  const attempts = opts.attempts ?? 2;
  let problem = "";
  let model = "agent";
  try {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      await updateTaskProgress(opts.taskId, opts.progress(attempt));
      const res = await opts.registry.chat({
        capability: "reasoning",
        messages,
        attachments: attempt === 1 ? opts.attachments : undefined,
        json: true,
        maxTokens: opts.maxTokens,
        timeoutMs: opts.timeoutMs,
      });
      model = res.model;
      messages.push({ role: "assistant", content: res.content });
      const r = opts.accept(parseJsonObject(res.content));
      if (r.ok) return { value: r.value, model };
      problem = r.problem;
      messages.push({ role: "user", content: opts.correction?.(problem) ?? `That is not valid: ${problem}. Return the corrected JSON object.` });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "The AI request failed";
    await updateTaskProgress(opts.taskId, { status: "failed", progress: 100, error: message });
    if (err instanceof AiUnavailableError) throw new HttpError(503, "AI_UNAVAILABLE", message);
    if (err instanceof AiProviderError && !err.retryable) throw new HttpError(502, "AI_PROVIDER_ERROR", message);
    throw err;
  }
  const message = opts.invalid.message(problem);
  await updateTaskProgress(opts.taskId, { status: "failed", progress: 100, error: message, message });
  throw new HttpError(502, opts.invalid.code, message);
}

/** Format the first few Zod issues for the model (and for the user). */
export function zodProblem(issues: { path: (string | number)[]; message: string }[], limit = 6): string {
  return issues.slice(0, limit).map((i) => `${i.path.join(".") || "value"}: ${i.message}`).join("; ");
}
