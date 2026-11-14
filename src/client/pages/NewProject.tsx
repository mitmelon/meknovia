import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleDashed,
  FileUp,
  FolderPlus,
  Loader2,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS,
  EXPERIENCE_LEVELS,
  EXPERIENCE_LEVEL_LABELS,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
  type AssetCategory,
  type ExperienceLevel,
  type Project,
  type ProjectType,
} from "@meknovia/shared";
import { api, ApiError } from "../lib/api.js";
import { uploadFiles, type UploadResult } from "../lib/upload.js";
import { cn } from "../lib/cn.js";
import { formatBytes } from "../lib/format.js";
import type { SafetyHazard } from "@meknovia/shared";
import { useAuthStore } from "../state/auth.js";
import { useAiStatus } from "../hooks/useAiStatus.js";
import { Button } from "../components/ui.js";
import { FileDropzone, type PendingFile } from "../components/FileDropzone.js";
import { LogoMark } from "../components/Logo.js";
import { HazardPicker } from "../features/safety/HazardPicker.js";
import { TYPE_META } from "./Dashboard.js";

const TOOLS = ["Soldering iron", "Multimeter", "Breadboard", "Hand tools", "3D printer", "Oscilloscope", "Bench power supply", "Laser cutter", "CNC"];

const PROMPTS: Record<ProjectType, { title: string; placeholder: string }> = {
  reconstruction: {
    title: "What technology do you want to bring back?",
    placeholder: "I want to recreate an early wireless communication device, a spark-gap transmitter and coherer receiver like the ones from the 1890s…",
  },
  invention: {
    title: "Describe your invention. Rough is fine.",
    placeholder: "A plant-watering sensor that texts me when the soil is dry. I have a sketch of the enclosure…",
  },
  restoration: {
    title: "What's broken, and what does it do (or not do)?",
    placeholder: "My 1970s tube radio powers on but there's only a loud hum. One capacitor looks swollen…",
  },
  experiment: {
    title: "What do you want to learn or try?",
    placeholder: "I want to understand how a simple motor works by building one from magnets and copper wire…",
  },
};

type Step = 0 | 1 | 2 | 3;
type RunState = { create: "idle" | "run" | "done" | "error"; upload: "idle" | "run" | "done" | "error" | "skip"; research: "idle" | "run" | "done" | "error" | "skip" };

