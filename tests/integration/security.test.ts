import type { FastifyInstance } from "fastify";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { getDb } from "../../src/server/db/mongo.js";
import { getRedis } from "../../src/server/db/redis.js";
import { env } from "../../src/server/config/env.js";
import { checkCsrf, CSP } from "../../src/server/plugins/security.js";
import { classify } from "../../src/server/plugins/request-limit.js";
import { deviceName } from "../../src/server/modules/audit/audit.service.js";
import { createProject, registerUser, teardownApp } from "../helpers.js";

let app: FastifyInstance;

beforeAll(async () => {
  const db = await getDb();
  if (db.databaseName !== "meknovia_test") throw new Error("Refusing to run against a non-test database");
  // Fresh counters: limits are per address and persist in Redis between runs.
  const redis = getRedis();
  const keys = await redis.keys(`${env.QUEUE_PREFIX}:req:*`);
  if (keys.length) await redis.del(...keys);
  // This app has rate limits ON with small numbers, so they can be exercised quickly.
  app = await buildApp({
    logger: false,
    serveClient: false,
    rateLimits: {
      enabled: true,
      limits: {
        ai: [{ max: 2, windowSec: 60 }],
        write: [{ max: 1000, windowSec: 60 }],
        read: [{ max: 1000, windowSec: 60 }],
        register: [{ max: 1000, windowSec: 60 }],
        auth: [{ max: 1000, windowSec: 60 }],
      },
    },
  });
  await app.ready();
});
afterAll(async () => teardownApp(app));

const req = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, opts: { payload?: unknown; headers?: Record<string, string>; cookie?: string } = {}) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { ...(opts.cookie ? { cookie: opts.cookie } : {}), ...opts.headers }, ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}) });

describe("security headers", () => {
  it("are on every response", async () => {
    const r = await req("GET", "/health");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["x-frame-options"]).toBe("DENY");
    expect(r.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(r.headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(r.headers["permissions-policy"]).toContain("camera=(self)");
    expect(r.headers["permissions-policy"]).toContain("serial=(self)");
    expect(r.headers["content-security-policy"]).toBe(CSP);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["strict-transport-security"], "HSTS only in production over HTTPS").toBeUndefined();
  });

  it("forbid inline scripts and framing", () => {
    expect(CSP).toContain("script-src 'self'");
    expect(CSP).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(CSP).not.toMatch(/script-src[^;]*unsafe-eval/);
    expect(CSP).toContain("frame-ancestors 'none'");
    expect(CSP).toContain("object-src 'none'");
    expect(CSP).toContain("worker-src 'self' blob:"); // the code editor's workers
  });
});

describe("CSRF origin check", () => {
  const allowed = new Set(["http://localhost:5173", "https://app.example.com"]);
  it("allows safe methods from anywhere", () => {
    expect(checkCsrf({ method: "GET", origin: "https://evil.example" }, allowed).ok).toBe(true);
  });
  it("blocks state changes from other sites, opaque origins and cross-site fetches", () => {
    expect(checkCsrf({ method: "POST", origin: "https://evil.example", host: "app.example.com" }, allowed).ok).toBe(false);
    expect(checkCsrf({ method: "DELETE", origin: "null" }, allowed).ok).toBe(false);
    expect(checkCsrf({ method: "PUT", origin: "not a url" }, allowed).ok).toBe(false);
    expect(checkCsrf({ method: "POST", secFetchSite: "cross-site" }, allowed).ok).toBe(false);
  });
  it("allows our own pages, and non-browser clients", () => {
    expect(checkCsrf({ method: "POST", origin: "http://localhost:5173" }, allowed).ok).toBe(true);
    expect(checkCsrf({ method: "POST", origin: "http://10.0.0.5:4000", host: "10.0.0.5:4000" }, allowed).ok).toBe(true); // served by this app
    expect(checkCsrf({ method: "POST", secFetchSite: "same-origin" }, allowed).ok).toBe(true);
    expect(checkCsrf({ method: "POST" }, allowed).ok).toBe(true);
  });
  it("is enforced on the API, including sign-in (login CSRF)", async () => {
    const bad = await req("POST", "/auth/login", { payload: { email: "a@b.co", password: "x" }, headers: { origin: "https://evil.example" } });
    expect(bad.statusCode).toBe(403);
    expect(bad.json().error.code).toBe("CSRF_BLOCKED");
    const cross = await req("POST", "/auth/login", { payload: { email: "a@b.co", password: "x" }, headers: { "sec-fetch-site": "cross-site" } });
    expect(cross.statusCode).toBe(403);
    // The app's own origin gets through to the normal answer (wrong password → 401, not 403).
    const ok = await req("POST", "/auth/login", { payload: { email: "nobody@meknovia.test", password: "wrongpass123" }, headers: { origin: "http://localhost:5173" } });
    expect(ok.statusCode).toBe(401);
  });
});

