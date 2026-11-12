# MEKNOVIA

> Build what the world forgot. Invent what it hasn't seen.

MEKNOVIA is an engineering workspace for researching, designing, building,
programming, testing, and documenting real hardware projects: reconstructions,
original inventions, and restorations.

It is one full-stack TypeScript application. Fastify serves the API and the
React client, MongoDB stores data, and Redis/BullMQ runs background jobs.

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

`.env` works as-is for development. If port 3000 is taken on your machine, set
`PORT` in `.env` and update the proxy target in `vite.config.ts` to match.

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
overrides the server default for that user only. Saved keys are encrypted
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

## Firmware compile and simulation

Firmware compiles with arduino-cli in a Docker sandbox (no network, read-only,
memory/CPU/process limits). Build the image once:

```bash
docker build -t meknovia/arduino-cli:1.6.0-avr infrastructure/docker/arduino-cli
```

The image includes the AVR core only (Uno, Nano, Mega). ESP32, ESP8266,
RP2040 and STM32 targets show "compile not supported yet". Without Docker or
the image, compile reports itself unavailable.

**Simulation** has two clearly labelled modes:

- **Flow:** an illustrative animation of how parts connect. It isn't
  electrical simulation.
- **Run firmware:** runs the compiled `.hex` on an emulated ATmega328P
  (avr8js; Uno/Nano only) with GPIO, Serial and timers. Results can be saved
  as test records marked `simulation` / inconclusive until verified on real
  hardware.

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

Voice uses the browser's Web Speech API. In Chrome, speech recognition audio
is processed by Google's speech service, not by MEKNOVIA. Firefox doesn't
support speech recognition. Camera access needs `localhost` or HTTPS.

## Hardware

Projects can connect a USB-serial board (Arduino, ESP32/ESP8266, Pico, STM32,
USB-UART adapters) from the **Hardware** section through Web Serial. This
needs Chrome, Edge or Brave on desktop, over `localhost` or HTTPS. Flashing
the compiled `.hex` from the browser isn't available yet. Download it from
the build and use arduino-cli or avrdude.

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
