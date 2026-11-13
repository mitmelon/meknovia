import { createHash, randomBytes } from "node:crypto";
import { ObjectId, type Db } from "mongodb";
import argon2 from "argon2";
import { forgotPasswordSchema, resetPasswordSchema, verifyEmailSchema, type AuthConfig } from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { env } from "../../config/env.js";
import { HttpError, badRequest } from "../../utils/index.js";
import { FailureLimiter } from "../../plugins/rate-limit.js";
import { getMailer, passwordResetMessage, verifyEmailMessage } from "../mail/mailer.js";
import type { UserDoc } from "./auth.repository.js";

type TokenType = "password_reset" | "email_verify";
interface TokenDoc {
  _id: ObjectId;
  userId: ObjectId;
  type: TokenType;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
}

const RESET_MINUTES = 30;
const VERIFY_HOURS = 48;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// 5 reset emails per address per hour, 20 per client address per hour: stops mail-bombing someone.
const forgotByEmail = new FailureLimiter("forgot-email", 5, 3600);
const forgotByIp = new FailureLimiter("forgot-ip", 20, 3600);
const resendByUser = new FailureLimiter("verify-resend", 3, 3600);

/**
 * Password reset and email confirmation. Tokens are random, single-use,
 * short-lived and stored only as a hash, so a database leak doesn't hand out
 * working links. Asking for a reset never reveals whether an address has an account.
 */
export class RecoveryService {
  constructor(private db: Db) {}
  private tokens() {
    return this.db.collection<TokenDoc>(COLLECTIONS.authTokens);
  }
  private users() {
    return this.db.collection<UserDoc>(COLLECTIONS.users);
  }

  config(): AuthConfig {
    const on = getMailer().available;
    return { passwordReset: on, emailVerification: on };
  }

  private async issue(userId: ObjectId, type: TokenType, ttlMs: number): Promise<string> {
    // Only the newest link of a kind works.
    await this.tokens().updateMany({ userId, type, usedAt: null }, { $set: { usedAt: new Date() } });
    const raw = randomBytes(32).toString("base64url");
    const now = new Date();
    await this.tokens().insertOne({ _id: new ObjectId(), userId, type, tokenHash: sha(raw), createdAt: now, expiresAt: new Date(now.getTime() + ttlMs), usedAt: null });
    return raw;
  }

  /** Atomically use a token once. null if it's unknown, used or expired. */
  private async consume(raw: string, type: TokenType): Promise<TokenDoc | null> {
    return this.tokens().findOneAndUpdate({ tokenHash: sha(raw), type, usedAt: null, expiresAt: { $gt: new Date() } }, { $set: { usedAt: new Date() } }, { returnDocument: "after" });
  }

  // --- password reset ---

  /** Always answers the same way for known and unknown addresses. */
  async requestPasswordReset(input: unknown, ip: string): Promise<{ userId: ObjectId | null }> {
    const { email } = forgotPasswordSchema.parse(input);
    const mailer = getMailer();
    if (!mailer.available) throw new HttpError(503, "EMAIL_UNAVAILABLE", "Password reset by email isn't set up on this server. Ask the administrator, or sign in with a recovery code if you use two-factor.");
    await forgotByEmail.check([email]);
    await forgotByIp.check([ip]);
    await forgotByEmail.fail([email]);
    await forgotByIp.fail([ip]);
    const user = await this.users().findOne({ email });
    if (!user) return { userId: null };
    const raw = await this.issue(user._id, "password_reset", RESET_MINUTES * 60_000);
    try {
      await mailer.send(passwordResetMessage(user.email, `${env.APP_URL.replace(/\/$/, "")}/reset-password?token=${raw}`, RESET_MINUTES));
    } catch (err) {
      // The caller still gets the neutral answer; the operator sees why nothing arrived.
      console.error("[mail] could not send password reset email:", err instanceof Error ? err.message : err);
    }
    return { userId: user._id };
  }

  /** Set a new password from an emailed link, and sign out everywhere. Returns the user id. */
  async resetPassword(input: unknown): Promise<ObjectId> {
    const { token, newPassword } = resetPasswordSchema.parse(input);
    const t = await this.consume(token, "password_reset");
    if (!t) throw badRequest("This link is invalid or has expired. Ask for a new one.");
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    await this.users().updateOne({ _id: t.userId }, { $set: { passwordHash, passwordChangedAt: new Date(), updatedAt: new Date() } });
    await this.db.collection(COLLECTIONS.sessions).deleteMany({ userId: t.userId });
    await this.tokens().updateMany({ userId: t.userId, type: "password_reset", usedAt: null }, { $set: { usedAt: new Date() } });
    return t.userId;
  }

  // --- email confirmation ---

  async sendVerification(user: Pick<UserDoc, "_id" | "email">): Promise<boolean> {
    const mailer = getMailer();
    if (!mailer.available) return false;
    const raw = await this.issue(user._id, "email_verify", VERIFY_HOURS * 3600_000);
    try {
      await mailer.send(verifyEmailMessage(user.email, `${env.APP_URL.replace(/\/$/, "")}/verify-email?token=${raw}`, VERIFY_HOURS));
      return true;
    } catch (err) {
      console.error("[mail] could not send verification email:", err instanceof Error ? err.message : err);
      return false;
    }
  }

  async resendVerification(userId: string): Promise<void> {
    if (!getMailer().available) throw new HttpError(503, "EMAIL_UNAVAILABLE", "Email isn't set up on this server.");
    const user = await this.users().findOne({ _id: new ObjectId(userId) });
    if (!user) throw badRequest("Account not found");
    if (user.emailVerifiedAt) throw new HttpError(409, "ALREADY_VERIFIED", "Your email is already confirmed.");
    await resendByUser.check([userId]);
    await resendByUser.fail([userId]);
    if (!(await this.sendVerification(user))) throw new HttpError(502, "EMAIL_FAILED", "The confirmation email couldn't be sent. Try again in a few minutes.");
  }

  async verifyEmail(input: unknown): Promise<ObjectId> {
    const { token } = verifyEmailSchema.parse(input);
    const t = await this.consume(token, "email_verify");
    if (!t) throw badRequest("This link is invalid or has expired. Request a new confirmation email from Settings.");
    await this.users().updateOne({ _id: t.userId }, { $set: { emailVerifiedAt: new Date(), updatedAt: new Date() } });
    return t.userId;
  }
}
