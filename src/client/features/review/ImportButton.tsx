import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { FileUp, Loader2, X } from "lucide-react";
import type { ImportResult } from "@meknovia/shared";
import { ApiError } from "../../lib/api.js";
import { importProject } from "../../lib/import.js";
import { Button } from "../../components/ui.js";

/** Import a project from a ZIP that MEKNOVIA exported (a student's hand-in, a classmate's copy, a backup). */
export function ImportButton() {
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const r = await importProject(file);
      qc.invalidateQueries({ queryKey: ["projects"] });
      if (r.skipped.length === 0 && r.changedSinceExport.length === 0) navigate(`/app/projects/${r.projectId}`);
      else setResult(r);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The import failed. Try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <>
      <input ref={input} type="file" accept=".zip,application/zip" hidden aria-label="Choose a project ZIP to import" onChange={(e) => void pick(e.target.files?.[0])} />
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <FileUp size={14} />} Import
      </Button>
      {error && <span role="alert" className="max-w-xs text-xs text-error">{error}</span>}
      {result && (
        <div role="dialog" aria-label="Import finished" className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 px-4">
          <div className="w-full max-w-md rounded-xl border border-border-subtle bg-bg-panel p-5 text-sm">
            <div className="mb-2 flex items-start justify-between">
              <h2 className="font-semibold">Imported with notes</h2>
              <button type="button" aria-label="Close" className="focus-ring rounded p-1" onClick={() => setResult(null)}><X size={14} /></button>
            </div>
            <p className="text-text-secondary">{result.files} file{result.files === 1 ? "" : "s"} and {result.uploads} upload{result.uploads === 1 ? "" : "s"} came in.</p>
            {result.changedSinceExport.length > 0 && <p className="mt-2 text-xs text-warning">These were changed after the export was made: {result.changedSinceExport.join(", ")}.</p>}
            {result.skipped.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-text-muted">
                {result.skipped.slice(0, 8).map((s) => <li key={s.path}><span className="font-mono">{s.path}</span>: {s.reason}</li>)}
              </ul>
            )}
            <div className="mt-4 flex justify-end"><Button size="sm" onClick={() => navigate(`/app/projects/${result.projectId}`)}>Open the project</Button></div>
          </div>
        </div>
      )}
    </>
  );
}
