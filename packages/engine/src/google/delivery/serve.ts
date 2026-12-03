// OWNER: google-delivery. Hourly serving for one customer: account and campaign gating, budget pacing (average daily
// budget with up to 2x overdelivery on a day, the 30.4x monthly charging limit with the mid-month rule, campaign total
// budgets, shared budgets), bidding (Manual CPC, Maximize clicks, Smart Bidding with/without targets, Target impression
// share, CPM/CPV), auctions (via auction ladders), clicks, cost, conversions (by click time, with lag pipeline for
// "by conv. time"), and accumulation into StatRow batches.
//
// Budget rules: https://support.google.com/google-ads/answer/16913225 (pacing & ad scheduling) and spec DAILY_BUDGET /
// TOTAL_BUDGET (verified 2026-11). Spend is always bounded by spendableBudget(account) and recorded with chargeAccount().

import { excludedShare, seasonalityModifiers } from "./bidding-adjustments.ts";
import type { Rng } from "../../core/rng.ts";
import { dayOfWeek, addDays, localDateOf, type ISODate, type ISODateTime } from "../../core/time.ts";
import { BILLING_TIME_ZONE } from "../spec/account.ts";
import { promotionOpen } from "./account.ts";
import { localWindow } from "../../core/clock.ts";
import type { Ctx, SimState, TickWindow } from "../../core/types.ts";
import { chargeAccount, spendableBudget } from "../../core/workspace.ts";
import { activeIncidents } from "../../chaos/index.ts";
import { policyDeliveryBlocked } from "../../policy/index.ts";
import { hourlyDemandShare, marketConditions } from "../../market/conditions.ts";
import { DAILY_BUDGET } from "../spec/budgets.ts";
import { maxDailyCharge, monthlyChargeLimit, monthlyLimitAfterChange } from "../model.ts";
import type { Device, GoogleBudget, GoogleCampaign, GoogleServingBlocker } from "../types.ts";
import { evalLadder, type Ladder } from "./auction.ts";
import { AUCTION, DEVICE_MIX, PACING, SMART_BIDDING } from "./constants.ts";
import { scheduleAt } from "./context.ts";
import type { MediaUnit } from "./media.ts";
import { getPlan, type CampaignPlan, type CustomerPlan, type SearchUnit } from "./plan.ts";
import type { ProductUnit } from "./shopping.ts";
import { flushBatch } from "./stats.ts";
import { I, N, vacc, vadd, vec, type Vec } from "./vec.ts";
import { FRESHNESS } from "./constants.ts";
import { budgetRt, campaignRt, clamp, customerRt, dayOfMonth, daysInMonth, monthKey, r2, streamFor, type CampaignRt } from "./util.ts";

const DEVICES: Device[] = ["MOBILE", "DESKTOP", "TABLET"];

// ---------------------------------------------------------------------------------------------
// Gating
// ---------------------------------------------------------------------------------------------

export function accountBlockers(state: SimState, customerId: string): GoogleServingBlocker[] {
  const acct = state.accounts[customerId];
  const cust = state.google.customers[customerId];
  const out: GoogleServingBlocker[] = [];
  if (!acct || !cust) return ["ACCOUNT_SUSPENDED"];
  if (cust.status === "SUSPENDED" || acct.status === "disabled" || policyDeliveryBlocked(state, customerId)) out.push("ACCOUNT_SUSPENDED");
  if (acct.status === "unsettled" || acct.balance <= 0) out.push("ACCOUNT_OUT_OF_FUNDS");
  if (acct.spendCap !== null && acct.amountSpent >= acct.spendCap - 0.005) out.push("ACCOUNT_SPENDING_LIMIT_REACHED");
  if (cust.billing.paymentMethod === null && cust.billing.setup !== "MANUAL") out.push("ACCOUNT_BILLING_ISSUE");
  if (cust.advertiserVerification.status === "PENDING_USER_ACTION" && cust.advertiserVerification.dueAt && state.now > cust.advertiserVerification.dueAt) out.push("ADVERTISER_VERIFICATION_OVERDUE");
  return out;
}

function chaosBlocks(state: SimState): boolean {
  // Serving outages are not part of the chaos catalog (incidents affect UI/API/reporting/review/billing only).
  return activeIncidents(state, "google").some((i) => (i.kind as string) === "serving_outage");
}

// ---------------------------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------------------------

interface BudgetState {
  budget: GoogleBudget;
  campaigns: CampaignPlan[];
  /** Hard remaining for this hour. */
  hard: number;
  /** Soft pacing allowance for this hour. */
  soft: number;
  target: number;
}

function budgetDaily(b: GoogleBudget, c: GoogleCampaign | undefined, date: ISODate, spentTotal: number): { daily: number; hardDay: number } {
  if (b.period === "CUSTOM_PERIOD") {
    const total = b.totalAmount ?? 0;
    const end = c?.endDate ?? addDays(date, 30);
    const start = c?.startDate ?? date;
    const remainingDays = Math.max(1, Math.round((Date.parse(end) - Date.parse(date)) / 86_400_000) + 1);
    const flightDays = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1);
    const left = Math.max(0, total - spentTotal);
    const even = left / remainingDays;
    return { daily: even, hardDay: Math.min(left, Math.max(even * 2, (total / flightDays) * 2)) };
  }
  const amt = b.amount ?? 0;
  return { daily: amt, hardDay: maxDailyCharge(amt) };
}

/** Roll budget runtime into the date (new month, mid-month amount change). */
function rollBudget(state: SimState, b: GoogleBudget, date: ISODate, scheduledDaysPerWeek: number, brandId: string): void {
  const rt = budgetRt(state, b.id);
  const prevLimit = rt.monthLimit;
  const prevDay = rt.day;
  const amt = b.period === "DAILY" ? (b.amount ?? 0) : 0;
  const mk = monthKey(date);
  if (rt.month !== mk) {
    rt.month = mk;
    rt.spentMonth = 0;
    const days = daysInMonth(date);
    const remaining = days - dayOfMonth(date) + 1;
    const scheduled = Math.round((scheduledDaysPerWeek / 7) * days);
    // Budgets starting mid-month: limit covers the remaining days (spent so far + daily x remaining days).
    rt.monthLimit = dayOfMonth(date) === 1 ? monthlyChargeLimit(amt, scheduled) : Math.min(monthlyChargeLimit(amt, scheduled), monthlyLimitAfterChange(0, amt, remaining));
    rt.lastAmount = amt;
  } else if (amt !== rt.lastAmount) {
    const remaining = daysInMonth(date) - dayOfMonth(date) + 1;
    rt.monthLimit = monthlyLimitAfterChange(rt.spentMonth, amt, remaining);
    rt.lastAmount = amt;
  }
  if (rt.day !== date) {
    rt.day = date;
    rt.spentDay = 0;
    rt.monthShare = monthDemandShare(state, brandId, date);
  }
  // Monthly allowance left at the start of the day (re-based when a mid-month change moves the limit today).
  if (prevDay !== date || prevLimit !== rt.monthLimit) rt.monthLeftDay = Math.max(0, rt.monthLimit - (rt.spentMonth - rt.spentDay));
}

/**
 * Today's share of the demand left in the month (today through month end), from the brand's daily search volume
 * index (seasonality, weekday, retail events). Pacing spreads what's left of the monthly charging limit by demand, so
 * a budget raised mid-month (limit = spent so far + new daily x remaining days) still has money for the peak days at
 * the end of the month instead of overdelivering it away on the first days.
 */
