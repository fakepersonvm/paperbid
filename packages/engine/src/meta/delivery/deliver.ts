// OWNER: meta delivery team. The hourly auction and funnel.
//
// Per account, per hour:
//   1. Budget: today's pacing target (campaign budget for Advantage+ campaign budget, else ad set)
//      released hour by hour (pacing.ts). Advantage+ campaign budget splits the campaign's hour
//      allowance across ad sets by predicted efficiency, honoring ad set spend limits.
//   2. Auction: each ad's total value ~ bid x estimated action rate x ad quality competes with the
//      market (brand vertical CPM, Q4/BFCM pressure, competitor events). We express this as the CPM the
//      ad set pays and the share of auctions it can win: higher quality lowers the price; cost per
//      result goals / bid caps / ROAS goals below what the market needs shrink the auctions it enters
//      (under-delivery); small audiences run out of inventory and pay more as frequency rises.
//   3. Spend is capped by the account's spendableBudget (balance and spending limit) and campaign
//      spending limits, then charged with chargeAccount.
//   4. Funnel: impressions -> clicks -> landing page views -> funnel events (brand funnel rates),
//      engagement, video, leads, messages, calls, installs. Conversions are split into attribution
//      windows (attribution.ts) and written to the ad's daily StatRow (one per ad per day).

import type { Ctx, SimState, StatRow, TickWindow } from "../../core/types.ts";
import type { Rng } from "../../core/rng.ts";
import { addHours, type ISODate } from "../../core/time.ts";
import { localWindow, type LocalWindow } from "../../core/clock.ts";
import { chargeAccount, spendableBudget } from "../../core/workspace.ts";
import { reportingExtraDelayHours } from "../../chaos/index.ts";
import { policyDeliveryBlocked } from "../../policy/enforcement.ts";
import type { MetaAd, MetaAdSet, MetaCampaign, MetaDeliveryRuntime } from "../types.ts";
import { adCanDeliver, attrKey, resolveBudget, type ResolvedBudget } from "../model.ts";
import { LEARNING_PHASE } from "../spec/learning.ts";
import { brandForAccount, memo, pushAdRow, statsIndex } from "./cache.ts";
import { adQuality, adSetProfile, adHasVideo, datasetForAdSet, FORM_COMPLETION, isLeadFormLocation, isWebsiteLocation, type AdSetProfile } from "./profile.ts";
import { clickWindowShares } from "./attribution.ts";
import { dayTarget, hourAllowance, inDaypart, spentToday, type DayTarget } from "./pacing.ts";
import { windowReach } from "./reach.ts";
import { onDelivered, addLearningEvents } from "./learning.ts";
import { recordEvents } from "./datasets.ts";
import { createLeads } from "./leads.ts";
import { accrueSpend } from "./billing.ts";
import { pairOverlap, scaleEffect, type ScaleEffect } from "./scale.ts";
import { addDays, allocateInt, clamp, hashLognormal, r2, weekStartOf } from "./util.ts";

// ---------------------------------------------------------------------------------------------
// Entity tree (membership can't change during an advance(); statuses can)
// ---------------------------------------------------------------------------------------------

export interface MetaTree {
  campaignsByAccount: Map<string, MetaCampaign[]>;
  adSetsByCampaign: Map<string, MetaAdSet[]>;
  adsByAdSet: Map<string, MetaAd[]>;
}

export function metaTree(state: SimState): MetaTree {
  return memo(state, `tree|${Object.keys(state.meta.campaigns).length}|${Object.keys(state.meta.adSets).length}|${Object.keys(state.meta.ads).length}`, () => {
    const t: MetaTree = { campaignsByAccount: new Map(), adSetsByCampaign: new Map(), adsByAdSet: new Map() };
    const push = <T>(m: Map<string, T[]>, k: string, v: T) => {
      let a = m.get(k);
      if (!a) m.set(k, (a = []));
      a.push(v);
    };
    for (const c of Object.values(state.meta.campaigns)) push(t.campaignsByAccount, c.accountId, c);
    for (const s of Object.values(state.meta.adSets)) push(t.adSetsByCampaign, s.campaignId, s);
    for (const a of Object.values(state.meta.ads)) push(t.adsByAdSet, a.adSetId, a);
    return t;
  });
}

// ---------------------------------------------------------------------------------------------
// Runtime bookkeeping
// ---------------------------------------------------------------------------------------------

export function touchRuntime(rt: MetaDeliveryRuntime, date: ISODate) {
  if (rt.spendTodayDate !== date) {
    rt.spendToday = 0;
    rt.spendTodayDate = date;
    rt.budgetExhaustedToday = false;
  }
  const ws = weekStartOf(date);
  if (rt.weekStart !== ws) {
    rt.weekStart = ws;
    rt.spendThisWeek = 0;
  }
}

function bump(rt: MetaDeliveryRuntime, date: ISODate, spend: number, impressions: number, now: string) {
  touchRuntime(rt, date);
  rt.spendToday = r2(rt.spendToday + spend);
  rt.spendThisWeek = r2(rt.spendThisWeek + spend);
  rt.lifetimeSpend = r2(rt.lifetimeSpend + spend);
  rt.lifetimeImpressions += impressions;
  if (impressions > 0) {
    rt.lastDeliveredAt = now;
    rt.firstDeliveredAt ??= now;
  }
}

// ---------------------------------------------------------------------------------------------
// Frequency / saturation
// ---------------------------------------------------------------------------------------------

/** Impressions of a set of ads over the `days` days before `date` (excluding today). */
export function pastImpressions(state: SimState, adIds: string[], date: ISODate, days: number): number {
  const idx = statsIndex(state);
  let n = 0;
  for (let d = 1; d <= days; d++) {
    const day = addDays(date, -d);
    for (const id of adIds) n += idx.byAdDate.get(`${id}|${day}`)?.metrics.impressions ?? 0;
  }
  return n;
}

