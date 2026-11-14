# Deploying

MEKNOVIA is two long-running processes (the web/API process and the worker) plus MongoDB, Redis and, for firmware, Docker.

## Checklist

1. **Build once:** `npm ci && npm run build`. This type-checks and builds the web app into `dist/client`.
2. **Environment:** set at least
   - `SESSION_SECRET` (16+ random characters),
   - `ENCRYPTION_KEY` (`openssl rand -base64 32`; **back it up**: losing or changing it makes saved user API keys and two-factor secrets unreadable),
   - `MONGODB_URI`, `MONGODB_DATABASE`, `REDIS_URL`,
   - `APP_URL` and `CORS_ORIGIN` to the public address (for example `https://meknovia.example.org`),
   - `TRUST_PROXY=true` if you're behind a reverse proxy.
3. **Start the web process:** `npm start`. It serves the API and the built web app on `PORT`.
4. **Start the worker:** `npm run worker`. Run it as its own supervised process (systemd, a container). It needs access to Docker for firmware builds.
5. **Reverse proxy with HTTPS** (Caddy, nginx). Camera, microphone and USB (Web Serial) only work on HTTPS or `localhost`. Pass `X-Forwarded-For` and `X-Forwarded-Proto`. The server sets HSTS in production over HTTPS.
6. **Firmware images:** build them on the machine that runs the worker (see [Install](../getting-started/install.md)). Cores download on first use into cached volumes, so give the machine disk (ESP32 is about 1 GB).
7. **Email** if you want self-service password resets: `SMTP_URL` and `MAIL_FROM`.
8. **Backups:** MongoDB, and the `LOCAL_STORAGE_DIR` folder (uploads and build artifacts).

{% hint style="info" %}
`npm start` runs through `tsx`, not plain `node`, because the `@meknovia/shared` import alias can't be resolved by plain `node`. This is intentional (see `TECHNICAL_DECISIONS.md`).
{% endhint %}

## With Docker Compose

`docker-compose.deploy.yml` runs the web process, the worker, MongoDB and Redis from one image (`Dockerfile`):

```bash
export SESSION_SECRET=$(openssl rand -hex 24) ENCRYPTION_KEY=$(openssl rand -base64 32)
export APP_URL=https://meknovia.example.org TRUST_PROXY=true
docker compose -f docker-compose.deploy.yml up -d --build
```

AI, supplier and search keys are passed through from the environment if set. Uploads and builds live in the `app-storage` volume, data in `mongo-data`. Back up both.

{% hint style="warning" %}
The worker mounts the host's Docker socket so it can run the sandboxed firmware compilers. That gives it control of the host's Docker. Run it on a machine dedicated to MEKNOVIA, or remove the mount and the worker can't build firmware.
{% endhint %}

## A minimal systemd layout

```ini
# /etc/systemd/system/meknovia.service
[Service]
WorkingDirectory=/srv/meknovia
EnvironmentFile=/srv/meknovia/.env
ExecStart=/usr/bin/npm start
Restart=on-failure

# /etc/systemd/system/meknovia-worker.service
[Service]
WorkingDirectory=/srv/meknovia
EnvironmentFile=/srv/meknovia/.env
ExecStart=/usr/bin/npm run worker
Restart=on-failure
```

## Reverse proxy (Caddy example)

```
meknovia.example.org {
  reverse_proxy localhost:4000
}
```

## Things to know

- **Storage.** Uploads and builds go to local disk (`LOCAL_STORAGE_DIR`) or, when `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY` and `OBJECT_STORAGE_SECRET_KEY` are set, to S3-compatible object storage (set `OBJECT_STORAGE_ENDPOINT` for MinIO, R2, B2 and similar). Use object storage when you run more than one web process. Existing local files are not migrated automatically.
- **Rate limits** use Redis, so they work across processes.
- **Docker access** for the worker is powerful. Run it as a user that can run Docker and nothing else, on a machine you don't mind compiling untrusted-ish code on. Compilation is sandboxed (no network, resource limits), but treat the host accordingly.
- **Health:** `GET /api/v1/health` reports the database and Redis. Wire it into your monitoring.
- **Updating:** pull, `npm ci`, `npm run build`, restart both processes. Indexes are ensured on start-up; there are no separate migrations yet.
- **Logs:** the worker logs job completion and failure. The audit log (sign-ins and security events) is in the database.

## Not provided

No built-in backups, metrics, admin console, or moderation tools. Plan for those outside the app.
