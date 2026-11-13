import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "../../lib/cn.js";
import { ApiError } from "../../lib/api.js";

/** Settings building blocks: a titled page, grouped lists, and rows (label left, control right). */

export function Page({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="anim-fade">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {intro && <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-text-secondary">{intro}</p>}
      <div className="mt-8 space-y-8">{children}</div>
    </div>
  );
}

export function Group({ title, footer, children, className }: { title?: string; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      {title && <h2 className="mb-2 px-1 text-[13px] font-medium text-text-secondary">{title}</h2>}
      <div className="divide-y divide-border-subtle/70 overflow-hidden rounded-xl border border-border-subtle/70 bg-bg-panel">{children}</div>
      {footer && <p className="mt-2 px-1 text-xs leading-relaxed text-text-muted">{footer}</p>}
    </section>
  );
}

export function Row({ label, hint, children, stack }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; stack?: boolean }) {
  return (
    <div className={cn("flex gap-4 px-4 py-3", stack ? "flex-col" : "items-center justify-between")}>
      <div className="min-w-0">
        <div className="text-sm">{label}</div>
        {hint && <div className="mt-0.5 text-xs leading-snug text-text-muted">{hint}</div>}
      </div>
      {children != null && <div className={cn("shrink-0", stack && "w-full")}>{children}</div>}
    </div>
  );
}

/** A switch (role=switch, keyboard operable). */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange(v: boolean): void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("focus-ring relative h-6 w-10 rounded-full transition-colors", checked ? "bg-accent-primary" : "bg-bg-elevated")}
    >
      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left]", checked ? "left-[1.125rem]" : "left-0.5")} />
    </button>
  );
}

/** Error or success line for a form. */
export function Note({ error, ok }: { error?: unknown; ok?: string | null }) {
  const m = error instanceof ApiError ? error.message : error ? "Something went wrong" : null;
  if (m) return <p role="alert" className="text-xs text-error">{m}</p>;
  if (ok) return <p role="status" className="flex items-center gap-1 text-xs text-success"><Check size={12} /> {ok}</p>;
  return null;
}