/** 7-day frequency of an ad set (impressions / estimated reach), including today so far. */
export function adSetFrequency7d(state: SimState, adSet: MetaAdSet, ads: MetaAd[], date: ISODate, pool: number): number {
  const ids = ads.map((a) => a.id);
  const past = memo(state, `imp6|${adSet.id}|${date}`, () => pastImpressions(state, ids, date, 6));
  const idx = statsIndex(state);
  let today = 0;
  for (const id of ids) today += idx.byAdDate.get(`${id}|${date}`)?.metrics.impressions ?? 0;
  const I = past + today;
  if (I <= 0) return 0;
  return I / windowReach(I, pool, 7);
}

// ---------------------------------------------------------------------------------------------
// Bid strategies
// ---------------------------------------------------------------------------------------------

export interface BidEffect {
  /** Share of eligible auctions the strategy lets the ad set enter (1 = unconstrained). */
  fraction: number;
  /** CPM multiplier (constrained strategies buy cheaper inventory; generous bid caps overpay). */
  cpmMult: number;
  /** Whether the strategy can bid above the "cheap" inventory when the budget asks for more. */
  canEscalate: boolean;
}

/** How a bid strategy constrains delivery given the cost per result the market needs right now. */
export function bidEffect(rb: Pick<ResolvedBudget, "bidStrategy" | "bidAmount" | "roasGoal">, cprNeeded: number, valuePerResult: number): BidEffect {
  switch (rb.bidStrategy) {
    case "COST_CAP": {
      const r = (rb.bidAmount ?? 0) / Math.max(0.001, cprNeeded);
      const f = clamp((r - 0.65) / 0.55, 0, 1);
      return { fraction: f, cpmMult: 0.84 + 0.16 * f, canEscalate: r > 1.25 };
    }
    case "LOWEST_COST_WITH_BID_CAP": {
      const r = (rb.bidAmount ?? 0) / Math.max(0.001, cprNeeded);
      const f = clamp((r - 0.75) / 0.6, 0, 1);
      return { fraction: f, cpmMult: r > 1 ? 1 + 0.12 * Math.min(1, r - 1) : 0.86 + 0.14 * f, canEscalate: false };
    }
    case "LOWEST_COST_WITH_MIN_ROAS": {
      if (valuePerResult <= 0) return { fraction: 0.04, cpmMult: 0.85, canEscalate: false };
      const expected = valuePerResult / Math.max(0.001, cprNeeded);
      const r = expected / Math.max(0.01, rb.roasGoal ?? 1);
      const f = clamp((r - 0.6) / 0.55, 0, 1);
      return { fraction: f, cpmMult: 0.85 + 0.15 * f, canEscalate: r > 1.3 };
    }
    default:
      return { fraction: 1, cpmMult: 1, canEscalate: true };
  }
}

// ---------------------------------------------------------------------------------------------
// Planning (spend + impressions); the funnel runs after account-level caps are applied
// ---------------------------------------------------------------------------------------------

interface AdPlan {
  ad: MetaAd;
  quality: number;
  impressions: number;
  spend: number;
}

export interface AdSetPlan {
  campaign: MetaCampaign;
  adSet: MetaAdSet;
  profile: AdSetProfile;
  ads: MetaAd[];
  allowance: number;
  cpm: number;
  impressions: number;
  spend: number;
  bid: BidEffect;
  /** Spend stopped because the auction/audience couldn't absorb the allowance. */
  limited: boolean;
  perAd: AdPlan[];
  learning: boolean;
  freq7: number;
  /** Diminishing returns at this ad set's planned daily spend (scale.ts). */
  scale: ScaleEffect;
}

const isLearning = (s: MetaAdSet) => s.learning.phase === "learning" || s.learning.phase === "not_started";

/** Ad weight inside an ad set: Meta concentrates delivery on the ad it predicts performs best. */
function adWeights(state: SimState, ads: MetaAd[], quals: number[], now: string): number[] {
  const total = ads.reduce((a, x) => a + x.delivery.lifetimeImpressions, 0);
  return ads.map((ad, i) => {
    const perf = quals[i]! * (1 - ad.creativeHealth.fatigue * 0.6);
    const share = total > 0 ? ad.delivery.lifetimeImpressions / total : 1 / ads.length;
    const fresh = !ad.delivery.firstDeliveredAt || Date.parse(now) - Date.parse(ad.delivery.firstDeliveredAt) < 48 * 3_600_000 ? 1.6 : 1;
    return Math.pow(Math.max(0.05, perf), 3.2) * (0.2 + share) * fresh;
  });
}

/** Planned daily spend of an ad set (its own daily budget, its share of a campaign budget, or a lifetime budget
 * spread over its schedule). */
function plannedDailySpend(state: SimState, campaign: MetaCampaign, adSet: MetaAdSet, liveInCampaign: number): number {
  const rb = resolveBudget(campaign, adSet);
  if (!rb.budget) return 0;
  let daily = rb.budget.amount;
  if (rb.budget.type !== "DAILY") {
    const sched = rb.level === "campaign" ? campaign.schedule ?? adSet.schedule : adSet.schedule;
    const days = sched.endTime ? Math.max(1, (Date.parse(sched.endTime) - Date.parse(sched.startTime)) / 86_400_000) : 30;
    daily = rb.budget.amount / days;
  }
  if (rb.level === "campaign") daily *= campaign.budgetAllocation[adSet.id] ?? 1 / Math.max(1, liveInCampaign);
  return daily;
}

/** Daily spend of the account's other live ad sets that enter the same auctions as `adSet`, weighted by how much
 * they overlap (scale.ts: overlapping ad sets share one diminishing-returns curve). */
