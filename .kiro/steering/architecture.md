# MEKNOVIA — Architecture & Technology Stack

MEKNOVIA is **one full-stack application**: one root `package.json`, one
lockfile, one `node_modules/`, one TypeScript config. Never create
`apps/*`, `packages/*`, nested `package.json` files, or workspaces. Package
manager: npm (`package-lock.json`).
Frontend, backend, workers, and shared code are directories in one source tree.

Authoritative status: `PROJECT_STATUS.md`. Decisions and rationale:
`TECHNICAL_DECISIONS.md`.

## Layout (actual)

```
src/
  client/                     React SPA (built by Vite to dist/client)
    App.tsx, main.tsx, index.css   routes, providers, design tokens (@theme)
    layouts/AppLayout.tsx          IDE shell + auth guard
    pages/                         landing, auth, dashboard, projects, workspace, planned pages
    components/                    ui.tsx primitives, PlannedPage
    lib/api.ts                     same-origin /api/v1 client (cookies)
    state/auth.ts                  Zustand session store
  server/
    app.ts                    buildApp(): plugins, /api/v1 routes, static client
    server.ts                 HTTP process entry (listen + graceful shutdown)
    config/env.ts             Zod-validated env + minimal .env loader
    db/mongo.ts, db/redis.ts  centralized connections; ensureIndexes on connect
    plugins/auth.ts           session hook, requireAuth, authGuard
    plugins/error-handler.ts  error envelope + SPA fallback
    ai/                       AiAdapter, AiRegistry, openai/anthropic/google adapters
    queues/index.ts           BullMQ queues + ai_tasks lifecycle helpers
    workers/index.ts          worker process entry (research, image-generation,
                              engineering-generation, procurement-search, firmware-build,
                              firmware-planning, build-planning)
    modules/{community,auth,projects,research,ai,uploads,assistant,hardware,tasks,
             credentials,files,engineering,procurement,firmware,testing,export,voice,build}/
    plugins/rate-limit.ts     Redis FailureLimiter (login, 2FA)
    utils/crypto.ts           AES-256-GCM secrets, TOTP, recovery codes
    utils/safe-url.ts         SSRF guard for user-supplied provider URLs
    ai/voice.ts               speech-to-text / text-to-speech per provider
    storage/                  StorageAdapter + LocalDiskStorage (keys validated)
    ai/providers/             google (Gemini 3.8 Flash / 3.5 Flash-Lite), meta (Muse Spark/Ember/Image),
                              bedrock (Converse, API key), openai (any compatible endpoint),
                              anthropic; ai/http.ts typed errors
    ai/registry.ts            buildAdapters(userConfigs): user keys rank before server defaults
infrastructure/docker/{arduino-cli,platformio,native}/  sandboxed firmware toolchain images
    utils/index.ts            HttpError helpers, slugify, oid
  shared/                     @meknovia/shared (path alias): constants + Zod schemas
tests/                        Vitest integration tests (tests/integration/*.test.ts)
scripts/dev.mjs               runs server + client dev processes together
```

## Stack

- Node.js ≥ 20, TypeScript 7 (strict), ESM.
- Fastify 5 with `@fastify/{cookie,cors,multipart,websocket,static}`.
- MongoDB official driver 7 (no Mongoose). Redis via ioredis 6. BullMQ 6.
- Zod 3 for every request/response contract.
- argon2id password hashing.
- React 19, Vite 8, Tailwind 4 (CSS-first `@theme`), React Router 7,
  TanStack Query 5, Zustand 5, Lucide icons.
- Vitest 5 for tests.

## How the app runs

- **Dev:** `npm run dev` runs `tsx watch src/server/server.ts` and Vite (:5173,
  proxies `/api` to Fastify). `npm run dev:worker` runs the worker.
- **Prod:** `npm run build` (typecheck + `vite build`), then `npm start`
  (`tsx src/server/server.ts`, serves `dist/client` + `/api/v1`) and
  `npm run worker`. Production uses `tsx` because plain `node` can't resolve the
  `@meknovia/shared` alias (TD-03).
- `@meknovia/shared` resolves via `paths` in `tsconfig.base.json`, mirrored in
  `vite.config.ts` and `vitest.config.ts`. Keep all three in sync.

## Fastify rules learned the hard way

- Cross-cutting hooks/handlers (error handler, session hook) are applied
  directly to the root instance, **not** via `app.register()`, because
  registered plugins are encapsulated (TD-06).
- Route preHandlers must be `async` (use `authGuard`). A sync hook that
  doesn't call `done` hangs the request (TD-07).
