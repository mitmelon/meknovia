# Plugins

{% hint style="info" %}
**What exists today.** Only the first tier, **data plugins**, is built: a JSON file that adds **circuit parts** and **chip profiles**. Install one in **Settings → Plugins**; its parts appear in the circuit builder labelled with the plugin's name. No code from a plugin is ever loaded or run. Suppliers, search providers, AI providers, emulators, flash protocols, toolchains, agent tools and panels (tiers 2 and 3) are **designed below but not built**.
{% endhint %}

### Try it

An example is in the repository: `examples/plugins/acme.sensor-pack.json`. Install it in Settings → Plugins, then open a circuit and pick "Soil moisture probe (Acme sensor pack)" in the part list. The format (`meknovia.plugin/1`) is validated strictly: unknown keys, duplicate pin ids, non-HTTPS links and any `entry` or script field are refused. Each user installs their own plugins (at most 20) and can switch them off.

## Write a plugin with Kiro

The quickest way to write a plugin is to let Kiro do the typing while MEKNOVIA's own rules check it:

1. Open this repository in Kiro. Its MCP server, agents and steering load with the workspace.
2. Pick the **plugin-author** agent and give it the part's datasheet (or its pin table and the datasheet link).
3. The agent writes `plugins/<id>.json`, checks it with the `validate_plugin` tool (the same check Settings → Plugins runs on install), wires each new part to an Arduino Uno in a test circuit, and runs `check_circuit` and `wiring_steps` on it. It never invents pins or ratings: if the datasheet doesn't say, it asks.
4. Install the file in MEKNOVIA from **Settings → Plugins**.

The pieces, so you can use them without the agent:

- `npm run plugin:check -- plugins/<file>.json` validates a file from the terminal. It exits with 1 if Settings → Plugins would refuse the file. Warnings cover what the schema can't catch: types that clash with built-in parts, modules with no supply or ground pin, parts and chips with no datasheet link, and a missing license.
- The `validate_plugin` MCP tool runs the same check for any agent.
- `.kiro/steering/plugins.md` is included automatically while you edit a plugin file in Kiro.
- The **author-plugin** skill in the Kiro power (`powers/meknovia-hardware`) brings the same workflow to other workspaces.

## Why plugins

MEKNOVIA shouldn't be a fixed set of features. Hardware is endless: new chips, new bootloaders, old machines nobody remembers, regional parts suppliers, school curricula, repair manuals. No single team can cover that. A plugin system lets anyone add what's missing and lets everyone use it.

Goals:

- **A developer can add a capability without forking the app**, and share it.
- **A user can turn a plugin on** and have it show up where it belongs: another supplier in the parts list, another chip the agent can identify, another emulator, a new panel.
- **Safe by default.** A plugin is third-party code. It must not be able to read your keys, your private projects or your files unless you said so.
- **Stable.** A plugin written today keeps working when MEKNOVIA changes inside.

## What a plugin can add (extension points)

| Extension point | Provides | Where it appears | Needs code? |
|---|---|---|---|
| **Supplier** | `search(query) → real listings` for another parts shop | parts prices, alternatives, tools | server |
| **Web search provider** | `search(objective) → sources` (for example Parallel, Brave, Tavily) | research, tool and part lookup | server |
| **AI provider** | an `AiAdapter` with its capabilities | everything AI | server |
| **Chip profile** | a chip's identity, pins, memory map, registers, modules, flash target, bootloader notes | hardware identification, the module explorer, upload checks | data only |
| **Module library** | descriptions and diagrams of common circuit blocks (power regulator, H-bridge, LED driver, 555 timer…) | the module explorer and the circuit builder | data only |
| **Part models and symbols** | 3D parts and schematic symbols | the circuit builder and the 3D view | data only |
| **Templates and lessons** | starter projects, lesson packs, build plans | New project, educators | data only |
| **Flash protocol** | an uploader for a bootloader MEKNOVIA doesn't know | Firmware → Upload | browser |
| **Emulator** | an `Engine` for another chip | Simulation | browser |
| **Toolchain recipe** | a Docker image and the commands to build for a platform | Firmware builds | server |
| **Agent tool** | a function the agent may call (read a device, query a database, run a calculation), with declared inputs | assistant, hardware explorer | server |
| **Panel** | a new view in the workspace sidebar | project workspace | browser (sandboxed) |

## The plugin package

A plugin is a folder or zip with a manifest:

