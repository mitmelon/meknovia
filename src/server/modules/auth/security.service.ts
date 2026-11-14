import argon2 from "argon2";
import QRCode from "qrcode";
import { randomBytes } from "node:crypto";
import { ObjectId, type Db } from "mongodb";
import {
  changePasswordSchema,
  disableTotpSchema,
  loginMfaSchema,
  totpCodeSchema,
  type SecurityStatus,
} from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { HttpError, badRequest, notFound, unauthorized } from "../../utils/index.js";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  safeEqual,
  sha256,
  verifyTotp,
} from "../../utils/crypto.js";
import type { UserDoc } from "./auth.repository.js";

const ISSUER = "MEKNOVIA";
const MFA_TTL_MS = 5 * 60_000;
const MFA_MAX_ATTEMPTS = 5;

interface MfaChallengeDoc {
  _id: ObjectId;
  tokenHash: string;
  userId: ObjectId;
  attempts: number;
  expiresAt: Date;
}

/**
 * Account security: password changes and TOTP two-factor authentication.
 * TOTP secrets are encrypted at rest; recovery codes are stored as SHA-256
 * hashes (they are high-entropy random values) and are single-use.
 */
export class SecurityService {
  constructor(private db: Db) {}

  private users() {
    return this.db.collection<UserDoc>(COLLECTIONS.users);
  }
  private challenges() {
    return this.db.collection<MfaChallengeDoc>(COLLECTIONS.mfaChallenges);
  }
  private async user(userId: string): Promise<UserDoc> {
    const u = await this.users().findOne({ _id: new ObjectId(userId) });
    if (!u) throw notFound("User not found");
    return u;
  }

  async status(userId: string): Promise<SecurityStatus> {
    const u = await this.user(userId);
    const sessions = await this.db.collection(COLLECTIONS.sessions).countDocuments({ userId: u._id });
    return {
      totpEnabled: !!u.totp?.enabled,
      recoveryCodesRemaining: u.totp?.recoveryCodes.length ?? 0,
      passwordChangedAt: u.passwordChangedAt?.toISOString() ?? null,
      activeSessions: sessions,
    };
  }

  /** Change password and sign out every other session. */
  async changePassword(userId: string, currentToken: string | undefined, input: unknown): Promise<void> {
    const p = changePasswordSchema.parse(input);
    const u = await this.user(userId);
    if (!(await argon2.verify(u.passwordHash, p.currentPassword))) throw unauthorized("Current password is incorrect");
    if (p.currentPassword === p.newPassword) throw badRequest("The new password must be different");
    const passwordHash = await argon2.hash(p.newPassword, { type: argon2.argon2id });
    await this.users().updateOne({ _id: u._id }, { $set: { passwordHash, passwordChangedAt: new Date(), updatedAt: new Date() } });
    await this.db.collection(COLLECTIONS.sessions).deleteMany({ userId: u._id, token: { $ne: currentToken ?? "" } });
  }

  /** Sign out every session except the one making the request. Returns how many were ended. */
  async revokeOtherSessions(userId: string, currentToken: string | undefined): Promise<number> {
    const u = await this.user(userId);
    const res = await this.db.collection(COLLECTIONS.sessions).deleteMany({ userId: u._id, token: { $ne: currentToken ?? "" } });
    return res.deletedCount;
  }

