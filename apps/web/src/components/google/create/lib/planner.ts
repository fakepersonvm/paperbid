// Keyword Planner for the UI: idea rows (Avg. monthly searches, Three month change, YoY change, Competition,
// Top of page bid low/high) built on the market keyword universe, and forecasts with a bid curve from the engine
// query google.keywordPlanner.forecast (so forecasts use the same auction model as delivery). Source: https://support.google.com/google-ads/answer/7337243 ,
// https://support.google.com/google-ads/answer/3022575 (forecasts). Verified 2026-11. OWNER: google ui-create.
import { query, type SimState } from "@paperbid/engine";
import { KEYWORD_PLANNER, competitionLevel, keywordIdeas, roundSearchVolume, searchVolumeRange, type Brand, type KeywordMatchType } from "./engine.ts";

export interface IdeaRow {
  keyword: string;
  avgMonthlySearches: number;
  volumeLabel: string;
  threeMonthChange: number | null;
  yoyChange: number | null;
  competition: "Low" | "Medium" | "High";
  competitionIndex: number;
  topOfPageBidLow: number;
  topOfPageBidHigh: number;
  branded: boolean;
  theme: string;
  inAccount: boolean;
  /** 12 monthly volumes, oldest first (trend sparkline). */
  monthly: number[];
}

const MONTHS = 12;

/** Seasonality index for a month 0-11 (keyword's own, brand's, or flat). */
function seasonIndex(brand: Brand, kwSeason: number[] | undefined, month: number): number {
  const s = kwSeason ?? (brand.seasonality as { monthly?: number[] } | undefined)?.monthly;
  return s && s.length === 12 ? s[month]! : 1;
}

/** Monthly search volumes for the last 12 months ending the month before `today`. */
export function monthlyVolumes(brand: Brand, base: number, kwSeason: number[] | undefined, today: string): number[] {
  const m = Number(today.slice(5, 7)) - 1;
  const out: number[] = [];
  for (let i = MONTHS; i >= 1; i--) {
    const month = (m - i + 24) % 12;
    out.push(Math.max(0, Math.round(base * seasonIndex(brand, kwSeason, month))));
  }
  return out;
}

export function ideaRows(brand: Brand, seeds: string[], opts: { today: string; exactVolumes: boolean; accountKeywords?: Set<string>; includeBrand?: boolean; limit?: number }): IdeaRow[] {
  const ideas = keywordIdeas(brand, seeds, { limit: opts.limit ?? 150, includeBrand: opts.includeBrand ?? true });
  return ideas.map((k) => {
    const monthly = monthlyVolumes(brand, k.monthlyVolume, k.seasonality, opts.today);
    const last = monthly[MONTHS - 1]!;
    const threeAgo = monthly[MONTHS - 4]!;
    const yearAgo = Math.round(last * (0.85 + ((k.text.length * 7) % 30) / 100));
    return {
      keyword: k.text,
      avgMonthlySearches: roundSearchVolume(k.monthlyVolume),
      volumeLabel: opts.exactVolumes ? roundSearchVolume(k.monthlyVolume).toLocaleString("en-US") : searchVolumeRange(k.monthlyVolume),
      threeMonthChange: threeAgo ? Math.round(((last - threeAgo) / threeAgo) * 100) : null,
      yoyChange: yearAgo ? Math.round(((last - yearAgo) / yearAgo) * 100) : null,
      competition: competitionLevel(k.competitionIndex),
      competitionIndex: Math.round(k.competitionIndex),
      topOfPageBidLow: Math.round(k.lowTopBid * 100) / 100,
      topOfPageBidHigh: Math.round(k.highTopBid * 100) / 100,
      branded: k.branded,
      theme: k.theme,
      inAccount: opts.accountKeywords?.has(k.text.toLowerCase()) ?? false,
      monthly,
    };
  });
}

/** Seeds from a website URL: the brand's top non-brand themes when the URL is on the brand's domain. */
export function seedsFromUrl(brand: Brand, url: string): string[] {
  const host = (() => {
    try {
      return new URL(/^https?:/.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "");
    } catch {
      return url;
    }
  })();
  const own = brand.website.includes(host) || (brand.identity?.domain ?? "").includes(host);
  const kws = (brand.google?.keywords ?? []).filter((k) => !k.branded);
  const path = url.split(host)[1] ?? "";
  const pathWords = path.split(/[/\-_?=&]+/).filter((w) => w.length > 2);
  if (pathWords.length) return pathWords.slice(0, 3);
  return own ? [...new Set(kws.map((k) => k.theme))].slice(0, 5) : [host.split(".")[0] ?? host];
}

export interface PlanKeyword {
  text: string;
  matchType: KeywordMatchType;
  maxCpc: number | null;
}

export interface ForecastRow {
  text: string;
  matchType: KeywordMatchType;
  impressions: number;
  clicks: number;
  cost: number;
  ctr: number | null;
  avgCpc: number | null;
  conversions: number;
  convValue: number;
  costPerConv: number | null;
}

