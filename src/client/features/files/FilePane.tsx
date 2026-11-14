import { useMemo, useState } from "react";
import { Box, CircuitBoard, Code2, FileQuestion } from "lucide-react";
import { assemblySchema, circuitSchema, type ProjectFile } from "@meknovia/shared";
import { Badge, Button, EmptyState, Spinner } from "../../components/ui.js";
import { CodeEditor } from "./CodeEditor.js";
import { PriceListEditor } from "./PriceListEditor.js";
import { useFile, useFileByPath } from "./useFiles.js";
import { ModelViewer } from "../cad/ModelViewer.js";
import { CircuitEditor } from "../circuit/CircuitEditor.js";

/** Opens a project file in the right view; every structured view can drop to raw JSON. */
export function FilePane({ projectId, fileId }: { projectId: string; fileId: string }) {
  const q = useFile(projectId, fileId);
  if (q.isLoading) return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  if (q.isError || !q.data) return <EmptyState icon={FileQuestion} title="File not found" className="pt-24">It may have been deleted or renamed.</EmptyState>;
  const f = q.data;
  if (f.path === "bom/price-list.json") return <PriceListEditor projectId={projectId} file={f} />;
  if (f.path === "hardware/circuit.json") return <Structured projectId={projectId} file={f} kind="circuit" />;
  if (f.path === "cad/assembly.json") return <Structured projectId={projectId} file={f} kind="assembly" />;
  return <CodeEditor projectId={projectId} file={f} />;
}

function Structured({ projectId, file, kind }: { projectId: string; file: ProjectFile; kind: "circuit" | "assembly" }) {
  const [raw, setRaw] = useState(false);
  // The 3D view draws the circuit's wires when the project has one.
  const circuitFile = useFileByPath(projectId, "hardware/circuit.json").file.data;
  const circuit = useMemo(() => {
    if (kind !== "assembly" || !circuitFile) return null;
    try {
      const r = circuitSchema.safeParse(JSON.parse(circuitFile.content));
      return r.success ? r.data : null;
    } catch {
      return null;
    }
  }, [kind, circuitFile]);
  const parsed = useMemo(() => {
    try {
      return (kind === "circuit" ? circuitSchema : assemblySchema).safeParse(JSON.parse(file.content));
    } catch {
      return null;
    }
  }, [file.content, kind]);
  const ok = !!parsed?.success;
  const Icon = kind === "circuit" ? CircuitBoard : Box;

  if (raw || !ok) {
    return (
      <CodeEditor
        projectId={projectId}
        file={file}
        toolbar={ok ? <Button size="xs" variant="ghost" onClick={() => setRaw(false)}><Icon size={12} /> {kind === "circuit" ? "Diagram" : "3D view"}</Button> : <Badge tone="warning">invalid format: fix the JSON</Badge>}
      />
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border-subtle bg-bg-panel px-3 text-xs">
        <Icon size={14} className={kind === "circuit" ? "text-information" : "text-accent-text"} />
        <span className="font-mono text-text-secondary">{file.path}</span>
        <span className="font-mono text-text-muted">rev {file.revision}</span>
        <div className="flex-1" />
        <Button size="xs" variant="ghost" onClick={() => setRaw(true)}><Code2 size={12} /> Edit JSON</Button>
      </div>
      <div className="min-h-0 flex-1">
        {kind === "circuit" ? (
          <CircuitEditor projectId={projectId} file={file} circuit={parsed.data as Parameters<typeof CircuitEditor>[0]["circuit"]} />
        ) : (
          <ModelViewer assembly={parsed.data as Parameters<typeof ModelViewer>[0]["assembly"]} circuit={circuit} />
        )}
      </div>
    </div>
  );
}
