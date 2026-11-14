import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "mongodb";
import { z } from "zod";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { KitService } from "./kit.service.js";
import { SourcingService } from "../procurement/sourcing.service.js";
import { FirmwareService } from "../firmware/firmware.service.js";
import { BuildabilityService } from "../procurement/buildability.service.js";
import { ToolsService } from "../procurement/tools.service.js";
import { AlternativesService } from "../procurement/alternatives.service.js";
import { ExportService } from "../export/export.service.js";

type P = { id: string; buildId: string; itemId: string };

const planBodySchema = z
  .object({
    /** What the user knows about their hardware ("it's an 8052 trainer from 1995"). */
    instruction: z.string().max(2000).optional(),
    /** A failed build whose log the agent should fix. */
    buildId: z.string().max(40).optional(),
  })
  .strict();

/** Project tooling: AI file generation, parts sourcing, firmware builds, export. */
export async function engineeringRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const kit = new KitService(db);
  const sourcing = new SourcingService(db);
  const firmware = new FirmwareService(db);
  const exporter = new ExportService(db);
  const buildability = new BuildabilityService(db);
  const alternatives = new AlternativesService(db);
  const tools = new ToolsService(db);
  const opts = { preHandler: [authGuard] };
  const ctx = (req: FastifyRequest) => ({ u: requireAuth(req).userId, p: req.params as P });

  app.post("/projects/:id/generate-files", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(202).send({ ok: true, data: { taskId: await kit.queue(p.id, u) } });
  });

  app.get("/projects/:id/tools", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await tools.view(p.id, u) });
  });
  app.post("/projects/:id/tools", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(201).send({ ok: true, data: await tools.add(p.id, u, req.body) });
  });
  app.patch("/projects/:id/tools/:itemId", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await tools.update(p.id, u, p.itemId, req.body) });
  });
  app.delete("/projects/:id/tools/:itemId", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await tools.remove(p.id, u, p.itemId) });
  });
  app.post("/projects/:id/tools/:itemId/find", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await tools.find(p.id, u, p.itemId, req.body) });
  });
  app.get("/projects/:id/buildability", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await buildability.assess(p.id, u) });
  });
  app.post("/projects/:id/bom/:itemId/alternatives", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await alternatives.find(p.id, u, p.itemId, req.body) });
  });
  app.post("/projects/:id/bom/:itemId/swap", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await alternatives.swap(p.id, u, p.itemId, req.body) });
  });
  app.post("/projects/:id/bom/source", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(202).send({ ok: true, data: { taskId: await sourcing.queue(p.id, u) } });
  });

  app.post("/parts/search", opts, async (req) => ({ ok: true, data: await sourcing.searchParts(requireAuth(req).userId, req.body) }));
  // No board list: which real toolchains this server can run, and the installed native tools.
  app.get("/firmware/toolchains", opts, async () => ({ ok: true, data: await firmware.status() }));

  // Agent identifies the hardware and writes firmware/build.json (+ sources), verified against the real toolchain.
  app.post("/projects/:id/firmware/plan", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    const body = planBodySchema.parse(req.body ?? {});
    return reply.status(202).send({ ok: true, data: await firmware.queuePlan(p.id, u, { mode: "plan", ...body }) });
  });
  // Check the current firmware/build.json against the real toolchain (no AI). Installs it on first use.
  app.post("/projects/:id/firmware/verify", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(202).send({ ok: true, data: await firmware.queuePlan(p.id, u, { mode: "verify" }) });
  });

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
    const { build, name, stream, size } = await firmware.artifact(p.id, p.buildId, u);
    const safe = name.replace(/[^A-Za-z0-9._-]/g, "_");
    reply
      .header("Content-Type", "application/octet-stream")
      .header("Content-Disposition", `attachment; filename="${build.id.slice(-6)}-${safe}"`)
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
