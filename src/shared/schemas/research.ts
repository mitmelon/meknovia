import { z } from "zod";
import { EVIDENCE_CLASSIFICATIONS, DATA_PROVENANCE } from "../constants.js";
import { isoDateSchema } from "./common.js";

/** A single research source (citation). */
export const researchSourceSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string().url().nullable(),
  archive: z.string().nullable(),
  retrievedAt: isoDateSchema,
  excerpt: z.string().nullable(),
  classification: z.enum(EVIDENCE_CLASSIFICATIONS),
  provenance: z.enum(DATA_PROVENANCE),
});

export type ResearchSource = z.infer<typeof researchSourceSchema>;

/** A structured research report. */
export const researchReportSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  revision: z.number().int().min(1),
  whatItIs: z.string(),
  developer: z.string().nullable(),
  historicalBackground: z.string().nullable(),
  howItWorked: z.string().nullable(),
  originalArchitecture: z.string().nullable(),
  knownImplementations: z.string().nullable(),
  availableDocuments: z.array(z.string()).default([]),
  missingInformation: z.array(z.string()).default([]),
  knownLimitations: z.array(z.string()).default([]),
  proposedApproach: z.string().nullable(),
  sources: z.array(researchSourceSchema).default([]),
  status: z.enum(["pending", "running", "completed", "failed"]).default("pending"),
  sourceTaskId: z.string().nullable(),
  createdBy: z.string(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema,
});

export type ResearchReport = z.infer<typeof researchReportSchema>;

/** Request to start a research job. */
export const startResearchSchema = z
  .object({
    prompt: z.string().max(5000).optional(),
  })
  .strict();

export type StartResearchInput = z.infer<typeof startResearchSchema>;
