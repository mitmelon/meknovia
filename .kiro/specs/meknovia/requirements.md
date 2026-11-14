# MEKNOVIA — Requirements

This spec tracks the full product scope. Each requirement is marked with its
current implementation status:

- `[x]` implemented & present in the repository
- `[~]` partially implemented (see notes)
- `[ ]` not implemented / planned

> **Note:** The app installs, builds, runs, and passes 21 integration tests.
> Verification evidence per item: `PROJECT_STATUS.md`. Items from section 4
> onward predate the latest status update; `tasks.md` is the current checklist.

---

## 1. Foundation

- [x] FR1.1 MEKNOVIA is a single application: one root `package.json`, one
  `node_modules/`, source in `src/{client,server,shared}`. No workspaces.
- [x] FR1.2 `src/shared` (alias `@meknovia/shared`) exposes constants and Zod
  schemas shared by client and server.
- [x] FR1.3 Environment configuration is validated with Zod in `config/env.ts` with
  safe dev fallbacks and hard failure in production.
- [x] FR1.4 MongoDB connection and index creation are centralized and idempotent.
- [x] FR1.5 Redis connection is centralized and degrades gracefully if unavailable.
- [x] FR1.6 `docker-compose.yml` provides MongoDB 8 and Redis 8 for local dev.
- [x] FR1.7 `.env.example` documents all required environment variables.
- [x] FR1.8 Fastify `buildApp()` registers plugins and mounts module routes
  under `/api/v1`; in production it also serves the built client with an SPA
  fallback.
- [x] FR1.9 `GET /api/v1/health` reports MongoDB/Redis status.
- [x] FR1.10 `npm install` runs from the root and the app boots and serves requests.

## 2. Authentication & onboarding

- [x] FR2.1 Users can register with email and password (argon2id hashing).
- [x] FR2.2 Users can log in and receive a server-side session via an HTTP-only
  cookie; no tokens in localStorage.
- [x] FR2.3 Users can log out (session destroyed, cookie cleared).
- [x] FR2.4 `GET /me` returns the authenticated user's profile.
- [x] FR2.5 Onboarding collects display name, country, currency, experience level,
  interests, and explanation level.
- [x] FR2.6 Experience level influences explanations but never restricts access.
- [ ] FR2.7 Password recovery and email verification interface are implemented.
- [ ] FR2.8 Rate limiting is applied to auth endpoints.

## 3. Project management

- [x] FR3.1 Users can create a project with an intentionally permissive input
  (title, description, type, optional metadata) so they can start incomplete.
- [x] FR3.2 Projects persist in MongoDB and survive browser refresh.
- [x] FR3.3 Users can list, get, update, and delete their own projects.
- [x] FR3.4 Private projects are protected — another user cannot access them by ID.
- [x] FR3.5 A project timeline (event log) is recorded and retrievable.
- [x] FR3.6 Project status, visibility, and verification level are modeled.
- [ ] FR3.7 A conversational project creation flow (follow-up questions) exists.
- [ ] FR3.8 A buildability score with breakdown and blockers is computed and displayed.

## 4. Research engine

- [x] FR4.1 A research module exists with repository, service, routes, and worker.
- [x] FR4.2 Research degrades honestly when no AI provider is configured (returns an
  "AI unavailable, manual research required" scaffold, never fabricated citations).
- [~] FR4.3 When a provider is configured, research generates a structured report.
  *(Code path exists; never run against a real provider.)*
- [x] FR4.4 Research HTTP routes (`POST|GET /projects/:id/research`,
  `GET /projects/:id/tasks`) are wired and authorized.
- [x] FR4.5 Research runs as a background job with progress and retry support
  (3 attempts, exponential backoff, idempotent per task).
- [ ] FR4.6 Evidence classification (verified / supported inference / proposal /
  unknown) is enforced per claim.
- [x] FR4.7 Research jobs run in the worker process, independent of the browser.

## 5. Engineering engine

- [ ] FR5.1 Generate coordinated engineering architecture (system overview,
  subsystems, electrical/mechanical/software/power/communication).
