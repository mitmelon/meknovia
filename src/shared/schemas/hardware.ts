import { z } from "zod";
import { isoDateSchema } from "./common.js";

/**
 * A hardware device the user has connected to a project.
 *
 * The connection itself happens in the browser (Web Serial). The server stores
 * only what the browser reported (USB IDs, baud rate, a user label) so the
 * project remembers its hardware and the assistant can reason about it.
 */
export const hardwareDeviceSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  label: z.string(),
  transport: z.enum(["web-serial"]),
  usbVendorId: z.number().int().nullable(),
  usbProductId: z.number().int().nullable(),
  /** Deterministic description from the USB vendor ID; "likely", never certain. */
  detected: z.string(),
  /** What the user says the board is (e.g. "ESP32-DevKitC"). */
  boardName: z.string().nullable(),
  baudRate: z.number().int(),
  lastConnectedAt: isoDateSchema.nullable(),
  createdAt: isoDateSchema,
});

export type HardwareDevice = z.infer<typeof hardwareDeviceSchema>;

export const registerHardwareSchema = z
  .object({
    label: z.string().min(1).max(120),
    transport: z.literal("web-serial").default("web-serial"),
    usbVendorId: z.number().int().min(0).max(0xffff).nullable().optional(),
    usbProductId: z.number().int().min(0).max(0xffff).nullable().optional(),
    boardName: z.string().max(120).nullable().optional(),
    baudRate: z.number().int().min(300).max(4_000_000).default(115200),
  })
  .strict();

export type RegisterHardwareInput = z.infer<typeof registerHardwareSchema>;

export const updateHardwareSchema = z
  .object({
    label: z.string().min(1).max(120).optional(),
    boardName: z.string().max(120).nullable().optional(),
    baudRate: z.number().int().min(300).max(4_000_000).optional(),
    connected: z.literal(true).optional(),
  })
  .strict();

export type UpdateHardwareInput = z.infer<typeof updateHardwareSchema>;