// Keyed by the brand object itself (then seed, date and the market's last history day), so two workspaces in one
// long-lived process (Next server, MCP HTTP server) never share pacing shares, even with the same seed and brand id
// but different brand data. A brand object is never shared between workspaces, and edits to it go through a cloned
// draft, so the cache can't go stale.
const shareCache = new WeakMap<object, Map<string, number>>();
function monthDemandShare(state: SimState, brandId: string, date: ISODate): number {
  const brand = state.brands[brandId];
  const key = `${state.seed}|${brandId}|${date}|${brand?.market?.history.at(-1)?.date ?? ""}`;
  let byBrand = brand ? shareCache.get(brand) : undefined;
  if (brand && !byBrand) shareCache.set(brand, (byBrand = new Map()));
  let v = byBrand?.get(key);
  if (v === undefined) {
    if (byBrand && byBrand.size > 2_000) byBrand.clear();
    const days = daysInMonth(date);
    let today = 0;
    let total = 0;
    for (let d = dayOfMonth(date); d <= days; d++) {
      const x = Math.max(0.01, marketConditions(state, "google", addDays(date, d - dayOfMonth(date)), brandId).volumeIndex);
      if (d === dayOfMonth(date)) today = x;
      total += x;
    }
    v = total > 0 ? today / total : 1;
    byBrand?.set(key, v);
  }
  return v;
}

// ---------------------------------------------------------------------------------------------
// Bidding
// ---------------------------------------------------------------------------------------------

const learnNoise = new Map<string, number>();
function learningError(state: SimState, key: string, date: ISODate, sigma: number): number {
  const k = `${state.seed}|${key}|${date}|${sigma}`;
  let v = learnNoise.get(k);
  if (v === undefined) {
    if (learnNoise.size > 50_000) learnNoise.clear();
    v = Math.exp(streamFor(state, "learn", key, date).normal(0, sigma));
    learnNoise.set(k, v);
  }
  return v;
}

const avgPredCache = new WeakMap<CampaignPlan, { cvr: number; value: number }>();
function campaignAvgPred(cp: CampaignPlan): { cvr: number; value: number } {
  let v = avgPredCache.get(cp);
  if (!v) {
    let w = 0;
    let s = 0;
    for (const u of cp.units) {
      w += u.daily;
      s += u.daily * u.cvr * u.predErr;
    }
    v = { cvr: w ? s / w : 0.02, value: cp.conv.primaryValue || 1 };
    avgPredCache.set(cp, v);
  }
  return v;
}

export interface BidContext {
  cp: CampaignPlan;
  rt: CampaignRt;
  learning: boolean;
  limitedData: boolean;
  state: SimState;
  date: ISODate;
  /** Active seasonality adjustment multipliers by device (bidding-adjustments.ts), undefined when none. */
  seasonality?: Partial<Record<Device, number>>;
}

/** Auction-time bid for a search/shopping unit on a device. */
export function unitBid(bc: BidContext, u: { key: string; refBid: number; maxCpc: number | null; cvr: number; predErr: number }, device: Device, schedMod: number, devMod: number): number {
  const { cp, rt } = bc;
  const b = cp.bidding;
  const devCvr = DEVICE_MIX.cvr[device];
  const sigma = bc.learning ? SMART_BIDDING.sigma.learning : bc.limitedData ? SMART_BIDDING.sigma.limited : 0;
  const err = u.predErr * (sigma ? learningError(bc.state, u.key, bc.date, sigma) : 1);
  const lam = rt.lambda;
  let bid: number;
  switch (cp.strategy) {
    case "MANUAL":
      return Math.max(0.01, (u.maxCpc ?? 1) * devMod * schedMod);
    case "CLICKS":
      bid = u.refBid * lam;
      if (b.maxCpcBidLimit) {
        if (bid > b.maxCpcBidLimit) rt.t.ceilingHits++;
        bid = Math.min(bid, b.maxCpcBidLimit);
      }
      rt.t.bidEvals++;
      return Math.max(0.01, bid);
    case "IS": {
      bid = u.refBid * lam;
      const cap = b.targetImpressionShare?.maxCpcBidLimit ?? b.maxCpcBidLimit;
      if (cap) {
        if (bid > cap) rt.t.ceilingHits++;
        bid = Math.min(bid, cap);
      }
      rt.t.bidEvals++;
      return Math.max(0.01, bid);
    }
    case "CONV":
    case "VALUE": {
      const avg = campaignAvgPred(cp);
      const tracked = cp.conv.biddable;
      const pcvr = (tracked ? u.cvr * devCvr * err * (cp.conv.primaryObserved || 1) : 0.02 * err) * (bc.seasonality?.[device] ?? 1);
      const target = cp.strategy === "CONV" ? b.targetCpa : b.targetRoas;
      if (target && tracked) {
        // Bid the target-implied value; second-price auctions mean the paid CPA lands near the target.
        bid = cp.strategy === "CONV" ? pcvr * target * 1.35 : (pcvr * (cp.conv.primaryValue || avg.value) * 1.35) / Math.max(0.01, target);
        // tk: the strategy's own correction from recent CPA/ROAS vs target (bids above the naive value when results
        // beat the target, below when they miss); lam < 1 only when the budget throttles.
        bid *= (rt.tk ?? 1) * Math.min(1, lam);
      } else {
        const rel = tracked ? Math.pow(pcvr / Math.max(1e-6, avg.cvr * (cp.conv.primaryObserved || 1)), 0.8) : 1;
        bid = u.refBid * lam * clamp(rel, 0.15, 5);
      }
      if (b.maxCpcBidLimit) bid = Math.min(bid, b.maxCpcBidLimit);
      if (b.minCpcBidLimit) bid = Math.max(bid, b.minCpcBidLimit);
      rt.t.bidEvals++;
      // Smart Bidding ignores bid adjustments except device -100% (handled as zero volume).
      return Math.max(0.01, bid);
    }
    default:
      return Math.max(0.01, u.refBid * lam);
  }
}

// ---------------------------------------------------------------------------------------------
// Expectations
// ---------------------------------------------------------------------------------------------

interface DeviceExp {
  d: Device;
  vol: number;
  show: number;
  topR: number;
  absR: number;
  ctr: number;
  cpc: number;
  lgx: number;
}

interface SearchExp {
  u: SearchUnit;
  devs: DeviceExp[];
}

interface ShopExp {
  u: ProductUnit;
  vol: number;
  show: number;
  ctr: number;
  cpc: number;
  cost: number;
}

interface MediaExp {
  u: MediaUnit;
  impr: number;
  cpm: number;
  cost: number;
  views: number;
  cpv: number;
}

interface CampaignHour {
  cp: CampaignPlan;
  c: GoogleCampaign;
  rt: CampaignRt;
  search: SearchExp[];
  shop: ShopExp[];
  media: MediaExp[];
  costSearch: number;
  costShop: number;
  costMedia: number;
  bc: BidContext;
}

function hourShareOf(plan: CustomerPlan, hour: number): number {
  return brandHours(plan)[hour]!;
}

const brandHourCache = new WeakMap<CustomerPlan, number[]>();
function brandHours(plan: CustomerPlan): number[] {
  let v = brandHourCache.get(plan);
  if (!v) brandHourCache.set(plan, (v = Array.from({ length: 24 }, (_, h) => hourlyDemandShare(plan.brand, h))));
  return v;
}

/** Hourly demand shares for a campaign today (ad schedule applied), cached per plan. */
const schedShareCache = new WeakMap<CampaignPlan, { dow: number; shares: number[]; total: number }>();
function scheduledShares(plan: CustomerPlan, cp: CampaignPlan, dow: number): { shares: number[]; total: number } {
  const hit = schedShareCache.get(cp);
  if (hit && hit.dow === dow) return hit;
  const base = brandHours(plan);
  const shares = base.map((x, h) => x * scheduleAt(cp.targeting, dow, h).f);
  const v = { dow, shares, total: shares.reduce((a, b) => a + b, 0) };
  schedShareCache.set(cp, v);
  return v;
}

