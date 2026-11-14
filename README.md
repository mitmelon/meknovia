# MEKNOVIA

> Build what the world forgot. Invent what it hasn't seen.

MEKNOVIA is an engineering workspace for researching, designing, building,
programming, testing, and documenting real hardware projects: reconstructions,
original inventions, and restorations.

It is one full-stack TypeScript application. Fastify serves the API and the
React client, MongoDB stores data, and Redis/BullMQ runs background jobs.

Kiroween 2026 entry, category Resurrection. Built with Kiro: see
[KIRO_USAGE.md](./KIRO_USAGE.md) and the `.kiro/` directory (specs, steering,
hooks). Licence: MIT.

## Try it in two minutes

```bash
export SESSION_SECRET=$(openssl rand -hex 24)
docker compose -f docker-compose.deploy.yml up -d --build
docker compose -f docker-compose.deploy.yml exec web npm run demo:seed -- --yes
```

Open <http://localhost:4000> and sign in as `judge@meknovia.demo` with password
`meknovia-demo-2026` (also `student@` and `lecturer@meknovia.demo` for the
hand-in and marking flow). Without an AI provider or supplier key, those
features say they are unavailable; they never invent results. Firmware builds
need the toolchain images (see `.env.example`). Without the Docker images they
report that plainly. Not on Docker? Use the Setup section below, then
`npm run demo:seed`.

The demo password is public. Never seed a database with real users.

Implementation status: [PROJECT_STATUS.md](./PROJECT_STATUS.md).
Architecture decisions: [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md).

## Project layout

```
src/
  client/    React app (Vite, Tailwind, React Router, TanStack Query, Zustand)
  server/    Fastify app, modules (auth, projects, research, ai), queues, workers
  shared/    Zod schemas and constants used by client and server (@meknovia/shared)
tests/       Vitest integration tests (real app, isolated test database)
scripts/     dev.mjs: runs server and client together in development
```

One `package.json`, one lockfile, one `node_modules/` at the root.

## Requirements

- Node.js 20 or newer
- npm 10 or newer (comes with Node.js)
- MongoDB 8 and Redis 8

Start MongoDB and Redis with Docker if you don't have them locally:

```bash
docker compose up -d
```

## Setup

```bash
npm install
cp .env.example .env
```

`.env` works as-is for development. The API listens on port 4000 and the Vite
dev server proxies `/api` to it. If 4000 is taken, set `PORT` in `.env` and
update the proxy target in `vite.config.ts` to match.

AI providers are optional. Without one, the app works normally and AI-driven
features report that no provider is configured.

## Development

```bash
npm run dev          # Fastify (watch) + Vite (HMR on http://localhost:5173)
npm run dev:worker   # background jobs: research, file generation, sourcing, firmware builds
```

Open <http://localhost:5173>. Vite proxies `/api` to the Fastify server.

Individual processes: `npm run dev:server`, `npm run dev:client`.

## Tests and checks

```bash
npm run typecheck
npm test         # needs MongoDB and Redis running
```

Tests use the `meknovia_test` database and a separate Redis queue prefix. The
test helper refuses to run against any other database.

Browser end-to-end test (real Chrome, production build):

```bash
npm run build && npm run test:e2e   # CHROME_PATH=/path/to/chrome to override
```

Screenshots are written to `/tmp/meknovia-e2e` (or `E2E_SCREENSHOTS`).

## AI providers (optional)

Set one or more in `.env` as server defaults. Keys stay on the server.

| Provider | Variable | Models used |
| --- | --- | --- |
| Google Gemini | `GOOGLE_API_KEY` | `gemini-3.8-flash`, `gemini-3.5-flash-lite` |
| Meta Model API | `META_API_KEY` | `muse-spark-1.3`, `muse-ember-1.0`, `muse-image-1.0` (concept images) |
| Amazon Bedrock | `BEDROCK_API_KEY`, `BEDROCK_REGION` | `global.anthropic.claude-sonnet-5-5`, `global.amazon.nova-2-lite-v1:0` |
| OpenAI-compatible | `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL` | your choice |
| Anthropic | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | your choice |

Users can add their own keys in **Settings → Your API keys**. A user's key
overrides the server default for that user only. A custom base URL for
OpenAI-compatible providers must be https and public: private and loopback
addresses are refused so the server can't be pointed at internal services
(`ALLOW_PRIVATE_PROVIDER_URLS=true` lifts this for a trusted local setup). Saved keys are encrypted
(AES-256-GCM, see `ENCRYPTION_KEY`), used only by the server, and never
returned to the browser (only the last 4 characters are shown).

Kiro models aren't supported: there's no public inference API for them.

## Project files

Every project has an editor-style file tree: spec (`README.md`), price list
(`bom/price-list.json`), circuit (`hardware/circuit.json`), 3D assembly and
printable enclosure (`cad/assembly.json`), and firmware (`firmware/…`).
Files are revisioned (last 50 kept). Saves are rejected if someone saved a
newer revision in the meantime. **Generate files** asks the AI to draft them;
without a provider it writes empty starter templates, never invented content.
The assistant proposes files; nothing is written until you click **Save to
file** and confirm. **Export** downloads the whole project as a ZIP.

Parts pricing uses the Mouser Search API (`MOUSER_API_KEY`, or a user key):
real listings, cheapest in-stock offer at your quantity, with buy links.
Without a key, prices stay blank; you can always type your own.

## Firmware, any hardware

