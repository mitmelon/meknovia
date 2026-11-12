import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { setupApp, teardownApp, registerUser } from "../helpers.js";

let app: FastifyInstance;
beforeAll(async () => {
  app = await setupApp();
});
afterAll(async () => {
  await teardownApp(app);
});

describe("auth", () => {
  it("reports health with live database and redis", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.checks).toEqual({ mongodb: "ok", redis: "ok" });
  });

  it("registers a user with an HTTP-only session cookie and no password in the response", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: "first@meknovia.test", password: "testpass123" },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.data.email).toBe("first@meknovia.test");
    expect(JSON.stringify(body)).not.toContain("passwordHash");
    const cookie = res.cookies.find((c) => c.name === "mek_session");
    expect(cookie?.httpOnly).toBe(true);
  });

  it("rejects a duplicate email with 409", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: "first@meknovia.test", password: "testpass123" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("CONFLICT");
  });

  it("rejects invalid input with a validation envelope", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: "not-an-email", password: "short" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION_ERROR");
  });

  it("logs in, rejects a wrong password, and restores the session via /me", async () => {
    const bad = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "first@meknovia.test", password: "wrongpass1" },
    });
    expect(bad.statusCode).toBe(401);

    const ok = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "first@meknovia.test", password: "testpass123" },
    });
    expect(ok.statusCode).toBe(200);
    const token = ok.cookies.find((c) => c.name === "mek_session")!.value;

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      cookies: { mek_session: token },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.email).toBe("first@meknovia.test");
  });

  it("completes onboarding and supports partial profile updates", async () => {
    const { cookie } = await registerUser(app);
    const onboard = await app.inject({
      method: "PUT",
      url: "/api/v1/auth/onboarding",
      headers: { cookie },
      payload: {
        displayName: "Ada",
        country: "NG",
        currency: "NGN",
        experienceLevel: "beginner",
        interests: ["electronics"],
        explanationLevel: "simple",
      },
    });
    expect(onboard.statusCode).toBe(200);
    expect(onboard.json().data.onboarded).toBe(true);

    const patch = await app.inject({
      method: "PATCH",
      url: "/api/v1/auth/profile",
      headers: { cookie },
      payload: { currency: "USD" },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().data.currency).toBe("USD");
    expect(patch.json().data.country).toBe("NG");
  });

  it("invalidates the session on logout", async () => {
    const { cookie } = await registerUser(app);
    await app.inject({ method: "POST", url: "/api/v1/auth/logout", headers: { cookie } });
    const me = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(401);
    expect(me.json().error.code).toBe("UNAUTHORIZED");
  });
});