  /** Start TOTP enrollment. The secret only becomes active after confirmTotp. */
  async beginTotp(userId: string) {
    const u = await this.user(userId);
    if (u.totp?.enabled) throw badRequest("Two-factor authentication is already on");
    const secret = generateTotpSecret();
    const label = encodeURIComponent(`${ISSUER}:${u.email}`);
    const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${ISSUER}&algorithm=SHA1&digits=6&period=30`;
    await this.users().updateOne({ _id: u._id }, { $set: { totpPending: { secretEnc: encryptSecret(secret), createdAt: new Date() } } });
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220, color: { dark: "#0b0d12", light: "#ffffff" } });
    return { secret, otpauthUrl, qrDataUrl };
  }

  /** Confirm enrollment with a code from the app; returns one-time recovery codes. */
  async confirmTotp(userId: string, input: unknown): Promise<{ recoveryCodes: string[] }> {
    const { code } = totpCodeSchema.parse(input);
    const u = await this.user(userId);
    if (!u.totpPending) throw badRequest("Start two-factor setup first");
    if (Date.now() - u.totpPending.createdAt.getTime() > 15 * 60_000) throw badRequest("Setup expired. Start again.");
    const secret = decryptSecret(u.totpPending.secretEnc);
    const step = verifyTotp(secret, code);
    if (step === null) throw new HttpError(400, "INVALID_CODE", "That code didn't match. Check your device's clock and try again.");
    const recoveryCodes = generateRecoveryCodes();
    await this.users().updateOne(
      { _id: u._id },
      {
        $set: {
          totp: { secretEnc: u.totpPending.secretEnc, enabled: true, lastStep: step, recoveryCodes: recoveryCodes.map(sha256), enabledAt: new Date() },
          updatedAt: new Date(),
        },
        $unset: { totpPending: "" },
      },
    );
    return { recoveryCodes };
  }

  async disableTotp(userId: string, input: unknown): Promise<void> {
    const p = disableTotpSchema.parse(input);
    const u = await this.user(userId);
    if (!u.totp?.enabled) throw badRequest("Two-factor authentication is not on");
    if (!(await argon2.verify(u.passwordHash, p.password))) throw unauthorized("Password is incorrect");
    if (!(await this.consumeCode(u, p.code))) throw new HttpError(400, "INVALID_CODE", "Invalid code");
    await this.users().updateOne({ _id: u._id }, { $unset: { totp: "" }, $set: { updatedAt: new Date() } });
  }

  async regenerateRecoveryCodes(userId: string, input: unknown): Promise<{ recoveryCodes: string[] }> {
    const { code } = totpCodeSchema.parse(input);
    const u = await this.user(userId);
    if (!u.totp?.enabled) throw badRequest("Two-factor authentication is not on");
    if (!(await this.consumeCode(u, code))) throw new HttpError(400, "INVALID_CODE", "Invalid code");
    const recoveryCodes = generateRecoveryCodes();
    await this.users().updateOne({ _id: u._id }, { $set: { "totp.recoveryCodes": recoveryCodes.map(sha256) } });
    return { recoveryCodes };
  }

  isMfaRequired(u: { totp?: UserDoc["totp"] }): boolean {
    return !!u.totp?.enabled;
  }

  /** After a correct password: issue a short-lived challenge token (no session yet). */
  async startChallenge(userId: ObjectId): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await this.challenges().insertOne({
      _id: new ObjectId(),
      tokenHash: sha256(token),
      userId,
      attempts: 0,
      expiresAt: new Date(Date.now() + MFA_TTL_MS),
    });
    return token;
  }

  /** Complete login with a TOTP or recovery code. Returns the user id on success. */
  async completeChallenge(input: unknown): Promise<ObjectId> {
    const p = loginMfaSchema.parse(input);
    const ch = await this.challenges().findOne({ tokenHash: sha256(p.mfaToken) });
    if (!ch || ch.expiresAt < new Date()) throw unauthorized("Sign-in expired. Enter your password again.");
    if (ch.attempts >= MFA_MAX_ATTEMPTS) {
      await this.challenges().deleteOne({ _id: ch._id });
      throw unauthorized("Too many attempts. Enter your password again.");
    }
    const u = await this.users().findOne({ _id: ch.userId });
    if (!u?.totp?.enabled) throw unauthorized("Sign-in expired. Enter your password again.");
    if (!(await this.consumeCode(u, p.code))) {
      await this.challenges().updateOne({ _id: ch._id }, { $inc: { attempts: 1 } });
      throw new HttpError(401, "INVALID_CODE", "Invalid code");
    }
    await this.challenges().deleteOne({ _id: ch._id });
    return u._id;
  }

  /**
   * Accept a current TOTP code (not reused) or an unused recovery code, and
   * record its use atomically so the same code can't be used twice.
   */
  /** Re-authenticate before something irreversible: the password, plus a 2FA code when 2FA is on. */
  async confirmIdentity(userId: string, password: string, code?: string): Promise<void> {
    const u = await this.user(userId);
    if (!(await argon2.verify(u.passwordHash, password))) throw unauthorized("Password is incorrect");
    if (u.totp?.enabled && !(code && (await this.consumeCode(u, code)))) throw new HttpError(400, "INVALID_CODE", "Enter a code from your authenticator app or a recovery code.");
  }

  /** Account deletion: the user record and everything tied to signing in. Called by AccountService only. */
  async purgeUser(userId: string): Promise<void> {
    const uid = new ObjectId(userId);
    await Promise.all([
      this.db.collection(COLLECTIONS.sessions).deleteMany({ userId: uid }),
      this.db.collection(COLLECTIONS.mfaChallenges).deleteMany({ userId: uid }),
      this.db.collection(COLLECTIONS.authTokens).deleteMany({ userId: uid }),
      this.db.collection(COLLECTIONS.auditLog).deleteMany({ userId: uid }),
      this.db.collection(COLLECTIONS.notifications).deleteMany({ userId: uid }),
      this.db.collection(COLLECTIONS.aiUsage).deleteMany({ userId: uid }),
      this.db.collection(COLLECTIONS.aiTasks).deleteMany({ userId: uid }),
    ]);
    await this.users().deleteOne({ _id: uid });
  }

  private async consumeCode(u: UserDoc, raw: string): Promise<boolean> {
    if (!u.totp) return false;
    const code = raw.trim().toLowerCase();
    if (/^\d{6}$/.test(code)) {
      const step = verifyTotp(decryptSecret(u.totp.secretEnc), code);
      if (step === null || step <= u.totp.lastStep) return false;
      const res = await this.users().updateOne({ _id: u._id, "totp.lastStep": { $lt: step } }, { $set: { "totp.lastStep": step } });
      return res.modifiedCount === 1;
    }
    const hash = sha256(code);
    if (!u.totp.recoveryCodes.some((h) => safeEqual(h, hash))) return false;
    const res = await this.users().updateOne({ _id: u._id, "totp.recoveryCodes": hash }, { $pull: { "totp.recoveryCodes": hash } });
    return res.modifiedCount === 1;
  }
}
