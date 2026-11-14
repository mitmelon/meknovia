# Configuration

All configuration is environment variables, validated at start-up by `src/server/config/env.ts`. A `.env` file in the working directory is loaded for keys not already set in the real environment. Copy `.env.example` to start.

{% hint style="warning" %}
Never set `NODE_ENV` in `.env`: Vite reads that file too. The npm scripts set it.
{% endhint %}

## Core

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | API port. The dev web server proxies `/api` to it (see `vite.config.ts`) |
| `HOST` | `0.0.0.0` | bind address |
| `APP_URL` | `http://localhost:5173` | the app's public URL; allowed as a request origin; used in emailed links |
| `CORS_ORIGIN` | `http://localhost:5173` | comma-separated allowed origins |
| `MONGODB_URI`, `MONGODB_DATABASE` | `mongodb://localhost:27017`, `meknovia` | database |
| `REDIS_URL` | `redis://localhost:6379` | queues and limits |
| `QUEUE_PREFIX` | `meknovia` | namespaces Redis keys (tests and screenshots use their own) |
| `SESSION_SECRET` | required, min 16 chars | session security. The server refuses to start in production without it |
| `ENCRYPTION_KEY` | derived from `SESSION_SECRET` if unset | 32 bytes, base64 (`openssl rand -base64 32`). Encrypts saved user API keys and 2FA secrets (AES-256-GCM). **Changing it makes saved keys and 2FA enrolments unreadable** |
| `LOCAL_STORAGE_DIR` | `./storage` | where uploads and build artifacts are stored |
| `OBJECT_STORAGE_*` | unset | reserved for S3-compatible storage; **not wired yet** |

## Security

| Variable | Default | Meaning |
|---|---|---|
| `RATE_LIMITS` | `on` | per-person request limits. Turn off only for tests |
| `TRUST_PROXY` | `false` | set `true` behind a reverse proxy, so limits and the audit log see real client addresses. Leave `false` when exposed directly: otherwise clients can fake their address |
| `ALLOW_PRIVATE_PROVIDER_URLS` | `false` | lets a user's custom provider URL point at private or loopback addresses (for example a local model server). Off by default: it is an SSRF risk |

## AI providers (all optional)

| Variable | Default | Meaning |
|---|---|---|
| `AI_DEFAULT_PROVIDER` | `none` | preferred when several are configured: `google`, `meta`, `bedrock`, `openai`, `anthropic`, `none` |
| `AI_REQUEST_TIMEOUT_MS` | `90000` | hard timeout for one provider request |
| `GOOGLE_API_KEY`, `GOOGLE_MODEL`, `GOOGLE_FAST_MODEL` | models `gemini-3.8-flash`, `gemini-3.5-flash-lite` | Google Gemini |
| `META_API_KEY`, `META_BASE_URL`, `META_MODEL`, `META_FAST_MODEL`, `META_IMAGE_MODEL` | Muse models | Meta Model API (OpenAI-compatible) |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`, `OPENAI_FAST_MODEL` | model is **required** | any OpenAI-compatible endpoint |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_FAST_MODEL` | model is **required** | Anthropic |
| `BEDROCK_API_KEY`, `BEDROCK_REGION`, `BEDROCK_MODEL`, `BEDROCK_FAST_MODEL` | `us-east-1`, … | Amazon Bedrock Converse API with an API key. Models must be enabled in your AWS account |

Users can add their **own** keys in Settings; those rank before the server defaults for that user only.

### Voice

`GOOGLE_TTS_MODEL`, `GOOGLE_TTS_VOICE`, `META_STT_MODEL`, `OPENAI_STT_MODEL`, `OPENAI_TTS_MODEL`, `OPENAI_TTS_VOICE`. Used when the browser has no speech support, or the user picks the AI provider. Defaults for OpenAI apply only on `api.openai.com`; other endpoints must name their models.

## Parts

| Variable | Meaning |
|---|---|
| `MOUSER_API_KEY` | Mouser Search API: real prices, stock and buy links. Without it, sourcing reports the supplier as unavailable |
| `PARALLEL_API_KEY` | Parallel web search, used by Tools & equipment to find where to buy. Users can bring their own key in Settings. Without any key, *Find where to buy* reports itself unavailable |

## Firmware toolchains

| Variable | Default | Meaning |
|---|---|---|
| `FIRMWARE_ARDUINO_IMAGE` | `meknovia/arduino-cli:1.6.0` | Docker image for Arduino CLI builds |
| `FIRMWARE_PLATFORMIO_IMAGE` | `meknovia/platformio:6.2.0` | PlatformIO builds |
| `FIRMWARE_NATIVE_IMAGE` | `meknovia/native-toolchains:1` | native toolchains (sdcc, cc65, z80asm, gputils, avr-gcc, arm-none-eabi-gcc…) |
| `FIRMWARE_COMPILE_TIMEOUT_MS` | `300000` | one compile |
| `FIRMWARE_SETUP_TIMEOUT_MS` | `1800000` | first-time install of a core or platform (ESP32 is about 1 GB) |

## Email

| Variable | Default | Meaning |
|---|---|---|
| `SMTP_URL` | unset | for example `smtps://user:password@smtp.example.com:465`. Leave empty to keep email off |
| `MAIL_FROM` | `MEKNOVIA <no-reply@localhost>` | sender |
| `MAIL_TRANSPORT` | `auto` | `auto` (SMTP if `SMTP_URL` is set), `smtp`, `console` (development only: prints links in the log; refused in production), `memory` (tests), `none` |

When email is off, **forgot password** and **email confirmation** report that honestly instead of pretending to send.

## Checking the result

**Settings → System** shows what the running server sees: database, queue, AI providers, Docker toolchains and your browser's capabilities.
