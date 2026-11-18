---
inclusion: fileMatch
fileMatchPattern: "{plugins,examples/plugins}/**/*.json"
---

# MEKNOVIA plugin files

These files are `meknovia.plugin/1` data plugins. Settings → Plugins validates them strictly and refuses anything that doesn't match.

- Top level: `format` ("meknovia.plugin/1"), `id` (reverse-domain, e.g. `acme.sensor-pack`), `name`, `version` (semver), `description`, `author`, `license`, `provides: { parts: [], chips: [] }`. No other keys.
- A part: `type` (lowercase letters, digits and dashes, not a built-in type; check with the `list_parts` tool), `label`, `category` (passive, output, input, module, power), `pins` ([{ id, name }], unique ids), optional `note`.
- A chip: `id`, `name`, `pins` ([{ n, name, role, range? }], role is power, ground, io, analog, clock, reset or other), `modules`, `docs` ([{ title, url }] with https URLs).
- Name supply pins VCC/5V/3V3 and ground pins GND, so the circuit checks can spot an unpowered module.
- Never invent a pinout or a rating. Take them from the datasheet and link it.
- After editing, check the file with the `validate_plugin` MCP tool or `npm run plugin:check -- <file>`.