export function NewProject() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const { user } = useAuthStore();
  const ai = useAiStatus();

  const initialType = PROJECT_TYPES.includes(params.get("type") as ProjectType) ? (params.get("type") as ProjectType) : null;
  const [step, setStep] = useState<Step>(initialType ? 1 : 0);
  const [type, setType] = useState<ProjectType>(initialType ?? "reconstruction");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [category, setCategory] = useState<AssetCategory | "auto">("auto");
  const [budget, setBudget] = useState("");
  const [tools, setTools] = useState<string[]>([]);
  const [experience, setExperience] = useState<ExperienceLevel>(user?.experienceLevel ?? "beginner");
  const [startResearch, setStartResearch] = useState(true);

  const [run, setRun] = useState<RunState>({ create: "idle", upload: "idle", research: "idle" });
  const [progress, setProgress] = useState(0);
  const [hazards, setHazards] = useState<Exclude<SafetyHazard, "none">[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ project: Project; upload: UploadResult | null } | null>(null);

  useEffect(() => () => files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const canDescribe = title.trim().length > 0 && description.trim().length > 0;
  const totalBytes = files.reduce((n, f) => n + f.file.size, 0);
  const aiReady = !!ai.data?.anyAvailable;

  async function confirm() {
    setError(null);
    setRun({ create: "run", upload: files.length ? "idle" : "skip", research: startResearch ? "idle" : "skip" });
    let project: Project;
    try {
      project = await api.post<Project>("/projects", {
        title: title.trim(),
        description: description.trim(),
        type,
        experienceLevel: experience,
        ...(user?.country ? { country: user.country } : {}),
        ...(user?.currency ? { currency: user.currency } : {}),
        ...(budget ? { budget: Number(budget) } : {}),
        ...(hazards.length ? { safetyHazards: hazards } : {}),
        ...(tools.length ? { tags: tools.map((t) => `tool:${t.toLowerCase().replace(/\s+/g, "-")}`) } : {}),
      });
      setRun((r) => ({ ...r, create: "done" }));
    } catch (e) {
      setRun((r) => ({ ...r, create: "error" }));
      setError(e instanceof ApiError ? e.message : "Could not create the project");
      return;
    }

    let upload: UploadResult | null = null;
    if (files.length) {
      setRun((r) => ({ ...r, upload: "run" }));
      try {
        upload = await uploadFiles(project.id, files.map((f) => f.file), {
          category: category === "auto" ? undefined : category,
          onProgress: setProgress,
        });
        setRun((r) => ({ ...r, upload: upload!.rejected.length && !upload!.uploaded.length ? "error" : "done" }));
      } catch (e) {
        setRun((r) => ({ ...r, upload: "error" }));
        setError(`Project created, but the upload failed: ${e instanceof ApiError ? e.message : "network error"}. You can upload again from the Files tab.`);
      }
    }

    if (startResearch) {
      setRun((r) => ({ ...r, research: "run" }));
      try {
        await api.post(`/projects/${project.id}/research`, {});
        setRun((r) => ({ ...r, research: "done" }));
      } catch {
        setRun((r) => ({ ...r, research: "error" }));
      }
    }

    qc.invalidateQueries({ queryKey: ["projects"] });
    setResult({ project, upload });
  }

  const busy = run.create === "run" || run.upload === "run" || run.research === "run";

  return (
    <div className="blueprint h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-5 py-8 md:py-12">
        <Stepper step={step} />

        {/* Step 0 — choose the starting point */}
        {step === 0 && (
          <div key="s0" className="anim-rise">
            <Prompt>What would you like to build?</Prompt>
            <div className="stagger grid gap-3 sm:grid-cols-2">
              {PROJECT_TYPES.map((t) => {
                const { icon: Icon, tone, blurb } = TYPE_META[t];
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setType(t);
                      setStep(1);
                    }}
                    className="focus-ring group relative overflow-hidden rounded-xl border border-border-subtle bg-bg-panel p-5 text-left transition-all duration-200 hover:-translate-y-1 hover:border-accent-primary/50 hover:shadow-xl hover:shadow-black/30"
                  >
                    <div className="absolute inset-x-0 top-0 h-0.5 scale-x-0 bg-gradient-to-r from-accent-primary to-accent-secondary transition-transform duration-300 group-hover:scale-x-100" />
                    <Icon size={26} className={cn("mb-3 transition-transform duration-200 group-hover:scale-110", tone)} />
                    <div className="text-sm font-semibold">{PROJECT_TYPE_LABELS[t]}</div>
                    <div className="mt-1 text-xs leading-relaxed text-text-secondary">{blurb}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 1 — describe + upload */}
        {step === 1 && (
          <div key="s1" className="anim-rise">
            <Prompt>{PROMPTS[type].title}</Prompt>
            <div className="space-y-4 rounded-xl border border-border-subtle bg-bg-panel p-5">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-text-secondary">Project name</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} className="input" placeholder="e.g. Spark-gap transmitter" maxLength={200} autoFocus />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-text-secondary">Description</span>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={5}
                  className="input min-h-[7rem] resize-y py-2 leading-relaxed"
                  placeholder={PROMPTS[type].placeholder}
                />
              </label>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-medium text-text-secondary">Photos, sketches, documents or videos (optional)</span>
                  {files.length > 0 && (
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as AssetCategory | "auto")}
                      aria-label="What these files are"
                      className="h-7 rounded border border-border-subtle bg-bg-main px-2 text-xs"
                    >
                      <option value="auto">Detect type automatically</option>
                      {ASSET_CATEGORIES.map((c) => <option key={c} value={c}>All are: {ASSET_CATEGORY_LABELS[c]}</option>)}
                    </select>
                  )}
                </div>
                <FileDropzone files={files} onChange={setFiles} />
              </div>
            </div>
            <Nav back={() => setStep(0)} next={() => setStep(2)} nextDisabled={!canDescribe} nextLabel="Continue" />
          </div>
        )}

        {/* Step 2 — optional follow-ups */}
        {step === 2 && (
          <div key="s2" className="anim-rise">
            <Prompt sub="Every answer is optional. They help tailor explanations and cost estimates.">A few quick questions</Prompt>
            <div className="space-y-5 rounded-xl border border-border-subtle bg-bg-panel p-5">
              <fieldset>
                <legend className="mb-2 text-xs font-medium text-text-secondary">Which tools do you have?</legend>
                <div className="flex flex-wrap gap-2">
                  {TOOLS.map((t) => {
                    const on = tools.includes(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setTools((x) => (on ? x.filter((y) => y !== t) : [...x, t]))}
                        className={cn(
                          "focus-ring flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-all duration-150 active:scale-95",
                          on ? "border-accent-primary bg-accent-primary/10 text-accent-text" : "border-border-subtle text-text-secondary hover:border-text-muted",
                        )}
                      >
                        {on && <Check size={12} />} {t}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1 text-xs font-medium text-text-secondary">Could it involve any of these hazards?</legend>
                <p className="mb-2 text-[11px] text-text-muted">Hover a hazard for what it means. Declared hazards add warnings and need your acknowledgement before dangerous steps. You can change this later.</p>
                <HazardPicker value={hazards} onChange={setHazards} />
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-text-secondary">Budget{user?.currency ? ` (${user.currency})` : ""}</span>
                  <input value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" className="input font-mono" placeholder="Not sure yet" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-text-secondary">Your experience with this kind of project</span>
                  <select value={experience} onChange={(e) => setExperience(e.target.value as ExperienceLevel)} className="input">
                    {EXPERIENCE_LEVELS.map((l) => <option key={l} value={l}>{EXPERIENCE_LEVEL_LABELS[l]}</option>)}
                  </select>
                </label>
              </div>
            </div>
            <Nav back={() => setStep(1)} next={() => setStep(3)} nextLabel="Review" />
          </div>
        )}

        {/* Step 3 — review & confirm */}
        {step === 3 && (
          <div key="s3" className="anim-rise">
            <Prompt sub="Nothing happens until you confirm.">Here's what MEKNOVIA will do</Prompt>
            <div className="overflow-hidden rounded-xl border border-border-subtle bg-bg-panel">
              <div className="border-b border-border-subtle p-5">
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  {(() => {
                    const I = TYPE_META[type].icon;
                    return <I size={13} className={TYPE_META[type].tone} />;
                  })()}
                  {PROJECT_TYPE_LABELS[type]}
                </div>
                <div className="mt-1 text-base font-semibold">{title}</div>
                <p className="mt-1 line-clamp-3 text-sm text-text-secondary">{description}</p>
              </div>

              <ol className="space-y-3 p-5 text-sm">
                <RunItem state={run.create} icon={FolderPlus} title="Create a private project workspace" detail="Only you can see it. You can publish it later." />
                <RunItem
                  state={run.upload}
                  icon={FileUp}
                  title={files.length ? `Upload ${files.length} file${files.length > 1 ? "s" : ""} (${formatBytes(totalBytes)})` : "No files to upload"}
                  detail={files.length ? "Originals are stored unchanged as evidence. Each file's content is checked against its type." : "You can add files any time from the Files tab."}
                  progress={run.upload === "run" ? progress : undefined}
                />
                <li className="flex items-start gap-3">
                  <input
                    id="start-research"
                    type="checkbox"
                    checked={startResearch}
                    disabled={run.create !== "idle"}
                    onChange={(e) => setStartResearch(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-[var(--color-accent-primary)]"
                  />
                  <label htmlFor="start-research" className="flex-1">
                    <span className="flex items-center gap-2 font-medium">
                      <RunGlyph state={run.research} icon={Search} /> Start research in the background
                    </span>
                    <span className="mt-0.5 block text-xs text-text-secondary">
                      {aiReady
                        ? "Uses your configured AI provider. Uploaded photos and PDFs are examined as evidence. Claims will be marked as unverified until sources are confirmed."
                        : "No AI provider is configured, so this creates a research outline for you to fill in manually. Nothing is generated."}
                    </span>
                  </label>
                </li>
              </ol>

              {result?.upload?.rejected.length ? (
                <div className="anim-fade border-t border-border-subtle bg-warning/5 px-5 py-3 text-xs text-warning">
                  {result.upload.rejected.map((r) => <div key={r.name}>{r.name}: {r.message}</div>)}
                </div>
              ) : null}
              {error && <div role="alert" className="anim-fade border-t border-border-subtle bg-error/5 px-5 py-3 text-xs text-error">{error}</div>}
            </div>

            {result ? (
              <div className="anim-rise mt-6 flex justify-end">
                <Button onClick={() => navigate(`/app/projects/${result.project.id}`)}>
                  <Sparkles size={15} /> Open workspace
                </Button>
              </div>
            ) : (
              <Nav back={() => setStep(2)} backDisabled={busy} next={confirm} nextDisabled={busy} nextLabel={busy ? "Working…" : "Confirm and create"} primary />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Prompt({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <div className="mb-5 flex items-start gap-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-bg-panel">
        <LogoMark size={18} />
      </span>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{children}</h1>
        {sub && <p className="mt-0.5 text-sm text-text-secondary">{sub}</p>}
      </div>
    </div>
  );
}

function Stepper({ step }: { step: Step }) {
  const labels = ["Start", "Describe", "Details", "Review"];
  return (
    <ol className="mb-8 flex items-center gap-2" aria-label="Progress">
      {labels.map((l, i) => (
        <li key={l} className="flex flex-1 items-center gap-2" aria-current={i === step ? "step" : undefined}>
          <span
            className={cn(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] transition-all duration-300",
              i < step ? "border-accent-primary bg-accent-primary text-on-accent" : i === step ? "border-accent-primary text-accent-text" : "border-border-subtle text-text-muted",
            )}
          >
            {i < step ? <Check size={12} /> : i + 1}
          </span>
          <span className={cn("hidden text-xs sm:inline", i === step ? "text-text-primary" : "text-text-muted")}>{l}</span>
          {i < labels.length - 1 && (
            <span className="h-px flex-1 overflow-hidden bg-border-subtle">
              <span className={cn("block h-full bg-accent-primary transition-transform duration-500 origin-left", i < step ? "scale-x-100" : "scale-x-0")} />
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function Nav({ back, next, nextLabel, nextDisabled, backDisabled, primary }: { back: () => void; next: () => void; nextLabel: string; nextDisabled?: boolean; backDisabled?: boolean; primary?: boolean }) {
  return (
    <div className="mt-6 flex items-center justify-between">
      <Button variant="ghost" onClick={back} disabled={backDisabled}>
        <ArrowLeft size={15} /> Back
      </Button>
      <Button onClick={next} disabled={nextDisabled} className={primary ? "min-w-44" : undefined}>
        {nextLabel} {!primary && <ArrowRight size={15} />}
      </Button>
    </div>
  );
}

function RunGlyph({ state, icon: Icon }: { state: RunState[keyof RunState]; icon: typeof Search }) {
  if (state === "run") return <Loader2 size={15} className="animate-spin text-accent-text" />;
  if (state === "done") return <Check size={15} className="anim-pop text-success" />;
  if (state === "error") return <X size={15} className="text-error" />;
  if (state === "skip") return <CircleDashed size={15} className="text-text-muted" />;
  return <Icon size={15} className="text-text-muted" />;
}

function RunItem({ state, icon, title, detail, progress }: { state: RunState[keyof RunState]; icon: typeof Search; title: string; detail: string; progress?: number }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-0.5"><RunGlyph state={state} icon={icon} /></span>
      <div className="flex-1">
        <div className={cn("font-medium", state === "skip" && "text-text-muted")}>{title}</div>
        <div className="mt-0.5 text-xs text-text-secondary">{detail}</div>
        {progress !== undefined && (
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-bg-elevated">
            <div className="h-full bg-accent-primary transition-[width] duration-200" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
      </div>
    </li>
  );
}
