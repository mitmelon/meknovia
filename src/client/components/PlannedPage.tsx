import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Construction } from "lucide-react";
import { EmptyState } from "./ui.js";

/** Honest "planned, not yet implemented" state for roadmap areas. */
export function PlannedPage({
  title,
  description,
  phase,
  icon = Construction,
  bullets = [],
  children,
}: {
  title: string;
  description: string;
  phase: string;
  icon?: LucideIcon;
  bullets?: string[];
  children?: ReactNode;
}) {
  return (
    <div className="blueprint h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-6 py-12">
        <h1 className="anim-rise text-xl font-semibold tracking-tight">{title}</h1>
        <p className="anim-rise mt-1 text-sm text-text-secondary">{description}</p>
        <div className="mt-8 rounded-lg border border-border-subtle bg-bg-panel">
          <EmptyState icon={icon} title={`Planned for ${phase}`}>
            Not available yet. There's no sample data dressed up as real content here.
          </EmptyState>
          {bullets.length > 0 && (
            <ul className="stagger space-y-2 border-t border-border-subtle px-6 py-5 text-sm text-text-secondary">
              {bullets.map((b) => (
                <li key={b} className="flex gap-2"><span className="text-accent-primary">▹</span>{b}</li>
              ))}
            </ul>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}
