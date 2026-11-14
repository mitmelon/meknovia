import type { ImportResult, Review } from "@meknovia/shared";
import { ApiError } from "./api.js";

async function send<T>(path: string, file: File): Promise<T> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`/api/v1${path}`, { method: "POST", body, credentials: "include" });
  const json = (await res.json().catch(() => null)) as { data?: T; error?: { code?: string; message?: string; details?: unknown } } | null;
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? "REQUEST_ERROR", json?.error?.message ?? `Request failed (${res.status})`, json?.error?.details);
  return json!.data as T;
}

/** Bring a ZIP exported from MEKNOVIA in as a new project. */
export const importProject = (file: File) => send<ImportResult>("/projects/import", file);
/** Take only the marks and feedback out of a returned ZIP into an existing project. */
export const importReview = (projectId: string, file: File) => send<Review>(`/projects/${projectId}/review/import`, file);
