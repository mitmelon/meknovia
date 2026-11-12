import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Check,
  CircleDashed,
  Eraser,
  FlaskConical,
  Hammer,
  ListTree,
  Loader2,
  ScrollText,
  Stethoscope,
  Terminal,
  Usb,
  X,
} from "lucide-react";
import { cn } from "../../lib/cn.js";
import { timeAgo } from "../../lib/format.js";
import { useSerial } from "../../state/serial.js";
import { useWorkspace, type BottomTab } from "../../state/workspace.js";
import { useAssistantDraft } from "../../state/assistant-draft.js";
import { EmptyState, IconButton, StatusDot } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";
import type { TaskRow } from "../../hooks/useTaskStream.js";
import { useTimeline } from "./useProjectData.js";
import { MOD } from "../../lib/format.js";

const TABS: { id: BottomTab; label: string; icon: typeof Usb; planned?: string }[] = [
  { id: "serial", label: "Serial monitor", icon: Usb },
  { id: "activity", label: "AI activity", icon: Activity },
  { id: "logs", label: "Logs", icon: ScrollText },
  { id: "terminal", label: "Terminal", icon: Terminal, planned: "Needs the sandboxed execution service (Phase 3)." },
  { id: "build", label: "Build output", icon: Hammer, planned: "Firmware compilation arrives in Phase 3." },
  { id: "tests", label: "Tests", icon: FlaskConical, planned: "Test records arrive in Phase 3." },
  { id: "diagnostics", label: "Diagnostics", icon: Stethoscope, planned: "Troubleshooting arrives in Phase 3." },
];

export function BottomPanel({ projectId, tasks }: { projectId: string; tasks: TaskRow[] }) {
  const { bottomTab, set } = useWorkspace();
  const tab = TABS.find((t) => t.id === bottomTab) ?? TABS[0]!;
  const running = tasks.filter((t) => t.status === "pending" || t.status === "active").length;
  const serialLive = useSerial((s) => s.status === "connected");

  return (
    <section className="flex h-full flex-col border-t border-border-subtle bg-bg-sidebar" aria-label="Bottom panel">
      <div role="tablist" className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto px-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const isActive = t.id === tab.id;
          return (
            <MaybeTooltip key={t.id} label={t.planned}>
              <button
                role="tab"
                aria-selected={isActive}
                onClick={() => set({ bottomTab: t.id })}
                className={cn(
                  "focus-ring relative flex h-7 items-center gap-1.5 whitespace-nowrap rounded px-2 text-[11px] uppercase tracking-wide transition-colors",
                  isActive ? "text-text-primary" : "text-text-muted hover:text-text-secondary",
                  t.planned && !isActive && "opacity-60",
                )}
              >
                <Icon size={12} />
                {t.label}
                {t.id === "activity" && running > 0 && <span className="rounded bg-accent-primary px-1 font-mono text-[9px] text-bg-main">{running}</span>}
                {t.id === "serial" && serialLive && <StatusDot tone="success" live />}
                {isActive && <span className="absolute inset-x-1 -bottom-0.5 h-px bg-accent-primary" />}
              </button>
            </MaybeTooltip>
          );
        })}
        <div className="flex-1" />
        <IconButton icon={X} label="Close panel" shortcut={`${MOD}+J`} onClick={() => set({ bottomOpen: false })} className="h-6 w-6" size={13} />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {tab.planned ? (
          <EmptyState icon={tab.icon} title={`${tab.label}: not available yet`} className="py-6">{tab.planned}</EmptyState>
        ) : tab.id === "serial" ? (
          <SerialMonitor />
        ) : tab.id === "activity" ? (
          <ActivityList tasks={tasks} />
        ) : (
          <Logs projectId={projectId} />
        )}
      </div>
    </section>
  );
}

/** Tooltip only when it adds information beyond the visible label. */
function MaybeTooltip({ label, children }: { label?: string; children: React.ReactElement<Record<string, unknown>> }) {
  return label ? <Tooltip label={label} side="top">{children}</Tooltip> : children;
}

