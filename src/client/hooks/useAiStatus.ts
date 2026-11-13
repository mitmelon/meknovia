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

export interface VoiceProviderInfo {
  provider: string;
  model: string | null;
  source: "server" | "user";
}
export interface VoiceStatus {
  speechToText: VoiceProviderInfo | null;
  textToSpeech: VoiceProviderInfo | null;
}

/** Which AI provider (if any) can transcribe / speak for this user. */
export function useVoiceStatus() {
  return useQuery({
    queryKey: ["voice-status"],
    queryFn: () => api.get<VoiceStatus>("/voice/status"),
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
