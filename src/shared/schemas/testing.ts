import { z } from "zod";
import { TEST_OUTCOMES, DATA_PROVENANCE } from "../constants.js";
import { isoDateSchema } from "./common.js";

/** A test plan item. */
export const testPlanSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  procedure: z.string(),
  expectedResult: z.string(),
  relatedRevision: z.number().int().min(1).nullable(),
  category: z
    .enum([
      "power_on",
      "voltage",
      "continuity",
      "sensor",
      "communication",
      "motor",
      "firmware",
      "mechanical",
      "performance",
      "other",
    ])
    .default("other"),
  provenance: z.enum(DATA_PROVENANCE).default("generated"),
});

export type TestPlan = z.infer<typeof testPlanSchema>;

/** A recorded test result. */
export const testResultSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  testId: z.string().nullable(),
  testName: z.string(),
  procedure: z.string().nullable(),
  expectedResult: z.string().nullable(),
  actualResult: z.string(),
  outcome: z.enum(TEST_OUTCOMES).default("pending"),
  measurements: z
    .array(
      z.object({
        name: z.string(),
        value: z.string(),
        unit: z.string().optional(),
      }),
    )
    .default([]),
  userNotes: z.string().nullable(),
  evidenceAssets: z.array(z.string()).default([]),
  relatedRevision: z.number().int().min(1).nullable(),
  /** manual = performed on real hardware by the user; simulation = emulator run. */
  source: z.enum(["manual", "simulation"]),
  performedAt: isoDateSchema,
  createdBy: z.string(),
});

export type TestResult = z.infer<typeof testResultSchema>;

/** Record a test result. */
export const recordTestResultSchema = z
  .object({
    testId: z.string().optional(),
    testName: z.string().min(1).max(200),
    procedure: z.string().optional(),
    expectedResult: z.string().optional(),
    actualResult: z.string().min(1),
    outcome: z.enum(TEST_OUTCOMES),
    measurements: z
      .array(
        z.object({
          name: z.string(),
          value: z.string(),
          unit: z.string().optional(),
        }),
      )
      .optional(),
    userNotes: z.string().optional(),
    relatedRevision: z.number().int().min(1).optional(),
    evidenceAssets: z.array(z.string()).max(10).optional(),
    source: z.enum(["manual", "simulation"]).default("manual"),
  })
  .strict();

export type RecordTestResultInput = z.infer<typeof recordTestResultSchema>;

/** A troubleshooting issue. */
export const troubleshootingIssueSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  stage: z.string(),
  description: z.string(),
  reportedAt: isoDateSchema,
  possibleCauses: z.array(z.string()).default([]),
  diagnosticChecks: z
    .array(
      z.object({
        id: z.string(),
        description: z.string(),
        how: z.string().default(""),
        safety: z.string().nullable().default(null),
        result: z.string().nullable(),
      }),
    )
    .default([]),
  status: z.enum(["open", "diagnosing", "resolved", "unresolved"]).default("open"),
  resolution: z.string().nullable(),
  createdBy: z.string(),
  /** What the device printed, captured read-only from its serial port when the problem was reported. */
  deviceLog: z.string().nullable().default(null),
  /** Known failure messages found in the log, each quoting its lines (see analyzeDeviceLog). */
  logFindings: z
    .array(z.object({ id: z.string(), title: z.string(), meaning: z.string(), check: z.string(), role: z.string(), evidence: z.array(z.string()), modules: z.array(z.string()) }))
    .default([]),
  /** Module ids (from hardware/modules.json) the diagnosis points at. Where to look, not a verdict. */
  suspectModules: z.array(z.string()).default([]),
});

export type TroubleshootingIssue = z.infer<typeof troubleshootingIssueSchema>;

/** Report a troubleshooting issue. */
export const reportIssueSchema = z
  .object({
    stage: z.string().min(1).max(200),
    description: z.string().min(1).max(10000),
    measurements: z
      .array(
        z.object({
          name: z.string(),
          value: z.string(),
        }),
      )
      .optional(),
    compilerOutput: z.string().optional(),
    deviceLog: z.string().max(20_000).optional(),
  })
  .strict();

export type ReportIssueInput = z.infer<typeof reportIssueSchema>;

export const recordCheckResultSchema = z.object({ result: z.string().min(1).max(2000) }).strict();
export const updateIssueSchema = z
  .object({ status: z.enum(["open", "diagnosing", "resolved", "unresolved"]), resolution: z.string().max(4000).nullable().optional() })
  .strict();
