# MEKNOVIA — Project Status

_Last updated: 2026-11-12_

**Current phase:** Phase 1 is complete. The Phase 2/3 engineering workspace is
built: project files, price list, circuit, 3D/enclosure, firmware compile,
simulation, tests, troubleshooting, export, BYO keys, Bedrock, 2FA, and camera
and voice in the assistant. The guided build studio (Phase 2.5) and flashing
from the browser haven't been started.

"Verified" means checked by automated tests (83 unit/integration tests plus an
11-step real-browser journey in Chrome) or against the running app.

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
| **Generate files** | AI drafts spec, price list, circuit, assembly/enclosure and firmware, each validated before it's written. Without a provider: empty, labelled starter templates, never invented content | Tests; browser test (template path) |
| **Price list** | Editable table: quantity, owned, your own price, supplier choice, buy links, totals with an "unpriced" count. **Find prices** uses the Mouser Search API: cheapest in-stock offer at your quantity, top 3 offers kept, provenance and timestamp. AI-invented prices are discarded. No key → 503, nothing estimated | Tests (mocked Mouser) |
| **Circuit view** | React Flow diagram from `hardware/circuit.json` with net colours and labels | Browser test (3 wires drawn) |
| **3D view and enclosure** | three.js parametric parts (boards, LEDs, resistors, sensors, motors, batteries, displays…; labelled representative), click to inspect, explode slider. Enclosure base/lid with real holes, **STL export** for 3D printing | Browser screenshots |
| **Firmware compile** | arduino-cli 1.6 in Docker: no network, read-only, 1 GB RAM, 1 CPU, 256 pids, all capabilities dropped, timeout. Compiles the exact file revisions recorded at queue time; the `.hex` is stored as a project artifact. Real error logs on failure | Tests + browser: a blink sketch compiles to 1958 bytes |
| **Simulation** | _Flow_: illustrative animated wires (labelled as such). _Run firmware_: the compiled `.hex` running on an emulated ATmega328P (avr8js): GPIO, Serial and timers; pins light the circuit and 3D parts. Save as a test record (`simulation`, inconclusive) | Browser test: Serial printed `ready`, D13 toggled, result recorded |
| **Testing and troubleshooting** | Test records (pass/fail/inconclusive, measurements, source). Issues with an AI diagnosis checklist (honest when unavailable), check status, resolution | Integration tests |
| **Export** | ZIP of all project files, uploads and the latest research | Integration tests |
| **Assistant** | Per-project chat with brief, research, file list, the open file's content (12 KB), hardware and serial output. Code blocks marked `// file: <path>` get **Save to file**, which needs confirmation and saves as a draft revision | Unit tests (parsing); browser (no-provider state) |
| IDE interface | Explorer, tabs, panels, command palette, shortcuts, tooltips, status bar | Browser test and screenshots |

## Built, not verified

- **Real AI, Bedrock and Mouser calls.** No keys are configured here. Request
  formats follow the providers' published docs and are tested against mocked
  responses. Use **Settings → Test** with real keys before relying on them.
- **Camera in the assistant.** Live preview, frame snapshots, ≤30 s WebM clips,
  "attach the current frame with each message". It typechecks and builds, but
  the controls only enable when an AI provider is configured, so the browser
  test can't reach them yet.
- **Voice conversation.** Web Speech recognition and synthesis, sentence-by-
  sentence speech, barge-in (speaking two or more words stops the reply),
  "continue" to resume. Text helpers are unit tested. The microphone flow
  hasn't been run in a browser. In Chrome, recognition audio goes to Google's
  speech service, and Firefox doesn't support it.
- **Physical hardware.** Web Serial wasn't exercised with a real board.
- **Large uploads** and **mobile layout**.

## Not implemented

- Guided build studio: stages, steps, progress (Phase 2.5).
- Flashing from the browser. Today you download the `.hex` and flash with
  arduino-cli/avrdude.
- Compiling for ESP32, ESP8266, RP2040 and STM32 (their cores aren't in the
  image; the UI says so).
- Emulating boards other than ATmega328P (Uno/Nano).
- Component alternatives and buildability score.
- Suppliers other than Mouser.
- Password recovery and email verification.
- Rate limiting beyond login/2FA, CSRF tokens, secure headers.
- S3 storage adapter (local disk is used).
- Publishing, forking, community, discovery (Phase 5).
- **Kiro models.** There's no public Kiro inference API.

## Known issues

1. The lazy Monaco chunk is 2.7 MB (700 kB gzip). It loads only when a file
   opens.

## Required external tools

Node.js ≥ 20, npm ≥ 10, MongoDB 8, Redis 8. Docker plus the compiler image
(`docker build -t meknovia/arduino-cli:1.6.0-avr infrastructure/docker/arduino-cli`)
for firmware builds. Chrome/Edge for Web Serial, voice and the e2e test.

## Next tasks

1. Smoke-test Gemini, Muse, Bedrock and Mouser with real keys, then exercise
   camera and voice in Chrome with a provider configured.
2. Build studio: stages and steps from the generated spec, progress, photo
   evidence per step from the camera.
3. Browser flashing for AVR (Web Serial + STK500), then ESP32 cores in the
   compiler image.
4. Security baseline beyond auth: rate limits on AI/compile endpoints, secure
   headers, CSRF.
