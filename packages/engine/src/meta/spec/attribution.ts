// OWNER: meta-spec. Attribution settings (ad set level) and reporting attribution windows.
//
// Sources (verified 2026-11):
// - Meta for Developers blog, "Ads Insights API metric availability updates" (2025-10-16):
//   7d_view and 28d_view removed from action_attribution_windows effective 2026-01-12.
//   Remaining: 1d_click, 7d_click, 28d_click, 1d_ev (engaged view), 1d_view. Unique-count and hourly
//   breakdowns limited to 13 months, frequency_value breakdown 6 months, totals 37 months.
//   https://developers.facebook.com/blog/post/2025/10/16/ads-insights-api-metric-availability-updates/
// - PPC Land, "Meta rewrites click attribution rules" (announced 2026-03-03, staged rollout from
//   late March 2026): click-through counts only link clicks for website / in-store conversion goals;
//   other interactions (likes, shares, saves, video engaged views >= 5s) move to "engage-through".
//   https://ppc.land/meta-rewrites-click-attribution-rules-finally-aligning-with-google-analytics/
// - Jon Loomer, "How Meta Ads Attribution Works in 2026": ad set options are click-through 1 or 7 days
//   (default 7), engage-through 1 day or none (default 1), view-through 1 day or none (default 1);
//   attribution model Standard (default) or Incremental (launched April 2025); with Incremental the
//   windows can't be edited; 28-day click only via "Compare attribution settings".
//   https://www.jonloomer.com/meta-ads-attribution-2026/

export const META_ATTRIBUTION_MODELS = ["STANDARD", "INCREMENTAL"] as const;
export type MetaAttributionModel = (typeof META_ATTRIBUTION_MODELS)[number];

export const ATTRIBUTION_MODEL_INFO: Record<MetaAttributionModel, { label: string; description: string }> = {
  STANDARD: { label: "Standard", description: "Optimize ad delivery for a selected time window and engagement type based on your attribution settings." },
  INCREMENTAL: { label: "Incremental", description: "Optimize ad delivery for conversions that wouldn't have happened without your ads." },
};

export const CLICK_THROUGH_OPTIONS = [1, 7] as const;
export const ENGAGE_THROUGH_OPTIONS = [0, 1] as const; // 0 = "None"
export const VIEW_THROUGH_OPTIONS = [0, 1] as const; // 0 = "None"

export interface MetaAttributionSettingSpec {
  model: MetaAttributionModel;
  clickThroughDays: (typeof CLICK_THROUGH_OPTIONS)[number];
  engageThroughDays: (typeof ENGAGE_THROUGH_OPTIONS)[number];
  viewThroughDays: (typeof VIEW_THROUGH_OPTIONS)[number];
}

export const DEFAULT_ATTRIBUTION: MetaAttributionSettingSpec = { model: "STANDARD", clickThroughDays: 7, engageThroughDays: 1, viewThroughDays: 1 };

/** Reporting windows (Insights API action_attribution_windows). Stored stat metric keys use these
 * suffixes, e.g. "purchases@7d_click". See spec/metrics.ts and model.attrKey(). */
export const META_ATTRIBUTION_WINDOWS = ["1d_click", "7d_click", "28d_click", "1d_ev", "1d_view"] as const;
export type MetaAttributionWindow = (typeof META_ATTRIBUTION_WINDOWS)[number];

export const ATTRIBUTION_WINDOW_LABELS: Record<MetaAttributionWindow, string> = {
  "1d_click": "1-day click",
  "7d_click": "7-day click",
  "28d_click": "28-day click",
  "1d_ev": "1-day engage-through",
  "1d_view": "1-day view",
};

/** Windows removed 2026-01-12. Requesting them returns no data (silently zero), like the real API. */
export const DEPRECATED_ATTRIBUTION_WINDOWS = ["7d_view", "28d_view"] as const;

/** Which reporting windows an ad set's attribution setting includes ("Results" uses these). */
export function windowsForSetting(s: MetaAttributionSettingSpec): MetaAttributionWindow[] {
  const out: MetaAttributionWindow[] = [s.clickThroughDays === 1 ? "1d_click" : "7d_click"];
  if (s.engageThroughDays === 1) out.push("1d_ev");
  if (s.viewThroughDays === 1) out.push("1d_view");
  return out;
}

/** Human string as shown in the "Attribution setting" column, e.g. "7-day click, 1-day engage-through or 1-day view". */
export function attributionSettingLabel(s: MetaAttributionSettingSpec): string {
  if (s.model === "INCREMENTAL") return "Incremental attribution";
  const parts = [`${s.clickThroughDays}-day click`];
  if (s.engageThroughDays) parts.push("1-day engage-through");
  if (s.viewThroughDays) parts.push("1-day view");
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} or ${parts.at(-1)}`;
}

/** Engaged-view threshold for video (seconds of playback), lowered from 10s to 5s in March 2026. */
export const ENGAGED_VIEW_MIN_SECONDS = 5;

/** Click attribution counts only link clicks for these conversion locations (March 2026 change). */
export const LINK_CLICK_ONLY_CLICK_ATTRIBUTION_LOCATIONS = ["WEBSITE", "WEBSITE_AND_IN_STORE", "WEBSITE_AND_APP"] as const;

/** Reporting by impression time vs conversion time (Insights action_report_time). Ads Manager default: impression. */
export const ACTION_REPORT_TIMES = ["impression", "conversion", "mixed"] as const;
export type MetaActionReportTime = (typeof ACTION_REPORT_TIMES)[number];

/** Data retention limits for insights (months). */
export const INSIGHTS_RETENTION_MONTHS = { totals: 37, uniqueAndHourlyBreakdowns: 13, frequencyBreakdown: 6 } as const;
