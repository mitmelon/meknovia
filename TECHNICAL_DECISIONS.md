# MEKNOVIA — Technical Decisions

Records the architecture decisions that shape the codebase. Newest decisions
are added at the end. Each entry states the decision, why, and its trade-offs.

## TD-01 · One application, one dependency root

**Decision.** MEKNOVIA is a single full-stack application with one root
`package.json`, one lockfile, one `node_modules/`, and one TypeScript config.
Frontend (`src/client`), backend (`src/server`), and shared code (`src/shared`)
are directories inside one source tree, not packages.

**Why.** The spec requires one installable, buildable, deployable product. An
earlier scaffold used `apps/api` and `packages/shared` as pnpm workspace
packages. That was migrated: the source moved unchanged into `src/server` and
`src/shared`, and the workspace config and nested manifests were removed.

**Trade-off.** All dependencies share one version set. Frontend-only packages
are installed on the server too. That's acceptable at this size.

## TD-02 · Shared code via a TypeScript path alias

**Decision.** `@meknovia/shared` is a path alias (`tsconfig.base.json`
`paths`, mirrored in `vite.config.ts` and `vitest.config.ts`) pointing to
`src/shared/index.ts`. It is not an installed package.

**Why.** It keeps imports readable without creating a separate package, as the
spec requires. TypeScript 7 removed `baseUrl`, so `paths` resolve relative to
the config file.

## TD-03 · Production runs TypeScript through `tsx`

**Decision.** `npm start` and `npm run worker` run `tsx src/server/...` directly.
`npm run build` type-checks the whole project and bundles the client with Vite to
`dist/client`. There's no separate server emit.

**Why.** Plain `node` can't resolve the `@meknovia/shared` alias in emitted
JavaScript. A `tsc` emit would need an extra alias-rewriting step or a server
bundler. `tsx` reads `tsconfig` paths natively and is already used for
development, so dev and prod run the same code path. `tsx` is therefore a
runtime dependency.

**Trade-off.** There's a small startup transpile cost and no precompiled
server artifact. Revisit (e.g. bundle the server with Vite/rolldown) if cold
start or a minimal production image matters.

## TD-04 · Fastify serves the client in production

**Decision.** In production, `buildApp()` registers `@fastify/static` on
`dist/client`. The not-found handler returns `index.html` only for unknown
**GET** requests outside `/api/`. Unknown `/api/*` routes and non-GET requests
always get the JSON error envelope.

**Why.** It's one deployable process, and client routes survive a browser
refresh. API clients never receive HTML by mistake. Verified with real
requests (see PROJECT_STATUS.md).

During development, Vite serves the client with HMR on :5173 and proxies `/api`
to Fastify. `scripts/dev.mjs` runs both and stops them together.

## TD-05 · `buildApp()` separate from the process entry point

**Decision.** `src/server/app.ts` builds the Fastify instance.
`src/server/server.ts` only listens and handles shutdown.

**Why.** Integration tests boot the real app with `app.inject()` without
binding a port.

## TD-06 · Cross-cutting plugins are not encapsulated

**Decision.** The error handler and session hook are applied directly to the
root instance (`await errorHandlerPlugin(app)`), not through `app.register()`.

**Why.** Fastify encapsulates registered plugins. Registered normally, the
session hook never ran for `/api/v1` routes: every authenticated request got
401, and errors fell back to Fastify's default shape. Applying them directly
fixed both.

## TD-07 · Route guards are async

**Decision.** `authGuard` (in `plugins/auth.ts`) is an `async` preHandler that
throws `HttpError 401`.

**Why.** A non-async Fastify hook must call `done`. A sync guard that never
called it made every protected request hang.

## TD-08 · Sessions are server-side; the cookie is opaque

**Decision.** argon2id password hashing. A random session token is stored in
`sessions` (30-day TTL index). The browser gets only an HTTP-only, SameSite=Lax
cookie (`Secure` in production). Nothing auth-related goes in localStorage.

## TD-09 · Background jobs: a separate process of the same app

**Decision.** BullMQ workers live in `src/server/workers` and run with
`npm run worker`. They use the same source, config, root dependencies, and
services as the HTTP server. Long-running work is never done in a request
handler.

