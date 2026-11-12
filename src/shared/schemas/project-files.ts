import { z } from "zod";
import { PROCUREMENT_PROVENANCE } from "../constants.js";
import { isoDateSchema } from "./common.js";

/**
 * Project files: the editable "source tree" of a project (spec, price list,
 * circuit, 3D assembly, firmware…). Text files live in MongoDB with full
 * revision history; binary uploads stay in storage as assets.
 */

export const PROJECT_FILE_KINDS = ["spec", "doc", "bom", "circuit", "assembly", "firmware", "config", "other"] as const;
export type ProjectFileKind = (typeof PROJECT_FILE_KINDS)[number];

/** Who wrote the current revision. */
export const FILE_ORIGINS = ["user", "agent", "template"] as const;
export type FileOrigin = (typeof FILE_ORIGINS)[number];

/** Honest status ladder: generated ≠ compiled ≠ simulated ≠ verified on hardware. */
export const FILE_VERIFICATION = ["draft", "generated", "compiled", "simulated", "user_verified"] as const;
export type FileVerification = (typeof FILE_VERIFICATION)[number];

export const MAX_FILE_BYTES = 512 * 1024;

/** Paths: relative, forward slashes, safe characters only, no traversal. */
export const filePathSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^(?!\/)(?!.*\/\/)[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/, "Use a relative path like firmware/main/main.ino")
  .refine((p) => !p.split("/").some((s) => s === "." || s === ".."), "Path may not contain . or ..");

export const projectFileSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  path: z.string(),
  kind: z.enum(PROJECT_FILE_KINDS),
  language: z.string(),
  content: z.string(),
  size: z.number().int(),
  revision: z.number().int().min(1),
  origin: z.enum(FILE_ORIGINS),
  verification: z.enum(FILE_VERIFICATION),
  sourceTaskId: z.string().nullable(),
  updatedAt: isoDateSchema,
});
export type ProjectFile = z.infer<typeof projectFileSchema>;

/** File listing entry (no content). */
export type ProjectFileEntry = Omit<ProjectFile, "content">;

export const createProjectFileSchema = z
  .object({ path: filePathSchema, content: z.string().max(MAX_FILE_BYTES).default("") })
  .strict();

export const updateProjectFileSchema = z
  .object({
    content: z.string().max(MAX_FILE_BYTES),
    /** Optimistic concurrency: reject if someone saved a newer revision. */
    baseRevision: z.number().int().min(1),
    message: z.string().max(200).optional(),
  })
  .strict();

export const renameProjectFileSchema = z.object({ path: filePathSchema }).strict();

export const fileRevisionSchema = z.object({
  revision: z.number().int(),
  origin: z.enum(FILE_ORIGINS),
  message: z.string().nullable(),
  size: z.number().int(),
  createdAt: isoDateSchema,
});
export type FileRevision = z.infer<typeof fileRevisionSchema>;

// ---------------------------------------------------------------------------
// Structured file formats (validated on save when the path matches)
// ---------------------------------------------------------------------------

export const offerSchema = z.object({
  supplier: z.string().min(1).max(80),
  sku: z.string().max(80).nullable().default(null),
  manufacturer: z.string().max(120).nullable().default(null),
  mpn: z.string().max(120).nullable().default(null),
  description: z.string().max(400).nullable().default(null),
  url: z.string().url().nullable().default(null),
  /** Price per unit at the quantity needed, in `currency`. */
  unitPrice: z.number().min(0).nullable(),
  currency: z.string().length(3),
  stock: z.number().int().min(0).nullable().default(null),
  moq: z.number().int().min(1).nullable().default(null),
  provenance: z.enum(PROCUREMENT_PROVENANCE),
  retrievedAt: isoDateSchema.nullable().default(null),
});
export type Offer = z.infer<typeof offerSchema>;

export const priceListItemSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(160),
  category: z.enum(["component", "tool", "material"]).default("component"),
  quantity: z.number().int().min(1).default(1),
  /** What to search for, e.g. "10k ohm resistor 1/4W through-hole". */
  specs: z.string().max(400).default(""),
  /** Links to the circuit / assembly part ids that use this item. */
  usedBy: z.array(z.string()).default([]),
  offers: z.array(offerSchema).max(10).default([]),
  /** Index into offers, or null for "no supplier chosen". */
  selectedOffer: z.number().int().min(0).nullable().default(null),
  /** User override; wins over any offer. */
  userUnitPrice: z.number().min(0).nullable().default(null),
  owned: z.boolean().default(false),
  notes: z.string().max(1000).default(""),
});
export type PriceListItem = z.infer<typeof priceListItemSchema>;

export const priceListSchema = z.object({
  format: z.literal("meknovia.price-list/1"),
  currency: z.string().length(3),
  items: z.array(priceListItemSchema).max(200),
  /** Last automated sourcing run, if any. */
  sourcedAt: isoDateSchema.nullable().default(null),
  sourcingNote: z.string().max(500).nullable().default(null),
});
export type PriceList = z.infer<typeof priceListSchema>;

/** Effective unit price for a line and where it came from. */
export function effectivePrice(item: PriceListItem): { unit: number | null; source: string } {
  if (item.owned) return { unit: 0, source: "owned" };
  if (item.userUnitPrice != null) return { unit: item.userUnitPrice, source: "user_entered" };
  const o = item.selectedOffer != null ? item.offers[item.selectedOffer] : undefined;
  if (o?.unitPrice != null) return { unit: o.unitPrice, source: o.provenance };
  return { unit: null, source: "unpriced" };
}

