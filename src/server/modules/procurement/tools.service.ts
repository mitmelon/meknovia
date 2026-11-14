import type { Db } from "mongodb";
import {
  addToolSchema, effectivePrice, findToolSchema, flattenPlan, priceListSchema, updateToolSchema,
  type Offer, type PriceList, type PriceListItem, type ToolsView, type ToolView,
} from "@meknovia/shared";
import { ProjectService } from "../projects/project.service.js";
import { FilesService } from "../files/files.service.js";
import { BuildService } from "../build/build.service.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { searchParallel, type SearchProvider } from "../search/parallel.js";
import { singlePrice } from "../search/prices.js";
import { HttpError, badRequest, notFound } from "../../utils/index.js";

const PATH = "bom/price-list.json";
const norm = (s: string) => s.toLowerCase().replace(/\b(a|an|the|set of|pair of)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim().replace(/s$/, "");
const host = (url: string) => new URL(url).hostname.replace(/^www\./, "").slice(0, 80);
const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const emptyList = (): PriceList => ({ format: "meknovia.price-list/1", currency: "USD", items: [], sourcedAt: null, sourcingNote: null });

/**
 * The tools and equipment a project needs, where to get them, and what they cost.
 * Tools come from the parts list (category "tool") and from the tools named by
 * build-plan steps. "Where to buy" comes from web search; a price is recorded
 * only when the page's own text states exactly one, and the person chooses
 * whether to use it. Nothing is estimated.
 */
export class ToolsService {
  private projects: ProjectService;
  private files: FilesService;
  private build: BuildService;
  private credentials: CredentialsService;
  constructor(db: Db, private search: SearchProvider = searchParallel) {
    this.projects = new ProjectService(db);
    this.files = new FilesService(db);
    this.build = new BuildService(db);
    this.credentials = new CredentialsService(db);
  }

  private async readList(projectId: import("mongodb").ObjectId) {
    const file = await this.files.readByPath(projectId, PATH);
    if (!file) return { file: null, list: emptyList() };
    const parsed = priceListSchema.safeParse(JSON.parse(file.content));
    if (!parsed.success) throw badRequest("bom/price-list.json isn't valid. Fix it in the file editor first.");
    return { file, list: parsed.data };
  }

  private async save(projectId: string, userId: string, project: import("mongodb").ObjectId, file: { id: string; revision: number } | null, list: PriceList, message: string) {
    const content = `${JSON.stringify(list, null, 2)}\n`;
    if (!file) {
      await this.files.create(projectId, userId, { path: PATH, content });
      return;
    }
    await this.files.update(projectId, file.id, userId, { content, baseRevision: file.revision, message });
    void project;
  }

  async view(projectId: string, userId: string): Promise<ToolsView> {
    const project = await this.projects.assertReadable(projectId, userId);
    const { list } = await this.readList(project._id);
    const state = await this.build.stateFor(project._id);
    const { parallelKey } = await this.credentials.configsFor(userId);

    const needs = new Map<string, { name: string; steps: { stepId: string; title: string }[] }>();
    if (state.plan) {
      for (const { step } of flattenPlan(state.plan)) {
        for (const t of step.tools) {
          const k = norm(t);
          if (!k) continue;
          const e = needs.get(k) ?? { name: t.trim(), steps: [] };
          e.steps.push({ stepId: step.id, title: step.title });
          needs.set(k, e);
        }
      }
    }
    const items: ToolView[] = [];
    const used = new Set<string>();
    const toView = (it: PriceListItem, neededBy: { stepId: string; title: string }[]): ToolView => ({
      key: it.id, name: it.name, itemId: it.id, onList: true, owned: it.owned, quantity: it.quantity, neededBy,
      offers: it.offers, selectedOffer: it.selectedOffer, userUnitPrice: it.userUnitPrice, price: { unit: effectivePrice(it).unit, source: effectivePrice(it).source }, notes: it.notes,
    });
    for (const it of list.items.filter((i) => i.category === "tool")) {
      const k = norm(it.name);
      used.add(k);
      items.push(toView(it, needs.get(k)?.steps ?? []));
    }
    for (const [k, n] of needs) {
      if (used.has(k)) continue;
      items.push({ key: `plan:${k}`, name: n.name, itemId: null, onList: false, owned: false, quantity: 1, neededBy: n.steps, offers: [], selectedOffer: null, userUnitPrice: null, price: { unit: null, source: "unpriced" }, notes: "" });
    }
    const toBuy = items.filter((i) => !i.owned);
    return {
      items,
      currency: list.currency,
      totals: {
        needed: items.length,
        owned: items.filter((i) => i.owned).length,
        toBuy: toBuy.length,
        cost: Math.round(toBuy.reduce((s, i) => s + (i.price.unit ?? 0) * i.quantity, 0) * 100) / 100,
        unpriced: toBuy.filter((i) => i.price.unit == null).length,
      },
      searchAvailable: !!parallelKey,
      planPresent: !!state.plan,
    };
  }

  async add(projectId: string, userId: string, input: unknown): Promise<ToolsView> {
    const body = addToolSchema.parse(input);
    const project = await this.projects.assertWritable(projectId, userId);
    const { file, list } = await this.readList(project._id);
    if (list.items.some((i) => norm(i.name) === norm(body.name) && i.category === "tool")) throw badRequest("That tool is already on the list");
    const base = body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "tool";
    let id = base;
    for (let n = 2; list.items.some((i) => i.id === id); n++) id = `${base}-${n}`;
    list.items.push({ id, name: body.name, category: "tool", quantity: body.quantity, specs: "", usedBy: [], offers: [], selectedOffer: null, userUnitPrice: null, owned: false, notes: "" });
    if (list.items.length > 200) throw badRequest("The parts list is full (200 lines)");
    await this.save(projectId, userId, project._id, file, list, `Added tool: ${body.name}`);
    return this.view(projectId, userId);
  }

  private async item(projectId: string, userId: string, itemId: string) {
    const project = await this.projects.assertWritable(projectId, userId);
    const { file, list } = await this.readList(project._id);
    const item = list.items.find((i) => i.id === itemId);
    if (!item || item.category !== "tool") throw notFound("That tool isn't on the list");
    return { project, file, list, item };
  }

  async update(projectId: string, userId: string, itemId: string, input: unknown): Promise<ToolsView> {
    const body = updateToolSchema.parse(input);
    const { project, file, list, item } = await this.item(projectId, userId, itemId);
    if (body.owned !== undefined) item.owned = body.owned;
    if (body.quantity !== undefined) item.quantity = body.quantity;
    if (body.userUnitPrice !== undefined) item.userUnitPrice = body.userUnitPrice;
    if (body.selectedOffer !== undefined) {
      if (body.selectedOffer !== null && body.selectedOffer >= item.offers.length) throw badRequest("That offer doesn't exist");
      item.selectedOffer = body.selectedOffer;
    }
    await this.save(projectId, userId, project._id, file, list, `Updated tool: ${item.name}`);
    return this.view(projectId, userId);
  }

  async remove(projectId: string, userId: string, itemId: string): Promise<ToolsView> {
    const { project, file, list, item } = await this.item(projectId, userId, itemId);
    list.items = list.items.filter((i) => i.id !== item.id);
    await this.save(projectId, userId, project._id, file, list, `Removed tool: ${item.name}`);
    return this.view(projectId, userId);
  }

  /** Search the web for where to buy this tool, and keep what was found as offers. */
  async find(projectId: string, userId: string, itemId: string, input: unknown): Promise<ToolsView> {
    const { query } = findToolSchema.parse(input ?? {});
    const { project, file, list, item } = await this.item(projectId, userId, itemId);
    const { parallelKey } = await this.credentials.configsFor(userId);
    if (!parallelKey) {
      throw new HttpError(503, "SEARCH_UNAVAILABLE", "No web search is set up. Add a Parallel key in Settings → AI providers & keys (or PARALLEL_API_KEY on the server). You can still enter where to buy and the price yourself.");
    }
    const what = query ?? item.name;
    const hits = await this.search(parallelKey, {
      objective: `Where can a hobbyist or maker buy "${what}"? I want shop or product pages, with the price if the page states it.`,
      queries: [`${what} buy`, `${what} price`, what],
      maxResults: 6,
    });

    const retrievedAt = new Date().toISOString();
    const found: Offer[] = [];
    for (const h of hits) {
      if (found.length >= 5) break;
      const text = h.excerpts.join("\n");
      const { price, all } = singlePrice(text);
      const title = h.title ? `${h.title}. ` : "";
      let description: string;
      if (price) description = `${title}Price read from a web search excerpt, not a checked listing: "${price.snippet}". Open the page to confirm.`;
      else if (all.length > 1) description = `${title}The page mentions several prices (${all.slice(0, 4).map((p) => `${p.currency} ${p.amount}`).join(", ")}); none was chosen for you.`;
      else description = `${title}${trunc(h.excerpts[0] ?? "No excerpt was returned.", 300)}`;
      found.push({
        supplier: host(h.url), sku: null, manufacturer: null, mpn: null,
        description: trunc(description, 400), url: h.url,
        unitPrice: price?.amount ?? null, currency: price?.currency ?? list.currency,
        stock: null, moq: null, provenance: "search_result", retrievedAt,
      });
    }

    // Keep what the person or a supplier gave us; replace earlier search results.
    const keptIdx = item.offers.map((o, i) => (o.provenance === "search_result" ? -1 : i)).filter((i) => i >= 0);
    const kept = keptIdx.map((i) => item.offers[i]!);
    const newSelected = item.selectedOffer != null && keptIdx.includes(item.selectedOffer) ? keptIdx.indexOf(item.selectedOffer) : null;
    item.offers = [...kept, ...found].slice(0, 10);
    item.selectedOffer = newSelected;
    await this.save(projectId, userId, project._id, file, list, `Searched where to buy: ${item.name}`);
    await this.projects.recordEvent(project._id, "tool_searched", `Searched where to buy ${item.name} (${found.length} result${found.length === 1 ? "" : "s"})`, userId);
    return this.view(projectId, userId);
  }
}