/** `date` / `hour` are the account's local day and hour; `at` is the UTC instant the hour starts (adjustment windows are stored as instants). */
function expectCampaign(state: SimState, plan: CustomerPlan, cp: CampaignPlan, c: GoogleCampaign, rt: CampaignRt, date: ISODate, hour: number, at: ISODateTime): CampaignHour {
  const dow = dayOfWeek(date);
  const sched = scheduleAt(cp.targeting, dow, hour);
  const share = hourShareOf(plan, hour) * sched.f;
  const status = c.serving.bidStrategy.status;
  const bc: BidContext = { cp, rt, learning: status.startsWith("LEARNING"), limitedData: status === "LIMITED_BY_DATA", state, date, seasonality: seasonalityModifiers(state, c, at) };
  const ch: CampaignHour = { cp, c, rt, search: [], shop: [], media: [], costSearch: 0, costShop: 0, costMedia: 0, bc };
  if (share <= 0) return ch;
  const ladders = plan.field.ladders;
  const partnerMult = cp.partners ? 1 + AUCTION.partners.volume * AUCTION.partners.ctr * AUCTION.partners.cpc : 1;
  for (const u of cp.units) {
    const ladder: Ladder = ladders[u.tier]!;
    const se: SearchExp = { u, devs: [] };
    for (const d of DEVICES) {
      const dv = cp.targeting.device[d];
      if (dv.share <= 0) continue;
      const vol = u.daily * share * dv.share;
      if (vol <= 0) continue;
      const bid = unitBid(bc, u, d, cp.strategy === "MANUAL" ? sched.mod : 1, dv.mod);
      const x = (bid * u.q) / u.refBid;
      const o = evalLadder(ladder, x);
      const show = o.show * u.reach;
      const cpc = Math.min(bid, Math.max(0.01, bid * o.rho + 0.01));
      const ctr = clamp(u.ctrTop * o.ctrF * DEVICE_MIX.ctr[d], 0, 0.65);
      const cost = vol * show * ctr * cpc * (1 - AUCTION.invalidClickRate) * partnerMult;
      se.devs.push({ d, vol, show, topR: o.show > 0 ? o.top / o.show : 0, absR: o.top > 0 ? o.abs / o.top : 0, ctr, cpc, lgx: Math.log(Math.max(1e-4, x)) });
      ch.costSearch += cost;
    }
    if (se.devs.length) ch.search.push(se);
  }
  for (const u of cp.shopping?.units ?? []) {
    const vol = u.daily * share * (cp.targeting.device.MOBILE.share + cp.targeting.device.DESKTOP.share + cp.targeting.device.TABLET.share);
    if (vol <= 0) continue;
    const bid = u.maxCpc !== null ? u.maxCpc * sched.mod : unitBid(bc, { key: u.key, refBid: u.refBid, maxCpc: null, cvr: u.cvr, predErr: 1 }, "MOBILE", 1, 1);
    const o = evalLadder(ladders[3]!, (bid * u.q) / u.refBid);
    const cpc = Math.min(bid, Math.max(0.01, bid * o.rho + 0.01));
    const ctr = clamp(u.ctr * (0.6 + 0.6 * o.ctrF), 0, 0.3);
    const cost = vol * o.show * ctr * cpc;
    ch.shop.push({ u, vol, show: o.show, ctr, cpc, cost });
    ch.costShop += cost;
  }
  if (cp.media) {
    const mshare = Math.sqrt(share / (1 / 24)) / 24 * sched.f; // media demand is flatter than search
    const b = cp.bidding;
    for (const u of cp.media.units) {
      const supply = u.capDaily * mshare;
      if (supply <= 0) continue;
      let win = 0.85;
      let cpm = u.cpm * plan.cpcIndex;
      let cpv = u.cpv * plan.cpcIndex;
      if (cp.strategy === "MANUAL" && c.type !== "PERFORMANCE_MAX") {
        const g = state.google.adGroups[u.groupId];
        const ecpm = (g?.cpcBid ?? 0.5) * u.ctr * 1000 * sched.mod;
        win = 1 / (1 + Math.exp(-2.2 * Math.log(ecpm / cpm)));
        cpm = Math.min(ecpm, cpm * (0.7 + 0.3 * win));
      } else if (cp.strategy === "CPM") {
        const g = state.google.adGroups[u.groupId];
        const t = b.targetCpm ?? g?.cpmBid ?? cpm;
        win = 1 / (1 + Math.exp(-2.5 * Math.log(t / cpm)));
        cpm = Math.min(t, cpm * (0.75 + 0.25 * win));
      } else if (cp.strategy === "CPV") {
        const g = state.google.adGroups[u.groupId];
        const t = b.targetCpv ?? g?.cpvBid ?? cpv;
        win = 1 / (1 + Math.exp(-2.5 * Math.log(t / cpv)));
        cpv = Math.min(t, cpv * (0.75 + 0.25 * win));
      } else if (cp.strategy === "CPC_TARGET") {
        const t = b.targetCpc ?? 0.8;
        const ecpm = t * u.ctr * 1000;
        win = 1 / (1 + Math.exp(-2 * Math.log(ecpm / cpm)));
        cpm = Math.min(ecpm, cpm);
      } else {
        win = clamp(0.55 * rt.lambda, 0.1, 0.95);
      }
      const impr = supply * win;
      const views = impr * u.viewRate;
      const cost = cp.strategy === "CPV" ? views * cpv : (impr * cpm) / 1000;
      ch.media.push({ u, impr, cpm, cost, views, cpv });
      ch.costMedia += cost;
    }
  }
  return ch;
}

// ---------------------------------------------------------------------------------------------
// Realization
// ---------------------------------------------------------------------------------------------

interface Realized {
  cost: number;
  /** Search unit day-accumulator key (st|unit) -> keyword batch accumulator key (kw|group|criterion) it feeds. */
  stKw: Map<string, string>;
}

/** Record conversions for a slice of traffic into vector `v` (and per-action vectors). */
function convFor(rng: Rng, cp: CampaignPlan, trueConv: number, value: number, newShare: number, v: Vec, acc: Record<string, Vec>, credit: number): void {
  if (trueConv <= 0) return;
  let conv = 0;
  let val = 0;
  for (const a of cp.conv.actions) {
    if (a.observed <= 0 || a.rate <= 0) continue;
    const n = rng.poisson(trueConv * a.rate * a.observed);
    if (!n) continue;
    const cr = a.lastClick ? n : n * credit;
    const val1 = a.value > 0 ? cr * a.value * (a.category === "PURCHASE" ? value / Math.max(1, cp.conv.primaryValue || value) : 1) * Math.exp(rng.normal(0, 0.3 / Math.sqrt(n))) : 0;
    v[I.all_conversions]! += cr;
    v[I.all_conversions_value]! += val1;
    const av = acc[`ca|${a.id}`] ?? (acc[`ca|${a.id}`] = vec());
    av[I.all_conversions]! += cr;
    av[I.all_conversions_value]! += val1;
    if (a.primary) {
      conv += cr;
      val += val1;
      av[I.conversions]! += cr;
      av[I.conversion_value]! += val1;
    }
  }
  if (conv) {
    v[I.conversions]! += conv;
    v[I.conversion_value]! += val;
    v[I.new_customer_conversions]! += conv * newShare;
    v[I.new_customer_conversion_value]! += val * newShare;
  }
}

const COUNT_IDX = [I.impressions, I.clicks, I.invalid_clicks, I.top_impressions, I.abs_top_impressions, I.video_views, I.engagements, I.search_eligible_impressions, I.search_lost_rank_impressions, I.search_lost_budget_impressions];

