import type { ReactNode } from "react";

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-border-subtle bg-bg-main px-1.5 py-px font-mono text-[10px] leading-4 text-text-secondary">
      {children}
    </kbd>
  );
}