export function overlappingDailySpend(state: SimState, adSet: MetaAdSet, from: string): number {
  const live = memo(state, `ovl|${adSet.accountId}|${from}`, () => {
    const out: { adSet: MetaAdSet; key: string; daily: number }[] = [];
    const sets = Object.values(state.meta.adSets).filter((x) => x.accountId === adSet.accountId && x.publishedAt && x.status === "ACTIVE");
    const perCampaign = new Map<string, number>();
    for (const x of sets) perCampaign.set(x.campaignId, (perCampaign.get(x.campaignId) ?? 0) + 1);
    for (const x of sets) {
      const c = state.meta.campaigns[x.campaignId];
      if (!c || !c.publishedAt || c.status !== "ACTIVE") continue;
      out.push({ adSet: x, key: JSON.stringify(x.audience.locations.include.map((l) => l.key).sort()), daily: plannedDailySpend(state, c, x, perCampaign.get(x.campaignId) ?? 1) });
    }
    return out;
  });
  const key = JSON.stringify(adSet.audience.locations.include.map((l) => l.key).sort());
  let shared = 0;
  for (const o of live) if (o.adSet.id !== adSet.id && o.key === key && o.daily > 0) shared += o.daily * pairOverlap(adSet, o.adSet);
  return shared;
}

export function planAdSet(state: SimState, campaign: MetaCampaign, adSet: MetaAdSet, ads: MetaAd[], allowance: number, rb: ResolvedBudget, w: LocalWindow, dailyRate?: number): AdSetPlan | null {
  const date = w.date;
  const hour = w.hour;
  const brand = brandForAccount(state, adSet.accountId);
  if (!brand) return null;
  const profile = adSetProfile(state, campaign, adSet, date);
  if (!profile || !profile.placements.length) return null;
  const learning = isLearning(adSet);
  const vol = learning ? LEARNING_PHASE.learningVolatility : LEARNING_PHASE.stableVolatility;
  const quals = ads.map((a) => memo(state, `q|${a.id}|${a.creativeId}|${a.updatedAt}|${a.review.status}|${date}`, () => adQuality(state, a, brand)));
  const weights = adWeights(state, ads, quals, w.from);
  const wsum = weights.reduce((a, b) => a + b, 0) || 1;
  const qAvg = quals.reduce((a, q, i) => a + q * weights[i]!, 0) / wsum;
  const qf = 0.6 + 0.8 * qAvg;
  const freq7 = adSetFrequency7d(state, adSet, ads, date, profile.pool);
  const satCpm = 1 + 0.1 * Math.pow(Math.max(0, freq7 - 1.8), 1.2);
  const satCtr = Math.max(0.55, 1 - 0.06 * Math.max(0, freq7 - 2));
  const dayShock = hashLognormal(vol * 0.5, state.seed, "cpm", adSet.id, date);
  const hourShare = (brand.seasonality.hourly[hour] ?? 1) / (brand.seasonality.hourly.reduce((a, b) => a + b, 0) || 24);
  const hourFactor = 0.94 + 0.06 * hourShare * 24;
  const hourNoise = hashLognormal(0.08, state.seed, "cpmh", adSet.id, w.from);
  // Bigger budgets reach less responsive people and pricier inventory (diminishing returns).
  const scale = scaleEffect((dailyRate ?? allowance * 24) + overlappingDailySpend(state, adSet, w.from), profile.cpm, profile.pool);
  let cpm = profile.cpm * scale.cpm * satCpm * Math.pow(qf, -0.35) * (learning ? 1.14 : 1) * dayShock * hourFactor * hourNoise;

  // What a result costs right now (for bid/cost controls).
  const clickBased = !["impressions", "reach", "estimated_ad_recallers", "thruplays", "video_2s_continuous_views", "page_likes", "event_responses", "reminders_set"].includes(profile.resultMetric);
  const resultQ = clickBased ? qf * satCtr * scale.cvr * (learning ? 1 / 1.12 : 1) : 1;
  const cprNow = cpm / Math.max(1e-6, profile.resultsPerMille * resultQ);
  const bid = bidEffect(rb, cprNow, profile.valuePerResult);
  cpm *= bid.cpmMult;

  // Inventory this hour: the reachable pool sees ~0.55 eligible impressions a day for this advertiser.
  const dailyCap = profile.pool * 0.55 * (adSet.frequencyCap ? clamp(adSet.frequencyCap.impressions / Math.max(1, adSet.frequencyCap.days), 0.1, 1) : 1);
  const capImp = dailyCap * (brand.seasonality.hourly[hour] ?? 1) / (brand.seasonality.hourly.reduce((a, b) => a + b, 0) || 24) * bid.fraction;
  const wanted = (allowance / cpm) * 1000;
  let impressions: number;
  let limited = false;
  if (wanted <= capImp) impressions = wanted;
  else if (bid.canEscalate && capImp > 0) {
    // Pay up for more marginal inventory: price rises with the overshoot.
    const extra = 1 - Math.exp(-(wanted / capImp - 1));
    impressions = capImp * (1 + 0.6 * extra);
    cpm *= Math.pow(impressions / capImp, 1.5);
    const affordable = (allowance / cpm) * 1000;
    if (affordable < impressions) impressions = affordable;
    else limited = true;
  } else {
    impressions = capImp;
    limited = true;
  }
  impressions = Math.floor(impressions);
  if (impressions <= 0) return { campaign, adSet, profile, ads, allowance, cpm, impressions: 0, spend: 0, bid, limited: true, perAd: [], learning, freq7, scale };
  let spend = r2((impressions * cpm) / 1000);
  if (spend > allowance) {
    spend = r2(allowance);
    impressions = Math.floor((spend / cpm) * 1000);
  }
  const split = allocateInt(impressions, weights);
  const perAd: AdPlan[] = ads.map((ad, i) => ({ ad, quality: quals[i]!, impressions: split[i]!, spend: 0 }));
  distributeSpend(perAd, spend);
  return { campaign, adSet, profile, ads, allowance, cpm, impressions, spend, bid, limited, perAd, learning, freq7, scale };
}