/** Split a group's hourly vector across ads by weight (counts via binomial chain, money/conversions by click share). */
function splitToAds(rng: Rng, acc: Record<string, Vec>, groupId: string, ads: Array<{ id: string; w: number }>, m: Vec) {
  if (ads.length <= 1) {
    vacc(acc, `base|${groupId}|${ads[0]?.id ?? ""}`, m);
    return;
  }
  const left = m.slice();
  let wLeft = 1;
  for (let i = 0; i < ads.length; i++) {
    const ad = ads[i]!;
    if (i === ads.length - 1) {
      vacc(acc, `base|${groupId}|${ad.id}`, left);
      break;
    }
    const p = clamp(ad.w / Math.max(1e-9, wLeft), 0, 1);
    const part = vec();
    for (const k of COUNT_IDX) part[k] = rng.binomial(Math.round(left[k]!), p);
    if (part[I.clicks]! > part[I.impressions]! && left[I.impressions]! > 0) part[I.clicks] = Math.min(part[I.clicks]!, part[I.impressions]!);
    const share = left[I.clicks]! > 0 ? part[I.clicks]! / left[I.clicks]! : p;
    for (let k = 0; k < N; k++) if (!COUNT_IDX.includes(k)) part[k] = left[k]! * (k === I.search_exact_eligible_impressions || k === I.search_exact_impressions || k === I.content_eligible_impressions || k === I.content_lost_budget_impressions || k === I.unique_users ? p : share);
    for (let k = 0; k < N; k++) left[k]! -= part[k]!;
    wLeft -= ad.w;
    vacc(acc, `base|${groupId}|${ad.id}`, part);
  }
}

function queueConvTime(rt: CampaignRt, lag: number[], date: ISODate, groupId: string, adId: string, conv: number, value: number, all: number, allValue: number, windowDays: number) {
  if (conv <= 0 && all <= 0) return;
  const tot = lag.reduce((s, x) => s + x, 0) || 1;
  const day0 = (lag[0] ?? 1) / tot;
  const bv = rt.acc[`base|${groupId}|${adId}`] ?? (rt.acc[`base|${groupId}|${adId}`] = vec());
  bv[I.conversions_by_conv_time]! += conv * day0;
  bv[I.conversion_value_by_conv_time]! += value * day0;
  for (let d = 1; d < Math.min(lag.length, windowDays + 1); d++) {
    const s = (lag[d] ?? 0) / tot;
    if (s <= 0) continue;
    const due = addDays(date, d);
    const ex = rt.pipeline.find((p) => p.due === due && p.groupId === groupId && p.adId === adId);
    if (ex) {
      ex.conv += conv * s;
      ex.value += value * s;
      ex.all += all * s;
      ex.allValue += allValue * s;
    } else rt.pipeline.push({ due, groupId, adId, conv: conv * s, value: value * s, all: all * s, allValue: allValue * s });
  }
}

/** Release conversions-by-conversion-time that happen today into today's batch. */
export function releasePipeline(rt: CampaignRt, date: ISODate) {
  if (!rt.pipeline.length) return;
  const keep = [];
  for (const p of rt.pipeline) {
    if (p.due <= date) {
      const bv = rt.acc[`base|${p.groupId}|${p.adId}`] ?? (rt.acc[`base|${p.groupId}|${p.adId}`] = vec());
      bv[I.conversions_by_conv_time]! += p.conv;
      bv[I.conversion_value_by_conv_time]! += p.value;
    } else keep.push(p);
  }
  rt.pipeline = keep;
}

function dayAdd(bag: Record<string, number[]>, key: string, vals: number[]) {
  const cur = bag[key];
  if (!cur) bag[key] = vals.slice();
  else for (let i = 0; i < vals.length; i++) cur[i]! += vals[i]!;
}

