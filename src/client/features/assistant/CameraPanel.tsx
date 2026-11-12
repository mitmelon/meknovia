import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { Camera, Circle, Square, SwitchCamera, X } from "lucide-react";
import { cn } from "../../lib/cn.js";
import { IconButton } from "../../components/ui.js";

export interface CameraHandle {
  /** Grab the current frame as a JPEG, or null when the camera isn't live. */
  snapshot(): Promise<File | null>;
}

const MAX_CLIP_MS = 30_000;

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

/**
 * Live camera preview for building sessions. Frames and clips are only
 * captured when the user (or the "attach a frame with each message" option)
 * asks; nothing is streamed to the server continuously.
 */
export function CameraPanel({
  onCapture,
  onClose,
  busy,
  handle,
}: {
  onCapture(file: File): void;
  onClose(): void;
  busy: boolean;
  handle?: Ref<CameraHandle>;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser can't access a camera (it needs HTTPS or localhost).");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().then(() => setReady(true)).catch(() => setReady(true));
        }
      })
      .catch((e: Error) => setError(e.name === "NotAllowedError" ? "Camera permission was denied." : `Camera unavailable: ${e.message}`));
    return () => {
      cancelled = true;
      recorder.current?.state === "recording" && recorder.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, [facing]);

  const snapshot = useCallback(async (): Promise<File | null> => {
    const v = video.current;
    if (!v || !ready || !v.videoWidth) return null;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
    return blob ? new File([blob], `camera-${stamp()}.jpg`, { type: "image/jpeg" }) : null;
  }, [ready]);

  useImperativeHandle(handle, () => ({ snapshot }), [snapshot]);

  function toggleRecording() {
    if (recorder.current?.state === "recording") return recorder.current.stop();
    if (!stream.current || typeof MediaRecorder === "undefined") return setError("Recording isn't supported in this browser.");
    const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) return setError("This browser can't record WebM video.");
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream.current, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
    const started = Date.now();
    const tick = setInterval(() => setRecording(Math.max(1, Math.round((Date.now() - started) / 1000))), 500);
    const limit = setTimeout(() => r.state === "recording" && r.stop(), MAX_CLIP_MS);
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      clearInterval(tick);
      clearTimeout(limit);
      setRecording(0);
      if (chunks.length) onCapture(new File(chunks, `camera-clip-${stamp()}.webm`, { type: "video/webm" }));
    };
    recorder.current = r;
    r.start(1000);
    setRecording(1);
  }

  return (
    <div className="anim-rise mb-2 overflow-hidden rounded-lg border border-border-subtle bg-black">
      <div className="relative aspect-video">
        <video ref={video} muted playsInline className="h-full w-full object-contain" aria-label="Live camera preview" />
        {!ready && !error && <div className="absolute inset-0 flex items-center justify-center text-xs text-text-muted">Starting camera…</div>}
        {error && <div role="alert" className="absolute inset-0 flex items-center justify-center p-4 text-center text-xs text-error">{error}</div>}
        {recording > 0 && (
          <span className="absolute left-2 top-2 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-error">
            <Circle size={8} className="animate-pulse fill-current" /> REC {recording}s / {MAX_CLIP_MS / 1000}s
          </span>
        )}
      </div>
      <div className="flex items-center gap-1 bg-bg-panel px-1.5 py-1">
        <IconButton icon={Camera} label="Attach this frame" disabled={!ready || busy} onClick={async () => { const f = await snapshot(); if (f) onCapture(f); }} className="h-7 w-7" size={14} />
        <IconButton
          icon={recording ? Square : Circle}
          label={recording ? "Stop and attach clip" : "Record a clip (up to 30s)"}
          disabled={!ready || busy}
          active={recording > 0}
          onClick={toggleRecording}
          className={cn("h-7 w-7", recording > 0 && "text-error")}
          size={14}
        />
        <IconButton icon={SwitchCamera} label="Switch camera" disabled={recording > 0} onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))} className="h-7 w-7" size={14} />
        <span className="flex-1 truncate px-1 text-[10px] text-text-muted">{busy ? "Uploading…" : "Captures are saved to project uploads"}</span>
        <IconButton icon={X} label="Turn camera off" onClick={onClose} className="h-7 w-7" size={14} />
      </div>
    </div>
  );
}