function distributeSpend(perAd: AdPlan[], spend: number) {
  const imps = perAd.reduce((a, p) => a + p.impressions, 0);
  let left = r2(spend);
  perAd.forEach((p, i) => {
    const s = i === perAd.length - 1 ? left : r2((spend * p.impressions) / Math.max(1, imps));
    p.spend = Math.max(0, Math.min(left, s));
    left = r2(left - p.spend);
  });
}

/** Scale a plan down (account balance / spending limit reached). */
export function scalePlan(plan: AdSetPlan, factor: number, exactSpend?: number) {
  plan.impressions = Math.floor(plan.impressions * factor);
  plan.spend = exactSpend !== undefined ? Math.max(0, r2(exactSpend)) : Math.floor(plan.spend * factor * 100) / 100;
  const split = allocateInt(plan.impressions, plan.perAd.map((p) => p.impressions));
  plan.perAd.forEach((p, i) => (p.impressions = split[i]!));
  distributeSpend(plan.perAd, plan.spend);
}

// ---------------------------------------------------------------------------------------------
// Funnel and stats
// ---------------------------------------------------------------------------------------------

function todayRow(state: SimState, ad: MetaAd, date: ISODate): StatRow {
  const idx = statsIndex(state);
  const existing = idx.byAdDate.get(`${ad.id}|${date}`);
  if (existing) return existing;
  return pushAdRow(state, { date, platform: "meta", accountId: ad.accountId, campaignId: ad.campaignId, groupId: ad.adSetId, adId: ad.id, metrics: {} });
}

function add(m: Record<string, number>, k: string, v: number) {
  if (!v) return;
  m[k] = (m[k] ?? 0) + v;
}
function addMoney(m: Record<string, number>, k: string, v: number) {
  if (!v) return;
  m[k] = r2((m[k] ?? 0) + v);
}

/** Split eventual conversions into the reporting windows and add them to the metric bag. */
function addConversions(m: Record<string, number>, rng: Rng, metric: string, n: number, p: { p1: number; p7: number }, value: { key: string | null; avg: number }): { c7: number; c1: number; ev: number; view: number } {
  if (n <= 0) return { c7: 0, c1: 0, ev: 0, view: 0 };
  // ~78% link-click-through, ~3% engage-through (likes/shares/saves, 5s video), ~19% view-through.
  const click = rng.binomial(n, 0.78);
  const rest = n - click;
  const ev = rng.binomial(rest, 0.14);
  const view = rest - ev;
  const c1 = rng.binomial(click, p.p1);
  const c7 = c1 + rng.binomial(click - c1, p.p7 >= 1 ? 1 : clamp((p.p7 - p.p1) / Math.max(1e-6, 1 - p.p1), 0, 1));
  add(m, attrKey(metric, "1d_click"), c1);
  add(m, attrKey(metric, "7d_click"), c7);
  // 28-day click is only stored when it differs from 7-day click (reporting fills it in).
  if (click > c7 || m[attrKey(metric, "28d_click")] !== undefined) {
    if (m[attrKey(metric, "28d_click")] === undefined) m[attrKey(metric, "28d_click")] = (m[attrKey(metric, "7d_click")] ?? 0) - c7;
    add(m, attrKey(metric, "28d_click"), click);
  }
  add(m, attrKey(metric, "1d_ev"), ev);
  add(m, attrKey(metric, "1d_view"), view);
  if (value.key && value.avg > 0) {
    const avg = value.avg * rng.lognormal(0.28 / Math.sqrt(Math.max(1, n)));
    addMoney(m, attrKey(value.key, "1d_click"), c1 * avg);
    addMoney(m, attrKey(value.key, "7d_click"), c7 * avg);
    if (click > c7 || m[attrKey(value.key, "28d_click")] !== undefined) {
      if (m[attrKey(value.key, "28d_click")] === undefined) m[attrKey(value.key, "28d_click")] = r2((m[attrKey(value.key, "7d_click")] ?? 0) - c7 * avg);
      addMoney(m, attrKey(value.key, "28d_click"), click * avg);
    }
    addMoney(m, attrKey(value.key, "1d_ev"), ev * avg);
    addMoney(m, attrKey(value.key, "1d_view"), view * avg);
  }
  return { c7, c1, ev, view };
}

/** Results for the learning counter under the ad set's attribution setting. */
function resultUnderSetting(adSet: MetaAdSet, s: { c7: number; c1: number; ev: number; view: number }): number {
  const a = adSet.attribution;
  return (a.clickThroughDays === 1 ? s.c1 : s.c7) + (a.engageThroughDays ? s.ev : 0) + (a.viewThroughDays ? s.view : 0);
}

/** availableAt for rows written this hour (later during chaos reporting_delay incidents). */
function availableAtFor(state: SimState, to: string): string {
  return memo(state, `avail|${to}`, () => {
    const extra = reportingExtraDelayHours(state, "meta");
    return extra > 0 ? addHours(to, extra) : to;
  });
}

interface CommitResult {
  learningEvents: number;
}

