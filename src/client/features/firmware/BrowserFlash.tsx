import { useState } from "react";
import { CheckCircle2, Loader2, RotateCw, TriangleAlert, Upload } from "lucide-react";
import { FLASH_PROTOCOL_INFO, flashTargetFor, type FirmwareBuild, type FirmwareBuildConfig, type ProjectFileEntry } from "@meknovia/shared";
import { Button } from "../../components/ui.js";
import { useSerial } from "../../state/serial.js";
import { FlashError, type FlashProgress } from "./flash/common.js";
import { artifactProblem, runUpload } from "./flash/runners.js";

/**
 * Upload the latest successful build from the browser. Which method is used
 * is the agent's explicit claim in build.json (`flashing.protocol`), checked
 * here against the chip it names. Every method confirms the chip before
 * writing; all but UF2 read the result back.
 */
export function BrowserFlash({ projectId, cfg, build, files }: { projectId: string; cfg: FirmwareBuildConfig; build: FirmwareBuild | undefined; files: ProjectFileEntry[] }) {
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<FlashProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [again, setAgain] = useState<string | null>(null);
  const protocol = cfg.flashing.protocol;
  if (!protocol) return null;

  const info = FLASH_PROTOCOL_INFO[protocol];
  const target = flashTargetFor(cfg.hardware.mcu);
  const supported = typeof navigator !== "undefined" && (info.api === "serial" ? "serial" in navigator : "showDirectoryPicker" in window);
  const stale = !!build && build.sources.some((s) => files.find((f) => f.path === s.path)?.revision !== s.revision);
  const blocker = !target
    ? `MEKNOVIA can't confirm the chip "${cfg.hardware.mcu}" for browser upload. Use the steps above.`
    : !target.protocols.includes(protocol)
      ? `build.json asks for ${info.label}, which doesn't fit the ${target.name}. Fix flashing.protocol, or use the steps above.`
      : !supported
        ? "This browser can't do that. Use Chrome, Edge or Brave on a computer, or follow the steps above."
        : !build?.artifactAssetId
          ? "Build the firmware first."
          : artifactProblem(protocol, build.artifactName);

  async function upload() {
    if (!target || !build) return;
    setBusy(true);
    setError(null);
    setDone(null);
    setAgain(null);
    setProgress({ phase: "prepare", fraction: 0, message: info.api === "serial" ? "Choose the board's port" : "Choose the board's drive" });
    try {
      // The serial monitor and the uploader can't share one port.
      await useSerial.getState().disconnect();
      const res = await fetch(`/api/v1/projects/${projectId}/firmware/builds/${build.id}/artifact`, { credentials: "include" });
      if (!res.ok) throw new Error(`Couldn't download the build (HTTP ${res.status})`);
      const artifact = new Uint8Array(await res.arrayBuffer());
      const out = await runUpload({ protocol: protocol!, target, cfg, artifactName: build.artifactName!, artifact, onProgress: setProgress });
      if (out.kind === "done") setDone(out.message);
      else if (out.kind === "again") setAgain(out.message);
      else setProgress(null);
    } catch (err) {
      setError(err instanceof FlashError ? err.message : (err as Error).message || "The upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-border-subtle bg-bg-main p-3">
      <h4 className="mb-1 flex items-center gap-2 text-sm font-medium"><Upload size={14} className="text-accent-text" /> Upload from the browser</h4>
      <p className="text-xs text-text-secondary">{info.label}. {info.prepare}</p>
      {blocker ? (
        <p className="mt-2 text-xs text-text-muted">{blocker}</p>
      ) : (
        <>
          {stale && <p className="mt-2 flex items-start gap-1.5 text-xs text-warning"><TriangleAlert size={13} className="mt-px shrink-0" /> The source files changed since this build. Build again to upload your latest code.</p>}
          <label className="mt-3 flex items-start gap-2 text-xs text-text-secondary">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent-primary)]" />
            <span>This replaces the program on the board. I've connected the board I mean to upload to, and anything wired to its pins is safe to run.</span>
          </label>
          <div className="mt-3 flex items-center gap-3">
            <Button size="sm" disabled={!ok || busy} onClick={upload}>{busy ? <Loader2 size={14} className="animate-spin" /> : again ? <RotateCw size={14} /> : <Upload size={14} />} {again ? "Upload again" : "Upload to board"}</Button>
            {progress && busy && (
              <div className="flex-1" role="status" aria-live="polite">
                <div className="mb-1 text-[11px] text-text-muted">{progress.message}</div>
                <div className="h-1.5 overflow-hidden rounded-full bg-bg-elevated"><div className="h-full rounded-full bg-accent-primary transition-[width]" style={{ width: `${Math.round(progress.fraction * 100)}%` }} /></div>
              </div>
            )}
          </div>
        </>
      )}
      {again && <p role="status" className="mt-3 text-xs text-text-secondary">{again}</p>}
      {error && <p role="alert" className="mt-3 flex items-start gap-1.5 text-xs text-error"><TriangleAlert size={13} className="mt-px shrink-0" /> {error}</p>}
      {done && <p role="status" className="mt-3 flex items-start gap-1.5 text-xs text-success"><CheckCircle2 size={13} className="mt-px shrink-0" /> {done} This shows the code is on the chip, not that your circuit works.</p>}
    </div>
  );
}
