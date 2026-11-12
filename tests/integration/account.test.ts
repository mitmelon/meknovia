import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { setupApp, teardownApp, registerUser } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { getRedis } from "../../src/server/db/redis.js";
import { base32Decode, hotp, totpStep } from "../../src/server/utils/crypto.js";
import { CredentialsService } from "../../src/server/modules/credentials/credentials.service.js";

let app: FastifyInstance;
beforeAll(async () => {
  app = await setupApp();
  const keys = await getRedis().keys("meknovia-test:rl:*");
  if (keys.length) await getRedis().del(...keys);
});
afterAll(async () => {
  await teardownApp(app);
});

const codeAt = (secret: string, offsetSteps = 0) => hotp(base32Decode(secret), totpStep() + offsetSteps);

describe("password change", () => {
  it("requires the current password and signs out other sessions", async () => {
    const u = await registerUser(app);
    const second = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: u.email, password: "testpass123" } });
    const otherCookie = `mek_session=${second.cookies.find((c) => c.name === "mek_session")!.value}`;

    const bad = await app.inject({ method: "POST", url: "/api/v1/auth/password", headers: { cookie: u.cookie }, payload: { currentPassword: "nope-nope", newPassword: "a-much-longer-password" } });
    expect(bad.statusCode).toBe(401);

    const ok = await app.inject({ method: "POST", url: "/api/v1/auth/password", headers: { cookie: u.cookie }, payload: { currentPassword: "testpass123", newPassword: "a-much-longer-password" } });
    expect(ok.statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: u.cookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: otherCookie } })).statusCode).toBe(401);

    const relog = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: u.email, password: "a-much-longer-password" } });
    expect(relog.statusCode).toBe(200);
  });
});

describe("two-factor authentication", () => {
  let u: Awaited<ReturnType<typeof registerUser>>;
  let secret = "";
  let recovery: string[] = [];

  it("enrolls with a QR code and a confirming code, returning recovery codes", async () => {
    u = await registerUser(app);
    const setup = await app.inject({ method: "POST", url: "/api/v1/auth/2fa/setup", headers: { cookie: u.cookie } });
    const data = setup.json().data;
    expect(data.otpauthUrl).toMatch(/^otpauth:\/\/totp\/MEKNOVIA/);
    expect(data.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    secret = data.secret;

    const wrong = await app.inject({ method: "POST", url: "/api/v1/auth/2fa/confirm", headers: { cookie: u.cookie }, payload: { code: "000000" } });
    expect(wrong.statusCode).toBe(400);

    const ok = await app.inject({ method: "POST", url: "/api/v1/auth/2fa/confirm", headers: { cookie: u.cookie }, payload: { code: codeAt(secret, -1) } });
    expect(ok.statusCode).toBe(200);
    recovery = ok.json().data.recoveryCodes;
    expect(recovery).toHaveLength(10);

    // Secret is encrypted at rest, recovery codes are hashed.
    const doc = await (await getDb()).collection("users").findOne({ email: u.email });
    expect(JSON.stringify(doc)).not.toContain(secret);
    expect(JSON.stringify(doc)).not.toContain(recovery[0]);
  });

  it("requires a second step at login and rejects code replay", async () => {
    const step1 = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: u.email, password: "testpass123" } });
    expect(step1.json().data.mfaRequired).toBe(true);
    expect(step1.cookies.find((c) => c.name === "mek_session")).toBeUndefined();
    const mfaToken = step1.json().data.mfaToken;

    // The code used to enroll (step -1) must not work again.
    const replay = await app.inject({ method: "POST", url: "/api/v1/auth/login/mfa", payload: { mfaToken, code: codeAt(secret, -1) } });
    expect(replay.statusCode).toBe(401);

    const ok = await app.inject({ method: "POST", url: "/api/v1/auth/login/mfa", payload: { mfaToken, code: codeAt(secret) } });
    expect(ok.statusCode).toBe(200);
    expect(ok.cookies.find((c) => c.name === "mek_session")).toBeDefined();
  });

  it("accepts a recovery code exactly once", async () => {
    const login = async () => (await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: u.email, password: "testpass123" } })).json().data.mfaToken;
    const first = await app.inject({ method: "POST", url: "/api/v1/auth/login/mfa", payload: { mfaToken: await login(), code: recovery[0] } });
    expect(first.statusCode).toBe(200);
    const again = await app.inject({ method: "POST", url: "/api/v1/auth/login/mfa", payload: { mfaToken: await login(), code: recovery[0] } });
    expect(again.statusCode).toBe(401);
    const status = await app.inject({ method: "GET", url: "/api/v1/auth/security", headers: { cookie: u.cookie } });
    expect(status.json().data).toMatchObject({ totpEnabled: true, recoveryCodesRemaining: 9 });
  });

  it("disables only with password and a valid code", async () => {
    const bad = await app.inject({ method: "POST", url: "/api/v1/auth/2fa/disable", headers: { cookie: u.cookie }, payload: { password: "testpass123", code: "123456" } });
    expect(bad.statusCode).toBe(400);
    const ok = await app.inject({ method: "POST", url: "/api/v1/auth/2fa/disable", headers: { cookie: u.cookie }, payload: { password: "testpass123", code: recovery[1] } });
    expect(ok.statusCode).toBe(200);
    const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: u.email, password: "testpass123" } });
    expect(login.json().data.mfaRequired).toBeUndefined();
  });

  it("rate-limits repeated failed logins", async () => {
    const email = `limit${Date.now()}@meknovia.test`;
    for (let i = 0; i < 10; i++) {
      await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "wrong-password" } });
    }
    const blocked = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "wrong-password" } });
    expect(blocked.statusCode).toBe(429);
  });
});