export function commitAd(draft: SimState, ctx: Ctx, plan: AdSetPlan, ap: AdPlan, w: LocalWindow): CommitResult {
  const { adSet, campaign, profile } = plan;
  const ad = ap.ad;
  const I = ap.impressions;
  const date = w.date;
  const brand = profile.brand;
  const rng = ctx.rng.fork(`ad:${ad.id}`);
  const row = todayRow(draft, ad, date);
  const m = row.metrics;
  const vol = plan.learning ? LEARNING_PHASE.learningVolatility : LEARNING_PHASE.stableVolatility;
  const qf = 0.6 + 0.8 * ap.quality;
  const fat = ad.creativeHealth.fatigue;
  const fatigueMult = 1 - fat * (1 - brand.meta.creativeFatigue.minMultiplier);
  const satCtr = Math.max(0.55, 1 - 0.06 * Math.max(0, plan.freq7 - 2));
  const ctrShock = hashLognormal(vol * 0.45, draft.seed, "ctr", ad.id, date);
  const cvrShock = hashLognormal(vol * 0.6, draft.seed, "cvr", adSet.id, date) * (plan.learning ? 1 / 1.12 : 1) * plan.scale.cvr;
  const ctr = clamp(profile.ctr * qf * fatigueMult * satCtr * ctrShock, 0.0002, 0.2);
  const goal = adSet.performanceGoal;
  const loc = adSet.conversionLocation;
  const website = isWebsiteLocation(loc);
  const engagementGoal = goal === "POST_ENGAGEMENT" || campaign.objective === "OUTCOME_ENGAGEMENT";

  add(m, "impressions", I);
  addMoney(m, "spend", ap.spend);
  const lc = rng.binomial(I, ctr);
  const reactions = rng.binomial(I, 0.0016 * qf * (engagementGoal ? 2.6 : 1));
  const comments = rng.binomial(I, 0.00018 * qf * (engagementGoal ? 2.2 : 1));
  const shares = rng.binomial(I, 0.00016 * qf * (engagementGoal ? 2.2 : 1));
  const saves = rng.binomial(I, 0.00025 * qf * (engagementGoal ? 1.8 : 1));
  const otherClicks = rng.binomial(I, 0.0055 * qf);
  add(m, "link_clicks", lc);
  if (website) add(m, "outbound_clicks", lc - (lc > 30 ? Math.round(lc * 0.03) : 0));
  add(m, "clicks", lc + otherClicks + reactions + comments + shares);
  add(m, "post_reactions", reactions);
  add(m, "post_comments", comments);
  add(m, "post_shares", shares);
  add(m, "post_saves", saves);
  let engagement = lc + reactions + comments + shares + saves + Math.round(otherClicks * 0.6);
  if (ad.creative.format === "CAROUSEL") add(m, "carousel_card_clicks", Math.round(lc * 0.85));

  // Video
  let thruAdded = 0;
  let v2Added = 0;
  if (adHasVideo(draft, ad)) {
    const vid = ad.creative.media.map((x) => (x.kind === "video" ? draft.meta.videos[x.id] : undefined)).find(Boolean);
    const dur = vid?.durationSec ?? 15;
    const boost = goal === "THRUPLAY" || goal === "TWO_SECOND_CONTINUOUS_VIDEO_VIEWS" ? 1.25 : 1;
    const plays = rng.binomial(I, 0.62);
    const v2 = rng.binomial(plays, clamp(0.46 * boost * qf, 0, 0.95));
    const v3 = rng.binomial(plays, clamp(0.38 * boost * qf, 0, 0.9));
    const p25 = rng.binomial(v3, clamp(0.55 * Math.pow(15 / Math.max(6, dur), 0.3), 0, 0.95));
    const p50 = rng.binomial(p25, 0.62);
    const p75 = rng.binomial(p50, 0.7);
    const p95 = rng.binomial(p75, 0.8);
    const p100 = rng.binomial(p95, 0.9);
    const pos = 15 / Math.max(1, dur);
    const thru = dur <= 15 ? p95 : pos <= 0.25 ? Math.round(p25 * 1.05) : pos <= 0.5 ? Math.round((p25 + p50) / 2) : pos <= 0.75 ? Math.round((p50 + p75) / 2) : p95;
    add(m, "video_plays", plays);
    add(m, "video_2s_continuous_views", v2);
    add(m, "video_3s_views", v3);
    add(m, "video_p25", p25);
    add(m, "video_p50", p50);
    add(m, "video_p75", p75);
    add(m, "video_p95", p95);
    add(m, "video_p100", p100);
    thruAdded = Math.round(thru * boost);
    v2Added = v2;
    add(m, "thruplays", thruAdded);
    addMoney(m, "video_avg_watch_seconds_sum", plays * Math.min(dur, 1.8 + dur * 0.16));
    engagement += v3;
  }
  add(m, "post_engagement", engagement);
  const recallers = rng.binomial(I, clamp(0.03 * qf * (goal === "AD_RECALL_LIFT" ? 1.5 : 1), 0, 0.2));

  // Landing page views
  let lpv = 0;
  if (website || loc === "NONE") {
    lpv = website ? rng.binomial(lc, clamp(profile.lpvRate, 0, 0.98)) : 0;
    add(m, "landing_page_views", lpv);
  }

  // Destination-specific actions
  let learningEvents = 0;
  const counted = (metric: string, n: number) => {
    if (metric === profile.resultMetric) learningEvents += n;
  };
  if (loc === "MESSAGING_APPS" || goal === "CONVERSATIONS") {
    const conv = rng.binomial(lc, clamp(0.42 * cvrShock, 0, 0.9));
    add(m, "messaging_conversations_started", conv);
    counted("messaging_conversations_started", conv);
  }
  if (loc === "CALLS" || goal === "QUALITY_CALL") {
    const calls = rng.binomial(lc, clamp(0.3 * cvrShock, 0, 0.9));
    add(m, "calls_placed", calls);
    counted("calls_placed", calls);
  }
  if (loc === "INSTAGRAM_OR_FACEBOOK" || goal === "VISIT_INSTAGRAM_PROFILE") {
    const visits = rng.binomial(lc, 0.9);
    add(m, "instagram_profile_visits", visits);
    const follows = rng.binomial(visits, 0.08);
    add(m, "follows", follows);
    counted("instagram_profile_visits", visits);
    const ig = ad.identity.instagramAccountId ? draft.meta.instagramAccounts[ad.identity.instagramAccountId] : undefined;
    if (ig) ig.followers += follows;
  }
  if (loc === "FACEBOOK_PAGE" || goal === "PAGE_LIKES") {
    const likes = rng.binomial(I, clamp(0.0035 * qf * cvrShock, 0, 0.05));
    add(m, "page_likes", likes);
    add(m, "page_engagement", likes + reactions);
    counted("page_likes", likes);
    const page = ad.identity.pageId ? draft.meta.pages[ad.identity.pageId] : undefined;
    if (page) {
      page.likes += likes;
      page.followers += likes;
    }
  }
  if (goal === "EVENT_RESPONSES") {
    const r = rng.binomial(I, 0.004 * qf);
    add(m, "event_responses", r);
    counted("event_responses", r);
  }
  if (goal === "REMINDERS_SET") {
    const r = rng.binomial(I, 0.003 * qf);
    add(m, "reminders_set", r);
    counted("reminders_set", r);
  }
  // Instant forms
  if (isLeadFormLocation(loc)) {
    const form = ad.creative.destination.leadFormId ? draft.meta.leadForms[ad.creative.destination.leadFormId] : undefined;
    if (form && form.status === "published") {
      const opens = lc;
      form.stats.opens += opens;
      add(m, "instant_experience_opens", opens);
      const rate = (FORM_COMPLETION[form.formType] ?? 0.15) * profile.market.cvrIndex * cvrShock * Math.pow(profile.audience.affinity, 0.8);
      const leads = rng.binomial(opens, clamp(rate, 0, 0.6));
      add(m, "leads_on_facebook", leads);
      counted("leads_on_facebook", leads);
      const qualityShare = form.formType === "HIGHER_INTENT" ? 0.42 : goal === "QUALITY_LEAD" ? 0.4 : 0.26;
      if (form.crmConnected) {
        const cl = rng.binomial(leads, qualityShare);
        add(m, "conversion_leads", cl);
        counted("conversion_leads", cl);
      }
      createLeads(draft, ctx, rng, form, ad, leads, qualityShare);
    }
  }

  // Website / app funnel events (eventual conversions from this hour's clicks)
  const p = clickWindowShares(brand);
  const ds = datasetForAdSet(draft, adSet, ad);
  if (website || !isLeadFormLocation(loc)) {
    if (ds && lpv > 0) recordEvents(ds, date, ctx.now, "PageView", lpv, { fromAds: Math.round(lpv * 0.82), value: 0 });
    for (const e of profile.events) {
      const real = rng.binomial(lc, clamp(e.ratePerClick * cvrShock * 1.25, 0, 0.95));
      if (real <= 0) continue;
      const reported = e.coverage <= 1 ? rng.binomial(real, clamp(e.coverage, 0, 1)) : real + rng.binomial(real, clamp(e.coverage - 1, 0, 1));
      const s = addConversions(m, rng, e.metric, reported, p, { key: e.valueMetric, avg: e.avgValue });
      if (e.metric === profile.resultMetric) learningEvents += resultUnderSetting(adSet, s);
      if (ds && e.event !== "custom_conversion" && e.event !== "MobileAppInstall") recordEvents(ds, date, ctx.now, e.event, real, { fromAds: reported, value: e.valueMetric ? reported * e.avgValue : 0 });
      if (e.event === "custom_conversion" && reported > 0 && adSet.conversionEvent?.customConversionId) {
        const cc = draft.meta.customConversions[adSet.conversionEvent.customConversionId];
        if (cc) cc.lastFiredAt = ctx.now;
      }
    }
  }

  // Reach for the ad today (pool shared by the ad set's ads).
  row.metrics.reach = windowReach(row.metrics.impressions ?? 0, profile.pool, 1);
  if (recallers) row.metrics.estimated_ad_recallers = Math.min(row.metrics.reach, (row.metrics.estimated_ad_recallers ?? 0) + recallers);
  row.availableAt = availableAtFor(draft, w.to);

  // Organic post engagement on the ad's post.
  const post = ad.postId ? draft.meta.posts[ad.postId] : undefined;
  if (post) {
    post.engagement.reactions += reactions;
    post.engagement.comments += comments;
    post.engagement.shares += shares;
    post.engagement.saves += saves;
  }

  // Result-metric learning events for click/impression based goals.
  if (["link_clicks", "landing_page_views", "thruplays", "video_2s_continuous_views", "post_engagement"].includes(profile.resultMetric)) {
    const k = profile.resultMetric;
    learningEvents += k === "link_clicks" ? lc : k === "landing_page_views" ? lpv : k === "post_engagement" ? engagement : k === "thruplays" ? thruAdded : v2Added;
  }
  return { learningEvents };
}

