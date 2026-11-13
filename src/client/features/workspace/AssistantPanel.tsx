import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowUp, Bot, Eraser, FileCode2, Gauge, Image as ImageIcon, Mic, MicOff, Paperclip, Terminal, Video, VideoOff, Volume2, X, Zap, Code2, Brain } from "lucide-react";
import { AI_PROVIDER_LABELS, type AssistantMessage, type AssistantReply, type ProjectAsset, type ProjectFile, type ProjectFileEntry } from "@meknovia/shared";
import { api, ApiError } from "../../lib/api.js";
import { assetUrl, uploadFiles } from "../../lib/upload.js";
import { useCreateFile, useFileList, useSaveFile } from "../files/useFiles.js";
import { CameraPanel, type CameraHandle } from "../assistant/CameraPanel.js";
import { useVoice } from "../assistant/useVoice.js";
import { VoiceMenu } from "../assistant/VoiceMenu.js";
import { cn } from "../../lib/cn.js";
import { MOD } from "../../lib/format.js";
import { useAiStatus } from "../../hooks/useAiStatus.js";
import { useSerial } from "../../state/serial.js";
import { useAssistantDraft } from "../../state/assistant-draft.js";
import { fileTab, useWorkspace, type SectionId } from "../../state/workspace.js";
import { Markdown } from "../../components/Markdown.js";
import { Badge, EmptyState, IconButton, Skeleton } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";
import { useAssets } from "./useProjectData.js";
import { SECTION_BY_ID } from "./sections.js";

type Mode = "reasoning" | "fast" | "coding";
const MODES: { id: Mode; label: string; icon: typeof Brain; tip: string }[] = [
  { id: "reasoning", label: "Reason", icon: Brain, tip: "Engineering reasoning: Gemini 3.8 Flash or Muse Spark" },
  { id: "coding", label: "Code", icon: Code2, tip: "Firmware and code help" },
  { id: "fast", label: "Fast", icon: Zap, tip: "Quick answers: Gemini 3.5 Flash-Lite or Muse Ember" },
];

const SUGGESTIONS = [
  "What should I do first on this project?",
  "Explain how this works for a beginner.",
  "What parts will I probably need?",
  "What safety risks should I know about?",
];

