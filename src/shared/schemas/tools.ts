import { z } from "zod";
import { offerSchema } from "./project-files.js";

/** A tool a project needs: on the parts list, or named by a build step but not listed yet. */
export const toolViewSchema = z.object({
  /** Stable key in the view: the parts-list item id, or "plan:<name>" for a tool only the plan mentions. */
  key: z.string(),
  name: z.string(),
  /** The parts-list item id, or null when only the build plan mentions it. */
  itemId: z.string().nullable(),
  onList: z.boolean(),
  owned: z.boolean(),
  quantity: z.number().int(),
  neededBy: z.array(z.object({ stepId: z.string(), title: z.string() })),
  offers: z.array(offerSchema),
  selectedOffer: z.number().int().nullable(),
  userUnitPrice: z.number().nullable(),
  /** The price used, and where it came from. */
  price: z.object({ unit: z.number().nullable(), source: z.string() }),
  notes: z.string(),
});
export type ToolView = z.infer<typeof toolViewSchema>;

export const toolsViewSchema = z.object({
  items: z.array(toolViewSchema),
  currency: z.string(),
  totals: z.object({
    needed: z.number().int(),
    owned: z.number().int(),
    toBuy: z.number().int(),
    /** Sum of priced tools you don't own. Unpriced ones are counted separately, never guessed. */
    cost: z.number(),
    unpriced: z.number().int(),
  }),
  /** A web search key is available (yours or the server's). */
  searchAvailable: z.boolean(),
  planPresent: z.boolean(),
});
export type ToolsView = z.infer<typeof toolsViewSchema>;

export const addToolSchema = z.object({ name: z.string().trim().min(2).max(160), quantity: z.number().int().min(1).max(99).default(1) }).strict();
export const updateToolSchema = z
  .object({
    owned: z.boolean().optional(),
    quantity: z.number().int().min(1).max(99).optional(),
    userUnitPrice: z.number().min(0).max(1_000_000).nullable().optional(),
    selectedOffer: z.number().int().min(0).max(9).nullable().optional(),
  })
  .strict();
export const findToolSchema = z.object({ query: z.string().trim().min(2).max(120).optional() }).strict();
