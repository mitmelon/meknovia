import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "../lib/cn.js";
import { Tooltip } from "./Tooltip.js";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "xs" | "sm" | "md" | "lg";
};

/** Primary action button with the MEKNOVIA orange accent. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", className, children, type = "button", ...props },
  ref,
) {
  const variants = {
    primary: "bg-accent-primary text-bg-main hover:bg-accent-secondary font-medium border border-transparent shadow-[0_0_0_1px_rgba(245,158,11,.15)]",
    secondary: "bg-bg-elevated text-text-primary hover:bg-border-subtle border border-border-subtle",
    ghost: "bg-transparent text-text-secondary hover:text-text-primary hover:bg-bg-elevated border border-transparent",
    danger: "bg-error/10 text-error hover:bg-error/20 border border-error/30",
  };
  const sizes = { xs: "h-7 px-2 text-xs", sm: "h-8 px-3 text-xs", md: "h-9 px-4 text-sm", lg: "h-11 px-6 text-base" };
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "focus-ring inline-flex select-none items-center justify-center gap-2 rounded-md transition-all duration-150 active:scale-[.98] disabled:pointer-events-none disabled:opacity-50",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
});

/** Icon-only button. Always has a tooltip and an accessible label. */
export function IconButton({
  icon: Icon,
  label,
  shortcut,
  side,
  active,
  size = 16,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  active?: boolean;
  size?: number;
}) {
  return (
    <Tooltip label={label} shortcut={shortcut} side={side}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        className={cn(
          "focus-ring flex h-8 w-8 items-center justify-center rounded-md transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40",
          active ? "bg-accent-primary/10 text-accent-primary" : "text-text-muted hover:bg-bg-elevated hover:text-text-primary",
          className,
        )}
        {...props}
      >
        <Icon size={size} />
      </button>
    </Tooltip>
  );
}

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-lg border border-border-subtle bg-bg-panel", className)}>{children}</div>;
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "success" | "warning" | "error" | "info";
  className?: string;
}) {
  const tones = {
    neutral: "bg-bg-elevated text-text-secondary border-border-subtle",
    accent: "bg-accent-primary/10 text-accent-primary border-accent-primary/30",
    success: "bg-success/10 text-success border-success/30",
    warning: "bg-warning/10 text-warning border-warning/30",
    error: "bg-error/10 text-error border-error/30",
    info: "bg-information/10 text-information border-information/30",
  };
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-px text-[11px] font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}

/** Small status indicator dot. `live` adds a pulsing ring. */
export function StatusDot({ tone, live, className }: { tone: "success" | "warning" | "error" | "info" | "muted" | "accent"; live?: boolean; className?: string }) {
  const colors = {
    success: "bg-success text-success",
    warning: "bg-warning text-warning",
    error: "bg-error text-error",
    info: "bg-information text-information",
    muted: "bg-text-muted text-text-muted",
    accent: "bg-accent-primary text-accent-primary",
  };
  return <span aria-hidden className={cn("inline-block h-2 w-2 shrink-0 rounded-full", colors[tone], live && "dot-live", className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn("inline-block h-4 w-4 animate-spin rounded-full border-2 border-border-subtle border-t-accent-primary", className)}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton h-4", className)} />;
}

/** Empty / unavailable state with an icon, explanation, and optional action. */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("anim-rise flex flex-col items-center px-6 py-10 text-center", className)}>
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated text-text-muted">
        <Icon size={20} />
      </div>
      <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
      {children && <div className="mt-1 max-w-sm text-xs leading-relaxed text-text-secondary">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Section header used inside editor panels. */
export function PanelHeader({ icon: Icon, title, subtitle, actions }: { icon?: LucideIcon; title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        {Icon && (
          <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle bg-bg-elevated text-accent-primary">
            <Icon size={16} />
          </div>
        )}
        <div>
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-text-secondary">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
