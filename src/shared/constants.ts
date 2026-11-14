/**
 * Meknovia shared constants.
 *
 * These constants define the controlled vocabularies used across the entire
 * platform. They are the single source of truth for status values, types,
 * experience levels and other enumerated concepts.
 */

/** The three primary project types plus the learning experiment. */
export const PROJECT_TYPES = [
  "reconstruction",
  "invention",
  "restoration",
  "experiment",
] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

/** The lifecycle status of a project. */
export const PROJECT_STATUSES = [
  "draft",
  "researching",
  "designing",
  "preparing",
  "ready_to_build",
  "building",
  "programming",
  "testing",
  "completed",
  "archived",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Who can see a project. */
export const PROJECT_VISIBILITY = ["private", "unlisted", "public"] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITY)[number];

/** User engineering experience level — influences explanations, never access. */
export const EXPERIENCE_LEVELS = [
  "beginner",
  "maker",
  "student",
  "engineer",
  "researcher",
] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

/** How confident we are in a piece of evidence. */
export const EVIDENCE_CLASSIFICATIONS = [
  "verified",
  "supported_inference",
  "engineering_proposal",
  "unknown",
] as const;
export type EvidenceClassification = (typeof EVIDENCE_CLASSIFICATIONS)[number];

/** Verification level for a project — never auto-escalated without evidence. */
export const VERIFICATION_LEVELS = [
  "proposed",
  "simulated",
  "built",
  "tested",
  "reproduced",
] as const;
export type VerificationLevel = (typeof VERIFICATION_LEVELS)[number];

/** Provenance of a piece of data — distinguishes real from generated. */
export const DATA_PROVENANCE = [
  "generated",
  "researched",
  "simulated",
  "assembled",
  "verified",
  "user_entered",
] as const;
export type DataProvenance = (typeof DATA_PROVENANCE)[number];

/** Procurement listing trust labels. */
export const PROCUREMENT_PROVENANCE = [
  "verified_listing",
  "search_result",
  "historical_price",
  "ai_estimate",
  "user_entered",
] as const;
export type ProcurementProvenance = (typeof PROCUREMENT_PROVENANCE)[number];

/** BOM item availability status. */
export const COMPONENT_AVAILABILITY = [
  "available",
  "limited",
  "unavailable",
  "unknown",
  "owned",
  "purchased",
] as const;
export type ComponentAvailability = (typeof COMPONENT_AVAILABILITY)[number];

