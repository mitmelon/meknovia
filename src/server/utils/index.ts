import { randomUUID } from "node:crypto";
import type { ObjectId } from "mongodb";

/** Stringify a MongoDB ObjectId to a safe string id. */
export function oid(id: ObjectId | string): string {
  return typeof id === "string" ? id : id.toString();
}

/** Generate a random id (non-DB). */
export function genId(): string {
  return randomUUID();
}

/** Generate a URL-safe slug from a title. */
export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, "")
      .replace(/[\s_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || `project-${Date.now().toString(36)}`
  );
}

/** Ensure a slug is unique among existing slugs. */
export function uniqueSlug(base: string, existing: Set<string>): string {
  let slug = slugify(base);
  if (!existing.has(slug)) return slug;
  let i = 2;
  while (existing.has(`${slug}-${i}`)) i++;
  return `${slug}-${i}`;
}

/** Throw an HttpError-style object understood by the error handler. */
export class HttpError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;
  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message: string, details?: unknown): HttpError {
  return new HttpError(400, "BAD_REQUEST", message, details);
}
export function unauthorized(message = "Unauthorized"): HttpError {
  return new HttpError(401, "UNAUTHORIZED", message);
}
export function forbidden(message = "Forbidden"): HttpError {
  return new HttpError(403, "FORBIDDEN", message);
}
export function notFound(message = "Not found"): HttpError {
  return new HttpError(404, "NOT_FOUND", message);
}
export function conflict(message: string, details?: unknown): HttpError {
  return new HttpError(409, "CONFLICT", message, details);
}

/** Escape a regex string for safe use in Mongo queries. */
export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
