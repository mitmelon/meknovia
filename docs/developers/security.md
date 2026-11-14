# Security model

## Authentication and sessions

- Passwords are hashed with **argon2id**.
- Sessions are **server-side**. The browser holds only an **HTTP-only** cookie. Nothing about auth is in `localStorage`.
- **Two-factor** (TOTP) with 10 single-use recovery codes. Secrets are encrypted at rest (AES-256-GCM, `ENCRYPTION_KEY`).
- **Failed sign-ins** are limited per client address and email (10 per 15 minutes) and failed two-factor codes per address.
- **Password reset and email confirmation** tokens are random, single-use, expire (30 minutes, 48 hours), and are stored only as a **hash**. Asking for a reset gives the same answer for unknown and known addresses. Using a reset signs out every session. Only the newest link works.

## Authorization

A project's resources are readable and writable by its **owner only**. Every service method calls `ProjectService.assertReadable` or `assertWritable`. There is no "public project" state: sharing creates an immutable **publication** snapshot in separate collections that contains only text project files, the build score, hazards and the evidence level. This keeps assistant chats, uploads, test measurements, history and keys out of reach.

## Browser protections

Set by `src/server/plugins/security.ts`:

- **Headers:** a strict `Content-Security-Policy` (`script-src 'self'`, no inline scripts, `frame-ancestors 'none'`, `worker-src 'self' blob:`), `X-Content-Type-Options`, `Referrer-Policy`, a restrictive `Permissions-Policy` that still allows the camera, microphone and serial for this origin, and HSTS in production over HTTPS.
- **CSRF:** state-changing requests with an `Origin` must come from `APP_URL`, `CORS_ORIGIN` or the request's own host. `Sec-Fetch-Site: cross-site` is refused. Requests with no browser headers (tools, scripts) are allowed because they can't ride a user's cookies.
- The early theme script is an external file (`public/theme-init.js`) so inline scripts can stay forbidden. The e2e tests fail on any CSP violation.

## Rate limits

Redis-backed, per signed-in person (per IP for unauthenticated routes), in `plugins/request-limit.ts`:

| Bucket | Applies to | Limits |
|---|---|---|
| `ai` | anything that calls an AI provider; price search and alternatives | 20/min, 300/h |
| `voice` | speech | 90/min |
| `build` | firmware builds and toolchain checks | 8/min, 60/h (also: at most 3 builds in flight; builds older than 30 minutes are ignored) |
| `upload` | file uploads | 40/min |
| `auth` | sign-in, reset, confirmation | 30/min per IP |
| `register` | sign-up | 10/h per IP |
| `social` | comments, reports, forks, publishing | 20/min, 150/h |
| `write` | other writes | 300/min |
| `read` | reads | 1500/min |

`/health` is exempt. Turn limits off only with `RATE_LIMITS=off` (tests). Set `TRUST_PROXY=true` behind a proxy.

## Audit log

`audit_log` records sign-ins, failures, password and two-factor changes, session revocations and password resets, with IP and device name, never secrets. Kept for 400 days.

## Secrets

- Provider keys are server-side. They are never sent to the browser. User keys are encrypted and never shown again.
- User-supplied provider URLs are **SSRF-guarded**: they must be `https` and resolve to a public address unless `ALLOW_PRIVATE_PROVIDER_URLS=true`.

## Input handling

- Zod validates every request at the boundary. Input schemas use `.strict()`.
- Uploads are **type-checked by content**, not just extension or MIME.
- Storage keys are validated (no traversal). Project file paths are relative and normalised.
- Fetched content, model output and file contents are **data, not instructions**.
- Comments are stored and rendered as plain text. The markdown renderer builds React elements (never `innerHTML`) and allows only `http`/`https` links.

## Sandboxing generated code

Firmware compiles in Docker containers with **no network**, a read-only toolchain cache, per-build scratch directories, resource limits and a timeout. Commands for the native toolchain are explicit argument lists run **without a shell**; artifact names are validated.

## Known gaps

- No abuse reporting or admin moderation for the community.
- No self-service account deletion or data export for an account (projects export, accounts don't).
- Rate limits are per process-wide Redis counters, not adaptive.
- Object storage (S3) isn't wired; files are on local disk.
