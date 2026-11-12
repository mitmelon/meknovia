import type { FastifyRequest, FastifyReply } from "fastify";
import { ProjectService } from "./project.service.js";
import { requireAuth } from "../../plugins/auth.js";
import { paginationQuerySchema } from "@meknovia/shared";

export class ProjectController {
  constructor(private service: ProjectService) {}

  async list(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const query = paginationQuerySchema.parse(req.query);
    const search = (req.query as { search?: string }).search;
    const result = await this.service.list(user.userId, {
      page: query.page,
      limit: query.limit,
      search,
    });
    return reply.send({ ok: true, data: result });
  }

  async create(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const project = await this.service.create(user.userId, req.body);
    return reply.status(201).send({ ok: true, data: project });
  }

  async getById(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const id = (req.params as { id: string }).id;
    const project = await this.service.getById(id, user.userId);
    return reply.send({ ok: true, data: project });
  }

  async update(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const id = (req.params as { id: string }).id;
    const project = await this.service.update(id, user.userId, req.body);
    return reply.send({ ok: true, data: project });
  }

  async remove(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const id = (req.params as { id: string }).id;
    await this.service.delete(id, user.userId);
    return reply.send({ ok: true, data: { deleted: true } });
  }

  async timeline(req: FastifyRequest, reply: FastifyReply) {
    const user = requireAuth(req);
    const id = (req.params as { id: string }).id;
    const query = paginationQuerySchema.parse(req.query);
    const result = await this.service.getTimeline(id, user.userId, {
      page: query.page,
      limit: query.limit,
    });
    return reply.send({ ok: true, data: result });
  }
}
