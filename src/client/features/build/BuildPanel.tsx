import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Ban, Bot, Camera, ChevronDown, ChevronRight, Circle, CircleCheck, CircleDot, Clock, Hammer, Images, ImagePlus, Pencil, ShieldAlert, SkipForward, Video, Wand2, X } from "lucide-react";
import {
  BUILD_PLAN_PATH,
  STEP_KIND_LABELS,
  STEP_STATUSES,
  STEP_STATUS_LABELS,
  emptyBuildPlan,
  flattenPlan,
  type BuildPlan,
  type BuildStage,
  type BuildStep,
  type ProjectAsset,
  type StepProgress,
  type StepStatus,
} from "@meknovia/shared";
import { ApiError } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { assetUrl, uploadFiles } from "../../lib/upload.js";
import { useAiStatus } from "../../hooks/useAiStatus.js";
import { useAssistantDraft } from "../../state/assistant-draft.js";
import { fileTab, useWorkspace } from "../../state/workspace.js";
import { Badge, Button, EmptyState, PanelHeader, Skeleton } from "../../components/ui.js";
import { Markdown } from "../../components/Markdown.js";
import { SafeImage } from "../../components/SafeImage.js";
import { useCreateFile, useFileList } from "../files/useFiles.js";
import { useAssets } from "../workspace/useProjectData.js";
import { useBuildState, usePlanBuild, useUpdateStep } from "./useBuild.js";

const STATUS_ICON: Record<StepStatus, typeof Circle> = { todo: Circle, doing: CircleDot, done: CircleCheck, blocked: Ban, skipped: SkipForward };
const STATUS_COLOR: Record<StepStatus, string> = {
  todo: "text-text-muted", doing: "text-accent-text", done: "text-success", blocked: "text-error", skipped: "text-text-muted",
};

const STARTER: BuildPlan = {
  ...emptyBuildPlan(),
  stages: [
    {
      id: "build",
      title: "Build",
      summary: "Edit this starter plan, or let the agent plan the build from your project files.",
      steps: [
        {
          id: "first-step", title: "First step", kind: "other", instructions: "Describe what to do.", parts: [], tools: [], estimateMinutes: null,
          expectedResult: "", checklist: [], evidenceHint: "", safety: { level: "none", note: "", requiresAck: false },
        },
      ],
    },
  ],
};

