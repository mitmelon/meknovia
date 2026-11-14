import { z } from "zod";
import {
  PROJECT_STATUSES,
  PROJECT_TYPES,
  PROJECT_VISIBILITY,
  VERIFICATION_LEVELS,
  EXPERIENCE_LEVELS,
  SAFETY_HAZARDS,
  DECLARABLE_HAZARDS,
  ASSET_CATEGORIES,
  FILE_KINDS,
} from "../constants.js";
import { isoDateSchema } from "./common.js";
import { importedFromSchema } from "./exchange.js";

/** Buildability assessment breakdown. */
export const buildabilitySchema = z.object({
  score: z.number().min(0).max(100),
  breakdown: z.record(z.string(), z.number()),
  blockers: z.array(z.string()),
  assessedAt: isoDateSchema,
});

export type Buildability = z.infer<typeof buildabilitySchema>;

/** Where a forked project came from. Set when the fork is made and never edited. */
export const forkLineageSchema = z.object({
  publicationId: z.string(),
  slug: z.string(),
  version: z.number().int().min(1),
  title: z.string(),
  authorName: z.string(),
  license: z.string(),
});
export type ForkLineage = z.infer<typeof forkLineageSchema>;

/** Core project record. */
export const projectSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  title: z.string(),
  slug: z.string(),
  description: z.string(),
  type: z.enum(PROJECT_TYPES),
  status: z.enum(PROJECT_STATUSES),
  visibility: z.enum(PROJECT_VISIBILITY),
  experienceLevel: z.enum(EXPERIENCE_LEVELS).nullable(),
  country: z.string().nullable(),
  currency: z.string().nullable(),
  budget: z.number().nullable(),
  currentStage: z.string().nullable(),
  currentRevision: z.number().int().min(1),
  buildability: buildabilitySchema.nullable(),
  forkedFrom: forkLineageSchema.nullable(),
  importedFrom: importedFromSchema.nullable().default(null),
  verification: z.object({
    level: z.enum(VERIFICATION_LEVELS),
  }),
  safetyHazards: z.array(z.enum(SAFETY_HAZARDS)),
  coverImage: z.string().nullable(),
  tags: z.array(z.string()).default([]),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema,
});

export type Project = z.infer<typeof projectSchema>;

/** Declared hazards: known categories only, each once. */
const hazardListSchema = z.array(z.enum(DECLARABLE_HAZARDS)).max(DECLARABLE_HAZARDS.length).transform((l) => [...new Set(l)]);

/** Create project input — intentionally permissive so users can start simple. */
export const createProjectSchema = z
  .object({
    title: z.string().min(1).max(200),
    description: z.string().min(1).max(20000),
    type: z.enum(PROJECT_TYPES),
    experienceLevel: z.enum(EXPERIENCE_LEVELS).optional(),
    country: z.string().max(2).optional(),
    currency: z.string().max(3).optional(),
    budget: z.number().min(0).optional(),
    tags: z.array(z.string()).max(20).optional(),
    safetyHazards: hazardListSchema.optional(),
  })
  .strict();

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

/** Patch project input — all fields optional. */
export const updateProjectSchema = z
  .object({
    title: z.string().min(1).max(200).optional(),
    description: z.string().min(1).max(20000).optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
    experienceLevel: z.enum(EXPERIENCE_LEVELS).optional(),
    country: z.string().max(2).optional(),
    currency: z.string().max(3).optional(),
    budget: z.number().min(0).optional(),
    currentStage: z.string().optional(),
    tags: z.array(z.string()).max(20).optional(),
    safetyHazards: hazardListSchema.optional(),
  })
  .strict();

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

/** A project asset: an uploaded original or a generated file. */
export const projectAssetSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  /** Original filename as provided by the user (display only, never a path). */
  name: z.string(),
  mimeType: z.string(),
  fileKind: z.enum(FILE_KINDS),
  size: z.number().int(),
  sha256: z.string(),
  category: z.enum(ASSET_CATEGORIES),
  /** original_upload = user evidence (never modified); generated = produced by AI/tools. */
  kind: z.enum(["original_upload", "generated"]),
  description: z.string().nullable(),
  sourceTaskId: z.string().nullable(),
  uploadedBy: z.string(),
  uploadedAt: isoDateSchema,
});

export type ProjectAsset = z.infer<typeof projectAssetSchema>;

/** Patchable asset metadata (the file itself is immutable). */
export const updateAssetSchema = z
  .object({
    category: z.enum(ASSET_CATEGORIES).optional(),
    description: z.string().max(2000).nullable().optional(),
  })
  .strict();

export type UpdateAssetInput = z.infer<typeof updateAssetSchema>;

/** Request an AI-generated image (e.g. a concept render). */
export const generateImageSchema = z
  .object({
    prompt: z.string().min(3).max(4000),
    referenceAssetIds: z.array(z.string()).max(4).optional(),
  })
  .strict();

export type GenerateImageInput = z.infer<typeof generateImageSchema>;

/** A revisioned artifact (versioned, traceable). */
export const projectArtifactSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  type: z.string(),
  name: z.string(),
  revision: z.number().int().min(1),
  content: z.unknown(),
  verificationStatus: z.string().default("draft"),
  sourceTaskId: z.string().nullable(),
  createdBy: z.string(),
  createdAt: isoDateSchema,
});

export type ProjectArtifact = z.infer<typeof projectArtifactSchema>;

/** A timeline event. */
export const projectEventSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  type: z.string(),
  message: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  userId: z.string().nullable(),
  createdAt: isoDateSchema,
});

export type ProjectEvent = z.infer<typeof projectEventSchema>;

export const timelineResponseSchema = z.object({
  events: z.array(projectEventSchema),
  total: z.number().int(),
});
