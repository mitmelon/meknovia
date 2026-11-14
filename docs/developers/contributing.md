# Contributing

## The rules the code follows

**One application.** One `package.json`, one `node_modules`. Add dependencies at the root, with exact versions (`.npmrc` has `save-exact=true`). Use **npm** only. Run everything from the repository root.

**TypeScript everywhere**, with `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride` and `noFallthroughCasesInSwitch` on. Don't weaken them. Use explicit `.js` extensions in relative imports, and `@meknovia/shared` for shared code. TypeScript 7: there is no `baseUrl`; `paths` resolve relative to the config file.

**Server modules:** `<name>.repository.ts` (database), `.service.ts` (logic and authorization), `.controller.ts`, `.routes.ts`. No business logic in route handlers. Database access only in repositories. Modules call each other's services.

**Client:** pages, layouts, components, features, lib, state. Server state through TanStack Query; the session through `useAuthStore`; API calls through `src/client/lib/api.ts`. Use the design tokens (`bg-bg-panel`, `text-text-secondary`, `text-accent-text`…), no raw hex colours. Lucide icons only. Icon-only buttons use `IconButton`.

**Validation:** Zod schemas in `src/shared/schemas` are the single contract. Input schemas are `.strict()`.

**Errors:** throw the `HttpError` helpers from `src/server/utils`. Responses are `{ error: { code, message, details? } }`. Never swallow an error silently; at minimum log it.

**Security:** authorize every project resource with `assertReadable` / `assertWritable`. Sessions are server-side. Provider keys never reach the browser.

**AI:** every call goes through `AiRegistry`. Never fabricate research, citations, datasheets, prices, suppliers or test results. Never let raw model output change an engineering record without validation (and the user's confirmation where it matters). Track tasks in `ai_tasks`.

**Persistence and jobs:** the official MongoDB driver only; connections only in `src/server/db/`. No large binaries in MongoDB. Long work goes on BullMQ and must be idempotent.

## Making a change

1. **Read the code around it** and follow its conventions.
2. **Keep the change scoped.** No unrequested refactors.
3. **Write the test** for the behaviour, including the refusal paths.
4. Run, from the repository root:
   ```bash
   npm run typecheck
   npm test
   npm run build
   npm run test:e2e     # when you changed anything a user sees
   ```
5. **Check the real behaviour**, not just that the tests pass: call the endpoint, open the page, look at the screenshot.
6. **Update the docs**: `PROJECT_STATUS.md` (what works, what doesn't), `TECHNICAL_DECISIONS.md` (a new entry if you decided something non-obvious), the spec tasks, and the pages in this documentation that describe the change.
7. Say plainly in your pull request what you did **not** verify.

## Good first contributions

- Try browser upload or an emulator on a **real board** and report what happened, including failures.
- Add a chip to `flashTargetFor`, with the facts that identify it and a test against a simulated device.
- Add a part to the 3D library (`client/features/cad/library.ts`).
- Improve a lesson plan or a guide page.
- Add a supplier next to Mouser (`modules/procurement`), keeping the "real listing or nothing" rule.

## Commit style

Short imperative subject, then why. Don't commit secrets, `.env` files, build output or storage folders.

## Decisions are recorded

`TECHNICAL_DECISIONS.md` explains why things are the way they are. If you disagree with one, add an entry that supersedes it rather than quietly working around it.