- [ ] FR5.2 Structured circuit design schema (components, pins, connections) —
  schema exists in shared; generation/UI not implemented.
- [ ] FR5.3 Mechanical design with parts, assembly relationships, CAD file refs.
- [ ] FR5.4 Interactive 3D / CAD viewer (WebGL/Three.js).

## 6. Component intelligence & BOM

- [ ] FR6.1 Generate a structured Bill of Materials. *(schema exists; CRUD not
  implemented)*
- [ ] FR6.2 Users can add, remove, edit, replace, and mark owned/purchased components.
- [ ] FR6.3 Component substitution surfaces affected dependencies and compatibility
  warnings.
- [ ] FR6.4 BOM summary computes subtotals, shipping, tax, and total estimates.

## 7. Procurement

- [ ] FR7.1 Procurement listings use the user's country and currency.
- [ ] FR7.2 Listings distinguish verified, search result, historical price, AI
  estimate, and user-entered provenance.
- [ ] FR7.3 Procurement remains useful with no supplier integration (manual links +
  user-entered pricing).
- [ ] FR7.4 Never invent supplier inventory or current pricing.

## 8. Build studio

- [ ] FR8.1 Step-by-step guided build with per-step verification checklists.
- [ ] FR8.2 Build progress persists (completed steps, measurements, evidence).
- [ ] FR8.3 Two modes: Guided Builder and Engineering Copilot.
- [ ] FR8.4 The system does not auto-advance when a critical verification step is
  incomplete.

## 9. Firmware & software studio

- [ ] FR9.1 Monaco-based code editor for firmware/source files. *(schema exists)*
- [ ] FR9.2 Firmware generation, build config, and flashing instructions.
- [ ] FR9.3 A hardware target registry describes supported architectures,
  toolchains, upload methods, and known limitations.
- [ ] FR9.4 Isolated, sandboxed compilation with resource limits; never executes
  user code in the main API process.
- [ ] FR9.5 Downloadable source archive (ZIP) with README, build/flash instructions.

## 10. Simulation

- [ ] FR10.1 Modular simulation adapters (circuit, mechanical, firmware, logic).
- [ ] FR10.2 No fake physics/electrical simulator — real engines through adapters.
- [ ] FR10.3 Simulation clearly distinguished from physical verification.

## 11. Testing & verification

- [ ] FR11.1 Test plans per project (power-on, voltage, continuity, sensor, etc.).
- [ ] FR11.2 Record real test outcomes (pass/fail/inconclusive) with measurements.
- [ ] FR11.3 Never auto-mark an unperformed test as passed.

## 12. Troubleshooting

- [ ] FR12.1 Report problems at any stage (text, photo, measurements, logs).
- [ ] FR12.2 Persistent issue history with diagnostic checks and resolutions.
- [ ] FR12.3 No dangerous tests recommended without safety checks.

## 13. AI provider architecture

- [x] FR13.1 A provider-independent AI abstraction (`AiAdapter` / `AiRegistry`)
  selects providers by capability.
- [x] FR13.2 Adapters for OpenAI-compatible, Anthropic, and Google exist.
- [x] FR13.3 `GET /ai/status` reports which providers are configured and available.
- [x] FR13.4 The app core remains usable with no AI provider configured.
- [ ] FR13.5 Per-task services (research, image understanding, engineering, BOM,
  firmware, troubleshooting, explanation) with input/output schemas, timeouts,
  retry, cost tracking.
- [ ] FR13.6 Cost controls: cache research/datasheet metadata, per-task model
  selection, configurable budgets.

## 14. Real-time workspace

- [ ] FR14.1 Progress updates for AI tasks, research, builds, simulation, tests via
  WebSocket or SSE.
- [ ] FR14.2 Useful, specific progress messages rather than endless spinners.

## 15. Frontend IDE

- [ ] FR15.1 Dark-first IDE-style layout: top bar, left activity rail, project
  explorer, central multi-tab workspace, right copilot, bottom panel.
- [ ] FR15.2 Resizable/collapsible panels; keyboard navigation; command palette
  (Ctrl/Cmd+K).
