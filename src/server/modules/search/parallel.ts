import { HttpError } from "../../utils/index.js";

export interface SearchHit {
  url: string;
  title: string | null;
  /** YYYY-MM-DD when the page states one. */
  publishDate: string | null;
  excerpts: string[];
}
export interface SearchInput {
  /** What the person is trying to find, in plain language. */
  objective: string;
  /** 2-3 short keyword queries. */
  queries: string[];
  maxResults?: number;
}
/** Anything that can search the web. Parallel is the first; this is the seam plugins will use. */
export type SearchProvider = (apiKey: string, input: SearchInput) => Promise<SearchHit[]>;

interface ParallelResponse {
  results?: { url?: string; title?: string | null; publish_date?: string | null; excerpts?: string[] }[];
  error?: { message?: string };
}

/** Parallel Search API (POST /v1/search). Returns only what the API returned: URLs, titles, excerpts. */
export const searchParallel: SearchProvider = async (apiKey, input) => {
  let res: Response;
  try {
    res = await fetch("https://api.parallel.ai/v1/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey },
      body: JSON.stringify({
        objective: input.objective.slice(0, 2000),
        search_queries: input.queries.slice(0, 5).map((q) => q.slice(0, 200)),
        mode: "basic",
        max_chars_total: 12_000,
        advanced_settings: { max_results: input.maxResults ?? 6 },
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new HttpError(502, "SEARCH_UNREACHABLE", "The web search service could not be reached");
  }
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "SEARCH_KEY_REJECTED", "The search service rejected the API key. Check it in Settings.");
  if (res.status === 429) throw new HttpError(429, "SEARCH_RATE_LIMITED", "The search service is rate limiting this key. Try again shortly.");
  if (!res.ok) {
    let detail = "";
    try {
      detail = ((await res.json()) as ParallelResponse).error?.message ?? "";
    } catch { /* not JSON */ }
    throw new HttpError(502, "SEARCH_ERROR", `The search service returned HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
  }
  const data = (await res.json()) as ParallelResponse;
  return (data.results ?? [])
    .filter((r): r is { url: string; title?: string | null; publish_date?: string | null; excerpts?: string[] } => typeof r.url === "string" && /^https?:\/\//.test(r.url))
    .map((r) => ({ url: r.url, title: r.title ?? null, publishDate: r.publish_date ?? null, excerpts: (r.excerpts ?? []).filter((e) => typeof e === "string") }));
};
