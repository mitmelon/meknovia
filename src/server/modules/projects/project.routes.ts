import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { ProjectService } from "./project.service.js";
import { ProjectController } from "./project.controller.js";
import { requireAuth, authGuard } from "../../plugins/auth.js";

export async function projectRoutes(
  app: FastifyInstance,
  db: Db,
): Promise<void> {
  const service = new ProjectService(db);
  const controller = new ProjectController(service);
  const auth = authGuard;

  app.get("/", { preHandler: [auth] }, (req, reply) => controller.list(req, reply));
  app.post("/", { preHandler: [auth] }, (req, reply) =>
    controller.create(req, reply),
  );

  // Static route: takes precedence over "/:id" in Fastify's router.
  app.get("/activity", { preHandler: [auth] }, async (req) => {
    const user = requireAuth(req);
    return { ok: true, data: await service.recentActivity(user.userId, 25) };
  });

  app.get("/:id", { preHandler: [auth] }, (req, reply) =>
    controller.getById(req, reply),
  );
  app.patch("/:id", { preHandler: [auth] }, (req, reply) =>
    controller.update(req, reply),
  );
  app.delete("/:id", { preHandler: [auth] }, (req, reply) =>
    controller.remove(req, reply),
  );

  app.get("/:id/timeline", { preHandler: [auth] }, (req, reply) =>
    controller.timeline(req, reply),
  );
}