**Job contract.** Job id = `ai_tasks` record id, so duplicate enqueues are
ignored. 3 attempts with exponential backoff (5 s base). Failed jobs are
retained (`removeOnFail: 500`) as the dead-letter record. Each task's report
is reused across retries, so jobs are idempotent per task. A missing AI
provider is a permanent failure and isn't retried. A failed job marks only its
own report failed; the project is never modified.

`QUEUE_PREFIX` namespaces Redis keys, so test jobs never reach a running worker.

## TD-10 · Honest AI unavailability

**Decision.** All AI calls go through `AiRegistry`, which selects a provider by
capability. With no provider configured, research writes an explicit "manual
research required" scaffold with empty sources and null historical fields. It
never fabricates content. `GET /api/v1/ai/status` reports exactly what is
configured.

## TD-11 · Production refuses to start without `SESSION_SECRET`

**Decision.** In development a placeholder secret is used. In production,
invalid configuration throws at startup.

## TD-12 · npm, exact versions

**Context.** pnpm 12 kept its project settings in `pnpm-workspace.yaml` and
regenerated it on every install, which conflicted with the single-application
rule (no workspace files).

**Decision.** Use npm: `package-lock.json`, one flat `node_modules/`, no
settings file. Every dependency is pinned to an exact version, and `.npmrc`
sets `save-exact=true` (new installs are pinned too) and `engine-strict=true`.
The versions were copied from the previous pnpm install, so the switch didn't
change any library version.

## TD-13 · AI providers and model routing

**Decision.** Adapters exist for Google Gemini, the Meta Model API, any
OpenAI-compatible endpoint, and Anthropic. Each declares capabilities
(`vision`, `video`, `reasoning`, `coding`, `fast`, `image_generation`, …) and
picks its own model per capability:

| Provider | Primary | Fast | Image |
| --- | --- | --- | --- |
| Google | `gemini-3.8-flash` | `gemini-3.5-flash-lite` | — |
| Meta | `muse-spark-1.3` | `muse-ember-1.0` | `muse-image-1.0` |

Defaults are overridable through env vars. OpenAI-compatible and Anthropic
require an explicit model, because a guessed default could silently point at
a retired model. Attachments narrow routing: video goes only to providers that
declare `video`.

**Why.** Model IDs and endpoints were checked against Google's and Meta's
documentation (November 2026). Errors are typed (`AiProviderError.retryable`),
so jobs retry only on 408/429/5xx and timeouts. The Gemini key is sent as a
header, never in the URL, so it can't leak into logs.

**Kiro.** Not integrated. There is no official inference API; Kiro API keys
are documented for Kiro CLI headless use only.

## TD-14 · Uploads: sniff content, stream to storage, keep originals immutable

The extension decides the allowed kind and size limit. The first 8 KB of
content must then match that kind (magic bytes, or UTF-8 for text), or the
file is deleted. Files stream straight to storage while a meter counts bytes
and computes SHA-256. MongoDB stores metadata and a server-generated key only.
Storage keys are validated so they can't escape the storage root. SVG is
served with a sandbox CSP. AI-generated files have `kind: "generated"` and
never count as evidence.

`LocalDiskStorage.put` creates directories synchronously so the pipeline
attaches to the source stream in the same tick. Otherwise a size-limit error
emitted while waiting on `mkdir` went unhandled (a test caught this).

## TD-15 · Hardware via Web Serial in the browser

A browser can't reach USB from the server, so the serial connection lives in
the user's tab (Web Serial; Chromium browsers on desktop only). The server
stores device records, so the project and its assistant remember the hardware.
Board identity is derived from the USB vendor ID and always labelled "likely":
a vendor ID identifies the USB chip, not the board. Flashing is deliberately
not offered until a real toolchain runs in a sandbox (Phase 3).

## TD-16 · Assistant stores only real turns

The assistant call is synchronous (with a timeout), because chat replies are
short. It is still tracked in `ai_tasks`. User and assistant messages are
written only after a real reply, so history never contains placeholder turns.
Context is a compact structured pack, not the event log.

## TD-17 · Live progress over SSE with server-side polling

