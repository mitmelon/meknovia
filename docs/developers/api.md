# API reference

Base path: `/api/v1`. JSON in, JSON out.

## Conventions

- **Auth:** an HTTP-only session cookie (`mek_session`) set by login or register. Routes marked 🔒 need it, otherwise `401`.
- **Success:** `{ "ok": true, "data": … }`
- **Error:** `{ "error": { "code": "…", "message": "…", "details": … } }`
- **Validation:** input schemas are strict. Unknown fields are a `400`.
- **Cross-site writes are refused.** Browsers must send a same-site `Origin`. Non-browser clients (no `Origin`) are allowed.
- **Rate limits** return `429` (see [Security](security.md)).
- **Authorization:** project resources are readable and writable **only by the owner**. Anything else is `403`. Shared work is reached through the community routes.

## Health and status

| | |
|---|---|
| `GET /health` | database and Redis status, version. No auth, never rate limited |
| `GET /ai/status` | which AI providers are available, and their models |
| `GET /firmware/toolchains` 🔒 | which Docker toolchains this server can run, and installed native tools |
| `GET /voice/status` 🔒, `POST /voice/test` 🔒 | speech availability, and a fixed-phrase test |

## Accounts

| | |
|---|---|
| `GET /auth/config` | which email features work on this server |
| `POST /auth/register`, `POST /auth/login`, `POST /auth/login/mfa`, `POST /auth/logout` | sign-up and sessions. Login returns `{ mfaRequired, mfaToken }` when two-factor is on |
| `GET /auth/me` 🔒, `PUT /auth/onboarding` 🔒, `PATCH /auth/profile` 🔒 | profile |
| `GET /auth/security` 🔒, `POST /auth/password` 🔒, `POST /auth/sessions/revoke-others` 🔒 | security status, change password, end other sessions |
| `POST /auth/2fa/setup`, `/confirm`, `/disable`, `/recovery-codes` 🔒 | two-factor |
| `GET /auth/activity` 🔒 | the audit log for the account |
| `POST /auth/password/forgot`, `POST /auth/password/reset` | email reset. `503 EMAIL_UNAVAILABLE` when email is off |
| `POST /auth/email/verify`, `POST /auth/email/resend` 🔒 | address confirmation |
| `GET /account/credentials` 🔒, `PUT /account/credentials` 🔒, `DELETE /account/credentials/:provider` 🔒, `POST /account/credentials/:provider/test` 🔒 | your own provider keys |

## Projects

| | |
|---|---|
| `GET /projects` 🔒, `POST /projects` 🔒 | list (search, paging) and create. Create accepts `safetyHazards` |
| `GET /projects/:id` 🔒, `PATCH /projects/:id` 🔒, `DELETE /projects/:id` 🔒 | read, update (title, description, status, hazards…), delete |
| `GET /projects/:id/timeline` 🔒, `GET /projects/activity` 🔒 | history |
| `POST /projects/:id/research` 🔒, `GET /projects/:id/research` 🔒 | start research (queued), latest report |
| `GET /projects/:id/tasks` 🔒, `GET /projects/:id/tasks/stream` 🔒 | background task status; the stream is server-sent events |
| `GET\|POST /projects/:id/assets` 🔒, `GET /projects/:id/assets/:assetId/content` 🔒 (supports `Range`), `PATCH\|DELETE …/:assetId` 🔒, `POST /projects/:id/assets/generate` 🔒 | uploads and generated images |
| `GET\|POST\|DELETE /projects/:id/assistant/messages` 🔒 | the assistant |
| `GET\|POST /projects/:id/hardware` 🔒, `PATCH\|DELETE /projects/:id/hardware/:deviceId` 🔒 | remembered devices |

## Project files

| | |
|---|---|
| `GET\|POST /projects/:id/files` 🔒 | list, create |
| `GET\|PUT\|PATCH\|DELETE /projects/:id/files/:fileId` 🔒 | read, save (needs `baseRevision`; `409 REVISION_CONFLICT` when stale), rename, delete |
| `GET /projects/:id/files/:fileId/revisions` 🔒, `…/revisions/:rev` 🔒 | history |
| `POST /projects/:id/generate-files` 🔒 | queue file generation |
| `POST /projects/:id/bom/source` 🔒 | queue Mouser price search. `503 SUPPLIER_UNAVAILABLE` without a key |
| `POST /projects/:id/bom/:itemId/alternatives` 🔒, `…/swap` 🔒 | real alternative listings, and swapping one in |
| `GET /projects/:id/buildability` 🔒 | compute and save the buildability score |
| `GET\|POST /projects/:id/tools` 🔒, `PATCH\|DELETE /projects/:id/tools/:itemId` 🔒, `POST …/tools/:itemId/find` 🔒 | the tools a project needs; add, update, remove; web search for where to buy (`503 SEARCH_UNAVAILABLE` without a key) |
| `GET /projects/:id/export` 🔒 | the ZIP |

Structured files (`bom/price-list.json`, `hardware/circuit.json`, `cad/assembly.json`, `firmware/build.json`, `build/plan.json`) are validated on every save: `400 INVALID_JSON` or `INVALID_FILE_FORMAT`.

## Firmware, build, test

