import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { AuthService } from "./auth.service.js";
import { AuthController } from "./auth.controller.js";
import { authGuard } from "../../plugins/auth.js";

export async function authRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const c = new AuthController(new AuthService(db), db);
  const auth = { preHandler: [authGuard] };

  app.get("/config", (req, reply) => c.config(req, reply));
  app.post("/password/forgot", (req, reply) => c.forgotPassword(req, reply));
  app.post("/password/reset", (req, reply) => c.resetPassword(req, reply));
  app.post("/email/verify", (req, reply) => c.verifyEmail(req, reply));
  app.post("/email/resend", auth, (req, reply) => c.resendVerification(req, reply));
  app.post("/register", (req, reply) => c.register(req, reply));
  app.post("/login", (req, reply) => c.login(req, reply));
  app.post("/login/mfa", (req, reply) => c.loginMfa(req, reply));
  app.post("/logout", (req, reply) => c.logout(req, reply));

  app.get("/me", auth, (req, reply) => c.me(req, reply));
  app.put("/onboarding", auth, (req, reply) => c.onboard(req, reply));
  app.patch("/profile", auth, (req, reply) => c.updateProfile(req, reply));

  app.get("/activity", auth, (req, reply) => c.activity(req, reply));
  app.get("/security", auth, (req, reply) => c.securityStatus(req, reply));
  app.post("/password", auth, (req, reply) => c.changePassword(req, reply));
  app.post("/sessions/revoke-others", auth, (req, reply) => c.revokeOtherSessions(req, reply));
  app.post("/2fa/setup", auth, (req, reply) => c.beginTotp(req, reply));
  app.post("/2fa/confirm", auth, (req, reply) => c.confirmTotp(req, reply));
  app.post("/2fa/disable", auth, (req, reply) => c.disableTotp(req, reply));
  app.post("/2fa/recovery-codes", auth, (req, reply) => c.regenerateRecoveryCodes(req, reply));
}
