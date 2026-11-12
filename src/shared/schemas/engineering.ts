import { z } from "zod";
import { DATA_PROVENANCE } from "../constants.js";
import { isoDateSchema } from "./common.js";

/** Engineering architecture document. */
export const engineeringDesignSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  revision: z.number().int().min(1),
  systemOverview: z.string(),
  functionalRequirements: z.array(z.string()).default([]),
  subsystems: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string(),
        responsibility: z.string(),
      }),
    )
    .default([]),
  componentRelationships: z.array(z.string()).default([]),
  electrical: z.string().nullable(),
  mechanical: z.string().nullable(),
  software: z.string().nullable(),
  communication: z.string().nullable(),
  power: z.string().nullable(),
  environmental: z.string().nullable(),
  status: z.enum(["pending", "running", "completed", "failed"]).default("pending"),
  sourceTaskId: z.string().nullable(),
  createdBy: z.string(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema,
});

export type EngineeringDesign = z.infer<typeof engineeringDesignSchema>;

/** A single component in a circuit design. */
export const circuitComponentSchema = z.object({
  componentId: z.string(),
  name: z.string(),
  type: z.string(),
  manufacturer: z.string().nullable(),
  model: z.string().nullable(),
  properties: z.record(z.string(), z.unknown()).default({}),
  pins: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        type: z.string().optional(),
      }),
    )
    .default([]),
  datasheetRef: z.string().nullable(),
  confidence: z.enum(["verified", "supported_inference", "engineering_proposal", "unknown"]),
});

export type CircuitComponent = z.infer<typeof circuitComponentSchema>;

/** A connection between two pins. */
export const circuitConnectionSchema = z.object({
  from: z.object({ componentId: z.string(), pinId: z.string() }),
  to: z.object({ componentId: z.string(), pinId: z.string() }),
  label: z.string().optional(),
});

export type CircuitConnection = z.infer<typeof circuitConnectionSchema>;

/** Structured circuit design (not just an image). */
export const circuitDesignSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  revision: z.number().int().min(1),
  name: z.string(),
  components: z.array(circuitComponentSchema).default([]),
  connections: z.array(circuitConnectionSchema).default([]),
  notes: z.string().nullable(),
  provenance: z.enum(DATA_PROVENANCE).default("generated"),
  status: z.enum(["pending", "running", "completed", "failed"]).default("pending"),
  sourceTaskId: z.string().nullable(),
  createdBy: z.string(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema,
});

export type CircuitDesign = z.infer<typeof circuitDesignSchema>;

/** Mechanical design document. */
export const mechanicalDesignSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  revision: z.number().int().min(1),
  architecture: z.string(),
  dimensions: z.array(z.string()).default([]),
  parts: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string(),
        material: z.string().nullable(),
        fabrication: z.string().nullable(),
      }),
    )
    .default([]),
  assemblyRelationships: z.array(z.string()).default([]),
  constraints: z.array(z.string()).default([]),
  cadFiles: z
    .array(
      z.object({
        format: z.string(),
        storageRef: z.string(),
        available: z.boolean().default(false),
      }),
    )
    .default([]),
  status: z.enum(["pending", "running", "completed", "failed"]).default("pending"),
  sourceTaskId: z.string().nullable(),
  createdBy: z.string(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema,
});

export type MechanicalDesign = z.infer<typeof mechanicalDesignSchema>;