- Register module routes on the `/api/v1` child instance (`api.register`).
- The not-found handler returns SPA HTML only for GET non-`/api/` routes.

## API (implemented, base `/api/v1`)

- `GET /health`, `GET /ai/status`
- `POST /auth/{register,login,logout}`, `GET /auth/me`, `PUT /auth/onboarding`,
  `PATCH /auth/profile`
- `GET|POST /projects`, `GET|PATCH|DELETE /projects/:id`,
  `GET /projects/:id/timeline`
- `POST|GET /projects/:id/research`
- `GET /projects/:id/tasks`, `GET /projects/:id/tasks/stream` (SSE)
- `POST|GET /projects/:id/assets`, `GET /projects/:id/assets/:assetId/content` (Range),
  `PATCH|DELETE /projects/:id/assets/:assetId`, `POST /projects/:id/assets/generate`
- `GET|POST|DELETE /projects/:id/assistant/messages`
- `GET|POST /projects/:id/hardware`, `PATCH|DELETE /projects/:id/hardware/:deviceId`
- `GET /projects/activity`
- `POST /auth/login/mfa`, `GET /auth/security`, `POST /auth/password`,
  `POST /auth/2fa/{setup,confirm,disable,recovery-codes}`
- `GET|PUT /account/credentials`, `DELETE /account/credentials/:provider`,
  `POST /account/credentials/:provider/test`
- `GET|POST /projects/:id/files`, `GET|PUT|PATCH|DELETE /projects/:id/files/:fileId`,
  `GET /projects/:id/files/:fileId/revisions[/:rev]`
- `POST /projects/:id/generate-files`, `POST /projects/:id/bom/source`
- `GET /firmware/toolchains`, `POST /projects/:id/firmware/{build,plan,verify}`,
  `GET /projects/:id/firmware/builds`, `GET /projects/:id/firmware/builds/:buildId/artifact`
- `GET|POST /projects/:id/tests`, `GET|POST /projects/:id/troubleshooting`,
  `POST /projects/:id/troubleshooting/:issueId/diagnose`,
  `PUT /projects/:id/troubleshooting/:issueId/checks/:checkId`,
  `PATCH /projects/:id/troubleshooting/:issueId`
- `GET /projects/:id/build`, `POST /projects/:id/build/plan`, `PATCH /projects/:id/build/steps/:stepId`
- `GET /projects/:id/export` (ZIP)
- `GET|PUT /projects/:id/verification`, `GET /projects/:id/publication`, `POST /projects/:id/{publish,unpublish}`
- `GET /community/{mine,publications}`, `GET /community/publications/:slug[/file]`, `POST .../fork`, `GET|POST .../comments`, `DELETE .../comments/:id`, `GET|PUT .../reports`
- `GET /projects/:id/buildability`, `POST /projects/:id/bom/:itemId/{alternatives,swap}`
- `GET /auth/config`, `POST /auth/password/{forgot,reset}`, `POST /auth/email/{verify,resend}`
- `GET /voice/status`, `POST /projects/:id/voice/transcribe` (WAV in), `POST /projects/:id/voice/speak` (audio out)

## Client structure

`src/client/features/workspace/` holds the project IDE (shell, explorer, tabs,
panels/*, AssistantPanel, BottomPanel). Feature folders: `files/` (tree,
Monaco editor, price list, FilePane), `cad/` (three.js library, enclosure,
ModelViewer), `circuit/` (React Flow), `simulation/` (avr8js runner),
`firmware/`, `build/`, `testing/`, `engineering/`, `assistant/` (camera, voice engines, mic capture).
Heavy panels are `React.lazy`. `lib/monaco.ts` bundles a slimmed Monaco
locally (TD-28). `lib/api.ts` sets Content-Type only when there's a body (TD-31). State lives in `src/client/state`
(workspace layout persisted, serial connection, command registry, assistant
draft). Every icon-only control uses `IconButton` (tooltip plus aria-label).
Never set NODE_ENV in `.env` (TD-18).

## Background jobs

Job id = `ai_tasks` id. 3 attempts, exponential backoff, failed jobs retained.
Jobs are idempotent per task. `QUEUE_PREFIX` namespaces Redis keys (tests use
`meknovia-test`). The worker is a separate process of the same app.

## Not implemented yet

Community moderation, Library/Components pages, browser flashing for probe/DFU boards, emulators other than AVR 328P/RP2040/8051, suppliers other than Mouser,
S3 storage, Gemini Files API, password recovery, CSRF/secure headers and
non-auth rate limits, Phase 5. See `PROJECT_STATUS.md`.
