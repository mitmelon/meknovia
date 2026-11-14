import { z } from "zod";
import { VERIFICATION_LEVELS, SAFETY_HAZARDS } from "../constants.js";
import { isoDateSchema } from "./common.js";

/**
 * Licences a publication can carry. These are SPDX identifiers: the choice is
 * the author's, MEKNOVIA doesn't give legal advice. "view-only" means the work
 * can be read here but not forked.
 */
export const LICENSES = {
  "CC-BY-4.0": { label: "CC BY 4.0", forkable: true, hint: "Anyone may reuse it if they credit you." },
  "CC-BY-SA-4.0": { label: "CC BY-SA 4.0", forkable: true, hint: "Reuse with credit; changes must be shared under the same licence." },
  "CC0-1.0": { label: "CC0 (public domain)", forkable: true, hint: "No conditions." },
  "CERN-OHL-P-2.0": { label: "CERN OHL v2 (permissive)", forkable: true, hint: "Open hardware: reuse with credit." },
  "CERN-OHL-S-2.0": { label: "CERN OHL v2 (strongly reciprocal)", forkable: true, hint: "Open hardware: changes must be shared under the same licence." },
  MIT: { label: "MIT", forkable: true, hint: "Permissive licence, usually used for code." },
  "GPL-3.0-only": { label: "GPL 3.0", forkable: true, hint: "Changes to code must be shared under the GPL." },
  "view-only": { label: "View only (no forking)", forkable: false, hint: "People can read it here but not copy it into their own project." },
} as const;
export const LICENSE_IDS = Object.keys(LICENSES) as [keyof typeof LICENSES, ...(keyof typeof LICENSES)[]];
export type LicenseId = keyof typeof LICENSES;

export const PUBLICATION_CATEGORIES = {
  "forgotten-electronics": "Forgotten electronics",
  "historical-computing": "Historical computing",
  robotics: "Early robotics",
  energy: "Energy",
  "scientific-instruments": "Scientific instruments",
  "unfinished-prototype": "Unfinished prototypes",
  restoration: "Restoration and repair",
  education: "Learning and teaching",
  other: "Something else",
} as const;
export const CATEGORY_IDS = Object.keys(PUBLICATION_CATEGORIES) as [keyof typeof PUBLICATION_CATEGORIES, ...(keyof typeof PUBLICATION_CATEGORIES)[]];
export type CategoryId = keyof typeof PUBLICATION_CATEGORIES;

export const publishInputSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    summary: z.string().trim().min(20, "Say in a sentence or two what this is").max(500),
    category: z.enum(CATEGORY_IDS),
    license: z.enum(LICENSE_IDS),
    tags: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,23}$/, "Tags are lowercase words and hyphens")).max(8).default([]),
    changeNote: z.string().trim().max(300).optional(),
    /** The author's own statements, required before anything becomes visible. */
    rightsToShare: z.literal(true, { errorMap: () => ({ message: "Confirm you have the right to share this work" }) }),
    hazardsReviewed: z.boolean().default(false),
  })
  .strict();
export type PublishInput = z.infer<typeof publishInputSchema>;

export const verificationEvidenceSchema = z.object({
  level: z.enum(VERIFICATION_LEVELS),
  met: z.boolean(),
  /** What the evidence is (when met) or what is missing (when not). */
  detail: z.string(),
});
export const verificationAssessmentSchema = z.object({
  /** The level the owner has recorded. It never changes by itself. */
  recorded: z.enum(VERIFICATION_LEVELS),
  /** The highest level the project's records support right now. */
  assessed: z.enum(VERIFICATION_LEVELS),
  checks: z.array(verificationEvidenceSchema),
});
export type VerificationAssessment = z.infer<typeof verificationAssessmentSchema>;
export const recordVerificationSchema = z.object({ level: z.enum(VERIFICATION_LEVELS) }).strict();

export const publicationFileSchema = z.object({ path: z.string(), kind: z.string(), size: z.number().int() });

export const publicationSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  category: z.enum(CATEGORY_IDS),
  license: z.enum(LICENSE_IDS),
  tags: z.array(z.string()),
  version: z.number().int(),
  author: z.object({ id: z.string(), name: z.string() }),
  verification: z.enum(VERIFICATION_LEVELS),
  /** Independent reports: how many people reproduced it, and how many reported it failed. */
  reproductions: z.object({ reproduced: z.number().int(), partial: z.number().int(), failed: z.number().int() }),
  buildability: z.number().nullable(),
  hazards: z.array(z.enum(SAFETY_HAZARDS)),
  forks: z.number().int(),
  comments: z.number().int(),
  /** hidden: removed from the community by a moderator; only the author and moderators can open it. */
  status: z.enum(["published", "withdrawn", "hidden"]),
  /** Does the signed-in reader follow the author? False when signed out. */
  followingAuthor: z.boolean().default(false),
  publishedAt: isoDateSchema,
  updatedAt: isoDateSchema,
});
export type PublicationSummary = z.infer<typeof publicationSummarySchema>;

