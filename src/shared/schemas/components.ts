import { z } from "zod";
import {
  COMPONENT_AVAILABILITY,
  PROCUREMENT_PROVENANCE,
  DATA_PROVENANCE,
} from "../constants.js";
import { isoDateSchema } from "./common.js";

/** A BOM line item. */
export const bomItemSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  componentId: z.string(),
  name: z.string(),
  category: z.string().default("uncategorized"),
  quantity: z.number().min(1).default(1),
  unit: z.string().default("piece"),
  requiredSpecs: z.string().nullable(),
  manufacturerPartNumber: z.string().nullable(),
  preferredSupplier: z.string().nullable(),
  datasheetUrl: z.string().url().nullable(),
  estimatedUnitPrice: z.number().min(0).nullable(),
  estimatedTotalPrice: z.number().min(0).nullable(),
  availability: z.enum(COMPONENT_AVAILABILITY).default("unknown"),
  alternatives: z.array(z.string()).default([]),
  compatibilityNotes: z.string().nullable(),
  evidenceSource: z.string().nullable(),
  provenance: z.enum(DATA_PROVENANCE).default("generated"),
  verificationStatus: z.enum(["draft", "proposed", "verified", "rejected"]).default("draft"),
  owned: z.boolean().default(false),
  purchased: z.boolean().default(false),
  actualUnitPrice: z.number().min(0).nullable(),
  actualSupplier: z.string().nullable(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema,
});

export type BomItem = z.infer<typeof bomItemSchema>;

/** Create a BOM item. */
export const createBomItemSchema = z
  .object({
    name: z.string().min(1).max(200),
    category: z.string().optional(),
    quantity: z.number().int().min(1).optional(),
    unit: z.string().optional(),
    requiredSpecs: z.string().optional(),
    manufacturerPartNumber: z.string().optional(),
    preferredSupplier: z.string().optional(),
    datasheetUrl: z.string().url().optional(),
    estimatedUnitPrice: z.number().min(0).optional(),
    availability: z.enum(COMPONENT_AVAILABILITY).optional(),
  })
  .strict();

export type CreateBomItemInput = z.infer<typeof createBomItemSchema>;

/** Patch a BOM item — all fields optional. */
export const updateBomItemSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    category: z.string().optional(),
    quantity: z.number().int().min(1).optional(),
    unit: z.string().optional(),
    requiredSpecs: z.string().nullable().optional(),
    manufacturerPartNumber: z.string().nullable().optional(),
    preferredSupplier: z.string().nullable().optional(),
    datasheetUrl: z.string().url().nullable().optional(),
    estimatedUnitPrice: z.number().min(0).nullable().optional(),
    availability: z.enum(COMPONENT_AVAILABILITY).optional(),
    owned: z.boolean().optional(),
    purchased: z.boolean().optional(),
    actualUnitPrice: z.number().min(0).nullable().optional(),
    actualSupplier: z.string().nullable().optional(),
  })
  .strict();

export type UpdateBomItemInput = z.infer<typeof updateBomItemSchema>;

/** A component alternative for substitution. */
export const componentAlternativeSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  componentId: z.string(),
  name: z.string(),
  manufacturerPartNumber: z.string().nullable(),
  compatibilityNotes: z.string().nullable(),
  affectedDependencies: z.array(z.string()).default([]),
  provenance: z.enum(DATA_PROVENANCE).default("generated"),
});

export type ComponentAlternative = z.infer<typeof componentAlternativeSchema>;

/** A procurement listing for a BOM item. */
export const procurementItemSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  bomItemId: z.string(),
  supplier: z.string(),
  price: z.number().min(0).nullable(),
  currency: z.string(),
  productUrl: z.string().url().nullable(),
  availability: z.string().nullable(),
  shippingInfo: z.string().nullable(),
  provenance: z.enum(PROCUREMENT_PROVENANCE).default("ai_estimate"),
  lastVerifiedAt: isoDateSchema.nullable(),
});

export type ProcurementItem = z.infer<typeof procurementItemSchema>;

/** BOM summary with totals. */
export const bomSummarySchema = z.object({
  items: z.array(bomItemSchema),
  componentSubtotal: z.number(),
  toolSubtotal: z.number(),
  shippingEstimate: z.number().nullable(),
  taxEstimate: z.number().nullable(),
  totalEstimate: z.number().nullable(),
  currency: z.string().nullable(),
});

export type BomSummary = z.infer<typeof bomSummarySchema>;
