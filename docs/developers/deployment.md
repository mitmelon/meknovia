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

AI, supplier and search keys (`META_API_KEY`, `GOOGLE_API_KEY`, `MOUSER_API_KEY`, `PARALLEL_API_KEY` and the others) are passed through from the environment if set. Uploads and builds live in the `app-storage` volume, data in `mongo-data`. Back up both. You can keep the variables in a `.env` file next to the compose file instead of exporting them; Compose reads it.

| Variable | Default | What it does |
| --- | --- | --- |
| `MEKNOVIA_BIND` | `127.0.0.1` | Address the web port listens on. Docker's port rules bypass most host firewalls, so it stays private unless you set `0.0.0.0`. |
| `MEKNOVIA_PORT` | `4000` | Host port for the web app. |
| `MEKNOVIA_BUILD_DIR` | `/var/lib/meknovia-builds` | Scratch folder for firmware builds. The worker starts the compilers through the host's Docker and shares files by path, so this folder is mounted at the same path inside the worker and on the host. |

After the first start, build the firmware toolchain images on the same machine (see [Install](../getting-started/install.md)), and optionally seed the demo accounts:

```bash
docker compose -f docker-compose.deploy.yml exec web npm run demo:seed -- --yes
```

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

## Behind HestiaCP

HestiaCP's nginx can be the HTTPS front for the Docker Compose setup. You need root on the server, Docker with the Compose plugin, a (sub)domain pointing at the server, at least 4 GB of RAM and about 15 GB of free disk (the app, MongoDB, Redis and the toolchain images).

1. **Run MEKNOVIA** with Docker Compose as above, with `APP_URL=https://meknovia.example.org` and `TRUST_PROXY=true`. The web port stays on `127.0.0.1:4000`.
2. **Add the domain** in Hestia (Web, then Add web domain), and turn on **SSL** with **Let's Encrypt**.
3. **Create a proxy template.** As root, copy the nginx template your domain uses now. On a default install it's in `/usr/local/hestia/data/templates/web/nginx/` (or `nginx/php-fpm/` for nginx-only servers). Name the copies `meknovia.tpl` and `meknovia.stpl`. In both, replace the body of `location / { … }` with:

   ```nginx
   location / {
       proxy_pass http://127.0.0.1:4000;
       proxy_http_version 1.1;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_buffering off;          # task status is streamed (Server-Sent Events)
       proxy_read_timeout 1h;
       client_max_body_size 600m;    # video uploads can be up to 500 MB
   }
   ```

   Remove any other `location` blocks in the copies that serve files or PHP directly.
4. **Select it:** edit the domain, open Advanced options, choose `meknovia` as the proxy template (or the web template, on nginx-only servers), and save.
5. **Check:** `https://meknovia.example.org/api/v1/health` should report `"status":"ok"`.

{% hint style="warning" %}
The worker controls the host's Docker (see above). On a server that also hosts other sites, anyone who can run code in the worker could reach them. Prefer a server or VM used only for MEKNOVIA, or remove the Docker socket mount and accept that firmware builds are unavailable.
{% endhint %}

## Things to know

- **Storage.** Uploads and builds go to local disk (`LOCAL_STORAGE_DIR`) or, when `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY` and `OBJECT_STORAGE_SECRET_KEY` are set, to S3-compatible object storage (set `OBJECT_STORAGE_ENDPOINT` for MinIO, R2, B2 and similar). Use object storage when you run more than one web process. Existing local files are not migrated automatically.
- **Rate limits** use Redis, so they work across processes.
- **Docker access** for the worker is powerful. Run it as a user that can run Docker and nothing else, on a machine you don't mind compiling untrusted-ish code on. Compilation is sandboxed (no network, resource limits), but treat the host accordingly.
- **Health:** `GET /api/v1/health` reports the database and Redis. Wire it into your monitoring.
- **Updating:** pull, `npm ci`, `npm run build`, restart both processes. Indexes are ensured on start-up; there are no separate migrations yet.
- **Logs:** the worker logs job completion and failure. The audit log (sign-ins and security events) is in the database.

## Not provided

No built-in backups, metrics, admin console, or moderation tools. Plan for those outside the app.
