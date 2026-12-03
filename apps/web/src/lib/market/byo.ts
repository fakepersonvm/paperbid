// OWNER: market team. Bring-your-own business: build a real-market Brand from DataForSEO data.
//
//   buildByoBrand(input, creds) -> Promise<Brand>
//
// Calls (live mode, ~$0.19 total; observed 2026-11-29: $0.09 per Google Ads task, $0.0132 per Labs task):
//   keywords_data/google_ads/keywords_for_keywords/live  ideas + volume/bids for the seed keywords
//   keywords_data/google_ads/keywords_for_site/live      keywords Google associates with the website
//   dataforseo_labs/google/competitors_domain/live       domains competing for the same keywords
// The Meta audience profile, funnel, seasonality defaults, creatives and policy notes are derived
// from the vertical (engine completeBrand). The result is a FullBrand ready for `brand.add {brand}`.
// Credentials come from the caller (see ./keys.ts) and are never put in the Brand or logged.
//
// Response shapes verified against live calls on 2026-11-29 (see docs/market.md).

import type { Brand } from "@paperbid/engine";
// The market helpers come from the engine's "./market" package export (the root only has the `market` namespace).
import {
  FICTIONAL_BRANDS,
  GLOBAL_WASTE,
  VERTICALS,
  completeBrand,
  inferIntent,
  keywordSimilarity,
  normalizeKeyword,
  normalizeVertical,
  roundVolume,
  slugify,
  type Competitor,
  type KeywordData,
} from "@paperbid/engine/market";
import { ALLOWED_ENDPOINTS, DataForSeoError, dataForSeoPost, firstResult, type DataForSeoCreds, type DataForSeoEndpoint, type PostOptions } from "./dataforseo";

export interface ByoInput {
  name: string;
  website: string;
  description: string;
  vertical: string;
  aov: number;
  seedKeywords: string[];
  /** Google geo target id (DataForSEO location_code). Defaults to 2840 (United States). */
  locationCode?: number;
}

export interface ByoOptions extends Pick<PostOptions, "signal" | "fetchImpl" | "viaProxy"> {
  /** Progress callback for the onboarding UI. */
  onProgress?: (p: { step: string; done: number; total: number }) => void;
  /** Max keywords kept in the brand's universe (default 250). */
  maxKeywords?: number;
}

/** Locations offered in the BYO form. Ids verified against Google Ads geotargets-2026-10-06.csv. */
export const LOCATION_OPTIONS: { code: number; name: string; country: number; kind: "Country" | "City" }[] = [
  { code: 2840, name: "United States", country: 2840, kind: "Country" },
  { code: 2124, name: "Canada", country: 2124, kind: "Country" },
  { code: 2826, name: "United Kingdom", country: 2826, kind: "Country" },
  { code: 2036, name: "Australia", country: 2036, kind: "Country" },
  { code: 1015254, name: "Atlanta, Georgia", country: 2840, kind: "City" },
  { code: 1026201, name: "Austin, Texas", country: 2840, kind: "City" },
  { code: 1021048, name: "Charlotte, North Carolina", country: 2840, kind: "City" },
  { code: 1016367, name: "Chicago, Illinois", country: 2840, kind: "City" },
  { code: 1026339, name: "Dallas, Texas", country: 2840, kind: "City" },
  { code: 1014485, name: "Denver, Colorado", country: 2840, kind: "City" },
  { code: 1026481, name: "Houston, Texas", country: 2840, kind: "City" },
  { code: 1013962, name: "Los Angeles, California", country: 2840, kind: "City" },
  { code: 1015116, name: "Miami, Florida", country: 2840, kind: "City" },
  { code: 1023191, name: "New York, New York", country: 2840, kind: "City" },
  { code: 1013462, name: "Phoenix, Arizona", country: 2840, kind: "City" },
  { code: 1014221, name: "San Francisco, California", country: 2840, kind: "City" },
  { code: 1027744, name: "Seattle, Washington", country: 2840, kind: "City" },
];

/** Big generic sites that show up as "competitors" in organic overlap but aren't ad competitors. */
const GENERIC_DOMAINS = new Set([
  "amazon.com", "wikipedia.org", "youtube.com", "reddit.com", "facebook.com", "instagram.com", "pinterest.com", "linkedin.com", "tiktok.com", "x.com", "twitter.com",
  "quora.com", "medium.com", "yelp.com", "bbb.org", "angi.com", "homeadvisor.com", "thumbtack.com", "houzz.com", "homedepot.com", "lowes.com", "walmart.com", "target.com",
  "ebay.com", "etsy.com", "bestbuy.com", "costco.com", "wikihow.com", "stackexchange.com", "thespruce.com", "familyhandyman.com", "justanswer.com", "forbes.com",
  "nerdwallet.com", "bankrate.com", "investopedia.com", "healthline.com", "webmd.com", "mayoclinic.org", "nih.gov", "tripadvisor.com", "doordash.com", "ubereats.com",
  "grubhub.com", "indeed.com", "glassdoor.com", "ziprecruiter.com", "nytimes.com", "cnet.com", "apple.com", "google.com", "microsoft.com", "g2.com", "capterra.com",
  "trustpilot.com", "zillow.com", "realtor.com", "redfin.com", "chewy.com", "petsmart.com", "petco.com", "udemy.com", "coursera.org", "skillshare.com",
]);

