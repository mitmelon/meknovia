import type { FileOrigin, FileVerification } from "@meknovia/shared";
import { Badge } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";

const VERIFY: Record<FileVerification, { label: string; tone: "neutral" | "accent" | "success" | "info" | "warning"; tip: string }> = {
  draft: { label: "draft", tone: "neutral", tip: "Edited; not compiled or checked since" },
  generated: { label: "AI-generated", tone: "accent", tip: "Written by the AI agent. Not compiled, simulated or checked yet." },
  compiled: { label: "compiled", tone: "info", tip: "Built successfully with the real toolchain. Not tested on hardware." },
  simulated: { label: "simulated", tone: "info", tip: "Ran in the emulator. Not tested on hardware." },
  user_verified: { label: "verified", tone: "success", tip: "You confirmed it works on real hardware." },
};

export function FileStatus({ verification, origin, compact }: { verification: FileVerification; origin?: FileOrigin; compact?: boolean }) {
  const v = VERIFY[verification];
  if (compact) {
    const dot = { neutral: "bg-text-muted", accent: "bg-accent-primary", info: "bg-information", success: "bg-success", warning: "bg-warning" }[v.tone];
    return (
      <Tooltip label={`${v.label}: ${v.tip}`} side="right">
        <span tabIndex={0} aria-label={v.label} className={`focus-ring inline-block h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
      </Tooltip>
    );
  }
  return (
    <span className="flex items-center gap-1.5">
      <Tooltip label={v.tip}><span tabIndex={0}><Badge tone={v.tone}>{v.label}</Badge></span></Tooltip>
      {origin === "template" && <Badge>template</Badge>}
      {origin === "forked" && <Badge>forked</Badge>}
      {origin === "imported" && <Badge>imported</Badge>}
    </span>
  );
}
