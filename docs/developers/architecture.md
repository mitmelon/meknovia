# Architecture

```mermaid
flowchart LR
  B[Browser: React app] -- "/api/v1, cookie session" --> A[Fastify API]
  A --> M[(MongoDB)]
  A --> R[(Redis)]
  A -- "enqueue" --> Q[BullMQ queues]
  W[Worker process] -- "consume" --> Q
  W --> M
  W --> D[Docker: firmware toolchains]
  A --> AI[AI providers]
  W --> AI
  A --> S[Mouser, SMTP]
  A --> F[(File storage)]
```

## The processes

| Process | Command | Does |
|---|---|---|
| **Web/API** | `npm run dev` or `npm start` | Fastify serves `/api/v1` and, in production, the built React app |
| **Worker** | `npm run dev:worker` or `npm run worker` | Runs queued jobs: research, file generation, price search, build planning, firmware planning and builds |

They are the same code base. A job's id is its `ai_tasks` record id.

## Technology

Node 20+, TypeScript 7 (strict), ESM. Fastify 5, the official MongoDB driver (no ORM), ioredis, BullMQ, Zod, argon2id. React 19, Vite, Tailwind 4 (CSS-first tokens), React Router, TanStack Query, Zustand, Lucide icons, Monaco, three.js, React Flow. Vitest, and Playwright (driving real Chrome) for end-to-end tests.

Production runs through `tsx` rather than plain `node`, because plain `node` can't resolve the `@meknovia/shared` path alias. The alias lives in three places that must stay in sync: `tsconfig.base.json`, `vite.config.ts`, `vitest.config.ts`.

## A request

1. The **security plugin** adds headers (including a CSP) and rejects cross-site writes.
2. The **auth plugin** reads the `mek_session` cookie and attaches the user.
3. The **request-limit plugin** applies the per-person bucket for the route (see [Security](security.md)).
4. The route's `authGuard` pre-handler requires a user. Guards **must be async**: a sync hook that doesn't call `done` hangs the request.
5. The controller parses input with the Zod schema, calls the **service**, which authorizes with `ProjectService.assertReadable` / `assertWritable` and uses its **repository**.
6. Errors thrown as `HttpError` become `{ error: { code, message, details? } }`.

Cross-cutting hooks (error handler, session hook, security, limits) are applied directly to the root app, **not** through `app.register()`, because registered plugins are encapsulated and wouldn't affect the routes. Module routes are registered on the `/api/v1` child instance.

## Data

MongoDB holds users, sessions, projects, project files and their revisions, assets (metadata), research, tests, troubleshooting, build progress, tasks, audit log, publications and more. **Binary content is not stored in MongoDB**: uploads and artifacts go through the storage adapter (local disk now; S3 is planned) and the database keeps a reference. All connections are made in `src/server/db/`. Indexes are ensured on connect.

Redis holds the BullMQ queues (under `QUEUE_PREFIX`) and the rate-limit counters.

## The client

- **Server state** via TanStack Query; the **session** via `useAuthStore`. No tokens in `localStorage`.
- **API calls** go through `src/client/lib/api.ts` (same-origin, cookies included; sets `Content-Type` only when there is a body).
- **Heavy panels** (Monaco, three.js, React Flow, emulators) load on demand.
- **Design tokens** are CSS variables defined in `index.css` (`@theme`), with light and dark values. Don't add raw hex colours; use the token classes (`bg-bg-panel`, `text-text-secondary`, `text-accent-text`…).
- Every icon-only control uses `IconButton` (tooltip plus `aria-label`). Tooltips open on hover or keyboard focus, not after a mouse click; pass `hideTooltip` while the button's own popover is open.

## Shared code

`src/shared` is imported as `@meknovia/shared`. It holds constants, Zod schemas, and logic both sides need and that has no side effects: the buildability scoring, the flash target tables, `emulatorFor`, price helpers.

## Why these choices

The reasoning behind each is recorded in `TECHNICAL_DECISIONS.md` in the repository root (TD-01 onwards). Read it before reversing one.