describe("personal API keys", () => {
  it("stores keys encrypted, never returns them, and overrides server defaults", async () => {
    const u = await registerUser(app);
    const save = await app.inject({
      method: "PUT", url: "/api/v1/account/credentials", headers: { cookie: u.cookie },
      payload: { provider: "bedrock", apiKey: "bedrock-api-key-ABCDEFGH1234", region: "us-west-2" },
    });
    expect(save.statusCode).toBe(200);
    expect(save.json().data).toMatchObject({ provider: "bedrock", last4: "1234", region: "us-west-2" });
    expect(save.body).not.toContain("ABCDEFGH");

    const list = await app.inject({ method: "GET", url: "/api/v1/account/credentials", headers: { cookie: u.cookie } });
    expect(list.body).not.toContain("ABCDEFGH");
    const raw = await (await getDb()).collection("user_credentials").findOne({ provider: "bedrock" });
    expect(JSON.stringify(raw)).not.toContain("bedrock-api-key");

    const status = await app.inject({ method: "GET", url: "/api/v1/ai/status", headers: { cookie: u.cookie } });
    const bedrock = status.json().data.providers.find((p: { provider: string }) => p.provider === "bedrock");
    expect(bedrock).toMatchObject({ available: true, source: "user", model: "global.anthropic.claude-sonnet-5-5" });

    const reg = await new CredentialsService(await getDb()).registryFor(u.userId);
    expect(reg.pick("reasoning")?.meta()).toMatchObject({ provider: "bedrock", source: "user" });

    // Another user doesn't get this key.
    const other = await registerUser(app);
    const otherStatus = await app.inject({ method: "GET", url: "/api/v1/ai/status", headers: { cookie: other.cookie } });
    expect(otherStatus.json().data.anyAvailable).toBe(false);

    const del = await app.inject({ method: "DELETE", url: "/api/v1/account/credentials/bedrock", headers: { cookie: u.cookie } });
    expect(del.statusCode).toBe(200);
  });

  it("requires a model for OpenAI-compatible keys", async () => {
    const u = await registerUser(app);
    const res = await app.inject({ method: "PUT", url: "/api/v1/account/credentials", headers: { cookie: u.cookie }, payload: { provider: "openai", apiKey: "sk-1234567890" } });
    expect(res.statusCode).toBe(400);
  });
});