// ---------------------------------------------------------------------------------------------
// Account hour
// ---------------------------------------------------------------------------------------------

interface CampaignBudgetInfo {
  target: DayTarget;
  allowance: number;
}

function adSetRunning(adSet: MetaAdSet, from: string): boolean {
  if (adSet.schedule.startTime > from) return false;
  if (adSet.schedule.endTime && adSet.schedule.endTime <= from) return false;
  return true;
}

/** Ad sets eligible to spend this hour, with their deliverable ads. */
function eligible(state: SimState, tree: MetaTree, campaign: MetaCampaign, w: LocalWindow): { adSet: MetaAdSet; ads: MetaAd[] }[] {
  const out: { adSet: MetaAdSet; ads: MetaAd[] }[] = [];
  // Ad schedules run in the ad account's time zone (core/clock.ts).
  const dow = w.dow;
  const hour = w.hour;
  for (const adSet of tree.adSetsByCampaign.get(campaign.id) ?? []) {
    if (adSet.publishedAt === null || adSet.status !== "ACTIVE" || !adSetRunning(adSet, w.from)) continue;
    const rb = resolveBudget(campaign, adSet);
    if (rb.budget?.type === "LIFETIME" && !inDaypart(adSet.dayparting, dow, hour)) continue;
    const ads = (tree.adsByAdSet.get(adSet.id) ?? []).filter((a) => a.publishedAt !== null && adCanDeliver(state, a));
    if (ads.length) out.push({ adSet, ads });
  }
  return out;
}

