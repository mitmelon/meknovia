import { z } from "zod";
import { FLASH_PROTOCOLS } from "../flash-targets.js";
import { PROCUREMENT_PROVENANCE } from "../constants.js";
import { isoDateSchema } from "./common.js";
import { buildPlanSchema } from "./build.js";
import { reviewSchema } from "./exchange.js";
import { flowChartSchema, isFlowPath } from "./flow.js";
import { MODULES_PATH, MODULES_PROPOSAL_PATH, moduleModelSchema } from "./modules.js";

/**
 * Project files: the editable "source tree" of a project (spec, price list,
 * circuit, 3D assembly, firmware…). Text files live in MongoDB with full
 * revision history; binary uploads stay in storage as assets.
 */

export const PROJECT_FILE_KINDS = ["spec", "doc", "bom", "circuit", "assembly", "firmware", "config", "other"] as const;
export type ProjectFileKind = (typeof PROJECT_FILE_KINDS)[number];

/** Who wrote the current revision. */
export const FILE_ORIGINS = ["user", "agent", "template", "forked", "imported"] as const;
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

/** Currency of a line's effective price: the selected offer's, else the list's (owned and your own price). */
export function priceCurrency(item: PriceListItem, listCurrency: string): string {
  if (item.owned || item.userUnitPrice != null) return listCurrency;
  const o = item.selectedOffer != null ? item.offers[item.selectedOffer] : undefined;
  return o?.unitPrice != null ? o.currency.toUpperCase() : listCurrency;
}

/**
 * Totals in the list's currency. Lines priced in another currency are left out and
 * listed in `otherCurrency`: MEKNOVIA has no exchange-rate source and won't guess one.
 */
export function priceListTotals(list: PriceList) {
  let total = 0;
  let unpriced = 0;
  const otherCurrency: { name: string; currency: string }[] = [];
  const byCategory: Record<string, number> = { component: 0, tool: 0, material: 0 };
  const listCurrency = list.currency.toUpperCase();
  for (const it of list.items) {
    const { unit } = effectivePrice(it);
    if (unit == null) {
      unpriced++;
      continue;
    }
    const cur = priceCurrency(it, listCurrency);
    if (cur !== listCurrency) {
      otherCurrency.push({ name: it.name, currency: cur });
      continue;
    }
    const line = unit * it.quantity;
    total += line;
    byCategory[it.category] = (byCategory[it.category] ?? 0) + line;
  }
  return { total: Math.round(total * 100) / 100, unpriced, otherCurrency, byCategory };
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

/** One geometric primitive of a part (mm). Enough to describe boards, chips, tubes, relays, knobs, cases… */
export const partShapeSchema = z.object({
  kind: z.enum(["box", "cylinder", "sphere", "cone", "torus"]),
  /** box: [w, h, d]; cylinder/cone: [radius, height, radiusTop?]; sphere: [radius]; torus: [radius, tube]. */
  dims: z.array(z.number().positive().max(2000)).min(1).max(3),
  position: vec3.default([0, 0, 0]),
  rotation: vec3.default([0, 0, 0]),
  color: z.string().max(20).default("#8a94a6"),
  /** 0 = matte plastic, 1 = metal. */
  metalness: z.number().min(0).max(1).default(0.1),
  opacity: z.number().min(0.05).max(1).default(1),
  /** Optional label for inspection ("pin 1", "heatsink"). */
  label: z.string().max(60).default(""),
});
export type PartShape = z.infer<typeof partShapeSchema>;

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
        /**
         * Optional shortcut to a built-in parametric model. Any part, old or
         * new, can instead be described by `shapes` (from its datasheet or
         * measurements), which take precedence when present.
         */
        model: z.string().min(1).max(40).nullable().default(null),
        label: z.string().max(80),
        position: vec3.default([0, 0, 0]),
        rotation: vec3.default([0, 0, 0]),
        color: z.string().max(20).optional(),
        params: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
        /** Overall size in mm [width, height, depth]: rendered as a labelled box if nothing else is known. */
        size: vec3.nullable().default(null),
        /** Geometry from primitives, positioned relative to the part origin (mm, degrees). */
        shapes: z.array(partShapeSchema).max(60).default([]),
        /** Where the dimensions came from: "datasheet", "measured", "estimated". */
        dimensionsSource: z.enum(["datasheet", "measured", "estimated"]).default("estimated"),
      }),
    )
    .max(120),
});
export type Assembly = z.infer<typeof assemblySchema>;

// ---------------------------------------------------------------------------
// Firmware build configuration (firmware/build.json)
//
// MEKNOVIA doesn't keep a list of supported boards. The hardware is whatever
// the project uses, often old or obscure. The agent (or the user) identifies
// it from the brief, photos and datasheets and picks one of the real
// toolchains MEKNOVIA can run, configured for that hardware.
// ---------------------------------------------------------------------------

