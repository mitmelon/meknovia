import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  Download,
  FileCode2,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  PenTool,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS,
  type AssetCategory,
  type ProjectAsset,
} from "@meknovia/shared";
import { api, ApiError } from "../../../lib/api.js";
import { assetUrl, uploadFiles, type UploadResult } from "../../../lib/upload.js";
import { cn } from "../../../lib/cn.js";
import { formatBytes, timeAgo } from "../../../lib/format.js";
import { useAiStatus } from "../../../hooks/useAiStatus.js";
import { useWorkspace } from "../../../state/workspace.js";
import { useAssistantDraft } from "../../../state/assistant-draft.js";
import { AssetPreview } from "../../../components/AssetPreview.js";
import { FileDropzone, type PendingFile } from "../../../components/FileDropzone.js";
import { Badge, Button, EmptyState, IconButton, PanelHeader, Skeleton } from "../../../components/ui.js";
import { Tooltip } from "../../../components/Tooltip.js";
import { useAssets } from "../useProjectData.js";
import { useViewFilters } from "../Explorer.js";
import { SafeImage } from "../../../components/SafeImage.js";

const FILTERS: { id: string; label: string; match: (a: ProjectAsset) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "visual", label: "Photos & sketches", match: (a) => a.fileKind === "image" || a.fileKind === "svg" },
  { id: "documents", label: "Documents", match: (a) => a.fileKind === "pdf" || (a.fileKind === "text" && a.category !== "source_code") },
  { id: "video", label: "Videos", match: (a) => a.fileKind === "video" },
  { id: "source", label: "Source", match: (a) => a.category === "source_code" },
  { id: "generated", label: "AI-generated", match: (a) => a.kind === "generated" },
];

const KIND_ICON = { image: ImageIcon, svg: PenTool, pdf: FileText, video: Film, text: FileCode2 } as const;

export function FilesPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const assets = useAssets(projectId);
  const ai = useAiStatus();
  const filter = useViewFilters((s) => s.files);
  const setFilter = useViewFilters((s) => s.setFiles);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [selected, setSelected] = useState<ProjectAsset | null>(null);
  const [genOpen, setGenOpen] = useState(false);

  const list = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter) ?? FILTERS[0]!;
    return (assets.data ?? []).filter(f.match);
  }, [assets.data, filter]);

  const upload = useMutation({
    mutationFn: () => uploadFiles(projectId, pending.map((p) => p.file), { onProgress: setProgress }),
    onSuccess: (r) => {
      setResult(r);
      setPending([]);
      if (!r.rejected.length) setAdding(false);
      qc.invalidateQueries({ queryKey: ["assets", projectId] });
      qc.invalidateQueries({ queryKey: ["timeline", projectId] });
    },
    onSettled: () => setProgress(null),
  });

  const imageGen = !!ai.data?.imageGeneration;

  return (
    <div className="anim-rise mx-auto max-w-6xl">
      <PanelHeader
        icon={FolderOpen}
        title="Files"
        subtitle="Original uploads are kept unchanged as evidence. AI-generated files are labelled separately."
        actions={
          <>
            <Tooltip label={imageGen ? "Render a concept image with Muse Image" : "Image generation needs Muse Image (META_API_KEY on the server)"}>
              <span tabIndex={imageGen ? -1 : 0}>
                <Button variant="secondary" size="sm" disabled={!imageGen} onClick={() => setGenOpen(true)}>
                  <Sparkles size={14} /> Generate concept
                </Button>
              </span>
            </Tooltip>
            <Button size="sm" onClick={() => setAdding((v) => !v)}>
              <Upload size={14} /> Upload
            </Button>
          </>
        }
      />

      {adding && (
        <div className="anim-rise mb-5 rounded-lg border border-border-subtle bg-bg-panel p-4">
          <FileDropzone files={pending} onChange={setPending} compact />
          {progress !== null && (
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-bg-elevated">
              <div className="h-full bg-accent-primary transition-[width] duration-200" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          )}
          {result?.rejected.length ? (
            <ul className="anim-fade mt-3 space-y-0.5 text-xs text-warning" role="alert">
              {result.rejected.map((r) => <li key={r.name}>{r.name}: {r.message}</li>)}
            </ul>
          ) : null}
          {upload.isError && <p role="alert" className="mt-2 text-xs text-error">{(upload.error as ApiError).message}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => (setAdding(false), setPending([]), setResult(null))}>Cancel</Button>
            <Button size="sm" disabled={!pending.length || upload.isPending} onClick={() => upload.mutate()}>
              {upload.isPending ? "Uploading…" : `Upload ${pending.length || ""}`.trim()}
            </Button>
          </div>
        </div>
      )}

      <div role="tablist" aria-label="Filter files" className="mb-4 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => {
          const count = (assets.data ?? []).filter(f.match).length;
          return (
            <button
              key={f.id}
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "focus-ring rounded-full border px-3 py-1 text-xs transition-all duration-150",
                filter === f.id ? "border-accent-primary bg-accent-primary/10 text-accent-primary" : "border-border-subtle text-text-secondary hover:border-text-muted",
              )}
            >
              {f.label} <span className="ml-1 font-mono text-[10px] opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      {assets.isLoading ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[4/3] h-auto" />)}</div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title={assets.data?.length ? "Nothing matches this filter" : "No files yet"}
          action={!adding && <Button size="sm" onClick={() => setAdding(true)}><Upload size={14} /> Upload files</Button>}
        >
          Add photos of the device, sketches, patents, schematics, datasheets, code, or a video of it working (or not working).
        </EmptyState>
      ) : (
        <ul className="stagger grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {list.map((a) => (
            <li key={a.id}>
              <AssetCard projectId={projectId} asset={a} onOpen={() => setSelected(a)} />
            </li>
          ))}
        </ul>
      )}

      {selected && <AssetLightbox projectId={projectId} asset={selected} onClose={() => setSelected(null)} />}
      {genOpen && <GenerateDialog projectId={projectId} assets={assets.data ?? []} onClose={() => setGenOpen(false)} />}
    </div>
  );
}