`/projects/:id/tasks/stream` reads `ai_tasks` every 1.5 s and pushes only on
change. MongoDB change streams would be push-based, but they need a replica
set, which local development usually lacks. Revisit when deployment runs one.

## TD-18 · Never set NODE_ENV in `.env`

Vite reads `.env`. `NODE_ENV=development` there made `npm run build` emit a
development React bundle (585 kB vs 387 kB). The browser test exposed it. Scripts set
`NODE_ENV` themselves.

## TD-19 · Project files live in MongoDB with revisions; binaries don't

Text project files (spec, JSON, firmware) are small and edited often, so
they're stored in `project_files`, with full-content revisions in
`project_file_revisions` (newest 50 kept). Saves send `baseRevision`, and a
stale save gets 409 `REVISION_CONFLICT` instead of silently overwriting.
Structured paths (`bom/price-list.json`, `hardware/circuit.json`,
`cad/assembly.json`, `firmware/build.json`) are validated with the shared Zod
schemas on every write, from users and agents alike. Compiled `.hex` files and
uploads go to file storage with a reference.

## TD-20 · Verification is a ladder, and edits knock it down

Each file carries `draft | generated | compiled | simulated | user_verified`.
Only the system that did the work can raise it: the compiler sets `compiled`,
the emulator `simulated`. Any user save resets the file to `draft`, because
the edited file is no longer the thing that was checked.

## TD-21 · The assistant proposes files; the user writes them

Model output never writes project files directly. Replies mark proposals with
a first line `// file: <path>`. The client shows **Save to file**, asks for
confirmation, re-reads the current revision, and saves with `baseRevision`.
Paths with `..` or a leading `/` are ignored client-side and rejected
server-side.

## TD-22 · Bring-your-own keys: encrypted, server-side only, per user

User keys are encrypted with AES-256-GCM (`ENCRYPTION_KEY`, or a scrypt key
derived from `SESSION_SECRET`) and stored in `user_credentials`. The API
returns only the last 4 characters. A per-request registry ranks the user's
adapters first, then server defaults. Changing the encryption key makes saved
keys unreadable. This is logged, and users re-enter their keys.

## TD-23 · Bedrock with API keys over plain HTTPS

Bedrock API keys are bearer tokens for the Converse endpoint, so no AWS SDK
or SigV4 signing is needed. Defaults are cross-region `global.` inference
profiles. Video isn't declared as a Bedrock capability, so video attachments
route to Gemini.

## TD-24 · Real supplier data only (Mouser)

Prices come from the Mouser Search API: price breaks at the needed quantity,
in-stock first, cheapest selected, top 3 offers kept with provenance
`verified_listing` and a timestamp. Prices in model output are stripped.
Without a key the endpoint returns 503 `SUPPLIER_UNAVAILABLE`, and the user
can still enter prices. Other suppliers can be added behind the same offer
schema.

## TD-25 · No hardware list: the agent configures a real toolchain, and the toolchain checks it

An earlier version kept a table of supported boards and compiled only a few.
That contradicts the point of the product: reconstructing old and obscure
hardware, where nobody can enumerate the targets up front. Now
`firmware/build.json` (v2) says what the hardware is and how to build it:
`arduino-cli` (any core from any https board-manager index), `platformio`
(any registry platform), `native` (explicit argv commands over a probed set of
cross-tools: SDCC, cc65, gputils, avr-gcc, arm-none-eabi, nasm…), or `none`
with a reason.

The agent proposes the config from the brief, research, circuit, parts list
and any photos or datasheets. A proposal is never trusted: it is validated
by schema, then checked against the real thing (core installs, board id
exists, tools are present). Failures come back with concrete suggestions from
the registries (verified: a wrong PlatformIO platform name returns the correct
one, a wrong board id lists the real boards) and the agent retries up to 3
times. Agent code never overwrites a file the user edited.

Sandbox: toolchains install on demand (network on, package manager only,
validated arguments, no project code) into one cache volume per distinct spec,
serialised across workers with a Redis lock. Compiles run with `--network none`,
read-only root, the cache read-only (cores that write into their own folders get
a symlinked scratch overlay), CPU/memory/PID limits, all capabilities dropped,
a timeout, and no environment from the host. Values that reach tools are
restricted by the schema: PlatformIO platforms and libraries can't be URLs
(PlatformIO executes Python from them), native commands can't use paths or
shells, board-manager indexes must be https.