export const publicationDetailSchema = publicationSummarySchema.extend({
  readme: z.string().nullable(),
  files: z.array(publicationFileSchema),
  versions: z.array(z.object({ version: z.number().int(), publishedAt: isoDateSchema, changeNote: z.string().nullable(), verification: z.enum(VERIFICATION_LEVELS) })),
  /** Set when this work was itself forked from another publication. */
  forkedFrom: z.object({ slug: z.string(), title: z.string(), authorName: z.string(), version: z.number().int(), license: z.string() }).nullable(),
  projectType: z.string(),
  mine: z.boolean(),
});
export type PublicationDetail = z.infer<typeof publicationDetailSchema>;

export const commentSchema = z.object({
  id: z.string(),
  author: z.object({ id: z.string(), name: z.string() }),
  body: z.string(),
  createdAt: isoDateSchema,
  mine: z.boolean(),
});
export type PublicationComment = z.infer<typeof commentSchema>;
export const createCommentSchema = z.object({ body: z.string().trim().min(1).max(2000) }).strict();

export const REPRODUCTION_RESULTS = ["reproduced", "partial", "failed"] as const;
export const reproductionInputSchema = z
  .object({
    result: z.enum(REPRODUCTION_RESULTS),
    notes: z.string().trim().min(10, "Say what you built and what happened").max(2000),
    version: z.number().int().min(1).optional(),
  })
  .strict();
export const reproductionSchema = z.object({
  id: z.string(),
  author: z.object({ id: z.string(), name: z.string() }),
  result: z.enum(REPRODUCTION_RESULTS),
  notes: z.string(),
  version: z.number().int(),
  createdAt: isoDateSchema,
  mine: z.boolean(),
});
export type Reproduction = z.infer<typeof reproductionSchema>;

export const forkInputSchema = z.object({ version: z.number().int().min(1).optional() }).strict();
export const publicationListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.enum(CATEGORY_IDS).optional(),
  license: z.enum(LICENSE_IDS).optional(),
  minVerification: z.enum(VERIFICATION_LEVELS).optional(),
  sort: z.enum(["recent", "verified"]).default("recent"),
  /** Only authors the reader follows (needs sign-in). */
  following: z.enum(["1", "true"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const VERIFICATION_LABELS: Record<(typeof VERIFICATION_LEVELS)[number], { label: string; meaning: string }> = {
  proposed: { label: "Proposed", meaning: "A design nobody has checked yet." },
  simulated: { label: "Simulated", meaning: "Its firmware ran in an emulator. That doesn't show it works on real hardware." },
  built: { label: "Built", meaning: "The author built it and attached evidence to the build steps." },
  tested: { label: "Tested", meaning: "The author built it and passed hands-on tests." },
  reproduced: { label: "Reproduced", meaning: "Someone other than the author built it from this version and reported that it worked." },
};

// --- abuse reports and moderation ---------------------------------------------------------------
export const FLAG_REASONS = ["spam", "unsafe", "copyright", "abusive", "other"] as const;
export const FLAG_REASON_LABELS: Record<(typeof FLAG_REASONS)[number], string> = {
  spam: "Spam or advertising",
  unsafe: "Dangerous instructions without proper warnings",
  copyright: "Someone else's work without permission",
  abusive: "Abusive or hateful",
  other: "Something else",
};
export const flagInputSchema = z
  .object({ reason: z.enum(FLAG_REASONS), details: z.string().trim().max(1000).default(""), commentId: z.string().regex(/^[a-f0-9]{24}$/).optional() })
  .strict();
export const moderationActionSchema = z
  .object({ action: z.enum(["dismiss", "hide", "restore", "remove_comment"]), note: z.string().trim().max(500).default("") })
  .strict();
export const contentFlagSchema = z.object({
  id: z.string(),
  targetType: z.enum(["publication", "comment"]),
  publication: z.object({ slug: z.string(), title: z.string(), status: z.string() }),
  comment: z.object({ id: z.string(), body: z.string() }).nullable(),
  reason: z.enum(FLAG_REASONS),
  details: z.string(),
  reports: z.number().int(),
  status: z.enum(["open", "dismissed", "actioned"]),
  createdAt: z.string(),
});
export type ContentFlag = z.infer<typeof contentFlagSchema>;