MEKNOVIA has no list of supported boards. **Firmware → Identify hardware**
sends the brief, research, circuit, parts list, and any photos or datasheets
you uploaded to the AI agent. It works out what the hardware is (an Arduino,
an ESP32, an 8052 trainer, a Commodore 64, a PIC…), then writes
`firmware/build.json`: the hardware, the toolchain to build it, the source
files, and flashing steps for that hardware. Before trusting any of it, the
config is checked against the real toolchain (core exists, board id exists,
tools installed) and the real error is fed back to the agent until it passes.

Three sandboxed toolchains cover most hardware (build the images once):

```bash
docker build -t meknovia/arduino-cli:1.6.0 infrastructure/docker/arduino-cli      # any Arduino core / board-manager URL
docker build -t meknovia/platformio:6.2.0 infrastructure/docker/platformio        # any PlatformIO registry platform
docker build -t meknovia/native-toolchains:1 infrastructure/docker/native         # SDCC (8051/Z80/STM8/PIC), cc65 (6502), gputils, avr-gcc, arm-none-eabi, nasm…
```

Cores and platforms install on demand the first time a project needs them
(ESP32 is about 1 GB) into a cached volume. Compiling runs with no network,
a read-only root, CPU/memory/process limits and a timeout. If hardware can't
be built here (proprietary-only toolchains, discrete logic, relays), the
config says so and explains why, with manual steps. Add tools to the native
image's Dockerfile to widen what it covers.

If no AI provider is configured, you can still write `firmware/build.json`
yourself and use **Check toolchain** and **Build**.

**Simulation** has two clearly labelled modes:

- **Flow:** an illustrative animation of how parts connect. It isn't
  electrical simulation.
- **Run firmware:** runs the built `.hex` on an emulator. Today that is the
  ATmega328P family (avr8js: GPIO, Serial, timers). Other chips show "no
  emulator yet". Results are saved as test records marked `simulation` /
  inconclusive until verified on real hardware.

3D parts come from dimensions the agent takes from datasheets (`shapes` /
`size` in `cad/assembly.json`, marked datasheet, measured or estimated), so
obscure and obsolete parts can be modelled. A few built-in models exist as
optional shortcuts.

## Build studio

**Build** turns the project into stages and steps you work through. The plan
is a project file (`build/plan.json`), so it is revisioned and editable like
the rest. **Plan with the agent** writes it from this project's own spec,
circuit, parts list, firmware and test plan: small steps with instructions,
parts and tools, what you should see, a checklist, which photo to take, and a
safety note rated none, caution or danger. Without an AI provider you can start
an empty plan and write it yourself.

You set each step's status (to do, doing, done, skipped, blocked), tick the
checklist, add notes, and attach photos or videos as evidence. Nothing is ever
marked done for you, and a photo is evidence, not verification. A step marked
danger can't be started or finished until you acknowledge its safety note (the
server enforces this, not just the page). The assistant knows which step you
are on, and **Ask the assistant to look** sends your evidence photo with the
step's expected result. Re-planning keeps your progress on steps whose ids are
unchanged, and the exported dossier lists progress and evidence.

## Account security

Settings lets users change their password (other sessions are signed out) and
turn on two-factor authentication with an authenticator app (TOTP) plus
single-use recovery codes. Login and 2FA attempts are rate limited.

## Building with camera and voice

In the project assistant you can:

- Turn on the camera, attach a frame or a short clip (≤30 s), or attach the
  current frame with every message. Captures are saved as project uploads.
- Talk to the assistant and hear its replies. Speak to interrupt it, and say
  "continue" to resume.

Voice works two ways, chosen in the voice menu (next to the microphone):

- **Browser:** the Web Speech API. Free, but not in every browser (Firefox has
  no speech recognition), and Chrome sends recognition audio to Google's
  speech service.
- **AI provider:** your provider's speech models, through the server. Speech to
  text: Gemini, OpenAI (`gpt-transcribe`) or Meta (`muse-voice-transcribe-1.0`).
  Text to speech: Gemini (`gemini-3.8-flash-tts`) or OpenAI. Meta has no
  text-to-speech model. Each spoken turn is sent to the provider and not
  stored by MEKNOVIA. Works in any browser that can record audio.

"Automatic" uses the browser when it can and falls back to the provider.
OpenAI-compatible servers need their speech models named in Settings. Use
headphones for the smoothest interruptions: the provider path listens for
your voice over the assistant's, and speakers can feed back into the mic.
Camera and microphone need `localhost` or HTTPS.

## Hardware

Projects can connect a USB-serial board (Arduino, ESP32/ESP8266, Pico, STM32,
USB-UART adapters) from the **Hardware** section through Web Serial. This
needs Chrome, Edge or Brave on desktop, over `localhost` or HTTPS. Flashing
the built file from the browser isn't available yet. Download it from the
build and follow the flashing steps written for your hardware.

## Production

```bash
npm run build        # typecheck + client bundle to dist/client
SESSION_SECRET='<at least 16 random characters>' npm start
SESSION_SECRET='<same secret>' npm run worker   # separate process, same app
```

`npm start` serves the client and `/api/v1` from one Fastify process. The
server refuses to start in production without `SESSION_SECRET`. Health check:
`GET /api/v1/health`.

### Linux deployment outline

1. Install Node.js 20+, MongoDB, and Redis (or use managed services).
2. Clone the repository, run `npm ci` (exact lockfile install) and `npm run build`.
3. Provide environment variables (see `.env.example`), at minimum
   `NODE_ENV=production`, `SESSION_SECRET`, `MONGODB_URI`, and `REDIS_URL`.
4. Run `npm start` and `npm run worker` as two services (e.g. systemd units)
   with restart-on-failure.
5. Put a reverse proxy (nginx/Caddy) in front for TLS. Proxy everything to the
   Fastify port.
