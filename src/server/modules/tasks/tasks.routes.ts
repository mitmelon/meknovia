import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { authGuard, requireAuth } from "../../plugins/auth.js";
import { ProjectService } from "../projects/project.service.js";
import { listProjectTasks } from "../../queues/index.js";

const POLL_MS = 1500;
const HEARTBEAT_MS = 20_000;

/**
 * Background task status for a project.
 *
 * GET /projects/:id/tasks         — recent tasks (JSON)
 * GET /projects/:id/tasks/stream  — Server-Sent Events: emits `tasks` whenever
 *   any task changes. The server reads ai_tasks on an interval (MongoDB change
 *   streams need a replica set, which local dev usually lacks).
 */
export async function taskRoutes(app: FastifyInstance, db: Db): Promise<void> {
  const projects = new ProjectService(db);
  const opts = { preHandler: [authGuard] };

  app.get("/projects/:id/tasks", opts, async (req) => {
    const user = requireAuth(req);
    const { id } = req.params as { id: string };
    await projects.assertReadable(id, user.userId);
    return { ok: true, data: await listProjectTasks(id) };
  });

  app.get("/projects/:id/tasks/stream", opts, async (req, reply) => {
    const user = requireAuth(req);
    const { id } = req.params as { id: string };
    await projects.assertReadable(id, user.userId);

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    let last = "";
    let closed = false;
    const send = async () => {
      if (closed) return;
      try {
        const tasks = await listProjectTasks(id);
        const json = JSON.stringify(tasks);
        if (json !== last) {
          last = json;
          res.write(`event: tasks\ndata: ${json}\n\n`);
        }
      } catch (err) {
        req.log.error({ err }, "task stream read failed");
      }
    };
    await send();
    const poll = setInterval(send, POLL_MS);
    const beat = setInterval(() => !closed && res.write(": keep-alive\n\n"), HEARTBEAT_MS);
    req.raw.on("close", () => {
      closed = true;
      clearInterval(poll);
      clearInterval(beat);
    });
  });
}
