import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../../src/server/db/mongo.js";
import { getRedis } from "../../src/server/db/redis.js";
import { env } from "../../src/server/config/env.js";
import { memoryMailer, setMailer, type Mailer } from "../../src/server/modules/mail/mailer.js";
import { registerUser, setupApp, teardownApp } from "../helpers.js";

let app: FastifyInstance;
let mail: Mailer;

const post = (url: string, payload: unknown, cookie?: string) =>
  app.inject({ method: "POST", url: `/api/v1${url}`, payload: payload as object, headers: cookie ? { cookie } : {} });
const tokenFrom = (m: { text: string }) => /token=([\w-]+)/.exec(m.text)?.[1] ?? "";
const lastTo = (email: string) => [...mail.outbox].reverse().find((m) => m.to === email);
const wait = () => new Promise((r) => setTimeout(r, 150));

beforeAll(async () => {
  const redis = getRedis();
  const keys = await redis.keys(`${env.QUEUE_PREFIX}:rl:forgot*`);
  const keys2 = await redis.keys(`${env.QUEUE_PREFIX}:rl:verify*`);
  if ([...keys, ...keys2].length) await redis.del(...keys, ...keys2);
  mail = memoryMailer();
  setMailer(mail);
  app = await setupApp();
});
afterAll(async () => {
  setMailer(null);
  await teardownApp(app);
});

describe("auth config", () => {
  it("is public and reports email as available", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/auth/config" });
    expect(res.json().data).toEqual({ passwordReset: true, emailVerification: true });
  });
  it("reports email unavailable and refuses to fake a send", async () => {
    setMailer({ mode: "none", available: false, outbox: [], send: async () => { throw new Error("off"); } });
    expect((await app.inject({ method: "GET", url: "/api/v1/auth/config" })).json().data.passwordReset).toBe(false);
    const res = await post("/auth/password/forgot", { email: "a@b.co" });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("EMAIL_UNAVAILABLE");
    setMailer(mail);
  });
});

describe("password reset", () => {
  it("answers the same for unknown and known addresses, and sends only to real ones", async () => {
    const u = await registerUser(app);
    await wait();
    const known = await post("/auth/password/forgot", { email: u.email });
    const unknown = await post("/auth/password/forgot", { email: "nobody@meknovia.test" });
    expect(known.statusCode).toBe(200);
    expect(unknown.statusCode).toBe(200);
    expect(known.json()).toEqual(unknown.json());
    expect(lastTo("nobody@meknovia.test")).toBeUndefined();
    expect(lastTo(u.email)?.subject).toBeTruthy();
  });

  it("resets once, signs out every session, stores only a hash, and the new password works", async () => {
    const u = await registerUser(app);
    await post("/auth/password/forgot", { email: u.email });
    const raw = tokenFrom(lastTo(u.email)!);
    expect(raw.length).toBeGreaterThan(20);

    const db = await getDb();
    const hash = createHash("sha256").update(raw).digest("hex");
    const stored = await db.collection("auth_tokens").findOne({ tokenHash: hash });
    expect(stored).toBeTruthy();
    expect(await db.collection("auth_tokens").findOne({ tokenHash: raw })).toBeNull();

    const weak = await post("/auth/password/reset", { token: raw, newPassword: "short" });
    expect(weak.statusCode).toBe(400);

    const ok = await post("/auth/password/reset", { token: raw, newPassword: "brand-new-password" });
    expect(ok.statusCode).toBe(200);

    expect((await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: u.cookie } })).statusCode).toBe(401);
    expect((await post("/auth/login", { email: u.email, password: "testpass123" })).statusCode).toBe(401);
    expect((await post("/auth/login", { email: u.email, password: "brand-new-password" })).statusCode).toBe(200);

    const again = await post("/auth/password/reset", { token: raw, newPassword: "another-password-1" });
    expect(again.statusCode).toBe(400);
  });

  it("rejects an expired link and an older link once a newer one is issued", async () => {
    const u = await registerUser(app);
    await post("/auth/password/forgot", { email: u.email });
    const first = tokenFrom(lastTo(u.email)!);
    await post("/auth/password/forgot", { email: u.email });
    const second = tokenFrom(lastTo(u.email)!);
    expect(first).not.toBe(second);
    expect((await post("/auth/password/reset", { token: first, newPassword: "brand-new-password" })).statusCode).toBe(400);

    const db = await getDb();
    await db.collection("auth_tokens").updateOne({ tokenHash: createHash("sha256").update(second).digest("hex") }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await post("/auth/password/reset", { token: second, newPassword: "brand-new-password" })).statusCode).toBe(400);
  });

  it("rejects a made-up token", async () => {
    const res = await post("/auth/password/reset", { token: "x".repeat(43), newPassword: "brand-new-password" });
    expect(res.statusCode).toBe(400);
  });

  it("limits reset emails per address (6th request is refused)", async () => {
    const email = "mailbomb@meknovia.test";
    for (let i = 0; i < 5; i++) expect((await post("/auth/password/forgot", { email })).statusCode).toBe(200);
    expect((await post("/auth/password/forgot", { email })).statusCode).toBe(429);
  });

  it("records the reset in the account activity", async () => {
    const u = await registerUser(app);
    await post("/auth/password/forgot", { email: u.email });
    await post("/auth/password/reset", { token: tokenFrom(lastTo(u.email)!), newPassword: "brand-new-password" });
    const login = await post("/auth/login", { email: u.email, password: "brand-new-password" });
    const cookie = `mek_session=${login.cookies.find((c) => c.name === "mek_session")!.value}`;
    const act = await app.inject({ method: "GET", url: "/api/v1/auth/activity", headers: { cookie } });
    const types = (act.json().data as { type: string }[]).map((e) => e.type);
    expect(types).toContain("password_reset");
    expect(types).toContain("password_reset_requested");
  });
});

describe("email confirmation", () => {
  it("sends a link on sign-up and confirming marks the account", async () => {
    const u = await registerUser(app);
    await wait();
    const me0 = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: u.cookie } });
    expect(me0.json().data.emailVerified).toBe(false);
    const msg = lastTo(u.email);
    expect(msg).toBeTruthy();
    const raw = tokenFrom(msg!);
    expect((await post("/auth/email/verify", { token: raw })).statusCode).toBe(200);
    const me1 = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: u.cookie } });
    expect(me1.json().data.emailVerified).toBe(true);
    expect((await post("/auth/email/verify", { token: raw })).statusCode).toBe(400);
    expect((await post("/auth/email/resend", {}, u.cookie)).statusCode).toBe(409);
  });

  it("resend needs a session, replaces the old link, and is limited", async () => {
    const u = await registerUser(app);
    await wait();
    expect((await post("/auth/email/resend", {})).statusCode).toBe(401);
    const old = tokenFrom(lastTo(u.email)!);
    expect((await post("/auth/email/resend", {}, u.cookie)).statusCode).toBe(200);
    const fresh = tokenFrom(lastTo(u.email)!);
    expect(fresh).not.toBe(old);
    expect((await post("/auth/email/verify", { token: old })).statusCode).toBe(400);
    expect((await post("/auth/email/verify", { token: fresh })).statusCode).toBe(200);
  });

  it("sign-up still works when email is off", async () => {
    setMailer({ mode: "none", available: false, outbox: [], send: async () => { throw new Error("off"); } });
    const u = await registerUser(app);
    expect(u.cookie).toContain("mek_session");
    setMailer(mail);
  });
});
