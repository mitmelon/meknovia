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
    primary: "bg-accent-primary text-on-accent hover:bg-accent-hover font-medium",
    secondary: "bg-bg-elevated text-text-primary hover:bg-border-subtle font-medium",
    ghost: "bg-transparent text-text-secondary hover:text-text-primary hover:bg-bg-elevated",
    danger: "bg-error/10 text-error hover:bg-error/20 font-medium",
  };
  const sizes = { xs: "h-7 px-3 text-xs", sm: "h-8 px-3.5 text-[13px]", md: "h-9 px-4 text-sm", lg: "h-11 px-6 text-[15px]" };
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "focus-ring inline-flex select-none items-center justify-center gap-2 rounded-full transition-colors duration-150 active:scale-[.98] disabled:pointer-events-none disabled:opacity-50",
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
  hideTooltip,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  active?: boolean;
  size?: number;
  /** Suppress the tooltip, e.g. while the button's popover is open. */
  hideTooltip?: boolean;
}) {
  return (
    <Tooltip label={label} shortcut={shortcut} side={side} disabled={hideTooltip}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        className={cn(
          "focus-ring flex h-8 w-8 items-center justify-center rounded-md transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40",
          active ? "bg-bg-elevated text-text-primary" : "text-text-muted hover:bg-bg-elevated hover:text-text-primary",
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
  return <div className={cn("rounded-xl border border-border-subtle/70 bg-bg-panel", className)}>{children}</div>;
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
    neutral: "bg-bg-elevated text-text-secondary",
    accent: "bg-accent-primary/15 text-accent-text",
    success: "bg-success/12 text-success",
    warning: "bg-warning/14 text-warning",
    error: "bg-error/12 text-error",
    info: "bg-information/12 text-information",
  };
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-none", tones[tone], className)}>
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
    accent: "bg-accent-primary text-accent-text",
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
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-bg-elevated text-text-secondary">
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
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
          {Icon && <Icon size={19} className="shrink-0 text-text-secondary" />}
          {title}
        </h2>
        {subtitle && <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-text-secondary">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
