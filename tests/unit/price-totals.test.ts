import { describe, expect, it } from "vitest";
import { priceListSchema, priceListTotals } from "@meknovia/shared";

const offer = (unitPrice: number, currency: string) => ({
  supplier: "shop.example", sku: null, manufacturer: null, mpn: null, description: null, url: "https://shop.example/p",
  unitPrice, currency, stock: null, moq: null, provenance: "search_result", retrievedAt: "2026-11-19T00:00:00.000Z",
});
const item = (id: string, extra: object) => ({
  id, name: id, category: "component", quantity: 2, specs: "", usedBy: [], offers: [], selectedOffer: null,
  userUnitPrice: null, owned: false, notes: "", ...extra,
});

describe("price list totals", () => {
  it("never adds a price in another currency into the total", () => {
    const list = priceListSchema.parse({
      format: "meknovia.price-list/1", currency: "USD", sourcedAt: null, sourcingNote: null, items: [
        item("usd", { offers: [offer(1.5, "USD")], selectedOffer: 0 }),
        item("gbp", { offers: [offer(24.95, "GBP")], selectedOffer: 0 }),
        item("mine", { offers: [offer(9, "EUR")], selectedOffer: 0, userUnitPrice: 4 }),
        item("owned", { owned: true }),
        item("none", {}),
      ],
    });
    const t = priceListTotals(list);
    expect(t.total).toBe(11); // 2 × 1.50 USD + 2 × 4 (your own price, list currency)
    expect(t.otherCurrency).toEqual([{ name: "gbp", currency: "GBP" }]);
    expect(t.unpriced).toBe(1);
  });
});
