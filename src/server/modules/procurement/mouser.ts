import { HttpError } from "../../utils/index.js";

/**
 * Mouser Search API (keyword search, JSON). Real listings with stock, price
 * breaks and product links. Docs: https://www.mouser.com/api-search/
 * Limits on the free tier: 30 calls/min, 1000/day, up to 50 results/call.
 */

interface MouserPart {
  Availability?: string;
  AvailabilityInStock?: string | null;
  DataSheetUrl?: string;
  Description?: string;
  Manufacturer?: string;
  ManufacturerPartNumber?: string;
  MouserPartNumber?: string;
  Min?: string;
  ProductDetailUrl?: string;
  PriceBreaks?: { Quantity: number; Price: string; Currency: string }[];
}

interface MouserResponse {
  Errors?: { Message?: string; PropertyName?: string }[];
  SearchResults?: { NumberOfResult?: number; Parts?: MouserPart[] } | null;
}

export interface MouserListing {
  sku: string;
  manufacturer: string | null;
  mpn: string | null;
  description: string | null;
  url: string | null;
  datasheetUrl: string | null;
  stock: number | null;
  moq: number | null;
  /** Price breaks with numeric unit prices. */
  priceBreaks: { quantity: number; unitPrice: number; currency: string }[];
}

/** "$1,234.56" / "1.234,56 €" → 1234.56 */
export function parseMouserPrice(s: string): number | null {
  const cleaned = s.replace(/[^\d.,]/g, "");
  if (!cleaned) return null;
  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  const normalized =
    lastComma > lastDot ? cleaned.replace(/\./g, "").replace(",", ".") : cleaned.replace(/,/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export async function searchMouser(apiKey: string, keyword: string, records = 10): Promise<{ total: number; listings: MouserListing[] }> {
  let res: Response;
  try {
    res = await fetch(`https://api.mouser.com/api/v1/search/keyword?apiKey=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        SearchByKeywordRequest: { keyword, records, startingRecord: 0, searchOptions: "InStock", searchWithYourSignUpLanguage: "" },
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new HttpError(502, "SUPPLIER_UNREACHABLE", "Mouser could not be reached");
  }
  if (!res.ok) throw new HttpError(502, "SUPPLIER_ERROR", `Mouser returned HTTP ${res.status}`);
  const data = (await res.json()) as MouserResponse;
  if (data.Errors?.length) {
    throw new HttpError(502, "SUPPLIER_ERROR", `Mouser: ${data.Errors.map((e) => e.Message).filter(Boolean).join("; ") || "request rejected"}`);
  }
  const parts = data.SearchResults?.Parts ?? [];
  return {
    total: data.SearchResults?.NumberOfResult ?? parts.length,
    listings: parts.map((p) => ({
      sku: p.MouserPartNumber ?? "",
      manufacturer: p.Manufacturer ?? null,
      mpn: p.ManufacturerPartNumber ?? null,
      description: p.Description ?? null,
      url: p.ProductDetailUrl ?? null,
      datasheetUrl: p.DataSheetUrl || null,
      // "0" means out of stock, which is different from unknown.
      stock: p.AvailabilityInStock != null && /^\d+$/.test(p.AvailabilityInStock.trim()) ? Number(p.AvailabilityInStock.trim()) : null,
      moq: p.Min ? Number(p.Min) || null : null,
      priceBreaks: (p.PriceBreaks ?? [])
        .map((b) => ({ quantity: b.Quantity, unitPrice: parseMouserPrice(b.Price), currency: b.Currency }))
        .filter((b): b is { quantity: number; unitPrice: number; currency: string } => b.unitPrice !== null),
    })),
  };
}

/** Unit price at a quantity: the best price break the order qualifies for. */
export function unitPriceAt(listing: MouserListing, qty: number): { unitPrice: number; currency: string } | null {
  const eligible = listing.priceBreaks.filter((b) => b.quantity <= Math.max(qty, listing.moq ?? 1));
  const pick = eligible.sort((a, b) => b.quantity - a.quantity)[0] ?? listing.priceBreaks.sort((a, b) => a.quantity - b.quantity)[0];
  return pick ? { unitPrice: pick.unitPrice, currency: pick.currency } : null;
}
