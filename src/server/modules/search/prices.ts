/**
 * Reads prices that a page actually states, out of search excerpts.
 * Conservative on purpose: a currency sign or code must be next to the number,
 * and a page that states several different prices gives none (the page lists
 * many things; guessing which belongs to the tool would be inventing a price).
 */
const CURRENCY: Record<string, string> = {
  $: "USD", "US$": "USD", USD: "USD", "A$": "AUD", AUD: "AUD", "C$": "CAD", CAD: "CAD",
  "€": "EUR", EUR: "EUR", "£": "GBP", GBP: "GBP", "₦": "NGN", NGN: "NGN", "₹": "INR", INR: "INR",
};
const NUM = String.raw`(\d{1,3}(?:[, ]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;
const LEADING = new RegExp(String.raw`(US\$|A\$|C\$|[$€£₦₹]|\b(?:USD|EUR|GBP|NGN|INR|AUD|CAD)\b)\s?${NUM}`, "g");
const TRAILING = new RegExp(String.raw`${NUM}\s?(USD|EUR|GBP|NGN|INR|AUD|CAD)\b`, "g");

export interface FoundPrice {
  amount: number;
  currency: string;
  /** The words around it, for the person to check. */
  snippet: string;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

export function extractPrices(text: string): FoundPrice[] {
  const found: FoundPrice[] = [];
  const add = (num: string, cur: string, index: number, len: number) => {
    const amount = Number(num.replace(/[, ]/g, ""));
    const currency = CURRENCY[cur];
    if (!currency || !Number.isFinite(amount) || amount <= 0 || amount > 100_000) return;
    const snippet = clean(text.slice(Math.max(0, index - 60), Math.min(text.length, index + len + 60)));
    found.push({ amount, currency, snippet });
  };
  for (const m of text.matchAll(LEADING)) add(m[2]!, m[1]!, m.index!, m[0].length);
  for (const m of text.matchAll(TRAILING)) add(m[1]!, m[2]!, m.index!, m[0].length);
  // Distinct by currency and amount.
  const seen = new Set<string>();
  return found.filter((f) => {
    const k = `${f.currency}${f.amount}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** The one price a page states, or null if it states none or several. */
export function singlePrice(text: string): { price: FoundPrice | null; all: FoundPrice[] } {
  const all = extractPrices(text);
  return { price: all.length === 1 ? all[0]! : null, all };
}