| | |
|---|---|
| `POST /projects/:id/firmware/plan` 🔒, `/verify` 🔒, `/build` 🔒 | identify hardware (AI), check toolchain, compile (all queued) |
| `GET /projects/:id/firmware/builds` 🔒, `…/builds/:buildId/artifact` 🔒 | builds and the built file |
| `GET /projects/:id/build` 🔒, `POST /projects/:id/build/plan` 🔒, `PATCH /projects/:id/build/steps/:stepId` 🔒 | build plan state, plan with the agent, update a step (`409 SAFETY_ACK_REQUIRED`) |
| `GET\|POST /projects/:id/tests` 🔒 | test results |
| `GET\|POST /projects/:id/troubleshooting` 🔒, `PATCH …/:issueId` 🔒, `POST …/:issueId/diagnose` 🔒, `PUT …/:issueId/checks/:checkId` 🔒 | issues |
| `POST /projects/:id/voice/transcribe` 🔒, `POST …/voice/speak` 🔒 | speech |

## Evidence and community

| | |
|---|---|
| `GET\|PUT /projects/:id/verification` 🔒 | what the records support, and recording a level (`409 NO_EVIDENCE`) |
| `GET /projects/:id/publication` 🔒, `POST /projects/:id/publish` 🔒, `POST …/unpublish` 🔒 | publish a snapshot, new versions, withdraw |
| `GET /community/mine` 🔒, `GET /community/publications` 🔒 | yours; the catalogue (`q`, `category`, `license`, `minVerification`, `sort`, `page`, `limit`) |
| `GET /community/publications/:slug` 🔒, `…/file?path=&version=` 🔒 | a publication and a file in a version |
| `POST …/:slug/fork` 🔒 | fork a version (`403` for view-only) |
| `GET\|POST …/:slug/comments` 🔒, `DELETE …/comments/:commentId` 🔒 | discussion |
| `GET\|PUT …/:slug/reports` 🔒 | independent reproduction reports (must have forked; not the author) |

## Examples

```bash
# Register (keeps the cookie in a jar)
curl -c jar -H 'content-type: application/json' \
  -d '{"email":"me@example.com","password":"a-long-password"}' \
  http://localhost:4000/api/v1/auth/register

# Create a project
curl -b jar -H 'content-type: application/json' \
  -d '{"title":"Soil alarm","description":"Beeps when soil is dry","type":"invention"}' \
  http://localhost:4000/api/v1/projects
```

Server-sent events: `GET /projects/:id/tasks/stream` streams task updates (research, builds, price search) as they change.

## Plugins, module explorer

| Method and path | What it does |
|---|---|
| `GET /plugins` | The signed-in user's installed plugins. |
| `POST /plugins` | Install or update a data-only plugin (body: the plugin JSON, at most 512 KB). Refuses anything that is not valid `meknovia.plugin/1`; 409 over 20 plugins. |
| `PATCH /plugins/:pluginId` | `{ "enabled": boolean }` |
| `DELETE /plugins/:pluginId` | Remove it. |
| `POST /projects/:id/modules/analyze` | Queue the module explorer agent for photos in the project (`{ assetIds, instruction? }`). Returns a task id. 503 when no AI provider can read images. The result is `hardware/modules.proposal.json`. |

Flowchart and module files are ordinary project files under `/projects/:id/files`; writes are validated by their schemas.

## Classes

| Method and path | What it does |
|---|---|
| `GET /classes` | Classes you teach and classes you are in. The join code is returned only to the teacher. |
| `POST /classes` | `{ name }`. Creates a class with a random join code. |
| `POST /classes/join` | `{ code }`. Rate limited like sign-in. |
| `GET /classes/:id` | Teacher: students and all hand-ins. Student: their own hand-ins. Others: 404. |
| `POST /classes/:id/submissions` | Student: `{ projectId }` of their own project. The teacher gets a private copy through the importer. |
| `POST /classes/:id/submissions/:submissionId/return` | Teacher: copies `review/feedback.json` from their copy into the student's project. |
| `DELETE /classes/:id/members/:memberId` | Teacher removes a student. |

## Account

| Method and path | What it does |
|---|---|
| `GET /account/export` | ZIP of `account.json` plus each owned project's export ZIP. No saved keys. |
| `POST /account/delete` | `{ password, code?, confirm: "DELETE" }`. Deletes the account and everything it owns, then clears the session cookie. |


## Community additions

| Method and path | What it does |
|---|---|
| `GET /community/publications`, `GET /community/publications/:slug[/file\|/comments\|/reports]` | Public: no account needed. With a session, also returns `followingAuthor` and accepts `?following=1`. |
| `PUT` / `DELETE /community/authors/:authorId/follow` | Follow or unfollow an author. |
| `POST /community/publications/:slug/flags` | `{ reason, details?, commentId? }`: report a publication or a comment. |
| `GET /moderation/status` | `{ moderator }` for the signed-in account. |
| `GET /moderation/flags` | Moderators: open reports grouped per item. |
| `POST /moderation/flags/:flagId` | Moderators: `{ action: "dismiss" \| "hide" \| "restore" \| "remove_comment", note? }`. |
| `GET /notifications`, `POST /notifications/read` | The latest 50 notifications and the unread count; mark some (`{ ids }`) or all read. |