/** Build studio: the plan's stages and steps, your progress, notes and photo evidence. */
export function BuildPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const state = useBuildState(projectId);
  const files = useFileList(projectId);
  const ai = useAiStatus();
  const assets = useAssets(projectId);
  const update = useUpdateStep(projectId);
  const plan = usePlanBuild(projectId);
  const create = useCreateFile(projectId);
  const open = useWorkspace((s) => s.open);
  const setWs = useWorkspace((s) => s.set);
  const [askOpen, setAskOpen] = useState(false);
  const [instruction, setInstruction] = useState("");

  const planFile = files.data?.find((f) => f.path === BUILD_PLAN_PATH);
  const aiOn = !!ai.data?.anyAvailable;
  const data = state.data;

  const flat = useMemo(() => (data?.plan ? flattenPlan(data.plan) : []), [data?.plan]);
  const by = useMemo(() => new Map((data?.progress ?? []).map((p) => [p.stepId, p])), [data?.progress]);
  const statusOf = (id: string): StepStatus => by.get(id)?.status ?? "todo";
  const counted = flat.filter((x) => statusOf(x.step.id) !== "skipped");
  const done = counted.filter((x) => statusOf(x.step.id) === "done").length;
  const current = flat.find((x) => statusOf(x.step.id) === "doing") ?? flat.find((x) => !["done", "skipped"].includes(statusOf(x.step.id)));
  const pct = counted.length ? Math.round((done / counted.length) * 100) : 0;
  const allDone = counted.length > 0 && done === counted.length;

  const startStarter = () =>
    create.mutate({ path: BUILD_PLAN_PATH, content: `${JSON.stringify(STARTER, null, 2)}\n` }, { onSuccess: (f) => { qc.invalidateQueries({ queryKey: ["build", projectId] }); open(projectId, fileTab(f.id)); } });

  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" disabled={!aiOn || plan.isPending} title={aiOn ? undefined : "Needs an AI provider (Settings → Your API keys)"} onClick={() => setAskOpen((v) => !v)}>
        <Wand2 size={14} /> {data?.plan ? "Re-plan with the agent" : "Plan with the agent"}
      </Button>
      {planFile && <Button size="sm" variant="secondary" onClick={() => open(projectId, fileTab(planFile.id))}><Pencil size={14} /> Edit plan</Button>}
    </div>
  );

  return (
    <div className="anim-rise mx-auto max-w-4xl">
      <PanelHeader icon={Hammer} title="Build" subtitle="Work through your project step by step. You mark each step; MEKNOVIA never marks anything done for you, and a photo is evidence, not verification." actions={actions} />

      {askOpen && (
        <form
          className="anim-rise mb-4 rounded-lg border border-accent-primary/30 bg-accent-primary/5 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            plan.mutate(instruction.trim() || undefined, { onSuccess: () => { setAskOpen(false); setInstruction(""); setWs({ bottomOpen: true, bottomTab: "activity" }); } });
          }}
        >
          <label htmlFor="plan-hint" className="mb-1 block text-xs font-medium text-text-secondary">Anything the plan should take into account (optional)</label>
          <textarea id="plan-hint" rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. I only have a basic soldering iron and no multimeter" className="input mb-2 w-full resize-none" />
          {data?.plan && <p className="mb-2 text-[11px] text-text-muted">This replaces the current plan. The old version stays in the file's history, and progress carries over for steps whose ids are kept.</p>}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={plan.isPending}><Wand2 size={13} /> Plan the build</Button>
            <Button size="sm" variant="ghost" onClick={() => setAskOpen(false)}>Cancel</Button>
          </div>
        </form>
      )}
      {plan.isError && <p role="alert" className="mb-4 rounded-md border border-error/30 bg-error/5 p-3 text-xs text-error">{(plan.error as ApiError).message}</p>}

      {state.isLoading ? (
        <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
      ) : data?.planProblem ? (
        <EmptyState icon={AlertTriangle} title="build/plan.json needs fixing" action={planFile && <Button size="sm" onClick={() => open(projectId, fileTab(planFile.id))}>Open the plan</Button>}>
          <span className="text-error">{data.planProblem}</span>
        </EmptyState>
      ) : !data?.plan ? (
        <EmptyState
          icon={Hammer}
          title="No build plan yet"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" disabled={!aiOn} onClick={() => setAskOpen(true)}><Wand2 size={14} /> Plan with the agent</Button>
              <Button size="sm" variant="secondary" disabled={create.isPending} onClick={startStarter}>Start an empty plan</Button>
            </div>
          }
        >
          The agent writes the stages and steps from this project's own spec, circuit, parts list and firmware, with a safety note and a photo to take for each step.
          {!aiOn && <> No AI provider is configured, so you can start a plan and edit it yourself.</>}
        </EmptyState>
      ) : (
        <>
          <section className="mb-5 rounded-lg border border-border-subtle bg-bg-panel p-4" aria-label="Build progress">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium">{done} of {counted.length} steps done{flat.length !== counted.length ? ` · ${flat.length - counted.length} skipped` : ""}</span>
              <span className="font-mono text-text-muted">{pct}%</span>
            </div>
            <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Build progress" className="h-2 overflow-hidden rounded-full bg-bg-elevated">
              <div className="h-full rounded-full bg-success transition-[width] duration-500" style={{ width: `${pct}%` }} />
            </div>
            {data.plan.notes && <p className="mt-3 text-xs leading-relaxed text-text-secondary">{data.plan.notes}</p>}
            {data.orphaned > 0 && <p className="mt-2 text-[11px] text-text-muted">{data.orphaned} saved step record(s) belong to steps that are no longer in the plan.</p>}
            {allDone && (
              <p className="anim-fade mt-3 flex items-center gap-2 rounded-md border border-success/30 bg-success/5 px-3 py-2 text-xs text-success">
                <CircleCheck size={14} /> Every step is marked done.
                <button type="button" className="ml-auto underline" onClick={() => open(projectId, "testing")}>Record your test results →</button>
              </p>
            )}
          </section>

          <div className="flex flex-col gap-8">
            {data.plan.stages.map((stage, si) => (
              <StageBlock
                key={stage.id}
                projectId={projectId}
                stage={stage}
                stageNumber={si + 1}
                by={by}
                currentId={current?.step.id}
                assets={assets.data ?? []}
                update={update}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

type Updater = ReturnType<typeof useUpdateStep>;

function StageBlock({ projectId, stage, stageNumber, by, currentId, assets, update }: {
  projectId: string; stage: BuildStage; stageNumber: number; by: Map<string, StepProgress>; currentId?: string; assets: ProjectAsset[]; update: Updater;
}) {
  const doneCount = stage.steps.filter((s) => by.get(s.id)?.status === "done").length;
  return (
    <section aria-labelledby={`stage-${stage.id}`}>
      <div className="mb-2 flex items-baseline gap-2">
        <h3 id={`stage-${stage.id}`} className="text-sm font-semibold">{stageNumber}. {stage.title}</h3>
        <span className="font-mono text-[11px] text-text-muted">{doneCount}/{stage.steps.length}</span>
      </div>
      {stage.summary && <p className="mb-2 text-xs text-text-secondary">{stage.summary}</p>}
      <ul className="stagger space-y-2">
        {stage.steps.map((step, i) => (
          <StepCard key={step.id} projectId={projectId} step={step} label={`${stageNumber}.${i + 1}`} progress={by.get(step.id)} isCurrent={step.id === currentId} assets={assets} update={update} />
        ))}
      </ul>
    </section>
  );
}

function StepCard({ projectId, step, label, progress, isCurrent, assets, update }: {
  projectId: string; step: BuildStep; label: string; progress?: StepProgress; isCurrent: boolean; assets: ProjectAsset[]; update: Updater;
}) {
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(isCurrent);
  const [note, setNote] = useState(progress?.note ?? "");
  const [picker, setPicker] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const handoff = useAssistantDraft((s) => s.handoff);
  const setWs = useWorkspace((s) => s.set);

  const status: StepStatus = progress?.status ?? "todo";
  const Icon = STATUS_ICON[status];
  const ack = !!progress?.safetyAcknowledgedAt;
  const needsAck = step.safety.requiresAck && !ack;
  const evidence = progress?.evidenceAssetIds ?? [];
  const ticked = progress?.checklistDone ?? [];
  const mine = update.variables?.stepId === step.id;
  const error = mine && update.error ? (update.error as ApiError).message : null;
  const save = (body: Parameters<Updater["mutate"]>[0]["body"]) => update.mutate({ stepId: step.id, body });

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const allVideo = files.every((f) => f.type.startsWith("video/"));
      const res = await uploadFiles(projectId, files, { category: allVideo ? "video" : "photo", description: `Evidence for build step: ${step.title}` });
      qc.invalidateQueries({ queryKey: ["assets", projectId] });
      return res;
    },
    onSuccess: (res) => {
      setUploadMsg(res.rejected.length ? `${res.rejected[0]!.name}: ${res.rejected[0]!.message}` : null);
      if (res.uploaded.length) save({ evidenceAssetIds: [...evidence, ...res.uploaded.map((a) => a.id)].slice(0, 12) });
    },
    onError: (e) => setUploadMsg(e instanceof Error ? e.message : "Upload failed"),
  });

  const attachable = assets.filter((a) => (a.fileKind === "image" || a.fileKind === "video") && !evidence.includes(a.id)).slice(0, 12);
  const evidenceAssets = evidence.map((id) => assets.find((a) => a.id === id)).filter(Boolean) as ProjectAsset[];

  function askAssistant() {
    setWs({ assistantOpen: true });
    handoff({
      text: `I'm on build step "${step.title}". ${step.expectedResult ? `It should end with: ${step.expectedResult}. ` : ""}${evidence.length ? "Here is my photo. " : ""}Does it look right, and what should I check before moving on?`,
      assetIds: evidenceAssets.filter((a) => a.fileKind === "image").slice(0, 4).map((a) => a.id),
    });
  }

  return (
    <li className={cn("overflow-hidden rounded-lg border bg-bg-panel transition-colors", isCurrent ? "border-accent-primary/50" : "border-border-subtle")}>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="focus-ring flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-bg-elevated/40">
        <Icon size={18} className={cn("shrink-0", STATUS_COLOR[status])} aria-label={STEP_STATUS_LABELS[status]} />
        <span className="font-mono text-[11px] text-text-muted">{label}</span>
        <span className={cn("min-w-0 flex-1 truncate text-sm", status === "done" && "text-text-secondary line-through decoration-text-muted/50")}>{step.title}</span>
        <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
          {step.kind !== "other" && <Badge>{STEP_KIND_LABELS[step.kind]}</Badge>}
          {step.safety.level !== "none" && <Badge tone={step.safety.level === "danger" ? "error" : "warning"}>{step.safety.level}</Badge>}
          {step.estimateMinutes && <span className="flex items-center gap-0.5 text-[11px] text-text-muted"><Clock size={11} /> {step.estimateMinutes} min</span>}
          {evidence.length > 0 && <span className="flex items-center gap-0.5 text-[11px] text-text-muted"><Camera size={11} /> {evidence.length}</span>}
          {step.checklist.length > 0 && <span className="font-mono text-[11px] text-text-muted">{ticked.length}/{step.checklist.length}</span>}
        </span>
        {expanded ? <ChevronDown size={14} className="shrink-0 text-text-muted" /> : <ChevronRight size={14} className="shrink-0 text-text-muted" />}
      </button>

      {expanded && (
        <div className="anim-fade space-y-4 border-t border-border-subtle px-4 py-4">
          {step.safety.level !== "none" && (
            <div role="note" className={cn("rounded-md border p-3 text-xs", step.safety.level === "danger" ? "border-error/40 bg-error/5" : "border-warning/40 bg-warning/5")}>
              <div className={cn("mb-1 flex items-center gap-1.5 font-medium", step.safety.level === "danger" ? "text-error" : "text-warning")}>
                {step.safety.level === "danger" ? <ShieldAlert size={14} /> : <AlertTriangle size={14} />} {step.safety.level === "danger" ? "Danger" : "Caution"}
              </div>
              <p className="leading-relaxed text-text-secondary">{step.safety.note || "This step involves a hazard."}</p>
              {step.safety.requiresAck && (
                <label className="mt-2 flex items-center gap-2 text-text-primary">
                  <input type="checkbox" checked={ack} onChange={(e) => save({ acknowledgeSafety: e.target.checked })} className="accent-[var(--color-accent-primary)]" />
                  I've read this and I understand the risk
                </label>
              )}
              <p className="mt-2 text-[10.5px] text-text-muted">Guidance, not certified engineering advice. Have a qualified person review work involving mains power, high voltage or batteries.</p>
            </div>
          )}

          <div className="prose-mk text-sm"><Markdown text={step.instructions} /></div>

          {(step.parts.length > 0 || step.tools.length > 0) && (
            <dl className="grid gap-2 text-xs sm:grid-cols-2">
              {step.parts.length > 0 && <div><dt className="mb-1 text-[11px] font-medium text-text-muted">Parts</dt><dd className="flex flex-wrap gap-1">{step.parts.map((p) => <Badge key={p}>{p}</Badge>)}</dd></div>}
              {step.tools.length > 0 && <div><dt className="mb-1 text-[11px] font-medium text-text-muted">Tools</dt><dd className="flex flex-wrap gap-1">{step.tools.map((t) => <Badge key={t}>{t}</Badge>)}</dd></div>}
            </dl>
          )}

          {step.expectedResult && (
            <p className="rounded-md bg-bg-main px-3 py-2 text-xs text-text-secondary"><b className="text-text-primary">You should see:</b> {step.expectedResult}</p>
          )}

          {step.checklist.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-[11px] font-medium text-text-muted">Checklist</legend>
              <ul className="space-y-1">
                {step.checklist.map((c, i) => (
                  <li key={i}>
                    <label className="flex items-start gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={ticked.includes(i)}
                        onChange={(e) => save({ checklistDone: e.target.checked ? [...ticked, i] : ticked.filter((x) => x !== i) })}
                        className="mt-0.5 accent-[var(--color-accent-primary)]"
                      />
                      <span className={ticked.includes(i) ? "text-text-secondary line-through decoration-text-muted/50" : ""}>{c}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}

          <div role="radiogroup" aria-label={`Status of ${step.title}`} className="flex flex-wrap gap-1">
            {STEP_STATUSES.map((s) => {
              const SIcon = STATUS_ICON[s];
              const blocked = needsAck && (s === "doing" || s === "done");
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={status === s}
                  disabled={blocked || (update.isPending && mine)}
                  title={blocked ? "Acknowledge the safety note first" : undefined}
                  onClick={() => status !== s && save({ status: s })}
                  className={cn(
                    "focus-ring flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors disabled:opacity-40",
                    status === s ? "border-accent-primary/60 bg-accent-primary/10 text-text-primary" : "border-border-subtle text-text-secondary hover:bg-bg-elevated",
                  )}
                >
                  <SIcon size={13} className={status === s ? STATUS_COLOR[s] : ""} /> {STEP_STATUS_LABELS[s]}
                </button>
              );
            })}
          </div>
          {error && <p role="alert" className="rounded-md border border-error/30 bg-error/5 p-2 text-xs text-error">{error}</p>}

          <div>
            <label htmlFor={`note-${step.id}`} className="mb-1 block text-[11px] font-medium text-text-muted">Your notes</label>
            <textarea
              id={`note-${step.id}`}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note.trim() !== (progress?.note ?? "") && save({ note: note.trim() || null })}
              placeholder="What you did, what you measured, what went wrong…"
              className="input w-full resize-y"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-medium text-text-muted">Evidence</span>
              {step.evidenceHint && <span className="text-[11px] text-text-muted">Take: {step.evidenceHint}</span>}
            </div>
            {evidenceAssets.length > 0 && (
              <ul className="mb-2 flex flex-wrap gap-2">
                {evidenceAssets.map((a) => (
                  <li key={a.id} className="group relative">
                    <a href={assetUrl(projectId, a.id)} target="_blank" rel="noreferrer" className="focus-ring block overflow-hidden rounded-md border border-border-subtle" title={a.name}>
                      {a.fileKind === "image" ? <SafeImage src={assetUrl(projectId, a.id)} alt={a.name} className="h-16 w-16 object-cover" /> : <span className="flex h-16 w-16 items-center justify-center bg-bg-main text-text-muted"><Video size={20} /></span>}
                    </a>
                    <button type="button" aria-label={`Remove ${a.name} from this step`} onClick={() => save({ evidenceAssetIds: evidence.filter((id) => id !== a.id) })} className="focus-ring absolute -right-1.5 -top-1.5 rounded-full border border-border-subtle bg-bg-elevated p-0.5 text-text-muted opacity-0 hover:text-text-primary focus:opacity-100 group-hover:opacity-100">
                      <X size={11} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileInput} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) upload.mutate(f); }} aria-label={`Add photos or videos to ${step.title}`} />
              <Button size="xs" variant="secondary" disabled={upload.isPending || evidence.length >= 12} onClick={() => fileInput.current?.click()}><ImagePlus size={12} /> {upload.isPending ? "Uploading…" : "Add photo or video"}</Button>
              <Button size="xs" variant="ghost" disabled={!attachable.length} onClick={() => setPicker((v) => !v)}><Images size={12} /> Choose from uploads</Button>
              <Button size="xs" variant="ghost" onClick={askAssistant}><Bot size={12} /> Ask the assistant to look</Button>
            </div>
            <p className="mt-1.5 text-[11px] text-text-muted">Tip: use the camera in the assistant to snap what you're building, then attach it here.</p>
            {uploadMsg && <p role="alert" className="mt-1 text-[11px] text-error">{uploadMsg}</p>}
            {picker && (
              <ul className="anim-pop mt-2 flex flex-wrap gap-2 rounded-md border border-border-subtle bg-bg-main p-2">
                {attachable.map((a) => (
                  <li key={a.id}>
                    <button type="button" title={a.name} onClick={() => { save({ evidenceAssetIds: [...evidence, a.id].slice(0, 12) }); setPicker(false); }} className="focus-ring block overflow-hidden rounded border border-border-subtle hover:border-accent-primary/60">
                      {a.fileKind === "image" ? <SafeImage src={assetUrl(projectId, a.id)} alt={a.name} className="h-14 w-14 object-cover" /> : <span className="flex h-14 w-14 items-center justify-center text-text-muted"><Video size={18} /></span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
