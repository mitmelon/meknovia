import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Search, TriangleAlert } from "lucide-react";
import type { AlternativesResult, PriceListItem, SwapResult } from "@meknovia/shared";
import { api, ApiError } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { Badge, Button, Spinner } from "../../components/ui.js";

const money = (n: number, c: string) => {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: c, maximumFractionDigits: n < 1 ? 4 : 2 }).format(n);
  } catch {
    return `${n.toFixed(2)} ${c}`;
  }
};

/**
 * Real supplier listings that could replace a part. Swapping saves the parts
 * list and asks the agent to re-plan the build around the new part (when an AI
 * provider exists). The circuit and firmware are not edited for you.
 */
export function Alternatives({ projectId, fileId, item, onDone }: { projectId: string; fileId: string; item: PriceListItem; onDone: () => void }) {
  const qc = useQueryClient();
  const [query, setQuery] = useState(item.specs || item.name);
  const [result, setResult] = useState<SwapResult | null>(null);
  const base = `/projects/${projectId}/bom/${encodeURIComponent(item.id)}`;
  const find = useMutation({ mutationFn: () => api.post<AlternativesResult>(`${base}/alternatives`, { query: query.trim() }) });
  const swap = useMutation({
    mutationFn: (sku: string) => api.post<SwapResult>(`${base}/swap`, { sku }),
    onSuccess: (r) => {
      setResult(r);
      for (const key of [["file", projectId, fileId], ["files", projectId], ["build", projectId], ["tasks", projectId], ["project", projectId], ["buildability", projectId]]) qc.invalidateQueries({ queryKey: key });
    },
  });
  const err = (find.error ?? swap.error) as ApiError | null;

  if (result) {
    return (
      <div className="anim-fade space-y-2 text-xs" role="status">
        <div className="font-medium text-text-primary">Swapped to {result.swapped.to}{result.swapped.from ? ` (was ${result.swapped.from})` : ""}.</div>
        <p className="flex items-start gap-1.5 text-warning"><TriangleAlert size={13} className="mt-px shrink-0" /> {result.warning}</p>
        <p className="text-text-muted">{result.replanTaskId ? "The build plan is being updated around the new part. Follow it in Activity." : `The build plan was not updated: ${result.replanSkipped}`}</p>
        <Button size="xs" variant="ghost" onClick={onDone}>Close</Button>
      </div>
    );
  }
  return (
    <div className="anim-fade space-y-3">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (query.trim().length >= 2) find.mutate(); }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label={`Search words for alternatives to ${item.name}`} maxLength={120} className="h-7 w-80 rounded border border-border-subtle bg-bg-main px-2" />
        <Button size="xs" type="submit" disabled={find.isPending || query.trim().length < 2}>{find.isPending ? <Spinner /> : <Search size={12} />} Find alternatives</Button>
        <Button size="xs" type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </form>
      {err && <p role="alert" className="text-xs text-warning">{err.message}</p>}
      {find.data && (
        <div className="space-y-2">
          <p className="text-[11px] text-text-muted">{find.data.note}</p>
          {find.data.alternatives.length > 0 && (
            <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
              {find.data.alternatives.map((a) => (
                <li key={a.sku ?? a.mpn} className="flex flex-wrap items-center gap-3 px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{a.manufacturer} <span className="font-mono">{a.mpn ?? a.sku}</span></div>
                    <div className="truncate text-[11px] text-text-muted">{a.description}</div>
                  </div>
                  <div className="text-right font-mono">
                    {a.unitPrice != null ? money(a.unitPrice, a.currency) : "?"}
                    {a.priceDelta != null && a.priceDelta !== 0 && (
                      <div className={cn("text-[10px]", a.priceDelta < 0 ? "text-success" : "text-text-muted")}>{a.priceDelta < 0 ? "−" : "+"}{money(Math.abs(a.priceDelta), a.currency)} each</div>
                    )}
                  </div>
                  <div className="w-24 text-[11px] text-text-muted">{a.stock?.toLocaleString()} in stock</div>
                  <Badge tone="success">supplier listing</Badge>
                  {a.url && <a href={a.url} target="_blank" rel="noreferrer noopener" aria-label={`Open ${a.mpn ?? a.sku} on ${a.supplier}`} className="text-information"><ExternalLink size={12} /></a>}
                  <Button size="xs" variant="secondary" disabled={swap.isPending || !a.sku} onClick={() => a.sku && swap.mutate(a.sku)}>Use this</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
