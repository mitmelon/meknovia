import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Cpu, ExternalLink, FileText, Search } from "lucide-react";
import { emulatorFor, flashTargetFor, partCatalog, type PartListing } from "@meknovia/shared";
import { api, ApiError } from "../lib/api.js";
import { timeAgo } from "../lib/format.js";
import { Badge, Button, EmptyState } from "../components/ui.js";
import { usePluginParts, usePlugins } from "../features/plugins/usePlugins.js";

/**
 * Components: live supplier search, the circuit builder's parts (built-in and
 * from plugins), and what MEKNOVIA can do for a given chip. Nothing here is
 * sample data: listings come from the supplier when you search.
 */
export function ComponentsPage() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-6 py-8">
        <div className="mb-8 flex items-center gap-3">
          <Cpu size={20} className="text-accent-text" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Components</h1>
            <p className="text-sm text-text-secondary">Find real parts and prices, see the parts the circuit builder knows, and check what MEKNOVIA supports for a chip.</p>
          </div>
        </div>
        <SupplierSearch />
        <ChipCheck />
        <PartsCatalog />
      </div>
    </div>
  );
}

function SupplierSearch() {
  const [q, setQ] = useState("");
  const search = useMutation({ mutationFn: (query: string) => api.post<{ total: number; listings: PartListing[] }>("/parts/search", { q: query }) });
  const unavailable = search.error instanceof ApiError && search.error.code === "SUPPLIER_UNAVAILABLE";
  return (
    <section aria-labelledby="sup-h" className="mb-10">
      <h2 id="sup-h" className="mb-3 text-sm font-semibold">Find a part</h2>
      <form className="mb-3 flex gap-2" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim().length >= 2) search.mutate(q.trim()); }}>
        <label className="relative flex-1">
          <span className="sr-only">Part to search for</span>
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input className="input pl-9" placeholder="Part number or description, e.g. LM7805 or 10k potentiometer" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Button type="submit" disabled={q.trim().length < 2 || search.isPending}>{search.isPending ? "Searching…" : "Search Mouser"}</Button>
      </form>
      {unavailable && (
        <p role="alert" className="rounded-lg border border-border-subtle bg-bg-panel p-3 text-xs text-text-secondary">
          No parts supplier is set up. Add a Mouser API key in <Link to="/app/settings/providers" className="text-accent-text underline">Settings → AI providers &amp; keys</Link>. Prices are only ever shown from a live supplier answer.
        </p>
      )}
      {search.isError && !unavailable && <p role="alert" className="text-xs text-error">{search.error instanceof ApiError ? search.error.message : "The search failed."}</p>}
      {search.data && (search.data.listings.length === 0 ? (
        <EmptyState icon={Search} title="No listings found">Try a manufacturer part number, or fewer words.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-subtle bg-bg-panel">
          <table className="w-full text-xs" aria-label="Supplier listings">
            <thead className="text-left text-text-muted"><tr><th className="px-3 py-2">Part</th><th className="px-3 py-2">Description</th><th className="px-3 py-2">Stock</th><th className="px-3 py-2">Price (1 pc)</th><th className="px-3 py-2" /></tr></thead>
            <tbody>
              {search.data.listings.map((l) => (
                <tr key={l.sku} className="border-t border-border-subtle/70 align-top">
                  <td className="px-3 py-2"><div className="font-mono">{l.mpn ?? l.sku}</div><div className="text-text-muted">{l.manufacturer}</div></td>
                  <td className="px-3 py-2 text-text-secondary">{l.description}</td>
                  <td className="px-3 py-2">{l.stock === null ? <span className="text-text-muted">unknown</span> : l.stock === 0 ? <Badge tone="warning">out of stock</Badge> : l.stock.toLocaleString()}</td>
                  <td className="px-3 py-2 font-mono">{l.unitPrice ? `${l.unitPrice.amount.toFixed(2)} ${l.unitPrice.currency}` : <span className="text-text-muted">not listed</span>}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-2">
                      {l.url && <a href={l.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent-text hover:underline"><ExternalLink size={11} /> Mouser</a>}
                      {l.datasheetUrl && <a href={l.datasheetUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent-text hover:underline"><FileText size={11} /> Datasheet</a>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-border-subtle px-3 py-2 text-[10px] text-text-muted">From Mouser, read {timeAgo(search.data.listings[0]!.retrievedAt)}. Prices and stock change; check on the supplier's page before buying.</p>
        </div>
      ))}
    </section>
  );
}

function ChipCheck() {
  const [mcu, setMcu] = useState("");
  const plugins = usePlugins();
  const chips = useMemo(() => (plugins.data ?? []).filter((p) => p.enabled).flatMap((p) => p.plugin.provides.chips.map((c) => ({ ...c, source: p.plugin.name }))), [plugins.data]);
  const name = mcu.trim();
  const target = name ? flashTargetFor(name) : null;
  const emu = name ? emulatorFor(name, /esp|stm32|rp2040/i.test(name) ? "fw.uf2" : "fw.hex") ?? emulatorFor(name, "fw.ihx") : null;
  const profile = name ? chips.find((c) => c.name.toLowerCase() === name.toLowerCase() || c.id === name.toLowerCase()) : undefined;
  return (
    <section aria-labelledby="chip-h" className="mb-10">
      <h2 id="chip-h" className="mb-3 text-sm font-semibold">Check a chip</h2>
      <input aria-label="Chip name" className="input mb-3 max-w-sm" placeholder="e.g. ATmega328P, RP2040, AT89S52, ESP32-S3" value={mcu} onChange={(e) => setMcu(e.target.value)} />
      {name && (
        <div className="grid gap-3 sm:grid-cols-2" aria-label="Chip support">
          <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 text-xs">
            <div className="mb-1 font-medium">Upload from the browser</div>
            {target ? <p className="text-text-secondary">Yes: {target.name}, using {target.protocols.join(" or ")}. Every upload is read back and compared.</p> : <p className="text-text-muted">Not for this chip. Firmware still builds; upload it with the steps in its build file.</p>}
          </div>
          <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 text-xs">
            <div className="mb-1 font-medium">Run in the emulator</div>
            {emu ? <p className="text-text-secondary">{emu.note}</p> : <p className="text-text-muted">No built-in emulator for this chip.</p>}
          </div>
          {profile && (
            <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 text-xs sm:col-span-2">
              <div className="mb-1 flex items-center gap-2 font-medium">{profile.name} <Badge>from {profile.source}</Badge></div>
              <p className="text-text-secondary">{profile.pins.length} pins: {profile.pins.slice(0, 12).map((p) => `${p.n} ${p.name}`).join(", ")}{profile.pins.length > 12 ? "…" : ""}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function PartsCatalog() {
  const extra = usePluginParts();
  const parts = useMemo(() => partCatalog(extra), [extra]);
  const [filter, setFilter] = useState("");
  const shown = parts.filter((p) => `${p.label} ${p.type} ${p.category}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <section aria-labelledby="cat-h">
      <div className="mb-3 flex items-center gap-3">
        <h2 id="cat-h" className="text-sm font-semibold">Circuit builder parts</h2>
        <input aria-label="Filter parts" className="input h-8 max-w-xs text-xs" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <span className="ml-auto text-xs text-text-muted">Add more with a <Link to="/app/settings/plugins" className="text-accent-text hover:underline">plugin</Link>.</span>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((p) => (
          <li key={p.type} className="rounded-xl border border-border-subtle bg-bg-panel p-3 text-xs">
            <div className="flex items-center gap-2"><span className="font-medium">{p.label}</span><Badge>{p.category}</Badge>{p.source && <Badge tone="accent">{p.source}</Badge>}</div>
            <div className="mt-1 font-mono text-[10px] text-text-muted">pins: {p.pins.map((x) => x.name || x.id).join(" · ")}</div>
            {p.note && <p className="mt-1 text-text-secondary">{p.note}</p>}
            {p.docs?.map((d) => <a key={d.url} href={d.url} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex items-center gap-1 text-accent-text hover:underline"><FileText size={11} /> {d.title}</a>)}
          </li>
        ))}
      </ul>
    </section>
  );
}
