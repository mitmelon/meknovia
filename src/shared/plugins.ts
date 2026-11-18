import { PART_CATALOG } from "./circuit.js";
import { pluginSchema, type PluginDoc } from "./schemas/plugin.js";

/**
 * Check a data plugin the way MEKNOVIA will treat it: the strict schema first,
 * then the things the schema can't see. Used by the MCP tool, the
 * `plugin:check` script (and the Kiro hook that runs it) and tests.
 */
export type PluginCheck =
  | { ok: true; plugin: PluginDoc; warnings: string[] }
  | { ok: false; errors: { path: string; message: string }[] };

export function checkPlugin(input: unknown): PluginCheck {
  const r = pluginSchema.safeParse(input);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 20).map((i) => ({ path: i.path.join(".") || "plugin", message: i.message })) };
  const p = r.data;
  const warnings: string[] = [];
  const builtIn = new Set(PART_CATALOG.map((d) => d.type));
  const seen = new Set<string>();
  for (const part of p.provides.parts) {
    if (builtIn.has(part.type)) warnings.push(`Part "${part.type}" has the same type as a built-in part, so the built-in one is used and this one is ignored. Give it its own type, e.g. "${p.id.split(".")[0]}-${part.type}".`);
    if (seen.has(part.type)) warnings.push(`Part type "${part.type}" appears twice; only the first is used.`);
    seen.add(part.type);
    const hasPower = part.pins.some((x) => /^(vcc|vin|vdd|5v|3v3|3\.3v|v\+|\+)$/i.test(x.name || x.id));
    const hasGround = part.pins.some((x) => /^(gnd|vss|ground|-)$/i.test(x.name || x.id));
    if (part.category === "module" && !part.docs.length) warnings.push(`Module "${part.label}" has no datasheet link. Add the manufacturer's datasheet (https) in "docs" so others can check the pinout.`);
    if (part.category === "module" && (!hasPower || !hasGround))
      warnings.push(`Module "${part.label}" has no pin named like a supply (VCC, 5V, 3V3) or ground (GND). The circuit checks find unpowered modules by pin name, so name them that way if the module has them.`);
  }
  const chipIds = new Set<string>();
  for (const chip of p.provides.chips) {
    if (chipIds.has(chip.id)) warnings.push(`Chip id "${chip.id}" appears twice.`);
    chipIds.add(chip.id);
    const numbers = chip.pins.map((x) => x.n);
    if (new Set(numbers).size !== numbers.length) warnings.push(`Chip "${chip.name}" lists the same pin number more than once.`);
    if (!chip.docs.length) warnings.push(`Chip "${chip.name}" has no datasheet link. Add the manufacturer's datasheet (https) so others can check the pinout.`);
  }
  if (!p.provides.parts.length && !p.provides.chips.length) warnings.push("The plugin provides nothing yet: add at least one part or chip.");
  if (!p.license) warnings.push('No license. Say how others may use it, e.g. "MIT" or "CC-BY-4.0".');
  return { ok: true, plugin: p, warnings };
}
