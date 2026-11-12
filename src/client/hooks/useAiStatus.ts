import { useQuery } from "@tanstack/react-query";
import type { AiStatus, HealthResponse } from "@meknovia/shared";
import { api } from "../lib/api.js";

export function useAiStatus() {
  return useQuery({
    queryKey: ["ai-status"],
    queryFn: () => api.get<AiStatus>("/ai/status"),
    staleTime: 60_000,
  });
}

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => api.get<HealthResponse>("/health"),
    refetchInterval: 30_000,
    retry: false,
  });
}