function SerialMonitor() {
  const serial = useSerial();
  const handoff = useAssistantDraft((s) => s.handoff);
  const set = useWorkspace((s) => s.set);
  const [input, setInput] = useState("");
  const [ending, setEnding] = useState<"\n" | "\r\n" | "">("\n");
  const [stamps, setStamps] = useState(false);
  const [follow, setFollow] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [serial.lines, follow]);

  if (serial.status === "unsupported") {
    return <EmptyState icon={Usb} title="Web Serial isn't supported here" className="py-6">Use Chrome, Edge or Brave on desktop to connect hardware.</EmptyState>;
  }

  return (
    <div className="flex h-full flex-col">
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
        }}
        className="min-h-0 flex-1 overflow-y-auto bg-bg-main px-3 py-2 font-mono text-[12px] leading-5"
        role="log"
        aria-live="polite"
      >
        {serial.lines.length === 0 ? (
          <div className="text-text-muted">
            {serial.status === "connected" ? <span className="caret">Waiting for data </span> : "Not connected. Open Hardware → Connect device."}
          </div>
        ) : (
          serial.lines.map((l, i) => (
            <div key={i} className={cn("whitespace-pre-wrap break-all", l.dir === "tx" ? "text-information" : l.dir === "sys" ? "italic text-text-muted" : "text-text-primary")}>
              {stamps && <span className="mr-2 text-text-muted">{new Date(l.t).toLocaleTimeString()}</span>}
              {l.dir === "tx" && "› "}
              {l.text}
            </div>
          ))
        )}
      </div>
      <form
        className="flex shrink-0 items-center gap-1 border-t border-border-subtle bg-bg-sidebar px-2 py-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!input) return;
          void serial.send(input, ending);
          setInput("");
        }}
      >
        <span className="font-mono text-xs text-accent-primary">›</span>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={serial.status !== "connected"}
          placeholder={serial.status === "connected" ? "Send to device…" : "Connect a device to send"}
          aria-label="Send to device"
          className="h-7 min-w-0 flex-1 bg-transparent font-mono text-xs placeholder:text-text-muted focus:outline-none disabled:opacity-50"
        />
        <select value={JSON.stringify(ending)} onChange={(e) => setEnding(JSON.parse(e.target.value))} aria-label="Line ending" className="h-6 rounded border border-border-subtle bg-bg-main px-1 font-mono text-[10px]">
          <option value={JSON.stringify("\n")}>LF</option>
          <option value={JSON.stringify("\r\n")}>CRLF</option>
          <option value={JSON.stringify("")}>none</option>
        </select>
        <IconButton icon={ListTree} label={stamps ? "Hide timestamps" : "Show timestamps"} active={stamps} onClick={() => setStamps((v) => !v)} className="h-6 w-6" size={13} />
        <IconButton
          icon={Bot}
          label="Ask the assistant about this output"
          disabled={!serial.lines.length}
          onClick={() => {
            set({ assistantOpen: true });
            handoff({ text: "Here's what my board is printing. What does it mean, and is anything wrong?", includeSerial: true });
          }}
          className="h-6 w-6"
          size={13}
        />
        <IconButton icon={Eraser} label="Clear output" onClick={serial.clear} className="h-6 w-6" size={13} />
      </form>
    </div>
  );
}

function ActivityList({ tasks }: { tasks: TaskRow[] }) {
  if (!tasks.length) return <EmptyState icon={Activity} title="No background tasks yet" className="py-6">Research, image renders and assistant requests are listed here with their real status.</EmptyState>;
  return (
    <ul className="h-full divide-y divide-border-subtle overflow-y-auto font-mono text-[11.5px]">
      {tasks.map((t) => {
        const live = t.status === "pending" || t.status === "active";
        return (
          <li key={t.id} className="flex items-center gap-3 px-3 py-1.5">
            {t.status === "completed" ? <Check size={13} className="text-success" /> : t.status === "failed" ? <X size={13} className="text-error" /> : live ? <Loader2 size={13} className="animate-spin text-accent-primary" /> : <CircleDashed size={13} className="text-text-muted" />}
            <span className="w-32 shrink-0 text-text-secondary">{t.taskType}</span>
            <span className={cn("min-w-0 flex-1 truncate", t.status === "failed" ? "text-error" : "text-text-muted")} title={t.error ?? t.message ?? ""}>
              {t.status === "failed" ? t.error : t.message}
            </span>
            {live && (
              <span className="h-1 w-24 overflow-hidden rounded-full bg-bg-elevated">
                <span className="block h-full bg-accent-primary transition-[width] duration-500" style={{ width: `${Math.max(4, t.progress)}%` }} />
              </span>
            )}
            {t.retries > 0 && <span className="text-warning">retry {t.retries}</span>}
            <span className="w-16 shrink-0 text-right text-text-muted">{timeAgo(t.createdAt)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Logs({ projectId }: { projectId: string }) {
  const { data } = useTimeline(projectId);
  return (
    <ul className="h-full overflow-y-auto bg-bg-main px-3 py-2 font-mono text-[11.5px] leading-5">
      {(data?.events ?? []).map((e) => (
        <li key={e.id} className="flex gap-3">
          <span className="shrink-0 text-text-muted">{new Date(e.createdAt).toLocaleString()}</span>
          <span className="shrink-0 text-accent-primary">{e.type}</span>
          <span className="text-text-secondary">{e.message}</span>
        </li>
      ))}
    </ul>
  );
}
