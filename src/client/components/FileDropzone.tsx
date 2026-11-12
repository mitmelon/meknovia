import { useRef, useState } from "react";
import { FileCode2, FileText, Film, Image as ImageIcon, PenTool, UploadCloud, X } from "lucide-react";
import { MAX_FILES_PER_UPLOAD, UPLOAD_EXTENSIONS, UPLOAD_LIMITS, type FileKind } from "@meknovia/shared";
import { cn } from "../lib/cn.js";
import { formatBytes } from "../lib/format.js";
import { Tooltip } from "./Tooltip.js";
import { SafeImage } from "./SafeImage.js";

const ACCEPT = Object.values(UPLOAD_EXTENSIONS).flat().join(",");

/** Client-side pre-check mirroring the server's rules (the server re-checks content). */
export function clientKind(name: string): FileKind | null {
  const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  for (const [kind, exts] of Object.entries(UPLOAD_EXTENSIONS) as [FileKind, string[]][]) {
    if (exts.includes(ext)) return kind;
  }
  return null;
}

const KIND_ICON = { image: ImageIcon, svg: PenTool, pdf: FileText, video: Film, text: FileCode2 } as const;

export interface PendingFile {
  id: string;
  file: File;
  kind: FileKind;
  preview?: string;
}

/**
 * Drag-and-drop (or click/keyboard) file picker for photos, sketches,
 * documents, patents, schematics, source files and videos. Shows previews
 * and rejects files the server would reject, before upload.
 */
export function FileDropzone({
  files,
  onChange,
  compact,
}: {
  files: PendingFile[];
  onChange: (files: PendingFile[]) => void;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  function add(list: FileList | File[]) {
    const errs: string[] = [];
    const next = [...files];
    for (const file of Array.from(list)) {
      const kind = clientKind(file.name);
      if (!kind) errs.push(`${file.name}: unsupported type`);
      else if (file.size > UPLOAD_LIMITS[kind]) errs.push(`${file.name}: over the ${formatBytes(UPLOAD_LIMITS[kind])} limit for ${kind}`);
      else if (next.length >= MAX_FILES_PER_UPLOAD) errs.push(`${file.name}: max ${MAX_FILES_PER_UPLOAD} files at once`);
      else {
        next.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`,
          file,
          kind,
          preview: kind === "image" || kind === "video" ? URL.createObjectURL(file) : undefined,
        });
      }
    }
    setErrors(errs);
    onChange(next);
  }

  function remove(id: string) {
    const f = files.find((x) => x.id === id);
    if (f?.preview) URL.revokeObjectURL(f.preview);
    onChange(files.filter((x) => x.id !== id));
  }

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        aria-label="Add files: photos, sketches, documents, patents, schematics, source code or videos"
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), input.current?.click())}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
        className={cn(
          "focus-ring group flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed text-center transition-all duration-200",
          compact ? "px-4 py-5" : "px-6 py-9",
          over
            ? "scale-[1.01] border-accent-primary bg-accent-primary/5"
            : "border-border-subtle bg-bg-main/40 hover:border-text-muted hover:bg-bg-elevated/40",
        )}
      >
        <UploadCloud
          size={compact ? 20 : 28}
          className={cn("mb-2 transition-transform duration-200", over ? "-translate-y-1 text-accent-primary" : "text-text-muted group-hover:-translate-y-0.5")}
        />
        <p className="text-sm text-text-primary">
          <span className="font-medium text-accent-primary">Choose files</span> or drag them here
        </p>
        <p className="mt-1 text-xs text-text-muted">
          Photos, sketches, PDFs, patents, schematics, source code · Videos up to {formatBytes(UPLOAD_LIMITS.video)}
        </p>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            if (e.target.files) add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {errors.length > 0 && (
        <ul className="anim-fade mt-2 space-y-0.5 text-xs text-error" role="alert">
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}

      {files.length > 0 && (
        <ul className="stagger mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {files.map((f) => {
            const Icon = KIND_ICON[f.kind];
            return (
              <li key={f.id} className="group relative overflow-hidden rounded-md border border-border-subtle bg-bg-panel">
                <div className="flex aspect-video items-center justify-center bg-bg-main">
                  {f.kind === "image" && f.preview ? (
                    <SafeImage src={f.preview} className="h-full w-full object-cover" />
                  ) : f.kind === "video" && f.preview ? (
                    <video src={f.preview} muted className="h-full w-full object-cover" />
                  ) : (
                    <Icon size={22} className="text-text-muted" />
                  )}
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1.5">
                  <Icon size={12} className="shrink-0 text-text-muted" />
                  <span className="truncate text-xs" title={f.file.name}>{f.file.name}</span>
                  <span className="ml-auto shrink-0 font-mono text-[10px] text-text-muted">{formatBytes(f.file.size)}</span>
                </div>
                <Tooltip label="Remove">
                  <button
                    type="button"
                    aria-label={`Remove ${f.file.name}`}
                    onClick={() => remove(f.id)}
                    className="focus-ring absolute right-1 top-1 rounded bg-bg-main/80 p-1 text-text-secondary opacity-0 transition-opacity hover:text-error group-hover:opacity-100 focus:opacity-100"
                  >
                    <X size={12} />
                  </button>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
