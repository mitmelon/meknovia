import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AiTask } from "@meknovia/shared";
import { api } from "../lib/api.js";

export type TaskRow = Pick<
  AiTask,
  "id" | "taskType" | "status" | "progress" | "message" | "error" | "retries" | "createdAt" | "completedAt" | "resultRef"
>;

/**
 * Live background tasks for a project via Server-Sent Events, with the REST
 * list as the initial value. When a task finishes, the data it produced
 * (research, files) is refetched.
 */
export function useTaskStream(projectId: string) {
  const qc = useQueryClient();
  const prev = useRef<Map<string, string>>(new Map());
  const seeded = useRef(false);

  const query = useQuery({
    queryKey: ["tasks", projectId],
    queryFn: () => api.get<TaskRow[]>(`/projects/${projectId}/tasks`),
  });

  useEffect(() => {
    seeded.current = false;
    const es = new EventSource(`/api/v1/projects/${projectId}/tasks/stream`, { withCredentials: true });
    es.addEventListener("tasks", (e) => {
      const tasks = JSON.parse((e as MessageEvent<string>).data) as TaskRow[];
      qc.setQueryData(["tasks", projectId], tasks);
      const firstEvent = !seeded.current;
      seeded.current = true;
      for (const t of tasks) {
        const before = prev.current.get(t.id);
        const finished = t.status === "completed" || t.status === "failed";
        // Fast jobs can go queued → completed between two events, so a task we've
        // never seen that is already finished (after the first event) also counts.
        if (finished && (before ? before !== t.status : !firstEvent)) {
          if (t.taskType === "research") qc.invalidateQueries({ queryKey: ["research", projectId] });
          if (t.taskType === "image-generation") qc.invalidateQueries({ queryKey: ["assets", projectId] });
          // These jobs write project files (and firmware builds / artifacts).
          if (t.taskType === "engineering-generation" || t.taskType === "procurement-search" || t.taskType === "firmware-build") {
            qc.invalidateQueries({ queryKey: ["files", projectId] });
            qc.invalidateQueries({ queryKey: ["file", projectId] });
          }
          if (t.taskType === "build-planning") {
            qc.invalidateQueries({ queryKey: ["build", projectId] });
            qc.invalidateQueries({ queryKey: ["files", projectId] });
            qc.invalidateQueries({ queryKey: ["file", projectId] });
          }
          if (t.taskType === "firmware-build") {
            qc.invalidateQueries({ queryKey: ["builds", projectId] });
            qc.invalidateQueries({ queryKey: ["assets", projectId] });
          }
          qc.invalidateQueries({ queryKey: ["timeline", projectId] });
        }
        prev.current.set(t.id, t.status);
      }
    });
    // EventSource reconnects on its own after network errors.
    return () => es.close();
  }, [projectId, qc]);

  return query;
}
