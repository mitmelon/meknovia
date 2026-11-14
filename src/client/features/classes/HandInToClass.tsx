import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GraduationCap, Send } from "lucide-react";
import type { ClassSummary } from "@meknovia/shared";
import { api, ApiError } from "../../lib/api.js";
import { Button } from "../../components/ui.js";

export const useClasses = () => useQuery({ queryKey: ["classes"], queryFn: () => api.get<ClassSummary[]>("/classes") });

/** Used by a project's Review & feedback section: hand this project in to one of your classes. */
export function HandInToClass({ projectId }: { projectId: string }) {
  const classes = useClasses();
  const [classId, setClassId] = useState("");
  const qc = useQueryClient();
  const submit = useMutation({
    mutationFn: () => api.post(`/classes/${classId}/submissions`, { projectId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["class", classId] }),
  });
  const enrolled = (classes.data ?? []).filter((c) => c.role === "student");
  if (!enrolled.length) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-bg-panel p-3 text-xs" aria-label="Hand in to a class">
      <GraduationCap size={14} className="text-accent-text" />
      <span>Hand in to</span>
      <select value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Class" className="rounded border border-border-subtle bg-bg-workspace px-1.5 py-1">
        <option value="">Choose a class…</option>
        {enrolled.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.teacherName})</option>)}
      </select>
      <Button size="xs" variant="primary" disabled={!classId || submit.isPending} onClick={() => submit.mutate()}><Send size={12} /> {submit.isPending ? "Handing in…" : "Hand in"}</Button>
      {submit.isSuccess && <span role="status" className="text-success">Handed in. Your teacher has a copy; your project is unchanged.</span>}
      {submit.isError && <span role="alert" className="text-error">{(submit.error as ApiError).message}</span>}
    </div>
  );
}