export interface ForecastResult {
  rows: ForecastRow[];
  totals: Omit<ForecastRow, "text" | "matchType">;
  /** Bid curve points (max CPC -> clicks, cost and conversions for the forecast period) for the forecast chart. */
  curve: Array<{ maxCpc: number; clicks: number; cost: number; conversions: number }>;
  days: number;
}

export interface ForecastInput {
  customerId: string;
  keywords: PlanKeyword[];
  negatives?: Array<{ text: string; matchType: "BROAD" | "PHRASE" | "EXACT" }>;
  geoTargetConstantIds?: number[];
  languageConstantIds?: number[];
  network?: "GOOGLE_SEARCH" | "GOOGLE_SEARCH_AND_PARTNERS";
  bidStrategy: "MANUAL_CPC" | "MAXIMIZE_CLICKS" | "MAXIMIZE_CONVERSIONS";
  maxCpc: number | null;
  dailyBudget: number | null;
  conversionRate?: number | null;
  conversionValue?: number | null;
  forecastStart: string;
  forecastEnd: string;
}

/** Parameters for the engine query google.keywordPlanner.forecast (inline plan, keywords in plan order). */
export function forecastQueryParams(f: ForecastInput): Record<string, unknown> {
  return {
    customerId: f.customerId,
    keywords: f.keywords.map((k) => ({ text: k.text, matchType: k.matchType, maxCpc: k.maxCpc })),
    ...(f.negatives?.length ? { negativeKeywords: f.negatives } : {}),
    ...(f.geoTargetConstantIds?.length ? { geoTargetConstantIds: f.geoTargetConstantIds } : {}),
    ...(f.languageConstantIds?.length ? { languageConstantIds: f.languageConstantIds } : {}),
    ...(f.network ? { network: f.network } : {}),
    bidStrategy: { type: f.bidStrategy, maxCpc: f.maxCpc, dailyBudget: f.dailyBudget, targetCpa: null },
    forecastStart: f.forecastStart,
    forecastEnd: f.forecastEnd,
    conversionRate: f.conversionRate ?? null,
    conversionValue: f.conversionValue ?? null,
  };
}

interface EngineTotals {
  impressions: number;
  clicks: number;
  cost: number;
  conversions: number;
  convValue: number;
  ctr: number | null;
  avgCpc: number | null;
  costPerConv: number | null;
}

/** Output of google.keywordPlanner.forecast (packages/engine/src/google/reporting/planner.ts runForecast). */
export interface EngineForecast {
  error?: string;
  forecastPeriod?: { from: string; to: string; days: number };
  keywords: Array<EngineTotals & { adGroup: string; keyword: string; matchType: KeywordMatchType }>;
  totals: EngineTotals | null;
  bidCurve: Array<EngineTotals & { bidMultiplier: number; maxCpc: number }>;
}

/** Map the engine forecast to the table/chart shape. Rows keep the plan's keyword order and original text. */
export function forecastFromEngine(raw: EngineForecast | null, keywords: readonly PlanKeyword[]): ForecastResult | null {
  if (!raw || raw.error || !raw.totals) return null;
  const rows: ForecastRow[] = keywords.map((k, i) => {
    const r = raw.keywords[i];
    return { text: k.text, matchType: k.matchType, impressions: r?.impressions ?? 0, clicks: r?.clicks ?? 0, cost: r?.cost ?? 0, ctr: r?.ctr ?? null, avgCpc: r?.avgCpc ?? null, conversions: r?.conversions ?? 0, convValue: r?.convValue ?? 0, costPerConv: r?.costPerConv ?? null };
  });
  const t = raw.totals;
  return {
    rows,
    totals: { impressions: t.impressions, clicks: t.clicks, cost: t.cost, ctr: t.ctr, avgCpc: t.avgCpc, conversions: t.conversions, convValue: t.convValue, costPerConv: t.costPerConv },
    curve: raw.bidCurve.map((p) => ({ maxCpc: p.maxCpc, clicks: p.clicks, cost: p.cost, conversions: Math.round(p.conversions * 10) / 10 })),
    days: raw.forecastPeriod?.days ?? 0,
  };
}

/**
 * Keyword Planner forecast from the engine (google.keywordPlanner.forecast): the same auction ladders, seasonality
 * and market cost index that delivery uses, budget-capped like Google's forecasts. Returns null when the query
 * isn't available or the account has no brand.
 */
export function engineForecast(state: SimState, f: ForecastInput): ForecastResult | null {
  if (!f.keywords.length) return null;
  try {
    return forecastFromEngine(query<EngineForecast>(state, "google.keywordPlanner.forecast", forecastQueryParams(f)), f.keywords);
  } catch {
    return null;
  }
}

export const PLANNER_DEFAULTS = KEYWORD_PLANNER.defaults;
