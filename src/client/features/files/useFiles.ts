import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FileRevision, ProjectFile, ProjectFileEntry } from "@meknovia/shared";
import { api } from "../../lib/api.js";

export const useFileList = (projectId: string) =>
  useQuery({ queryKey: ["files", projectId], queryFn: () => api.get<ProjectFileEntry[]>(`/projects/${projectId}/files`) });

export const useFile = (projectId: string, fileId: string | null) =>
  useQuery({
    queryKey: ["file", projectId, fileId],
    queryFn: () => api.get<ProjectFile>(`/projects/${projectId}/files/${fileId}`),
    enabled: !!fileId,
  });

export const useFileByPath = (projectId: string, path: string) => {
  const list = useFileList(projectId);
  const entry = list.data?.find((f) => f.path === path) ?? null;
  const file = useFile(projectId, entry?.id ?? null);
  return { entry, file, listLoading: list.isLoading };
};

export const useRevisions = (projectId: string, fileId: string, enabled: boolean) =>
  useQuery({
    queryKey: ["revisions", projectId, fileId],
    queryFn: () => api.get<FileRevision[]>(`/projects/${projectId}/files/${fileId}/revisions`),
    enabled,
  });

/** Save with optimistic concurrency. Updates every cache that shows this file. */
export function useSaveFile(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { fileId: string; content: string; baseRevision: number; message?: string }) =>
      api.put<ProjectFile>(`/projects/${projectId}/files/${v.fileId}`, { content: v.content, baseRevision: v.baseRevision, message: v.message }),
    onSuccess: (f) => {
      qc.setQueryData(["file", projectId, f.id], f);
      qc.invalidateQueries({ queryKey: ["files", projectId] });
      qc.invalidateQueries({ queryKey: ["buildability", projectId] });
      qc.invalidateQueries({ queryKey: ["revisions", projectId, f.id] });
      // The build plan is a file too: keep the Build panel in step with edits.
      if (f.path === "build/plan.json") qc.invalidateQueries({ queryKey: ["build", projectId] });
    },
  });
}

export function useCreateFile(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { path: string; content: string }) => api.post<ProjectFile>(`/projects/${projectId}/files`, v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["files", projectId] }),
  });
}

/** Queue a background task and refresh the task list. */
export function useQueueTask(projectId: string, path: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ taskId: string }>(`/projects/${projectId}${path}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks", projectId] }),
  });
}
