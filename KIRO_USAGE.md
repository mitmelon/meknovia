# How Kiro was used to build MEKNOVIA

MEKNOVIA was built in the Kiro IDE. The repository history starts on 2026-11-12. This page describes each Kiro feature that was used, how, and what it changed. Everything it mentions is in `.kiro/` or linked from here.

## Spec-driven development

`.kiro/specs/meknovia/` holds `requirements.md`, `design.md` and `tasks.md`.

- **Requirements carry stable IDs** (`R-CIRCUIT`, `R-FLOW`, `R-EXPLORE`, `R-IMPORT`, `R-TOOLS`…). Each states what must be true and what must be refused, for example "a price is shown only if a supplier returned it" or "an agent can never claim a measurement".
- **Tasks are the build order and the honest status.** A task is ticked only after the behaviour was run. Partly built tasks say which part is missing.
- **Writing the requirement first surfaced design problems early.** Import was first imagined as "restore a project". Writing `R-IMPORT` showed this would let a ZIP claim verification it never earned, so import became "a new private project; claimed verification ignored" (TD-43). The module explorer requirement led to agent output being a *proposal* that cannot claim measurements (TD-48).

Compared with vibe coding, the spec kept a long build consistent across many sessions. When scope grew (plugins, circuit builder, flowcharts, module explorer), the new requirement was added and checked against existing ones before any code.

## Steering

`.kiro/steering/` has three always-included files, plus `plugins.md`, included by file match while a plugin file is being edited:

- `product.md`: vision and non-negotiable rules.
- `architecture.md`: layout, stack, and pitfalls that already cost time.
- `standards.md`: single app, strict TypeScript, Zod `.strict()` inputs, error envelope, auth, AI and verification rules.

Two strategies made the biggest difference:

- Recording failures as rules, for example the Fastify encapsulation and async-guard rules ("Fastify rules learned the hard way").
- Writing the honesty rules as hard constraints ("never fabricate prices, citations, datasheets or test results"; "say what was not verified").

The agent applied both without reminders, which is why every unavailable integration shows an honest state and the status file lists unverified items.

## Agent hooks

`.kiro/hooks/`:

| Hook | Trigger | Automates |
| --- | --- | --- |
| `no-secrets-in-commits` | PreToolUse (shell) | Runs `scripts/hooks/no-secrets.mjs`, which scans staged changes for API-key patterns and blocks the command with exit code 2. Tested against a staged fake key. |
| `typecheck-after-task` | PostTaskExec | Type-checks after each spec task so a task never leaves the tree broken. |
| `honest-status-on-stop` | Stop | Has the agent update the status docs and state what it did not verify. |
| `schema-change-checklist` | PostFileSave on `src/shared/schemas/*.ts` | Reminds the agent that schemas are the client/server contract, so tests, docs and both sides get updated. |

Observed inside a Kiro session:

- **no-secrets-in-commits** blocked a real `git commit` of a staged file containing a fake AWS-style key. Kiro reported "Blocked: staged changes look like they contain secrets" and the commit did not run.
- **honest-status-on-stop** fired at the end of every agent turn, and its reminder made the agent correct out-of-date status lines.
- **typecheck-after-task** only fires when a spec task is run from the task list. **schema-change-checklist** only fires when a schema file is saved in the editor. Neither has been observed yet.

## MCP

MEKNOVIA ships its own MCP server (`npm run mcp`, `src/server/mcp/index.ts`). It exposes the app's engineering checks to agents:

- `validate_project_file`
- `check_circuit`
- `wiring_steps`
- `compile_flowcharts`
- `hardware_support`
- `list_parts`
- `validate_plugin`

The server calls the same shared functions the app runs, so an agent checks its work with the product's rules instead of re-implementing them. `.kiro/settings/mcp.json` registers it for this workspace. In the Kiro IDE the seven tools load as `meknovia::*`, and calling `check_circuit` returned the app's own LED series-resistor warning. Without it, an agent writing a circuit or flowchart file could only find out it was invalid when a save was rejected. With it, the agent validates and fixes the file before saving. See [docs/developers/mcp.md](docs/developers/mcp.md).

