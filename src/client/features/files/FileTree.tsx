import { useMemo, useState } from "react";
import {
  Box,
  ChevronDown,
  ChevronRight,
  CircuitBoard,
  Cpu,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  Receipt,
  Settings2,
} from "lucide-react";
import type { ProjectFileEntry } from "@meknovia/shared";
import { cn } from "../../lib/cn.js";
import { useWorkspace, fileTab } from "../../state/workspace.js";
import { IconButton } from "../../components/ui.js";
import { FileStatus } from "./FileStatus.js";
import { useCreateFile } from "./useFiles.js";

interface Node {
  name: string;
  path: string;
  file?: ProjectFileEntry;
  children: Map<string, Node>;
}

function build(entries: ProjectFileEntry[]): Node {
  const root: Node = { name: "", path: "", children: new Map() };
  for (const f of entries) {
    const parts = f.path.split("/");
    let cur = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      if (!cur.children.has(part)) cur.children.set(part, { name: part, path, children: new Map() });
      cur = cur.children.get(part)!;
      if (i === parts.length - 1) cur.file = f;
    });
  }
  return root;
}

export function iconForFile(path: string) {
  if (path === "bom/price-list.json") return { icon: Receipt, cls: "text-success" };
  if (path === "hardware/circuit.json") return { icon: CircuitBoard, cls: "text-information" };
  if (path === "cad/assembly.json") return { icon: Box, cls: "text-accent-secondary" };
  if (path === "firmware/build.json") return { icon: Settings2, cls: "text-text-secondary" };
  if (/\.(ino|cpp|c|h|hpp)$/.test(path)) return { icon: Cpu, cls: "text-accent-primary" };
  if (path.endsWith(".json")) return { icon: FileJson, cls: "text-warning" };
  if (path.endsWith(".md")) return { icon: FileText, cls: "text-information" };
  return { icon: FileCode2, cls: "text-text-muted" };
}

/** VS Code-style tree of the project's files with status dots. */
export function FileTree({ projectId, entries, activeFileId, onOpen }: { projectId: string; entries: ProjectFileEntry[]; activeFileId: string | null; onOpen?: () => void }) {
  const open = useWorkspace((s) => s.open);
  const tree = useMemo(() => build(entries), [entries]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState(false);
  const [newPath, setNewPath] = useState("");
  const create = useCreateFile(projectId);

  const render = (node: Node, depth: number): React.ReactNode[] =>
    [...node.children.values()]
      .sort((a, b) => Number(!!a.file) - Number(!!b.file) || a.name.localeCompare(b.name))
      .map((n) => {
        const pad = { paddingLeft: `${0.75 + depth * 0.8}rem` };
        if (n.file) {
          const { icon: Icon, cls } = iconForFile(n.file.path);
          const isActive = n.file.id === activeFileId;
          return (
            <li key={n.path} role="treeitem" aria-selected={isActive}>
              <button
                type="button"
                onClick={() => {
                  open(projectId, fileTab(n.file!.id));
                  onOpen?.();
                }}
                style={pad}
                title={n.file.path}
                className={cn(
                  "focus-ring flex h-6 w-full items-center gap-1.5 pr-2 text-left text-[12.5px] transition-colors",
                  isActive ? "bg-accent-primary/10 text-text-primary" : "text-text-secondary hover:bg-bg-elevated hover:text-text-primary",
                )}
              >
                <span className="w-3" />
                <Icon size={13} className={cn("shrink-0", cls)} />
                <span className="min-w-0 flex-1 truncate">{n.name}</span>
                <FileStatus verification={n.file.verification} compact />
              </button>
            </li>
          );
        }
        const isOpen = !collapsed[n.path];
        return (
          <li key={n.path} role="treeitem" aria-expanded={isOpen}>
            <button
              type="button"
              style={pad}
              onClick={() => setCollapsed((c) => ({ ...c, [n.path]: isOpen }))}
              className="focus-ring flex h-6 w-full items-center gap-1.5 pr-2 text-left text-[12.5px] text-text-secondary hover:bg-bg-elevated"
            >
              {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              {isOpen ? <FolderOpen size={13} className="text-accent-primary/80" /> : <Folder size={13} className="text-accent-primary/80" />}
              <span className="truncate">{n.name}</span>
            </button>
            {isOpen && <ul role="group">{render(n, depth + 1)}</ul>}
          </li>
        );
      });

  return (
    <div>
      <div className="group flex h-7 items-center justify-between px-3">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-text-muted">Project files</span>
        <IconButton icon={Plus} label="New file" onClick={() => setCreating((v) => !v)} className="h-5 w-5" size={12} />
      </div>
      {creating && (
        <form
          className="anim-fade px-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newPath.trim()) return;
            create.mutate(
              { path: newPath.trim(), content: "" },
              {
                onSuccess: (f) => {
                  setCreating(false);
                  setNewPath("");
                  open(projectId, fileTab(f.id));
                },
              },
            );
          }}
        >
          <input
            autoFocus
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setCreating(false)}
            placeholder="firmware/main/pins.h"
            aria-label="New file path"
            className="h-6 w-full rounded border border-accent-primary/50 bg-bg-main px-2 font-mono text-[11px] focus:outline-none"
          />
          {create.isError && <p className="mt-1 text-[10px] text-error">{(create.error as Error).message}</p>}
        </form>
      )}
      {entries.length === 0 ? (
        <p className="px-3 pb-2 text-[11px] leading-relaxed text-text-muted">No files yet. Use <span className="text-text-secondary">Generate project files</span> or create one.</p>
      ) : (
        <ul role="tree" aria-label="Project files">{render(tree, 0)}</ul>
      )}
    </div>
  );
}
