import { VERIFICATION_LABELS, LICENSES, type LicenseId, type VerificationLevel } from "@meknovia/shared";
import { Badge } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";

const TONE: Record<VerificationLevel, "neutral" | "info" | "accent" | "success"> = { proposed: "neutral", simulated: "info", built: "accent", tested: "accent", reproduced: "success" };

/** The evidence level, always with what it does and doesn't mean on hover. */
export function LevelBadge({ level }: { level: VerificationLevel }) {
  const v = VERIFICATION_LABELS[level];
  return (
    <Tooltip label={v.meaning}>
      <span tabIndex={0} className="focus-ring rounded"><Badge tone={TONE[level]}>{v.label}</Badge></span>
    </Tooltip>
  );
}

export function LicenseLink({ id }: { id: string }) {
  const l = LICENSES[id as LicenseId];
  if (!l) return <span>{id}</span>;
  return <span title={l.hint}>{l.label}</span>;
}
