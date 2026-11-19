import { useEffect, useMemo, useState } from "react";
import { Code2, ExternalLink, Link2, Repeat2, Plus, Receipt, Save, Search, Trash2 } from "lucide-react";
import {
  effectivePrice,
  priceListSchema,
  priceListTotals,
  type PriceList,
  type PriceListItem,
  type ProjectFile,
} from "@meknovia/shared";
import { ApiError } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { timeAgo } from "../../lib/format.js";
import { useWorkspace } from "../../state/workspace.js";
import { Badge, Button, EmptyState, IconButton } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";
import { SaveState } from "../workspace/panels/OverviewPanel.js";
import { CodeEditor } from "./CodeEditor.js";
import { Alternatives } from "./Alternatives.js";
import { FileStatus } from "./FileStatus.js";
import { useQueueTask, useSaveFile } from "./useFiles.js";

const SOURCE_LABEL: Record<string, { label: string; tone: "success" | "info" | "warning" | "neutral" | "accent" }> = {
  verified_listing: { label: "supplier listing", tone: "success" },
  search_result: { label: "search result", tone: "info" },
  historical_price: { label: "historical", tone: "warning" },
  ai_estimate: { label: "AI estimate", tone: "warning" },
  user_entered: { label: "you entered", tone: "accent" },
  owned: { label: "owned", tone: "neutral" },
  unpriced: { label: "no price", tone: "neutral" },
};

const money = (n: number, c: string) => {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: c, maximumFractionDigits: n < 1 ? 4 : 2 }).format(n);
  } catch {
    return `${n.toFixed(2)} ${c}`;
  }
};

/** Table editor for bom/price-list.json, the project's hardware price list. */
export function PriceListEditor({ projectId, file }: { projectId: string; file: ProjectFile }) {
  const [raw, setRaw] = useState(false);
  const parsed = useMemo(() => {
    try {
      return priceListSchema.safeParse(JSON.parse(file.content));
    } catch {
      return null;
    }
  }, [file.content]);

  if (raw || !parsed?.success) {
    return (
      <CodeEditor
        projectId={projectId}
        file={file}
        toolbar={parsed?.success ? <Button size="xs" variant="ghost" onClick={() => setRaw(false)}><Receipt size={12} /> Table</Button> : <Badge tone="warning">invalid format: fix the JSON</Badge>}
      />
    );
  }
  return <Table projectId={projectId} file={file} initial={parsed.data} onRaw={() => setRaw(true)} />;
}

