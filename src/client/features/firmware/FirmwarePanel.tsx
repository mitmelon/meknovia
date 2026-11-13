import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Code2, Cpu, Download, Hammer, Loader2, ScanSearch, ShieldCheck, Usb, Wand2, X } from "lucide-react";
import {
  TOOLCHAIN_LABELS,
  emulatorFor,
  firmwareBuildConfigSchema,
  type FirmwareBuild,
  type FirmwareBuildConfig,
  type FirmwareToolchain,
} from "@meknovia/shared";
import { api, ApiError } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { timeAgo } from "../../lib/format.js";
import { useWorkspace, fileTab } from "../../state/workspace.js";
import { useAiStatus } from "../../hooks/useAiStatus.js";
import { Badge, Button, EmptyState, PanelHeader, Skeleton } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";
import { BrowserFlash } from "./BrowserFlash.js";
import { useFileByPath, useFileList, useQueueTask } from "../files/useFiles.js";

export const useBuilds = (projectId: string) =>
  useQuery({ queryKey: ["builds", projectId], queryFn: () => api.get<FirmwareBuild[]>(`/projects/${projectId}/firmware/builds`), refetchInterval: (q) => (q.state.data?.some((b) => b.status === "queued" || b.status === "running") ? 2000 : false) });

export interface ToolchainInfo {
  status: Record<"arduino-cli" | "platformio" | "native", string | null>;
  nativeTools: Record<string, string>;
}
export const useToolchains = () =>
  useQuery({ queryKey: ["toolchains"], queryFn: () => api.get<ToolchainInfo>("/firmware/toolchains"), staleTime: 60_000 });

/** Parse firmware/build.json; returns the config or the validation problem. */
export function useBuildConfig(projectId: string): { cfg: FirmwareBuildConfig | null; problem: string | null; fileId: string | null; loading: boolean } {
  const { entry, file, listLoading } = useFileByPath(projectId, "firmware/build.json");
  return useMemo(() => {
    if (!file.data) return { cfg: null, problem: null, fileId: entry?.id ?? null, loading: listLoading || file.isLoading };
    try {
      const r = firmwareBuildConfigSchema.safeParse(JSON.parse(file.data.content));
      return r.success
        ? { cfg: r.data, problem: null, fileId: file.data.id, loading: false }
        : { cfg: null, problem: r.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), fileId: file.data.id, loading: false };
    } catch {
      return { cfg: null, problem: "Not valid JSON", fileId: file.data.id, loading: false };
    }
  }, [entry, file.data, file.isLoading, listLoading]);
}

function toolchainDetails(t: FirmwareToolchain): string[] {
  switch (t.kind) {
    case "arduino-cli":
      return [`core ${t.platform}${t.platformVersion ? `@${t.platformVersion}` : ""}`, `board ${t.fqbn}`, ...t.boardManagerUrls.map((u) => `index ${u}`), ...t.libraries.map((l) => `library ${l}`)];
    case "platformio":
      return [`platform ${t.platform}`, `board ${t.board}`, ...(t.framework ? [`framework ${t.framework}`] : []), ...t.libDeps.map((l) => `library ${l}`), ...t.buildFlags.map((f) => `flag ${f}`)];
    case "native":
      return [...t.commands.map((c) => `$ ${c.join(" ")}`), `→ ${t.artifacts.join(", ")}`];
    case "none":
      return [t.reason];
  }
}