```json
{
  "id": "acme.lcsc-supplier",
  "name": "LCSC supplier",
  "version": "1.2.0",
  "engines": { "meknovia": "^1.0.0", "pluginApi": "^1" },
  "description": "Search LCSC for in-stock listings.",
  "author": "Acme",
  "license": "MIT",
  "provides": [{ "type": "supplier", "id": "lcsc", "entry": "server/supplier.js" }],
  "permissions": {
    "network": ["wmsc.lcsc.com"],
    "settings": [{ "key": "apiKey", "label": "LCSC API key", "secret": true }]
  }
}
```

- **`provides`** lists extension points and their entry files.
- **`permissions`** is everything the plugin may do. Nothing outside it is available. Network access is **per host**. Secrets are declared as settings and are stored encrypted per user; the plugin receives only its own.
- **`engines`** pins compatible versions of MEKNOVIA and of the **plugin API**, a small, versioned, documented interface (`@meknovia/plugin-api`) that is the only thing a plugin may import.

## The three kinds, from safest

1. **Data plugins.** JSON, Markdown and 3D data only. No code runs. They are validated against the same Zod schemas the app uses (a chip profile, a module definition, a template). Safe for any user to enable.
2. **Browser plugins.** Emulators, flash protocols and panels run **in a sandbox**: an isolated Web Worker or a sandboxed `iframe` with its own CSP and no access to the page, the session or the network except through a message interface that applies the manifest's permissions. A flash protocol gets only the serial port the user just chose.
3. **Server plugins.** Suppliers, search, AI providers, toolchains and agent tools run in a **separate restricted process** (not inside the API process), with network limited to declared hosts, no filesystem access beyond a scratch folder, resource limits and a timeout. **Only an administrator can install these.**

Every plugin result is **treated as data**: validated against the shared schemas, labelled with where it came from (*provenance*), and never allowed to change a project without the same validation and confirmation as AI output. A supplier plugin that returns a price without a listing is rejected, exactly as for built-in suppliers.

## How a user sees it

- **Settings → Plugins** lists installed plugins, what each provides, the permissions it asked for, and their per-user settings (keys). Users can turn data and browser plugins on or off for themselves.
- Anything a plugin adds is **labelled with its source** ("from LCSC supplier by Acme"), so it's never confused with built-in behaviour.
- Plugins that aren't configured behave like built-in integrations that aren't configured: an honest *unavailable* state.

## Writing one (the intended shape)

```ts
// server/supplier.ts
import type { SupplierPlugin } from "@meknovia/plugin-api";

export default {
  id: "lcsc",
  async search(query, ctx) {
    const key = ctx.settings.apiKey;                 // only this plugin's own secret
    const res = await ctx.fetch(`https://wmsc.lcsc.com/…?q=${encodeURIComponent(query)}`, { headers: { Authorization: key } });
    return (await res.json()).items.map((i) => ({
      supplier: "LCSC", sku: i.code, mpn: i.mpn, unitPrice: i.price, currency: "USD",
      stock: i.stock, url: i.url,
    }));                                             // real listings only; the host adds provenance and the retrieval time
  },
} satisfies SupplierPlugin;
```

A chip profile is just data:

```json
{
  "type": "chip",
  "id": "acme.hv-timer-9",
  "name": "HV Timer 9",
  "pins": [{ "n": 1, "name": "GND", "role": "ground" }, { "n": 8, "name": "VCC", "role": "power", "range": "4.5–16 V" }],
  "modules": ["oscillator", "comparator-pair", "output-stage"],
  "docs": [{ "title": "Datasheet", "url": "https://…" }]
}
```

## How what we're building now fits

| Today's code | Becomes |
|---|---|
| `procurement/mouser.ts` | the first **supplier** plugin |
| Parallel / web search (planned) | the first **search provider** plugin |
| `ai/providers/*` | **AI provider** plugins |
| `flash-targets.ts` and the uploaders | built-in **flash protocol** and **chip profile** plugins |
| avr8js, rp2040js and the 8051 core | built-in **emulator** plugins |
| Docker recipes for Arduino CLI, PlatformIO, native | **toolchain recipe** plugins |
| 3D part library, templates | **part model** and **template** data plugins |

So the order of work is: first make each of these a clean, schema-validated interface in the core; then load the built-in ones through the same interface; then open it to third parties. See the [roadmap](../reference/roadmap.md).

## Open questions

- A **registry** for finding plugins, signing, and review.
- A policy for **paid plugins** and licences.
- How to **test** a plugin: a harness and a conformance suite per extension point.
- **Server isolation**: containers versus V8 isolates.
