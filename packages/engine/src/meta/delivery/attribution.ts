// OWNER: meta delivery team. Conversion lag, attribution windows and reporting delay.
//
// Model (see delivery/README.md):
// - When an ad delivers, the conversions it will eventually cause are drawn immediately and split into
//   the reporting windows: "@1d_click" ⊂ "@7d_click" ⊂ "@28d_click" (cumulative click windows, by the
//   lag between click and conversion), "@1d_ev" (engage-through) and "@1d_view" (view-through).
// - Rows are dated by IMPRESSION date (Ads Manager default action_report_time=impression) and store
//   the eventual totals. Reporting reveals them over the following hours/days with the brand's lag
//   curve plus the platform's processing delay, so yesterday's purchases keep growing like they do in
//   Ads Manager. With settings.reportingDelay=false everything is visible immediately.
// Lag curves come from the brand (market/benchmarks.ts LAG_*): share of conversions by day after click.
// REPORTING_DELAY (spec/reporting.ts) sets processing delays: click conversions ~1h, view-through ~6h.

import { UTC_ZONE, zonedStartOfDay, type ISODate, type ISODateTime } from "../../core/time.ts";
import type { FullBrand } from "../../market/types.ts";
import { REPORTING_DELAY } from "../spec/reporting.ts";
import type { MetaAttributionWindow } from "../spec/attribution.ts";
import { clamp } from "./util.ts";

export const WINDOW_HOURS: Record<MetaAttributionWindow, number> = {
  "1d_click": 24,
  "7d_click": 168,
  "28d_click": 672,
  "1d_ev": 24,
  "1d_view": 24,
};

const lagCurves = new WeakMap<object, (h: number) => number>();

/** Cumulative share of (28-day) click conversions that happened within `h` hours of the click. */
export function lagCdf(brand: FullBrand): (h: number) => number {
  const key = brand.conversionLag;
  let f = lagCurves.get(key);
  if (f) return f;
  const byDay = brand.conversionLag.byDay.slice(0, 28);
  const total = byDay.reduce((a, b) => a + b, 0) || 1;
  const days = byDay.map((d) => d / total);
  const same = Math.min(days[0] ?? 0, brand.conversionLag.sameSessionShare);
  f = (h: number) => {
    if (h <= 0) return 0;
    if (h >= 672) return 1;
    let c = 0;
    // Day 0: the same-session share lands within the first hour, the rest spreads over the day.
    const d0 = days[0] ?? 0;
    c += same * Math.min(1, h);
    c += (d0 - same) * clamp((h - 1) / 23, 0, 1);
    for (let k = 1; k < days.length; k++) {
      const start = 24 * k;
      if (h <= start) break;
      c += (days[k] ?? 0) * clamp((h - start) / 24, 0, 1);
    }
    return Math.min(1, c);
  };
  lagCurves.set(key, f);
  return f;
}

/** Probability that an eventual (28-day) click conversion falls in the 1-day and 7-day click windows. */
export function clickWindowShares(brand: FullBrand): { p1: number; p7: number } {
  const f = lagCdf(brand);
  return { p1: f(24), p7: f(168) };
}

/** Hourly delivery weights (sum 1): Meta paces into the brand's demand curve but never fully stops overnight. */
const hwCache = new WeakMap<object, number[]>();
export function deliveryHourWeights(brand: FullBrand): number[] {
  const h = brand.seasonality.hourly;
  let w = hwCache.get(h);
  if (!w) {
    const t = h.reduce((a, b) => a + b, 0) || 1;
    w = h.map((x) => 0.72 * (x / t) + 0.28 / 24);
    hwCache.set(h, w);
  }
  return w;
}

/** Share of a window's eventual conversions that is visible `ageHours` after the impression. */
export function visibleShareAt(brand: FullBrand, window: MetaAttributionWindow, ageHours: number): number {
  const f = lagCdf(brand);
  const wh = WINDOW_HOURS[window];
  if (window === "1d_view") {
    const a = ageHours - REPORTING_DELAY.viewThroughHours;
    if (a <= 0) return 0;
    // View-through conversions are front-loaded within 24h of the view.
    return clamp(f(Math.min(a, 24)) / (f(24) || 1), 0, 1);
  }
  const a = ageHours - REPORTING_DELAY.clickConversionsHours;
  if (a <= 0) return 0;
  return clamp(f(Math.min(a, wh)) / (f(wh) || 1), 0, 1);
}

/**
 * Share of a daily row's eventual conversions in `window` that is visible at `now`, averaging over the
 * hours the row delivered (impressions follow deliveryHourWeights; today's row only covers past hours).
 */
export function rowVisibleShare(brand: FullBrand, window: MetaAttributionWindow, date: ISODate, now: ISODateTime, tz: string = UTC_ZONE): number {
  // `date` is a local date of the ad account; its hours start at local midnight.
  const dayStart = Date.parse(zonedStartOfDay(date, tz));
  const nowMs = Date.parse(now);
  const ageAtMidnight = (nowMs - dayStart) / 3_600_000;
  if (ageAtMidnight >= 24 + 672 + 12) return 1;
  const w = deliveryHourWeights(brand);
  let num = 0;
  let den = 0;
  for (let h = 0; h < 24; h++) {
    const age = ageAtMidnight - h - 0.5;
    if (age <= 0) continue; // hour not delivered yet (today's row)
    den += w[h]!;
    num += w[h]! * visibleShareAt(brand, window, age);
  }
  return den > 0 ? num / den : 0;
}
