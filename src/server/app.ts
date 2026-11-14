import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { env } from "./config/env.js";
import { getDb, pingDb } from "./db/mongo.js";
import { pingRedis } from "./db/redis.js";
import { errorHandlerPlugin } from "./plugins/error-handler.js";
import { authPlugin } from "./plugins/auth.js";
import { securityPlugin } from "./plugins/security.js";
import { requestLimitPlugin, type RequestLimitOptions } from "./plugins/request-limit.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { projectRoutes } from "./modules/projects/project.routes.js";
import { researchRoutes } from "./modules/research/research.routes.js";
import { aiRoutes } from "./modules/ai/ai.routes.js";
import { uploadRoutes } from "./modules/uploads/upload.routes.js";
import { assistantRoutes } from "./modules/assistant/assistant.routes.js";
import { hardwareRoutes } from "./modules/hardware/hardware.routes.js";
import { taskRoutes } from "./modules/tasks/tasks.routes.js";
import { credentialRoutes } from "./modules/credentials/credentials.routes.js";
import { fileRoutes } from "./modules/files/files.routes.js";
import { importRoutes } from "./modules/export/import.routes.js";
import { accountRoutes } from "./modules/account/account.routes.js";
import { notificationRoutes } from "./modules/notifications/notifications.routes.js";
import { classRoutes } from "./modules/classes/classes.routes.js";
import { explorerRoutes } from "./modules/explorer/explorer.routes.js";
import { pluginRoutes } from "./modules/plugins/plugins.routes.js";
import { communityRoutes } from "./modules/community/community.routes.js";
import { engineeringRoutes } from "./modules/engineering/engineering.routes.js";
import { testingRoutes } from "./modules/testing/testing.routes.js";
import { voiceRoutes } from "./modules/voice/voice.routes.js";
import { buildRoutes } from "./modules/build/build.routes.js";
import { MAX_FILES_PER_UPLOAD, UPLOAD_LIMITS } from "@meknovia/shared";

export const VERSION = "0.1.0";
const startTime = Date.now();

/** Directory containing the production client build (`vite build`). */
export const CLIENT_DIST = resolve(process.cwd(), "dist/client");

export interface BuildAppOptions {
  /** Serve the built client from dist/client. Defaults to true in production. */
  serveClient?: boolean;
  logger?: boolean;
  /** Override the request rate limits (tests). */
  rateLimits?: RequestLimitOptions;
}

/**
 * Build the single MEKNOVIA Fastify application: API under /api/v1 and, in
 * production, the compiled React client with an SPA fallback.
 */
export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const serveClient =
    (opts.serveClient ?? env.NODE_ENV === "production") && existsSync(CLIENT_DIST);

  const app = Fastify({
    logger:
      opts.logger === false
        ? false
        : { level: env.NODE_ENV === "production" ? "info" : "debug" },
    bodyLimit: 25 * 1024 * 1024,
    trustProxy: env.TRUST_PROXY,
  });

  await app.register(cookie, {});
  await app.register(cors, {
    origin: env.CORS_ORIGIN.split(",").map((s) => s.trim()),
    credentials: true,
  });
  // Global ceiling = the largest per-kind limit; each kind is enforced while streaming.
  await app.register(multipart, {
    limits: {
      fileSize: Math.max(...Object.values(UPLOAD_LIMITS)),
      files: MAX_FILES_PER_UPLOAD,
      fields: 10,
      fieldSize: 4096,
    },
  });
  await app.register(websocket, {});

  // Applied directly (not via app.register) so the error handler and session
  // hook are not encapsulated and apply to every route scope.
  const indexPath = resolve(CLIENT_DIST, "index.html");
  await errorHandlerPlugin(app, {
    spaIndex: serveClient ? () => readFile(indexPath, "utf8") : undefined,
  });
  // Security headers and the CSRF check come first, so they cover every route.
  await securityPlugin(app);
  await authPlugin(app);
  // After auth, so request limits can be per signed-in person.
  await requestLimitPlugin(app, opts.rateLimits);

  const db = await getDb();

  await app.register(
    async (api) => {
      api.get("/health", async (_req, reply) => {
        const [dbOk, redisOk] = await Promise.all([pingDb(), pingRedis()]);
        return reply.send({
          ok: true,
          data: {
            status: dbOk && redisOk ? "ok" : "degraded",
            service: "meknovia",
            version: VERSION,
            uptimeMs: Date.now() - startTime,
            checks: { mongodb: dbOk ? "ok" : "down", redis: redisOk ? "ok" : "down" },
          },
        });
      });

      await api.register(async (a) => aiRoutes(a, db), { prefix: "/ai" });
      await api.register(async (a) => authRoutes(a, db), { prefix: "/auth" });
      await api.register(async (a) => projectRoutes(a, db), { prefix: "/projects" });
      await api.register(async (a) => researchRoutes(a, db));
      await api.register(async (a) => uploadRoutes(a, db));
      await api.register(async (a) => assistantRoutes(a, db));
      await api.register(async (a) => hardwareRoutes(a, db));
      await api.register(async (a) => taskRoutes(a, db));
      await api.register(async (a) => credentialRoutes(a, db));
      await api.register(async (a) => fileRoutes(a, db));
      await api.register(async (a) => engineeringRoutes(a, db));
      await api.register(async (a) => testingRoutes(a, db));
      await api.register(async (a) => voiceRoutes(a, db));
      await api.register(async (a) => buildRoutes(a, db));
      await api.register(async (a) => communityRoutes(a, db));
      await api.register(async (a) => importRoutes(a, db));
      await api.register(async (a) => pluginRoutes(a, db));
      await api.register(async (a) => explorerRoutes(a, db));
      await api.register(async (a) => classRoutes(a, db));
      await api.register(async (a) => accountRoutes(a, db));
      await api.register(async (a) => notificationRoutes(a, db));
    },
    { prefix: "/api/v1" },
  );

  if (serveClient) {
    // Hashed assets, index.html, favicon, etc. SPA fallback is in the
    // not-found handler and never applies to /api/*.
    await app.register(fastifyStatic, { root: CLIENT_DIST, wildcard: false });
  }

  return app;
}