## Custom agents

`.kiro/agents/` defines three agents that use the MCP server:

- **hardware-reviewer** is read-only: writes and shell are denied by its permission rules. It validates a project's structured files, runs the wiring checks, produces beginner wiring steps and reports hazards. It is not allowed to call a design safe or working.
In a Kiro session the hardware-reviewer was given a circuit file. It validated the file, ran the wiring check, listed the wiring steps, refused to invent a resistor value without a datasheet, and edited nothing.

- **plugin-author** writes MEKNOVIA plugins from a datasheet. It may only write under `plugins/`. It validates each file with `validate_plugin`, proves each new part in a test circuit with `check_circuit` and `wiring_steps`, and must ask rather than invent pins or ratings. Tested in a Kiro session:
  - Given a BME280 breakout's pinout and datasheet link, it kept the board's exact pins, invented no ratings, and wired a test circuit that passed the checks.
  - On a second run it saved `plugins/demo.ky012-pack.json`, which `npm run plugin:check` accepted.
  - The first run exposed two real problems, both fixed: the agent's own permission rules blocked it from writing anywhere, and the plugin format had no place for a part's datasheet link.

- **meknovia-developer** builds MEKNOVIA under the steering docs. File writes are limited to source, tests and docs; `.env` and the lockfile are denied. The shell is limited to the project's own checks, and `git push` is denied. Its prompt requires it to validate engineering files through the MCP tools.

## Kiro power

`powers/meknovia-hardware/` (not yet installed through the Powers panel) packages the MCP server with two skills, `review-hardware-project` and `author-plugin`, (`plugin.json`, `mcp.json`, `skills/`). Builders can use MEKNOVIA's checks in their own Kiro workspaces without opening the app. See the install steps in [docs/developers/mcp.md](docs/developers/mcp.md).

## Property-based testing

`fast-check` properties guard the requirements where one example isn't enough:

- **Uploaders** (`tests/unit/flashers.test.ts`): Intel HEX round trips; MD5 matches Node's crypto; the STK500v2, AVR109 and STM32 uploaders write arbitrary programs to simulated boards and never report success unless read-back matches; oversized programs are refused.
- **Prices** (same file): text extraction never invents a price. It returns exactly one currency amount or nothing.
- **Circuit editing** (`tests/unit/circuit.test.ts`): any random sequence of add, wire, unwire and delete keeps the document valid. Every net has two or more pins, a pin is in at most one net, there are no dangling references, and `connect` is symmetric and idempotent.
- **Flowcharts** (`tests/unit/flow.test.ts`): any printable text survives C-string escaping and can't break out of its string; random valid charts always compile; the block-by-block stepper does the same thing on every loop pass. Generated sketches are also compiled with `g++ -fsyntax-only`.
- **Device logs** (`tests/unit/diagnostics.test.ts`): for any log, every finding quotes lines that really are in the log, and only names modules that exist on the board.
- **Emulators** (`tests/unit/mos6502.test.ts`, `tests/unit/z80.test.ts`): exhaustive checks rather than samples. Every 8-bit add and subtract (with and without carry) is compared with plain arithmetic, for every result and flag. Real toolchain output runs on top: a ca65/ld65 ROM on the 6502 and an SDCC-compiled C program on the Z80.

**What the tests caught.** None of the property tests has failed on shipped code yet; their value is the guarantee (for example, "an uploader never reports success unless read-back matches"). Example tests written alongside them found three real bugs:

- a stateful `/g` regular expression reused with `.test()` in the device-log analyser;
- the Mouser client reading a stock of `"0"` as "unknown" instead of "out of stock";
- a series-resistor rule that counted a resistor with both ends on the LED's wire as "in series".

All three are fixed and covered by tests.

## Kiro IDE features used day to day

- **Autopilot** for multi-file changes, with every change typechecked and tested before it was committed.
- **Sub-agents** for questions about Kiro's own configuration formats (agents, MCP, powers).
- **Conversation summaries** to carry context across a long build.

Only the Kiro IDE was used. Kiro CLI, Web and Crew were not.