function realizeCampaign(_state: SimState, plan: CustomerPlan, ch: CampaignHour, fSearch: number, fShop: number, mediaBudget: number, hour: number, rng: Rng, date: ISODate): Realized {
  const { cp, rt } = ch;
  const acc = rt.acc;
  const day = rt.dayAcc;
  const lag = plan.brand.conversionLag.byDay;
  const windowDays = Math.max(1, ...cp.conv.actions.filter((a) => a.primary).map((a) => a.windowDays), 30);
  const groupAgg = new Map<string, Vec>();
  const grp = (g: string) => {
    let m = groupAgg.get(g);
    if (!m) groupAgg.set(g, (m = vec()));
    return m;
  };
  let cost = 0;
  const camp = vec();
  const sNet = vec();
  const credit = 0.82 + 0.18 * rng.next();
  const uv = vec();
  const dv = vec();
  const stKw = new Map<string, string>();
  // ---- Search
  for (const ue of ch.search) {
    const u = ue.u;
    uv.fill(0);
    let lgx = 0;
    let shownTot = 0;
    let expClicks = 0;
    for (const e of ue.devs) {
      const elig = rng.poisson(e.vol);
      if (!elig) continue;
      const shown = rng.binomial(elig, clamp(e.show, 0, 1));
      const impr = fSearch >= 1 ? shown : rng.binomial(shown, clamp(fSearch, 0, 1));
      const top = rng.binomial(impr, clamp(e.topR, 0, 1));
      const abs = rng.binomial(top, clamp(e.absR, 0, 1));
      const clicks = rng.binomial(impr, e.ctr);
      const invalid = clicks ? rng.binomial(clicks, AUCTION.invalidClickRate) : 0;
      const charged = clicks - invalid;
      const c0 = charged ? charged * e.cpc * Math.exp(rng.normal(0, 0.05)) : 0;
      const trueConv = charged > 0 ? rng.binomial(charged, clamp(u.cvr * DEVICE_MIX.cvr[e.d], 0, 0.95)) : 0;
      dv.fill(0);
      dv[I.impressions] = impr;
      dv[I.clicks] = clicks;
      dv[I.spend] = c0;
      dv[I.invalid_clicks] = invalid;
      dv[I.top_impressions] = top;
      dv[I.abs_top_impressions] = abs;
      dv[I.search_eligible_impressions] = elig;
      dv[I.search_lost_rank_impressions] = elig - shown;
      dv[I.search_lost_budget_impressions] = shown - impr;
      dv[I.search_exact_eligible_impressions] = elig * u.exactShare;
      dv[I.search_exact_impressions] = impr * u.exactShare;
      convFor(rng, cp, trueConv, plan.brand.economics.aov, u.newShare, dv, acc, u.branded ? 0.95 : credit);
      vacc(acc, `dev|${u.groupId}|${e.d}`, dv);
      vadd(uv, dv);
      lgx += elig * e.lgx;
      expClicks += (impr * e.ctr) / Math.max(0.1, u.attract);
      shownTot += shown;
    }
    if (!uv[I.search_eligible_impressions]) continue;
    cost += uv[I.spend]!;
    vadd(grp(u.groupId), uv);
    vadd(camp, uv);
    vadd(sNet, uv);
    if (cp.type === "PERFORMANCE_MAX") vacc(acc, `ch|${u.groupId}|SEARCH`, uv);
    const kwKey = u.criterionId ? `kw|${u.groupId}|${u.criterionId}` : u.key.startsWith("AI_MAX") ? `kw|${u.groupId}|AI_MAX` : null;
    if (kwKey) {
      vacc(acc, kwKey, uv);
      stKw.set(`st|${u.key}`, kwKey);
    }
    const impr = uv[I.impressions]!;
    dayAdd(day, `st|${u.key}`, [impr, uv[I.clicks]!, uv[I.spend]!, uv[I.conversions]!, uv[I.conversion_value]!, uv[I.all_conversions]!]);
    dayAdd(day, `ai|${u.tier}`, [uv[I.search_eligible_impressions]!, lgx, impr, uv[I.top_impressions]!, uv[I.abs_top_impressions]!, shownTot]);
    dayAdd(day, `qm|${u.key}`, [impr, uv[I.clicks]!, expClicks, impr * u.exactShare]);
    rt.t.topImpr += uv[I.top_impressions]!;
    rt.t.absImpr += uv[I.abs_top_impressions]!;
  }
  // Search partners (add-on traffic with lower CTR and CPC)
  if (cp.partners && sNet[I.impressions]! > 0) {
    const pi = rng.binomial(Math.round(sNet[I.impressions]! * AUCTION.partners.volume * 2), 0.5);
    const avgCpc = sNet[I.spend]! / Math.max(1, sNet[I.clicks]!);
    const ctr = (sNet[I.clicks]! / Math.max(1, sNet[I.impressions]!)) * AUCTION.partners.ctr;
    const pc = rng.binomial(pi, clamp(ctr, 0, 0.5));
    const pcost = pc * avgCpc * AUCTION.partners.cpc;
    const firstGroup = ch.search[0]?.u.groupId ?? "";
    const avgCvr = sNet[I.conversions]! / Math.max(1, sNet[I.clicks]!);
    const m = vec();
    m[I.impressions] = pi;
    m[I.clicks] = pc;
    m[I.spend] = pcost;
    convFor(rng, cp, rng.binomial(pc, clamp((avgCvr / Math.max(0.01, cp.conv.primaryObserved || 1)) * AUCTION.partners.cvr, 0, 0.9)), plan.brand.economics.aov, 0.7, m, acc, credit);
    cost += pcost;
    vadd(grp(firstGroup), m);
    vacc(acc, `net|SEARCH_PARTNERS`, m);
    vacc(acc, `dev|${firstGroup}|MOBILE`, m);
    vadd(camp, m);
  }
  // ---- Shopping
  for (const e of ch.shop) {
    const u = e.u;
    const elig = rng.poisson(e.vol);
    if (!elig) continue;
    const shown = rng.binomial(elig, clamp(e.show, 0, 1));
    const impr = fShop >= 1 ? shown : rng.binomial(shown, clamp(fShop, 0, 1));
    const clicks = rng.binomial(impr, e.ctr);
    const invalid = clicks ? rng.binomial(clicks, AUCTION.invalidClickRate) : 0;
    const charged = clicks - invalid;
    const c0 = charged ? charged * e.cpc * Math.exp(rng.normal(0, 0.05)) : 0;
    const trueConv = charged ? rng.binomial(charged, clamp(u.cvr * plan.cvrIndex, 0, 0.9)) : 0;
    const m = vec();
    m[I.impressions] = impr;
    m[I.clicks] = clicks;
    m[I.spend] = c0;
    m[I.invalid_clicks] = invalid;
    m[I.search_eligible_impressions] = elig;
    m[I.search_lost_rank_impressions] = elig - shown;
    m[I.search_lost_budget_impressions] = shown - impr;
    convFor(rng, cp, trueConv, u.value, 0.65, m, acc, credit);
    cost += c0;
    vadd(grp(u.groupId), m);
    vadd(camp, m);
    vadd(sNet, m);
    vacc(acc, `pr|${u.groupId}|${u.merchantId}|${u.offerId}`, m);
    vacc(acc, `dev|${u.groupId}|${rng.next() < 0.68 ? "MOBILE" : "DESKTOP"}`, m);
    if (cp.type === "PERFORMANCE_MAX") vacc(acc, `ch|${u.groupId}|SHOPPING`, m);
    dayAdd(day, `sp|${u.key}`, [impr, clicks, c0, m[I.conversions]!, m[I.conversion_value]!, m[I.all_conversions]!]);
  }
  // ---- Media (Display / YouTube / Discover / Gmail / Maps / App)
  const fMedia = ch.costMedia > 0 ? clamp(mediaBudget / ch.costMedia, 0, 1) : 0;
  for (const e of ch.media) {
    const u = e.u;
    const impr = rng.poisson(e.impr * fMedia);
    if (!impr) continue;
    const views = u.viewRate > 0 ? rng.binomial(impr, clamp(u.viewRate, 0, 1)) : 0;
    const clicks = rng.binomial(impr, clamp(u.ctr, 0, 0.3));
    const invalid = clicks ? rng.binomial(clicks, AUCTION.invalidClickRate * 2) : 0;
    const c0 = cp.strategy === "CPV" ? views * e.cpv : (impr * e.cpm) / 1000;
    const trueConv = clicks > invalid ? rng.binomial(clicks - invalid, clamp(u.cvr * plan.cvrIndex, 0, 0.9)) : 0;
    const m = vec();
    m[I.impressions] = impr;
    m[I.clicks] = clicks;
    m[I.spend] = c0;
    m[I.invalid_clicks] = invalid;
    if (views) {
      m[I.video_views] = views;
      const q25 = Math.round(impr * (views / impr + 0.2) * 0.72);
      m[I.video_q25] = q25;
      m[I.video_q50] = Math.round(q25 * 0.66);
      m[I.video_q75] = Math.round(q25 * 0.66 * 0.7);
      m[I.video_q100] = Math.round(q25 * 0.66 * 0.7 * 0.72);
      m[I.engagements] = rng.binomial(views, 0.02);
    }
    if (u.network === "DISPLAY" || u.network === "YOUTUBE") {
      m[I.content_eligible_impressions] = Math.round(impr / Math.max(0.05, fMedia * 0.85));
      m[I.content_lost_budget_impressions] = Math.round(impr / Math.max(0.05, fMedia) - impr);
    }
    convFor(rng, cp, trueConv, plan.brand.economics.aov, 0.8, m, acc, Math.min(1, credit + 0.05));
    if (cp.conv.biddable) m[I.view_through_conversions] = rng.poisson(impr * u.vtc);
    m[I.unique_users] = impr / (1.6 + 0.4 * rng.next());
    cost += c0;
    vadd(grp(u.groupId), m);
    vadd(camp, m);
    if (cp.type === "PERFORMANCE_MAX") vacc(acc, `ch|${u.groupId}|${u.channel === "APP_STORE" ? "SEARCH" : u.channel}`, m);
    else vacc(acc, `net|${u.network}`, m);
    if (u.adFormat) vacc(acc, `fmt|${u.adFormat}`, m);
    const r = rng.next();
    vacc(acc, `dev|${u.groupId}|${r < 0.7 ? "MOBILE" : r < 0.92 ? "DESKTOP" : "TABLET"}`, m);
    dayAdd(day, `pl|${u.groupId}|${u.channel}`, [impr, clicks, c0, m[I.conversions]!, views]);
  }
  // Base rows (split to ads), hour segment, conversion-time pipeline, landing pages
  for (const [g, m] of groupAgg) {
    const ads = cp.ads[g] ?? [{ id: "", w: 1, url: "" }];
    const multiAd = cp.type === "SEARCH" || cp.type === "DISPLAY" || cp.type === "VIDEO" || cp.type === "DEMAND_GEN" || cp.type === "APP";
    splitToAds(rng, acc, g, multiAd ? ads : [{ id: "", w: 1 }], m);
    dayAdd(day, `lp|${g}`, [m[I.impressions]!, m[I.clicks]!, m[I.spend]!, m[I.conversions]!, m[I.conversion_value]!]);
    queueConvTime(rt, lag, date, g, multiAd && ads.length === 1 ? ads[0]!.id : "", m[I.conversions]!, m[I.conversion_value]!, m[I.all_conversions]!, m[I.all_conversions_value]!, windowDays);
  }
  // Network "Google search" / "Cross-network" rows are derived at read time from base minus other networks.
  void sNet;
  if (camp[I.impressions]! > 0 || camp[I.search_eligible_impressions]! > 0) vacc(acc, `hr|${hour}`, camp);
  rt.t.impr += camp[I.impressions]!;
  rt.t.clicks += camp[I.clicks]!;
  rt.t.conv += camp[I.conversions]!;
  rt.t.value += camp[I.conversion_value]!;
  rt.t.elig += camp[I.search_eligible_impressions]!;
  rt.t.lostBudget += camp[I.search_lost_budget_impressions]!;
  rt.t.lostRank += camp[I.search_lost_rank_impressions]!;
  rt.learnConv += camp[I.conversions]!;
  return { cost, stKw };
}

