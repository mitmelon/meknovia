import { z } from "zod";
import { isoDateSchema } from "./common.js";

/**
 * Build studio.
 *
 * The PLAN (stages and steps) is a project file, `build/plan.json`: written by
 * the agent from the project's own spec, circuit, parts and hardware, or by
 * you, and revisioned like every other file. PROGRESS (what you have actually
 * done, your notes, photo evidence, safety acknowledgements) is separate data
 * and is only ever set by a person: nothing is marked done automatically.
 */

export const BUILD_PLAN_PATH = "build/plan.json";

export const STEP_KINDS = ["prepare", "solder", "assemble", "wire", "program", "test", "safety", "other"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export const STEP_KIND_LABELS: Record<StepKind, string> = {
  prepare: "Prepare",
  solder: "Solder",
  assemble: "Assemble",
  wire: "Wire",
  program: "Program",
  test: "Test",
  safety: "Safety",
  other: "Step",
};

export const SAFETY_LEVELS = ["none", "caution", "danger"] as const;
export type SafetyLevel = (typeof SAFETY_LEVELS)[number];

/** Short stable id, kept when a plan is regenerated so progress carries over. */
export const stepIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,48}$/, "Use lowercase letters, numbers and dashes");

export const buildStepSchema = z
  .object({
    id: stepIdSchema,
    title: z.string().min(1).max(160),
    kind: z.enum(STEP_KINDS).default("other"),
    /** Markdown. */
    instructions: z.string().min(1).max(4000),
    /** Parts this step uses (names from the price list). */
    parts: z.array(z.string().max(160)).max(30).default([]),
    tools: z.array(z.string().max(100)).max(20).default([]),
    estimateMinutes: z.number().int().min(1).max(1440).nullable().default(null),
    /** How to tell it worked. */
    expectedResult: z.string().max(1000).default(""),
    checklist: z.array(z.string().min(1).max(300)).max(12).default([]),
    /** What photo to take as evidence. */
    evidenceHint: z.string().max(300).default(""),
    safety: z
      .object({
        level: z.enum(SAFETY_LEVELS).default("none"),
        note: z.string().max(600).default(""),
        /** The builder must acknowledge before starting. Always true for "danger". */
        requiresAck: z.boolean().default(false),
      })
      .default({ level: "none", note: "", requiresAck: false }),
  })
  // Dangerous work always needs an acknowledgement, whatever the file says.
  .transform((s) => ({ ...s, safety: { ...s.safety, requiresAck: s.safety.requiresAck || s.safety.level === "danger" } }));
export type BuildStep = z.output<typeof buildStepSchema>;

export const buildStageSchema = z.object({
  id: stepIdSchema,
  title: z.string().min(1).max(160),
  summary: z.string().max(600).default(""),
  steps: z.array(buildStepSchema).min(1).max(40),
});
export type BuildStage = z.output<typeof buildStageSchema>;

export const buildPlanSchema = z
  .object({
    format: z.literal("meknovia.build-plan/1"),
    stages: z.array(buildStageSchema).max(20),
    notes: z.string().max(2000).default(""),
  })
  .superRefine((plan, ctx) => {
    const stageIds = new Set<string>();
    const stepIds = new Set<string>();
    plan.stages.forEach((st, i) => {
      if (stageIds.has(st.id)) ctx.addIssue({ code: "custom", path: ["stages", i, "id"], message: `Duplicate stage id "${st.id}"` });
      stageIds.add(st.id);
      st.steps.forEach((s, j) => {
        if (stepIds.has(s.id)) ctx.addIssue({ code: "custom", path: ["stages", i, "steps", j, "id"], message: `Duplicate step id "${s.id}"` });
        stepIds.add(s.id);
      });
    });
  });
export type BuildPlan = z.output<typeof buildPlanSchema>;

export const emptyBuildPlan = (): BuildPlan => ({ format: "meknovia.build-plan/1", stages: [], notes: "" });

/** All steps in order, with their stage. */
export const flattenPlan = (plan: BuildPlan) => plan.stages.flatMap((stage, si) => stage.steps.map((step, i) => ({ stage, step, stageIndex: si, stepIndex: i })));

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

export const STEP_STATUSES = ["todo", "doing", "done", "skipped", "blocked"] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const STEP_STATUS_LABELS: Record<StepStatus, string> = {
  todo: "To do",
  doing: "Doing",
  done: "Done",
  skipped: "Skipped",
  blocked: "Blocked",
};

export const stepProgressSchema = z.object({
  stepId: z.string(),
  status: z.enum(STEP_STATUSES),
  note: z.string().nullable(),
  /** Uploads (photos, videos) that show this step. */
  evidenceAssetIds: z.array(z.string()),
  /** Indices of checklist items the builder ticked. */
  checklistDone: z.array(z.number().int().min(0)),
  safetyAcknowledgedAt: isoDateSchema.nullable(),
  completedAt: isoDateSchema.nullable(),
  updatedAt: isoDateSchema,
});
export type StepProgress = z.infer<typeof stepProgressSchema>;

export const updateStepProgressSchema = z
  .object({
    status: z.enum(STEP_STATUSES).optional(),
    note: z.string().max(2000).nullable().optional(),
    evidenceAssetIds: z.array(z.string().max(40)).max(12).optional(),
    checklistDone: z.array(z.number().int().min(0).max(11)).max(12).optional(),
    /** "I understand this step's safety note." Needed before starting a step that requires it. */
    acknowledgeSafety: z.boolean().optional(),
  })
  .strict();
export type UpdateStepProgressInput = z.infer<typeof updateStepProgressSchema>;

export const generateBuildPlanSchema = z
  .object({
    /** Anything the builder wants considered ("I only have a soldering iron, no multimeter"). */
    instruction: z.string().max(2000).optional(),
  })
  .strict();
