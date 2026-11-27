import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { authGuard } from "../../plugins/auth.js";
import { UploadService } from "./upload.service.js";
import { UploadController } from "./upload.controller.js";

export async function uploadRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const controller = new UploadController(new UploadService(db));
  const opts = { preHandler: [authGuard] };

  app.post("/projects/:id/assets", opts, (req, reply) => controller.upload(req, reply));
  app.post("/projects/:id/assets/generate", opts, (req, reply) => controller.generate(req, reply));
  app.get("/projects/:id/assets", opts, (req, reply) => controller.list(req, reply));
  app.get("/projects/:id/assets/:assetId/content", opts, (req, reply) => controller.content(req, reply));
  app.patch("/projects/:id/assets/:assetId", opts, (req, reply) => controller.update(req, reply));
  app.delete("/projects/:id/assets/:assetId", opts, (req, reply) => controller.remove(req, reply));
}
