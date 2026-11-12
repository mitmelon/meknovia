import { z } from "zod";
import { isoDateSchema } from "./common.js";

/** A single build step. */
export const buildStepSchema = z.object({
  id: z.string(),
  stageId: z.string(),
  stepNumber: z.number().int().min(1),
  title: z.string(),
  explanation: z.string(),
  requiredComponents: z.array(z.string()).default([]),
  requiredTools: z.array(z.string()).default([]),
  diagram: z.string().nullable(),
  instructions: z.string(),
  expectedResult: z.string(),
  safetyWarnings: z.array(z.string()).default([]),
  verificationChecklist: z.array(z.string()).default([]),
  troubleshootingTips: z.array(z.string()).default([]),
});

export type BuildStep = z.infer<typeof buildStepSchema>;

/** A build stage containing steps. */
export const buildStageSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  order: z.number().int().min(1),
  steps: z.array(buildStepSchema).default([]),
});

export type BuildStage = z.infer<typeof buildStageSchema>;

/** Per-step progress record. */
export const buildProgressSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  stepId: z.string(),
  completed: z.boolean().default(false),
  completedAt: isoDateSchema.nullable(),
  measurements: z
    .array(
      z.object({
        name: z.string(),
        value: z.string(),
        notes: z.string().nullable(),
      }),
    )
    .default([]),
  evidenceAssets: z.array(z.string()).default([]),
  notes: z.string().nullable(),
  problems: z.array(z.string()).default([]),
  updatedAt: isoDateSchema,
});

export type BuildProgress = z.infer<typeof buildProgressSchema>;

/** Update build progress for a step. */
export const updateBuildProgressSchema = z
  .object({
    completed: z.boolean().optional(),
    notes: z.string().nullable().optional(),
    measurement: z
      .object({
        name: z.string(),
        value: z.string(),
        notes: z.string().optional(),
      })
      .optional(),
    problem: z.string().optional(),
  })
  .strict();

export type UpdateBuildProgressInput = z.infer<typeof updateBuildProgressSchema>;

/** Build mode. */
export const buildModeSchema = z.enum(["guided", "copilot"]);
export type BuildMode = z.infer<typeof buildModeSchema>;