export function AssistantPanel({ projectId, section, openFilePath }: { projectId: string; section: SectionId; openFilePath?: string }) {
  const qc = useQueryClient();
  const openTab = useWorkspace((s) => s.open);
  const [camera, setCamera] = useState(false);
  const [frameEachMessage, setFrameEachMessage] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const cameraRef = useRef<CameraHandle>(null);
  const [talk, setTalk] = useState(false);
  const talkRef = useRef(false);
  talkRef.current = talk;
  const [pendingSave, setPendingSave] = useState<{ path: string; content: string; existing: ProjectFileEntry | null } | null>(null);
  const files = useFileList(projectId);
  const saveFile = useSaveFile(projectId);
  const createFile = useCreateFile(projectId);
  const ai = useAiStatus();
  const assets = useAssets(projectId);
  const serialTail = useSerial((s) => s.tail);
  const serialLines = useSerial((s) => s.lines.length);
  const serialConnected = useSerial((s) => s.status === "connected" && s.projectId === projectId);
  const close = useWorkspace((s) => s.set);
  const draft = useAssistantDraft();
  const [mode, setMode] = useState<Mode>("reasoning");
  const [picker, setPicker] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const history = useQuery({
    queryKey: ["assistant", projectId],
    queryFn: () => api.get<AssistantMessage[]>(`/projects/${projectId}/assistant/messages`),
  });

  const send = useMutation({
    mutationFn: (body: { message: string; assetIds: string[]; serialLog?: string }) =>
      api.post<AssistantReply>(`/projects/${projectId}/assistant/messages`, {
        ...body,
        section,
        mode,
        ...(openFilePath ? { filePath: openFilePath } : {}),
      }),
    onSuccess: (r) => {
      qc.setQueryData<AssistantMessage[]>(["assistant", projectId], (old = []) => [...old, r.userMessage, r.reply]);
      qc.invalidateQueries({ queryKey: ["tasks", projectId] });
      draft.reset();
      if (talkRef.current) voice.speak(r.reply.content);
    },
  });

  const voice = useVoice({
    projectId,
    onUtterance: (text) => {
      if (!talkRef.current) return;
      void submit(text);
    },
  });

  /** Upload camera captures as project evidence and attach them to the draft. */
  async function uploadCapture(file: File): Promise<string | null> {
    setUploading(true);
    setUploadError(null);
    try {
      const res = await uploadFiles(projectId, [file], {
        category: file.type.startsWith("video/") ? "video" : "photo",
        description: "Captured from the camera during a build session",
      });
      qc.invalidateQueries({ queryKey: ["assets", projectId] });
      const asset = res.uploaded[0];
      if (!asset) {
        setUploadError(res.rejected[0]?.message ?? "Upload was rejected");
        return null;
      }
      qc.setQueryData<ProjectAsset[]>(["assets", projectId], (old = []) => [asset, ...old.filter((a) => a.id !== asset.id)]);
      return asset.id;
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Upload failed");
      return null;
    } finally {
      setUploading(false);
    }
  }

  async function attachCapture(file: File) {
    const id = await uploadCapture(file);
    if (!id) return;
    const cur = useAssistantDraft.getState().assetIds;
    draft.setAssetIds([...cur.filter((x) => x !== id), id].slice(-4));
  }

  function proposeSave(path: string, content: string) {
    setPendingSave({ path, content, existing: files.data?.find((f) => f.path === path) ?? null });
  }

  const saveError = (saveFile.error ?? createFile.error) as ApiError | null;
  async function confirmSave() {
    if (!pendingSave) return;
    const { path, content, existing } = pendingSave;
    try {
      if (existing) {
        // Read the current revision right before writing so a stale list can't clobber edits.
        const current = await api.get<ProjectFile>(`/projects/${projectId}/files/${existing.id}`);
        const saved = await saveFile.mutateAsync({ fileId: existing.id, content, baseRevision: current.revision, message: "Applied assistant proposal" });
        openTab(projectId, fileTab(saved.id));
      } else {
        const created = await createFile.mutateAsync({ path, content });
        openTab(projectId, fileTab(created.id));
      }
      setPendingSave(null);
    } catch {
      // Error is shown from the mutation state.
    }
  }

  const clear = useMutation({
    mutationFn: () => api.delete(`/projects/${projectId}/assistant/messages`),
    onSuccess: () => qc.setQueryData(["assistant", projectId], []),
  });

  useEffect(() => {
    if (draft.nonce) inputRef.current?.focus();
  }, [draft.nonce]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [history.data?.length, send.isPending]);

  const available = !!ai.data?.anyAvailable;
  const provider = ai.data?.providers.find((p) => p.available);
  const attachable = (assets.data ?? []).filter((a) => ["image", "pdf", "video"].includes(a.fileKind));
  const attached = draft.assetIds.map((id) => attachable.find((a) => a.id === id)).filter(Boolean) as ProjectAsset[];
  const pendingText = send.isPending ? send.variables?.message : null;

  async function submit(spoken?: string) {
    const d = useAssistantDraft.getState();
    const message = (spoken ?? d.text).trim();
    if (!message || send.isPending || uploading) return;
    let assetIds = d.assetIds;
    // Building with the camera on: send what the camera sees right now.
    if (camera && frameEachMessage) {
      const frame = await cameraRef.current?.snapshot();
      const id = frame ? await uploadCapture(frame) : null;
      if (id) assetIds = [...assetIds.filter((x) => x !== id), id].slice(-4);
    }
    send.mutate({
      message,
      assetIds,
      ...(d.includeSerial && serialLines ? { serialLog: serialTail(6000) } : {}),
    });
  }

  function toggleTalk() {
    if (talk) {
      voice.stopListening();
      voice.stopSpeaking();
      setTalk(false);
    } else {
      setTalk(true);
      voice.startListening();
    }
  }

  const err = send.error as ApiError | null;

  return (
    <aside className="flex h-full flex-col bg-bg-sidebar" aria-label="Project assistant">
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-border-subtle px-3">
        <Bot size={14} className="text-accent-primary" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Assistant</span>
        {provider && (
          <Tooltip label={`${AI_PROVIDER_LABELS[provider.provider]} · ${provider.model}`}>
            <span tabIndex={0}><Badge tone="accent" className="font-mono">{provider.model}</Badge></span>
          </Tooltip>
        )}
        <div className="flex-1" />
        <IconButton icon={Eraser} label="Clear conversation" disabled={!history.data?.length || clear.isPending} onClick={() => clear.mutate()} className="h-7 w-7" size={14} />
        <IconButton icon={X} label="Hide assistant" shortcut={`${MOD}+I`} onClick={() => close({ assistantOpen: false })} className="h-7 w-7" size={14} />
      </header>

      <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4">
        {history.isLoading ? (
          <div className="space-y-3"><Skeleton className="h-12" /><Skeleton className="ml-8 h-20" /></div>
        ) : !history.data?.length && !pendingText ? (
          available ? (
            <div className="anim-rise">
              <p className="mb-3 text-xs leading-relaxed text-text-secondary">
                I know this project's brief, research, files and connected hardware. Ask anything, attach a photo, or send me your board's serial output.
              </p>
              <div className="stagger space-y-1.5">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => draft.setText(s)} className="focus-ring block w-full rounded-md border border-border-subtle bg-bg-panel px-3 py-2 text-left text-xs text-text-secondary transition-all hover:translate-x-0.5 hover:border-accent-primary/40 hover:text-text-primary">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState icon={Bot} title="Assistant unavailable">
              No AI provider is configured. Add your own key in <Link to="/app/settings" className="text-accent-primary underline">Settings → Your API keys</Link> (Gemini, Muse, Bedrock, OpenAI-compatible or Anthropic), or ask the server admin to set one. Everything else in the workspace keeps working.
            </EmptyState>
          )
        ) : (
          <>
            {history.data?.map((m) => (
              <Message key={m.id} m={m} projectId={projectId} assets={assets.data ?? []} onSaveFile={proposeSave} onSpeak={voice.speakEngine ? voice.speak : undefined} />
            ))}
            {pendingText && (
              <>
                <div className="anim-rise ml-8 rounded-lg rounded-br-sm border border-accent-primary/20 bg-accent-primary/10 px-3 py-2 text-[13px]">{pendingText}</div>
                <div className="anim-fade flex items-center gap-2 text-xs text-text-muted">
                  <Gauge size={13} className="animate-pulse text-accent-primary" />
                  <span className="caret">Thinking with project context </span>
                </div>
              </>
            )}
          </>
        )}
        {err && (
          <div role="alert" className="anim-fade rounded-md border border-error/30 bg-error/5 p-3 text-xs text-error">
            {err.message}
            {err.code === "AI_PROVIDER_ERROR" && <button type="button" className="ml-2 underline" onClick={() => void submit()}>Retry</button>}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-border-subtle p-2">
        {pendingSave && (
          <div role="dialog" aria-label="Save proposed file" className="anim-rise mb-2 rounded-md border border-accent-primary/30 bg-accent-primary/5 p-2 text-xs">
            <div className="mb-1 flex items-center gap-1.5 font-medium text-text-primary">
              <FileCode2 size={12} className="text-accent-primary" />
              <span className="truncate font-mono">{pendingSave.path}</span>
            </div>
            <p className="mb-2 text-[11px] leading-snug text-text-secondary">
              {pendingSave.existing
                ? `Replaces revision ${pendingSave.existing.revision} with the assistant's version. The old revision stays in file history.`
                : "Creates a new project file with the assistant's version."}{" "}
              It's saved as a draft; nothing is compiled or verified yet.
            </p>
            {saveError && <p role="alert" className="mb-2 text-[11px] text-error">{saveError.message}</p>}
            <div className="flex justify-end gap-1.5">
              <button type="button" onClick={() => { setPendingSave(null); saveFile.reset(); createFile.reset(); }} className="focus-ring rounded px-2 py-1 text-text-secondary hover:bg-bg-elevated">Cancel</button>
              <button type="button" onClick={() => void confirmSave()} disabled={saveFile.isPending || createFile.isPending} className="focus-ring rounded bg-accent-primary px-2 py-1 font-medium text-bg-main hover:bg-accent-secondary disabled:opacity-60">
                {pendingSave.existing ? "Replace file" : "Create file"}
              </button>
            </div>
          </div>
        )}

        {camera && (
          <>
            <CameraPanel handle={cameraRef} busy={uploading} onCapture={(f) => void attachCapture(f)} onClose={() => { setCamera(false); setFrameEachMessage(false); }} />
            <label className="mb-2 flex items-center gap-1.5 px-1 text-[11px] text-text-secondary">
              <input type="checkbox" checked={frameEachMessage} onChange={(e) => setFrameEachMessage(e.target.checked)} className="accent-[var(--color-accent-primary)]" />
              Attach the current frame with each message
            </label>
          </>
        )}
        {uploadError && <p role="alert" className="mb-2 px-1 text-[11px] text-error">{uploadError}</p>}

        {talk && (
          <div className="anim-fade mb-2 flex items-center gap-2 rounded-md border border-border-subtle bg-bg-panel px-2 py-1.5 text-[11px]" aria-live="polite">
            <span className={cn("h-2 w-2 shrink-0 rounded-full", voice.speaking ? "animate-pulse bg-accent-primary" : voice.listening ? "animate-pulse bg-success" : "bg-text-muted")} />
            <span className="min-w-0 flex-1 truncate text-text-secondary">
              {voice.error
                ? <span className="text-error">{voice.error}</span>
                : voice.speaking
                  ? "Speaking… just talk to interrupt"
                  : voice.transcribing
                    ? "Transcribing…"
                    : send.isPending
                    ? "Thinking…"
                    : voice.interim
                      ? <span className="italic text-text-primary">{voice.interim}</span>
                      : voice.canResume
                        ? "Paused. Say \"continue\" to resume, or ask something new"
                        : "Listening…"}
            </span>
            {voice.speaking && <button type="button" onClick={voice.interrupt} className="focus-ring rounded px-1.5 py-0.5 text-text-secondary hover:bg-bg-elevated">Stop</button>}
            {!voice.speaking && voice.canResume && <button type="button" onClick={voice.resume} className="focus-ring rounded px-1.5 py-0.5 text-text-secondary hover:bg-bg-elevated">Continue</button>}
          </div>
        )}

        {(attached.length > 0 || draft.includeSerial) && (
          <div className="anim-fade mb-2 flex flex-wrap gap-1">
            {attached.map((a) => (
              <span key={a.id} className="flex items-center gap-1 rounded border border-border-subtle bg-bg-panel py-0.5 pl-1 pr-0.5 text-[11px]">
                {a.fileKind === "image" ? <img src={assetUrl(projectId, a.id)} alt="" className="h-4 w-4 rounded object-cover" /> : <Paperclip size={11} />}
                <span className="max-w-[9rem] truncate">{a.name}</span>
                <button type="button" aria-label={`Remove ${a.name}`} onClick={() => draft.setAssetIds(draft.assetIds.filter((x) => x !== a.id))} className="rounded p-0.5 hover:bg-bg-elevated"><X size={10} /></button>
              </span>
            ))}
            {draft.includeSerial && (
              <span className="flex items-center gap-1 rounded border border-success/30 bg-success/5 py-0.5 pl-1.5 pr-0.5 text-[11px] text-success">
                <Terminal size={11} /> serial output
                <button type="button" aria-label="Don't include serial output" onClick={() => draft.setIncludeSerial(false)} className="rounded p-0.5 hover:bg-bg-elevated"><X size={10} /></button>
              </span>
            )}
          </div>
        )}

        <div className={cn("rounded-lg border bg-bg-main transition-colors", available ? "border-border-subtle focus-within:border-accent-primary/60" : "border-border-subtle opacity-60")}>
          <textarea
            ref={inputRef}
            value={draft.text}
            onChange={(e) => draft.setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            disabled={!available}
            rows={Math.min(6, Math.max(2, draft.text.split("\n").length))}
            placeholder={available ? `Ask about ${SECTION_BY_ID[section]?.label.toLowerCase() ?? "this project"}…  (Enter to send, Shift+Enter for a new line)` : "Assistant unavailable: no AI provider configured"}
            aria-label="Message the assistant"
            className="block w-full resize-none bg-transparent px-3 py-2 text-[13px] leading-relaxed placeholder:text-text-muted focus:outline-none"
          />
          <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
            <div className="relative">
              <IconButton icon={ImageIcon} label="Attach project photos, PDFs or videos" disabled={!available || !attachable.length} active={picker} onClick={() => setPicker((v) => !v)} className="h-7 w-7" size={14} />
              {picker && (
                <div className="anim-pop absolute bottom-9 left-0 z-20 w-64 rounded-lg border border-border-subtle bg-bg-elevated p-2 shadow-xl">
                  <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">Attach (max 4)</div>
                  <ul className="max-h-56 overflow-y-auto">
                    {attachable.map((a) => {
                      const on = draft.assetIds.includes(a.id);
                      return (
                        <li key={a.id}>
                          <button
                            type="button"
                            onClick={() => draft.setAssetIds(on ? draft.assetIds.filter((x) => x !== a.id) : draft.assetIds.length < 4 ? [...draft.assetIds, a.id] : draft.assetIds)}
                            className={cn("flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs", on ? "bg-accent-primary/10 text-text-primary" : "text-text-secondary hover:bg-bg-panel")}
                          >
                            <input type="checkbox" readOnly checked={on} className="accent-[var(--color-accent-primary)]" tabIndex={-1} />
                            <span className="truncate">{a.name}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
            <IconButton
              icon={Terminal}
              label={serialLines ? (draft.includeSerial ? "Don't include serial output" : "Include recent serial output") : serialConnected ? "No serial output yet" : "Connect a device to share its output"}
              disabled={!available || !serialLines}
              active={draft.includeSerial}
              onClick={() => draft.setIncludeSerial(!draft.includeSerial)}
              className="h-7 w-7"
              size={14}
            />
            <IconButton
              icon={camera ? VideoOff : Video}
              label={camera ? "Turn camera off" : "Point your camera at the build"}
              disabled={!available}
              active={camera}
              onClick={() => setCamera((v) => !v)}
              className="h-7 w-7"
              size={14}
            />
            <IconButton
              icon={talk ? MicOff : Mic}
              label={
                !voice.listenEngine
                  ? voice.listenUnavailable!
                  : talk
                    ? "End voice conversation"
                    : voice.listenEngine === "browser"
                      ? "Talk with the assistant (your browser's speech service transcribes audio)"
                      : `Talk with the assistant (${voice.providers?.speechToText?.provider ?? "AI provider"} transcribes audio)`
              }
              disabled={!available || !voice.listenEngine}
              active={talk}
              onClick={toggleTalk}
              className="h-7 w-7"
              size={14}
            />
            <VoiceMenu providers={voice.providers} listenEngine={voice.listenEngine} speakEngine={voice.speakEngine} />
            <div className="ml-1 flex rounded-md border border-border-subtle p-0.5" role="radiogroup" aria-label="Assistant mode">
              {MODES.map(({ id, label, icon: Icon, tip }) => (
                <Tooltip key={id} label={tip} side="top">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={mode === id}
                    onClick={() => setMode(id)}
                    disabled={!available}
                    className={cn("focus-ring flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors", mode === id ? "bg-bg-elevated text-accent-primary" : "text-text-muted hover:text-text-secondary")}
                  >
                    <Icon size={11} /> {label}
                  </button>
                </Tooltip>
              ))}
            </div>
            <div className="flex-1" />
            <Tooltip label="Send (Enter)" side="top">
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!available || !draft.text.trim() || send.isPending || uploading}
                aria-label="Send message"
                className="focus-ring flex h-7 w-7 items-center justify-center rounded-md bg-accent-primary text-bg-main transition-all hover:bg-accent-secondary active:scale-95 disabled:bg-bg-elevated disabled:text-text-muted"
              >
                <ArrowUp size={14} />
              </button>
            </Tooltip>
          </div>
        </div>
        <p className="mt-1.5 px-1 text-[10px] leading-snug text-text-muted">AI guidance, not certified engineering advice. Code isn't compiled or tested until you run it.</p>
      </div>
    </aside>
  );
}

function Message({
  m,
  projectId,
  assets,
  onSaveFile,
  onSpeak,
}: {
  m: AssistantMessage;
  projectId: string;
  assets: ProjectAsset[];
  onSaveFile(path: string, content: string): void;
  onSpeak?: (text: string) => void;
}) {
  if (m.role === "user") {
    const files = m.assetIds.map((id) => assets.find((a) => a.id === id)).filter(Boolean) as ProjectAsset[];
    return (
      <div className="anim-rise ml-8">
        {files.length > 0 && (
          <div className="mb-1 flex justify-end gap-1">
            {files.map((a) => (a.fileKind === "image" ? <img key={a.id} src={assetUrl(projectId, a.id)} alt={a.name} className="h-12 w-12 rounded border border-border-subtle object-cover" /> : <Badge key={a.id}><Paperclip size={10} />{a.name}</Badge>))}
          </div>
        )}
        <div className="whitespace-pre-wrap rounded-lg rounded-br-sm border border-accent-primary/20 bg-accent-primary/10 px-3 py-2 text-[13px]">{m.content}</div>
      </div>
    );
  }
  return (
    <div className="anim-rise">
      <Markdown text={m.content} onSaveFile={onSaveFile} />
      <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-text-muted">
        <span>{m.model}{m.section ? ` · ${m.section}` : ""}</span>
        {onSpeak && (
          <button type="button" onClick={() => onSpeak(m.content)} className="focus-ring flex items-center gap-0.5 rounded px-1 hover:text-text-secondary" aria-label="Read this reply aloud">
            <Volume2 size={10} /> read aloud
          </button>
        )}
      </div>
    </div>
  );
}