- [ ] FR15.3 Routes: `/`, `/login`, `/register`, `/onboarding`, `/app`,
  `/app/projects`, `/app/projects/new`, `/app/projects/:id`, `/app/discover`,
  `/app/library`, `/app/components`, `/app/community`, `/app/settings`.
- [ ] FR15.4 Browser refresh does not lose the active project or saved progress.
- [ ] FR15.5 Empty, loading, error, and save states on every screen.

## 16. Knowledge network & community

- [x] FR16.1 Private projects by default; explicit publication to public.
- [x] FR16.2 Verification levels: proposed / simulated / built / tested /
  independently reproduced — never auto-escalated without evidence.
- [x] FR16.3 Forking preserves attribution, parent identity, and original version.

## 17. Discovery

- [x] FR17.1 Discover forgotten inventions/technologies by category.
- [x] FR17.2 Sample records visibly labelled as sample data; no fabricated history.

## 18. Security

- [ ] FR18.1 CSRF protection, rate limiting, input validation, file type/size
  validation, strict CORS, secure production headers.
- [ ] FR18.2 Path-traversal and command-injection protection.
- [ ] FR18.3 Sandboxed execution for generated code.
- [ ] FR18.4 Audit logs for sensitive operations.

## 19. Tests

- [ ] FR19.1 Backend unit/service/API/authorization/db/job tests.
- [ ] FR19.2 Frontend component/navigation/creation/editor/responsive/a11y tests.
- [ ] FR19.3 E2E: register → login → create project → upload → research →
  engineering → BOM → build step → test result → export.

## 20. Project files (R-PF)

- [x] R-PF.1 Every project has an editor-style file tree with agent-generated
  and user files: spec, price list, circuit, 3D assembly/enclosure, firmware.
- [x] R-PF.2 Files are revisioned; stale saves are rejected (no silent overwrite).
- [x] R-PF.3 Structured files are schema-validated before they're stored.
- [x] R-PF.4 Each file shows how far it's verified: draft, generated, compiled,
  simulated, user verified. A user edit resets it to draft.
- [x] R-PF.5 The assistant may propose files, but writes only after the user confirms.
- [x] R-PF.6 The price list is user-adjustable (quantities, own prices,
  owned parts, supplier choice) and contains buy links.
- [~] R-PF.7 Agents source parts from real supplier listings and pick the
  cheapest in-stock offer at the needed quantity. Prices are never estimated or invented.
- [x] R-PF.8 Each component and the whole project can be inspected in 3D.
  The enclosure exports as printable STL.
- [x] R-PF.9 Firmware is built in a sandbox before it's called compiled, and
  can run in an emulator. Simulated results are labelled as simulation.
- [x] R-PF.12 Hardware support is not limited to a built-in list. The agent
  identifies each project's hardware (including old and obscure systems) and
  configures a toolchain that is verified against the real registries/tools.
  Hardware that can't be built here is stated honestly with the reason.
- [x] R-PF.10 Flow animation shows how parts connect. It is labelled
  illustrative, not electrical simulation.
- [x] R-PF.11 Every project can be exported as a ZIP.

## 21. Bring your own keys (R-KEYS)

- [x] R-KEYS.1 Users can save their own API keys per provider. These override
  server defaults for that user only.
- [x] R-KEYS.2 Keys are encrypted at rest, used only server-side, and never
  returned to the browser (last 4 characters only).
- [x] R-KEYS.3 Users can test a saved key with one minimal real request.
- [~] R-KEYS.4 Amazon Bedrock models are supported (Converse API, API-key auth).

## 22. Account security (R-SEC)

- [x] R-SEC.1 Users can change their password; other sessions are signed out.
- [x] R-SEC.2 Users can enable TOTP two-factor auth with single-use recovery
  codes, regenerate codes, and disable it with password + code.
- [x] R-SEC.3 Login and 2FA attempts are rate limited.

## 23. Interactive building (R-LIVE)

- [x] R-LIVE.1 While building, users can point their camera at the project and
  attach frames or short clips to the assistant (or a frame with every message).