const LABS_COUNTRIES = new Set([2840, 2124, 2826, 2036]);

interface KwRow {
  keyword: string;
  search_volume: number | null;
  competition: "LOW" | "MEDIUM" | "HIGH" | null;
  competition_index: number | null;
  low_top_of_page_bid: number | null;
  high_top_of_page_bid: number | null;
  cpc: number | null;
  monthly_searches: { year: number; month: number; search_volume: number | null }[] | null;
}

interface MetricsBlock {
  etv?: number;
  count?: number;
  estimated_paid_traffic_cost?: number;
}

interface CompetitorItem {
  domain: string;
  avg_position?: number;
  intersections?: number;
  full_domain_metrics?: { organic?: MetricsBlock; paid?: MetricsBlock };
  metrics?: { organic?: MetricsBlock; paid?: MetricsBlock };
}

export class ByoError extends Error {
  readonly code: string | number;
  constructor(code: string | number, message: string) {
    super(message);
    this.name = "ByoError";
    this.code = code;
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function domainOf(website: string): string {
  try {
    const u = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
    return u.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/** Estimated DataForSEO cost (USD) of building a BYO brand with these inputs. */
export function byoCostEstimate(input: Pick<ByoInput, "website" | "seedKeywords">): number {
  const domain = domainOf(input.website);
  let c = 0;
  if (input.seedKeywords.some((s) => s.trim())) c += ALLOWED_ENDPOINTS["keywords_data/google_ads/keywords_for_keywords/live"].costUsd;
  if (domain) c += ALLOWED_ENDPOINTS["keywords_data/google_ads/keywords_for_site/live"].costUsd + ALLOWED_ENDPOINTS["dataforseo_labs/google/competitors_domain/live"].costUsd;
  return r2(c);
}

function seasonalityFrom(ms: KwRow["monthly_searches"]): number[] | undefined {
  if (!ms?.length) return undefined;
  const byMonth = new Array<number>(12).fill(0);
  const counts = new Array<number>(12).fill(0);
  for (const m of ms) {
    if (m.month >= 1 && m.month <= 12 && typeof m.search_volume === "number") {
      byMonth[m.month - 1]! += m.search_volume;
      counts[m.month - 1]! += 1;
    }
  }
  const avg = byMonth.map((v, i) => (counts[i] ? v / counts[i]! : 0));
  const mean = avg.reduce((a, b) => a + b, 0) / 12;
  // Low-volume keywords have noisy, bucketed monthly data: fall back to the vertical curve.
  if (mean < 50 || counts.some((c) => c === 0)) return undefined;
  return avg.map((v) => r2(v / mean));
}

/** Keyword Planner sometimes returns odd close-variant strings like "plumber near me near me". */
function hasRepeatedPhrase(text: string): boolean {
  const t = text.split(" ");
  for (let i = 1; i < t.length; i++) if (t[i] === t[i - 1]) return true;
  const bigrams = new Set<string>();
  for (let i = 1; i < t.length; i++) {
    const b = t[i - 1] + " " + t[i];
    if (bigrams.has(b)) return true;
    bigrams.add(b);
  }
  return false;
}

function titleFromDomain(d: string): string {
  const base = d.replace(/\.(com|net|org|co|io|app|us|biz|info)(\.[a-z]{2})?$/, "").replace(/[-_.]+/g, " ");
  return base.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60) || d;
}

async function call<T>(endpoint: DataForSeoEndpoint, task: Record<string, unknown>, creds: DataForSeoCreds, opts: ByoOptions): Promise<{ rows: T[]; cost: number }> {
  const res = await dataForSeoPost<T>(endpoint, [task], creds, opts);
  return { rows: firstResult(res, endpoint), cost: res.cost ?? 0 };
}

/**
 * Build a bring-your-own Brand from live DataForSEO data. Throws ByoError (bad input) or
 * DataForSeoError (auth, balance, API) with a message ready to show in the UI.
 */
export async function buildByoBrand(input: ByoInput, creds: DataForSeoCreds, opts: ByoOptions = {}): Promise<Brand> {
  const name = input.name.trim();
  if (!name) throw new ByoError("name", "Enter your business name.");
  if (!(input.aov > 0)) throw new ByoError("aov", "Enter your average order or lead value in USD.");
  const seeds = [...new Set(input.seedKeywords.map(normalizeKeyword).filter(Boolean))].slice(0, 20);
  const domain = domainOf(input.website);
  if (!seeds.length && !domain) throw new ByoError("seedKeywords", "Add at least one seed keyword or your website.");
  const vertical = normalizeVertical(input.vertical || input.description);
  const v = VERTICALS[vertical];
  const locationCode = input.locationCode ?? 2840;
  const loc = LOCATION_OPTIONS.find((l) => l.code === locationCode);
  const labsLocation = loc?.country ?? (LABS_COUNTRIES.has(locationCode) ? locationCode : 2840);
  const maxKeywords = clamp(opts.maxKeywords ?? 250, 20, 1000);

  const jobs: { step: string; endpoint: DataForSeoEndpoint; task: Record<string, unknown> }[] = [];
  if (seeds.length)
    jobs.push({ step: "Finding keyword ideas", endpoint: "keywords_data/google_ads/keywords_for_keywords/live", task: { keywords: seeds, location_code: locationCode, language_code: "en", sort_by: "relevance", include_adult_keywords: false } });
  if (domain) {
    jobs.push({ step: "Reading keywords for your website", endpoint: "keywords_data/google_ads/keywords_for_site/live", task: { target: domain, target_type: "site", location_code: locationCode, language_code: "en", sort_by: "search_volume", include_adult_keywords: false } });
    jobs.push({ step: "Finding competitor domains", endpoint: "dataforseo_labs/google/competitors_domain/live", task: { target: domain, location_code: labsLocation, language_code: "en", limit: 20, exclude_top_domains: true } });
  }
  let done = 0;
  opts.onProgress?.({ step: "Contacting DataForSEO", done, total: jobs.length });
  const settled = await Promise.allSettled(
    jobs.map(async (j) => {
      const r = await call<unknown>(j.endpoint, j.task, creds, opts);
      opts.onProgress?.({ step: j.step, done: ++done, total: jobs.length });
      return { ...j, ...r };
    }),
  );
  // Auth / balance problems fail the whole build; partial endpoint failures are tolerated.
  for (const s of settled) {
    if (s.status === "rejected") {
      const e = s.reason as unknown;
      if ((e as Error)?.name === "AbortError") throw e;
      if (e instanceof DataForSeoError && [40100, 40200, 40210, 40202].includes(Number(e.code))) throw e;
    }
  }
  const ok = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  if (!ok.length) {
    const first = settled.find((s) => s.status === "rejected") as PromiseRejectedResult | undefined;
    throw first?.reason instanceof Error ? first.reason : new ByoError("dataforseo", "DataForSEO didn't return any data. Try different seed keywords.");
  }
  const cost = ok.reduce((a, r) => a + r.cost, 0);

  // ---- Keywords ----
  const rows = new Map<string, { row: KwRow; fromSite: boolean; fromSeeds: boolean }>();
  for (const r of ok) {
    if (r.endpoint === "dataforseo_labs/google/competitors_domain/live") continue;
    for (const row of r.rows as KwRow[]) {
      const text = normalizeKeyword(row.keyword ?? "");
      if (!text || text.length > 80 || text.split(" ").length > 10 || hasRepeatedPhrase(text)) continue;
      const prev = rows.get(text);
      if (prev) {
        prev.fromSite ||= r.endpoint.includes("for_site");
        prev.fromSeeds ||= r.endpoint.includes("for_keywords");
      } else rows.set(text, { row, fromSite: r.endpoint.includes("for_site"), fromSeeds: r.endpoint.includes("for_keywords") });
    }
  }
  for (const s of seeds) if (!rows.has(s)) rows.set(s, { row: { keyword: s, search_volume: 0, competition: null, competition_index: null, low_top_of_page_bid: null, high_top_of_page_bid: null, cpc: null, monthly_searches: null }, fromSite: false, fromSeeds: true });

  const nameTokens = normalizeKeyword(name).split(" ").filter((t) => t.length > 2);
  const scored = [...rows.entries()].map(([text, { row, fromSite, fromSeeds }]) => {
    const rel = seeds.length ? Math.max(0, ...seeds.map((s) => Math.max(keywordSimilarity(s, text), (" " + text + " ").includes(" " + s + " ") ? 0.8 : 0))) : 0.5;
    const branded = nameTokens.length > 0 && nameTokens.every((t) => text.includes(t));
    const vol = row.search_volume ?? 0;
    const isSeed = seeds.includes(text);
    const score = (isSeed ? 10 : 0) + (branded ? 4 : 0) + rel * 2.2 + (fromSite ? 0.5 : 0) + Math.log10(vol + 10) * (fromSeeds || fromSite ? 1 : 0.6);
    return { text, row, rel, branded, fromSite, vol, isSeed, score };
  });
  const kept = scored
    .filter((k) => k.isSeed || k.branded || k.vol >= 10)
    .sort((a, b) => b.score - a.score || (a.text < b.text ? -1 : 1))
    .slice(0, maxKeywords);

  const keywords: (Partial<KeywordData> & { text: string })[] = kept.map((k) => {
    const intent = k.branded ? "navigational" : inferIntent(k.text);
    const high = k.row.high_top_of_page_bid ?? (k.row.cpc ? k.row.cpc * 1.6 : v.google.cpc * 1.4);
    const low = k.row.low_top_of_page_bid ?? Math.min(high * 0.3, k.row.cpc ?? high * 0.3);
    let lp = clamp(0.45 + 0.5 * k.rel + (k.fromSite ? 0.1 : 0), 0.2, 0.97);
    if (intent === "informational") lp *= 0.55;
    if (k.branded) lp = 0.97;
    return {
      text: k.text,
      monthlyVolume: roundVolume(Math.max(k.isSeed ? 10 : 0, k.vol)),
      lowTopBid: r2(Math.max(0.05, low)),
      highTopBid: r2(Math.max(0.1, high)),
      ...(k.row.competition ? { competition: k.row.competition } : {}),
      ...(typeof k.row.competition_index === "number" ? { competitionIndex: k.row.competition_index } : {}),
      intent,
      branded: k.branded,
      lpRelevance: r2(lp),
      ...(seasonalityFrom(k.row.monthly_searches) ? { seasonality: seasonalityFrom(k.row.monthly_searches) } : {}),
    };
  });

  // ---- Competitors ----
  const compRows = ok.find((r) => r.endpoint === "dataforseo_labs/google/competitors_domain/live");
  const items = ((compRows?.rows[0] as { items?: CompetitorItem[] } | undefined)?.items ?? []).filter(
    (i) => i.domain && i.domain !== domain && !i.domain.endsWith("." + domain) && !GENERIC_DOMAINS.has(i.domain.replace(/^www\./, "")) && !/\.(gov|edu)$/.test(i.domain),
  );
  const maxInter = Math.max(1, ...items.map((i) => i.intersections ?? 0));
  const metaRatio = v.businessModel === "ecommerce" || v.businessModel === "subscription_ecommerce" || v.businessModel === "app" ? 1.6 : v.businessModel === "saas" ? 0.4 : 0.35;
  const competitors: Competitor[] = items
    .sort((a, b) => (b.full_domain_metrics?.paid?.count ?? 0) * 0.002 + (b.intersections ?? 0) / maxInter - ((a.full_domain_metrics?.paid?.count ?? 0) * 0.002 + (a.intersections ?? 0) / maxInter))
    .slice(0, 5)
    .map((i) => {
      const paid = i.full_domain_metrics?.paid ?? {};
      const paidCount = paid.count ?? 0;
      const google = Math.round(clamp(paid.estimated_paid_traffic_cost ?? 0, 0, 50_000_000));
      return {
        id: slugify(i.domain),
        name: titleFromDomain(i.domain),
        domain: i.domain,
        aggressiveness: r2(clamp(0.25 + (0.6 * paidCount) / (paidCount + 300), 0.2, 0.9)),
        monthlyBudget: { google, meta: Math.round(google * metaRatio) },
        positioning: "brand",
        bidsOnYourBrand: false,
        overlap: r2(clamp(0.15 + ((i.intersections ?? 0) / maxInter) * 0.7, 0.1, 0.9)),
      };
    });

  // ---- Waste themes from the vertical template ----
  const tpl = FICTIONAL_BRANDS.find((b) => b.vertical === vertical);
  const wasteThemes = tpl?.google.wasteThemes.filter((w) => w.modifier !== "near me" || !(v.businessModel === "local_service" || v.businessModel === "local_venue")) ?? GLOBAL_WASTE.filter((w) => w.gen).map(({ modifier, reason, relevance }) => ({ modifier, reason, relevance }));
  const id = slugify(name);

  const brand = completeBrand({
    id,
    name,
    source: "byo",
    vertical,
    description: input.description.trim(),
    website: input.website.trim() ? (/^https?:\/\//i.test(input.website.trim()) ? input.website.trim() : `https://${input.website.trim()}`) : "",
    aov: input.aov,
    competitors,
    google: {
      locationCode,
      locationName: loc?.name ?? `Location ${locationCode}`,
      keywords: keywords as KeywordData[],
      wasteThemes,
      suggestedNegatives: tpl?.google.suggestedNegatives ?? ["jobs", "salary", "free", "diy", "how to"],
    } as Brand["google"],
    dataSource: {
      provider: "dataforseo",
      fetchedAt: new Date().toISOString(),
      locationCode,
      endpoints: ok.map((r) => r.endpoint),
      costUsd: r2(cost),
    },
  });
  return brand;
}