/** Day accumulators whose index 2 is spend (search terms, shopping terms, landing pages, placements). */
const DAY_SPEND_FAMILIES = ["st|", "sp|", "lp|", "pl|"];

/** Snapshot of spend before an hour is realized (batch accumulators and spend-carrying day accumulators). */
function spendSnapshot(rt: CampaignRt): { acc: Record<string, number>; day: Record<string, number> } {
  const acc: Record<string, number> = {};
  for (const k of Object.keys(rt.acc)) acc[k] = rt.acc[k]![I.spend] ?? 0;
  const day: Record<string, number> = {};
  for (const k of Object.keys(rt.dayAcc)) if (DAY_SPEND_FAMILIES.includes(k.slice(0, 3))) day[k] = rt.dayAcc[k]![2] ?? 0;
  return { acc, day };
}

/** Largest-remainder rounding of exact cent amounts to whole cents that sum to round(sum). */
export function centsSplit(exact: number[]): number[] {
  const total = Math.round(exact.reduce((a, x) => a + x, 0));
  const cents = exact.map((x) => Math.floor(x + 1e-9));
  let left = total - cents.reduce((a, c) => a + c, 0);
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x + 1e-9) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let j = 0; left > 0 && j < order.length; j++, left--) cents[order[j]!.i]! += 1;
  return left < 0 ? cents.map((c) => Math.max(0, c)) : cents;
}

/**
 * Rescale this hour's spend increments so they match the charged amount exactly, in whole cents.
 * Accumulator keys are grouped by grain prefix (base|, dev|, st|, ...): each family is a different view of the
 * same spend, so each family is scaled by charged/realized and its cents are distributed with the largest
 * remainder method. Result: sum(base rows) == account.amountSpent to the cent, and nothing exceeds a cap.
 * Keyword rows (kw|) take the sum of the cents of the search units that feed them (stKw), so the search terms
 * report (written from st| at the end of the day) partitions the keyword report exactly.
 */
function allocateCents(rt: CampaignRt, before: { acc: Record<string, number>; day: Record<string, number> }, realized: number, charged: number, stKw: Map<string, string>) {
  const f = realized > 0 ? clamp(charged / realized, 0, 1.01) : 0;
  const families = new Map<string, { key: string; prev: number; exact: number; day: boolean }[]>();
  const add = (fam: string, key: string, prev: number, cur: number, day: boolean) => {
    const added = cur - prev;
    if (!(added > 0)) return;
    const list = families.get(fam) ?? [];
    list.push({ key, prev, exact: added * f * 100, day });
    families.set(fam, list);
  };
  for (const key of Object.keys(rt.acc)) {
    const fam = key.slice(0, key.indexOf("|") + 1 || key.length);
    if (fam === "kw|") continue;
    add(fam, key, before.acc[key] ?? 0, rt.acc[key]![I.spend] ?? 0, false);
  }
  for (const key of Object.keys(rt.dayAcc)) {
    const fam = key.slice(0, 3);
    if (DAY_SPEND_FAMILIES.includes(fam)) add(`day:${fam}`, key, before.day[key] ?? 0, rt.dayAcc[key]![2] ?? 0, true);
  }
  const kwCents = new Map<string, number>();
  for (const [fam, list] of families) {
    const cents = centsSplit(list.map((x) => x.exact));
    list.forEach((x, i) => {
      const v = Math.round(x.prev * 100 + cents[i]!) / 100;
      if (x.day) rt.dayAcc[x.key]![2] = v;
      else rt.acc[x.key]![I.spend] = v;
      if (fam === "day:st|") {
        const kw = stKw.get(x.key);
        if (kw) kwCents.set(kw, (kwCents.get(kw) ?? 0) + cents[i]!);
      }
    });
  }
  for (const key of Object.keys(rt.acc)) {
    if (!key.startsWith("kw|")) continue;
    const prev = before.acc[key] ?? 0;
    rt.acc[key]![I.spend] = Math.round(prev * 100 + (kwCents.get(key) ?? 0)) / 100;
  }
}

// ---------------------------------------------------------------------------------------------
// Entry point per customer-hour
// ---------------------------------------------------------------------------------------------

