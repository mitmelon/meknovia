import { useEffect, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import { Eye, History, Pencil, RotateCcw, Save } from "lucide-react";
import type { ProjectFile } from "@meknovia/shared";
import "../../lib/monaco.js";
import { ApiError } from "../../lib/api.js";
import { MOD, timeAgo } from "../../lib/format.js";
import { api } from "../../lib/api.js";
import { Button, IconButton, Spinner } from "../../components/ui.js";
import { Markdown } from "../../components/Markdown.js";
import { SaveState } from "../workspace/panels/OverviewPanel.js";
import { useRevisions, useSaveFile } from "./useFiles.js";
import { useResolvedTheme } from "../../state/theme.js";
import { useEditorPrefs } from "../../state/editor-prefs.js";
import { FileStatus } from "./FileStatus.js";

/**
 * Monaco editor for a project file. Ctrl/Cmd+S saves. Saves send the base
 * revision; if someone (or the agent) saved in between, the server rejects
 * it and we offer to reload instead of overwriting.
 */
export function CodeEditor({ projectId, file, toolbar }: { projectId: string; file: ProjectFile; toolbar?: React.ReactNode }) {
  const theme = useResolvedTheme();
  const prefs = useEditorPrefs();
  const [value, setValue] = useState(file.content);
  const [base, setBase] = useState(file.revision);
  const [preview, setPreview] = useState(file.language === "markdown");
  const [history, setHistory] = useState(false);
  const save = useSaveFile(projectId);
  const saveRef = useRef<() => void>(() => { });
  const dirty = value !== file.content || base !== file.revision;
  const conflict = save.error instanceof ApiError && save.error.code === "REVISION_CONFLICT";

  // Adopt a newer server revision (e.g. the agent rewrote the file) only when
  // the user has no local edits; otherwise keep their work and let save report the conflict.
  const serverContent = useRef(file.content);
  useEffect(() => {
    if (value === serverContent.current) {
      setValue(file.content);
      setBase(file.revision);
    }
    serverContent.current = file.content;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id, file.revision]);

  saveRef.current = () => {
    if (value !== file.content || base !== file.revision) save.mutate({ fileId: file.id, content: value, baseRevision: base });
  };
  useEffect(() => {
    if (save.isSuccess && save.data) setBase(save.data.revision);
  }, [save.isSuccess, save.data]);

  const onMount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current());
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border-subtle bg-bg-panel px-3 text-xs">
        <span className="truncate font-mono text-text-secondary">{file.path}</span>
        <span className="shrink-0 whitespace-nowrap text-text-muted">v{base}</span>
        <FileStatus verification={file.verification} origin={file.origin} />
        <div className="flex-1" />
        <SaveState state={save.isPending ? "saving" : conflict || save.isError ? "error" : dirty ? "dirty" : save.isSuccess ? "saved" : "idle"} />
        {toolbar}
        {file.language === "markdown" && (
          <IconButton icon={preview ? Pencil : Eye} label={preview ? "Edit" : "Preview"} onClick={() => setPreview((v) => !v)} className="h-7 w-7" size={14} />
        )}
        <IconButton icon={History} label="Revision history" active={history} onClick={() => setHistory((v) => !v)} className="h-7 w-7" size={14} />
        <Button size="xs" disabled={!dirty || save.isPending} onClick={() => saveRef.current()}>
          <Save size={12} /> Save <span className="opacity-60">{MOD}+S</span>
        </Button>
      </div>
      {conflict && (
        <div role="alert" className="anim-fade flex items-center gap-3 border-b border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
          {(save.error as ApiError).message}
          <Button size="xs" variant="secondary" onClick={() => (setValue(file.content), setBase(file.revision), save.reset())}>
            <RotateCcw size={12} /> Discard mine and load latest
          </Button>
        </div>
      )}
      {save.isError && !conflict && <div role="alert" className="border-b border-error/30 bg-error/10 px-3 py-2 text-xs text-error">{(save.error as Error).message}</div>}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          {preview && file.language === "markdown" ? (
            <div className="h-full overflow-y-auto px-8 py-6"><div className="mx-auto max-w-3xl"><Markdown text={value} /></div></div>
          ) : (
            <Editor
              theme={theme === "dark" ? "meknovia-dark" : "meknovia-light"}
              path={`${projectId}/${file.path}`}
              language={file.language}
              value={value}
              onChange={(v) => setValue(v ?? "")}
              onMount={onMount}
              loading={<Spinner />}
              options={{
                fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace',
                fontSize: prefs.fontSize,
                wordWrap: prefs.wordWrap ? "on" : "off",
                minimap: { enabled: prefs.minimap, scale: 1 },
                smoothScrolling: true,
                cursorSmoothCaretAnimation: "on",
                scrollBeyondLastLine: false,
                tabSize: 2,
                automaticLayout: true,
                padding: { top: 12 },
              }}
            />
          )}
        </div>
        {history && <RevisionPanel projectId={projectId} file={file} onRestore={(c) => setValue(c)} />}
      </div>
    </div>
  );
}

function RevisionPanel({ projectId, file, onRestore }: { projectId: string; file: ProjectFile; onRestore: (content: string) => void }) {
  const revs = useRevisions(projectId, file.id, true);
  return (
    <aside className="anim-slide-left w-64 shrink-0 overflow-y-auto border-l border-border-subtle bg-bg-sidebar" aria-label="Revisions">
      <div className="px-3 py-2 text-[11px] font-medium text-text-muted">Revisions</div>
      {revs.isLoading ? <div className="p-3"><Spinner /></div> : (
        <ul className="space-y-px">
          {revs.data?.map((r) => (
            <li key={r.revision} className="group px-3 py-2 text-xs hover:bg-bg-elevated">
              <div className="flex items-center justify-between">
                <span className="font-mono">rev {r.revision}</span>
                <span className="text-[10px] text-text-muted">{timeAgo(r.createdAt)}</span>
              </div>
              <div className="mt-0.5 truncate text-text-muted">{r.origin}{r.message ? ` · ${r.message}` : ""}</div>
              {r.revision !== file.revision && (
                <button
                  type="button"
                  className="focus-ring mt-1 text-[11px] text-accent-text opacity-0 transition-opacity hover:underline group-hover:opacity-100 focus:opacity-100"
                  onClick={async () => onRestore((await api.get<{ content: string }>(`/projects/${projectId}/files/${file.id}/revisions/${r.revision}`)).content)}
                >
                  Load into editor (save to restore)
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
