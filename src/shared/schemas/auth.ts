import { z } from "zod";
import { EXPERIENCE_LEVELS } from "../constants.js";

export const registerSchema = z
  .object({
    email: z.string().email("Enter a valid email"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    displayName: z.string().min(2).max(80).optional(),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z
  .object({
    email: z.string().email("Enter a valid email"),
    password: z.string().min(1, "Enter your password"),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;

/** Onboarding details collected after registration. */
export const onboardingSchema = z
  .object({
    displayName: z.string().min(2).max(80),
    country: z.string().min(2).max(2),
    currency: z.string().min(3).max(3).default("USD"),
    experienceLevel: z.enum(EXPERIENCE_LEVELS),
    interests: z.array(z.string()).max(20).default([]),
    explanationLevel: z
      .enum(["simple", "detailed", "technical"])
      .default("detailed"),
  })
  .strict();

export type OnboardingInput = z.infer<typeof onboardingSchema>;

/** Public user record (no secrets). */
export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  country: z.string().nullable(),
  currency: z.string().nullable(),
  experienceLevel: z.enum(EXPERIENCE_LEVELS).nullable(),
  interests: z.array(z.string()).default([]),
  explanationLevel: z
    .enum(["simple", "detailed", "technical"])
    .nullable(),
  avatarUrl: z.string().nullable(),
  onboarded: z.boolean(),
  emailVerified: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type User = z.infer<typeof userSchema>;

export const authSessionSchema = z.object({
  user: userSchema,
  token: z.string(),
});

export type AuthSession = z.infer<typeof authSessionSchema>;