function Table({ projectId, file, initial, onRaw }: { projectId: string; file: ProjectFile; initial: PriceList; onRaw: () => void }) {
  const [list, setList] = useState<PriceList>(initial);
  const [base, setBase] = useState(file.revision);
  const save = useSaveFile(projectId);
  const source = useQueueTask(projectId, "/bom/source");
  const set = useWorkspace((s) => s.set);
  const dirty = JSON.stringify(list) !== JSON.stringify(initial) || base !== file.revision;

  useEffect(() => {
    if (!dirty) {
      setList(initial);
      setBase(file.revision);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.revision]);
  useEffect(() => {
    if (save.data) setBase(save.data.revision);
  }, [save.data]);

  const totals = priceListTotals(list);
  const update = (id: string, patch: Partial<PriceListItem>) =>
    setList((l) => ({ ...l, items: l.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  const doSave = () => save.mutate({ fileId: file.id, content: `${JSON.stringify(list, null, 2)}\n`, baseRevision: base, message: "Edited price list" });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border-subtle bg-bg-panel px-3 text-xs">
        <Receipt size={14} className="text-success" />
        <span className="font-mono text-text-secondary">{file.path}</span>
        <span className="font-mono text-text-muted">rev {base}</span>
        <FileStatus verification={file.verification} origin={file.origin} />
        <div className="flex-1" />
        <SaveState state={save.isPending ? "saving" : save.isError ? "error" : dirty ? "dirty" : save.isSuccess ? "saved" : "idle"} />
        <IconButton icon={Code2} label="Edit raw JSON" onClick={onRaw} className="h-7 w-7" size={14} />
        <Tooltip label="Search real supplier listings (Mouser), or shop pages on the web when Mouser isn't available. Web prices are never chosen for you">
          <span>
            <Button size="xs" variant="secondary" disabled={source.isPending || dirty} onClick={() => source.mutate(undefined, { onSuccess: () => set({ bottomOpen: true, bottomTab: "activity" }) })}>
              <Search size={12} /> Find cheapest parts
            </Button>
          </span>
        </Tooltip>
        <Button size="xs" disabled={!dirty || save.isPending} onClick={doSave}><Save size={12} /> Save</Button>
      </div>
      {source.isError && <div role="alert" className="border-b border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">{(source.error as ApiError).message}</div>}
      {save.isError && <div role="alert" className="border-b border-error/30 bg-error/10 px-3 py-2 text-xs text-error">{(save.error as ApiError).message}</div>}

      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid grid-cols-2 gap-3 border-b border-border-subtle p-4 sm:grid-cols-4">
          <Total label="Estimated total" value={money(totals.total, list.currency)} strong />
          <Total label="Components" value={money(totals.byCategory.component ?? 0, list.currency)} />
          <Total label="Tools & materials" value={money((totals.byCategory.tool ?? 0) + (totals.byCategory.material ?? 0), list.currency)} />
          <Total label="Unpriced lines" value={String(totals.unpriced)} warn={totals.unpriced > 0} />
        </div>
        <p className="px-4 pt-3 text-[11px] text-text-muted">
          {list.sourcedAt ? `Last sourced ${timeAgo(list.sourcedAt)}. ` : "Not sourced yet. "}
          {list.sourcingNote ?? "Prices come only from real supplier listings or what you enter. Shipping and tax are not included."}
        </p>
        {totals.otherCurrency.length > 0 && (
          <p className="px-4 pt-1 text-[11px] text-warning">
            Not in the total: {totals.otherCurrency.map((o) => `${o.name} (${o.currency})`).join(", ")}. These are priced in another currency, and MEKNOVIA doesn't convert currencies. Enter your own price in {list.currency} to include them.
          </p>
        )}

        {list.items.length === 0 ? (
          <EmptyState icon={Receipt} title="No parts yet">Add parts below, or generate project files to get a parts list.</EmptyState>
        ) : (
          <table className="mt-2 w-full min-w-[900px] text-xs">
            <thead className="sticky top-0 z-10 bg-bg-workspace text-left text-[11px] text-text-muted">
              <tr className="border-b border-border-subtle">
                <th className="px-4 py-2">Part</th>
                <th className="px-2 py-2">Qty</th>
                <th className="px-2 py-2">Supplier</th>
                <th className="px-2 py-2 text-right">Unit</th>
                <th className="px-2 py-2 text-right">Line</th>
                <th className="px-2 py-2">Source</th>
                <th className="px-2 py-2">Owned</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {list.items.map((it) => (
                <Row key={it.id} item={it} currency={list.currency} projectId={projectId} fileId={file.id} canLookUp={!dirty} onChange={(p) => update(it.id, p)} onRemove={() => setList((l) => ({ ...l, items: l.items.filter((x) => x.id !== it.id) }))} />
              ))}
            </tbody>
          </table>
        )}
        <AddRow onAdd={(item) => setList((l) => ({ ...l, items: [...l.items, item] }))} existing={list.items.map((i) => i.id)} />
      </div>
    </div>
  );
}

function Total({ label, value, strong, warn }: { label: string; value: string; strong?: boolean; warn?: boolean }) {
  return (
    <div className="rounded-lg border border-border-subtle bg-bg-panel px-3 py-2">
      <div className="text-[11px] text-text-muted">{label}</div>
      <div className={cn("mt-0.5 font-mono", strong ? "text-base text-accent-text" : "text-sm", warn && "text-warning")}>{value}</div>
    </div>
  );
}

function Row({ item, currency, projectId, fileId, canLookUp, onChange, onRemove }: { item: PriceListItem; currency: string; projectId: string; fileId: string; canLookUp: boolean; onChange: (p: Partial<PriceListItem>) => void; onRemove: () => void }) {
  const [manual, setManual] = useState(false);
  const [alts, setAlts] = useState(false);
  const { unit, source } = effectivePrice(item);
  const offer = item.selectedOffer != null ? item.offers[item.selectedOffer] : undefined;
  const cur = offer?.currency ?? currency;
  const s = SOURCE_LABEL[source] ?? SOURCE_LABEL.unpriced!;

  return (
    <>
      <tr className={cn("transition-colors hover:bg-bg-elevated/40", item.owned && "opacity-60")}>
        <td className="px-4 py-2 align-top">
          <div className="font-medium text-text-primary">{item.name}</div>
          <div className="mt-0.5 text-[11px] text-text-muted">{item.specs || "—"}</div>
          {offer?.mpn && <div className="mt-0.5 font-mono text-[10px] text-text-muted">{offer.manufacturer} {offer.mpn}</div>}
        </td>
        <td className="px-2 py-2 align-top">
          <input type="number" min={1} value={item.quantity} aria-label={`Quantity of ${item.name}`}
            onChange={(e) => onChange({ quantity: Math.max(1, Number(e.target.value) || 1) })}
            className="h-7 w-16 rounded border border-border-subtle bg-bg-main px-2 font-mono focus:border-accent-primary focus:outline-none" />
        </td>
        <td className="px-2 py-2 align-top">
          {item.offers.length > 0 ? (
            <select value={item.selectedOffer ?? -1} aria-label={`Supplier for ${item.name}`}
              onChange={(e) => onChange({ selectedOffer: Number(e.target.value) < 0 ? null : Number(e.target.value) })}
              className="h-7 max-w-[11rem] rounded border border-border-subtle bg-bg-main px-1">
              <option value={-1}>None</option>
              {item.offers.map((o, i) => (
                <option key={i} value={i}>{o.supplier} {o.sku ?? ""} · {o.unitPrice != null ? money(o.unitPrice, o.currency) : "?"}</option>
              ))}
            </select>
          ) : <span className="text-text-muted">—</span>}
          {offer?.url && (
            <a href={offer.url} target="_blank" rel="noreferrer noopener" className="mt-1 flex items-center gap-1 text-[11px] text-information hover:underline">
              Buy <ExternalLink size={10} />
            </a>
          )}
          {offer?.stock != null && <div className="text-[10px] text-text-muted">{offer.stock.toLocaleString()} in stock</div>}
        </td>
        <td className="px-2 py-2 text-right align-top">
          <input
            inputMode="decimal"
            value={item.userUnitPrice ?? ""}
            placeholder={unit != null && item.userUnitPrice == null ? money(unit, cur) : "price"}
            aria-label={`Your unit price for ${item.name}`}
            onChange={(e) => onChange({ userUnitPrice: e.target.value === "" ? null : Math.max(0, Number(e.target.value.replace(/[^\d.]/g, "")) || 0) })}
            className="h-7 w-24 rounded border border-border-subtle bg-bg-main px-2 text-right font-mono placeholder:text-text-muted focus:border-accent-primary focus:outline-none"
          />
        </td>
        <td className="px-2 py-2 text-right align-top font-mono">{unit != null ? money(unit * item.quantity, cur) : "—"}</td>
        <td className="px-2 py-2 align-top"><Badge tone={s.tone}>{s.label}</Badge>
          {offer?.retrievedAt && source === "verified_listing" && <div className="mt-1 text-[10px] text-text-muted">{timeAgo(offer.retrievedAt)}</div>}
        </td>
        <td className="px-2 py-2 align-top">
          <input type="checkbox" checked={item.owned} onChange={(e) => onChange({ owned: e.target.checked })} aria-label={`I already own ${item.name}`} className="h-4 w-4 accent-[var(--color-accent-primary)]" />
        </td>
        <td className="px-2 py-2 align-top">
          <div className="flex">
            {item.category !== "tool" && (
              <IconButton icon={Repeat2} label={canLookUp ? "Find alternative parts" : "Save your changes first to look up alternatives"} disabled={!canLookUp} onClick={() => setAlts((v) => !v)} className="h-7 w-7" size={13} />
            )}
            <IconButton icon={Link2} label="Add your own supplier link and price" onClick={() => setManual((v) => !v)} className="h-7 w-7" size={13} />
            <IconButton icon={Trash2} label="Remove part" onClick={onRemove} className="h-7 w-7 hover:text-error" size={13} />
          </div>
        </td>
      </tr>
      {alts && (
        <tr className="bg-bg-panel/60">
          <td colSpan={8} className="px-4 py-3"><Alternatives projectId={projectId} fileId={fileId} item={item} onDone={() => setAlts(false)} /></td>
        </tr>
      )}
      {manual && (
        <tr className="bg-bg-panel/60">
          <td colSpan={8} className="px-4 py-2">
            <ManualOffer currency={currency} onAdd={(o) => {
              onChange({ offers: [...item.offers, o].slice(0, 10), selectedOffer: Math.min(item.offers.length, 9) });
              setManual(false);
            }} />
          </td>
        </tr>
      )}
    </>
  );
}

function ManualOffer({ currency, onAdd }: { currency: string; onAdd: (o: PriceListItem["offers"][number]) => void }) {
  const [supplier, setSupplier] = useState("");
  const [url, setUrl] = useState("");
  const [price, setPrice] = useState("");
  const [cur, setCur] = useState(currency);
  const validUrl = !url || /^https?:\/\/\S+$/.test(url);
  return (
    <form className="anim-fade flex flex-wrap items-center gap-2" onSubmit={(e) => {
      e.preventDefault();
      if (!supplier || !validUrl) return;
      onAdd({ supplier, sku: null, manufacturer: null, mpn: null, description: null, url: url || null, unitPrice: price ? Number(price) : null, currency: cur.toUpperCase().slice(0, 3), stock: null, moq: null, provenance: "user_entered", retrievedAt: new Date().toISOString() });
    }}>
      <input value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Supplier (e.g. local shop)" aria-label="Supplier" className="h-7 w-44 rounded border border-border-subtle bg-bg-main px-2" />
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… product link (optional)" aria-label="Product link" className={cn("h-7 w-72 rounded border bg-bg-main px-2", validUrl ? "border-border-subtle" : "border-error")} />
      <input value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} placeholder="Unit price" aria-label="Unit price" className="h-7 w-24 rounded border border-border-subtle bg-bg-main px-2 font-mono" />
      <input value={cur} onChange={(e) => setCur(e.target.value)} aria-label="Currency" maxLength={3} className="h-7 w-14 rounded border border-border-subtle bg-bg-main px-2 font-mono uppercase" />
      <Button size="xs" type="submit" disabled={!supplier || !validUrl}>Add offer</Button>
    </form>
  );
}

function AddRow({ onAdd, existing }: { onAdd: (i: PriceListItem) => void; existing: string[] }) {
  const [name, setName] = useState("");
  const [specs, setSpecs] = useState("");
  const [qty, setQty] = useState(1);
  const [category, setCategory] = useState<PriceListItem["category"]>("component");
  return (
    <form className="flex flex-wrap items-center gap-2 border-t border-border-subtle px-4 py-3" onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim()) return;
      let id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "part";
      while (existing.includes(id)) id = `${id}-x`;
      onAdd({ id, name: name.trim(), category, quantity: qty, specs: specs.trim(), usedBy: [], offers: [], selectedOffer: null, userUnitPrice: null, owned: false, notes: "" });
      setName("");
      setSpecs("");
      setQty(1);
    }}>
      <Plus size={13} className="text-text-muted" />
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a part, tool or material" aria-label="Part name" className="h-7 w-56 rounded border border-border-subtle bg-bg-main px-2 text-xs" />
      <input value={specs} onChange={(e) => setSpecs(e.target.value)} placeholder="Search keywords / specs" aria-label="Specs" className="h-7 w-64 rounded border border-border-subtle bg-bg-main px-2 text-xs" />
      <input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))} aria-label="Quantity" className="h-7 w-16 rounded border border-border-subtle bg-bg-main px-2 font-mono text-xs" />
      <select value={category} onChange={(e) => setCategory(e.target.value as PriceListItem["category"])} aria-label="Category" className="h-7 rounded border border-border-subtle bg-bg-main px-1 text-xs">
        <option value="component">Component</option><option value="tool">Tool</option><option value="material">Material</option>
      </select>
      <Button size="xs" variant="secondary" type="submit" disabled={!name.trim()}>Add</Button>
    </form>
  );
}
