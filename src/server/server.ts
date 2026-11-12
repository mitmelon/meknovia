import { env } from "./config/env.js";
import { buildApp, VERSION } from "./app.js";
import { closeDb } from "./db/mongo.js";
import { closeRedis } from "./db/redis.js";

/** HTTP process entry point for the MEKNOVIA application. */
async function start() {
  try {
    const app = await buildApp();
    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`MEKNOVIA v${VERSION} listening on http://${env.HOST}:${env.PORT}`);

    const shutdown = async (signal: string) => {
      app.log.info(`${signal} received, shutting down`);
      await app.close();
      await Promise.allSettled([closeDb(), closeRedis()]);
      process.exit(0);
    };
    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

void start();
