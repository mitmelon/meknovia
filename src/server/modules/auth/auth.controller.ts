import type { FastifyRequest, FastifyReply } from "fastify";
import { ObjectId, type Db } from "mongodb";
import { AuthService, toUserPublic } from "./auth.service.js";
import { SecurityService } from "./security.service.js";
import { SESSION_COOKIE, createSession, destroySession, requireAuth } from "../../plugins/auth.js";
import { FailureLimiter, clientIp } from "../../plugins/rate-limit.js";
import { HttpError } from "../../utils/index.js";
import { AuditService } from "../audit/audit.service.js";
import { RecoveryService } from "./recovery.service.js";

// 10 failed logins per IP+email per 15 min; 10 failed 2FA codes per IP per 15 min.
const loginLimiter = new FailureLimiter("login", 10, 15 * 60);
const mfaLimiter = new FailureLimiter("mfa", 10, 15 * 60);

export class AuthController {
  private security: SecurityService;
  private audit: AuditService;
  private recovery: RecoveryService;
  constructor(private service: AuthService, db: Db) {
    this.security = new SecurityService(db);
    this.audit = new AuditService(db);
    this.recovery = new RecoveryService(db);
  }

  /** Public: tells the sign-in page which email features actually work here. */
  async config(_req: FastifyRequest, reply: FastifyReply) {
    return reply.send({ ok: true, data: this.recovery.config() });
  }
  async forgotPassword(req: FastifyRequest, reply: FastifyReply) {
    const { userId } = await this.recovery.requestPasswordReset(req.body, clientIp(req));
    await this.audit.record(userId, "password_reset_requested", req);
    return reply.send({ ok: true, data: { requested: true } });
  }
  async resetPassword(req: FastifyRequest, reply: FastifyReply) {
    const userId = await this.recovery.resetPassword(req.body);
    await this.audit.record(userId, "password_reset", req);
    return reply.send({ ok: true, data: { reset: true } });
  }
  async verifyEmail(req: FastifyRequest, reply: FastifyReply) {
    const userId = await this.recovery.verifyEmail(req.body);
    await this.audit.record(userId, "email_verified", req);
    return reply.send({ ok: true, data: { verified: true } });
  }
  async resendVerification(req: FastifyRequest, reply: FastifyReply) {
    const u = requireAuth(req);
    await this.recovery.resendVerification(u.userId);
    return reply.send({ ok: true, data: { sent: true } });
  }

  async activity(req: FastifyRequest, reply: FastifyReply) {
    const u = requireAuth(req);
    return reply.send({ ok: true, data: await this.audit.list(u.userId) });
  }

  async register(req: FastifyRequest, reply: FastifyReply) {
    const user = await this.service.register(req.body);
    await createSession(reply, user.id);
    await this.audit.record(user.id, "account_created", req);
    // Best effort and not awaited for the answer: sign-up never depends on the mail server.
    void this.recovery.sendVerification({ _id: new ObjectId(user.id), email: user.email });
    return reply.status(201).send({ ok: true, data: user });
  }

  /**
   * Step 1. With 2FA off this signs in. With 2FA on it returns
   * { mfaRequired: true, mfaToken } and no session until step 2.
   */
  async login(req: FastifyRequest, reply: FastifyReply) {
    const email = String((req.body as { email?: unknown })?.email ?? "");
    const key = [clientIp(req), email];
    await loginLimiter.check(key);
    let user;
    try {
      user = await this.service.authenticate(req.body);
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 401) {
        await loginLimiter.fail(key);
        await this.audit.record(await this.audit.userIdByEmail(email), "login_failed", req);
      }
      throw err;
    }
    await loginLimiter.reset(key);
    if (this.security.isMfaRequired(user)) {
      const mfaToken = await this.security.startChallenge(user._id);
      return reply.send({ ok: true, data: { mfaRequired: true, mfaToken } });
    }
    await createSession(reply, user._id);
    await this.audit.record(user._id, "login", req);
    return reply.send({ ok: true, data: toUserPublic(user) });
  }

  /** Step 2: TOTP or recovery code. */
  async loginMfa(req: FastifyRequest, reply: FastifyReply) {
    const key = [clientIp(req)];
    await mfaLimiter.check(key);
    let userId;
    try {
      userId = await this.security.completeChallenge(req.body);
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 401) await mfaLimiter.fail(key);
      throw err;
    }
    await createSession(reply, userId);
    await this.audit.record(userId, "login", req, "with two-factor code");
    return reply.send({ ok: true, data: await this.service.getProfile(userId.toString()) });
  }

  async logout(req: FastifyRequest, reply: FastifyReply) {
    await destroySession(req, reply);
    return reply.send({ ok: true, data: { loggedOut: true } });
  }

  async me(req: FastifyRequest, reply: FastifyReply) {
    const sessionUser = requireAuth(req);
    return reply.send({ ok: true, data: await this.service.getProfile(sessionUser.userId) });
  }

  async onboard(req: FastifyRequest, reply: FastifyReply) {
    const sessionUser = requireAuth(req);
    return reply.send({ ok: true, data: await this.service.onboard(sessionUser.userId, req.body) });
  }

  async updateProfile(req: FastifyRequest, reply: FastifyReply) {
    const sessionUser = requireAuth(req);
    return reply.send({ ok: true, data: await this.service.updateProfile(sessionUser.userId, req.body) });
  }

  // --- security ---
  async securityStatus(req: FastifyRequest, reply: FastifyReply) {
    const u = requireAuth(req);
    return reply.send({ ok: true, data: await this.security.status(u.userId) });
  }
  async changePassword(req: FastifyRequest, reply: FastifyReply) {
    const u = requireAuth(req);
    await this.security.changePassword(u.userId, req.cookies[SESSION_COOKIE], req.body);
    await this.audit.record(u.userId, "password_changed", req);
    return reply.send({ ok: true, data: { changed: true } });
  }
  async revokeOtherSessions(req: FastifyRequest, reply: FastifyReply) {
    const u = requireAuth(req);
    const ended = await this.security.revokeOtherSessions(u.userId, req.cookies[SESSION_COOKIE]);
    await this.audit.record(u.userId, "sessions_revoked", req, `${ended} session(s)`);
    return reply.send({ ok: true, data: { ended } });
  }
  async beginTotp(req: FastifyRequest, reply: FastifyReply) {
    const u = requireAuth(req);
    return reply.send({ ok: true, data: await this.security.beginTotp(u.userId) });
  }
  async confirmTotp(req: FastifyRequest, reply: FastifyReply) {
    const u = requireAuth(req);
    const out = await this.security.confirmTotp(u.userId, req.body);
    await this.audit.record(u.userId, "two_factor_enabled", req);
    return reply.send({ ok: true, data: out });
  }
  async disableTotp(req: FastifyRequest, reply: FastifyReply) {
    const u = requireAuth(req);
    await this.security.disableTotp(u.userId, req.body);
    await this.audit.record(u.userId, "two_factor_disabled", req);
    return reply.send({ ok: true, data: { disabled: true } });
  }
  async regenerateRecoveryCodes(req: FastifyRequest, reply: FastifyReply) {
    const u = requireAuth(req);
    const out = await this.security.regenerateRecoveryCodes(u.userId, req.body);
    await this.audit.record(u.userId, "recovery_codes_regenerated", req);
    return reply.send({ ok: true, data: out });
  }
}
