# How Kiro was used to build MEKNOVIA

Written for the Kiroween 2026 write-up requirement. It lists what was used and what was not. Items marked **not used** were not used.

Everything here was built in the Kiro IDE (agent chat in Autopilot). The repository history starts on 2026-11-12, inside the submission period.

## Spec-driven development: used heavily

`.kiro/specs/meknovia/` holds `requirements.md`, `design.md` and `tasks.md` (about 650 lines).

- Requirements carry stable IDs (`R-PURPOSE`, `R-TOOLS`, `R-IMPORT`, ...). Each states what must be true and what must be refused, for example "a price is shown only if a supplier returned it".
- `tasks.md` is the build order and the honest status. Tasks are ticked only after the behaviour was run. Open tasks stay open and the app labels those features as planned.
- Compared with vibe coding: the spec kept a long build consistent. When the scope grew (plugins, circuit builder, hardware explorer, import/review) the requirement was written first, which surfaced conflicts early. Example: import was first imagined as "restore a project". Writing the requirement exposed that this would let a file claim verification it never earned, so import became "create a new private project and ignore claimed verification" (TECHNICAL_DECISIONS TD-39 to TD-41).

## Steering: used

`.kiro/steering/` has three always-included files: `product.md` (vision and non-negotiables), `architecture.md` (layout, stack, Fastify pitfalls) and `standards.md` (single app, strict TypeScript, Zod `.strict()`, errors, auth, AI, verification).

What made the biggest difference was writing down the failures that already cost time (the "Fastify rules learned the hard way" section, the shell and `NODE_ENV` gotchas) and the honesty rules ("never fabricate prices, citations, datasheets or test results"). The agent applied both without being reminded. The rule "every change needs typecheck, tests and build, and say what was not verified" is why the status files list unverified items.

## Agent hooks: used (added late)

`.kiro/hooks/`:

| Hook | Trigger | What it does |
|---|---|---|
| `no-secrets-in-commits` | PreToolUse on shell | Runs `scripts/hooks/no-secrets.mjs`, which scans staged changes for API-key patterns and blocks the command (exit 2). Run by hand against a staged fake key: it blocked. |
| `typecheck-after-task` | PostTaskExec | Runs the typechecker after each spec task. |
| `honest-status-on-stop` | Stop | Reminds the agent to update status docs and to state what it did not verify. |
| `schema-change-checklist` | PostFileSave on `src/shared/schemas/*.ts` | Reminds the agent that schemas are the client/server contract. |

Limits: hooks load when a session starts, so only the no-secrets script has been exercised directly. The other three had not been observed firing when this was written.

## Property-based testing: used, by hand

`fast-check` tests in `tests/unit/flashers.test.ts` cover Intel HEX round trips, MD5 against Node's crypto, the STK500v2, AVR109 and STM32 uploaders against fake boards for arbitrary programs, refusal of oversized programs, and price extraction from web-search text (never invents a price; one currency amount or nothing).

These were written by the agent in chat, not through a Kiro PBT-from-spec feature. They have not yet found a bug in the shipped code. Their value so far is the guarantee, for example "an uploader never reports success unless read-back matches".

## Not used

- **MCP**: not used.
- **Kiro powers**: not used.
- **Custom agents**: not used.
- **Kiro CLI, Web, Crew**: not used. Only the IDE.

## Third-party services in the product

MEKNOVIA calls AI providers, Mouser and Parallel only with keys the user supplies. None of these are Kiro features. See [PROJECT_STATUS.md](./PROJECT_STATUS.md) for what is verified.
