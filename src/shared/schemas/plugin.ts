import { z } from "zod";

/**
 * Data-only plugins (tier 1 in docs/developers/plugins.md): JSON that adds
 * circuit parts and chip profiles. No code is ever loaded or run.
 */
export const PLUGIN_FORMAT = "meknovia.plugin/1" as const;
export const MAX_PLUGINS_PER_USER = 20;

export const pluginIdSchema = z.string().max(60).regex(/^[a-z0-9]+(\.[a-z0-9-]+)+$/, 'Use a reverse-domain style id such as "acme.sensor-pack"');

/** A documentation link. Only https, so a plugin can't point readers at javascript: or plain-http pages. */
export const docLinkSchema = z.object({ title: z.string().max(80), url: z.string().url().startsWith("https://").max(300) }).strict();

export const pluginPartSchema = z
  .object({
    type: z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}$/, "Lowercase letters, digits and dashes"),
    label: z.string().min(1).max(60),
    category: z.enum(["passive", "output", "input", "module", "power"]),
    pins: z.array(z.object({ id: z.string().min(1).max(30), name: z.string().max(40) }).strict()).min(1).max(32),
    note: z.string().max(200).optional(),
    /** Datasheets for the part (https). */
    docs: z.array(docLinkSchema).max(10).default([]),
  })
  .strict()
  .refine((p) => new Set(p.pins.map((x) => x.id)).size === p.pins.length, { message: "Pin ids must be unique" });

export const chipProfileSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,59}$/),
    name: z.string().min(1).max(80),
    pins: z
      .array(
        z.object({ n: z.number().int().min(1).max(1000), name: z.string().min(1).max(30), role: z.enum(["power", "ground", "io", "analog", "clock", "reset", "other"]), range: z.string().max(40).optional() }).strict(),
      )
      .max(1000),
    modules: z.array(z.string().max(60)).max(50).default([]),
    docs: z.array(docLinkSchema).max(20).default([]),
  })
  .strict();
export type ChipProfile = z.infer<typeof chipProfileSchema>;

export const pluginSchema = z
  .object({
    format: z.literal(PLUGIN_FORMAT),
    id: pluginIdSchema,
    name: z.string().min(1).max(80),
    version: z.string().regex(/^\d+\.\d+\.\d+$/, "Use a version like 1.0.0"),
    description: z.string().max(500).default(""),
    author: z.string().max(80).default(""),
    license: z.string().max(40).default(""),
    provides: z
      .object({ parts: z.array(pluginPartSchema).max(100).default([]), chips: z.array(chipProfileSchema).max(100).default([]) })
      .strict()
      .default({ parts: [], chips: [] }),
  })
  .strict();
export type PluginDoc = z.infer<typeof pluginSchema>;

export const installedPluginSchema = z.object({
  id: pluginIdSchema,
  enabled: z.boolean(),
  installedAt: z.string(),
  plugin: pluginSchema,
});
export type InstalledPlugin = z.infer<typeof installedPluginSchema>;

export const setPluginEnabledSchema = z.object({ enabled: z.boolean() }).strict();
