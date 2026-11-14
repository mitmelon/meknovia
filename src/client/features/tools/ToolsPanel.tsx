import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, Loader2, Plus, Search, Trash2, Wrench } from "lucide-react";
import type { ToolView, ToolsView } from "@meknovia/shared";
import { api, ApiError } from "../../lib/api.js";
import { timeAgo } from "../../lib/format.js";
import { Badge, Button, EmptyState, IconButton, PanelHeader, Skeleton } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";

const money = (n: number, c: string) => {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: c, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${n.toFixed(2)} ${c}`;
  }
};
const msg = (e: unknown) => (e instanceof ApiError ? e.message : e ? "Something went wrong. Try again." : null);

/** The tools and equipment a project needs: from the parts list and the build plan, with where to get them and what they cost. */
export function ToolsPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["tools", projectId], queryFn: () => api.get<ToolsView>(`/projects/${projectId}/tools`) });
  const [name, setName] = useState("");
  const done = (v: ToolsView) => {
    qc.setQueryData(["tools", projectId], v);
    qc.invalidateQueries({ queryKey: ["files", projectId] });
    qc.invalidateQueries({ queryKey: ["file", projectId] });
  };
  const add = useMutation({ mutationFn: (n: string) => api.post<ToolsView>(`/projects/${projectId}/tools`, { name: n }), onSuccess: (v) => { done(v); setName(""); } });
  const err = add.error;

  return (
    <div className="anim-rise mx-auto max-w-4xl">
      <PanelHeader
        icon={Wrench}
        title="Tools & equipment"
        subtitle="What this project needs to be built, where to get it and what it costs. A price appears only when a page states one or you enter it. Nothing is estimated."
      />

      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <p role="alert" className="text-sm text-error">{msg(q.error)}</p> : (
        <>
          <Summary v={q.data} />
          {!q.data.searchAvailable && (
            <p role="note" className="mb-4 rounded-lg border border-border-subtle bg-bg-panel p-3 text-xs text-text-secondary">
              Web search isn't set up, so <b>Find where to buy</b> is off. Add a Parallel key in <Link to="/app/settings/providers" className="text-accent-text underline">Settings → AI providers &amp; keys</Link>. You can still add tools and enter prices yourself.
            </p>
          )}
          {!q.data.planPresent && q.data.items.length === 0 && (
            <p className="mb-4 text-xs text-text-muted">Tools named by your build plan appear here automatically. Make a plan in <b>Build</b>, or add tools yourself below.</p>
          )}

          <form className="mb-5 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2) add.mutate(name.trim()); }}>
            <label className="min-w-0 flex-1">
              <span className="sr-only">Add a tool</span>
              <input className="input" placeholder="Add a tool, e.g. wire strippers" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} />
            </label>
            <Button type="submit" size="sm" disabled={name.trim().length < 2 || add.isPending}><Plus size={14} /> Add</Button>
          </form>
          {err && <p role="alert" className="-mt-3 mb-4 text-xs text-error">{msg(err)}</p>}

          {q.data.items.length === 0 ? (
            <EmptyState icon={Wrench} title="No tools yet">Add the tools you expect to need, or generate a build plan: the tools its steps name are listed here.</EmptyState>
          ) : (
            <ul className="space-y-3">{q.data.items.map((t) => <Tool key={t.key} projectId={projectId} t={t} currency={q.data.currency} searchAvailable={q.data.searchAvailable} onChange={done} />)}</ul>
          )}
        </>
      )}
    </div>
  );
}

function Summary({ v }: { v: ToolsView }) {
  const cell = (label: string, value: string, tone?: "warn") => (
    <div className="rounded-lg border border-border-subtle bg-bg-panel px-3 py-2">
      <div className="text-[11px] text-text-muted">{label}</div>
      <div className={`mt-0.5 text-sm font-medium ${tone === "warn" ? "text-warning" : ""}`}>{value}</div>
    </div>
  );
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Tool totals">
      {cell("Tools needed", String(v.totals.needed))}
      {cell("You already own", String(v.totals.owned))}
      {cell("Cost of priced tools to buy", money(v.totals.cost, v.currency))}
      {cell("Still unpriced", String(v.totals.unpriced), v.totals.unpriced > 0 ? "warn" : undefined)}
    </div>
  );
}

function Tool({ projectId, t, currency, searchAvailable, onChange }: { projectId: string; t: ToolView; currency: string; searchAvailable: boolean; onChange: (v: ToolsView) => void }) {
  const base = `/projects/${projectId}/tools`;
  const addToList = useMutation({ mutationFn: () => api.post<ToolsView>(base, { name: t.name }), onSuccess: onChange });
  const patch = useMutation({ mutationFn: (body: object) => api.patch<ToolsView>(`${base}/${t.itemId}`, body), onSuccess: onChange });
  const find = useMutation({ mutationFn: () => api.post<ToolsView>(`${base}/${t.itemId}/find`, {}), onSuccess: onChange });
  const remove = useMutation({ mutationFn: () => api.delete<ToolsView>(`${base}/${t.itemId}`), onSuccess: onChange });
  const [price, setPrice] = useState<string | null>(null);
  const error = addToList.error ?? patch.error ?? find.error ?? remove.error;

  return (
    <li className={`rounded-xl border border-border-subtle bg-bg-panel p-4 ${t.owned ? "opacity-70" : ""}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">{t.name}</h2>
            {t.owned && <Badge tone="success">you own it</Badge>}
            {!t.onList && <Badge tone="warning">named by your plan, not on your list yet</Badge>}
          </div>
          {t.neededBy.length > 0 && (
            <p className="mt-1 text-xs text-text-muted">Needed for: {t.neededBy.map((s) => s.title).join("; ")}</p>
          )}
        </div>
        {t.onList ? (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={t.owned} onChange={(e) => patch.mutate({ owned: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent-primary)]" /> I own this</label>
            <label className="flex items-center gap-1.5">
              <span className="text-text-muted">Price</span>
              <input
                inputMode="decimal"
                aria-label={`Your price for ${t.name}`}
                className="h-7 w-24 rounded border border-border-subtle bg-bg-main px-2 text-right font-mono focus:border-accent-primary focus:outline-none"
                placeholder={t.price.unit != null && t.userUnitPrice == null ? money(t.price.unit, currency) : "price"}
                value={price ?? t.userUnitPrice ?? ""}
                onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))}
                onBlur={() => {
                  if (price === null) return;
                  patch.mutate({ userUnitPrice: price === "" ? null : Number(price) });
                  setPrice(null);
                }}
              />
            </label>
            <Tooltip label={searchAvailable ? "Search the web for shops that sell it" : "Needs a Parallel key in Settings"}>
              <span><Button size="xs" variant="secondary" disabled={!searchAvailable || find.isPending} onClick={() => find.mutate()}>{find.isPending ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />} Find where to buy</Button></span>
            </Tooltip>
            <IconButton icon={Trash2} label={`Remove ${t.name} from the list`} onClick={() => remove.mutate()} className="h-7 w-7 hover:text-error" size={13} />
          </div>
        ) : (
          <Button size="xs" onClick={() => addToList.mutate()} disabled={addToList.isPending}><Plus size={12} /> Add to my list</Button>
        )}
      </div>

      {t.onList && t.price.unit != null && (
        <p className="mt-3 text-xs text-text-secondary">
          Using <b>{money(t.price.unit, currency)}</b>
          {t.quantity > 1 ? ` × ${t.quantity}` : ""} ({t.price.source === "user_entered" ? "your price" : t.price.source === "search_result" ? "from a web search excerpt: check the page" : t.price.source.replace(/_/g, " ")}).
        </p>
      )}

      {t.offers.length > 0 && (
        <ul className="mt-3 divide-y divide-border-subtle rounded-lg border border-border-subtle bg-bg-main text-xs" aria-label={`Where to get ${t.name}`}>
          {t.offers.map((o, i) => (
            <li key={`${o.url}-${i}`} className="flex flex-wrap items-start gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {o.url ? <a href={o.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-information hover:underline">{o.supplier} <ExternalLink size={11} /></a> : <span className="font-medium">{o.supplier}</span>}
                  {o.provenance === "search_result" && <Badge tone="info">web search</Badge>}
                  {o.provenance === "user_entered" && <Badge tone="accent">you entered</Badge>}
                  {o.retrievedAt && <span className="text-text-muted">{timeAgo(o.retrievedAt)}</span>}
                </div>
                {o.description && <p className="mt-0.5 text-text-muted">{o.description}</p>}
              </div>
              <div className="text-right">
                {o.unitPrice != null ? <div className="font-mono">{money(o.unitPrice, o.currency)}</div> : <div className="text-text-muted">no single price</div>}
                {o.unitPrice != null && (
                  t.selectedOffer === i
                    ? <span className="inline-flex items-center gap-1 text-success"><Check size={12} /> in use</span>
                    : <button type="button" className="focus-ring rounded text-accent-text hover:underline" disabled={patch.isPending} onClick={() => patch.mutate({ selectedOffer: i })}>Use this price</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-error">{msg(error)}</p>}
    </li>
  );
}
