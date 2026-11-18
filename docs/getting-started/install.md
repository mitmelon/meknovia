# Install and run

MEKNOVIA is one Node.js application. The server, the web app and the background worker all live in one repository with one `package.json`.

## What you need

| Needed | Why |
|---|---|
| Node.js 20 or newer, npm 10 or newer | runs the app |
| MongoDB 8 | stores users, projects, files and records |
| Redis 8 | rate limits and the background job queues |
| Docker (optional, recommended) | compiles firmware in a sandbox, and can run MongoDB and Redis for you |
| Chrome, Edge or Brave (optional) | needed for upload from the browser and the serial monitor (Web Serial) |

## 1. Start MongoDB and Redis

If you don't already run them, Docker can:

```bash
docker compose up -d
```

## 2. Install and configure

```bash
npm install
cp .env.example .env
```

The `.env` file works as it is for development. The server listens on port **4000** and the development web server (port **5173**) forwards `/api` to it. If 4000 is taken, change `PORT` in `.env` and the proxy target in `vite.config.ts` together.

{% hint style="info" %}
Don't set `NODE_ENV` in `.env`. The npm scripts set it. A stray `NODE_ENV=development` makes `npm run build` produce a development bundle.
{% endhint %}

## 3. Run it

Open two terminals. In the first, run the API and web app:

```bash
npm run dev
```

In the second, run the background worker:

```bash
npm run dev:worker
```

Then open <http://localhost:5173> and create an account.

{% hint style="warning" %}
The worker is a separate process. Without it, anything that runs in the background (research, generating files, firmware builds, price search) stays queued. If a task never finishes, check that the worker is running.
{% endhint %}

## 4. Build the firmware sandboxes (once)

Firmware is compiled in Docker containers with no network access. Build the three images once:

```bash
docker build -t meknovia/arduino-cli:1.6.0 infrastructure/docker/arduino-cli
docker build -t meknovia/platformio:6.2.0 infrastructure/docker/platformio
docker build -t meknovia/native-toolchains:1 infrastructure/docker/native
```

Board support (for example the ESP32 core, about 1 GB) is downloaded the first time a project needs it, then cached. Without Docker everything else still works; builds report that the toolchain is unavailable.

## 5. Optional: AI, parts prices and email

| To get | Set | Notes |
|---|---|---|
| Research, file generation, planning, the assistant | an AI key in `.env`, **or** your own key in Settings → AI providers | see [AI providers](../developers/ai-providers.md) |
| Real parts prices and stock | `MOUSER_API_KEY`, or your key in Settings | Mouser is the only supplier so far |
| Password reset and email confirmation | `SMTP_URL` and `MAIL_FROM` | off until set; the app says so |

Every option is described in [Configuration](../developers/configuration.md).

## Running it for real

`npm run dev` is for trying MEKNOVIA and working on it. For everyday use, run the optimised build. It needs two secrets that development mode fills in for you, so add them to `.env` once:

```bash
echo "SESSION_SECRET=$(openssl rand -hex 32)" >> .env
echo "ENCRYPTION_KEY=$(openssl rand -base64 32)" >> .env
```

Keep `.env` private and back it up. Changing either value signs everyone out, and changing `ENCRYPTION_KEY` makes saved API keys and two-factor enrolments unreadable.

```bash
npm run build      # once, and after every update
npm start          # the app and API on http://localhost:4000
npm run worker     # background jobs (research, builds, sourcing), in a second terminal
```

The sign-in cookie is marked secure in this mode. Browsers accept that on `http://localhost`, but not over plain `http://` from another computer on your network. To use it from other devices, put HTTPS in front (see [Deploying](../developers/deployment.md)).

## Check that it works

```bash
npm run typecheck
npm test            # needs MongoDB and Redis running
```

The tests use their own database (`meknovia_test`) and refuse to run against any other.