function campaignSchedule(campaign: MetaCampaign, sets: MetaAdSet[]): { startTime: string; endTime: string | null } {
  if (campaign.schedule) return campaign.schedule;
  const starts = sets.map((s) => s.schedule.startTime).sort();
  const ends = sets.map((s) => s.schedule.endTime);
  return { startTime: starts[0] ?? campaign.createdAt, endTime: ends.some((e) => e === null) ? null : (ends as string[]).sort().at(-1) ?? null };
}

/** Advantage+ campaign budget: split the campaign's hour allowance across ad sets. */
function cboSplit(state: SimState, campaign: MetaCampaign, sets: { adSet: MetaAdSet; ads: MetaAd[] }[], info: CampaignBudgetInfo, date: ISODate, hour: number): number[] {
  const scores = sets.map(({ adSet }) => {
    const prof = adSetProfile(state, campaign, adSet, date);
    if (!prof) return 0;
    let s = 1 / Math.max(0.01, prof.expectedCpr);
    if (prof.valuePerResult > 0 && (adSet.performanceGoal === "VALUE" || campaign.bidStrategy === "LOWEST_COST_WITH_MIN_ROAS")) s *= prof.valuePerResult;
    s *= Math.min(1, prof.pool / 2_000_000 + 0.25); // small audiences can't absorb much
    if (adSet.learning.phase === "learning") s *= 1.08; // exploration
    return s * hashLognormal(0.12, state.seed, "cbo", adSet.id, date);
  });
  const w = scores.map((s) => Math.pow(Math.max(0, s), 2.2));
  const tot = w.reduce((a, b) => a + b, 0);
  let shares = tot > 0 ? w.map((x) => x / tot) : w.map(() => 1 / sets.length);
  // Keep a little exploration for every ad set.
  shares = shares.map((s) => 0.04 + s * (1 - 0.04 * shares.length));
  const alloc = shares.map((s) => info.allowance * s);
  // Spend limits (daily or lifetime, matching the campaign budget type).
  const cum = info.target.weights.slice(0, hour + 1).reduce((a, b) => a + b, 0);
  sets.forEach(({ adSet }, i) => {
    const lim = adSet.spendLimits;
    if (!lim) return;
    const spent = campaign.budget?.type === "LIFETIME" ? adSet.delivery.lifetimeSpend : spentToday(adSet.delivery, date);
    if (lim.max !== null) alloc[i] = Math.max(0, Math.min(alloc[i]!, lim.max - spent));
    if (lim.min !== null && campaign.budget?.type !== "LIFETIME") alloc[i] = Math.max(alloc[i]!, Math.min(info.allowance, lim.min * cum - spent));
  });
  return alloc;
}

export interface AccountHourResult {
  spend: number;
  plans: AdSetPlan[];
}