export function priceListTotals(list: PriceList) {
  let total = 0;
  let unpriced = 0;
  const byCategory: Record<string, number> = { component: 0, tool: 0, material: 0 };
  for (const it of list.items) {
    const { unit } = effectivePrice(it);
    if (unit == null) {
      unpriced++;
      continue;
    }
    const line = unit * it.quantity;
    total += line;
    byCategory[it.category] = (byCategory[it.category] ?? 0) + line;
  }
  return { total: Math.round(total * 100) / 100, unpriced, byCategory };
}

export const circuitPinSchema = z.object({ id: z.string().min(1).max(30), name: z.string().max(40) });

export const circuitSchema = z.object({
  format: z.literal("meknovia.circuit/1"),
  /** Hardware target id from the target registry (e.g. "arduino-uno"). */
  board: z.string().nullable().default(null),
  components: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        type: z.string().min(1).max(40),
        label: z.string().max(80),
        pins: z.array(circuitPinSchema).max(64),
        props: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
        position: z.object({ x: z.number(), y: z.number() }).optional(),
      }),
    )
    .max(80),
  nets: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        name: z.string().max(60),
        kind: z.enum(["power", "ground", "signal", "data"]),
        /** For signal nets driven by the MCU: which board pin, e.g. "D13". */
        mcuPin: z.string().max(10).nullable().default(null),
        connections: z.array(z.object({ component: z.string(), pin: z.string() })).min(2).max(32),
      }),
    )
    .max(120),
  notes: z.string().max(4000).default(""),
});
export type Circuit = z.infer<typeof circuitSchema>;

export const vec3 = z.tuple([z.number(), z.number(), z.number()]);

export const assemblySchema = z.object({
  format: z.literal("meknovia.assembly/1"),
  units: z.literal("mm"),
  enclosure: z
    .object({
      width: z.number().min(10).max(500),
      depth: z.number().min(10).max(500),
      height: z.number().min(5).max(300),
      wall: z.number().min(0.8).max(10).default(2),
      lidHeight: z.number().min(1).max(50).default(3),
      holes: z
        .array(
          z.object({
            face: z.enum(["front", "back", "left", "right", "top"]),
            /** Center offset from the face center, mm. */
            u: z.number(),
            v: z.number(),
            diameter: z.number().min(1).max(100),
            label: z.string().max(60).default(""),
          }),
        )
        .max(30)
        .default([]),
    })
    .nullable()
    .default(null),
  parts: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        /** Key in the client's parametric component library. */
        model: z.string().min(1).max(40),
        label: z.string().max(80),
        position: vec3.default([0, 0, 0]),
        rotation: vec3.default([0, 0, 0]),
        color: z.string().max(20).optional(),
        params: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
      }),
    )
    .max(80),
});
export type Assembly = z.infer<typeof assemblySchema>;

export const firmwareBuildConfigSchema = z.object({
  format: z.literal("meknovia.firmware/1"),
  target: z.string(),
  /** Sketch directory, e.g. firmware/main (must contain <dir-name>.ino). */
  sketchDir: filePathSchema,
  libraries: z.array(z.string().max(80)).max(20).default([]),
});
export type FirmwareBuildConfig = z.infer<typeof firmwareBuildConfigSchema>;

/** Which schema validates which path. */
export const STRUCTURED_FILES: { match: (path: string) => boolean; schema: z.ZodTypeAny; kind: ProjectFileKind }[] = [
  { match: (p) => p === "bom/price-list.json", schema: priceListSchema, kind: "bom" },
  { match: (p) => p === "hardware/circuit.json", schema: circuitSchema, kind: "circuit" },
  { match: (p) => p === "cad/assembly.json", schema: assemblySchema, kind: "assembly" },
  { match: (p) => p === "firmware/build.json", schema: firmwareBuildConfigSchema, kind: "config" },
];

export function kindForPath(path: string): ProjectFileKind {
  const structured = STRUCTURED_FILES.find((s) => s.match(path));
  if (structured) return structured.kind;
  if (path === "README.md" || path.startsWith("spec/")) return "spec";
  if (path.startsWith("firmware/")) return "firmware";
  if (path.startsWith("docs/")) return "doc";
  return "other";
}

export function languageForPath(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const map: Record<string, string> = {
    md: "markdown", json: "json", ino: "cpp", cpp: "cpp", cc: "cpp", c: "c", h: "cpp", hpp: "cpp",
    py: "python", rs: "rust", js: "javascript", ts: "typescript", yaml: "yaml", yml: "yaml",
    ini: "ini", toml: "ini", sh: "shell", csv: "plaintext", txt: "plaintext",
  };
  return map[ext] ?? "plaintext";
}

// ---------------------------------------------------------------------------
// Firmware builds
// ---------------------------------------------------------------------------

export const firmwareBuildSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  target: z.string(),
  fqbn: z.string(),
  status: z.enum(["queued", "running", "succeeded", "failed", "unavailable"]),
  /** Revisions of the source files that were compiled. */
  sources: z.array(z.object({ path: z.string(), revision: z.number().int() })),
  toolchain: z.string().nullable(),
  log: z.string(),
  sizes: z.object({ flash: z.number().nullable(), ram: z.number().nullable() }).nullable(),
  artifactAssetId: z.string().nullable(),
  durationMs: z.number().nullable(),
  createdAt: isoDateSchema,
  finishedAt: isoDateSchema.nullable(),
});
export type FirmwareBuild = z.infer<typeof firmwareBuildSchema>;
