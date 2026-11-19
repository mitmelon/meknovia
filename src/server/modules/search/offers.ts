import type { Offer } from "@meknovia/shared";
import type { SearchHit } from "./parallel.js";
import { singlePrice } from "./prices.js";

const host = (url: string) => new URL(url).hostname.replace(/^www\./, "").slice(0, 80);
const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Turn web search hits into offers (TD-41): a price only when the page excerpt
 * states exactly one currency amount, always marked `search_result`, and never
 * chosen for the user. The description says where the price came from.
 */
export function webOffers(hits: SearchHit[], fallbackCurrency: string, retrievedAt: string, max = 5): Offer[] {
  const out: Offer[] = [];
  for (const h of hits) {
    if (out.length >= max) break;
    const text = h.excerpts.join("\n");
    const { price, all } = singlePrice(text);
    const title = h.title ? `${h.title}. ` : "";
    let description: string;
    if (price) description = `${title}Price read from a web search excerpt, not a checked listing: "${price.snippet}". Open the page to confirm.`;
    else if (all.length > 1) description = `${title}The page mentions several prices (${all.slice(0, 4).map((p) => `${p.currency} ${p.amount}`).join(", ")}); none was chosen for you.`;
    else description = `${title}${trunc(h.excerpts[0] ?? "No excerpt was returned.", 300)}`;
    out.push({
      supplier: host(h.url), sku: null, manufacturer: null, mpn: null,
      description: trunc(description, 400), url: h.url,
      unitPrice: price?.amount ?? null, currency: price?.currency ?? fallbackCurrency,
      stock: null, moq: null, provenance: "search_result", retrievedAt,
    });
  }
  return out;
}
