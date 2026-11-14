# Testing

A change is not done until `npm run typecheck`, `npm test` and `npm run build` pass **and** the real behaviour has been checked. Say plainly what you did not verify (for example, browser rendering you didn't look at).

## Layers

| Layer | Where | What it runs against | Command |
|---|---|---|---|
| **Unit** | `tests/unit/` | pure code with stubs: provider adapters, the SSRF guard, flashing protocols against simulated bootloaders, the 8051 core, the RP2040 runner | `npm test` |
| **Integration** | `tests/integration/` | the **real Fastify app** with `app.inject`, a real MongoDB test database and real Redis | `npm test` |
| **End to end** | `tests/e2e/` | the production build, served by Fastify, driven by **real Chrome** (Playwright) | `npm run test:e2e` |

`npm test` runs unit and integration. The e2e config is separate (`vitest.e2e.config.ts`) and needs `npm run build` first and a Chrome at `/usr/bin/google-chrome` (override with `CHROME_PATH`).

## Isolation

- Integration tests use the database `meknovia_test` and queue prefix `meknovia-test`. The helper **refuses to run against any other database**, so a mistake can't wipe real data.
- e2e uses `meknovia_e2e`; screenshots use `meknovia_shots`.
- Test files run **serially** because they share a database.
- `RATE_LIMITS=off` in tests, except the security tests, which build an app with small limits on purpose.
- Mail uses an in-memory mailer. AI providers are **never** called: tests inject a registry or stub `fetch`.

## Helpers

`tests/helpers.ts`: `setupApp()` (drops the test DB and builds the app), `registerUser(app)` (returns a cookie), `createProject`, `multipart` (builds upload bodies), fixtures. Look at an existing test for the pattern; most are `app.inject({ method, url, headers: { cookie }, payload })`.

## Writing tests that earn their keep

- **Test the contract, including refusals**: that a stranger gets `403`, that a stale save is `409`, that an unavailable provider gives an honest `503`.
- **For anything that touches real devices**, write a **simulator** from the protocol's specification and test the awkward paths: no answer, wrong chip, too big, corrupted write. Don't claim hardware works because a simulator you wrote agrees with you.
- **Run emulators on real compiler output.** A hand-assembled program proves less than code your own toolchain produced.
- **Use stubs at the HTTP boundary** for Mouser and providers (`vi.stubGlobal("fetch", …)`), so tests are fast, free and deterministic.
- Tests that need Docker (a real compile) skip themselves when the toolchain image is unavailable (`toolchainUnavailable`). Check they actually ran.

## End-to-end tests

They fail on **page errors and CSP violations**, not only on missing text. Each saves screenshots to `/tmp/meknovia-e2e` (or `E2E_SCREENSHOTS`); **look at them**. A passing assertion doesn't prove the page looks right.

The Pico emulator e2e downloads the arduino-pico core, so it only runs with `E2E_PICO=1`.

## Documentation screenshots

```bash
npm run build
npm run docs:screenshots -- docs-shots
```

This starts the production build against a throw-away database, seeds a realistic project through the real API (including a real firmware build when Docker is available and a published snapshot), and captures every screen in light and dark.