/** Firmware studio: the identified hardware, its toolchain, sandboxed builds and flashing steps. */
export function FirmwarePanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const { cfg, problem, fileId, loading } = useBuildConfig(projectId);
  const files = useFileList(projectId);
  const builds = useBuilds(projectId);
  const toolchains = useToolchains();
  const ai = useAiStatus();
  const build = useQueueTask(projectId, "/firmware/build");
  const verify = useQueueTask(projectId, "/firmware/verify");
  const open = useWorkspace((s) => s.open);
  const setWs = useWorkspace((s) => s.set);
  const [instruction, setInstruction] = useState("");
  const [askOpen, setAskOpen] = useState(false);

  const plan = useMutation({
    mutationFn: (body: { instruction?: string; buildId?: string }) => api.post<{ taskId: string }>(`/projects/${projectId}/firmware/plan`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tasks", projectId] });
      setWs({ bottomOpen: true, bottomTab: "activity" });
      setAskOpen(false);
      setInstruction("");
    },
  });

  const sources = (files.data ?? []).filter((f) => cfg && f.path.startsWith(`${cfg.sourceDir}/`));
  const busy = builds.data?.some((b) => b.status === "queued" || b.status === "running");
  const kind = cfg?.toolchain.kind;
  const tcProblem = kind && kind !== "none" ? toolchains.data?.status[kind] ?? null : null;
  const canBuild = !!cfg && kind !== "none" && !tcProblem && sources.length > 0;
  const lastFailed = builds.data?.find((b) => b.status === "failed");
  const latestOk = builds.data?.find((b) => b.status === "succeeded");
  const emulator = cfg ? emulatorFor(cfg.hardware.mcu, latestOk?.artifactName ?? null) : null;
  const aiOn = !!ai.data?.anyAvailable;
  const err = (build.error ?? verify.error ?? plan.error) as ApiError | null;

  return (
    <div className="anim-rise mx-auto max-w-5xl">
      <PanelHeader
        icon={Code2}
        title="Firmware"
        subtitle="Code for whatever hardware this project uses, built with a real toolchain in an isolated sandbox. A successful build proves it compiles, not that it works on your hardware."
        actions={
          <div className="flex flex-wrap gap-2">
            <Tooltip label={aiOn ? "The agent reads your brief, photos and datasheets, identifies the hardware and configures a toolchain, then checks it against the real registries" : "Needs an AI provider (Settings → Your API keys)"}>
              <span><Button size="sm" variant="secondary" disabled={!aiOn || plan.isPending} onClick={() => setAskOpen((v) => !v)}><ScanSearch size={14} /> Identify hardware</Button></span>
            </Tooltip>
            <Tooltip label="Check firmware/build.json against the real toolchain (installs it on first use; no AI)">
              <span><Button size="sm" variant="secondary" disabled={!cfg || kind === "none" || verify.isPending} onClick={() => verify.mutate(undefined, { onSuccess: () => setWs({ bottomOpen: true, bottomTab: "activity" }) })}><ShieldCheck size={14} /> Check toolchain</Button></span>
            </Tooltip>
            <Tooltip label={tcProblem ?? (kind === "none" ? "This hardware has no automated build" : !sources.length ? "No source files yet" : "Build in a sandbox (no network, resource-limited)")}>
              <span>
                <Button size="sm" aria-label="Build firmware" disabled={!canBuild || busy || build.isPending} onClick={() => build.mutate(undefined, { onSuccess: () => builds.refetch() })}>
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Hammer size={14} />} {busy ? "Building…" : "Build"}
                </Button>
              </span>
            </Tooltip>
          </div>
        }
      />

      {askOpen && (
        <form
          className="anim-rise mb-4 rounded-lg border border-accent-primary/30 bg-accent-primary/5 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            plan.mutate(instruction.trim() ? { instruction: instruction.trim() } : {});
          }}
        >
          <label className="mb-1 block text-xs font-medium text-text-secondary" htmlFor="hw-hint">Anything you know about the hardware (optional)</label>
          <textarea id="hw-hint" value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={2} placeholder="e.g. It's a 1990s 8052 trainer board, the chip says AT89S52-24PU, 11.0592 MHz crystal" className="input mb-2 w-full resize-none" />
          <p className="mb-2 text-[11px] text-text-muted">Upload photos of the board and chip markings, or datasheet PDFs, in Files first: the agent reads them.</p>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={plan.isPending}>{plan.isPending ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />} Identify and configure</Button>
            <Button size="sm" variant="ghost" onClick={() => setAskOpen(false)}>Cancel</Button>
          </div>
        </form>
      )}

      {err && <p role="alert" className="mb-4 rounded-md border border-error/30 bg-error/5 p-3 text-xs text-error">{err.message}</p>}

      {loading ? (
        <Skeleton className="h-32" />
      ) : !cfg ? (
        <EmptyState icon={Cpu} title={problem ? "firmware/build.json needs fixing" : "Hardware not identified yet"}>
          {problem ? (
            <>
              <span className="text-error">{problem}</span>{" "}
              {fileId && <button type="button" className="text-accent-text underline" onClick={() => open(projectId, fileTab(fileId))}>Open the file</button>}
            </>
          ) : (
            <>Use <b>Identify hardware</b> and the agent will figure out what you're building on, from Arduino to an 8051, a 6502 or a PIC, and how to build for it. Or write <code className="font-mono">firmware/build.json</code> yourself.</>
          )}
        </EmptyState>
      ) : (
        <>
          <div className="mb-6 grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-border-subtle bg-bg-panel p-4 md:col-span-2">
              <div className="flex items-center gap-2 text-sm font-medium"><Cpu size={15} className="text-accent-text" /> {cfg.hardware.name}</div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">
                {[cfg.hardware.mcu, cfg.hardware.architecture, cfg.hardware.clockHz ? `${(cfg.hardware.clockHz / 1e6).toLocaleString()} MHz` : null].filter(Boolean).join(" · ")}
              </div>
              {cfg.hardware.identification && <p className="mt-2 text-[11px] leading-snug text-text-secondary">{cfg.hardware.identification}</p>}
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone={kind === "none" ? "warning" : tcProblem ? "error" : "accent"}>{TOOLCHAIN_LABELS[cfg.toolchain.kind]}</Badge>
                {tcProblem && <Badge tone="error">toolchain not set up on this server</Badge>}
                <Badge tone={emulator ? "success" : "neutral"}>{emulator ? `simulate: ${emulator.engine}` : "no emulator for this chip yet"}</Badge>
              </div>
              <ul className="mt-3 space-y-0.5 font-mono text-[11px] text-text-secondary">
                {toolchainDetails(cfg.toolchain).map((d, i) => <li key={i} className="break-all">{d}</li>)}
              </ul>
              {tcProblem && <p className="mt-2 flex gap-1.5 text-[11px] text-warning"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {tcProblem}</p>}
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-panel p-4">
              <div className="mb-2 text-[11px] font-medium text-text-muted">Sources ({cfg.sourceDir})</div>
              {sources.length ? (
                <ul className="space-y-1">
                  {sources.map((f) => (
                    <li key={f.id}>
                      <button type="button" onClick={() => open(projectId, fileTab(f.id))} className="focus-ring flex w-full items-center gap-2 rounded text-left font-mono text-xs text-text-secondary hover:text-accent-text">
                        {f.path.slice(cfg.sourceDir.length + 1)} <span className="ml-auto text-[10px] text-text-muted">r{f.revision} · {f.verification}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-xs text-text-muted">No files in {cfg.sourceDir}/ yet.</p>}
              {fileId && <button type="button" onClick={() => open(projectId, fileTab(fileId))} className="mt-3 text-[11px] text-accent-text hover:underline">Edit build.json</button>}
            </div>
          </div>

          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[11px] font-medium text-text-muted">Builds</h3>
            {lastFailed && aiOn && (
              <Button size="xs" variant="ghost" disabled={plan.isPending} onClick={() => plan.mutate({ buildId: lastFailed.id })}><Wand2 size={12} /> Ask the agent to fix the last failure</Button>
            )}
          </div>
          {builds.isLoading ? <Skeleton className="h-16" /> : !builds.data?.length ? (
            <p className="mb-6 text-sm text-text-muted">No builds yet. The first build of a new toolchain installs it, which can take a few minutes.</p>
          ) : (
            <ul className="stagger mb-6 space-y-2">{builds.data.map((b) => <BuildRow key={b.id} projectId={projectId} build={b} />)}</ul>
          )}

          <Flashing cfg={cfg}>
            <BrowserFlash projectId={projectId} cfg={cfg} build={latestOk} files={files.data ?? []} />
          </Flashing>
        </>
      )}
    </div>
  );
}

function BuildRow({ projectId, build }: { projectId: string; build: FirmwareBuild }) {
  const [open, setOpen] = useState(build.status === "failed");
  const icon = { succeeded: <Check size={14} className="text-success" />, failed: <X size={14} className="text-error" />, unavailable: <AlertTriangle size={14} className="text-warning" />, queued: <Loader2 size={14} className="animate-spin text-text-muted" />, running: <Loader2 size={14} className="animate-spin text-accent-text" /> }[build.status];
  return (
    <li className="overflow-hidden rounded-lg border border-border-subtle bg-bg-panel">
      <button type="button" onClick={() => setOpen((v) => !v)} className="focus-ring flex w-full items-center gap-3 px-4 py-2.5 text-left text-xs hover:bg-bg-elevated/50">
        {icon}
        <span className="font-medium capitalize">{build.status}</span>
        {build.status === "running" && build.phase && <span className="text-text-muted">{build.phase === "setup" ? "installing toolchain…" : "compiling…"}</span>}
        <span className="truncate font-mono text-text-muted">{build.target}</span>
        {build.sizes?.flash != null && <span className="font-mono text-text-muted">{build.sizes.flash.toLocaleString()} B flash{build.sizes.ram != null ? ` · ${build.sizes.ram.toLocaleString()} B RAM` : ""}</span>}
        <span className="ml-auto shrink-0 text-text-muted">{timeAgo(build.createdAt)}{build.durationMs ? ` · ${(build.durationMs / 1000).toFixed(1)}s` : ""}</span>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && (
        <div className="anim-fade border-t border-border-subtle">
          <pre className={cn("max-h-72 overflow-auto whitespace-pre-wrap bg-bg-main px-4 py-3 font-mono text-[11px] leading-5", build.status === "failed" ? "text-error/90" : "text-text-secondary")}>{build.log || "(no output)"}</pre>
          <div className="flex flex-wrap items-center gap-3 px-4 py-2 text-[11px] text-text-muted">
            <span>{build.hardware} ({build.mcu})</span>
            <span>built: {build.sources.map((s) => `${s.path}@r${s.revision}`).join(", ")}</span>
            {build.artifactAssetId && (
              <a href={`/api/v1/projects/${projectId}/firmware/builds/${build.id}/artifact`} className="ml-auto flex items-center gap-1 text-accent-text hover:underline"><Download size={12} /> Download {build.artifactName}</a>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function Flashing({ cfg, children }: { cfg: FirmwareBuildConfig; children?: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border-subtle bg-bg-panel p-4 text-sm">
      <h3 className="mb-2 flex items-center gap-2 font-medium"><Usb size={15} className="text-accent-text" /> Getting the code onto {cfg.hardware.name}</h3>
      {cfg.flashing.method || cfg.flashing.steps.length ? (
        <>
          {cfg.flashing.method && <p className="text-xs text-text-secondary">{cfg.flashing.method}</p>}
          {cfg.flashing.steps.length > 0 && (
            <ol className="mt-3 list-inside list-decimal space-y-1.5 text-xs text-text-secondary">{cfg.flashing.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          )}
          <p className="mt-3 text-[11px] text-text-muted">Steps written for this hardware by the agent or you (in build.json). Check them against your programmer's documentation.</p>
        </>
      ) : (
        <p className="text-xs text-text-muted">No flashing steps yet. <b>Identify hardware</b> writes them for this hardware, or add <code className="font-mono">flashing.steps</code> to build.json.</p>
      )}
      {children}
    </section>
  );
}