function AssetCard({ projectId, asset, onOpen }: { projectId: string; asset: ProjectAsset; onOpen: () => void }) {
  const Icon = KIND_ICON[asset.fileKind];
  const url = assetUrl(projectId, asset.id);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="focus-ring group block w-full overflow-hidden rounded-lg border border-border-subtle bg-bg-panel text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-accent-primary/40 hover:shadow-lg hover:shadow-black/30"
    >
      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-bg-main">
        {asset.fileKind === "image" || asset.fileKind === "svg" ? (
          <SafeImage src={url} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        ) : asset.fileKind === "video" ? (
          <>
            <video src={`${url}#t=0.5`} preload="metadata" muted className="h-full w-full object-cover" />
            <Film size={18} className="absolute bottom-2 right-2 text-white/80 drop-shadow" />
          </>
        ) : (
          <Icon size={28} className="text-text-muted transition-transform group-hover:scale-110" />
        )}
        {asset.kind === "generated" && <Badge tone="accent" className="absolute left-2 top-2">AI-generated</Badge>}
      </div>
      <div className="px-3 py-2">
        <div className="truncate text-xs font-medium" title={asset.name}>{asset.name}</div>
        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-text-muted">
          <span>{ASSET_CATEGORY_LABELS[asset.category]}</span>
          <span>·</span>
          <span className="font-mono">{formatBytes(asset.size)}</span>
        </div>
      </div>
    </button>
  );
}