- [x] R-LIVE.2 Users can talk to the assistant and hear its replies, interrupt
  it by speaking, and resume ("continue"). When the browser has no speech
  support (or the user prefers), speech uses the AI providers' speech-to-text
  and text-to-speech models with the user's own keys.
- [~] R-LIVE.3 The UI states where voice audio is processed (browser speech
  service) and which browsers support it.
- [x] R-KEYS.5 A user-supplied provider URL can't reach private or internal
  networks (https only, public addresses only).

## 24. Build studio (R-BUILD)

- [x] R-BUILD.1 The build plan is a project file the agent or the user writes,
  validated and revisioned, derived from the project's own spec, circuit,
  parts and firmware.
- [x] R-BUILD.2 Progress is recorded only by the builder: never auto-marked.
- [x] R-BUILD.3 Each step carries a safety rating. Dangerous steps need an
  acknowledgement before they can be started or finished, enforced server-side.
- [x] R-BUILD.4 Steps accept photo and video evidence from the project's own
  uploads. Evidence is labelled as evidence, not verification.
- [x] R-BUILD.5 The assistant knows the current step; the export includes progress.
- [x] R-BUILD.6 Concurrent edits to one step don't overwrite each other.

## 25. Product purpose (R-PURPOSE)

- [ ] R-PURPOSE.1 MEKNOVIA lets people of any age and background (young
  makers, retired people, students, repairers, engineers) build hardware at
  home, repair what is broken, and test an idea, with explanations at the level
  they choose. See docs/about/vision.md.
- [ ] R-PURPOSE.2 It stays useful without any AI provider, search provider or
  supplier key; features that need one say so plainly.
- [ ] R-PURPOSE.3 It is extensible: the core capabilities are interfaces that
  third parties can implement (R-PLUG), so it is not a fixed feature set.

## 26. Plugins (R-PLUG)

- [ ] R-PLUG.1 A plugin is a package with a manifest declaring its id, version,
  compatible MEKNOVIA and plugin-API versions, what it provides and the
  permissions it needs. It can import only a small, versioned plugin API.
- [ ] R-PLUG.2 Extension points: supplier, web search provider, AI provider,
  chip profile, module library, part model and symbol, template and lesson
  pack, flash protocol, emulator, toolchain recipe, agent tool, workspace panel.
- [ ] R-PLUG.3 Three tiers by risk: data-only plugins (no code); browser
  plugins in a sandbox (worker or sandboxed iframe, permissions applied by a
  message interface); server plugins in a separate restricted process (declared
  network hosts only, no filesystem beyond scratch, resource limits), installable
  only by an administrator.
- [ ] R-PLUG.4 A plugin never receives provider keys, other users' data or
  private projects. Its own settings and secrets are declared, stored encrypted
  per user, and passed only to it.
- [ ] R-PLUG.5 Everything a plugin returns is validated against the shared
  schemas, labelled with its source and provenance, and cannot change a project
  without the same validation and confirmation as AI output. Supplier plugins
  can only return real listings.
- [ ] R-PLUG.6 Settings → Plugins lists installed plugins, requested
  permissions and per-user settings; users can enable or disable data and
  browser plugins for themselves.
- [ ] R-PLUG.7 The built-in Mouser supplier, AI providers, chip and flash
  tables, emulators and toolchains are loaded through the same interfaces.

## 27. Tools and equipment (R-TOOLS)

- [x] R-TOOLS.1 Each project shows the tools and equipment it needs, gathered
  from the parts list (category tool) and the build plan's steps, with which
  steps need each.
- [x] R-TOOLS.2 For each tool: where to get it (real links) and what it costs.
  A price is shown only if found on a real page (with the link, an excerpt and
  when it was read) or entered by the user. Never estimated.
- [x] R-TOOLS.3 The user can mark tools they own; totals separate parts from
  tools.

## 28. Web search provider (R-SEARCH)

- [x] R-SEARCH.1 Web search goes through a provider interface. The first
  provider is Parallel (parallel.ai).
