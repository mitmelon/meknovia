import {
  cloneElement,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Kbd } from "./Kbd.js";

type Side = "top" | "bottom" | "left" | "right";

/**
 * Accessible tooltip. Opens on hover (with a short delay) and on keyboard
 * focus; closes on blur, mouse leave, or Escape. The trigger gets
 * aria-describedby so screen readers announce the tip.
 */
export function Tooltip({
  label,
  shortcut,
  side = "bottom",
  disabled = false,
  children,
}: {
  label: ReactNode;
  shortcut?: string;
  side?: Side;
  /** Don't show (e.g. while the control's own popover is open). */
  disabled?: boolean;
  children: ReactElement<Record<string, unknown>>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const show = (delay: number) => {
    if (disabled) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setOpen(false);
  };

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const r = triggerRef.current.getBoundingClientRect();
    const gap = 8;
    const p = {
      top: { x: r.left + r.width / 2, y: r.top - gap },
      bottom: { x: r.left + r.width / 2, y: r.bottom + gap },
      left: { x: r.left - gap, y: r.top + r.height / 2 },
      right: { x: r.right + gap, y: r.top + r.height / 2 },
    }[side];
    setPos(p);
  }, [open, side]);

  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const transform = {
    top: "translate(-50%, -100%)",
    bottom: "translate(-50%, 0)",
    left: "translate(-100%, -50%)",
    right: "translate(0, -50%)",
  }[side];

  const trigger = cloneElement(children, {
    ref: (el: HTMLElement | null) => {
      triggerRef.current = el;
    },
    "aria-describedby": open ? id : undefined,
    onMouseEnter: () => show(350),
    onMouseLeave: hide,
    // Keyboard focus shows the tooltip at once; a mouse click (which also focuses) doesn't bring it back.
    onFocus: (e: FocusEvent) => { if ((e.currentTarget as HTMLElement).matches?.(":focus-visible")) show(0); },
    onBlur: hide,
    onPointerDown: hide,
  });

  return (
    <>
      {trigger}
      {open &&
        !disabled &&
        pos &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            className="anim-pop pointer-events-none fixed z-[100] flex max-w-xs items-center gap-2 rounded-md border border-border-subtle bg-bg-elevated px-2 py-1 text-xs text-text-primary shadow-lg shadow-black/40"
            style={{ left: pos.x, top: pos.y, transform }}
          >
            <span>{label}</span>
            {shortcut && <Kbd>{shortcut}</Kbd>}
          </div>,
          document.body,
        )}
    </>
  );
}
