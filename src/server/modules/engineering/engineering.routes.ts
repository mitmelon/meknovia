import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "mongodb";
import { HARDWARE_TARGETS } from "@meknovia/shared";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { KitService } from "./kit.service.js";
import { SourcingService } from "../procurement/sourcing.service.js";
import { FirmwareService } from "../firmware/firmware.service.js";
import { ExportService } from "../export/export.service.js";

type P = { id: string; buildId: string };

/** Project tooling: AI file generation, parts sourcing, firmware builds, export. */
export async function engineeringRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const kit = new KitService(db);
  const sourcing = new SourcingService(db);
  const firmware = new FirmwareService(db);
  const exporter = new ExportService(db);
  const opts = { preHandler: [authGuard] };
  const ctx = (req: FastifyRequest) => ({ u: requireAuth(req).userId, p: req.params as P });

  app.post("/projects/:id/generate-files", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(202).send({ ok: true, data: { taskId: await kit.queue(p.id, u) } });
  });

  app.post("/projects/:id/bom/source", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(202).send({ ok: true, data: { taskId: await sourcing.queue(p.id, u) } });
  });

  app.get("/firmware/targets", opts, async () => ({ ok: true, data: { targets: HARDWARE_TARGETS, ...(await firmware.status()) } }));

  app.post("/projects/:id/firmware/build", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(202).send({ ok: true, data: await firmware.queue(p.id, u) });
  });
  app.get("/projects/:id/firmware/builds", opts, async (req) => {
    const { u, p } = ctx(req);
    return { ok: true, data: await firmware.list(p.id, u) };
  });
  app.get("/projects/:id/firmware/builds/:buildId/artifact", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    const { build, stream, size } = await firmware.artifact(p.id, p.buildId, u);
    reply
      .header("Content-Type", "application/octet-stream")
      .header("Content-Disposition", `attachment; filename="firmware-${build.target}-${build.id.slice(-6)}.hex"`)
      .header("X-Content-Type-Options", "nosniff");
    if (size != null) reply.header("Content-Length", String(size));
    return reply.send(stream);
  });

  app.get("/projects/:id/export", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    const { filename, stream } = await exporter.build(p.id, u);
    return reply
      .header("Content-Type", "application/zip")
      .header("Content-Disposition", `attachment; filename="${filename}"`)
      .send(stream);
  });
}
