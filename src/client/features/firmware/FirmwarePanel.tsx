import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Code2, Cpu, Download, Hammer, Loader2, Usb, X } from "lucide-react";
import { TARGET_BY_ID, firmwareBuildConfigSchema, type FirmwareBuild, type HardwareTarget } from "@meknovia/shared";
import { api, ApiError } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { timeAgo } from "../../lib/format.js";
import { useWorkspace, fileTab } from "../../state/workspace.js";
import { Badge, Button, EmptyState, PanelHeader, Skeleton } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";
import { useFileByPath, useFileList, useQueueTask } from "../files/useFiles.js";

export const useBuilds = (projectId: string) =>
  useQuery({ queryKey: ["builds", projectId], queryFn: () => api.get<FirmwareBuild[]>(`/projects/${projectId}/firmware/builds`), refetchInterval: (q) => (q.state.data?.some((b) => b.status === "queued" || b.status === "running") ? 2000 : false) });

export const useTargets = () =>
  useQuery({ queryKey: ["targets"], queryFn: () => api.get<{ targets: HardwareTarget[]; compilerUnavailable: string | null }>("/firmware/targets"), staleTime: 60_000 });

/** Firmware studio: target, sandboxed compile, build history and flashing instructions. */
export function FirmwarePanel({ projectId }: { projectId: string }) {
  const { file: cfgFile } = useFileByPath(projectId, "firmware/build.json");
  const files = useFileList(projectId);
  const builds = useBuilds(projectId);
  const targets = useTargets();
  const build = useQueueTask(projectId, "/firmware/build");
  const open = useWorkspace((s) => s.open);

  const cfg = useMemo(() => {
    try {
      return cfgFile.data ? firmwareBuildConfigSchema.parse(JSON.parse(cfgFile.data.content)) : null;
    } catch {
      return null;
    }
  }, [cfgFile.data]);
  const target = cfg ? TARGET_BY_ID[cfg.target] : undefined;
  const sources = (files.data ?? []).filter((f) => cfg && f.path.startsWith(`${cfg.sketchDir}/`));
  const busy = builds.data?.some((b) => b.status === "queued" || b.status === "running");

  return (
    <div className="anim-rise mx-auto max-w-5xl">
      <PanelHeader
        icon={Code2}
        title="Firmware"
        subtitle="Code for the board, compiled with the real toolchain in an isolated sandbox. Compiling proves it builds, not that it works on your hardware."
        actions={
          <Tooltip label={targets.data?.compilerUnavailable ?? (target && !target.compile.supported ? target.compile.note ?? "Not supported" : "Compile in a sandbox (no network, resource-limited)")}>
            <span>
              <Button size="sm" disabled={!cfg || !target?.compile.supported || !!targets.data?.compilerUnavailable || busy || build.isPending} onClick={() => build.mutate(undefined, { onSuccess: () => builds.refetch() })}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Hammer size={14} />} {busy ? "Compiling…" : "Compile"}
              </Button>
            </span>
          </Tooltip>
        }
      />
      {build.isError && <p role="alert" className="mb-4 rounded-md border border-error/30 bg-error/5 p-3 text-xs text-error">{(build.error as ApiError).message}</p>}
      {targets.data?.compilerUnavailable && (
        <p className="mb-4 flex gap-2 rounded-md border border-warning/30 bg-warning/5 p-3 text-xs text-warning"><AlertTriangle size={14} className="shrink-0" /> {targets.data.compilerUnavailable}</p>
      )}

      {!cfg ? (
        <EmptyState icon={Cpu} title="No firmware yet">Use <b>Generate project files</b> to have the agent write firmware for your board, or create <code className="font-mono">firmware/build.json</code> and a sketch.</EmptyState>
      ) : (
        <>
          <div className="mb-6 grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-border-subtle bg-bg-panel p-4 md:col-span-2">
              <div className="flex items-center gap-2 text-sm font-medium"><Cpu size={15} className="text-accent-primary" /> {target?.name ?? cfg.target}</div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">{target?.mcu} · {target?.architecture} · {target?.fqbn ?? "no FQBN"}</div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone={target?.compile.supported ? "success" : "warning"}>compile: {target?.compile.supported ? "yes" : "not yet"}</Badge>
                <Badge tone={target?.simulate.supported ? "success" : "warning"}>simulate: {target?.simulate.supported ? "yes" : "not yet"}</Badge>
                <Badge>upload: {target?.upload.method}</Badge>
              </div>
              {target?.simulate.note && <p className="mt-2 text-[11px] text-text-muted">{target.simulate.note}</p>}
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-panel p-4">
              <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-text-muted">Sources ({cfg.sketchDir})</div>
              <ul className="space-y-1">
                {sources.map((f) => (
                  <li key={f.id}>
                    <button type="button" onClick={() => open(projectId, fileTab(f.id))} className="focus-ring flex w-full items-center gap-2 rounded text-left font-mono text-xs text-text-secondary hover:text-accent-primary">
                      {f.path.slice(cfg.sketchDir.length + 1)} <span className="ml-auto text-[10px] text-text-muted">r{f.revision} · {f.verification}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Builds</h3>
          {builds.isLoading ? <Skeleton className="h-16" /> : !builds.data?.length ? (
            <p className="mb-6 text-sm text-text-muted">No builds yet.</p>
          ) : (
            <ul className="stagger mb-6 space-y-2">{builds.data.map((b) => <BuildRow key={b.id} projectId={projectId} build={b} />)}</ul>
          )}

          {target && <Flashing target={target} />}
        </>
      )}
    </div>
  );
}

function BuildRow({ projectId, build }: { projectId: string; build: FirmwareBuild }) {
  const [open, setOpen] = useState(build.status === "failed");
  const icon = { succeeded: <Check size={14} className="text-success" />, failed: <X size={14} className="text-error" />, unavailable: <AlertTriangle size={14} className="text-warning" />, queued: <Loader2 size={14} className="animate-spin text-text-muted" />, running: <Loader2 size={14} className="animate-spin text-accent-primary" /> }[build.status];
  return (
    <li className="overflow-hidden rounded-lg border border-border-subtle bg-bg-panel">
      <button type="button" onClick={() => setOpen((v) => !v)} className="focus-ring flex w-full items-center gap-3 px-4 py-2.5 text-left text-xs hover:bg-bg-elevated/50">
        {icon}
        <span className="font-medium capitalize">{build.status}</span>
        <span className="font-mono text-text-muted">{build.fqbn}</span>
        {build.sizes?.flash != null && <span className="font-mono text-text-muted">{build.sizes.flash.toLocaleString()} B flash · {build.sizes.ram?.toLocaleString()} B RAM</span>}
        <span className="ml-auto text-text-muted">{timeAgo(build.createdAt)}{build.durationMs ? ` · ${(build.durationMs / 1000).toFixed(1)}s` : ""}</span>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && (
        <div className="anim-fade border-t border-border-subtle">
          <pre className={cn("max-h-72 overflow-auto bg-bg-main px-4 py-3 font-mono text-[11px] leading-5", build.status === "failed" ? "text-error/90" : "text-text-secondary")}>{build.log || "(no output)"}</pre>
          <div className="flex items-center gap-3 px-4 py-2 text-[11px] text-text-muted">
            <span>{build.toolchain}</span>
            <span>compiled: {build.sources.map((s) => `${s.path}@r${s.revision}`).join(", ")}</span>
            {build.artifactAssetId && (
              <a href={`/api/v1/projects/${projectId}/firmware/builds/${build.id}/artifact`} className="ml-auto flex items-center gap-1 text-accent-primary hover:underline"><Download size={12} /> Download .hex</a>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function Flashing({ target }: { target: HardwareTarget }) {
  return (
    <section className="rounded-lg border border-border-subtle bg-bg-panel p-4 text-sm">
      <h3 className="mb-2 flex items-center gap-2 font-medium"><Usb size={15} className="text-accent-primary" /> Uploading to the board</h3>
      <p className="text-xs text-text-secondary">{target.upload.note}</p>
      {target.fqbn && (
        <ol className="mt-3 list-inside list-decimal space-y-1.5 text-xs text-text-secondary">
          <li>Download the <code className="font-mono">.hex</code> from a successful build, or export the project and open <code className="font-mono">files/firmware/main</code> in Arduino IDE.</li>
          <li>Connect the board by USB and find its port (<code className="font-mono">arduino-cli board list</code>).</li>
          <li>Upload: <code className="font-mono">arduino-cli upload -p &lt;port&gt; --fqbn {target.fqbn} --input-file firmware.hex</code></li>
          <li>Open <b>Hardware → Serial monitor</b> here to watch it run, and record what you see in <b>Testing</b>.</li>
        </ol>
      )}
    </section>
  );
}
