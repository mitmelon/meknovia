import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { ResearchService } from "./research.service.js";
import { ProjectService } from "../projects/project.service.js";
import { requireAuth, authGuard } from "../../plugins/auth.js";
import { getQueue, createTaskRecord, updateTaskProgress } from "../../queues/index.js";
import { startResearchSchema } from "@meknovia/shared";

export async function researchRoutes(
  app: FastifyInstance,
  db: Db,
): Promise<void> {
  const service = new ResearchService(db);
  const projectService = new ProjectService(db);
  const auth = authGuard;

  /** Start a research background job. */
  app.post(
    "/projects/:id/research",
    { preHandler: [auth] },
    async (req, reply) => {
      const user = requireAuth(req);
      const id = (req.params as { id: string }).id;
      // Authorization check — throws if no access.
      await projectService.assertReadable(id, user.userId);
      const input = startResearchSchema.parse(req.body ?? {});

      const taskId = await createTaskRecord({
        projectId: id,
        userId: user.userId,
        taskType: "research",
      });
      await updateTaskProgress(taskId, { status: "pending", message: "Queued" });

      const queue = getQueue("research");
      await queue.add(
        "research",
        { projectId: id, userId: user.userId, taskId, prompt: input.prompt },
        {
          jobId: taskId, // one job per task record — duplicate adds are ignored
          attempts: 3,
          backoff: { type: "exponential", delay: 5000 },
          removeOnComplete: 100,
          removeOnFail: 500, // failed jobs kept for inspection (dead-letter)
        },
      );

      return reply.status(202).send({ ok: true, data: { taskId } });
    },
  );

  /** Get the latest research report for a project. */
  app.get(
    "/projects/:id/research",
    { preHandler: [auth] },
    async (req, reply) => {
      const user = requireAuth(req);
      const id = (req.params as { id: string }).id;
      await projectService.assertReadable(id, user.userId);
      const report = await service.getLatest(id);
      return reply.send({ ok: true, data: report });
    },
  );
}
