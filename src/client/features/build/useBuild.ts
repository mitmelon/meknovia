import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BuildPlan, StepProgress, UpdateStepProgressInput } from "@meknovia/shared";
import { api } from "../../lib/api.js";

export interface BuildState {
  plan: BuildPlan | null;
  planProblem: string | null;
  planRevision: number | null;
  progress: StepProgress[];
  orphaned: number;
}

export const useBuildState = (projectId: string) =>
  useQuery({ queryKey: ["build", projectId], queryFn: () => api.get<BuildState>(`/projects/${projectId}/build`) });

/** Save one step's progress and merge the server's answer into the cached state. */
export function useUpdateStep(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { stepId: string; body: UpdateStepProgressInput }) =>
      api.patch<StepProgress>(`/projects/${projectId}/build/steps/${encodeURIComponent(v.stepId)}`, v.body),
    onSuccess: (p) => {
      qc.setQueryData<BuildState>(["build", projectId], (old) =>
        old ? { ...old, progress: [...old.progress.filter((x) => x.stepId !== p.stepId), p] } : old,
      );
      qc.invalidateQueries({ queryKey: ["timeline", projectId] });
    },
  });
}

export function usePlanBuild(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (instruction?: string) => api.post<{ taskId: string }>(`/projects/${projectId}/build/plan`, instruction ? { instruction } : {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks", projectId] }),
  });
}
