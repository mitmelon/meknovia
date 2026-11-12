# MEKNOVIA — Coding Standards & Conventions

## Single application

- One root `package.json`, one `node_modules/`. Add every dependency at the
  root. Never create nested `package.json` files, `apps/`/`packages/`
  directories, or workspace configuration.
- Use npm. Run all commands from the repository root (`npm run <script>`).
  No `--workspace`/`--filter`, no pnpm or yarn. Add dependencies with exact
  versions (`.npmrc` has `save-exact=true`).
- Don't add scripts for processes that don't exist.

## Language and typing

- TypeScript everywhere. `strict`, `noUncheckedIndexedAccess`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch` are on. Don't weaken them.
- TypeScript 7: no `baseUrl`; `paths` resolve relative to the config file.
- Relative imports use explicit `.js` extensions. Shared code is imported as
  `@meknovia/shared`.

## Module structure (server)

- `src/server/modules/<name>/` with `<name>.repository.ts` (persistence),
  `.service.ts` (business logic + authorization), `.controller.ts` (HTTP),
  `.routes.ts` (mounting).
- No business logic in route handlers. Database access only in repositories.
- Modules use each other's services, not each other's repositories.
- Protected routes use `{ preHandler: [authGuard] }`. Guards must be async.

## Client structure

- `src/client/` organized by pages, layouts, components, lib, state.
- Server state through TanStack Query; the session through `useAuthStore`.
- API calls through `src/client/lib/api.ts` (same-origin, cookies included).
- Use design tokens from `index.css` `@theme` (`bg-bg-panel`,
  `text-text-secondary`, `accent-primary`…). Don't add raw hex colors.
- Lucide icons only.

## Validation

- Zod schemas in `src/shared/schemas` are the single contract. Input schemas
  use `.strict()`.
- Never let raw model output mutate engineering records without validation and
  user confirmation.

## Errors

- Throw `HttpError` helpers from `src/server/utils/index.ts`. Responses use
  `{ error: { code, message, details? } }`.
- Never swallow errors silently; at minimum log them.

## Auth and security

- Authorize every project resource with `ProjectService.assertReadable` /
  `assertWritable`.
- Sessions are server-side; the browser holds only the HTTP-only cookie. Never
  use localStorage for auth. Never send provider keys to the client.

## AI

- All AI calls go through `AiRegistry`, selected by capability.
- No provider configured means an honest unavailable state. Never fabricate
  research, citations, datasheets, prices, suppliers, or test results.
- Track every AI task in `ai_tasks`. Send only relevant structured context.

## Persistence and jobs

- Official MongoDB driver only. Connections only in `src/server/db/`.
- No large binaries in MongoDB. Store files externally and keep a reference.
- Long-running work goes on BullMQ queues and runs in the worker. Jobs must be
  idempotent and must not corrupt project data when they fail.

## Verification (every change)

- `npm run typecheck` and `npm test` must pass. `npm run build` must succeed.
- Verify the real behavior (curl or tests) before calling something done.
- State plainly what has not been verified (e.g. browser rendering).
- Keep `PROJECT_STATUS.md` and `TECHNICAL_DECISIONS.md` current.
