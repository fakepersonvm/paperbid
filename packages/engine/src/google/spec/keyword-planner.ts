// OWNER: google-spec. Keyword Planner: entry points, idea columns, volume bucketing, refine filters, forecasts.
// Sources: SOURCES.keywordPlanner. Verified 2026-11.

import { VERIFIED, type Cited } from "./sources.ts";

export const KEYWORD_PLANNER = {
  entryPoints: [
    { id: "DISCOVER", label: "Discover new keywords", description: "Get keyword ideas that can help you reach people interested in your product or service" },
    { id: "VOLUME_FORECAST", label: "Get search volume and forecasts", description: "See search volume and other historical metrics for your keywords, as well as forecasts for how they might perform in the future" },
  ],
  discoverModes: [
    { id: "KEYWORDS", label: "Start with keywords", maxSeeds: 10 },
    { id: "WEBSITE", label: "Start with a website", scopes: ["Use the entire site", "Use only this page"] },
  ],
  ideaColumns: [
    { id: "keyword", label: "Keyword" },
    { id: "avgMonthlySearches", label: "Avg. monthly searches" },
    { id: "threeMonthChange", label: "Three month change" },
    { id: "yoyChange", label: "YoY change" },
    { id: "competition", label: "Competition" },
    { id: "competitionIndex", label: "Competition (indexed value)" },
    { id: "adImpressionShare", label: "Ad impression share" },
    { id: "topOfPageBidLow", label: "Top of page bid (low range)" },
    { id: "topOfPageBidHigh", label: "Top of page bid (high range)" },
    { id: "accountStatus", label: "Account status" },
  ],
  competitionLevels: ["Low", "Medium", "High"] as const,
  /** Competition index 0–100 -> level thresholds. */
  competitionThresholds: { low: 33, medium: 66 },
  /** Accounts with low spend see ranges instead of exact averages ("1K – 10K"). Sim: below this lifetime spend. */
  exactVolumeMinSpend: 100,
  volumeBuckets: [
    { max: 10, label: "0 – 10" },
    { max: 100, label: "10 – 100" },
    { max: 1_000, label: "100 – 1K" },
    { max: 10_000, label: "1K – 10K" },
    { max: 100_000, label: "10K – 100K" },
    { max: 1_000_000, label: "100K – 1M" },
    { max: 10_000_000, label: "1M – 10M" },
    { max: Infinity, label: "10M+" },
  ],
  /** Exact averages are rounded like Google (e.g. 10, 20, 30, 50, 70, 90, 110, 140, 170, 210, 260, 320, 390, 480, 590, 720, 880, 1,000, 1,300, 1,600, 1,900, 2,400 ...). */
  roundedVolumes: [0, 10, 20, 30, 40, 50, 70, 90, 110, 140, 170, 210, 260, 320, 390, 480, 590, 720, 880, 1_000, 1_300, 1_600, 1_900, 2_400, 2_900, 3_600, 4_400, 5_400, 6_600, 8_100, 9_900, 12_100, 14_800, 18_100, 22_200, 27_100, 33_100, 40_500, 49_500, 60_500, 74_000, 90_500, 110_000, 135_000, 165_000, 201_000, 246_000, 301_000, 368_000, 450_000, 550_000, 673_000, 823_000, 1_000_000, 1_220_000, 1_500_000, 1_830_000, 2_240_000, 2_740_000, 3_350_000, 4_090_000, 5_000_000, 6_120_000, 7_480_000, 9_140_000],
  /** Refine keywords filters. */
  refineGroups: ["Brand or Non-Brand", "Others"] as const,
  filters: ["Keyword text", "Exclude keywords in my account", "Exclude adult ideas", "Avg. monthly searches", "Competition", "Top of page bid", "Ad impression share"] as const,
  /** Historical metrics window: last 12 months; trends for 24 months in charts. */
  historyMonths: 12,
  /** Forecast metrics. */
  forecastMetrics: [
    { id: "conversions", label: "Conversions" },
    { id: "convValue", label: "Conv. value" },
    { id: "costPerConv", label: "Cost / conv." },
    { id: "clicks", label: "Clicks" },
    { id: "impressions", label: "Impressions" },
    { id: "cost", label: "Cost" },
    { id: "ctr", label: "CTR" },
    { id: "avgCpc", label: "Avg. CPC" },
  ],
  /** Forecasts default to next month. */
  defaultForecastPeriod: "NEXT_MONTH",
  /** Default targeting: United States, English, Google (no search partners). */
  defaults: { geoTargetConstantIds: [2840], languageConstantIds: [1000], network: "GOOGLE_SEARCH" as const },
  maxPlanKeywords: 10_000,
  cite: { source: "keywordPlanner", verified: VERIFIED, note: "Volume rounding ladder mirrors observed Keyword Planner values" } satisfies Cited,
} as const;

/** Map a raw monthly volume to the Google-style rounded value. */
export function roundSearchVolume(v: number): number {
  const ladder = KEYWORD_PLANNER.roundedVolumes;
  let best: number = ladder[0]!;
  for (const x of ladder) if (Math.abs(x - v) < Math.abs(best - v)) best = x;
  return v > ladder[ladder.length - 1]! ? Math.round(v / 100_000) * 100_000 : best;
}

/** Range label for low-spend accounts. */
export function searchVolumeRange(v: number): string {
  for (const b of KEYWORD_PLANNER.volumeBuckets) if (v <= b.max) return b.label;
  return "10M+";
}

export function competitionLevel(index: number): (typeof KEYWORD_PLANNER.competitionLevels)[number] {
  const t = KEYWORD_PLANNER.competitionThresholds;
  return index <= t.low ? "Low" : index <= t.medium ? "Medium" : "High";
}
