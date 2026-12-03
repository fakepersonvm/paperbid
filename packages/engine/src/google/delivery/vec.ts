// OWNER: google-delivery. Fixed-index metric vectors for the hot serving loop (plain number arrays so they stay
// JSON-serializable inside the runtime accumulators). Converted to GOOGLE_METRIC_KEYS bags when rows are written.

import type { Metrics } from "../../core/types.ts";

export const MK = [
  "impressions",
  "clicks",
  "spend",
  "invalid_clicks",
  "top_impressions",
  "abs_top_impressions",
  "search_eligible_impressions",
  "search_lost_rank_impressions",
  "search_lost_budget_impressions",
  "search_exact_eligible_impressions",
  "search_exact_impressions",
  "conversions",
  "conversion_value",
  "all_conversions",
  "all_conversions_value",
  "new_customer_conversions",
  "new_customer_conversion_value",
  "video_views",
  "video_q25",
  "video_q50",
  "video_q75",
  "video_q100",
  "engagements",
  "content_eligible_impressions",
  "content_lost_budget_impressions",
  "view_through_conversions",
  "unique_users",
  "conversions_by_conv_time",
  "conversion_value_by_conv_time",
] as const;

export const N = MK.length;
export const I = Object.fromEntries(MK.map((k, i) => [k, i])) as { [K in (typeof MK)[number]]: number };

export type Vec = number[];
export const vec = (): Vec => new Array<number>(N).fill(0);

export function vadd(into: Vec, v: Vec, scale = 1): void {
  for (let i = 0; i < N; i++) {
    const x = v[i]!;
    if (x) into[i]! += x * scale;
  }
}

export function vacc(bag: Record<string, Vec>, key: string, v: Vec, scale = 1): void {
  const cur = bag[key];
  if (cur) vadd(cur, v, scale);
  else {
    const n = vec();
    vadd(n, v, scale);
    bag[key] = n;
  }
}

/** Metric subsets per grain (keep rows small). */
export const SUBSET_CORE = new Set(["impressions", "clicks", "spend", "conversions", "conversion_value", "all_conversions", "all_conversions_value", "top_impressions", "abs_top_impressions", "video_views", "view_through_conversions", "search_eligible_impressions", "search_lost_budget_impressions", "search_lost_rank_impressions", "engagements", "invalid_clicks"]);
export const SUBSET_KEYWORD = new Set(["impressions", "clicks", "spend", "conversions", "conversion_value", "all_conversions", "all_conversions_value", "top_impressions", "abs_top_impressions", "search_eligible_impressions", "search_lost_budget_impressions", "search_lost_rank_impressions", "search_exact_eligible_impressions", "search_exact_impressions", "invalid_clicks"]);
export const SUBSET_CONV = new Set(["conversions", "conversion_value", "all_conversions", "all_conversions_value"]);

export function toMetrics(v: Vec, subset?: Set<string>): Metrics {
  const m: Metrics = {};
  for (let i = 0; i < N; i++) {
    const x = v[i]!;
    if (!x) continue;
    const k = MK[i]!;
    if (subset && !subset.has(k)) continue;
    m[k] = x;
  }
  return m;
}
