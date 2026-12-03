// OWNER: google-features. How Smart Bidding reads seasonality adjustments and data exclusions
// (state.google.biddingAdjustments, written by google/commands/bidding-adjustments.ts). Pure helpers; serve.ts calls
// them from two small hooks:
//   * seasonalityModifiers(): the auction-time predicted conversion rate is multiplied by the adjustment's
//     conversion_rate_modifier while it is active ("inform Smart Bidding of expected changes in conversion rates for
//     future events"). It changes the prediction, not real behavior: a correct adjustment for a real sale helps, a
//     wrong one overbids. When it ends, bids return to normal ("no negative adjustment is needed").
//   * excludedShare(): the daily target controller (last 14 days' CPA / ROAS vs target) ignores the excluded share of
//     each day, so a conversion tracking outage doesn't drag tCPA / tROAS bids down ("data exclusions only affect the
//     data Smart Bidding uses"; reporting keeps the rows).
// Sources: SOURCES.seasonalityAdjustments, SOURCES.dataExclusions (spec/sources.ts). Verified 2026-11-30.

import type { SimState } from "../../core/types.ts";
import { HOUR_MS, type ISODate, type ISODateTime } from "../../core/time.ts";
import type { Device, GoogleBiddingAdjustment, GoogleCampaign } from "../types.ts";
import { BIDDING_ADJUSTMENTS } from "../spec/bidding-adjustments.ts";
import { accountZone } from "../../core/clock.ts";
import { addDays, hoursInLocalDay, zonedStartOfDay } from "../../core/time.ts";

const SMART: ReadonlySet<string> = new Set(["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "TARGET_CPA", "TARGET_ROAS"]);

/** Enabled adjustments of one kind that cover this campaign (by campaign list or channel type). */
export function adjustmentsFor(state: SimState, c: Pick<GoogleCampaign, "id" | "customerId" | "type">, kind: GoogleBiddingAdjustment["kind"]): GoogleBiddingAdjustment[] {
  const all = state.google.biddingAdjustments;
  if (!all) return [];
  const out: GoogleBiddingAdjustment[] = [];
  for (const a of Object.values(all)) {
    if (a.kind !== kind || a.status !== "ENABLED" || a.customerId !== c.customerId) continue;
    if (a.scope === "CAMPAIGN" ? a.campaignIds.includes(c.id) : a.channelTypes.includes(c.type)) out.push(a);
  }
  return out;
}

/** True when this campaign's bid strategy uses seasonality adjustments (Search / Shopping / DG / Display need a target). */
export function usesSeasonality(c: Pick<GoogleCampaign, "type" | "bidding">): boolean {
  const S = BIDDING_ADJUSTMENTS.seasonality;
  if (!S.campaignTypes.includes(c.type) || !SMART.has(c.bidding.type)) return false;
  if (!S.targetOnlyTypes.includes(c.type)) return true;
  const b = c.bidding;
  return b.type === "TARGET_CPA" || b.type === "TARGET_ROAS" || b.targetCpa !== null || b.targetRoas !== null;
}

/**
 * Conversion rate multipliers by device for the hour starting at `at`, or undefined when no adjustment applies.
 * Overlapping adjustments multiply.
 */
export function seasonalityModifiers(state: SimState, c: GoogleCampaign, at: ISODateTime): Partial<Record<Device, number>> | undefined {
  if (!state.google.biddingAdjustments || !usesSeasonality(c)) return undefined;
  let out: Partial<Record<Device, number>> | undefined;
  for (const a of adjustmentsFor(state, c, "SEASONALITY_ADJUSTMENT")) {
    if (!(a.start <= at && at < a.end) || a.conversionRateModifier === null) continue;
    out ??= {};
    const devs = a.devices.length ? a.devices : BIDDING_ADJUSTMENTS.devices;
    for (const d of devs) out[d] = (out[d] ?? 1) * a.conversionRateModifier;
  }
  return out;
}

/** Hours of [a.start, a.end) that fall on `date` (0-24). */
function overlapHours(a: Pick<GoogleBiddingAdjustment, "start" | "end">, date: ISODate, tz: string): number {
  // `date` is a local day of the account: [local midnight, next local midnight).
  const d0 = Date.parse(zonedStartOfDay(date, tz));
  const d1 = Date.parse(zonedStartOfDay(addDays(date, 1), tz));
  const s = Math.max(d0, Date.parse(a.start));
  const e = Math.min(d1, Date.parse(a.end));
  return e > s ? (e - s) / HOUR_MS : 0;
}

/**
 * Share (0-1) of a campaign's data on `date` that Smart Bidding ignores. Device-scoped exclusions remove that device's
 * share of the day (`deviceShare`, defaults to an even split). Overlapping exclusions don't double count.
 */
export function excludedShare(state: SimState, c: Pick<GoogleCampaign, "id" | "customerId" | "type">, date: ISODate, deviceShare?: Partial<Record<Device, number>>): number {
  if (!state.google.biddingAdjustments || !BIDDING_ADJUSTMENTS.exclusions.campaignTypes.includes(c.type)) return 0;
  const devs = BIDDING_ADJUSTMENTS.devices;
  const tot = devs.reduce((s, d) => s + (deviceShare?.[d] ?? 1), 0) || 1;
  const kept: Record<string, number> = {};
  for (const d of devs) kept[d] = 1;
  const tz = accountZone(state, c.customerId);
  for (const a of adjustmentsFor(state, c, "DATA_EXCLUSION")) {
    const h = overlapHours(a, date, tz) / Math.max(1, hoursInLocalDay(date, tz));
    if (h <= 0) continue;
    for (const d of a.devices.length ? a.devices : devs) kept[d] = kept[d]! * (1 - h);
  }
  let ex = 0;
  for (const d of devs) ex += ((deviceShare?.[d] ?? 1) / tot) * (1 - kept[d]!);
  return Math.min(1, Math.max(0, ex));
}
