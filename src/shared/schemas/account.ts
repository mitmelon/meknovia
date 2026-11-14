import { z } from "zod";
import { isoDateSchema } from "./common.js";

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(10, "Use at least 10 characters").max(200),
  })
  .strict();

export const totpCodeSchema = z.object({ code: z.string().regex(/^\d{6}$|^[a-z0-9]{4}-[a-z0-9]{4}$/i, "Enter the 6-digit code or a recovery code") }).strict();

/** Second login step after a correct password when 2FA is on. */
export const loginMfaSchema = z
  .object({ mfaToken: z.string().min(20), code: z.string().min(6).max(12) })
  .strict();

export const disableTotpSchema = z.object({ password: z.string().min(1), code: z.string().min(6).max(12) }).strict();

export const securityStatusSchema = z.object({
  totpEnabled: z.boolean(),
  recoveryCodesRemaining: z.number().int(),
  passwordChangedAt: isoDateSchema.nullable(),
  activeSessions: z.number().int(),
});
export type SecurityStatus = z.infer<typeof securityStatusSchema>;

// ---------------------------------------------------------------------------
// Personal API keys (bring your own key)
// ---------------------------------------------------------------------------

export const CREDENTIAL_PROVIDERS = ["google", "meta", "openai", "anthropic", "bedrock", "mouser", "parallel"] as const;
export type CredentialProvider = (typeof CREDENTIAL_PROVIDERS)[number];

export const CREDENTIAL_LABELS: Record<CredentialProvider, string> = {
  google: "Google Gemini",
  meta: "Meta Model API (Muse)",
  openai: "OpenAI-compatible",
  anthropic: "Anthropic",
  bedrock: "Amazon Bedrock",
  mouser: "Mouser parts search",
  parallel: "Parallel web search",
};

export const saveCredentialSchema = z
  .object({
    provider: z.enum(CREDENTIAL_PROVIDERS),
    apiKey: z.string().min(8).max(4000),
    model: z.string().max(120).optional(),
    fastModel: z.string().max(120).optional(),
    baseUrl: z.string().url().max(300).optional(),
    region: z.string().regex(/^[a-z]{2}(-[a-z]+)+-\d$/, "AWS region like us-east-1").optional(),
    /** Speech models, for providers that offer them (OpenAI-compatible servers must name theirs). */
    sttModel: z.string().max(120).optional(),
    ttsModel: z.string().max(120).optional(),
    ttsVoice: z.string().max(60).optional(),
  })
  .strict();
export type SaveCredentialInput = z.infer<typeof saveCredentialSchema>;

/** What the client may see about a stored key. Never the key itself. */
export const credentialSummarySchema = z.object({
  provider: z.enum(CREDENTIAL_PROVIDERS),
  last4: z.string(),
  model: z.string().nullable(),
  fastModel: z.string().nullable(),
  baseUrl: z.string().nullable(),
  region: z.string().nullable(),
  sttModel: z.string().nullable(),
  ttsModel: z.string().nullable(),
  ttsVoice: z.string().nullable(),
  createdAt: isoDateSchema,
  lastUsedAt: isoDateSchema.nullable(),
});
export type CredentialSummary = z.infer<typeof credentialSummarySchema>;

// ---------------------------------------------------------------------------
// Security activity (audit trail)
// ---------------------------------------------------------------------------

export const AUDIT_EVENT_LABELS = {
  account_created: "Account created",
  login: "Signed in",
  login_failed: "Failed sign-in attempt",
  password_changed: "Password changed",
  password_reset_requested: "Password reset requested",
  password_reset: "Password reset by email link",
  email_verified: "Email confirmed",
  two_factor_enabled: "Two-factor turned on",
  two_factor_disabled: "Two-factor turned off",
  recovery_codes_regenerated: "New recovery codes generated",
  sessions_revoked: "Signed out other devices",
  account_exported: "Downloaded all account data",
  api_key_saved: "API key saved",
  api_key_removed: "API key removed",
} as const;
export type AuditEventType = keyof typeof AUDIT_EVENT_LABELS;

export const auditEventSchema = z.object({
  id: z.string(),
  type: z.string(),
  label: z.string(),
  detail: z.string().nullable(),
  ip: z.string().nullable(),
  device: z.string().nullable(),
  at: isoDateSchema,
});
export type AuditEvent = z.infer<typeof auditEventSchema>;

// ---------------------------------------------------------------------------
// Account recovery
// ---------------------------------------------------------------------------

export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) }).strict();
export const resetPasswordSchema = z
  .object({ token: z.string().min(20).max(200), newPassword: z.string().min(10, "Use at least 10 characters").max(200) })
  .strict();
export const verifyEmailSchema = z.object({ token: z.string().min(20).max(200) }).strict();

/** What this server can do, so the sign-in page only offers what works. */
export const authConfigSchema = z.object({ passwordReset: z.boolean(), emailVerification: z.boolean() });
export type AuthConfig = z.infer<typeof authConfigSchema>;

/** Deleting an account is irreversible: password (and 2FA code if on) plus typing DELETE. */
export const deleteAccountSchema = z
  .object({ password: z.string().min(1).max(200), code: z.string().max(20).optional(), confirm: z.literal("DELETE") })
  .strict();
