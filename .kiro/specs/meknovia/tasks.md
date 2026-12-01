# MEKNOVIA — Implementation Tasks

Status: `[x]` done and verified · `[~]` built, not fully verified · `[ ]` not started.
Details and evidence: `PROJECT_STATUS.md`.

## Phase 0 — Single-application foundation

- [x] 0.1 Consolidate the `apps/api` + `packages/shared` scaffold into
      `src/server` + `src/shared`. Remove workspace config and nested manifests.
- [x] 0.2 One root `package.json` with all dependencies; one `node_modules/`.
- [x] 0.3 Root TypeScript config with `@meknovia/shared` path alias (TS 7).
- [x] 0.4 Vite config (client at `src/client`, `/api` proxy, build to `dist/client`).
- [x] 0.5 `buildApp()` (`src/server/app.ts`) + process entry (`server.ts`).
- [x] 0.6 `GET /api/v1/health` with MongoDB/Redis checks.
- [x] 0.7 Fastify serves `dist/client` in production with SPA fallback; JSON 404s for `/api/*`.
- [x] 0.8 Worker entry using the same root install (`npm run worker`).
- [x] 0.9 Vitest setup with isolated test database and queue prefix.
- [x] 0.10 README, PROJECT_STATUS.md, TECHNICAL_DECISIONS.md.
- [x] 0.11 Switch to npm with exact pinned versions (TD-12).
- [x] 0.12 Initialize git and commit the lockfile.

## Phase 1 — Functional platform foundation