Honesty: a toolchain missing on this server is reported as such and the config
is still written. Emulation is chosen from the identified chip and artifact,
not a list (today only the ATmega328P family via avr8js).

## TD-26 · Two simulations, labelled differently

*Flow* is an animation of nets (React Flow animated edges). It shows topology,
not electrical behaviour, and says so. *Run firmware* executes the real
compiled `.hex` in avr8js (ATmega328P: GPIO, USART, timers). It's real
instruction-level emulation, but there are no analog or physical models, so
recorded results are `source: simulation`, outcome `inconclusive`.

## TD-27 · 3D: parts described from real dimensions; CSG-free printable enclosure

Assembly parts carry their own geometry (`shapes`: box, cylinder, cone, sphere,
torus in mm) or at least a `size`, plus where the dimensions came from
(datasheet, measured, estimated). The built-in parametric library is only an
optional shortcut. Geometry resolves in order: described shapes, library
model, a box of the real size, then a placeholder that is labelled as such. The enclosure is built from extruded
plates whose `Shape` paths contain the holes, so STL export is watertight
without a CSG dependency (three-bvh-csg was rejected).

## TD-28 · Monaco bundled locally, slimmed

Monaco loads from the bundle (no CDN), so no code goes to a third-party host
just to open the editor. It imports `editor.api` plus the editor features and
only the languages project files use. The full entry pulled in the
TypeScript/CSS/HTML language services (~9 MB of workers) and pointed the
TypeScript worker a+t the wrong worker. Heavy panels are `React.lazy`.

## TD-29 · TOTP 2FA without a dependency

RFC 6238 (SHA-1, 6 digits, 30 s) on Node `crypto`. Secrets are encrypted at
rest, enrolment activates only after a confirmed code, and the last accepted
time step is stored to prevent replay. Recovery codes are SHA-256 hashed and
single-use. Login with 2FA issues a short-lived `mfaToken` (TTL collection)
and no session until the code is verified. Failures are counted in Redis
(10 per 15 min → 429).

## TD-30 · Voice and camera stay in the browser

Camera frames and clips are captured only on demand (button, or one frame per
message when the user opts in) and uploaded as ordinary project evidence.
Nothing streams continuously, so no AI calls are spent on idle video. Voice
uses the Web Speech API or the provider's speech models (TD-32). Replies are spoken sentence by sentence so speech
can stop on barge-in (two or more recognised words) and resume on
"continue". Chrome sends recognition audio to Google's speech service, and
the UI says so. A server-side STT provider would be needed to avoid that.

## TD-31 · API client sends Content-Type only with a body

Fastify rejects `Content-Type: application/json` with an empty body. The
client set the header on every request, which broke bodyless POST/DELETE
calls (generate files, 2FA setup, delete key, and silently, logout). The
e2e test caught it. The header is now set only when a body is present.

## TD-32 · Voice through providers when the browser can't, or the user prefers

