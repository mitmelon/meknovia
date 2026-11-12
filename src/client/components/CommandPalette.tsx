import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { useCommands, type Command } from "../state/commands.js";
import { cn } from "../lib/cn.js";
import { Kbd } from "./Kbd.js";

function score(cmd: Command, q: string): number {
  if (!q) return 1;
  const hay = `${cmd.title} ${cmd.group} ${cmd.keywords ?? ""}`.toLowerCase();
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.every((t) => hay.includes(t))) return 0;
  return cmd.title.toLowerCase().startsWith(terms[0]!) ? 2 : 1;
}

/** Ctrl/Cmd+K command palette. Fully keyboard driven. */
export function CommandPalette() {
  const { open, setOpen, sources } = useCommands();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    const all = Object.values(sources).flat();
    return all
      .map((c) => ({ c, s: score(c, q) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((r) => r.c);
  }, [sources, q]);

  useEffect(() => {
    if (open) {
      setQ("");
      setIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);
  useEffect(() => setIndex(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  if (!open) return null;

  const run = (c?: Command) => {
    if (!c) return;
    setOpen(false);
    c.run();
  };

  let lastGroup = "";
  return (
    <div className="anim-fade fixed inset-0 z-[90] flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="anim-pop w-full max-w-xl overflow-hidden rounded-xl border border-border-subtle bg-bg-panel shadow-2xl shadow-black/60"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-border-subtle px-4">
          <Search size={16} className="text-text-muted" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") (e.preventDefault(), setIndex((i) => Math.min(results.length - 1, i + 1)));
              else if (e.key === "ArrowUp") (e.preventDefault(), setIndex((i) => Math.max(0, i - 1)));
              else if (e.key === "Enter") (e.preventDefault(), run(results[index]));
              else if (e.key === "Escape") setOpen(false);
            }}
            placeholder="Type a command or search…"
            aria-label="Search commands"
            aria-controls="command-list"
            aria-activedescendant={results[index] ? `cmd-${results[index]!.id}` : undefined}
            className="h-12 flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
          />
          <Kbd>Esc</Kbd>
        </div>
        <ul id="command-list" ref={listRef} role="listbox" className="max-h-[50vh] overflow-y-auto py-2">
          {results.length === 0 && <li className="px-4 py-6 text-center text-sm text-text-muted">No matching commands</li>}
          {results.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            const Icon = c.icon;
            return (
              <li key={c.id}>
                {header && <div className="px-4 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-text-muted">{header}</div>}
                <div
                  id={`cmd-${c.id}`}
                  role="option"
                  aria-selected={i === index}
                  data-index={i}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => run(c)}
                  className={cn(
                    "mx-2 flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                    i === index ? "bg-accent-primary/10 text-text-primary" : "text-text-secondary",
                  )}
                >
                  {Icon && <Icon size={15} className={i === index ? "text-accent-primary" : "text-text-muted"} />}
                  <span className="flex-1">{c.title}</span>
                  {c.shortcut && <Kbd>{c.shortcut}</Kbd>}
                  {i === index && <CornerDownLeft size={13} className="text-text-muted" />}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