/** Run one hour of delivery for an ad account. */
export function deliverAccountHour(draft: SimState, ctx: Ctx, accountId: string, tw: TickWindow): AccountHourResult {
  const acct = draft.accounts[accountId];
  const settings = draft.meta.accounts[accountId];
  const none = { spend: 0, plans: [] };
  if (!acct || !settings || acct.status !== "active") return none;
  if (settings.billing.paymentMethods.length === 0 || settings.billing.failedPayment) return none;
  if (policyDeliveryBlocked(draft, accountId)) return none;
  const spendable = spendableBudget(acct);
  if (spendable < 0.01) return none;
  const tree = metaTree(draft);
  // Budget days, pacing hours and reporting dates are the account's local ones.
  const w = localWindow(draft, accountId, tw);
  const date = w.date;
  const hour = w.hour;
  const plans: AdSetPlan[] = [];
  for (const campaign of tree.campaignsByAccount.get(accountId) ?? []) {
    if (campaign.publishedAt === null || campaign.status !== "ACTIVE") continue;
    const sets = eligible(draft, tree, campaign, w);
    if (!sets.length) continue;
    touchRuntime(campaign.delivery, date);
    const capRoom = campaign.spendCap !== null ? Math.max(0, campaign.spendCap - campaign.delivery.lifetimeSpend) : Infinity;
    if (capRoom < 0.01) continue;
    const brand = brandForAccount(draft, accountId);
    if (!brand) continue;
    const demand = adSetProfile(draft, campaign, sets[0]!.adSet, date)?.market.demandIndex ?? 1;
    if (campaign.advantageCampaignBudget && campaign.budget) {
      const sched = campaignSchedule(campaign, sets.map((s) => s.adSet));
      const target = dayTarget({ seed: draft.seed, entityId: campaign.id, brand, budget: campaign.budget, budgetSchedules: campaign.budgetSchedules, schedule: sched, dayparting: sets[0]!.adSet.dayparting, runtime: campaign.delivery, now: w.from, tz: w.tz, demandIndex: demand });
      campaign.delivery.pacing = target.reference > 0 ? Math.round((target.target / target.reference) * 100) / 100 : 1;
      const allowance = Math.min(capRoom, hourAllowance(target, hour, spentToday(campaign.delivery, date)));
      if (allowance < 0.01) {
        if (spentToday(campaign.delivery, date) >= target.target - 0.01 && target.target > 0) campaign.delivery.budgetExhaustedToday = true;
        continue;
      }
      const rb = resolveBudget(campaign, sets[0]!.adSet);
      const alloc = cboSplit(draft, campaign, sets, { target, allowance }, date, hour);
      const cplans: AdSetPlan[] = [];
      sets.forEach(({ adSet, ads }, i) => {
        const pl = alloc[i]! >= 0.01 ? planAdSet(draft, campaign, adSet, ads, alloc[i]!, rb, w, (target.reference * alloc[i]!) / allowance) : null;
        if (pl) cplans.push(pl);
      });
      // Reallocate what limited ad sets couldn't use to the ones that could absorb more.
      const unused = cplans.reduce((a, p) => a + (p.limited ? Math.max(0, p.allowance - p.spend) : 0), 0) + Math.max(0, allowance - alloc.reduce((a, b) => a + b, 0));
      if (unused > 0.5) {
        const open = cplans.filter((p) => !p.limited && p.impressions > 0);
        const tot = open.reduce((a, p) => a + p.spend, 0);
        for (const p of open) {
          const extra = (unused * p.spend) / Math.max(0.01, tot);
          const re = planAdSet(draft, campaign, p.adSet, p.ads, p.allowance + extra, rb, w, (target.reference * (p.allowance + extra)) / allowance);
          if (re) cplans[cplans.indexOf(p)] = re;
        }
      }
      let total = cplans.reduce((a, p) => a + p.spend, 0);
      if (total > capRoom) {
        for (const p of cplans) scalePlan(p, capRoom / total);
        total = cplans.reduce((a, p) => a + p.spend, 0);
      }
      plans.push(...cplans);
    } else {
      const cplans: AdSetPlan[] = [];
      for (const { adSet, ads } of sets) {
        const rb = resolveBudget(campaign, adSet);
        if (!rb.budget) continue;
        touchRuntime(adSet.delivery, date);
        const target = dayTarget({ seed: draft.seed, entityId: adSet.id, brand, budget: rb.budget, budgetSchedules: adSet.budgetSchedules, schedule: adSet.schedule, dayparting: adSet.dayparting, runtime: adSet.delivery, now: w.from, tz: w.tz, demandIndex: demand });
        adSet.delivery.pacing = target.reference > 0 ? Math.round((target.target / target.reference) * 100) / 100 : 1;
        const allowance = hourAllowance(target, hour, spentToday(adSet.delivery, date));
        if (allowance < 0.01) {
          if (spentToday(adSet.delivery, date) >= target.target - 0.01 && target.target > 0) adSet.delivery.budgetExhaustedToday = true;
          continue;
        }
        const pl = planAdSet(draft, campaign, adSet, ads, allowance, rb, w, target.reference);
        if (pl) cplans.push(pl);
      }
      const total = cplans.reduce((a, p) => a + p.spend, 0);
      if (total > capRoom) for (const p of cplans) scalePlan(p, capRoom / total);
      plans.push(...cplans);
    }
  }
  // Account caps: balance and account spending limit.
  let total = r2(plans.reduce((a, p) => a + p.spend, 0));
  if (total > spendable) {
    for (const p of plans) scalePlan(p, spendable / total);
    total = r2(plans.reduce((a, p) => a + p.spend, 0));
    // Rounding down to cents can leave a few cents unspent: give them to the largest plan so the
    // limit is reached exactly (and delivery reports "Account spending limit reached").
    const gap = r2(Math.floor(spendable * 100 + 1e-6) / 100 - total);
    if (gap > 0 && gap < 0.05 && plans.some((p) => p.spend > 0)) {
      const big = plans.reduce((a, b) => (b.spend > a.spend ? b : a));
      big.spend = r2(big.spend + gap);
      distributeSpend(big.perAd, big.spend);
      total = r2(total + gap);
    }
    while (total - spendable > 1e-6 && plans.some((p) => p.spend > 0)) {
      const big = plans.reduce((a, b) => (b.spend > a.spend ? b : a));
      // Trim the largest plan to exactly what's left (cents), so a spending limit is reached exactly.
      const want = Math.max(0, Math.min(big.spend - 0.01, Math.floor((big.spend - (total - spendable)) * 100 + 1e-6) / 100));
      scalePlan(big, want / big.spend, want);
      total = r2(plans.reduce((a, p) => a + p.spend, 0));
    }
  }
  // Commit: funnel, stats, runtimes, learning.
  let charged = 0;
  for (const plan of plans) {
    if (plan.impressions <= 0) continue;
    let events = 0;
    let setSpend = 0;
    for (const ap of plan.perAd) {
      if (ap.impressions <= 0 && ap.spend <= 0) continue;
      const res = commitAd(draft, ctx, plan, ap, w);
      events += res.learningEvents;
      bump(ap.ad.delivery, date, ap.spend, ap.impressions, ctx.now);
      setSpend = r2(setSpend + ap.spend);
    }
    bump(plan.adSet.delivery, date, setSpend, plan.impressions, ctx.now);
    bump(plan.campaign.delivery, date, setSpend, plan.impressions, ctx.now);
    onDelivered(plan.adSet, ctx.now);
    addLearningEvents(plan.adSet, events, date);
    charged = r2(charged + setSpend);
    // Custom audiences in use stay fresh (expiry after 2 years unused).
    for (const id of plan.adSet.audience.customAudienceIds) {
      const ca = draft.meta.customAudiences[id];
      if (ca) ca.lastUsedAt = ctx.now;
    }
  }
  if (charged > 0) {
    charged = Math.min(charged, r2(spendable));
    chargeAccount(acct, charged);
    const rt = settings.runtime;
    if (rt.spendTodayDate !== date) {
      rt.spendToday = 0;
      rt.spendTodayDate = date;
    }
    rt.spendToday = r2(rt.spendToday + charged);
    accrueSpend(draft, ctx, settings, charged, date);
  }
  return { spend: charged, plans };
}

/** Run every Meta ad account for this hour. */
export function deliverHour(draft: SimState, ctx: Ctx, w: TickWindow): AccountHourResult[] {
  const out: AccountHourResult[] = [];
  for (const acct of Object.values(draft.accounts)) {
    if (acct.platform !== "meta") continue;
    out.push(deliverAccountHour(draft, ctx, acct.id, w));
  }
  return out;
}
