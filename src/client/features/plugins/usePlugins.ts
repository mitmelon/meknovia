import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InstalledPlugin, PartDef } from "@meknovia/shared";
import { api } from "../../lib/api.js";

export const usePlugins = () => useQuery({ queryKey: ["plugins"], queryFn: () => api.get<InstalledPlugin[]>("/plugins") });

/** Circuit parts from the user's enabled plugins, labelled with where they come from. */
export function usePluginParts(): PartDef[] {
  const q = usePlugins();
  return useMemo(
    () => (q.data ?? []).filter((p) => p.enabled).flatMap((p) => p.plugin.provides.parts.map((d): PartDef => ({ ...d, source: p.plugin.name }))),
    [q.data],
  );
}

export function usePluginActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["plugins"] });
  return {
    install: useMutation({ mutationFn: (doc: unknown) => api.post<InstalledPlugin>("/plugins", doc), onSuccess: done }),
    setEnabled: useMutation({ mutationFn: (v: { id: string; enabled: boolean }) => api.patch<InstalledPlugin>(`/plugins/${v.id}`, { enabled: v.enabled }), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => api.delete(`/plugins/${id}`), onSuccess: done }),
  };
}
