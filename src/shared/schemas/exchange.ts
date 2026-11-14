import { z } from "zod";
import { DECLARABLE_HAZARDS, PROJECT_TYPES, VERIFICATION_LEVELS } from "../constants.js";
import { isoDateSchema } from "./common.js";

/**
 * Moving projects between people: a ZIP export that another MEKNOVIA can import
 * (a student hands in work; a lecturer imports it, marks it, and exports it back),
 * and the review file that carries marks and feedback inside the project.
 */

// --- the export manifest ---------------------------------------------------

export const EXPORT_FORMAT = "meknovia.export/1";
export const exportManifestSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  exportedAt: isoDateSchema,
  /** The exporter's display name, if they have one. Informational: not proof of who they are. */
  exportedBy: z.string().max(120).nullable(),
  project: z.object({
    id: z.string().max(40),
    title: z.string().min(1).max(200),
    description: z.string().max(20000),
    type: z.enum(PROJECT_TYPES),
    tags: z.array(z.string().max(60)).max(20).default([]),
    safetyHazards: z.array(z.enum(DECLARABLE_HAZARDS)).default([]),
    /** What the exporter had recorded. An import never keeps it: the evidence has to be shown again. */
    verificationLevel: z.enum(VERIFICATION_LEVELS),
  }),
  files: z.array(z.object({ path: z.string().max(200), sha256: z.string().length(64), size: z.number().int().min(0) })).max(500),
  uploads: z
    .array(z.object({
      zipPath: z.string().max(300),
      name: z.string().max(200),
      sha256: z.string().length(64),
      size: z.number().int().min(0),
      category: z.string().max(40),
      description: z.string().max(2000).nullable(),
    }))
    .max(60)
    .default([]),
});
export type ExportManifest = z.infer<typeof exportManifestSchema>;

export const importedFromSchema = z.object({
  exportedBy: z.string().nullable(),
  exportedAt: isoDateSchema,
  sourceTitle: z.string(),
  importedAt: isoDateSchema,
});
export type ImportedFrom = z.infer<typeof importedFromSchema>;

export const importResultSchema = z.object({
  projectId: z.string(),
  files: z.number().int(),
  uploads: z.number().int(),
  /** Anything not brought in, and why. */
  skipped: z.array(z.object({ path: z.string(), reason: z.string() })),
  /** Files whose content differs from what the export recorded (edited outside MEKNOVIA). */
  changedSinceExport: z.array(z.string()),
  hasReview: z.boolean(),
});
export type ImportResult = z.infer<typeof importResultSchema>;

// --- reviews ---------------------------------------------------------------

export const REVIEW_PATH = "review/feedback.json";
export const REVIEW_FORMAT = "meknovia.review/1";

export const reviewSchema = z.object({
  format: z.literal(REVIEW_FORMAT),
  reviewer: z.object({ name: z.string().max(120), role: z.string().max(80).default("") }),
  /** draft: the reviewer is still working. returned: ready for the student. */
  status: z.enum(["draft", "returned"]).default("draft"),
  updatedAt: isoDateSchema,
  summary: z.string().max(8000).default(""),
  mark: z.object({ score: z.number().min(0).max(100000), outOf: z.number().min(1).max(100000), grade: z.string().max(20).default("") }).nullable().default(null),
  criteria: z
    .array(z.object({ name: z.string().min(1).max(120), score: z.number().min(0).max(100000).nullable(), outOf: z.number().min(0).max(100000), comment: z.string().max(2000).default("") }))
    .max(30)
    .default([]),
  comments: z
    .array(z.object({
      id: z.string().min(1).max(40),
      /** A project file this is about, or null for the project as a whole. */
      path: z.string().max(200).nullable().default(null),
      line: z.number().int().min(1).max(1_000_000).nullable().default(null),
      text: z.string().min(1).max(4000),
      author: z.string().max(120).default(""),
      createdAt: isoDateSchema,
      resolved: z.boolean().default(false),
    }))
    .max(300)
    .default([]),
});
export type Review = z.infer<typeof reviewSchema>;

export const emptyReview = (reviewerName: string): Review => ({
  format: REVIEW_FORMAT,
  reviewer: { name: reviewerName, role: "" },
  status: "draft",
  updatedAt: new Date().toISOString(),
  summary: "",
  mark: null,
  criteria: [],
  comments: [],
});
