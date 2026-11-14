import type { Db } from "mongodb";
import { partSearchSchema, priceListSchema, type Offer, type PartListing, type PriceList } from "@meknovia/shared";
import { ProjectRepository } from "../projects/project.repository.js";
import { ProjectService } from "../projects/project.service.js";
import { FilesService } from "../files/files.service.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { createTaskRecord, getQueue, updateTaskProgress } from "../../queues/index.js";
import { HttpError, badRequest } from "../../utils/index.js";
import { searchMouser, unitPriceAt } from "./mouser.js";

const PATH = "bom/price-list.json";

/**
 * Finds real offers for each price-list line and picks the cheapest one that
 * is in stock for the needed quantity. Lines the user priced, marked owned,
 * or flagged as tools are left alone. Every offer records its supplier, link
 * and retrieval time; nothing is estimated.
 */
export class SourcingService {
  private projects: ProjectService;
  private projectRepo: ProjectRepository;
  private files: FilesService;
  private credentials: CredentialsService;
  constructor(db: Db) {
    this.projects = new ProjectService(db);
    this.projectRepo = new ProjectRepository(db);
    this.files = new FilesService(db);
    this.credentials = new CredentialsService(db);
  }

  /** Live supplier search, not tied to a project. Prices are the supplier's own, with the time they were read. */
  async searchParts(userId: string, input: unknown): Promise<{ total: number; listings: PartListing[] }> {
    const { q } = partSearchSchema.parse(input);
    const { mouserKey } = await this.credentials.configsFor(userId);
    if (!mouserKey) throw new HttpError(503, "SUPPLIER_UNAVAILABLE", "No parts supplier is configured. Add a Mouser API key in Settings → API keys (or MOUSER_API_KEY on the server).");
    const { total, listings } = await searchMouser(mouserKey, q, 20);
    const retrievedAt = new Date().toISOString();
    return {
      total,
      listings: listings.map((l) => {
        const one = unitPriceAt(l, 1);
        return { supplier: "Mouser" as const, sku: l.sku, manufacturer: l.manufacturer, mpn: l.mpn, description: l.description, url: l.url, datasheetUrl: l.datasheetUrl, stock: l.stock, unitPrice: one ? { amount: one.unitPrice, currency: one.currency } : null, retrievedAt };
      }),
    };
  }

  async queue(projectId: string, userId: string): Promise<string> {
    const project = await this.projects.assertWritable(projectId, userId);
    const file = await this.files.readByPath(project._id, PATH);
    if (!file) throw badRequest("Create or generate bom/price-list.json first");
    const { mouserKey } = await this.credentials.configsFor(userId);
    if (!mouserKey) {
      throw new HttpError(503, "SUPPLIER_UNAVAILABLE", "No parts supplier is configured. Add a Mouser API key in Settings → API keys (or MOUSER_API_KEY on the server). You can still enter prices and links manually.");
    }
    const taskId = await createTaskRecord({ projectId, userId, taskType: "procurement-search" });
    await getQueue("procurement-search").add("procurement-search", { projectId, userId, taskId },
      { jobId: taskId, attempts: 2, backoff: { type: "exponential", delay: 15_000 }, removeOnComplete: 100, removeOnFail: 500 });
    await updateTaskProgress(taskId, { status: "pending", message: "Queued" });
    return taskId;
  }

  async run(job: { projectId: string; userId: string; taskId: string }): Promise<void> {
    const { projectId, userId, taskId } = job;
    const project = await this.projectRepo.findById(projectId);
    if (!project) throw new HttpError(404, "NOT_FOUND", "Project not found");
    const file = await this.files.readByPath(project._id, PATH);
    if (!file) throw new HttpError(400, "BAD_REQUEST", "Price list is missing");
    const { mouserKey } = await this.credentials.configsFor(userId);
    if (!mouserKey) throw new HttpError(503, "SUPPLIER_UNAVAILABLE", "No parts supplier configured");

    const list: PriceList = priceListSchema.parse(JSON.parse(file.content));
    const todo = list.items.filter((i) => !i.owned && i.userUnitPrice == null && i.category !== "tool");
    await updateTaskProgress(taskId, { status: "active", progress: 5, message: `Searching suppliers for ${todo.length} part(s)` });

    const retrievedAt = new Date().toISOString();
    let found = 0;
    const failures: string[] = [];
    const results = new Map<string, Offer[]>();
    for (const [n, item] of todo.entries()) {
      try {
        const { listings } = await searchMouser(mouserKey, (item.specs || item.name).slice(0, 120), 20);
        const offers: Offer[] = listings
          .filter((l) => (l.stock ?? 0) >= item.quantity)
          .map((l) => {
            const p = unitPriceAt(l, item.quantity);
            return p && {
              supplier: "Mouser", sku: l.sku || null, manufacturer: l.manufacturer, mpn: l.mpn,
              description: l.description?.slice(0, 400) ?? null, url: l.url, unitPrice: p.unitPrice,
              currency: p.currency, stock: l.stock, moq: l.moq, provenance: "verified_listing" as const, retrievedAt,
            };
          })
          .filter((o): o is NonNullable<typeof o> => !!o)
          .sort((a, b) => (a.unitPrice ?? Infinity) - (b.unitPrice ?? Infinity))
          .slice(0, 3);
        results.set(item.id, offers);
        if (offers.length) found++;
      } catch (err) {
        failures.push(`${item.name}: ${(err as Error).message}`);
      }
      await updateTaskProgress(taskId, { progress: 5 + Math.round(((n + 1) / Math.max(1, todo.length)) * 85), message: `Searched ${n + 1}/${todo.length}: ${item.name}` });
      // Stay under Mouser's 30 calls/minute.
      await new Promise((r) => setTimeout(r, 2100));
    }

    // Merge into the latest saved version: the user may have edited the file while we searched.
    const latestFile = (await this.files.readByPath(project._id, PATH)) ?? file;
    const latest: PriceList = priceListSchema.parse(JSON.parse(latestFile.content));
    for (const item of latest.items) {
      const offers = results.get(item.id);
      if (!offers || item.owned || item.userUnitPrice != null) continue;
      item.offers = offers;
      item.selectedOffer = offers.length ? 0 : null;
    }
    latest.sourcedAt = retrievedAt;
    latest.sourcingNote = `Mouser in-stock listings, cheapest unit price at the needed quantity. Prices in the supplier's currency; shipping and tax not included.${failures.length ? ` ${failures.length} search(es) failed.` : ""}`;
    await this.files.writeAsAgent({
      projectId: project._id, path: PATH, content: `${JSON.stringify(latest, null, 2)}\n`, taskId,
      verification: "generated", message: `Sourced ${found}/${todo.length} parts from Mouser`,
    });
    const summary = `Found offers for ${found} of ${todo.length} parts${failures.length ? `; ${failures.length} failed` : ""}`;
    await updateTaskProgress(taskId, { status: "completed", progress: 100, message: summary });
    await this.projects.recordEvent(project._id, "parts_sourced", summary, userId, { failures: failures.slice(0, 10) });
  }
}