Browser speech is free but absent in some browsers and, in Chrome, sends audio
to a third party. Both directions therefore have two interchangeable engines:
`browser` and `provider` (the user's own keys first, then server defaults).
"Automatic" prefers the browser and falls back to the provider.

Provider path: mic → energy-based voice detection with a learned noise floor
(echo cancellation on, threshold ×2.5 while the assistant talks) → one
recorded utterance → decoded and resampled to 16 kHz mono 16-bit WAV in the
browser (the one format all providers accept; Meta requires WAV) → server →
provider. Replies are spoken in ≤350-character chunks with the next chunk
prefetched; interrupting pauses the audio element, so "continue" resumes
mid-sentence. Audio is processed per turn and not stored. Each call is a
tracked task.

Models (checked against the providers' docs): OpenAI `gpt-transcribe` and
`gpt-4o-mini-tts` (OpenAI schedules the latter for shutdown on 2027-01-06, so
it is configurable); Meta `muse-voice-transcribe-1.0` (no TTS model exists);
Gemini transcribes through the chat model and speaks with `gemini-3.8-flash-tts`
via the Interactions API. Defaults for OpenAI apply only on api.openai.com,
because other compatible servers name their models differently. Users set
them in Settings. Rejected: a Gemini/OpenAI realtime (WebSocket) voice
agent, which would need a different architecture, a bidirectional audio proxy,
and would bypass the project-context assistant.

## TD-33 · User-supplied provider URLs are an SSRF vector

Letting users set a base URL means the server fetches addresses they choose.
That could reach cloud metadata, Redis, MongoDB or the host, and error text
is echoed back. Base URLs must now be https, free of embedded credentials,
and every address the host resolves to must be public (v4 and v6, including
mapped and NAT64 forms). The check runs when saving and again each time saved
settings are loaded, so a DNS change after saving can't point a public name at
an internal address. Known gap: a DNS rebinding race inside a single request is
not closed (that needs pinning the resolved IP in the HTTP client).
`ALLOW_PRIVATE_PROVIDER_URLS=true` lifts the rule for a trusted local setup.
Found while building voice, introduced with BYO keys.

## TD-34 · Build studio: the plan is a file, progress is data

The plan (`build/plan.json`) is a structured project file like the circuit:
validated on every write (unique ids, step ids are slugs, "danger" implies an
acknowledgement), revisioned, editable by hand, and replaceable by the agent
with the old version kept in history. Progress lives in `build_progress`
(unique per project and step) and is written only by a person's request.
Keeping them apart means regenerating a plan can't erase what you did: the
planner is told the existing step ids and their status, and progress for ids
that survive carries over; progress for removed steps is kept but hidden.

Safety is enforced in the service, not only the UI: a step that requires
acknowledgement can't move to "doing" or "done" without one, while "blocked"
is always allowed because saying you're stuck must never be refused. Evidence
ids are checked to belong to the same project. Writes touch only the fields a
request changes: the first version rewrote every field from a stale read, so
a note saved at the same moment as a status change was lost (found by the
browser test, covered by a concurrency test).

The assistant gets a few lines (progress, current step, checklist, the
builder's note) rather than the whole plan, and is told never to confirm
electrical correctness from a photo alone. The planner is told to keep
steps small and to order work so mistakes are cheap (parts check, small
sub-assemblies, continuity checks with power off, power-up last).

## TD-35 · Buildability is computed from records; alternatives are live listings
The score is a pure function in `src/shared/buildability.ts` over facts read
from the project (priced parts and stock, circuit problems, latest firmware
build and whether its sources changed since, build plan and blocked steps).
Factors that don't apply (no buildable firmware) are left out and the rest are
re-weighted, so a project is never marked down for something it doesn't have.
It is called "buildability", not "correctness": nothing here says the design
works. Alternatives are never suggested from model memory: they are in-stock
supplier listings returned just now. A swap accepts only a SKU; the server looks
the listing up again, so a forged price from the browser can't be saved. A swap
clears the old hand-entered price (it belonged to the old part), and asks the
build planner to update affected steps. If no AI provider exists the response
says the plan was not updated. The circuit, 3D parts and firmware are left for
the builder, with a warning to check the new part's datasheet.

## TD-36 · Browser flashing: only protocols we implement, named by the agent
`flashing.method` is free text for people, so the browser can't act on it.
`flashing.protocol` (currently only `stk500v1`) is the agent's explicit claim
that the board has such a bootloader; null means "follow the steps". The
uploader (`src/client/features/firmware/flash/`) is separated from Web Serial
by a Transport interface and tested against a simulated bootloader. Before
writing it reads the chip signature and refuses if it differs from the MCU in
build.json (table in `flashTargetFor`; unknown chips are not offered), refuses
images that would reach the bootloader area, and reads every page back. It does
not claim the circuit works. Mega 2560 (STK500v2), Leonardo (AVR109), ESP32,
RP2040 and STM32 need other protocols and are not implemented.

## TD-37 · Browser upload covers six protocols; chip tables live in shared
`src/shared/flash-targets.ts` maps the chip named in build.json to the protocols
that fit it and to the facts used to refuse a wrong target: AVR signatures,
page and bootloader sizes (Mega 2560 reserves 8 KB, Leonardo 4 KB), STM32 series
product IDs (AN2606, a series-level check), the UF2 family id and Board-ID for
RP2040, and the Espressif chip name. The planner rejects a protocol that doesn't
fit the chip it names, so the mistake is fixed at planning time.
- STK500v2 and AVR109 follow avrdude's stk500v2.c and butterfly.c. The Mega
  writes every page (no skipping blank ones: the bootloader erases per page).
- Leonardo-class boards must be restarted into Caterina with a 1200 baud touch
  and then appear as a different USB device, which the browser only lets the
  user pick. The UI therefore does it in two presses and says so.
- STM32 needs BOOT0 high and a USB-serial adapter (8E1). USB-DFU and ST-Link
  are not implemented. It does a mass erase, which is what a single-program
  project wants, and says so.
- RP2040 copies the .uf2 to the RPI-RP2 drive with the File System Access API
  after checking INFO_UF2.TXT and the UF2 family. A UF2 drive can't be read back,
  so this one is reported as "copied", not "verified".
- ESP32 uses Espressif's esptool-js (loaded on demand, ~150 KB) and checks the
  chip name first. Only a merged image (bootloader + partitions + app at 0x0) is
  accepted, because an app-only image can't boot a blank chip; the build now keeps
  the merged .bin and never a bootloader/partition part as "the" artifact.
Everything is tested against simulated bootloaders written from the same specs,
so the tests prove the framing, ordering, refusals and read-back logic, not that
a given board behaves as documented.

## TD-38 · Emulators behind one Engine interface; 8051 written in-house
`Engine` (`features/simulation/engine.ts`) is what the Simulation panel needs:
pin names as the circuit file spells them, serial lines, pin toggles, simulated
time. `emulatorFor` (shared) picks the engine from the chip and the build file;
`createEngine` loads heavy ones on demand (RP2040 144 KB, 8051 12 KB).
- **RP2040** uses rp2040js. Pico programs call ROM routines, so the boot ROM
  (BSD-3, from the rp2040js demo) is vendored in `public/emulators/` with its
  licence note. Serial covers UART0/1 and USB CDC (what Serial.print uses on a
  Pico). rp2040js contains an `eval('require')` that only runs outside browsers,
  so the CSP (no eval) is not affected. Only the first core's work is modelled
  as rp2040js models it; PIO, I2C/SPI parts and ADC input aren't connected to anything.
- **8051** has no maintained JS emulator, so the core is ours, written from the
  MCS-51 manual and checked on real sdcc output. Timers see TCON/TMOD as they
  were when an instruction began, so a timer started by an instruction counts
  from the next one. The pins show output latches (a written 1 is "high").
- **Z80, 6502 and similar** are not offered: a bare CPU has no standard I/O, and
  inventing a memory map would produce results that look real but aren't.
- Circuit files must spell controller pins the way the chip's documentation does
  (D13, GP15, P1.0); the planner prompt now says so. GPIO15 is accepted for GP15.

## TD-39 · Sharing is a snapshot, not an open project
Project visibility (private/unlisted/public) was a trap: every module authorises
through `assertReadable`, so marking a project public would have let any member
read its assistant chats, uploads and files. Live projects are now owner-only and
`visibility` can't be patched. Sharing creates a *publication*: an immutable
copy of the project's text files, build score, hazards and verification level at
the moment the owner chose, kept in its own collections. Uploads, conversations,
test measurements, history, keys and email never enter it. Consequences:
- Updating is explicit (a new version); older versions stay readable and forkable.
- Withdrawing hides it from everyone but the author; forks keep their copy.
- Publishing needs a display name (never the email), a rights statement, a
  README, and an acknowledgement of any flagged hazard; hazards stay on the page.
- Forks arrive as drafts with origin "forked", a lineage record that can't be
  edited, and `docs/ATTRIBUTION.md` in the project so attribution travels with
  exports. View-only licences can't be forked.
- Comments are stored and shown as plain text. The author of a comment or of the
  publication can remove it. A tighter "social" rate limit covers comments,
  reports, forks and publishing.
## TD-40 · Verification is evidence-gated and never automatic
`VerificationService.assess` reads the project's own records: simulation runs in
Testing (simulated), a finished build plan with evidence attached (built), plus a
hands-on passing test (tested). The owner may record any level up to that, and
the level never moves by itself. At publish time the level is clamped to what the
records support then. "Reproduced" is impossible for the author: it needs a
report from a different member who forked that publication; any "failed" reports
stay visible beside it. This is a transparency feature, not certification.

## TD-41 · Web search results are evidence of what a page says, nothing more
Tools and equipment finds shops with a web search provider (Parallel, behind a
`SearchProvider` function type so it can become a plugin). The result is stored
as an offer with provenance `search_result`, the page URL, the excerpt and the
time. A price is recorded only when the excerpt contains exactly one amount with
a currency sign or code beside it; a page that mentions several gives no price
(it lists many products and picking one would be inventing). The offer is never
selected automatically: the person presses "Use this price", and the total
labels the source. Searching again replaces earlier search results and keeps
anything the person or a supplier supplied. The key is a per-user credential
like Mouser's (encrypted, never shown again), with an optional server default.
## TD-42 · The plugin system is designed before it is built
`docs/developers/plugins.md` records the extension points, the three tiers
(data-only, sandboxed browser, restricted server process), the permission
model and the rule that plugin output is validated, labelled and never changes
a project unconfirmed. Today's Mouser client, search function, AI adapters,
flash tables, emulators and toolchain recipes are shaped to be loaded through
those interfaces first, so third parties are not second-class later.

## TD-43 · Import is "bring it in as mine", not "restore it"
An import creates a new private project for the importer and re-validates
everything: paths with `filePathSchema`, structured files with their schemas,
uploads through the normal ingest checks (type by content, size). The manifest's
checksums detect edits made outside MEKNOVIA (reported, not blocked: a lecturer
may legitimately edit) but are not authenticity: nothing is signed. The claimed
evidence level is ignored, as with forks. ZIP handling is bounded before
decompression (entry count, declared expanded size). A review is an ordinary
project file (`review/feedback.json`) so it exports and versions like anything
else, and the owner can pull only that file from a returned ZIP.

## TD-44 · Circuit checks are wiring rules, and editing is a set of pure functions
`src/shared/circuit.ts` holds the part catalog, the edit operations (`connect`,
`disconnect`, `addComponent`, `removeComponent`) and `checkCircuit`. Operations keep
the document valid for any sequence of edits (property-tested: nets of two or more
pins, a pin in at most one net, no dangling references). Checks only flag common
mistakes; the UI says it is not a simulation. Net kind is inferred from pin names.

## TD-45 · The 3D wiring view estimates pin positions
Models have no pin geometry, so wire ends are spread along the top edge of each
part in pin order, and the UI says so. The step-by-step hints come from the nets,
not from the drawing, so they stay correct. Wires to parts without a 3D model are
counted, not hidden.

## TD-46 · Flowcharts are data with fixed parameters, compiled by one function
Blocks have validated parameters (identifiers, pins, integers, printable text), so
no chart content is emitted as raw code; the only free text is escaped. Charts are
one-way paths (no cycles), calls between charts are acyclic, and expansion is
bounded. The compiler is checked with `g++ -fsyntax-only` against a stub Arduino
header in tests; the real compile is the Firmware panel.

## TD-47 · Data-only plugins first, stored per user
Plugins are JSON validated by a strict schema (no entry points, HTTPS-only links,
at most 20 per user). They are installed per user, can be switched off, and
everything they add is labelled with their name. Code plugins stay a design.

## TD-48 · Agent output about hardware is a proposal and cannot claim measurement
The module explorer agent writes `hardware/modules.proposal.json`. Accepting it is
a user action. `sanitizeAgentModel` downgrades "measured" to "assumed", resets
condition to unknown, and drops regions that point at photos it was not given.


## TD-49 · The MCP server wraps the shared checks and touches nothing else
`src/server/mcp/index.ts` exposes `checkFileContent`, `checkCircuit`,
`connectionSteps`, `compileFlow`, `flashTargetFor`/`emulatorFor` and the part
catalog over stdio. It has no database, network, file or key access, and every
tool is read-only, so it is safe to auto-approve in `.kiro/settings/mcp.json` and
to ship as a Kiro power. File-format validation moved from the files service into
`checkFileContent` in shared, so the API and the MCP tool apply one rule. Agents
that need project data get it from the user, not from the server.

## TD-50 · Account deletion goes through the owning modules
`AccountService` deletes each project with `ProjectService.delete` (the same
cascade as deleting one project, including storage) and asks community, classes,
plugins, credentials and security to purge what they own. Teachers keep the
private copies of work a student handed in: those are the teacher's projects.
Deletion needs the password, a 2FA code when 2FA is on, and the word DELETE.

## TD-51 · S3 storage: write-once, checksums only when required
`S3Storage` implements the same contract as local disk (validated keys,
write-once, ranged reads, prefix delete) and is tested against a real S3 HTTP
server. Default SDK checksums are limited to `WHEN_REQUIRED` because the newer
CRC32 defaults break multipart uploads on many S3-compatible services. A
partly configured bucket stops start-up rather than silently using local disk.

## TD-52 · Open reading, moderated hiding, configured moderators
Published snapshots were always meant to be shared, so the catalogue and
publication reads no longer need a session (live projects stay owner-only, TD-39).
Moderators are configured by `MODERATOR_EMAILS` rather than a role editable in the
app, so nobody can grant themselves moderation. Moderation hides, never deletes,
and every decision notifies the author. Hidden work is a 404 for everyone except
its author and moderators. Notifications are written best-effort (a failure is
logged and never fails the action) and expire after 90 days.

## TD-53 · Retro CPUs are emulated inside one named, real machine each
A 6502 or Z80 has no on-chip I/O, so "emulate the CPU" says nothing about what
a program's pins and serial port are. Each engine models one widely built hobby
machine with a documented memory map: the Ben Eater 6502 breadboard computer and
the RC2014. `emulatorFor` names that machine and lists what it doesn't model, so
a C64 or ZX Spectrum program is never presented as working because the CPU runs.
Undocumented opcodes halt the 6502 rather than guessing.

## TD-54 · The demo is a scripted recording of the real app
`npm run demo:record` seeds a private database through the real API (compiling the
firmware in the sandbox) and drives Chrome through the story with captions. A
scripted recording is repeatable and can be re-shot after any change, and it can't
show a feature behaving differently from the shipped app. The one thing it cannot
produce for real, a device's serial log, is a sample and is labelled as one on screen.

## TD-55 · Web search is a fallback for parts prices, never an automatic choice
When Mouser fails or has no key, **Find cheapest parts** searches the web
(Parallel). A web result is stored as a `search_result` offer; its price is kept
only if the shop's excerpt states exactly one currency amount, otherwise it is
left blank. Only Mouser listings (`verified_listing`, with stock at the needed
quantity) are selected automatically; web offers wait for the user to pick one.
A search excerpt is not a checked listing (stock, price breaks and currency can be
wrong or stale), so auto-selecting it would present a guess as a price. The
conversion from search hits to offers lives in `modules/search/offers.ts` and is
shared with Tools and equipment.

## TD-56 · Totals never mix currencies
A line priced in a currency other than the price list's is left out of the
totals and named in a warning ("not in the total"), with the advice to enter
your own price in the list's currency. MEKNOVIA has no exchange-rate source,
and converting with a guessed rate would be an invented price. `priceCurrency`
and `priceListTotals` in `src/shared/schemas/project-files.ts` are the single
place this is decided; the editor, Engineering summary and CSV export use them.

## TD-57 · Containerised worker shares build folders by identical path
The worker starts compiler containers through the host's Docker socket and
bind-mounts its temporary build folders into them. A bind mount is resolved on
the host, so a folder that exists only inside the worker container mounts as
empty. Instead of copying files with `docker cp` (more moving parts, harder to
clean up after a crash), the Compose file mounts one host folder at the same
path inside the worker and sets `TMPDIR` to it, so every path the worker hands
to Docker is valid on the host too. Bare-metal installs are unaffected.
