# Developer guide

MEKNOVIA is **one full-stack TypeScript application**: one `package.json`, one lockfile, one `node_modules/`. Frontend, backend, workers and shared code are directories in a single source tree. Don't create `apps/`, `packages/`, nested `package.json` files or workspaces.

## Get running

See [Install and run](../getting-started/install.md). For development:

```bash
npm install
cp .env.example .env
docker compose up -d     # MongoDB and Redis
```

Then run `npm run dev` for the API (port 4000) and web app (port 5173), and `npm run dev:worker` for background jobs.

## Layout

```
src/
  client/          React app (Vite, Tailwind 4, React Router, TanStack Query, Zustand)
    features/      workspace, files, cad, circuit, simulation, firmware, testing, community, safety…
    pages/         landing, auth, dashboard, projects, settings, discover, community
    components/    ui primitives
    state/         auth, theme, workspace layout, serial connection, voice
  server/
    app.ts         builds the Fastify app
    server.ts      HTTP process entry
    config/        validated environment
    db/            MongoDB and Redis connections, indexes
    plugins/       sessions, security headers and CSRF, rate limits, error handler
    modules/       one folder per feature (see below)
    ai/            provider adapters and the registry
    queues/        BullMQ queues and task records
    workers/       the worker process
    storage/       file storage adapter
  shared/          @meknovia/shared: Zod schemas and constants used by both sides
tests/             Vitest: unit, integration (real app + test database), e2e (real Chrome)
scripts/           dev runner, screenshot capture
infrastructure/    Dockerfiles for the firmware toolchains
docs/              this documentation
```

## Modules

Each server feature is `src/server/modules/<name>/` with, as needed:

| File | Role |
|---|---|
| `<name>.repository.ts` | **the only place** that touches the database for that module |
| `<name>.service.ts` | business logic **and authorization** |
| `<name>.controller.ts` / `<name>.routes.ts` | HTTP handling and mounting; no business logic |

Modules use each other's **services**, never each other's repositories.

Current modules: `auth`, `projects`, `research`, `ai`, `uploads`, `assistant`, `hardware`, `tasks`, `credentials`, `files`, `engineering`, `procurement`, `firmware`, `build`, `testing`, `export`, `voice`, `audit`, `mail`, `community`.

## Where to read next

| To… | Read |
|---|---|
| Understand the pieces and how a request flows | [Architecture](architecture.md) |
| Configure it | [Configuration](configuration.md) |
| Call the API | [API reference](api.md) |
| Know the file formats | [Data and file formats](data-model.md) |
| Review the security design | [Security model](security.md) |
| Add an AI provider | [AI providers](ai-providers.md) |
| Work on background jobs | [Jobs and workers](jobs.md) |
| Add a chip, bootloader or emulator | [Firmware toolchains, flashing and emulators](firmware.md) |
| Run the tests | [Testing](testing.md) |
| Run it in production | [Deploying](deployment.md) |
| Send a change | [Contributing](contributing.md) |
| See what extension points are planned | [Plugins (planned)](plugins.md) |

## Principles the code follows

1. **Zod schemas in `src/shared/schemas` are the single contract.** Input schemas use `.strict()`.
2. **Never fake.** No invented research, citations, datasheets, prices, suppliers or test results. No provider configured means an honest unavailable state.
3. **Model output is data, not truth.** It is validated, and it doesn't change engineering records without validation and user confirmation.
4. **Authorize every project resource** with `ProjectService.assertReadable` or `assertWritable`.
5. **Long work goes on a queue** and is idempotent.
6. **Tests and verification are part of every change**: `npm run typecheck`, `npm test` and `npm run build` must pass, and behaviour is verified for real.
