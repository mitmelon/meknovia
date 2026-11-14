import { z } from "zod";
import { offerSchema } from "./project-files.js";

export const findAlternativesSchema = z.object({ query: z.string().trim().min(2).max(120).optional() }).strict();
export const swapPartSchema = z.object({ sku: z.string().trim().min(1).max(80), query: z.string().trim().min(2).max(120).optional() }).strict();

export const alternativeSchema = offerSchema.extend({
  /** Alternative unit price minus the current one, in the same currency. null if either is unknown. */
  priceDelta: z.number().nullable(),
});
export const alternativesResultSchema = z.object({
  itemId: z.string(),
  query: z.string(),
  current: offerSchema.nullable(),
  alternatives: z.array(alternativeSchema),
  note: z.string(),
});
export type Alternative = z.infer<typeof alternativeSchema>;
export type AlternativesResult = z.infer<typeof alternativesResultSchema>;

export const swapResultSchema = z.object({
  swapped: z.object({ itemId: z.string(), from: z.string().nullable(), to: z.string() }),
  /** Task id of the re-plan, or null with the reason it didn't run. */
  replanTaskId: z.string().nullable(),
  replanSkipped: z.string().nullable(),
  warning: z.string(),
});
export type SwapResult = z.infer<typeof swapResultSchema>;

/** Search a supplier for a part (Components page). */
export const partSearchSchema = z.object({ q: z.string().trim().min(2).max(120) }).strict();
export const partListingSchema = z.object({
  supplier: z.literal("Mouser"),
  sku: z.string(),
  manufacturer: z.string().nullable(),
  mpn: z.string().nullable(),
  description: z.string().nullable(),
  url: z.string().nullable(),
  datasheetUrl: z.string().nullable(),
  stock: z.number().nullable(),
  /** Price for one unit, only if the supplier returned one. */
  unitPrice: z.object({ amount: z.number(), currency: z.string() }).nullable(),
  retrievedAt: z.string(),
});
export type PartListing = z.infer<typeof partListingSchema>;
