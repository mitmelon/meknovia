import { useQuery } from "@tanstack/react-query";
import type { HardwareDevice, ProjectAsset, ProjectEvent, ResearchReport } from "@meknovia/shared";
import { api } from "../../lib/api.js";

/** Shared queries for the workspace. Query keys are reused across panels so data loads once. */
export const useAssets = (projectId: string) =>
  useQuery({ queryKey: ["assets", projectId], queryFn: () => api.get<ProjectAsset[]>(`/projects/${projectId}/assets`) });

export const useResearch = (projectId: string) =>
  useQuery({ queryKey: ["research", projectId], queryFn: () => api.get<ResearchReport | null>(`/projects/${projectId}/research`) });

export const useDevices = (projectId: string) =>
  useQuery({ queryKey: ["hardware", projectId], queryFn: () => api.get<HardwareDevice[]>(`/projects/${projectId}/hardware`) });

export const useTimeline = (projectId: string) =>
  useQuery({
    queryKey: ["timeline", projectId],
    queryFn: () => api.get<{ events: ProjectEvent[]; total: number }>(`/projects/${projectId}/timeline?limit=100`),
  });
