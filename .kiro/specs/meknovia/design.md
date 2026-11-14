# MEKNOVIA — Technical Design

Architecture rationale lives in `TECHNICAL_DECISIONS.md`; implementation status
lives in `PROJECT_STATUS.md`. This document describes how the pieces fit.

## 1. Shape of the application

One application, one dependency root:

```
Browser ──HTTP (same origin)──▶ Fastify (src/server/app.ts)
                                  ├── /api/v1/*  modules: auth, projects, research, ai
                                  ├── static dist/client + SPA fallback (production)
                                  ├──▶ MongoDB (persistence)
                                  └──▶ Redis ──▶ BullMQ ──▶ worker process (src/server/workers)
```

In development, Vite serves `src/client` on :5173 and proxies `/api` to Fastify.
The worker is a separate OS process running the same codebase.

## 2. Request lifecycle

1. Root-level `onRequest` hook (`plugins/auth.ts`) resolves the `mek_session`
   cookie to a user and sets `req.user`.
2. Protected routes run the async `authGuard` preHandler (401 if absent).
3. The controller passes the body to a service, which validates it with shared
   Zod schemas and authorizes via `assertReadable` / `assertWritable`.
4. The repository performs MongoDB access.
5. Success: `{ ok: true, data }`. Errors: `{ error: { code, message, details? } }`.

## 3. Data model

Collections and indexes are created idempotently on connect (`ensureIndexes`
in `db/mongo.ts`). In use: `users`, `sessions` (TTL), `projects`,
`project_events`, `research_reports`, `ai_tasks`. Indexed and reserved for
later phases: assets, artifacts, designs, BOM, build, firmware, tests,
troubleshooting, public projects, forks. Projects reference related records
instead of embedding them. Reports are revisioned.

## 4. AI

`AiRegistry` holds adapters (OpenAI-compatible, Anthropic, Google) and selects
one by capability. No provider configured raises `AiUnavailableError`, which
services turn into an explicit unavailable result. Provider, model, and token
usage are recorded on the `ai_tasks` record.

## 5. Background jobs

`POST /projects/:id/research` creates an `ai_tasks` record and enqueues a job
whose id is the task id (3 attempts, exponential backoff, failed jobs
retained). The worker calls `ResearchService.runResearch`, which reuses the
task's report across retries and rethrows only retryable provider errors. The
client polls `GET /projects/:id/tasks` every 2 s while a task is active; SSE is
planned.

## 6. Client

React Router routes: `/`, `/login`, `/register`, `/onboarding`, and `/app/*`
behind `AppLayout`. `AppLayout` restores the session, redirects
unauthenticated or un-onboarded users, and renders the top bar and activity
rail. The project workspace has an explorer. Unbuilt sections render a
labelled "planned" state instead of fake content. Design tokens are defined
once in `index.css` via Tailwind 4 `@theme`.

## 7. Testing

Vitest integration tests boot the real app via `buildApp()` + `app.inject()`
against `meknovia_test` and a separate queue prefix. The helper refuses any
other database.

## Engineering workspace design (Phase 2/3)

- **Project files** (`project_files`, `project_file_revisions`): path-addressed
  text files with revisions, `baseRevision` concurrency, schema validation for
  structured paths, and a verification ladder (TD-19, TD-20). Binaries such as
  `.hex` artifacts go to file storage.
- **Generation** (`engineering-generation` job): one AI call produces all
  structured files, and each is validated independently. Invalid parts are
  reported, never written. No provider → labelled empty templates.
- **Sourcing** (`procurement-search` job): Mouser Search API → offers with
  provenance, merged into the latest price-list revision (TD-24).
- **Firmware** (`firmware-build` job, `firmware_builds`): Docker arduino-cli
  sandbox; records compiled revisions; artifact in storage (TD-25).
- **Simulation** (client): React Flow flow animation and avr8js emulation
  of the compiled `.hex`. Results are saved as `simulation` test records (TD-26).
- **3D** (client): parametric three.js library + CSG-free enclosure → STL (TD-27).
- **Accounts**: TOTP 2FA, `mfa_challenges` (TTL), Redis failure limiter (TD-29);
  `user_credentials` encrypted BYO keys and a per-user AI registry (TD-22).
- **Interactive building** (client): on-demand camera frames/clips uploaded as
  evidence; Web Speech voice loop with barge-in and resume (TD-30).
- **Assistant**: open-file context and confirmed file proposals (TD-21).

## Platform and guided building (design notes for Phase 6)

These are design intentions, recorded before implementation. Nothing above is
superseded.

### Interfaces first

Each capability that a third party might provide gets a small, schema-validated
interface in `src/shared` before it gets a plugin loader: `Supplier`,
`SearchProvider`, `AiAdapter` (exists), `ChipProfile`, `Engine` (exists),
`FlashProtocol`, `ToolchainRecipe`, `AgentTool`. Built-ins are registered
through the same interfaces so plugins are not second class.

### Search and tools

`SearchProvider.search({ objective, queries })` returns `{ url, title, excerpt,
retrievedAt }[]`. The first implementation calls Parallel's search API with the
user's key (stored like the Mouser key) or a server key. The project tools view
reads tool lines from the price list plus the tools named in `build/plan.json`
steps; "find where to buy" stores results as offers with provenance
`search_result`, the excerpt as the description and the page URL. A price is
recorded only when an amount is present in the returned excerpt; otherwise the
offer has no price.

### Circuit builder and guided wiring

The builder edits `hardware/circuit.json` through the same validation as the
file editor (`circuitProblems` plus electrical rules). The 3D wiring view
derives wire routes and connection steps from the circuit and the assembly's
part positions; the order of steps follows the build plan. Pin positions on
library models become part of the model definition so labels are placed from
data, not guessed.

### Flow charts

A chart is a project file (`software/charts/<module>.json`) holding blocks and
connections, with a typed port system so one module's output can connect to
another's input. A generator turns charts into source for the chip's toolchain.
The generated source is a normal project file, compiled by the normal pipeline.

### Hardware explorer and diagnostics

The module breakdown is an agent task whose output is validated against a
`ModuleModel` schema (modules, components, connections, per-item `evidence`:
`read` | `measured` | `photo` | `assumed`). Diagnostics are read-only agent tools
that talk to the device through the interfaces the browser can reach (Web
Serial, WebUSB, WebHID) or a future local bridge, and write findings with their
evidence class. Anything that would write to the device needs explicit
confirmation.
