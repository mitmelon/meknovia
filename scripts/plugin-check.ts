/**
 * Check MEKNOVIA plugin files.
 *
 *   npm run plugin:check -- plugins/acme.sensor-pack.json [more.json ...]
 *
 * With no file arguments it reads a Kiro hook event from stdin and checks the
 * saved file named in it (if it is a .json under plugins/ or examples/plugins/).
 * Exit code 1 when a plugin is invalid, so it can gate commits and CI.
 */
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { checkPlugin } from "../src/shared/plugins.js";

const PLUGIN_PATH = /(^|\/)(examples\/)?plugins\/[^/]+\.json$/;

async function filesFromHookEvent(): Promise<string[]> {
  if (process.stdin.isTTY) return [];
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  const found: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string" && v.endsWith(".json")) found.push(v);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  try { walk(JSON.parse(raw)); } catch { /* not JSON: nothing to check */ }
  return found;
}

const args = process.argv.slice(2);
const files = (args.length ? args : await filesFromHookEvent()).map((f) => relative(process.cwd(), f) || f).filter((f) => args.length || PLUGIN_PATH.test(f));
let failed = 0;
for (const file of files) {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    console.error(`✗ ${file}: not readable JSON (${(e as Error).message})`);
    failed++;
    continue;
  }
  const r = checkPlugin(json);
  if (!r.ok) {
    failed++;
    console.error(`✗ ${file}: Settings → Plugins would refuse this plugin`);
    for (const e of r.errors) console.error(`    ${e.path}: ${e.message}`);
    continue;
  }
  console.log(`✓ ${file}: ${r.plugin.name} ${r.plugin.version} (${r.plugin.provides.parts.length} part(s), ${r.plugin.provides.chips.length} chip(s))`);
  for (const w of r.warnings) console.log(`  ! ${w}`);
}
process.exit(failed ? 1 : 0);
