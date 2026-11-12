import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy, Save } from "lucide-react";

/**
 * Small Markdown renderer for assistant replies. It builds React elements
 * (never innerHTML), so model output can't inject markup. Supports fenced
 * code, headings, lists, paragraphs, **bold**, *italic*, `code`, and links
 * (http/https only).
 */
export function Markdown({ text, onSaveFile }: { text: string; onSaveFile?: (path: string, content: string) => void }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const fence = line.match(/^```\s*([\w+#.-]*)\s*$/);
    if (fence) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i]!)) code.push(lines[i++]!);
      i++;
      blocks.push(<CodeBlock key={key++} lang={fence[1] ?? ""} code={code.join("\n")} onSaveFile={onSaveFile} />);
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      blocks.push(<h3 key={key++}>{inline(h[2]!)}</h3>);
      i++;
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*([-*]|\d+\.)\s+/, ""));
        i++;
      }
      const List = ordered ? "ol" : "ul";
      blocks.push(<List key={key++}>{items.map((it, j) => <li key={j}>{inline(it)}</li>)}</List>);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(```|#{1,3}\s|\s*([-*]|\d+\.)\s)/.test(lines[i]!)) {
      para.push(lines[i++]!);
    }
    blocks.push(<p key={key++}>{inline(para.join(" "))}</p>);
  }
  return <div className="prose-mk">{blocks}</div>;
}

function inline(text: string): ReactNode {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("`")) out.push(<code key={k++}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("**")) out.push(<strong key={k++}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("*")) out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    else {
      const label = t.slice(1, t.indexOf("]"));
      out.push(<a key={k++} href={m[2]} target="_blank" rel="noreferrer noopener">{label}</a>);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <Fragment>{out}</Fragment>;
}

/**
 * The assistant marks a proposed project file with a first line like
 * `// file: firmware/main/main.ino` (or `# file:` for Python/YAML).
 * Returns the path and the content without that marker line.
 */
export function parseFileProposal(code: string): { path: string; content: string } | null {
  const first = code.split("\n", 1)[0] ?? "";
  const m = first.match(/^\s*(?:\/\/|#|<!--)\s*file:\s*([A-Za-z0-9._\-/]+)\s*(?:-->)?\s*$/);
  if (!m || m[1]!.includes("..") || m[1]!.startsWith("/")) return null;
  return { path: m[1]!, content: code.slice(first.length + 1) };
}

function CodeBlock({ lang, code, onSaveFile }: { lang: string; code: string; onSaveFile?: (path: string, content: string) => void }) {
  const [copied, setCopied] = useState(false);
  const proposal = onSaveFile ? parseFileProposal(code) : null;
  return (
    <div className="my-2 overflow-hidden rounded-md border border-border-subtle bg-bg-main">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-2 py-1">
        <span className="truncate font-mono text-[10px] uppercase tracking-wide text-text-muted">{proposal ? proposal.path : lang || "code"}</span>
        <div className="flex shrink-0 items-center gap-1">
          {proposal && (
            <button
              type="button"
              onClick={() => onSaveFile!(proposal.path, proposal.content)}
              className="focus-ring flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-accent-primary hover:bg-bg-elevated"
              aria-label={`Save to ${proposal.path}`}
            >
              <Save size={11} /> Save to file
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(code);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="focus-ring flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-text-secondary hover:bg-bg-elevated hover:text-text-primary"
            aria-label="Copy code"
          >
            {copied ? <Check size={11} className="text-success" /> : <Copy size={11} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-5 text-text-primary"><code>{code}</code></pre>
    </div>
  );
}