/** No whitespace or control characters; used for values passed to toolchains as argv. */
const token = (max: number) => z.string().min(1).max(max).regex(/^[^\s\0-\x1f'"`$\\;|&<>]+$/, "No spaces or shell characters");

export const TOOLCHAIN_KINDS = ["arduino-cli", "platformio", "native", "none"] as const;
export type ToolchainKind = (typeof TOOLCHAIN_KINDS)[number];

export const TOOLCHAIN_LABELS: Record<ToolchainKind, string> = {
  "arduino-cli": "Arduino CLI (any board-manager core)",
  platformio: "PlatformIO (any registry platform)",
  native: "Native cross-toolchain (SDCC, cc65, gputils, avr-gcc, arm-none-eabi, …)",
  none: "No automated build",
};

const arduinoToolchain = z.object({
  kind: z.literal("arduino-cli"),
  /** Core to install, e.g. "esp32:esp32", "MiniCore:avr", "arduino:avr". */
  platform: z.string().regex(/^[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+$/, "Core like vendor:arch"),
  platformVersion: z.string().regex(/^[0-9A-Za-z.+-]+$/).max(40).nullable().default(null),
  /** Fully qualified board name, with options if needed: "MiniCore:avr:8:clock=8MHz_internal". */
  fqbn: z.string().regex(/^[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+(:[A-Za-z0-9_.=,-]+)?$/, "FQBN like vendor:arch:board[:options]"),
  /** Third-party board-manager index URLs (https only). */
  boardManagerUrls: z.array(z.string().url().max(400).refine((u) => u.startsWith("https://"), "https only")).max(5).default([]),
  /** Library names, optionally with @version: "Adafruit SSD1306@2.5.13". */
  libraries: z.array(z.string().min(1).max(100).regex(/^[A-Za-z0-9 _.+-]+(@[0-9A-Za-z.+-]+)?$/)).max(30).default([]),
});

const platformioToolchain = z.object({
  kind: z.literal("platformio"),
  /** Registry platform, optionally pinned: "intelmcs51", "ststm8@2.1.0". URLs are not allowed. */
  platform: z.string().regex(/^[a-z0-9_-]+(@[0-9A-Za-z.^~=<>+-]+)?$/, "Registry platform name, no URLs"),
  board: token(80),
  framework: token(60).nullable().default(null),
  /** Registry libraries: "bblanchon/ArduinoJson@^7.4.0". URLs are not allowed. */
  libDeps: z.array(z.string().max(120).regex(/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_. -]+)?(@[0-9A-Za-z.^~=<>+-]+)?$/, "owner/name@version, no URLs")).max(30).default([]),
  buildFlags: z.array(token(120)).max(30).default([]),
});

const nativeToolchain = z.object({
  kind: z.literal("native"),
  /** Each command is an argv list run in the build directory, never through a shell. */
  commands: z.array(z.array(z.string().min(1).max(300).regex(/^[^\0\n\r]+$/)).min(1).max(60)).min(1).max(20),
  /** Files the build produces, relative to the build directory, e.g. "main.ihx". */
  artifacts: z.array(filePathSchema).min(1).max(5),
}).refine((t) => t.commands.every((c) => /^[A-Za-z0-9_.+-]+$/.test(c[0]!)), "The program must be a tool name, not a path");

const noToolchain = z.object({
  kind: z.literal("none"),
  /** Why MEKNOVIA can't build it (proprietary IDE, discrete logic, mask ROM, …). */
  reason: z.string().min(1).max(1000),
});

export const firmwareToolchainSchema = z.union([arduinoToolchain, platformioToolchain, nativeToolchain, noToolchain]);
export type FirmwareToolchain = z.infer<typeof firmwareToolchainSchema>;

export const firmwareBuildConfigSchema = z.object({
  format: z.literal("meknovia.firmware/2"),
  hardware: z.object({
    /** What the user has, in their words or from the board marking: "Arduino Uno R3", "8052 trainer board". */
    name: z.string().min(1).max(120),
    /** Microcontroller / CPU: "ATmega328P", "AT89S52", "MOS 6502", "PIC16F84A". */
    mcu: z.string().min(1).max(80),
    architecture: z.string().max(80).default(""),
    clockHz: z.number().positive().nullable().default(null),
    /** How it was identified and how sure that is ("from the chip marking in photo 2"). */
    identification: z.string().max(1000).default(""),
  }),
  /** Directory with the source files, e.g. firmware/main. */
  sourceDir: filePathSchema,
  toolchain: firmwareToolchainSchema,
  /** How the built file gets onto this hardware. Written for this hardware, not generic. */
  flashing: z.object({
    method: z.string().max(200).default(""),
    steps: z.array(z.string().max(500)).max(20).default([]),
    /**
     * Set only when the board really has a bootloader that speaks this protocol
     * and the browser can drive it over Web Serial. null means "follow the steps".
     */
    protocol: z.enum(FLASH_PROTOCOLS).nullable().default(null),
    /** Serial speed of that bootloader (115200 for Uno/optiboot, 57600 for older Nano). */
    baudRate: z.number().int().min(1200).max(1_000_000).nullable().default(null),
  }).default({ method: "", steps: [], protocol: null, baudRate: null }),
});
export type FirmwareBuildConfig = z.infer<typeof firmwareBuildConfigSchema>;

/** Arduino requires <dir>/<dir>.ino. */
export const sketchNameOf = (cfg: FirmwareBuildConfig) => cfg.sourceDir.split("/").pop()!;

/**
 * Which emulator can run a built artifact, if any. Decided from the MCU the
 * agent identified and the artifact format, not from a board list.
 */
export function emulatorFor(mcu: string, artifactName: string | null): { engine: string; note: string } | null {
  const m = mcu.toLowerCase().replace(/[\s_-]/g, "");
  const file = artifactName?.toLowerCase() ?? "";
  if (file.endsWith(".hex") && /^atmega(328p?|168p?|88p?|48p?)/.test(m)) {
    return { engine: "avr8js", note: "Instruction-level ATmega328P-family emulation: GPIO, USART and timers. No analog or physical models." };
  }
  if (file.endsWith(".uf2") && /^rp2040/.test(m)) {
    return { engine: "rp2040js", note: "Instruction-level RP2040 (Cortex-M0+) emulation: GPIO, timers, UART and USB serial. The second core, PIO, I2C/SPI devices, ADC input and PWM output to real parts are not modelled." };
  }
  if (/\.(hex|ihx)$/.test(file) && /^(at89[a-z0-9]*|p89[a-z0-9]*|s?80(31|32|51|52)[a-z0-9]*|mcs-?51|intel80(31|32|51|52)|8051|8052|8031|8032)/.test(m)) {
    return { engine: "mcs51", note: "Instruction-level 8051/8052 emulation: all instructions, ports P0-P3, timers 0-2, UART and interrupts. Chip-specific extras (ADC, SPI, watchdog), external memory beyond 64 KB and anything wired to the pins are not modelled." };
  }
  if (/\.(bin|rom|hex|ihx)$/.test(file) && /^((mos|r|w|wdc)?65c?02|6502)/.test(m)) {
    return { engine: "mos6502", note: "Instruction-level 6502 (NMOS, documented opcodes, decimal mode) in a Ben Eater-style computer: RAM $0000-$3FFF, 6551 ACIA serial at $5000, 6522 VIA ports A/B at $6000, ROM $8000-$FFFF. VIA timers and interrupts, and other 6502 machines (C64, Apple II, NES), are not modelled." };
  }
  if (/\.(bin|rom|hex|ihx)$/.test(file) && /^(z80|z84c00|z0840|zilogz80)/.test(m)) {
    return { engine: "z80", note: "Instruction-level Z80 (all documented instructions incl. IX/IY, interrupt modes 0-2) in an RC2014-style computer: ROM $0000-$7FFF, RAM $8000-$FFFF, 68B50 ACIA serial at ports $80/$81, digital outputs at port $00. Undocumented flag bits, serial receive and other Z80 machines (ZX Spectrum, MSX, CP/M systems) are not modelled." };
  }
  return null;
}

/** Which schema validates which path. */
export const STRUCTURED_FILES: { match: (path: string) => boolean; schema: z.ZodTypeAny; kind: ProjectFileKind }[] = [
  { match: (p) => p === "bom/price-list.json", schema: priceListSchema, kind: "bom" },
  { match: (p) => p === "hardware/circuit.json", schema: circuitSchema, kind: "circuit" },
  { match: (p) => p === "cad/assembly.json", schema: assemblySchema, kind: "assembly" },
  { match: (p) => p === "firmware/build.json", schema: firmwareBuildConfigSchema, kind: "config" },
  { match: (p) => p === "build/plan.json", schema: buildPlanSchema, kind: "config" },
  { match: (p) => p === "review/feedback.json", schema: reviewSchema, kind: "config" },
  { match: isFlowPath, schema: flowChartSchema, kind: "config" },
  { match: (p) => p === MODULES_PATH || p === MODULES_PROPOSAL_PATH, schema: moduleModelSchema, kind: "config" },
];

/** Problems with a project file's content, checked against its format. Used by the API and the MCP tools. */
export type FileContentProblem = { code: "INVALID_JSON" | "INVALID_FILE_FORMAT"; message: string; details?: { path: string; message: string }[] };
export function checkFileContent(path: string, content: string): FileContentProblem | null {
  const spec = STRUCTURED_FILES.find((s) => s.match(path));
  if (!spec) return null;
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch (err) {
    return { code: "INVALID_JSON", message: `${path} is not valid JSON: ${(err as Error).message}` };
  }
  const res = spec.schema.safeParse(json);
  if (res.success) return null;
  return { code: "INVALID_FILE_FORMAT", message: `${path} doesn't match its format`, details: res.error.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message })) };
}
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
  /** Hardware and toolchain as configured when the build was queued. */
  hardware: z.string(),
  mcu: z.string(),
  toolchainKind: z.enum(TOOLCHAIN_KINDS),
  /** Human summary, e.g. "arduino-cli esp32:esp32:esp32" or "native: sdcc -mmcs51". */
  target: z.string(),
  status: z.enum(["queued", "running", "succeeded", "failed", "unavailable"]),
  /** Which build phase is running: installing the toolchain or compiling. */
  phase: z.enum(["setup", "compile"]).nullable(),
  artifactName: z.string().nullable(),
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