/** Background job status. */
export const JOB_STATUSES = [
  "pending",
  "active",
  "completed",
  "failed",
  "cancelled",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** The BullMQ queues. */
export const QUEUE_NAMES = [
  "research",
  "image-analysis",
  "document-processing",
  "engineering-generation",
  "circuit-generation",
  "cad-generation",
  "bom-generation",
  "procurement-search",
  "firmware-generation",
  "firmware-build",
  "simulation",
  "test-execution",
  "troubleshooting",
  "artifact-export",
  "image-generation",
] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

/** Safety hazard categories. */
export const SAFETY_HAZARDS = [
  "mains_electricity",
  "high_voltage",
  "high_current",
  "lithium_battery",
  "laser",
  "high_temperature",
  "pressurized_system",
  "moving_machinery",
  "hazardous_chemicals",
  "medical_device",
  "automotive_safety",
  "none",
] as const;
export type SafetyHazard = (typeof SAFETY_HAZARDS)[number];
/** The hazards a person can declare (everything except the "none" placeholder). */
export const DECLARABLE_HAZARDS = [
  "mains_electricity", "high_voltage", "high_current", "lithium_battery", "laser", "high_temperature",
  "pressurized_system", "moving_machinery", "hazardous_chemicals", "medical_device", "automotive_safety",
] as const satisfies readonly SafetyHazard[];
export const SAFETY_HAZARD_LABELS: Record<Exclude<SafetyHazard, "none">, { label: string; hint: string }> = {
  mains_electricity: { label: "Mains electricity", hint: "Wall power (100–240 V AC). Can kill. Needs an isolated, fused design and an enclosure." },
  high_voltage: { label: "High voltage", hint: "Above about 50 V, or anything that stores charge: CRTs, flyback transformers, photoflash and tube supplies." },
  high_current: { label: "High current", hint: "Power supplies, motors and batteries that can melt wire or start a fire if shorted." },
  lithium_battery: { label: "Lithium battery", hint: "Li-ion and LiPo cells can burn if shorted, overcharged or damaged." },
  laser: { label: "Laser", hint: "Can permanently damage eyes, including from reflections." },
  high_temperature: { label: "High temperature", hint: "Heaters, soldering and anything that can burn skin or ignite material." },
  pressurized_system: { label: "Pressure", hint: "Compressed gas or liquid can release violently." },
  moving_machinery: { label: "Moving machinery", hint: "Motors, blades and gears that can trap or cut." },
  hazardous_chemicals: { label: "Hazardous chemicals", hint: "Acids, solvents, flux fumes, battery electrolyte." },
  medical_device: { label: "Medical device", hint: "Anything that diagnoses or treats a person. Not for real use without proper approval." },
  automotive_safety: { label: "Automotive safety", hint: "Brakes, steering, airbags and other vehicle safety systems." },
};

/** Test outcome status. */
export const TEST_OUTCOMES = ["pass", "fail", "inconclusive", "pending"] as const;
export type TestOutcome = (typeof TEST_OUTCOMES)[number];

/** Artifact verification status. */
export const ARTIFACT_VERIFICATION = [
  "draft",
  "proposed",
  "simulated",
  "verified",
  "rejected",
] as const;
export type ArtifactVerification = (typeof ARTIFACT_VERIFICATION)[number];

/** Supported AI providers. */
export const AI_PROVIDERS = ["google", "meta", "bedrock", "openai", "anthropic", "none"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  google: "Google Gemini",
  meta: "Meta Model API (Muse)",
  bedrock: "Amazon Bedrock",
  openai: "OpenAI-compatible",
  anthropic: "Anthropic",
  none: "None",
};

/**
 * AI capability flags. A provider may support a subset of these.
 * `fast` = high-volume / low-latency tasks routed to a lighter model.
 * `image_generation` = text/image in, image out.
 */
export const AI_CAPABILITIES = [
  "vision",
  "video",
  "research",
  "reasoning",
  "coding",
  "language",
  "document",
  "fast",
  "image_generation",
  /** Audio in, transcript out. */
  "speech_to_text",
  /** Text in, spoken audio out. */
  "text_to_speech",
] as const;
export type AiCapability = (typeof AI_CAPABILITIES)[number];

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

/** What the user says an uploaded file is. Independent of its file type. */
export const ASSET_CATEGORIES = [
  "photo",
  "sketch",
  "patent",
  "schematic",
  "drawing",
  "document",
  "datasheet",
  "video",
  "source_code",
  "other",
] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  photo: "Photograph",
  sketch: "Sketch",
  patent: "Patent",
  schematic: "Schematic",
  drawing: "Technical drawing",
  document: "Document",
  datasheet: "Datasheet",
  video: "Video",
  source_code: "Source code",
  other: "Other",
};

