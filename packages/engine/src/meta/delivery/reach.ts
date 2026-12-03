// OWNER: meta delivery team. Reach and frequency model shared by delivery and reporting.
//
// Reach is not additive across days or ads (Meta reports deduplicated "Accounts Center accounts").
// We estimate it from impressions and an effective reachable pool with a saturating curve:
//   reach(I, P) = P * (1 - exp(-I / P)) / 1.08
// The 1.08 term models delivery concentrating on the most responsive people.
//
// The effective pool is NOT the whole targeting pool. An ad set only wins the slice of auctions its
// budget and bid can afford, and the delivery system keeps going back to the highest-propensity
// people in that slice. So the pool that matters grows with delivery volume and, sub-linearly, with
// the window length (new people become active over time):
//   P_eff = min(windowPool(pool, days), K * dailyImpressions * days^A)
// Calibration (broad prospecting, any budget that doesn't exhaust the audience): daily frequency
// ~1.13, 7-day ~1.3, 30-day ~1.8, 90-day ~3.0, in line with typical Ads Manager reads for always-on
// prospecting. Small and retargeting audiences hit the targeting-pool cap and saturate much faster.
// Same curve in delivery (7-day frequency drives creative fatigue) and reporting.

import { clamp } from "./util.ts";

/** Effective-pool scale: daily impressions multiple (see calibration above). */
export const REACH_POOL_K = 11.3;
/** Effective-pool growth exponent with window length. */
export const REACH_POOL_DAYS_EXP = 0.25;

/** Targeting pool reachable within a window of `days` days (people active on Meta in the window). */
export function windowPool(pool: number, days: number): number {
  return Math.max(1, pool * clamp(0.4 + 0.12 * (days - 1), 0.4, 1));
}

/** Pool the ad set effectively draws from when it delivers `impressions` over `days` days. */
export function effectivePool(pool: number, days: number, impressions: number): number {
  const d = Math.max(1, days);
  const daily = Math.max(0, impressions) / d;
  return Math.max(1, Math.min(windowPool(pool, d), REACH_POOL_K * daily * Math.pow(d, REACH_POOL_DAYS_EXP)));
}

/** Low-level curve: reach of `impressions` against an (already effective) pool. */
export function reachFor(impressions: number, pool: number): number {
  if (impressions <= 0) return 0;
  const p = Math.max(1, pool);
  return Math.max(1, Math.min(impressions, Math.round((p * (1 - Math.exp(-impressions / p))) / 1.08)));
}

/** Deduplicated reach of `impressions` delivered over `days` days by an ad set with targeting pool `pool`. */
export function windowReach(impressions: number, pool: number, days: number): number {
  return reachFor(impressions, effectivePool(pool, days, impressions));
}
