import { useRef, useState } from "react";

/**
 * Drag handle for resizable panels. Keyboard accessible: focus it and use
 * the arrow keys (Shift for bigger steps).
 *
 * `edge` says which side of the panel the handle sits on, so dragging toward
 * the panel shrinks it and away grows it.
 */
export function Resizer({
  axis,
  value,
  min,
  max,
  edge,
  onChange,
  label,
}: {
  axis: "x" | "y";
  value: number;
  min: number;
  max: number;
  edge: "start" | "end";
  onChange: (v: number) => void;
  label: string;
}) {
  const [active, setActive] = useState(false);
  const start = useRef({ pos: 0, value: 0 });
  const clamp = (v: number) => Math.round(Math.min(max, Math.max(min, v)));
  const sign = edge === "end" ? 1 : -1;

  return (
    <div
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-active={active}
      className={`resizer focus-ring ${axis === "x" ? "col" : "row"}`}
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        start.current = { pos: axis === "x" ? e.clientX : e.clientY, value };
        setActive(true);
      }}
      onPointerMove={(e) => {
        if (!active) return;
        const delta = (axis === "x" ? e.clientX : e.clientY) - start.current.pos;
        onChange(clamp(start.current.value + sign * delta));
      }}
      onPointerUp={() => setActive(false)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 48 : 12;
        const grow = axis === "x" ? ["ArrowRight", "ArrowLeft"] : ["ArrowDown", "ArrowUp"];
        if (e.key === grow[0]) onChange(clamp(value + sign * step));
        else if (e.key === grow[1]) onChange(clamp(value - sign * step));
        else return;
        e.preventDefault();
      }}
    />
  );
}
