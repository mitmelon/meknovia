# MEKNOVIA — Project Status

_Last updated: 2026-11-13_

**Current phase:** Phase 1 is complete. The Phase 2/3 engineering workspace is
built: project files, price list, circuit, 3D/enclosure, agent-configured
firmware builds for any hardware, simulation, tests, troubleshooting, export,
BYO keys (with SSRF protection), Bedrock, 2FA, and camera and voice (browser
or AI-provider speech) in the assistant. The build studio is in. Flashing from the browser hasn't been started.

"Verified" means checked by automated tests (124 unit/integration tests plus 20
real-browser steps in Chrome, including camera, voice and the build studio) or against the running app.

## Completed and verified

| Area | What works | Verified by |
| --- | --- | --- |
| Single application | One root `package.json`, one lockfile, one `node_modules/`; `src/{client,server,shared}` | File tree |
| Build | `npm run build`: strict typecheck plus a production Vite bundle. Monaco, three.js, React Flow and avr8js load only when a panel needs them | Build |
| Auth and onboarding | Register, login, logout, session restore, onboarding, profile | Integration and browser tests |
| **Password change** | Requires the current password. Signs out every other session | Integration tests |
| **Two-factor auth** | TOTP (RFC 6238) with a QR code, 10 single-use hashed recovery codes, replay protection, disable/regenerate. Login becomes password → code. Login and 2FA are rate limited (10 failures / 15 min → 429) | Integration tests; browser test enrols and logs in with a code |
| **Your API keys** | Per-user keys for Gemini, Muse, Bedrock, OpenAI-compatible, Anthropic and Mouser. Encrypted at rest (AES-256-GCM), never returned (last 4 only), override server defaults for that user only. **Test** makes one minimal real call | Integration tests; browser test saves and removes a key |
| **Amazon Bedrock** | Converse API with a Bedrock API key; text, images, PDFs | Unit tests (mocked HTTP) |
| Projects | CRUD, search, timeline, cascade delete (including files, builds, stored binaries) | Tests |
| Authorization | Other users get 403 on every project resource | Tests |
| Uploads | Photos, sketches, PDFs, source, video up to 500 MB, content sniffing, range reads | Tests and browser |
| Research jobs | BullMQ worker, retries, idempotency, honest no-provider outline | Tests |
| **Project files** | Editor-style tree and tabs, Monaco editor, revisions (50 kept) with history and restore, optimistic concurrency (409 on stale saves), schema validation of structured files, verification status (draft → generated → compiled → simulated → user verified; any edit resets to draft) | Integration and browser tests |
| **Generate files** | AI drafts spec, price list, circuit and assembly/enclosure, each validated before it's written; then the hardware agent (below) sets up firmware. Without a provider: empty, labelled starter templates, never invented content | Tests; browser test (template path) |
| **Price list** | Editable table: quantity, owned, your own price, supplier choice, buy links, totals with an "unpriced" count. **Find prices** uses the Mouser Search API: cheapest in-stock offer at your quantity, top 3 offers kept, provenance and timestamp. AI-invented prices are discarded. No key → 503, nothing estimated. When Mouser fails or has no key, it falls back to Parallel web search: a web price is kept only if the shop's excerpt states exactly one amount, and is never chosen for you | Tests (mocked Mouser, mocked web search); live Parallel run: 9 of 9 parts found |
| **Circuit view** | React Flow diagram from `hardware/circuit.json` with net colours and labels | Browser test (3 wires drawn) |
| **3D view and enclosure** | three.js parametric parts (boards, LEDs, resistors, sensors, motors, batteries, displays…; labelled representative), click to inspect, explode slider. Enclosure base/lid with real holes, **STL export** for 3D printing | Browser screenshots |
| **Firmware, any hardware** | No board list. The agent identifies the hardware from the brief, photos and datasheets and writes `firmware/build.json` (hardware, toolchain, sources, flashing steps for that hardware). Toolchains: arduino-cli (any core/board-manager URL), PlatformIO (any registry platform), native cross-tools (SDCC, cc65, gputils, avr-gcc, arm-none-eabi, nasm…), or an honest "no automated build". Cores install on demand into cached volumes; compiles run offline, read-only, resource-limited. Configs are checked against the real registries and the real errors are fed back to the agent (3 attempts) | Real builds in tests: Uno (arduino-cli), ATmega8 via a third-party core, 8051 (SDCC and PlatformIO), Commodore 64 (cc65); planner repair loop; browser test |
| **Simulation** | _Flow_: illustrative animated wires (labelled as such). _Run firmware_: the built `.hex` on an emulated ATmega328P (avr8js): GPIO, Serial, timers, chosen from the identified chip, not a board list. Other chips: "no emulator yet". Saved as a test record (`simulation`, inconclusive) | Browser test: Serial printed `ready`, D13 toggled, result recorded |
| **Testing and troubleshooting** | Test records (pass/fail/inconclusive, measurements, source). Issues with an AI diagnosis checklist (honest when unavailable), check status, resolution | Integration tests |
| **Export** | ZIP of all project files, uploads and the latest research | Integration tests |
| **Voice (provider speech)** | Speech-to-text: Gemini, OpenAI `gpt-transcribe`, Meta Muse Voice. Text-to-speech: Gemini TTS, OpenAI. Users' own keys first; OpenAI-compatible servers get user-named speech models. Mic capture with voice detection → 16 kHz WAV, replies spoken in chunks with prefetch, barge-in and resume, honest "unavailable" with the reason | Unit tests (formats, WAV, VAD helpers), integration tests, browser test with fake mic + stub provider |
| **Provider URL safety** | A user's custom base URL must be https and resolve only to public addresses; re-checked whenever saved settings are used | Unit + integration tests |
| **Build studio** | Plan = `build/plan.json` (validated, revisioned; written by the agent from the project's own files, or by you). Stages, steps, checklists, evidence hints, safety rating per step. Progress is separate data set only by the builder: status, notes, checklist, photo/video evidence (project uploads only), safety acknowledgement. Danger steps can't be started or finished without acknowledgement (server-enforced). Re-planning keeps progress for unchanged step ids. Assistant sees the current step; export lists progress | 14 integration tests (incl. concurrent writes), browser test: agent plan → step with note and photo → danger gate → assistant context |
| **Assistant** | Per-project chat with brief, research, file list, the open file's content (12 KB), hardware and serial output. Code blocks marked `// file: <path>` get **Save to file**, which needs confirmation and saves as a draft revision | Unit tests (parsing); browser (no-provider state) |
| IDE interface | Explorer, tabs, panels, command palette, shortcuts, tooltips, status bar | Browser test and screenshots |

## Built, not verified

- **Real AI, Bedrock and Mouser calls.** No keys are configured here. Request
  formats follow the providers' published docs and are tested against mocked
  responses. Use **Settings → Test** with real keys before relying on them.
- **Real provider calls** (speech included). Request formats for Gemini, OpenAI
  and Meta speech follow their published docs and are tested against mocked
  HTTP and a local stub provider. No real keys were available.
- **Provider voice with a real microphone, speakers and room echo.** The full
  loop (VAD → transcription → reply → speech → interruption → resume) runs in
  real Chrome with a fake microphone and camera, and works. Echo from laptop
  speakers is mitigated (echo cancellation, a higher threshold while the
  assistant talks) but not tested; headphones are the safe choice.
- **Browser speech engine** (Web Speech) in a real browser with a person
  speaking: the text helpers are unit tested, the engine itself isn't.
- **Physical hardware.** Web Serial wasn't exercised with a real board.
- **Large uploads** and **mobile layout**.

## Recently added
- Password reset and email confirmation by SMTP (off, and honestly reported as off, until `SMTP_URL` is set). Tested with an in-memory mailer; no real mail server was used.
- Buildability score (Overview): parts priced and in stock, valid circuit, firmware compiled and not stale, build plan. Computed from real records; saved on the project.
- Component alternatives: live Mouser listings per parts-list line, and a swap that re-plans the build when an AI provider exists. The circuit and firmware are not edited by a swap.

- Browser upload, chosen by `flashing.protocol` in build.json and checked against the chip named there: STK500v1 (Uno/Nano/Pro Mini), STK500v2 (Mega 2560), AVR109 (Leonardo/Micro), STM32 system bootloader over a USB-serial adapter, UF2 drive (RP2040), Espressif ROM bootloader through esptool-js (ESP32 family, merged image). Each checks the chip first; all but UF2 verify after writing. **Tested only against simulated bootloaders (and a mocked esptool-js); not yet tried on real boards.** Protocol details were checked against avrdude's stk500v2/butterfly sources and stm32flash; they have not been checked on hardware.

- Emulators: ATmega328P family (avr8js), **RP2040** (rp2040js: runs real arduino-pico firmware including USB serial, through the vendored boot ROM) and **8051/8052** (own core: full instruction set, ports, timers 0-2, UART, interrupts). The 8051 core ran sdcc-compiled code (8/16/32-bit math, library routines, UART) correctly; the RP2040 ran a real arduino-pico sketch built by the app's own pipeline. Neither has been compared with real chips.

- **Knowledge network (Phase 5):** publish a snapshot (licence, category, hazards acknowledged, versions), Discover catalogue with search/filters, fork with attribution and lineage (nothing inherits verified status), comments, independent "I built it" reports, and evidence-based verification levels (proposed, simulated, built, tested; "reproduced" only from someone else's report). Live projects are now owner-only: the old per-project `visibility` setting (which would have exposed every resource of a "public" project) is gone.

## Not implemented

- Browser upload for boards that need a debug probe (ST-Link/SWD/JTAG), STM32 USB-DFU, ESP8266, RP2350, nRF and retro hardware. These keep the written steps.
- Emulating other chips: ESP32 (no usable in-browser emulator), STM32, ATmega2560/32U4 and other AVRs beyond the 328P family, PIC, and 6502/Z80 machines other than the Ben Eater-style and RC2014-style computers. These get the flow view, not a firmware run.
- Suppliers other than Mouser.
- Device diagnostics over USB or a debug probe (serial-log diagnostics are built).
- Plugins that run code (suppliers, emulators, AI providers, panels) and their sandbox; only data plugins exist (6.4, 6.5).
- A school or admin tier for classes.
- Text-to-speech through Meta (no such model) or Bedrock. Speech through Anthropic or Bedrock.
- **Kiro models.** There's no public Kiro inference API.

## Known issues

1. The lazy Monaco chunk is 2.7 MB (700 kB gzip). It loads only when a file
   opens.

## Required external tools

Node.js ≥ 20, npm ≥ 10, MongoDB 8, Redis 8. Docker plus the compiler image
(three images; see the README)
for firmware builds. Chrome/Edge for Web Serial, voice and the e2e test.

## Next tasks

1. Smoke-test Gemini, Muse, Bedrock and Mouser with real keys, then exercise
   camera and voice in Chrome with a provider configured.
2. Try alternatives and swaps against the real Mouser API (only tested with a stubbed supplier).
3. Try browser upload on real boards (Uno, Mega, Leonardo, an ESP32, a Pico, a Blue Pill with a serial adapter).
4. Security baseline beyond auth: rate limits on AI/compile endpoints, secure
   headers, CSRF.

## Recently added (tools and documentation)
- **Tools and equipment** (Tools section): tools come from the parts list and the build plan; *Find where to buy* uses Parallel web search with the user's own key (or `PARALLEL_API_KEY`). A price is recorded only when a page's excerpt states exactly one, shown with its words and time; nothing is used until the user chooses it. Tested against a stubbed Parallel service and in a real browser; **not yet tried against the live service**.
- **Declared hazards** can now be set when creating a project and on the Overview (previously nothing could set them, so hazard warnings and the publish acknowledgement never triggered outside tests).
- **Documentation** (`docs/`, GitBook layout with `.gitbook.yaml`): vision, getting started, learning path, user guide, educators, developers, reference, roadmap, plugin design.
- Default API port is now 4000 everywhere (it was 3000 in `.env.example` while the dev proxy used 4000).
- **Planned, not built** (see the spec, Phase 6): plugin system, interactive circuit builder, guided 3D wiring, flow-chart visual programming, hardware explorer and device diagnostics.

## Hackathon tooling

- License: MIT (`LICENSE`, `package.json`).
- Kiro hooks in `.kiro/hooks/`: no-secrets-in-commits (script verified to block a staged fake key), typecheck-after-task, honest-status-on-stop, schema-change-checklist. Only the no-secrets script was run by hand. The hooks themselves have not been observed firing, because hooks load at session start.
- Property-based tests (fast-check) in `tests/unit/flashers.test.ts`: Intel HEX round trip, MD5, uploaders on fake boards, price extraction. They pass.
- Not yet done: demo seed, deploy Dockerfile, KIRO_USAGE.md, demo script.

## Recently added (builders)

Built and checked by tests, including real-browser tests for each:
- Circuit builder: add parts, drag to wire, delete, save; rule checks; unit and property tests; e2e (`tests/e2e/circuit.e2e.ts`).
- 3D wiring view: wires, labels, click to zoom, step-by-step hints (asserted in `journey.e2e.ts`). Wire ends are approximate.
- Flowcharts: editor, compiler to Arduino C++, "use as main firmware"; unit tests (compiled with g++ against a stub header), property tests, e2e (`flow.e2e.ts`). The sketch has not been compiled for a real board by these tests.
- Data-only plugins: Settings tab, API, parts in the circuit builder; integration and e2e tests.
- Module explorer: module model, manual editing, photo regions, agent proposals. The agent path is tested with a fake provider; it has not been run against a real AI provider.

Not built: device diagnostics (reading a connected device, finding a failing part), code plugins, a flowchart stepper.
Agent tooling: MCP server (`npm run mcp`, six read-only tools over the shared checks), tested in memory and as a stdio process; `.kiro/settings/mcp.json`; custom agents `hardware-reviewer` and `meknovia-developer` in `.kiro/agents/`; Kiro power `powers/meknovia-hardware`. Verified in a Kiro session: the MCP tools load and answer, the hardware-reviewer agent runs with them, the no-secrets hook blocked a commit containing a fake key, and the Stop hook fires. Not yet observed: the Kiro power (needs installing from the Powers panel), the PostTaskExec and PostFileSave hooks. A running MCP server must be restarted from the MCP panel to pick up code changes.
Deployment: `npm run demo:seed`, `Dockerfile` (image builds), `docker-compose.deploy.yml` (config validates). Not deployed to a public host.

## Device diagnostics (serial)
Built and tested: problem reports attach the serial log; `analyzeDeviceLog` finds known failure messages (unit and property tests); findings and the AI diagnosis point at modules from `hardware/modules.json` (integration test with a fake provider; invented module ids are dropped); "Mark suspect" in the browser (e2e). The capture and reset run only with a real board and have not been tried on one.

## Classes
Built and tested: create, join by code, hand in (teacher copy via the importer), return feedback, remove a student (integration test with access checks; two-browser e2e). Join and hand-in routes are rate limited. Not verified: classes with many students or large projects.

## Account data and storage
Built and tested: account export and deletion (integration test checks every collection is cleared for the user and another user's data survives); Settings UI. S3 adapter: the same contract test runs on local disk and on Adobe S3Mock (a real S3 HTTP server in Docker), including a 6 MB multipart upload and prefix deletion. Not verified against AWS S3, MinIO, R2 or B2 themselves. Local files are not migrated when switching to S3.

## Community: moderation, following, notifications, open reading
Built and tested: integration tests (following filter, notifications never sent to yourself, flags one per person, moderator-only queue, hide/restore/remove-comment and the author's view of hidden work) and a four-session browser test (signed-out reader, member, author, moderator). Email notifications are not sent; notifications are in-app only.

## Components page
Built and tested: live supplier search (integration test against a stubbed Mouser API; 503 without a key), chip check and parts list (e2e). The Library page was folded into Discover (`/app/library` redirects). Fixed: a Mouser stock of "0" was read as "unknown" instead of "out of stock".

## 6502 emulator
Built and tested: NMOS 6502 core (151 documented opcodes, decimal mode, cycle counts) in a Ben Eater-style computer; exhaustive binary ADC/SBC check, documented BCD cases, and a ROM assembled by ca65/ld65 in the native toolchain image producing ACIA serial text and a blinking VIA pin. Not tested on a physical 6502 board.

## Z80 emulator
Built and tested: Z80 core (main, CB, ED, DD/FD and DDCB/FDCB tables, interrupt modes) in an RC2014-style computer; exhaustive 8-bit ALU flag check, DAA, index registers, block moves, interrupts, and a C program compiled by SDCC -mz80 (printf over the ACIA, recursion, 32-bit arithmetic, initialized globals). Undocumented flag bits 3/5 are not modelled. Not tested on a physical RC2014.

## UI review
Screens checked by eye from browser-test screenshots: Components, Moderation, Classes (teacher and student), Plugins, notifications popover, account deletion, signed-out publication, flowchart stepper, module explorer, troubleshooting with a device log. Fixed: a clicked icon button re-showed its tooltip because focus opened it (now only keyboard focus does), which covered the notifications popover. Added a browser test for downloading data and deleting the account.

## Running the production build locally
`npm start` refuses to start without `SESSION_SECRET` (by design). The error now says how to create it and `ENCRYPTION_KEY`, and the install guide gives the two commands. Checked: with both set, `npm start` serves the app and API on port 4000 (health, app page, Discover and sign-up) and `npm run worker` starts. Known limit: the secure session cookie works on `http://localhost` but not over plain HTTP from another device.

## Plugin authoring with Kiro, and the demo
- `validate_plugin` (MCP), `npm run plugin:check`, the plugin-author agent, `.kiro/steering/plugins.md` and the author-plugin skill. Tested: unit tests for the check and the MCP tool; the agent was run twice in a Kiro session and produced a plugin that passes the check. Not observed: the steering file being included on file match; the plugin-check save hook was not created because a user permission rule denies writing it.
- Plugin parts can carry datasheet links (`docs`), shown on the Components page.
- 3D labels keep a constant on-screen size (they used to grow huge when zoomed onto a small part).
- `npm run demo:seed` now onboards the demo accounts (before, a judge signing in landed on the onboarding form), compiles the firmware, adds a repair project with a labelled sample device log, a class with a marked hand-in, and the BME280 plugin. Idempotent: checked by seeding twice.
- `npm run demo:record` recorded the full tour from the real app (1:52, 1440x900); frames were checked by eye. The ESP32 log in it is a labelled sample.
- The engineering agent gets one correction round when its circuit fails the wiring checks (tested with a stubbed model). A loosely written `board` ("arduino-uno" for a part typed "Arduino Uno R3", or the part's id) is repointed when exactly one component matches (unit-tested); the retry prompt lists the real component types. In the next two live Muse Spark runs the circuit was saved.
- Price totals no longer add a price in another currency as if it were the list's currency (a £24.95 web offer used to count as $24.95). Such lines are left out of the total and named in a warning, in the editor, the Engineering summary and the CSV export. There are no exchange rates, so nothing is converted (TD-56, unit-tested).
- The module explorer defaults to your own uploaded photos; an AI concept render is offered last (checked in a recorded take, not by an automated test).
- A retried firmware build replaces its own artifact instead of failing on the write-once store with EEXIST (tested by rerunning a real compile job).
- Live agents verified with real keys in a dry run: Muse Spark research, file generation, build plan, module explorer, hardware identification; Muse Image concept render; Parallel parts search. The Mouser key in `.env` was rejected by Mouser ("Invalid unique identifier"), so live Mouser is still unverified.
- `npm run demo:record` v2 drives the real agents live, shows their waits as labelled time-lapses and adds narration made offline with Piper (voice en_US-joe, CC0). Its final edit now runs in one streaming ffmpeg pass (peak 380 MB measured; the old cut-and-join edit buffered many GB of raw frames). Two complete v2 takes were recorded with live Muse Spark and Parallel (2:42 and 2:50, all scenes; frames checked by eye, audio checked with ffmpeg level and silence detection, not by ear). A scene whose agent output can't be shown is skipped and listed instead of stopping the recording. The video now runs in three parts: what MEKNOVIA is, how Kiro built it (cards quoting the real `.kiro` files), and resurrection (a seeded 1975 MOS 6502 ROM, assembled with xa in the sandbox and run on the emulator, then the 1844 telegraph rebuilt live by the agents). Latest take: 2:51, all scenes, frames checked by eye.
- `npm run demo:seed` adds the Ben Eater 6502 project and compiles its ROM (checked on a scratch database: build succeeded).
- **Docs link added to landing page and app header** (commit `582a605`): a "Docs" link in the landing nav and a book icon in the app header both open `https://zionmatrix.gitbook.io/meknovia/` in a new tab. Build passes. Browser rendering not checked.
- **Hackathon assets generated (local only, gitignored):** logo PNGs in 10 sizes and formats rendered from the app's own SVG mark (docs/hackathon/brand/), 40 dashboard screenshots converted from WebP to PNG (docs/hackathon/screenshots/), a Devpost project story (devpost-story.md), a form guide for all fields (devpost-form.md), a blog post (BLOG_POST.md and BLOG_POST.txt), and an HestiaCP deploy guide. These are in docs/hackathon/ which is gitignored and stays on this machine.
- **A fresh clone from GitHub couldn't start until commit `e926e39`.** `.gitignore` patterns meant for local data (`build`, `uploads/`, `storage/`) also matched source folders, so `src/server/modules/{build,uploads}`, `src/server/storage` and `src/client/features/build` (14 files) were never committed. The patterns are now anchored to the repository root. Checked with a fresh clone: `npm ci`, `npm run typecheck` and `npm run demo:seed` pass, the dev server starts, and the judge account signs in and sees the three demo projects. Firmware was not compiled in that check, because the compiler images aren't on this machine.
- **Docker Compose hosting fixed and verified on this machine:** firmware builds used to fail when the worker ran in a container, because the compilers were given folders that exist only inside the worker. The worker now uses a build folder mounted at the same path on the host (`MEKNOVIA_BUILD_DIR`, TD-57). The image now includes `examples/` (the demo seed needs it). The web port listens on `127.0.0.1` by default, and the Meta keys are passed through. Checked with the full stack: health ok, `demo:seed -- --yes` completed, and the containerised worker built both demo firmwares. Deployed and reachable at https://meknovia.zionmatrix.com (HestiaCP server). Health endpoint, login and demo projects not verified by me — URL and credentials provided by the user.