function AssetLightbox({ projectId, asset, onClose }: { projectId: string; asset: ProjectAsset; onClose: () => void }) {
  const qc = useQueryClient();
  const set = useWorkspace((s) => s.set);
  const handoff = useAssistantDraft((s) => s.handoff);
  const [category, setCategory] = useState<AssetCategory>(asset.category);
  const [description, setDescription] = useState(asset.description ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const update = useMutation({
    mutationFn: (patch: { category?: AssetCategory; description?: string | null }) => api.patch<ProjectAsset>(`/projects/${projectId}/assets/${asset.id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assets", projectId] }),
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/projects/${projectId}/assets/${asset.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["assets", projectId] });
      qc.invalidateQueries({ queryKey: ["timeline", projectId] });
      onClose();
    },
  });

  const canAsk = ["image", "pdf", "video"].includes(asset.fileKind);

  return (
    <div className="anim-fade fixed inset-0 z-[80] flex bg-black/70 backdrop-blur-sm" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label={asset.name}>
      <div className="anim-pop m-auto flex h-[88vh] w-[min(1200px,94vw)] overflow-hidden rounded-xl border border-border-subtle bg-bg-panel shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="blueprint flex min-w-0 flex-1 items-center justify-center p-4">
          <AssetPreview projectId={projectId} asset={asset} />
        </div>
        <aside className="flex w-80 shrink-0 flex-col border-l border-border-subtle">
          <div className="flex items-start gap-2 border-b border-border-subtle p-4">
            <div className="min-w-0 flex-1">
              <h2 className="break-words text-sm font-semibold">{asset.name}</h2>
              <p className="mt-1 font-mono text-[11px] text-text-muted">{asset.mimeType} · {formatBytes(asset.size)}</p>
            </div>
            <IconButton icon={X} label="Close (Esc)" onClick={onClose} />
          </div>
          <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
            {asset.kind === "generated" ? (
              <Badge tone="accent">AI-generated: not evidence</Badge>
            ) : (
              <Badge tone="success">Original upload</Badge>
            )}
            <label className="block">
              <span className="mb-1 block font-medium text-text-secondary">What is this?</span>
              <select
                value={category}
                onChange={(e) => {
                  const c = e.target.value as AssetCategory;
                  setCategory(c);
                  update.mutate({ category: c });
                }}
                className="input h-8 text-xs"
              >
                {ASSET_CATEGORIES.map((c) => <option key={c} value={c}>{ASSET_CATEGORY_LABELS[c]}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium text-text-secondary">Notes</span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => description !== (asset.description ?? "") && update.mutate({ description: description || null })}
                rows={4}
                className="input resize-y py-2 text-xs"
                placeholder="e.g. Back panel, with the label partly worn off"
              />
            </label>
            {update.isPending && <p className="text-text-muted">Saving…</p>}
            <dl className="space-y-1 font-mono text-[11px] text-text-muted">
              <div>uploaded {timeAgo(asset.uploadedAt)}</div>
              <div className="break-all">sha256 {asset.sha256.slice(0, 16)}…</div>
            </dl>
          </div>
          <div className="space-y-2 border-t border-border-subtle p-4">
            <Tooltip label={canAsk ? "Send this file to the project assistant" : "Only images, PDFs and videos can be sent to the assistant"}>
              <span className="block" tabIndex={canAsk ? -1 : 0}>
                <Button
                  className="w-full"
                  size="sm"
                  disabled={!canAsk}
                  onClick={() => {
                    set({ assistantOpen: true });
                    handoff({ text: `What does "${asset.name}" show? Identify any components, labels, connectors or damage, and say what you're unsure about.`, assetIds: [asset.id] });
                    onClose();
                  }}
                >
                  <Bot size={14} /> Ask assistant about this
                </Button>
              </span>
            </Tooltip>
            <div className="flex gap-2">
              <a href={assetUrl(projectId, asset.id, true)} className="focus-ring flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border border-border-subtle bg-bg-elevated text-xs hover:bg-border-subtle">
                <Download size={13} /> Download
              </a>
              {confirmDelete ? (
                <Button variant="danger" size="sm" className="flex-1" disabled={remove.isPending} onClick={() => remove.mutate()}>Confirm delete</Button>
              ) : (
                <Button variant="ghost" size="sm" className="flex-1 hover:text-error" onClick={() => setConfirmDelete(true)}><Trash2 size={13} /> Delete</Button>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function GenerateDialog({ projectId, assets, onClose }: { projectId: string; assets: ProjectAsset[]; onClose: () => void }) {
  const qc = useQueryClient();
  const set = useWorkspace((s) => s.set);
  const [prompt, setPrompt] = useState("");
  const [refs, setRefs] = useState<string[]>([]);
  const images = assets.filter((a) => a.fileKind === "image" && a.kind === "original_upload");

  const gen = useMutation({
    mutationFn: () => api.post<{ taskId: string }>(`/projects/${projectId}/assets/generate`, { prompt, referenceAssetIds: refs }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tasks", projectId] });
      set({ bottomOpen: true, bottomTab: "activity" });
      onClose();
    },
  });

  return (
    <div className="anim-fade fixed inset-0 z-[80] flex items-center justify-center bg-black/60 px-4" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label="Generate concept image">
      <div className="anim-pop w-full max-w-lg rounded-xl border border-border-subtle bg-bg-panel p-5" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Sparkles size={15} className="text-accent-primary" /> Generate a concept image</h2>
        <p className="mt-1 text-xs text-text-secondary">
          Rendered by Muse Image as a background job. The result is saved as <em>AI-generated</em>: an illustration, not evidence or a buildable drawing.
        </p>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} autoFocus className="input mt-4 resize-y py-2" placeholder="A cutaway illustration of the finished device on a workbench, labelled parts, technical style" />
        {images.length > 0 && (
          <fieldset className="mt-3">
            <legend className="mb-1.5 text-xs text-text-secondary">Reference photos (optional, up to 4)</legend>
            <div className="flex flex-wrap gap-2">
              {images.slice(0, 12).map((a) => {
                const on = refs.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={on}
                    aria-label={a.name}
                    onClick={() => setRefs((r) => (on ? r.filter((x) => x !== a.id) : r.length < 4 ? [...r, a.id] : r))}
                    className={cn("focus-ring h-14 w-14 overflow-hidden rounded border-2 transition-all", on ? "border-accent-primary" : "border-transparent opacity-60 hover:opacity-100")}
                  >
                    <SafeImage src={assetUrl(projectId, a.id)} className="h-full w-full object-cover" />
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        {gen.isError && <p role="alert" className="mt-3 text-xs text-error">{(gen.error as ApiError).message}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={prompt.trim().length < 3 || gen.isPending} onClick={() => gen.mutate()}>Queue render</Button>
        </div>
      </div>
    </div>
  );
}