- [x] R-SEARCH.2 Users bring their own search key in Settings, stored encrypted
  and never shown again, like AI and Mouser keys. A server default may exist.
  Without a key the feature reports itself unavailable.
- [x] R-SEARCH.3 Results are treated as data: only URLs and excerpts the
  provider returned are shown; nothing is invented to fill a gap.

## 29. Circuit builder (R-CIRCUIT)

- [ ] R-CIRCUIT.1 An interactive builder: place parts from a library, draw
  wires between pins, move and label them, edit properties.
- [ ] R-CIRCUIT.2 Live checks: unknown pins, floating pins, two outputs on one
  net, missing ground or power, voltage and logic-level mismatches, series
  resistor for LEDs. Problems are listed with the cause and a suggestion.
- [ ] R-CIRCUIT.3 It reads and writes hardware/circuit.json and keeps the file
  valid at all times.

## 30. Guided 3D wiring (R-3D)

- [ ] R-3D.1 The 3D view can show the circuit: labelled parts and pins, and
  wires between them.
- [ ] R-3D.2 Clicking a part zooms to that area and walks through how to
  connect it, step by step, with a hint for what each pin and the part do.
- [ ] R-3D.3 Steps are derived from the circuit file and the build plan, never
  invented; where a dimension or pin position is an estimate, it says so.

## 31. Visual programming with connected flow charts (R-FLOW)

- [ ] R-FLOW.1 A project has modules; each module has its own flow chart built
  from blocks (read input, compare, wait, set output, send serial, …).
- [ ] R-FLOW.2 Charts connect to each other: the output of one module's chart
  feeds another's, based on the project's modules.
- [ ] R-FLOW.3 Charts compile to real source code for the project's chip,
  shown beside the chart, validated by the real toolchain, and runnable in the
  emulator where one exists.
- [ ] R-FLOW.4 The chart is stored as a project file with revisions, like any
  other.

## 32. Hardware explorer (R-EXPLORE)

- [ ] R-EXPLORE.1 A user uploads a board (photos, schematic, part numbers). An
  agent splits it into modules (power, regulation, microcontroller, memory,
  drivers, transistor stages, connectors …), identifies components from
  markings, and explains what each does.
- [ ] R-EXPLORE.2 The user sees the modules on screen with hints and
  explanations; clicking a module shows its components, connections, relevant
  datasheets, what it should measure and its role in the whole.
- [ ] R-EXPLORE.3 For programmable chips, the memory map and, where the chip
  allows reading it, the contents of memory.
- [ ] R-EXPLORE.4 Every finding carries how it was learned: read from the
  device, measured, inferred from a photo, or assumed. Nothing uncertain is
  shown as certain.

## 33. Device diagnostics (R-DIAG)

- [ ] R-DIAG.1 With a device connected (serial, USB or a debug interface it
  exposes), agents read what the device exposes, collect logs and data, and
  compare them with what each module should do.
- [ ] R-DIAG.2 They point at the component or module that appears to be
  failing, show the evidence and explain it to the user in their chosen level.
- [ ] R-DIAG.3 Readings never write to or reprogram the device without the
  user's explicit confirmation. Read-protected devices are reported as such,
  not worked around.
- [ ] R-DIAG.4 Dangerous states (mains, high voltage, charged parts) are
  flagged before any step that needs the user to touch the device.

## 34. Import, review and return (R-IMPORT)
- [x] R-IMPORT.1 A ZIP exported from MEKNOVIA can be imported as a new private
  project. The ZIP carries a manifest with checksums. The import validates every
  file as a save would, ignores the claimed evidence level, and reports what it
  skipped and what changed since the export.
- [x] R-IMPORT.2 Imports are bounded (ZIP size, entry count, expanded size) and
  never trust paths or content.
- [x] R-IMPORT.3 A reviewer can record a mark, criteria, a summary and comments
  (optionally tied to a file and line) inside the project. The review travels in
  the export.
- [x] R-IMPORT.4 The owner of a project can attach only the review from a
  returned ZIP, leaving their files untouched.
- [x] R-IMPORT.5 Reviews are plain text and unsigned; the UI says so.