describe("request limits", () => {
  it("classifies requests", () => {
    expect(classify("GET", "/api/v1/health")).toBeNull();
    expect(classify("GET", "/api/v1/projects")).toBe("read");
    expect(classify("PATCH", "/api/v1/projects/abc")).toBe("write");
    expect(classify("POST", "/api/v1/auth/register")).toBe("register");
    expect(classify("POST", "/api/v1/auth/login")).toBe("auth");
    expect(classify("POST", "/api/v1/community/publications/my-lamp-ab12c/comments")).toBe("social");
    expect(classify("POST", "/api/v1/community/publications/my-lamp-ab12c/fork")).toBe("social");
    expect(classify("POST", "/api/v1/projects/abc/publish")).toBe("social");
    expect(classify("GET", "/api/v1/community/publications")).toBe("read");
    expect(classify("POST", "/api/v1/auth/login/mfa")).toBe("auth");
    expect(classify("POST", "/api/v1/projects/abc/assistant/messages")).toBe("ai");
    expect(classify("POST", "/api/v1/projects/abc/generate-files")).toBe("ai");
    expect(classify("POST", "/api/v1/projects/abc/firmware/plan")).toBe("ai");
    expect(classify("POST", "/api/v1/projects/abc/build/plan")).toBe("ai");
    expect(classify("POST", "/api/v1/projects/abc/troubleshooting/xyz/diagnose")).toBe("ai");
    expect(classify("POST", "/api/v1/account/credentials/openai/test")).toBe("ai");
    expect(classify("POST", "/api/v1/projects/abc/firmware/build")).toBe("build");
    expect(classify("POST", "/api/v1/projects/abc/firmware/verify")).toBe("build");
    expect(classify("POST", "/api/v1/projects/abc/assets")).toBe("upload");
    expect(classify("POST", "/api/v1/projects/abc/voice/speak")).toBe("voice");
    expect(classify("POST", "/api/v1/projects/abc/files")).toBe("write");
    expect(classify("GET", "/index.html")).toBeNull();
  });

  it("throttles AI calls per person, with a Retry-After, and leaves others alone", async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    const pid = await createProject(app, a.cookie, "Limited");
    const ask = (cookie: string) => req("POST", `/projects/${pid}/assistant/messages`, { cookie, payload: { message: "hi" } });
    // No provider is configured: these fail with 503, but each still counts.
    expect((await ask(a.cookie)).statusCode).toBe(503);
    expect((await ask(a.cookie)).statusCode).toBe(503);
    const third = await ask(a.cookie);
    expect(third.statusCode).toBe(429);
    expect(third.json().error.code).toBe("RATE_LIMITED");
    expect(Number(third.headers["retry-after"])).toBeGreaterThan(0);
    expect(third.headers["ratelimit-remaining"]).toBe("0");
    // Reading is untouched, and so is another person.
    expect((await req("GET", "/projects", { cookie: a.cookie })).statusCode).toBe(200);
    expect((await ask(b.cookie)).statusCode, "limits are per person").not.toBe(429);
  });

  it("caps how many builds one person can have waiting", async () => {
    const u = await registerUser(app);
    const pid = await createProject(app, u.cookie, "Builder");
    const file = (path: string, content: string) => req("POST", `/projects/${pid}/files`, { cookie: u.cookie, payload: { path, content } });
    await file("firmware/main/main.ino", "void setup(){}\nvoid loop(){}\n");
    await file("firmware/build.json", JSON.stringify({
      format: "meknovia.firmware/2", hardware: { name: "Uno", mcu: "ATmega328P" }, sourceDir: "firmware/main",
      toolchain: { kind: "arduino-cli", platform: "arduino:avr", fqbn: "arduino:avr:uno" },
    }));
    const db = await getDb();
    const now = new Date();
    await db.collection("firmware_builds").insertMany(Array.from({ length: 3 }, () => ({
      _id: new ObjectId(), projectId: new ObjectId(pid), userId: new ObjectId(u.userId), status: "queued", createdAt: now,
    })));
    const r = await req("POST", `/projects/${pid}/firmware/build`, { cookie: u.cookie });
    expect(r.statusCode).toBe(429);
    expect(r.json().error.code).toBe("TOO_MANY_BUILDS");
    // A build stuck from long ago (crashed worker) doesn't count.
    await db.collection("firmware_builds").updateMany({ userId: new ObjectId(u.userId) }, { $set: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
    expect((await req("POST", `/projects/${pid}/firmware/build`, { cookie: u.cookie })).statusCode).toBe(202);
  });
});

describe("security activity", () => {
  it("records sign-ins, failures and changes, newest first, only for you", async () => {
    const u = await registerUser(app);
    const other = await registerUser(app);
    await req("POST", "/auth/login", { payload: { email: u.email, password: "wrong-password-1" }, headers: { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36" } });
    await req("POST", "/auth/password", { cookie: u.cookie, payload: { currentPassword: "testpass123", newPassword: "a-new-long-password" } });
    await req("PUT", "/account/credentials", { cookie: u.cookie, payload: { provider: "mouser", apiKey: "SECRET-KEY-VALUE-123456" } });
    await req("DELETE", "/account/credentials/mouser", { cookie: u.cookie });

    const mine = (await req("GET", "/auth/activity", { cookie: u.cookie })).json().data as { type: string; label: string; device: string | null; detail: string | null; at: string }[];
    expect(mine.map((e) => e.type)).toEqual(["api_key_removed", "api_key_saved", "password_changed", "login_failed", "account_created"]);
    expect(mine.find((e) => e.type === "login_failed")).toMatchObject({ label: "Failed sign-in attempt", device: "Chrome on Linux" });
    expect(mine.find((e) => e.type === "api_key_saved")!.detail).toBe("mouser");
    expect(JSON.stringify(mine)).not.toContain("SECRET-KEY-VALUE");
    expect(JSON.stringify(mine)).not.toContain("a-new-long-password");

    const theirs = (await req("GET", "/auth/activity", { cookie: other.cookie })).json().data as { type: string }[];
    expect(theirs.map((e) => e.type)).toEqual(["account_created"]);
    expect((await req("GET", "/auth/activity")).statusCode).toBe(401);
  });

  it("names devices readably", () => {
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0) Chrome/130 Safari/537")).toBe("Chrome on Windows");
    expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 14) Version/17 Safari/605")).toBe("Safari on macOS");
    expect(deviceName("Mozilla/5.0 (X11; Linux) Gecko Firefox/131.0")).toBe("Firefox on Linux");
    expect(deviceName(null)).toBeNull();
  });
});
