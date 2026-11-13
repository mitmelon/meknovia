import type { AiProvider } from "@meknovia/shared";
import { env } from "../config/env.js";
import { AiProviderError } from "./types.js";

/**
 * POST JSON to a provider with a hard timeout. Converts failures into
 * AiProviderError with a retryable flag: 408/429/5xx and network/timeouts are
 * retryable; other 4xx (bad key, bad request) are not.
 *
 * Error messages never include the request body or credentials.
 */
/**
 * Any provider request (multipart uploads, binary or text responses) with
 * the same timeout and error mapping as postJson. Returns the OK response.
 */
export async function providerFetch(
  provider: AiProvider,
  url: string,
  init: { headers: Record<string, string>; body: BodyInit },
  timeoutMs = env.AI_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: init.headers, body: init.body, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    throw new AiProviderError(timedOut ? `${provider} request timed out after ${timeoutMs} ms` : `${provider} request failed: network error`, provider, null, true);
  }
  if (!res.ok) {
    let detail = "";
    try {
      const text = await res.text();
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
        detail = typeof parsed.error === "string" ? parsed.error : (parsed.error?.message ?? parsed.message ?? "");
      } catch {
        detail = text.slice(0, 200);
      }
    } catch {
      /* no body */
    }
    throw new AiProviderError(`${provider} returned HTTP ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`, provider, res.status, res.status === 408 || res.status === 429 || res.status >= 500);
  }
  return res;
}

export async function postJson<T>(
  provider: AiProvider,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs = env.AI_REQUEST_TIMEOUT_MS,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    throw new AiProviderError(
      timedOut ? `${provider} request timed out after ${timeoutMs} ms` : `${provider} request failed: network error`,
      provider,
      null,
      true,
    );
  }

  if (!res.ok) {
    let detail = "";
    try {
      const text = await res.text();
      const parsed = JSON.parse(text) as { error?: { message?: string } | string };
      detail = typeof parsed.error === "string" ? parsed.error : (parsed.error?.message ?? "");
    } catch {
      /* body was not JSON */
    }
    const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
    throw new AiProviderError(
      `${provider} returned HTTP ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`,
      provider,
      res.status,
      retryable,
    );
  }
  return (await res.json()) as T;
}
