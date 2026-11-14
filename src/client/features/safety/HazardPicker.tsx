import { Check } from "lucide-react";
import { DECLARABLE_HAZARDS, SAFETY_HAZARD_LABELS, type SafetyHazard } from "@meknovia/shared";
import { cn } from "../../lib/cn.js";

type Declared = Exclude<SafetyHazard, "none">;

/**
 * Pick the hazards a project involves. Declared hazards get warnings, need an
 * acknowledgement before dangerous build steps and before publishing, and stay
 * on anything shared. Leaving it empty means "none that I know of".
 */
export function HazardPicker({ value, onChange }: { value: Declared[]; onChange: (v: Declared[]) => void }) {
  return (
    <fieldset>
      <legend className="sr-only">Hazards this project involves</legend>
      <div className="flex flex-wrap gap-2">
        {DECLARABLE_HAZARDS.map((h) => {
          const on = value.includes(h);
          return (
            <button
              key={h}
              type="button"
              aria-pressed={on}
              title={SAFETY_HAZARD_LABELS[h].hint}
              onClick={() => onChange(on ? value.filter((x) => x !== h) : [...value, h])}
              className={cn(
                "focus-ring flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors",
                on ? "border-warning bg-warning/10 text-warning" : "border-border-subtle text-text-secondary hover:border-text-muted",
              )}
            >
              {on && <Check size={12} />} {SAFETY_HAZARD_LABELS[h].label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
