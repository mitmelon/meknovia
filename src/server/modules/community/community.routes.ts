import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "mongodb";
import { z } from "zod";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { CommunityService } from "./community.service.js";
import { VerificationService } from "./verification.service.js";

type P = { id: string; slug: string; commentId: string };
const fileQuery = z.object({ path: z.string().min(1).max(300), version: z.coerce.number().int().min(1).optional() });

/** Publishing, discovery, forks, discussion, independent reports and verification levels. */
export async function communityRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const community = new CommunityService(db);
  const verification = new VerificationService(db);
  const opts = { preHandler: [authGuard] };
  const ctx = (req: FastifyRequest) => ({ u: requireAuth(req).userId, p: req.params as P });

  // The owner's side, per project.
  app.get("/projects/:id/verification", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await verification.assess(p.id, u) });
  });
  app.put("/projects/:id/verification", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await verification.record(p.id, u, req.body) });
  });
  app.get("/projects/:id/publication", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await community.forProject(p.id, u) });
  });
  app.post("/projects/:id/publish", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(201).send({ ok: true, data: await community.publish(p.id, u, req.body) });
  });
  app.post("/projects/:id/unpublish", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    await community.withdraw(p.id, u);
    return reply.send({ ok: true, data: { withdrawn: true } });
  });

  // Everyone's side, per publication.
  app.get("/community/mine", opts, async (req, reply) => reply.send({ ok: true, data: await community.mine(requireAuth(req).userId) }));
  app.get("/community/publications", opts, async (req, reply) => reply.send({ ok: true, data: await community.list(req.query, requireAuth(req).userId) }));
  app.get("/community/publications/:slug", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await community.get(p.slug, u) });
  });
  app.get("/community/publications/:slug/file", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    const q = fileQuery.parse(req.query);
    return reply.send({ ok: true, data: await community.file(p.slug, u, q.path, q.version) });
  });
  app.post("/community/publications/:slug/fork", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(201).send({ ok: true, data: await community.fork(p.slug, u, req.body) });
  });
  app.get("/community/publications/:slug/comments", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await community.comments(p.slug, u) });
  });
  app.post("/community/publications/:slug/comments", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.status(201).send({ ok: true, data: await community.addComment(p.slug, u, req.body) });
  });
  app.delete("/community/publications/:slug/comments/:commentId", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    await community.deleteComment(p.slug, p.commentId, u);
    return reply.send({ ok: true, data: { deleted: true } });
  });
  app.get("/community/publications/:slug/reports", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await community.reproductions(p.slug, u) });
  });
  app.put("/community/publications/:slug/reports", opts, async (req, reply) => {
    const { u, p } = ctx(req);
    return reply.send({ ok: true, data: await community.report(p.slug, u, req.body) });
  });
}
