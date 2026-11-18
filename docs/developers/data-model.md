# Data and file formats

The canonical definitions are the Zod schemas in `src/shared/schemas/`. This page summarises them.

## Project files at a glance

| Path | Format id | Schema |
|---|---|---|
| `bom/price-list.json` | `meknovia.price-list/1` | `priceListSchema` |
| `hardware/circuit.json` | `meknovia.circuit/1` | `circuitSchema` |
| `cad/assembly.json` | `meknovia.assembly/1` | `assemblySchema` |
| `firmware/build.json` | `meknovia.firmware/2` | `firmwareBuildConfigSchema` |
| `build/plan.json` | `meknovia.build-plan/1` | `buildPlanSchema` |

Anything else (`README.md`, source, `docs/…`) is plain text. A path must be relative, with no `..`.

## Price list

```json
{
  "format": "meknovia.price-list/1",
  "currency": "USD",
  "items": [
    {
      "id": "led", "name": "Red LED 5 mm", "category": "component",
      "quantity": 1, "specs": "LED red 5mm through hole",
      "usedBy": ["led1"], "owned": false, "notes": "",
      "userUnitPrice": null,
      "offers": [{
        "supplier": "Mouser", "sku": "…", "manufacturer": "…", "mpn": "…", "url": "https://…",
        "unitPrice": 0.12, "currency": "USD", "stock": 1000, "moq": 1,
        "provenance": "verified_listing", "retrievedAt": "2026-01-01T00:00:00.000Z"
      }],
      "selectedOffer": 0
    }
  ],
  "sourcedAt": null, "sourcingNote": null
}
```

- `category`: `component`, `tool` or `material`. Up to 200 items; up to 10 offers each.
- The **effective price** is, in order: `owned` (0), `userUnitPrice`, the selected offer's price, otherwise *unpriced*. `effectivePrice` and `priceListTotals` in the shared package are the one implementation both sides use.
- `provenance` is one of the procurement provenance values (for example `verified_listing`, `search_result`, `user_entered`). Offers always carry where and when they were read.

## Circuit

```json
{
  "format": "meknovia.circuit/1",
  "board": "arduino-uno",
  "components": [
    { "id": "uno", "type": "arduino-uno", "label": "Arduino Uno",
      "pins": [{ "id": "D13", "name": "D13" }], "props": {}, "position": { "x": 0, "y": 0 } }
  ],
  "nets": [
    { "id": "n1", "name": "LED drive", "kind": "signal", "mcuPin": "D13",
      "connections": [{ "component": "uno", "pin": "D13" }, { "component": "r1", "pin": "1" }] }
  ],
  "notes": ""
}
```

Rules enforced by `circuitProblems`: every connection references a declared component and one of its pins; every net has at least two connections. `kind` is `power`, `ground`, `signal` or `data`. `mcuPin` names the controller pin that drives a net, spelled the way the chip's documentation does.

## Assembly (3D)

```json
{
  "format": "meknovia.assembly/1", "units": "mm",
  "enclosure": { "width": 90, "depth": 70, "height": 32, "wall": 2, "lidHeight": 3,
                 "holes": [{ "face": "front", "u": -20, "v": 0, "diameter": 5, "label": "LED" }] },
  "parts": [{ "id": "uno", "model": "arduino-uno", "label": "Arduino Uno", "position": [0, 3, 0] }]
}
```

A part uses a library `model` or builds its own geometry from **primitives** (`box`, `cylinder`, `sphere`, `cone`, `torus`), each with dimensions, position, rotation, colour and opacity. `dimensionsSource` is `datasheet`, `measured` or `estimated`.

## Build plan

```json
{
  "format": "meknovia.build-plan/1", "notes": "",
  "stages": [{
    "id": "wire", "title": "Wire the circuit", "summary": "",
    "steps": [{
      "id": "led", "title": "Wire the LED and resistor", "kind": "wire",
      "instructions": "Markdown…", "parts": ["Red LED 5 mm"], "tools": [], "estimateMinutes": 10,
      "expectedResult": "…", "checklist": ["…"], "evidenceHint": "…",
      "safety": { "level": "caution", "note": "…", "requiresAck": false }
    }]
  }]
}
```

Step ids are lowercase letters, digits and dashes, and **keep progress across re-plans** when unchanged. `kind`: `prepare`, `solder`, `assemble`, `wire`, `program`, `test`, `safety`, `other`. `safety.level`: `none`, `caution`, `danger`. Progress is stored apart from the plan with the status `todo`, `doing`, `done`, `skipped`, `blocked`.

## `firmware/build.json`

See the [build.json reference](../reference/build-json.md).

## Records (MongoDB collections)

| Collection | Holds |
|---|---|
| `users`, `sessions`, `mfa_challenges`, `auth_tokens`, `audit_log`, `user_credentials` | accounts, sessions, two-factor, reset/confirmation tokens (hashed), security log (TTL 400 days), encrypted user keys |
| `projects`, `project_events` | the project and its timeline |
| `project_files`, `project_file_revisions` | text files and history (newest 50 revisions) |
| `project_assets` | metadata for uploads; the bytes are in storage |
| `research_reports`, `research_sources` | research |
| `firmware_builds` | builds (artifact stored, referenced by key) |
| `build_progress` | your step statuses, notes, evidence |
| `test_results`, `troubleshooting_issues` | testing records |
| `hardware_devices`, `assistant_messages` | remembered boards, the conversation |
| `ai_tasks` | every background task, with status |
| `publications`, `publication_versions`, `publication_comments`, `publication_reproductions` | the community |

## Verification levels

`proposed < simulated < built < tested < reproduced`. A project's recorded level is `project.verification.level`. A publication's level is its latest version's recorded level, raised to `reproduced` when at least one independent report says it was reproduced.

## Flowcharts (`software/charts/<name>.json`)

Format `meknovia.flow/1`. One file per module. Fields: `name` (must match the file name), `trigger` (`setup`, `loop` or `called`), `nodes` and `edges`. Node kinds: `start`, `set_pin`, `pwm`, `wait`, `read_pin`, `set_var`, `change_var`, `if`, `print`, `call`. Every parameter is validated (pins like `13`, `A0` or `LED_BUILTIN`; identifiers; integers; printable text), unknown keys are refused, and there is no raw-code block. Edges leave a node on the port `next`, or `yes`/`no` for `if`. `compileFlow` in `src/shared/flow.ts` turns all charts into one Arduino sketch.

## Module model (`hardware/modules.json`, `hardware/modules.proposal.json`)

Format `meknovia.modules/1`: `board`, `source` (`user` or `agent`), `modules` (id, name, role, explanation, hint, parts, optional `region` as fractions of a photo, `evidence` of `read`, `photo`, `assumed` or `measured`, `status`, notes), `connections` and `facts`. The agent writes only the `.proposal.json` file. Accepting it copies it to `modules.json`.

## Plugins (`meknovia.plugin/1`)

A JSON document with `id` (reverse-domain style), `name`, `version`, and `provides.parts` / `provides.chips`. Stored per user in the `user_plugins` collection. Parts and chips can both carry datasheet links (`docs: [{ title, url }]`, https only); part links show on the Components page. Unknown keys, duplicate pin ids and non-HTTPS links are refused. Check a file with `npm run plugin:check` or the `validate_plugin` MCP tool. See `examples/plugins/`.

## Circuit file

`hardware/circuit.json` is edited by the circuit builder through the pure functions in `src/shared/circuit.ts`. `checkCircuit` returns rule findings (not a simulation) and `connectionSteps` returns the wiring steps shown in the 3D view.
