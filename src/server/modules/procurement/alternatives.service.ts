import type { Db } from "mongodb";
import {
  effectivePrice, findAlternativesSchema, priceListSchema, swapPartSchema,
  type AlternativesResult, type Offer, type PriceList, type SwapResult,
} from "@meknovia/shared";
import { ProjectService } from "../projects/project.service.js";
import { FilesService } from "../files/files.service.js";
import { BuildService } from "../build/build.service.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { HttpError, badRequest, notFound } from "../../utils/index.js";
import { searchMouser, unitPriceAt, type MouserListing } from "./mouser.js";

const PATH = "bom/price-list.json";

const toOffer = (l: MouserListing, qty: number, retrievedAt: string): Offer | null => {
  const p = unitPriceAt(l, qty);
  if (!p || (l.stock ?? 0) < qty) return null;
  return {
    supplier: "Mouser", sku: l.sku || null, manufacturer: l.manufacturer, mpn: l.mpn,
    description: l.description?.slice(0, 400) ?? null, url: l.url, unitPrice: p.unitPrice, currency: p.currency,
    stock: l.stock, moq: l.moq, provenance: "verified_listing", retrievedAt,
  };
};

/**
 * Other real parts for a line of the parts list, from live supplier listings,
 * and swapping one in. Nothing is suggested from memory: every alternative is a
 * listing the supplier returned just now. Whether a part is electrically
 * compatible is the builder's call (datasheet), and the result says so.
 */
export class AlternativesService {
  private projects: ProjectService;
  private files: FilesService;
  private credentials: CredentialsService;
  private build: BuildService;
  constructor(private db: Db, private mouser: typeof searchMouser = searchMouser) {
    this.projects = new ProjectService(db);
    this.files = new FilesService(db);
    this.credentials = new CredentialsService(db);
    this.build = new BuildService(db);
  }

  private async load(projectId: string, userId: string, itemId: string) {
    const project = await this.projects.assertWritable(projectId, userId);
    const { mouserKey } = await this.credentials.configsFor(userId);
    if (!mouserKey) {
      throw new HttpError(503, "SUPPLIER_UNAVAILABLE", "No parts supplier is configured. Add a Mouser API key in Settings → AI providers & keys to look up alternatives.");
    }
    const file = await this.files.readByPath(project._id, PATH);
    if (!file) throw badRequest("There is no parts list yet");
    const list: PriceList = priceListSchema.parse(JSON.parse(file.content));
    const item = list.items.find((i) => i.id === itemId);
    if (!item) throw notFound("That part isn't in the parts list");
    return { project, file, list, item, mouserKey };
  }

  async find(projectId: string, userId: string, itemId: string, input: unknown): Promise<AlternativesResult> {
    const { query: override } = findAlternativesSchema.parse(input ?? {});
    const { item, mouserKey } = await this.load(projectId, userId, itemId);
    const query = (override ?? (item.specs || item.name)).slice(0, 120);
    const { listings } = await this.mouser(mouserKey, query, 25);
    const at = new Date().toISOString();
    const current = item.selectedOffer != null ? item.offers[item.selectedOffer] ?? null : null;
    const now = effectivePrice(item).unit;
    const same = (o: Offer) => (current?.sku && o.sku === current.sku) || (current?.mpn && o.mpn === current.mpn);
    const alternatives = listings
      .map((l) => toOffer(l, item.quantity, at))
      .filter((o): o is Offer => !!o && !same(o))
      .sort((a, b) => (a.unitPrice ?? Infinity) - (b.unitPrice ?? Infinity))
      .slice(0, 8)
      .map((o) => ({ ...o, priceDelta: o.unitPrice != null && now != null && (current ? o.currency === current.currency : true) ? Math.round((o.unitPrice - now) * 10000) / 10000 : null }));
    return {
      itemId, query, current, alternatives,
      note: alternatives.length
        ? "In-stock listings from Mouser for this search. Same search words do not mean same electrical behavior: check the datasheet (voltage, package, pinout) before swapping."
        : "No other in-stock listings matched. Try different search words.",
    };
  }

  /** Put a supplier listing on a line. The listing is looked up again here, never trusted from the browser. */
  async swap(projectId: string, userId: string, itemId: string, input: unknown): Promise<SwapResult> {
    const body = swapPartSchema.parse(input);
    const { project, file, list, item, mouserKey } = await this.load(projectId, userId, itemId);
    const { listings } = await this.mouser(mouserKey, body.sku, 10);
    const hit = listings.find((l) => l.sku.toLowerCase() === body.sku.toLowerCase());
    const offer = hit && toOffer(hit, item.quantity, new Date().toISOString());
    if (!offer) throw new HttpError(409, "LISTING_UNAVAILABLE", "That listing is no longer in stock or has no price. Search again.");

    const before = item.selectedOffer != null ? item.offers[item.selectedOffer] : undefined;
    const from = before?.mpn ?? before?.sku ?? null;
    item.offers = [offer, ...item.offers.filter((o) => o.sku !== offer.sku)].slice(0, 10);
    item.selectedOffer = 0;
    item.userUnitPrice = null; // an old hand-entered price belongs to the old part
    item.owned = false;
    const label = offer.mpn ?? offer.sku ?? body.sku;
    item.notes = `${item.notes ? `${item.notes}\n` : ""}Swapped${from ? ` from ${from}` : ""} to ${label} on ${offer.retrievedAt?.slice(0, 10)}.`.slice(0, 1000);
    await this.files.update(projectId, file.id, userId, { content: `${JSON.stringify(list, null, 2)}\n`, baseRevision: file.revision, message: `Swapped ${item.name} to ${label}` });
    await this.projects.recordEvent(project._id, "part_swapped", `${item.name}: ${from ?? "(none)"} → ${label}`, userId, { itemId });

    // Re-plan the build around the new part. Needs an AI provider; without one, say so.
    let replanTaskId: string | null = null;
    let replanSkipped: string | null = null;
    try {
      const instruction = `The part "${item.name}" now uses ${label}${offer.manufacturer ? ` (${offer.manufacturer})` : ""}${offer.description ? `: ${offer.description}` : ""}. Update any step, wiring note or checklist that depends on it. Do not assume it is pin-compatible: flag anything the builder must verify in its datasheet.`;
      replanTaskId = (await this.build.queuePlan(projectId, userId, { instruction })).taskId;
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      replanSkipped = err.message;
    }
    return {
      swapped: { itemId, from, to: label }, replanTaskId, replanSkipped,
      warning: "The circuit, 3D parts and firmware were not changed. Check the new part's datasheet for voltage, pinout and package before you order.",
    };
  }
}
