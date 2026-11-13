import type { FastifyInstance, FastifyRequest } from "fastify";
import { env } from "../config/env.js";
import { HttpError } from "../utils/index.js";

/**
 * Browser-side hardening: security headers on every response, and a CSRF
 * defence for state-changing requests.
 *
 * CSRF: sessions live in an HTTP-only SameSite=Lax cookie, which already stops
 * most cross-site requests. As defence in depth, every POST/PUT/PATCH/DELETE
 * that a browser sends must come from our own origin (Origin header, or
 * Sec-Fetch-Site when there is no Origin). Requests with neither header are
 * not from a browser page (curl, scripts, tests); they carry no ambient cookie
 * from another site, so they are allowed.
 */

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Origins allowed to make state-changing requests: the configured app and CORS origins. */
export function allowedOrigins(): Set<string> {
  const list = [env.APP_URL, ...env.CORS_ORIGIN.split(",")].map((s) => s.trim()).filter(Boolean);
  return new Set(list.map((o) => {
    try {
      return new URL(o).origin;
    } catch {
      return o;
    }
  }));
}

export type CsrfVerdict = { ok: true } | { ok: false; reason: string };

export function checkCsrf(input: { method: string; origin?: string; secFetchSite?: string; host?: string }, allowed = allowedOrigins()): CsrfVerdict {
  if (!UNSAFE.has(input.method.toUpperCase())) return { ok: true };
  if (input.origin !== undefined) {
    if (input.origin === "null") return { ok: false, reason: "Opaque origin" };
    let origin: URL;
    try {
      origin = new URL(input.origin);
    } catch {
      return { ok: false, reason: "Malformed Origin header" };
    }
    // Same host as the one the request was addressed to (production, served by this app), or an allowed origin.
    if (allowed.has(origin.origin) || (!!input.host && origin.host === input.host)) return { ok: true };
    return { ok: false, reason: `Origin ${origin.origin} isn't allowed` };
  }
  if (input.secFetchSite === "cross-site") return { ok: false, reason: "Cross-site request" };
  return { ok: true };
}

/** Content-Security-Policy for the app. Scripts only from this origin; Monaco's workers need blob:. */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // React inline styles and Monaco's runtime styles
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const isSecure = (req: FastifyRequest) => req.protocol === "https" || req.headers["x-forwarded-proto"] === "https";

export async function securityPlugin(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (req) => {
    if (!req.url.startsWith("/api/")) return;
    const verdict = checkCsrf({
      method: req.method,
      origin: req.headers.origin,
      secFetchSite: req.headers["sec-fetch-site"] as string | undefined,
      host: req.headers.host,
    });
    if (!verdict.ok) throw new HttpError(403, "CSRF_BLOCKED", "This request didn't come from MEKNOVIA's own pages, so it was blocked.", { reason: verdict.reason });
  });

  app.addHook("onSend", async (req, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    reply.header("Permissions-Policy", "camera=(self), microphone=(self), serial=(self), usb=(self), geolocation=(), payment=(), interest-cohort=()");
    // Routes that set their own policy (uploaded SVG sandbox) keep it.
    if (!reply.hasHeader("Content-Security-Policy")) reply.header("Content-Security-Policy", CSP);
    if (env.NODE_ENV === "production" && isSecure(req)) reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", reply.getHeader("Cache-Control") ?? "no-store");
    return payload;
  });
}
