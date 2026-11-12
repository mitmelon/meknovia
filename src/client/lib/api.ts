/**
 * Thin API client for the Meknovia frontend.
 *
 * All calls go to same-origin /api/v1 in production (Fastify serves the client).
 * During development, Vite proxies /api to the Fastify dev server.
 */

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // Only declare a JSON body when there is one: Fastify rejects
  // "Content-Type: application/json" with an empty body (400).
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    credentials: "include",
    headers: { ...(init?.body != null ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) },
  });

  let body: unknown;
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    body = await res.json();
  } else {
    body = await res.text();
  }

  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string; details?: unknown } })
      ?.error;
    throw new ApiError(
      res.status,
      err?.code ?? "REQUEST_ERROR",
      err?.message ?? `Request failed (${res.status})`,
      err?.details,
    );
  }

  // Success envelope is { ok: true, data }. `data` may legitimately be null
  // (e.g. "no research yet"), so never fall back to the envelope itself.
  if (body && typeof body === "object" && "ok" in body) return (body as unknown as { data: T }).data;
  return body as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: "POST", body: data !== undefined ? JSON.stringify(data) : undefined }),
  patch: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: "PATCH", body: data !== undefined ? JSON.stringify(data) : undefined }),
  put: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: "PUT", body: data !== undefined ? JSON.stringify(data) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};
