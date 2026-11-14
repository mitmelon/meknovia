# AI providers

**All AI calls go through `AiRegistry`**, selected by *capability*, never by hard-coded model or vendor. No provider configured means an honest *unavailable* state, not a fake answer.

## Capabilities

`vision`, `video`, `research`, `reasoning`, `coding`, `language`, `document`, `fast`, `image_generation`, `speech_to_text`, `text_to_speech`.

A call asks for a capability (for example `reasoning` for planning, `coding` for file generation, `fast` for quick replies). Attachments force `vision` or `video`. The registry picks among adapters that are available **and** support it.

## Order of choice

For a request by user *U*:

1. **U's own keys** (Settings → AI providers) rank first.
2. Then the server's configured providers, with `AI_DEFAULT_PROVIDER` preferred.
3. If none supports the capability, the call throws `AiUnavailableError`, which services turn into a `503 AI_UNAVAILABLE` with a message that says what to do.

`CredentialsService.registryFor(userId)` builds the registry for a user; services accept an injected registry for tests.

## Adapters

`src/server/ai/providers/`: `google.ts`, `meta.ts`, `bedrock.ts`, `openai.ts` (any OpenAI-compatible endpoint), `anthropic.ts`. Each implements `AiAdapter` (`src/server/ai/types.ts`): the capabilities it supports, whether it is available, and a `chat()` that takes messages (with optional attachments, `json: true`, token and time limits) and returns content, model and usage. Voice adapters live in `ai/voice.ts`. Errors are typed (`ai/http.ts`): retryable or not, so workers know whether to retry.

## Adding a provider

1. Add `src/server/ai/providers/<name>.ts` implementing `AiAdapter`.
2. Add its settings to `config/env.ts` (key, model, fast model) and `.env.example`.
3. Add it to `AI_PROVIDERS` in `src/shared/constants.ts` and its label to `AI_PROVIDER_LABELS`.
4. Register it in `registry.ts` (`buildAdapters(userConfigs)`), with user keys ranked before server keys.
5. Add its fields to the provider table in `client/pages/settings/ProvidersTab.tsx` so people can bring a key.
6. Test the adapter with a **stubbed HTTP layer** (see `tests/unit/ai-providers.test.ts`). Never call a real provider from a test.

## Rules for using the model

- **Send only relevant structured context**, never whole project histories. Services build compact summaries.
- **Ask for JSON and validate it** with the Zod schema. On failure, return the problems to the model once; if it still fails, report that honestly. Never save an invalid result.
- **Don't let it invent facts.** Prices are stripped from generated files. Sources can't be cited unless they were retrieved.
- **Track every task** in `ai_tasks` with provider, model, and token use.
- **Treat model text as untrusted** when rendering: no `innerHTML`.

## Other external services

| Service | Where | Honest unavailable state |
|---|---|---|
| Mouser Search API | `modules/procurement/mouser.ts` | `503 SUPPLIER_UNAVAILABLE` without a key |
| SMTP | `modules/mail/mailer.ts` | `503 EMAIL_UNAVAILABLE`; `/auth/config` reports it |
