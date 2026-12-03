// OWNER: google-delivery. Small shared helpers for the Google delivery simulation: deterministic rng streams,
// math, date helpers, metric bags and typed accessors over the delivery-private runtime (state.google.runtime).

import { createRng, hash, type Rng } from "../../core/rng.ts";
import { addDays, dayOfWeek, type ISODate, type ISODateTime } from "../../core/time.ts";
import type { Metrics, SimState } from "../../core/types.ts";
import type { DayOfWeek, Device, GoogleId } from "../types.ts";

export const r2 = (v: number): number => Math.round(v * 100) / 100;
export const r3 = (v: number): number => Math.round(v * 1000) / 1000;
export const r4 = (v: number): number => Math.round(v * 10000) / 10000;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

/** Independent deterministic stream for a purpose (never shifts ctx.rng). */
export function streamFor(state: Pick<SimState, "seed">, ...keys: Array<string | number>): Rng {
  return createRng(hash(state.seed, "gdel", ...keys));
}

/** Deterministic uniform [0,1) from keys (no state). */
export function unit(...keys: Array<string | number>): number {
  return hash("gu", ...keys) / 4294967296;
}

export const DOW_NAMES: readonly DayOfWeek[] = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
export const dowName = (date: ISODate): DayOfWeek => DOW_NAMES[dayOfWeek(date)]!;
export const monthKey = (date: ISODate): string => date.slice(0, 7);
export function daysInMonth(date: ISODate): number {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export const dayOfMonth = (date: ISODate): number => Number(date.slice(8, 10));
export function hoursBetween(a: ISODateTime, b: ISODateTime): number {
  return (Date.parse(b) - Date.parse(a)) / 3_600_000;
}
export const yesterday = (date: ISODate): ISODate => addDays(date, -1);

export const DEVICES3: readonly Device[] = ["MOBILE", "DESKTOP", "TABLET"];

export function addInto(into: Metrics, from: Metrics, scale = 1): Metrics {
  for (const k in from) {
    const v = from[k]!;
    if (v) into[k] = (into[k] ?? 0) + v * scale;
  }
  return into;
}

/**
 * Remove zero entries and round (keeps StatRows small). Implied values are dropped and restored at read time by
 * reporting (see reporting/metrics.ts expandMetrics): interactions == clicks (+ video views), all_conversions ==
 * conversions, all_conversions_value == conversion_value.
 */
export function compactMetrics(m: Metrics): Metrics {
  const out: Metrics = {};
  // Canonical (sorted) key order: rows with the same metrics share one shape in the at-rest encoding (core/pack.ts).
  for (const k of Object.keys(m).sort()) {
    const v = m[k]!;
    if (!v || !Number.isFinite(v)) continue;
    const rounded = k === "spend" || k.endsWith("_value") || k.endsWith("value_by_conv_time") ? r2(v) : k.includes("conversion") || k === "unique_users" ? r3(v) : Math.round(v);
    if (rounded) out[k] = rounded;
  }
  if (out.interactions !== undefined && out.interactions === (out.clicks ?? 0) + (out.video_views ?? 0)) delete out.interactions;
  if (out.all_conversions !== undefined && out.all_conversions === out.conversions) delete out.all_conversions;
  if (out.all_conversions_value !== undefined && out.all_conversions_value === out.conversion_value) delete out.all_conversions_value;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Runtime records (state.google.runtime is typed as open records in types.ts; these are our shapes)
// ---------------------------------------------------------------------------------------------

/** Per-day history entry kept per campaign (last 35 days). [date, spend, impr, clicks, conv, value, eligible, lostBudget, lostRank, demand] */
export type DayHist = [string, number, number, number, number, number, number, number, number, number];

export interface PipelineEntry {
  /** Date the conversions happen (conversion time). */
  due: ISODate;
  groupId: string;
  adId: string;
  conv: number;
  value: number;
  all: number;
  allValue: number;
}

export interface CampaignRt {
  day: ISODate | null;
  spentToday: number;
  targetToday: number;
  /** Expected eligible demand today (searches or media capacity units) for demand-led pacing. */
  demandToday: number;
  /** EMA of daily demand. */
  demandEma: number;
  /** Bid multiplier for automated strategies (pacing / impression share controller). */
  lambda: number;
  /** Target CPA / ROAS strategies: daily controller multiplier on the target-implied bid (recent CPA/ROAS vs target). */
  tk?: number;
  /** The target the controller last calibrated against (a material change resets tk). */
  tkTarget?: number;
  /** First account-local date of the current calibration: results from days before it (an older target) don't count. */
  tkSince?: string;
  /** Today's running totals (for statuses). */
  t: { impr: number; clicks: number; conv: number; value: number; elig: number; lostBudget: number; lostRank: number; topImpr: number; absImpr: number; ceilingHits: number; bidEvals: number };
  hist: DayHist[];
  /** Conversions observed since the current learning period started. */
  learnConv: number;
  /** Conversions by conversion time still to happen (bounded). */
  pipeline: PipelineEntry[];
  /** Batch accumulators (flushed every 3h) keyed by grain-specific key; fixed-index vectors (see vec.ts). */
  acc: Record<string, number[]>;
  /** Day accumulators flushed at the end of the day (search terms, auction insights, landing pages, placements):
   *  st|unit [impr, clicks, spend, conv, value, all]   ai|tier [elig, sum elig*ln(x), impr, top, abs, shown]
   *  qm|unit [impr, clicks, expectedClicks, exactImpr]  lp|group [impr, clicks, spend, conv, value]
   *  pl|group|channel [impr, clicks, spend, conv, views] sp|unit [impr, clicks, spend, conv, value, all] */
  dayAcc: Record<string, number[]>;
  lastStatusAt: ISODateTime | null;
  /** Last time a budget-limited alert was sent. */
  budgetAlertDay: ISODate | null;
  pausedSince: ISODateTime | null;
  wasEnabled: boolean;
}

export function campaignRt(state: SimState, campaignId: GoogleId): CampaignRt {
  const rt = state.google.runtime.campaigns as unknown as Record<string, CampaignRt>;
  let r = rt[campaignId];
  if (!r) {
    r = {
      day: null,
      spentToday: 0,
      targetToday: 0,
      demandToday: 0,
      demandEma: 0,
      lambda: 1.15,
      t: { impr: 0, clicks: 0, conv: 0, value: 0, elig: 0, lostBudget: 0, lostRank: 0, topImpr: 0, absImpr: 0, ceilingHits: 0, bidEvals: 0 },
      hist: [],
      learnConv: 0,
      pipeline: [],
      acc: {},
      dayAcc: {},
      lastStatusAt: null,
      budgetAlertDay: null,
      pausedSince: null,
      wasEnabled: false,
    };
    rt[campaignId] = r;
  }
  return r;
}

/** Read-only access (queries must not create runtime records). */
export function peekCampaignRt(state: SimState, campaignId: GoogleId): CampaignRt | undefined {
  return (state.google.runtime.campaigns as unknown as Record<string, CampaignRt>)[campaignId];
}

export interface BudgetRt {
  month: string;
  spentMonth: number;
  /** Monthly charging limit for the current month (mid-month rule applied on amount changes). */
  monthLimit: number;
  lastAmount: number;
  day: ISODate | null;
  spentDay: number;
  spentTotal: number;
  /** Days in the last 30 where the budget limited delivery. */
  limitedDays: ISODate[];
  /** Today's share of the month's remaining demand and the monthly allowance left at the start of today. */
  monthShare?: number;
  monthLeftDay?: number;
}

export function budgetRt(state: SimState, budgetId: GoogleId): BudgetRt {
  const rt = state.google.runtime.entities as Record<string, unknown>;
  const key = `budget:${budgetId}`;
  let r = rt[key] as BudgetRt | undefined;
  if (!r) {
    r = { month: "", spentMonth: 0, monthLimit: 0, lastAmount: 0, day: null, spentDay: 0, spentTotal: 0, limitedDays: [] };
    rt[key] = r;
  }
  return r;
}

/** Keyword / unit quality memory: decayed impressions, clicks and expected clicks (CTR vs expectation). */
export interface QualityRt {
  i: number;
  c: number;
  e: number;
  /** Exact-match impressions (for the Quality Score "—" threshold). */
  x: number;
  lastImpAt: ISODateTime | null;
}

export function qualityRt(state: SimState, key: string): QualityRt {
  const rt = state.google.runtime.entities as Record<string, unknown>;
  const k = `q:${key}`;
  let r = rt[k] as QualityRt | undefined;
  if (!r) {
    r = { i: 0, c: 0, e: 0, x: 0, lastImpAt: null };
    rt[k] = r;
  }
  return r;
}

export function peekQualityRt(state: SimState, key: string): QualityRt | undefined {
  return (state.google.runtime.entities as Record<string, unknown>)[`q:${key}`] as QualityRt | undefined;
}

export interface CustomerRt {
  /** Bumped whenever delivery changes something the daily plan depends on (reviews, merchant statuses). */
  epoch: number;
  lastPaymentAt: ISODateTime | null;
  thresholdStep: number;
  spendDays: number;
  firstSpendDate: ISODate | null;
  nextReviewAt: ISODateTime | null;
  reviewScanSeq: number;
  alertsSent: Record<string, ISODate>;
  lastRecsDay: ISODate | null;
  billingHoldNotified: boolean;
  verifyResolveAt: ISODateTime | null;
  lastSpendDate: ISODate | null;
  /** Month-to-date cost accrued into the current month's COST transaction (Billing > Transactions). */
  costMonth?: string | null;
  costMonthAmount?: number;
  costTxnId?: string | null;
  /** Running-balance anchor for the transaction ledger (balance before the first kept transaction). */
  ledgerFirstId?: string | null;
  ledgerOpening?: number;
}

export function customerRt(state: SimState, customerId: string): CustomerRt {
  const rt = state.google.runtime.customers as unknown as Record<string, CustomerRt>;
  let r = rt[customerId];
  // Other teams may create the record first (e.g. the offline conversion upload inbox): fill in our fields.
  if (!r || r.epoch === undefined) {
    r = Object.assign({ epoch: 0, lastPaymentAt: null, thresholdStep: 0, spendDays: 0, firstSpendDate: null, nextReviewAt: null, reviewScanSeq: -1, alertsSent: {}, lastRecsDay: null, billingHoldNotified: false, verifyResolveAt: null, lastSpendDate: null }, r ?? {}) as CustomerRt;
    rt[customerId] = r;
  }
  return r;
}

export function peekCustomerRt(state: SimState, customerId: string): CustomerRt | undefined {
  return (state.google.runtime.customers as unknown as Record<string, CustomerRt>)[customerId];
}

export function peekBudgetRt(state: SimState, budgetId: GoogleId): BudgetRt | undefined {
  return (state.google.runtime.entities as Record<string, unknown>)[`budget:${budgetId}`] as BudgetRt | undefined;
}

export const lastLogSeq = (state: SimState): number => state.log.at(-1)?.seq ?? 0;
