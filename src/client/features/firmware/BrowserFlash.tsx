import { useRef, useState } from "react";
import { CheckCircle2, Loader2, TriangleAlert, Upload } from "lucide-react";
import { flashTargetFor, type FirmwareBuild, type FirmwareBuildConfig, type ProjectFileEntry } from "@meknovia/shared";
import { Button } from "../../components/ui.js";
import { useSerial } from "../../state/serial.js";
import { parseIntelHex } from "./flash/intel-hex.js";
import { FlashError, flashStk500, type FlashProgress } from "./flash/stk500.js";
import { WebSerialTransport } from "./flash/web-serial-transport.js";

/**
 * Upload the latest successful build from the browser, for boards whose
 * bootloader speaks a protocol we implement (set by the agent in build.json).
 * The chip's signature is checked before anything is written and the flash is
 * read back afterwards. Anything else keeps the written steps.
 */
export function BrowserFlash({ projectId, cfg, build, files }: { projectId: string; cfg: FirmwareBuildConfig; build: FirmwareBuild | undefined; files: ProjectFileEntry[] }) {
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<FlashProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const transport = useRef<WebSerialTransport | null>(null);
  const protocol = cfg.flashing.protocol;
  if (!protocol) return null;

  const target = flashTargetFor(cfg.hardware.mcu);
  const supported = typeof navigator !== "undefined" && "serial" in navigator;
  const isHex = !!build?.artifactName?.toLowerCase().endsWith(".hex");
  const stale = !!build && build.sources.some((s) => files.find((f) => f.path === s.path)?.revision !== s.revision);
  const blocker = !target
    ? `MEKNOVIA can't confirm the chip "${cfg.hardware.mcu}" for browser upload. Use the steps above.`
    : !supported
      ? "This browser can't talk to USB serial devices. Use Chrome, Edge or Brave on a computer, or follow the steps above."
      : !build || !build.artifactAssetId || !isHex
        ? "Build the firmware first. Browser upload needs a successful build that produces a .hex file."
        : null;

  async function upload() {
    if (!target || !build) return;
    setBusy(true);
    setError(null);
    setDone(null);
    setProgress({ phase: "sync", fraction: 0, message: "Choose the board's port" });
    try {
      // The serial monitor and the uploader can't share one port.
      await useSerial.getState().disconnect();
      const res = await fetch(`/api/v1/projects/${projectId}/firmware/builds/${build.id}/artifact`, { credentials: "include" });
      if (!res.ok) throw new Error(`Couldn't download the build (HTTP ${res.status})`);
      const image = parseIntelHex(await res.text());
      if (!navigator.serial) throw new Error("This browser can't use USB serial devices.");
      const port = await navigator.serial.requestPort();
      transport.current = await WebSerialTransport.open(port, cfg.flashing.baudRate ?? 115200);
      await flashStk500(transport.current, image, target, setProgress);
      setDone(`Uploaded ${image.data.length.toLocaleString()} bytes to ${target.name} and read them back to check.`);
    } catch (err) {
      const e = err as Error & { name?: string };
      // The user closing the port picker isn't a failure.
      if (e.name === "NotFoundError") setProgress(null);
      else setError(err instanceof FlashError ? err.message : e.message || "The upload failed.");
    } finally {
      await transport.current?.close();
      transport.current = null;
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-border-subtle bg-bg-main p-3">
      <h4 className="mb-1 flex items-center gap-2 text-sm font-medium"><Upload size={14} className="text-accent-text" /> Upload from the browser</h4>
      <p className="text-xs text-text-secondary">
        Uses the {protocol.toUpperCase()} bootloader at {cfg.flashing.baudRate ?? 115200} baud, as set in build.json. The chip is identified first and the upload is read back to check it.
      </p>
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
            <Button size="sm" disabled={!ok || busy} onClick={upload}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Upload to board</Button>
            {progress && busy && (
              <div className="flex-1" role="status" aria-live="polite">
                <div className="mb-1 text-[11px] text-text-muted">{progress.message}</div>
                <div className="h-1.5 overflow-hidden rounded-full bg-bg-elevated"><div className="h-full rounded-full bg-accent-primary transition-[width]" style={{ width: `${Math.round(progress.fraction * 100)}%` }} /></div>
              </div>
            )}
          </div>
        </>
      )}
      {error && <p role="alert" className="mt-3 flex items-start gap-1.5 text-xs text-error"><TriangleAlert size={13} className="mt-px shrink-0" /> {error}</p>}
      {done && <p role="status" className="mt-3 flex items-start gap-1.5 text-xs text-success"><CheckCircle2 size={13} className="mt-px shrink-0" /> {done} This shows the code is on the chip, not that your circuit works.</p>}
    </div>
  );
}