- [x] 1.1 Auth: register, login, logout, me, onboarding, profile (tests).
- [x] 1.2 Projects: CRUD, search, timeline, cascade delete (tests).
- [x] 1.3 Authorization on project resources (tests).
- [x] 1.4 Research as a background job (tests).
- [x] 1.5 AI provider abstraction + `GET /ai/status` (reflects the user's own keys).
- [x] 1.6 Dark IDE-style client, verified in real Chrome.
- [x] 1.7 Client auth guard + session restore on refresh.
- [x] 1.8 Uploads incl. video.
- [x] 1.9 SSE progress stream for tasks (refreshes files/builds when jobs finish).
- [x] 1.10 IDE shell: tabs, panels, bottom panel, status bar.
- [x] 1.11 Command palette and keyboard shortcuts.
- [x] 1.12 Per-project assistant with compact context.
- [~] 1.13 Responsive/mobile layout (not browser-tested at phone sizes).
- [x] 1.14 Password recovery + email verification (needs SMTP to send; console transport in dev).
- [x] 1.15 Security baseline: rate limits (sign-in, 2FA, AI, builds, uploads, voice), secure headers and CSP, cross-site request checks.
- [x] 1.16 Browser E2E test (now 11 steps).
- [~] 1.17 AI providers: Gemini, Meta Muse (real-key smoke test pending).
- [x] 1.18 Hardware connections via Web Serial.
- [x] 1.19 Concept image generation (Muse Image).

## Phase 2 — Engineering workspace

- [x] 2.0 Project files: tree, tabs, Monaco editor, revisions + restore,
      optimistic concurrency, structured-file validation, verification ladder (R-PF).
- [x] 2.1 Generate files (spec, price list, circuit, assembly, firmware) as a
      validated background job; honest templates without AI.
- [x] 2.2 Price list: editable BOM with owned/user price/supplier choice/buy links/totals.
- [~] 2.2a Parts sourcing via Mouser Search API, cheapest in-stock offer (mocked tests; real key untested). Parallel web-search fallback, never auto-selected (TD-55; live run verified).
- [x] 2.3 Component alternatives + substitution impact warnings.
- [x] 2.4 Buildability assessment.
- [x] 2.5 Build studio: agent-planned stages and steps, progress persistence, per-step photo evidence, server-enforced safety acknowledgement (R-BUILD).
- [~] 2.5a Build studio: photo evidence is attached and shown to the assistant on request; the assistant's reading of it is untested with a real vision model.
- [x] 2.6 Project revisions (per-file history + restore).
- [x] 2.7 Export: project ZIP (files, uploads, research, dossier).
- [x] 2.8 BYO API keys per user (encrypted, override server defaults) (R-KEYS).
- [~] 2.9 Amazon Bedrock provider (mocked tests; real key untested) (R-KEYS).

## Phase 3 — Firmware, build tools and interactive building

- [x] 3.1 Monaco editor + firmware file tree.
- [~] 3.2 Firmware generation (AI path untested with a real provider) + revisions.
- [x] 3.3 Source ZIP download (part of export).
- [x] 3.4 Hardware identification by the agent (no board list), checked against the real toolchains.
- [x] 3.5 Sandboxed compilation (Docker). Verified with real builds: Uno, ATmega8, 8051, C64.
- [x] 3.5a Any Arduino core, PlatformIO platform, or native cross-toolchain, installed on demand.
- [~] 3.6 Flashing: instructions + `.hex` download done; browser flashing not started.
- [x] 3.7 Test records (pass/fail/inconclusive, measurements, simulation source).
- [x] 3.8 Troubleshooting issues with diagnosis checklist.
- [x] 3.9 Account security: password change, TOTP 2FA, recovery codes (R-SEC).
- [x] 3.10 Camera-assisted building: snapshots, clips, frame-per-message (snapshot path tested in Chrome with a fake camera; clips not) (R-LIVE).
- [x] 3.11 Voice conversation with barge-in and resume, via browser or AI-provider speech (provider path tested in Chrome with a fake mic; browser engine and real rooms not) (R-LIVE).
- [x] 3.13 Provider URL safety (SSRF guard) for user-supplied base URLs.
- [x] 3.12 Assistant file proposals with confirmed "Save to file" and open-file context.

## Phase 4 — Advanced engineering

- [x] 4.1 Circuit view (React Flow over the circuit schema). Visual editing added in 6.6.
- [x] 4.2 3D assembly viewer + parametric component library + printable enclosure STL.
- [x] 4.3 Simulation: illustrative flow animation + real AVR firmware emulation (avr8js).
- [~] 4.4 Procurement integrations: Mouser only; manual entry always available.
- [x] 4.6 Emulators beyond the ATmega328P family: RP2040 (ARM Cortex-M0+), 8051,
  6502 (Ben Eater-style computer) and Z80 (RC2014-style computer).
- [ ] 4.5 Hardware bridge / local USB access beyond Web Serial.

## Phase 5 — Knowledge network

- [x] 5.1 Permissions + licensing, then publishing.
- [x] 5.2 Forking with attribution and lineage.
- [x] 5.3 Verification evidence levels (no auto-escalation).
- [x] 5.4 Community discussions; discovery catalogue.

## Phase 6 — Platform and guided building (additions; nothing above is removed)

- [x] 6.1 Web search provider interface + Parallel adapter; user's own key in
  Settings (R-SEARCH).
- [x] 6.2 Project tools and equipment: derive from parts list and build plan,
  find where to buy, costs only from real pages or the user (R-TOOLS).
- [x] 6.3 (partly) Data-only plugins: manifest schema, per-user install API,
  Settings tab, circuit parts and chip profiles (R-PLUG.1, .6). The plugin API
  package and permission model for code plugins are NOT built.
- [ ] 6.4 Move Mouser, AI providers, flash targets, emulators and toolchain
  recipes behind the plugin interfaces (R-PLUG.7).
- [ ] 6.5 Browser plugin sandbox (worker / iframe) and server plugin process
  (R-PLUG.3, .4, .5).
- [x] 6.6 Circuit builder with live checks (R-CIRCUIT): rule checks, not simulation.
- [x] 6.7 3D circuit view with labels, wires, click-to-zoom and step-by-step
  connection hints (R-3D). Wire ends are approximate (no pin positions on models).
- [x] 6.8 Flow-chart blocks, module charts that call each other, code generation
  to Arduino, and a block-by-block stepper (logic preview) (R-FLOW). Electrical
  behaviour is checked through Firmware build and the emulators.
- [x] 6.9 Hardware explorer: module breakdown agent (proposal only), module
  viewer with hints and explanations (R-EXPLORE.1, .2, .4). Agent path tested
  with a fake provider only.
- [x] 6.10 Device diagnostics over serial (R-DIAG, R-EXPLORE.3): read-only log capture,
  known-failure analysis quoting lines, module localisation in the AI diagnosis,
  user-marked suspects. USB and debug-probe reading are not built.
- [x] 6.11 Abuse reports and moderation (configured moderators; hide/restore,
  remove comment, dismiss), following, in-app notifications, signed-out reading.
- [x] 6.12 Classes: join codes, hand-in from a project (teacher gets an imported
  private copy), return feedback into the student's project, roster management.
  Teacher accounts are ordinary accounts; there is no school or admin tier.
- [ ] 6.13 Real-board verification of browser upload and the emulators.
- [x] 6.14 S3-compatible storage (contract-tested on local disk and a real S3 HTTP
  server), account export (ZIP of every project) and account deletion (re-auth).
- [x] 6.15 Import projects from ZIP; review and feedback; attach returned feedback (R-IMPORT).
- [x] 6.17 Components page (live supplier search, chip check, parts catalogue);
  Library folded into Discover.
- [x] 6.18 Plugin authoring with Kiro: `validate_plugin` MCP tool, `npm run plugin:check`,
  plugin-author agent, plugin steering, author-plugin skill in the power; part datasheet links.
- [x] 6.19 Reproducible demo: `npm run demo:seed` (onboarded accounts, compiled firmware, classes,
  plugin) and `npm run demo:record` (scripted recording of the real app to MP4).
  v2 (live agents, time-lapses, Piper narration): story in three parts (what it is, Kiro, resurrection with a seeded 6502 ROM); latest take 2:51.
- [x] 6.21 Hackathon submission assets: logo PNGs (10 files, from the app's own SVG), 40
  dashboard screenshots (WebP → PNG), Devpost story and form guide, plain-text blog post,
  HestiaCP deploy steps. All in docs/hackathon/ (gitignored). KIRO_USAGE.md corrected
  (seven MCP tools, three custom agents).
- [x] 6.20 Self-hosting with Docker Compose (web, worker, MongoDB, Redis): firmware builds work
  from the containerised worker (shared build path, TD-57), private port by default, HestiaCP
  guide. Verified locally end to end; not yet on a public server.
- [x] 6.16 MCP server exposing the shared engineering checks (read-only); Kiro
  custom agents and a Kiro power that use it.