export function serveCustomerHour(draft: SimState, ctx: Ctx, w: TickWindow, customerId: string): number {
  // Budget days, ad schedules and reporting dates follow the account time zone (core/clock.ts).
  const lw = localWindow(draft, customerId, w);
  const date = lw.date;
  const hour = lw.hour;
  const g = draft.google;
  const customer = g.customers[customerId];
  const acct = draft.accounts[customerId];
  if (!customer || !acct) return 0;
  const plan = getPlan(draft, customerId, date);
  if (!plan || !plan.campaigns.length) return 0;
  const blockers = accountBlockers(draft, customerId);
  if (chaosBlocks(draft)) blockers.push("CHAOS_INCIDENT");
  const rng = streamFor(draft, "serve", customerId, w.from);
  const hourEnd = (hour + 1) % FRESHNESS.batchHours === 0;
  const batch = Math.floor(hour / FRESHNESS.batchHours);
  let totalSpent = 0;

  // Budget groups
  const byBudget = new Map<string, CampaignPlan[]>();
  for (const cp of plan.campaigns) {
    const arr = byBudget.get(cp.budgetId) ?? [];
    arr.push(cp);
    byBudget.set(cp.budgetId, arr);
  }
  let room = spendableBudget(acct);
  const hours: CampaignHour[] = [];
  const budgetStates: BudgetState[] = [];
  for (const [budgetId, cps] of [...byBudget.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const budget = g.budgets[budgetId];
    if (!budget || budget.status !== "ENABLED") {
      for (const cp of cps) setBlockers(draft, cp.id, ["TOTAL_BUDGET_EXHAUSTED"]);
      continue;
    }
    const first = g.campaigns[cps[0]!.id];
    rollBudget(draft, budget, date, Math.max(...cps.map((x) => x.targeting.scheduledDaysPerWeek)), plan.brand.id);
    const brt = budgetRt(draft, budget.id);
    const { daily, hardDay } = budgetDaily(budget, first, date, brt.spentTotal);
    // Day start for the campaigns of this budget: demand-led daily target.
    for (const cp of cps) startCampaignDay(draft, cp, date);
    const demandRatio = cps.reduce((s, cp) => s + campaignRt(draft, cp.id).demandToday, 0) / Math.max(1e-6, cps.reduce((s, cp) => s + campaignRt(draft, cp.id).demandEma, 0));
    let df = DAILY_BUDGET.demandLedPacing ? clamp(Math.pow(demandRatio || 1, PACING.demandFactor.exponent), PACING.demandFactor.min, PACING.demandFactor.max) : 1;
    // Underspending on a quieter day only happens when traffic can't fill the budget. A campaign that lost a big share
    // of yesterday's impressions to budget still has more demand than money (e.g. after a seasonal step down), so it
    // keeps pacing to its full average daily budget.
    if (df < 1 && cps.some((cp) => budgetBoundYesterday(campaignRt(draft, cp.id)))) df = 1;
    const monthLeft = budget.period === "DAILY" ? Math.max(0, brt.monthLimit - brt.spentMonth) : Infinity;
    // Demand-weighted share of what's left of the monthly charging limit (re-spread every day).
    const monthPace = budget.period === "DAILY" ? (brt.monthLeftDay ?? monthLeft) * (brt.monthShare ?? 1) * PACING.monthSlack : Infinity;
    // monthLeft is what's left for the rest of the month AFTER today's spend so far, while target is a whole-day
    // amount: compare like with like (spentDay + monthLeft), or a budget near its monthly limit pays today's spend
    // twice and stops early (the BFCM Cyber Monday under-delivery).
    const target = Math.min(daily * df, hardDay, brt.spentDay + monthLeft, monthPace);
    const hard = Math.max(0, Math.min(hardDay - brt.spentDay, budget.period === "DAILY" ? monthLeft : Infinity));
    for (const cp of cps) campaignRt(draft, cp.id).targetToday = target * (cps.length > 1 ? campaignRt(draft, cp.id).demandToday / Math.max(1e-6, cps.reduce((s, x) => s + campaignRt(draft, x.id).demandToday, 0)) : 1);
    const bs: BudgetState = { budget, campaigns: [], hard, soft: 0, target };
    // remaining demand share today (incl. this hour), respecting ad schedule of the first campaign
    const dow = dayOfWeek(date);
    const sh = scheduledShares(plan, cps[0]!, dow).shares;
    let rem = 0;
    for (let h = hour; h < 24; h++) rem += sh[h]!;
    const cur = sh[hour]!;
    bs.soft = rem > 0 ? (Math.max(0, target - brt.spentDay) * cur) / rem * PACING.hourlySlack : 0;
    for (const cp of cps) {
      const c = g.campaigns[cp.id]!;
      const rt = campaignRt(draft, cp.id);
      const bl: GoogleServingBlocker[] = [...blockers];
      if (cp.shopping?.blocker && (c.type === "SHOPPING" || !cp.units.length)) bl.push(cp.shopping.blocker);
      if (budget.period === "CUSTOM_PERIOD" && brt.spentTotal >= (budget.totalAmount ?? 0) - 0.01) bl.push("TOTAL_BUDGET_EXHAUSTED");
      if (budget.period === "DAILY" && monthLeft <= 0.01) bl.push("MONTHLY_LIMIT_REACHED");
      const sched = scheduleAt(cp.targeting, dow, hour);
      if (sched.f <= 0) bl.push("OUTSIDE_AD_SCHEDULE");
      setBlockers(draft, cp.id, bl);
      if (bl.some((b) => b !== "OUTSIDE_AD_SCHEDULE") || sched.f <= 0) {
        if (hourEnd) flushBatch(draft, customerId, cp.id, rt, date, batch, w.to);
        continue;
      }
      const ch = expectCampaign(draft, plan, cp, c, rt, date, hour, w.from);
      hours.push(ch);
      bs.campaigns.push(cp);
    }
    budgetStates.push(bs);
  }

  // Allocate allowance per campaign: budget-level throttle, then account balance.
  const alloc = new Map<CampaignHour, { fSearch: number; fShop: number; media: number; cap: number }>();
  let wantTotal = 0;
  for (const bs of budgetStates) {
    const chs = hours.filter((h) => bs.campaigns.includes(h.cp));
    const expected = chs.reduce((s, h) => s + h.costSearch + h.costShop + h.costMedia, 0);
    const allowance = Math.min(bs.hard, Math.max(bs.soft, 0));
    for (const h of chs) {
      const share = expected > 0 ? (h.costSearch + h.costShop + h.costMedia) / expected : 1 / Math.max(1, chs.length);
      const A = allowance * share;
      const sAndShop = h.costSearch + h.costShop;
      let media = 0;
      if (h.cp.media) {
        const mShare = h.cp.media.budgetShare;
        media = Math.min(h.costMedia, mShare >= 1 ? A : Math.max(A * mShare, A - sAndShop));
      }
      const left = Math.max(0, A - media);
      const f = sAndShop > 0 ? clamp(left / sAndShop, 0, 1) : 0;
      const cap = Math.min(bs.hard * share, A * 1.15 + 0.01);
      alloc.set(h, { fSearch: f, fShop: f, media, cap });
      wantTotal += f * sAndShop + media;
    }
  }
  const accountScale = wantTotal > room && wantTotal > 0 ? room / wantTotal : 1;

  for (const h of hours) {
    const a = alloc.get(h)!;
    const before = spendSnapshot(h.rt);
    const crng = rng.fork(h.cp.id);
    const res = realizeCampaign(draft, plan, h, a.fSearch * accountScale, a.fShop * accountScale, a.media * accountScale, hour, crng, date);
    // Hard caps: budget (2x daily / monthly / total) and account room.
    const hardCap = Math.min(a.cap, room);
    let spend = r2(res.cost);
    if (spend > hardCap) spend = r2(Math.max(0, hardCap));
    // Never round up past the account room (a $333.00 spending limit must not report $333.03).
    if (spend > room) spend = Math.max(0, Math.floor(room * 100 + 1e-6) / 100);
    // Make the reported rows add up to exactly what was charged, to the cent.
    allocateCents(h.rt, before, res.cost, spend, res.stKw);
    if (spend > 0) {
      chargeAccount(acct, spend);
      room = Math.max(0, room - spend);
      totalSpent += spend;
      recordSpend(draft, h.cp, h.c, spend, date, w.from);
    }
    afterHourControl(draft, plan, h, date, hour, a.fSearch * accountScale);
  }
  // Flush batch rows at the end of each batch window for every campaign of this customer.
  if (hourEnd) for (const cp of plan.campaigns) flushBatch(draft, customerId, cp.id, campaignRt(draft, cp.id), date, batch, w.to);
  void ctx;
  return totalSpent;
}

function budgetBoundYesterday(rt: CampaignRt): boolean {
  const d = rt.hist.at(-1);
  return !!d && d[6] > 0 && d[7] / d[6] >= PACING.budgetBoundLostShare;
}

function setBlockers(draft: SimState, campaignId: string, bl: GoogleServingBlocker[]) {
  const c = draft.google.campaigns[campaignId];
  if (!c) return;
  const uniq = [...new Set(bl)];
  if (uniq.join() !== c.serving.blockers.join()) c.serving.blockers = uniq;
}

function startCampaignDay(draft: SimState, cp: CampaignPlan, date: ISODate) {
  const rt = campaignRt(draft, cp.id);
  if (rt.day === date) return;
  rt.day = date;
  rt.spentToday = 0;
  rt.t = { impr: 0, clicks: 0, conv: 0, value: 0, elig: 0, lostBudget: 0, lostRank: 0, topImpr: 0, absImpr: 0, ceilingHits: 0, bidEvals: 0 };
  const dev = cp.targeting.device.MOBILE.share + cp.targeting.device.DESKTOP.share + cp.targeting.device.TABLET.share;
  rt.demandToday = cp.demandDaily * dev;
  rt.demandEma = rt.demandEma > 0 ? rt.demandEma * 0.88 + rt.demandToday * 0.12 : rt.demandToday;
  releasePipeline(rt, date);
  updateTargetController(rt, cp, draft, date);
}

/**
 * Target CPA / ROAS strategies aim for the target on average: once a day, compare the CPA (or ROAS) of the current
 * calibration's days (at most SMART_BIDDING.targetController.windowDays) with the target and nudge the bid
 * multiplier tk (Google: "sets bids to help get as many conversions as possible at or below the target CPA you set",
 * https://support.google.com/google-ads/answer/6268632). Results better than the target
 * raise bids (more volume) unless the budget is already the limit; worse results lower them. With no conversions and
 * little spend (a target far below the market) it probes slowly upward but stays far from winning, so a too-low
 * target keeps starving delivery; once the target is raised to a realistic level, delivery recovers within days.
 * Sim model constants in SMART_BIDDING.targetController.
 */
function updateTargetController(rt: CampaignRt, cp: CampaignPlan, state?: SimState, date?: ISODate) {
  const T = SMART_BIDDING.targetController;
  const target = cp.strategy === "CONV" ? cp.bidding.targetCpa : cp.strategy === "VALUE" ? cp.bidding.targetRoas : null;
  if (!target || !cp.conv.biddable) {
    if (rt.tk !== undefined) delete rt.tk;
    if (rt.tkTarget !== undefined) delete rt.tkTarget;
    if (rt.tkSince !== undefined) delete rt.tkSince;
    return;
  }
  // A material target change starts a new calibration (Google: bid strategy target changes can restart learning):
  // what was learned against the old target doesn't carry over, and neither do the results it bought (days starved by
  // a too-low target would otherwise read as "spend with no conversions" against the new one).
  if (rt.tkTarget === undefined || Math.abs(target / rt.tkTarget - 1) > T.resetChange) {
    rt.tkTarget = target;
    rt.tk = 1;
    if (date) rt.tkSince = date;
    return;
  }
  const since = rt.tkSince;
  const h = rt.hist.slice(-T.windowDays).filter((d) => !since || d[0] >= since);
  // Data exclusions (bidding-adjustments.ts): the excluded share of each day doesn't count toward CPA / ROAS.
  const c = state?.google.campaigns[cp.id];
  const keep = h.map((d) => (state && c ? 1 - excludedShare(state, c, d[0], { MOBILE: cp.targeting.device.MOBILE.share, DESKTOP: cp.targeting.device.DESKTOP.share, TABLET: cp.targeting.device.TABLET.share }) : 1));
  const spend = h.reduce((a, d, i) => a + d[1] * keep[i]!, 0);
  const conv = h.reduce((a, d, i) => a + d[4] * keep[i]!, 0);
  const value = h.reduce((a, d, i) => a + d[5] * keep[i]!, 0);
  let tk = rt.tk ?? 1;
  // Don't push bids up while the budget is what limits delivery (that only buys pricier clicks).
  const budgetBound = rt.lambda < 0.9 || budgetBoundYesterday(rt);
  if (conv >= T.minConversions && spend > 0) {
    // Results vs target, shrunk toward "on target" by a prior of T.priorConversions: a lucky or unlucky few days of
    // lumpy conversions shouldn't swing bids (Smart Bidding predicts conversion rates rather than chasing them).
    const unit = cp.conv.primaryValue || 50;
    const got = cp.strategy === "CONV" ? conv : value / unit;
    const want = cp.strategy === "CONV" ? spend / target : (spend * target) / unit;
    const ratio = (got + T.priorConversions) / (want + T.priorConversions);
    const step = clamp(Math.pow(ratio, T.gain), T.down, T.up);
    if (step < 1 || !budgetBound) tk *= step;
  } else if (!budgetBound && spend < T.probeSpendTargets * (cp.strategy === "CONV" ? target : cp.conv.primaryValue || 50)) tk *= T.probe;
  rt.tk = Math.round(clamp(tk, T.min, T.max) * 1000) / 1000;
}

/** Exported for delivery/local-services.ts (pay-per-lead spend goes through the same budget and billing books). */
export function recordSpend(draft: SimState, cp: Pick<CampaignPlan, "id" | "budgetId">, c: GoogleCampaign, spend: number, date: ISODate, at: string) {
  const rt = campaignRt(draft, cp.id);
  rt.spentToday = r2(rt.spentToday + spend);
  const b = draft.google.budgets[cp.budgetId];
  if (b) {
    const brt = budgetRt(draft, b.id);
    brt.spentDay = r2(brt.spentDay + spend);
    brt.spentMonth = r2(brt.spentMonth + spend);
    brt.spentTotal = r2(brt.spentTotal + spend);
    b.serving.spentToday = brt.spentDay;
    b.serving.spentThisMonth = brt.spentMonth;
    b.serving.spentTotal = brt.spentTotal;
  }
  c.serving.lastServedAt = at;
  if (!c.serving.firstServedDate) c.serving.firstServedDate = date;
  const cust = draft.google.customers[c.customerId];
  if (cust) {
    cust.billing.unbilledCost = r2(cust.billing.unbilledCost + spend);
    for (const p of cust.billing.promotions) if (p.status === "IN_PROGRESS" && promotionOpen(p, at)) p.spendProgress = r2(p.spendProgress + spend);
    const crt = customerRt(draft, c.customerId);
    if (!crt.firstSpendDate) crt.firstSpendDate = date;
    // Billing months are Pacific-time months (spec/account.ts BILLING_TIME_ZONE), not account-zone ones.
    const mk = monthKey(localDateOf(at, BILLING_TIME_ZONE));
    if (crt.costMonth !== mk) {
      crt.costMonth = mk;
      crt.costMonthAmount = 0;
      crt.costTxnId = null;
    }
    crt.costMonthAmount = r2((crt.costMonthAmount ?? 0) + spend);
  }
}

/** Hourly bid multiplier control for automated strategies (pacing / impression share). */
function afterHourControl(draft: SimState, plan: CustomerPlan, h: CampaignHour, date: ISODate, hour: number, f: number) {
  const { cp, rt } = h;
  const L = SMART_BIDDING.lambda;
  const dow = dayOfWeek(date);
  const ss = scheduledShares(plan, cp, dow);
  const tot = ss.total;
  let cum = 0;
  for (let x = 0; x <= hour; x++) cum += ss.shares[x]!;
  const paceTarget = rt.targetToday * (tot ? cum / tot : 1);
  const ratio = paceTarget > 0 ? rt.spentToday / paceTarget : 1;
  if (cp.strategy === "IS") {
    const t = cp.bidding.targetImpressionShare;
    const elig = rt.t.elig || 1;
    const got = t?.location === "ABSOLUTE_TOP_OF_PAGE" ? rt.t.absImpr / elig : t?.location === "TOP_OF_PAGE" ? rt.t.topImpr / elig : rt.t.impr / elig;
    const want = t?.fraction ?? 0.65;
    if (rt.t.elig > 5) rt.lambda = clamp(rt.lambda * (got < want ? 1.08 : 0.96), L.min, L.max);
    if (ratio > 1.15) rt.lambda = clamp(rt.lambda * L.down, L.min, L.max);
    return;
  }
  if (cp.strategy === "MANUAL" || cp.strategy === "CPM" || cp.strategy === "CPV" || cp.strategy === "CPC_TARGET") return;
  const hasTarget = (cp.strategy === "CONV" && cp.bidding.targetCpa) || (cp.strategy === "VALUE" && cp.bidding.targetRoas);
  const hi = hasTarget ? 1 : L.max;
  // Smart Bidding keeps bidding for conversions rather than chasing the cheapest clicks.
  const lo = cp.strategy === "CONV" || cp.strategy === "VALUE" ? SMART_BIDDING.convLambdaFloor : L.min;
  const searchy = h.costSearch + h.costShop > 0;
  // Budget-throttled hours mean bids can come down and still spend the budget (more clicks per dollar), down to
  // SMART_BIDDING.convLambdaFloor for conversion-based strategies (calibration notes there).
  if (searchy && f < 0.9) rt.lambda = clamp(rt.lambda * (f < 0.5 ? 0.88 : 0.94), lo, hi);
  else if (ratio > 1.08) rt.lambda = clamp(rt.lambda * L.down, lo, hi);
  else if (ratio < 0.92 && paceTarget > 0) rt.lambda = clamp(rt.lambda * L.up, lo, hi);
  void draft;
}