/** Detected file kind (from content inspection, not the client's MIME claim). */
export const FILE_KINDS = ["image", "svg", "pdf", "video", "text"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

/** Per-kind upload limits in bytes. */
export const UPLOAD_LIMITS: Record<FileKind, number> = {
  image: 25 * 1024 * 1024,
  svg: 5 * 1024 * 1024,
  pdf: 50 * 1024 * 1024,
  video: 500 * 1024 * 1024,
  text: 5 * 1024 * 1024,
};
export const MAX_FILES_PER_UPLOAD = 10;

/** Extensions accepted by the uploader (also used for the file picker `accept`). */
export const UPLOAD_EXTENSIONS: Record<FileKind, string[]> = {
  image: [".jpg", ".jpeg", ".png", ".webp", ".gif"],
  svg: [".svg"],
  pdf: [".pdf"],
  video: [".mp4", ".mov", ".m4v", ".webm"],
  text: [
    ".txt", ".md", ".markdown", ".csv", ".json", ".yaml", ".yml", ".toml", ".ini",
    ".c", ".h", ".cpp", ".hpp", ".cc", ".ino", ".py", ".rs", ".js", ".ts", ".tsx",
    ".jsx", ".sh", ".go", ".java", ".kicad_sch", ".net", ".cir", ".sp", ".log",
  ],
};

// ---------------------------------------------------------------------------
// Hardware
// ---------------------------------------------------------------------------

/**
 * Well-known USB vendor IDs seen on maker hardware. A vendor ID identifies the
 * USB chip maker, not the exact board, so results are always presented as
 * "likely", never as a confirmed board identity.
 */
export const USB_VENDORS: Record<number, { vendor: string; commonlyOn: string }> = {
  0x2341: { vendor: "Arduino SA", commonlyOn: "Official Arduino boards (Uno, Mega, Nano Every, …)" },
  0x2a03: { vendor: "Arduino (arduino.org)", commonlyOn: "Arduino boards" },
  0x303a: { vendor: "Espressif", commonlyOn: "ESP32-S2/S3/C3/C6 boards with native USB" },
  0x10c4: { vendor: "Silicon Labs CP210x", commonlyOn: "ESP32/ESP8266 dev boards and USB-UART adapters" },
  0x1a86: { vendor: "WCH CH340/CH9102", commonlyOn: "Arduino clones and ESP32/ESP8266 dev boards" },
  0x0403: { vendor: "FTDI", commonlyOn: "USB-UART adapters and older Arduino boards" },
  0x2e8a: { vendor: "Raspberry Pi", commonlyOn: "Raspberry Pi Pico / RP2040 / RP2350 boards" },
  0x0483: { vendor: "STMicroelectronics", commonlyOn: "STM32 boards and ST-LINK probes" },
  0x239a: { vendor: "Adafruit", commonlyOn: "Adafruit Feather/ItsyBitsy/QT Py boards" },
  0x1b4f: { vendor: "SparkFun", commonlyOn: "SparkFun Pro Micro/RedBoard" },
  0x16c0: { vendor: "Van Ooijen / PJRC", commonlyOn: "Teensy boards" },
  0x1366: { vendor: "SEGGER", commonlyOn: "J-Link debug probes" },
};

/** Describe a USB device from its vendor ID. Never claims an exact board. */
export function describeUsbDevice(usbVendorId?: number | null): string {
  if (usbVendorId == null) return "Unknown serial device";
  const v = USB_VENDORS[usbVendorId];
  const hex = `0x${usbVendorId.toString(16).padStart(4, "0")}`;
  return v ? `${v.vendor} (${hex}): likely ${v.commonlyOn}` : `Unrecognized USB vendor ${hex}`;
}

export const COMMON_BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600] as const;

/** Human-readable labels for project types. */
export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  reconstruction: "Reconstruct forgotten technology",
  invention: "Build my invention",
  restoration: "Repair a broken device",
  experiment: "Start a learning experiment",
};

/** Human-readable labels for project statuses. */
export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  draft: "Draft",
  researching: "Researching",
  designing: "Designing",
  preparing: "Preparing",
  ready_to_build: "Ready to build",
  building: "Building",
  programming: "Programming",
  testing: "Testing",
  completed: "Completed",
  archived: "Archived",
};

/** Human-readable labels for experience levels. */
export const EXPERIENCE_LEVEL_LABELS: Record<ExperienceLevel, string> = {
  beginner: "Beginner",
  maker: "Hobbyist / Maker",
  student: "Student",
  engineer: "Engineer",
  researcher: "Researcher",
};

/** Meknovia brand color palette. */
export const COLORS = {
  bgMain: "#0B0D12",
  bgWorkspace: "#10141C",
  bgSidebar: "#0D1118",
  bgPanel: "#151A24",
  bgElevated: "#1B2230",
  border: "#252D3B",
  textPrimary: "#E8EDF5",
  textSecondary: "#929CAC",
  textMuted: "#667085",
  accentPrimary: "#F59E0B",
  accentSecondary: "#F97316",
  success: "#22C55E",
  warning: "#EAB308",
  error: "#EF4444",
  information: "#3B82F6",
} as const;

/** The project explorer tree node structure (canonical section list). */
export const PROJECT_TREE_SECTIONS = [
  "overview",
  "research",
  "engineering",
  "components",
  "build",
  "software",
  "simulation",
  "testing",
  "troubleshooting",
  "documentation",
  "history",
] as const;
export type ProjectTreeSection = (typeof PROJECT_TREE_SECTIONS)[number];
