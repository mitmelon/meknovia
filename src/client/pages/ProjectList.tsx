import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownUp, FolderKanban, Plus, Search } from "lucide-react";
import { PROJECT_STATUS_LABELS, PROJECT_TYPE_LABELS, type Project } from "@meknovia/shared";
import { api } from "../lib/api.js";
import { timeAgo } from "../lib/format.js";
import { Badge, Button, EmptyState, Skeleton } from "../components/ui.js";
import { TypeIcon } from "./Dashboard.js";
import { ImportButton } from "../features/review/ImportButton.js";

type Sort = "updated" | "title" | "status";

export function ProjectList() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("updated");
  const { data, isLoading } = useQuery({
    queryKey: ["projects", search],
    queryFn: () => api.get<{ items: Project[]; total: number }>(`/projects?limit=100${search ? `&search=${encodeURIComponent(search)}` : ""}`),
    placeholderData: (prev) => prev,
  });

  const projects = useMemo(() => {
    const list = [...(data?.items ?? [])];
    if (sort === "title") list.sort((a, b) => a.title.localeCompare(b.title));
    if (sort === "status") list.sort((a, b) => a.status.localeCompare(b.status));
    return list;
  }, [data, sort]);

  return (
    <div className="blueprint h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-6 py-8">
        <div className="anim-rise mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Projects</h1>
            <p className="text-sm text-text-secondary">{data?.total ?? 0} total · private unless you publish them</p>
          </div>
          <div className="flex items-center gap-2">
            <ImportButton />
            <Link to="/app/projects/new"><Button size="sm"><Plus size={14} /> New project</Button></Link>
          </div>
        </div>

        <div className="mb-4 flex gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title or description…" aria-label="Search projects" className="input pl-9" />
          </div>
          <label className="flex items-center gap-2 rounded-md border border-border-subtle bg-bg-main px-2 text-xs text-text-secondary">
            <ArrowDownUp size={13} />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort" className="h-10 bg-transparent focus:outline-none">
              <option value="updated">Recently updated</option>
              <option value="title">Name</option>
              <option value="status">Status</option>
            </select>
          </label>
        </div>

        <div className="overflow-hidden rounded-lg border border-border-subtle bg-bg-panel">
          {isLoading ? (
            <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : projects.length === 0 ? (
            <EmptyState icon={FolderKanban} title={search ? "No projects match" : "No projects yet"} action={!search && <Link to="/app/projects/new"><Button size="sm"><Plus size={14} /> Create one</Button></Link>} />
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-border-subtle text-left text-[11px] text-text-muted">
                <tr>
                  <th className="px-4 py-2 font-semibold">Project</th>
                  <th className="hidden px-4 py-2 font-semibold md:table-cell">Type</th>
                  <th className="px-4 py-2 font-semibold">Status</th>
                  <th className="hidden px-4 py-2 text-right font-semibold sm:table-cell">Updated</th>
                </tr>
              </thead>
              <tbody className="stagger divide-y divide-border-subtle">
                {projects.map((p) => (
                  <tr
                    key={p.id}
                    tabIndex={0}
                    onClick={() => navigate(`/app/projects/${p.id}`)}
                    onKeyDown={(e) => e.key === "Enter" && navigate(`/app/projects/${p.id}`)}
                    className="focus-ring cursor-pointer transition-colors hover:bg-bg-elevated/60"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <TypeIcon type={p.type} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{p.title}</div>
                          <div className="truncate text-xs text-text-muted">Version {p.currentRevision}</div>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 text-xs text-text-secondary md:table-cell">{PROJECT_TYPE_LABELS[p.type]}</td>
                    <td className="px-4 py-3"><Badge tone="info">{PROJECT_STATUS_LABELS[p.status]}</Badge></td>
                    <td className="hidden px-4 py-3 text-right text-xs text-text-muted sm:table-cell">{timeAgo(p.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
