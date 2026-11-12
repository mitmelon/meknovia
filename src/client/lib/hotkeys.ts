import { useEffect, useRef } from "react";

/**
 * Global keyboard shortcuts. Keys look like "mod+k", "mod+shift+p", "mod+j";
 * "mod" is Cmd on macOS and Ctrl elsewhere. Handlers receive the event and
 * the default browser action is prevented when a binding matches.
 */
export function useHotkeys(bindings: Record<string, (e: KeyboardEvent) => void>, enabled = true) {
  const ref = useRef(bindings);
  ref.current = bindings;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const combo = [mod && "mod", e.shiftKey && "shift", e.altKey && "alt", e.key.toLowerCase()]
        .filter(Boolean)
        .join("+");
      const handler = ref.current[combo];
      if (handler) {
        e.preventDefault();
        handler(e);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
