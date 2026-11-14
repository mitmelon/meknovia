import { z } from "zod";

/**
 * Hardware explorer: a board split into functional modules, each with a plain
 * explanation, a hint for what to check, and where the module's evidence came from.
 *
 * `evidence` says how a claim is known:
 *   read      text on the board or in a document (part numbers, markings)
 *   photo     judged from how the photo looks
 *   assumed   general knowledge about this kind of board; not checked
 *   measured  the user (or a connected device) measured it
 * An agent can never claim "measured".
 */
export const MODULES_FORMAT = "meknovia.modules/1" as const;
export const MODULES_PATH = "hardware/modules.json";
export const MODULES_PROPOSAL_PATH = "hardware/modules.proposal.json";

export const MODULE_EVIDENCE = ["read", "photo", "assumed", "measured"] as const;
export const MODULE_ROLES = ["power", "processing", "memory", "input", "output", "communication", "sensing", "interface", "other"] as const;
export const MODULE_STATUSES = ["unknown", "ok", "suspect", "failed"] as const;
export type ModuleEvidence = (typeof MODULE_EVIDENCE)[number];

const frac = z.number().min(0).max(1);
export const moduleRegionSchema = z
  .object({ asset: z.string().max(40), x: frac, y: frac, w: z.number().gt(0).max(1), h: z.number().gt(0).max(1) })
  .strict()
  .refine((r) => r.x + r.w <= 1.001 && r.y + r.h <= 1.001, { message: "The region must stay inside the photo" });

export const hardwareModuleSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,29}$/, "Lowercase letters, digits and dashes"),
    name: z.string().min(1).max(60),
    role: z.enum(MODULE_ROLES),
    explanation: z.string().max(600).default(""),
    /** What a beginner could look at or check on this module. */
    hint: z.string().max(400).default(""),
    parts: z.array(z.string().max(60)).max(12).default([]),
    region: moduleRegionSchema.optional(),
    evidence: z.enum(MODULE_EVIDENCE),
    status: z.enum(MODULE_STATUSES).default("unknown"),
    notes: z.string().max(600).default(""),
  })
  .strict();
export type HardwareModule = z.infer<typeof hardwareModuleSchema>;

export const moduleFactSchema = z.object({ label: z.string().min(1).max(40), value: z.string().min(1).max(200), evidence: z.enum(MODULE_EVIDENCE) }).strict();

export const moduleModelSchema = z
  .object({
    format: z.literal(MODULES_FORMAT),
    board: z.string().max(80).default(""),
    source: z.enum(["user", "agent"]),
    modules: z.array(hardwareModuleSchema).max(40),
    connections: z.array(z.object({ from: z.string(), to: z.string(), signal: z.string().max(60).default("") }).strict()).max(120).default([]),
    /** CPU, memory, clock, supply voltage and similar, each with its evidence. */
    facts: z.array(moduleFactSchema).max(30).default([]),
  })
  .strict()
  .superRefine((m, ctx) => {
    const ids = new Set<string>();
    for (const [i, x] of m.modules.entries()) {
      if (ids.has(x.id)) ctx.addIssue({ code: "custom", path: ["modules", i, "id"], message: `Module id "${x.id}" is used twice` });
      ids.add(x.id);
    }
    for (const [i, c] of m.connections.entries())
      if (!ids.has(c.from) || !ids.has(c.to)) ctx.addIssue({ code: "custom", path: ["connections", i], message: "A connection points to a module that does not exist" });
  });
export type ModuleModel = z.infer<typeof moduleModelSchema>;

export const emptyModuleModel = (board = ""): ModuleModel => ({ format: MODULES_FORMAT, board, source: "user", modules: [], connections: [], facts: [] });

/** What the user may ask the agent to analyse. */
export const analyzeBoardSchema = z
  .object({ assetIds: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(4), instruction: z.string().max(1000).optional() })
  .strict();
export type AnalyzeBoardInput = z.infer<typeof analyzeBoardSchema>;
