import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Bot, Check, CircleDashed, Microscope, Plus, RotateCcw, ShieldCheck, Stethoscope, Usb, X } from "lucide-react";
import { MODULES_PATH, moduleModelSchema, type ModuleModel, type TestResult, type TroubleshootingIssue } from "@meknovia/shared";
import { useSerial } from "../../state/serial.js";
import { useFileByPath, useSaveFile } from "../files/useFiles.js";
import { api, ApiError } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { timeAgo } from "../../lib/format.js";
import { useWorkspace } from "../../state/workspace.js";
import { useAssistantDraft } from "../../state/assistant-draft.js";
import { Badge, Button, EmptyState, PanelHeader, Skeleton } from "../../components/ui.js";

const OUTCOME: Record<string, { tone: "success" | "error" | "warning" | "neutral"; icon: typeof Check }> = {
  pass: { tone: "success", icon: Check }, fail: { tone: "error", icon: X }, inconclusive: { tone: "warning", icon: CircleDashed }, pending: { tone: "neutral", icon: CircleDashed },
};

// Full class names so Tailwind generates them.
const TONE_TEXT = { success: "text-success", error: "text-error", warning: "text-warning", neutral: "text-text-muted" } as const;

/** Record real test outcomes. Nothing is ever auto-marked as passed. */
export function TestingPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const tests = useQuery({ queryKey: ["tests", projectId], queryFn: () => api.get<TestResult[]>(`/projects/${projectId}/tests`) });
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ testName: "", procedure: "", expectedResult: "", actualResult: "", outcome: "pass", measurement: "", unit: "" });
  const rec = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/tests`, {
      testName: f.testName, procedure: f.procedure || undefined, expectedResult: f.expectedResult || undefined, actualResult: f.actualResult, outcome: f.outcome,
      measurements: f.measurement ? [{ name: f.testName, value: f.measurement, unit: f.unit || undefined }] : undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tests", projectId] });
      setAdding(false);
      setF({ testName: "", procedure: "", expectedResult: "", actualResult: "", outcome: "pass", measurement: "", unit: "" });
    },
  });
  const input = "h-8 w-full rounded border border-border-subtle bg-bg-main px-2 text-xs focus:border-accent-primary focus:outline-none";

  return (
    <div className="anim-rise mx-auto max-w-4xl">
      <PanelHeader icon={ShieldCheck} title="Testing" subtitle="What you actually measured and observed. Simulator runs are labelled separately and recorded as inconclusive." actions={<Button size="sm" onClick={() => setAdding((v) => !v)}><Plus size={14} /> Record a test</Button>} />
      {adding && (
        <form className="anim-rise mb-5 grid gap-3 rounded-lg border border-border-subtle bg-bg-panel p-4 sm:grid-cols-2" onSubmit={(e) => (e.preventDefault(), rec.mutate())}>
          <label className="sm:col-span-2 text-xs text-text-secondary">Test<input required value={f.testName} onChange={(e) => setF({ ...f, testName: e.target.value })} placeholder="Power-on: 5 V rail" className={input} /></label>
          <label className="text-xs text-text-secondary">Procedure<input value={f.procedure} onChange={(e) => setF({ ...f, procedure: e.target.value })} placeholder="Multimeter between 5V and GND" className={input} /></label>
          <label className="text-xs text-text-secondary">Expected<input value={f.expectedResult} onChange={(e) => setF({ ...f, expectedResult: e.target.value })} placeholder="4.8–5.2 V" className={input} /></label>
          <label className="sm:col-span-2 text-xs text-text-secondary">What happened<input required value={f.actualResult} onChange={(e) => setF({ ...f, actualResult: e.target.value })} placeholder="Read 4.97 V, stable" className={input} /></label>
          <label className="text-xs text-text-secondary">Measurement<span className="flex gap-2"><input value={f.measurement} onChange={(e) => setF({ ...f, measurement: e.target.value })} placeholder="4.97" className={input} /><input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="V" className={cn(input, "w-20")} /></span></label>
          <label className="text-xs text-text-secondary">Outcome
            <select value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })} className={input}>
              <option value="pass">Pass</option><option value="fail">Fail</option><option value="inconclusive">Inconclusive</option>
            </select>
          </label>
          {rec.isError && <p className="sm:col-span-2 text-xs text-error">{(rec.error as ApiError).message}</p>}
          <div className="sm:col-span-2 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button><Button size="sm" type="submit" disabled={rec.isPending}>Save result</Button></div>
        </form>
      )}
      {tests.isLoading ? <Skeleton className="h-20" /> : !tests.data?.length ? (
        <EmptyState icon={ShieldCheck} title="No test results yet">See <code className="font-mono">docs/test-plan.md</code> for what to test, then record the real outcome here.</EmptyState>
      ) : (
        <ul className="stagger space-y-2">
          {tests.data.map((t) => {
            const o = OUTCOME[t.outcome] ?? OUTCOME.pending!;
            return (
              <li key={t.id} className="rounded-lg border border-border-subtle bg-bg-panel p-3 text-xs">
                <div className="flex items-center gap-2">
                  <o.icon size={14} className={TONE_TEXT[o.tone]} />
                  <span className="text-sm font-medium">{t.testName}</span>
                  <Badge tone={o.tone}>{t.outcome}</Badge>
                  <Badge tone={t.source === "simulation" ? "info" : "accent"}>{t.source === "simulation" ? "simulator" : "real hardware"}</Badge>
                  <span className="ml-auto text-text-muted">{timeAgo(t.performedAt)} · rev {t.relatedRevision}</span>
                </div>
                {t.procedure && <p className="mt-1 text-text-muted">Procedure: {t.procedure}</p>}
                <p className="mt-1 text-text-secondary">{t.expectedResult ? `Expected ${t.expectedResult}; got: ` : ""}{t.actualResult}</p>
                {t.measurements.length > 0 && <p className="mt-1 font-mono text-text-muted">{t.measurements.map((m) => `${m.name}: ${m.value}${m.unit ?? ""}`).join(" · ")}</p>}
                {t.userNotes && <p className="mt-1 italic text-text-muted">{t.userNotes}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Problem reports with AI-ranked checks and a persistent history. */
export function TroubleshootingPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const set = useWorkspace((s) => s.set);
  const handoff = useAssistantDraft((s) => s.handoff);
  const issues = useQuery({ queryKey: ["issues", projectId], queryFn: () => api.get<TroubleshootingIssue[]>(`/projects/${projectId}/troubleshooting`) });
  const [desc, setDesc] = useState("");
  const [stage, setStage] = useState("build");
  const serial = useSerial();
  const live = serial.status === "connected" && serial.projectId === projectId;
  const [attachLog, setAttachLog] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["issues", projectId] });
  const report = useMutation({
    mutationFn: () => {
      const deviceLog = live && attachLog ? useSerial.getState().tail(20_000) : "";
      return api.post(`/projects/${projectId}/troubleshooting`, { stage, description: desc, ...(deviceLog.trim() ? { deviceLog } : {}) });
    },
    onSuccess: () => (setDesc(""), refresh()),
  });
  /** Reset the board and keep reading for 10 s so start-up messages (reset reasons, crashes) are in the log. Nothing else is sent. */
  const captureBoot = async () => {
    setCapturing(true);
    try {
      serial.clear();
      await serial.reset();
      await new Promise((r) => setTimeout(r, 10_000));
    } catch (e) {
      console.error("capture failed", e);
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="anim-rise mx-auto max-w-4xl">
      <PanelHeader icon={Stethoscope} title="Troubleshooting" subtitle="Report a problem at any stage. Checks are ranked from safest and cheapest first." />
      <form className="mb-6 flex flex-wrap gap-2 rounded-lg border border-border-subtle bg-bg-panel p-3" onSubmit={(e) => (e.preventDefault(), desc.trim() && report.mutate())}>
        <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage" className="h-9 rounded border border-border-subtle bg-bg-main px-2 text-xs">
          {["research", "design", "parts", "build", "firmware", "testing"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What's wrong? e.g. 'The LED never turns on and the regulator gets warm'" aria-label="Describe the problem" className="input h-9 min-w-[16rem] flex-1 text-xs" />
        <Button size="sm" type="submit" disabled={!desc.trim() || report.isPending || capturing}><Plus size={14} /> Report problem</Button>
        <div className="flex w-full flex-wrap items-center gap-3 text-[11px] text-text-muted">
          <Usb size={12} />
          {live ? (
            <>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={attachLog} onChange={(e) => setAttachLog(e.target.checked)} /> Attach what the device printed ({serial.lines.filter((l) => l.dir === "rx").length} lines)</label>
              <Button size="xs" variant="ghost" type="button" disabled={capturing} onClick={() => void captureBoot()}><RotateCcw size={12} /> {capturing ? "Capturing start-up (10 s)…" : "Reset board and capture start-up"}</Button>
              <span>Read-only: nothing is sent to the board except the reset you press.</span>
            </>
          ) : (
            <span>Connect the board in Hardware to attach its serial output. Known failure messages (brownouts, crashes, watchdog resets, sensor errors) are found automatically.</span>
          )}
        </div>
      </form>
      {issues.isLoading ? <Skeleton className="h-20" /> : !issues.data?.length ? (
        <EmptyState icon={Stethoscope} title="No problems reported">When something doesn't work, describe it here and work through the checks.</EmptyState>
      ) : (
        <ul className="stagger space-y-3">
          {issues.data.map((i) => <Issue key={i.id} projectId={projectId} issue={i} onChange={refresh} onAsk={() => { set({ assistantOpen: true }); handoff({ text: `Help me troubleshoot: ${i.description}`, includeSerial: true }); }} />)}
        </ul>
      )}
    </div>
  );
}

function Issue({ projectId, issue, onChange, onAsk }: { projectId: string; issue: TroubleshootingIssue; onChange: () => void; onAsk: () => void }) {
  const diagnose = useMutation({ mutationFn: () => api.post(`/projects/${projectId}/troubleshooting/${issue.id}/diagnose`), onSuccess: onChange });
  const resolve = useMutation({ mutationFn: (status: string) => api.patch(`/projects/${projectId}/troubleshooting/${issue.id}`, { status }), onSuccess: onChange });
  const [showLog, setShowLog] = useState(false);
  return (
    <li className="rounded-lg border border-border-subtle bg-bg-panel p-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={issue.status === "resolved" ? "success" : issue.status === "diagnosing" ? "info" : "warning"}>{issue.status}</Badge>
        <Badge>{issue.stage}</Badge>
        <span className="text-sm font-medium">{issue.description}</span>
        <span className="ml-auto text-text-muted">{timeAgo(issue.reportedAt)}</span>
      </div>
      {issue.logFindings.length > 0 && (
        <div className="mt-3" aria-label="Found in the device log">
          <div className="mb-1 text-[11px] font-medium text-text-muted">Found in the device log</div>
          <ul className="space-y-1.5">
            {issue.logFindings.map((f) => (
              <li key={f.id} className="rounded-md border border-border-subtle bg-bg-main/50 p-2">
                <div className="font-medium text-text-primary">{f.title}</div>
                <p className="text-text-secondary">{f.meaning} {f.check}</p>
                {f.evidence.map((e, n) => <code key={n} className="mt-1 block truncate font-mono text-[10px] text-text-muted">{e}</code>)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <SuspectModules projectId={projectId} ids={[...new Set([...issue.suspectModules, ...issue.logFindings.flatMap((f) => f.modules)])]} />
      {issue.deviceLog && (
        <div className="mt-2">
          <button type="button" className="text-[11px] text-text-muted underline" onClick={() => setShowLog((v) => !v)}>{showLog ? "Hide" : "Show"} device log</button>
          {showLog && <pre className="mt-1 max-h-48 overflow-auto rounded border border-border-subtle bg-bg-main p-2 font-mono text-[10px]">{issue.deviceLog}</pre>}
        </div>
      )}
      {issue.possibleCauses.length > 0 && (
        <div className="mt-3"><div className="mb-1 text-[11px] font-medium text-text-muted">Possible causes</div>
          <ol className="list-inside list-decimal space-y-0.5 text-text-secondary">{issue.possibleCauses.map((c, n) => <li key={n}>{c}</li>)}</ol>
        </div>
      )}
      {issue.diagnosticChecks.length > 0 && (
        <ul className="mt-3 space-y-2">{issue.diagnosticChecks.map((c) => <CheckRow key={c.id} projectId={projectId} issueId={issue.id} check={c} onSaved={onChange} />)}</ul>
      )}
      {diagnose.isError && <p className="mt-2 text-error">{(diagnose.error as ApiError).message}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {issue.status !== "resolved" && <Button size="xs" variant="secondary" disabled={diagnose.isPending} onClick={() => diagnose.mutate()}><Stethoscope size={12} /> {diagnose.isPending ? "Thinking…" : issue.diagnosticChecks.length ? "Re-diagnose" : "Suggest checks"}</Button>}
        <Button size="xs" variant="ghost" onClick={onAsk}><Bot size={12} /> Talk it through</Button>
        {issue.status !== "resolved" ? <Button size="xs" variant="ghost" onClick={() => resolve.mutate("resolved")}><Check size={12} /> Mark resolved</Button> : <Button size="xs" variant="ghost" onClick={() => resolve.mutate("open")}>Reopen</Button>}
      </div>
    </li>
  );
}

function CheckRow({ projectId, issueId, check, onSaved }: { projectId: string; issueId: string; check: TroubleshootingIssue["diagnosticChecks"][number] & { how?: string; safety?: string | null }; onSaved: () => void }) {
  const [result, setResult] = useState(check.result ?? "");
  const save = useMutation({ mutationFn: () => api.put(`/projects/${projectId}/troubleshooting/${issueId}/checks/${check.id}`, { result }), onSuccess: onSaved });
  return (
    <li className="rounded-md border border-border-subtle bg-bg-main/50 p-3">
      <div className="font-medium text-text-primary">{check.description}</div>
      {check.how && <p className="mt-1 whitespace-pre-wrap text-text-secondary">{check.how}</p>}
      {check.safety && <p className="mt-1 flex gap-1.5 text-warning"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {check.safety}</p>}
      <form className="mt-2 flex gap-2" onSubmit={(e) => (e.preventDefault(), result.trim() && save.mutate())}>
        <input value={result} onChange={(e) => setResult(e.target.value)} placeholder="What did you find?" aria-label="Check result" className="h-7 flex-1 rounded border border-border-subtle bg-bg-main px-2" />
        <Button size="xs" variant="secondary" type="submit" disabled={!result.trim() || save.isPending}>{check.result ? "Update" : "Save"}</Button>
      </form>
    </li>
  );
}

/** Modules this problem points at. Marking one "suspect" is the user's decision and is saved to hardware/modules.json. */
function SuspectModules({ projectId, ids }: { projectId: string; ids: string[] }) {
  const f = useFileByPath(projectId, MODULES_PATH);
  const save = useSaveFile(projectId);
  if (!ids.length || !f.file.data) return null;
  let model: ModuleModel | null = null;
  try {
    const r = moduleModelSchema.safeParse(JSON.parse(f.file.data.content));
    model = r.success ? r.data : null;
  } catch {
    model = null;
  }
  const mods = (model?.modules ?? []).filter((m) => ids.includes(m.id));
  if (!model || !mods.length) return null;
  const mark = (id: string) =>
    save.mutate({
      fileId: f.file.data!.id,
      baseRevision: f.file.data!.revision,
      message: "Marked a module as suspect from troubleshooting",
      content: `${JSON.stringify({ ...model!, modules: model!.modules.map((m) => (m.id === id ? { ...m, status: "suspect" } : m)) }, null, 2)}\n`,
    });
  return (
    <div className="mt-3" aria-label="Where to look">
      <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-text-muted"><Microscope size={12} /> Where to look on the board</div>
      <ul className="flex flex-wrap gap-1.5">
        {mods.map((m) => (
          <li key={m.id} className="flex items-center gap-1.5 rounded border border-border-subtle px-2 py-1">
            <span>{m.name}</span>
            {m.status === "suspect" ? <Badge tone="warning">suspect</Badge> : <Button size="xs" variant="ghost" disabled={save.isPending} onClick={() => mark(m.id)}>Mark suspect</Button>}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[10px] text-text-muted">A pointer to where to check first, not a finding that the module has failed.</p>
    </div>
  );
}
