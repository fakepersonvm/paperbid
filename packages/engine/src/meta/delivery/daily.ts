// OWNER: meta delivery team. Once-a-day upkeep (runs at 12:00 AM account time, before delivery):
// creative fatigue, ad relevance diagnostics (rankings), audience size refresh, Advantage+ campaign
// budget allocation snapshot, learning-phase evaluation, Ad Library competitor entries and the
// account's highest monthly spend (drives ad limits per Page).

import type { Ctx, SimState } from "../../core/types.ts";
import { dateOf, type ISODate } from "../../core/time.ts";
import { accountDate } from "../../core/clock.ts";
import { addDays } from "./util.ts";
import type { MetaAd, MetaAdLibraryEntry, MetaAdSet, MetaCampaign } from "../types.ts";
import { RANKING_MIN_IMPRESSIONS, type MetaRanking } from "../spec/reporting.ts";
import { PERFORMANCE_GOALS } from "../spec/objectives.ts";
import { resolveBudget } from "../model.ts";
import { brandForAccount, statsIndex } from "./cache.ts";
import { adQuality, adSetProfile } from "./profile.ts";
import { estimateAudienceSize } from "./audience.ts";
import { effectivePool, reachFor, windowReach } from "./reach.ts";
import { bidEffect, type MetaTree } from "./deliver.ts";
import { pairOverlap } from "./scale.ts";

export { pairOverlap };
import { evaluateLearning, rollLearningWindow, type LimitedContext } from "./learning.ts";
import { setIssue, clearIssue } from "./issues.ts";
import { clamp, r2, unit } from "./util.ts";

function adWindowMetrics(state: SimState, adId: string, date: ISODate, days: number): Record<string, number> {
  const idx = statsIndex(state);
  const m: Record<string, number> = {};
  const rows = idx.byAd.get(adId) ?? [];
  const since = addDays(date, -days);
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]!;
    if (r.date >= date) continue;
    if (r.date < since) break;
    for (const [k, v] of Object.entries(r.metrics)) m[k] = (m[k] ?? 0) + v;
  }
  return m;
}

function rank(score: number): MetaRanking {
  if (score >= 1.12) return "ABOVE_AVERAGE";
  if (score >= 0.88) return "AVERAGE";
  if (score >= 0.72) return "BELOW_AVERAGE_35";
  if (score >= 0.58) return "BELOW_AVERAGE_20";
  return "BELOW_AVERAGE_10";
}

/** Wear-out: lifetime frequency above this (shifted by the brand's 7-day threshold) starts to tire an ad. */
export const WEAR_ONSET_FREQUENCY = 1.25;
/** Fatigue added per +1 lifetime frequency above the onset. */
export const WEAR_PER_FREQUENCY = 0.6;

/**
 * Fatigue the ad drifts toward (0..1). Two drivers, as practitioners describe creative fatigue
 * (frequency rising and performance decaying the longer an ad runs):
 * - short-term pressure: 7-day frequency above the brand's threshold (small audiences);
 * - wear-out: lifetime frequency in the people the ad actually reaches. With the reach model
 *   (reach.ts) the only ad in a broad prospecting ad set reaches lifetime frequency ~1.6 after 3
 *   weeks, ~1.8 after 30 days and ~1.9 after 35, so it shows the Creative fatigue notice (0.35)
 *   after about 4-5 weeks; an ad taking ~45% of an ad set's delivery takes about 3 months; small
 *   audiences tire in days.
 * Simulated: Meta doesn't publish a fatigue curve.
 */
export function fatigueTarget(cf: { frequencyThreshold: number; ctrDecayPerFrequency: number; minMultiplier: number }, freq7: number, lifetimeFreq: number): number {
  const mult = Math.max(cf.minMultiplier, 1 - cf.ctrDecayPerFrequency * Math.max(0, freq7 - cf.frequencyThreshold));
  const pressure = (1 - mult) / Math.max(0.01, 1 - cf.minMultiplier);
  // Brands whose audiences tire faster (lower 7-day threshold) start wearing out a little earlier, but
  // never below a fresh ad's own first-days frequency.
  const onset = Math.max(1.15, WEAR_ONSET_FREQUENCY + 0.1 * (cf.frequencyThreshold - 3.2));
  const wear = WEAR_PER_FREQUENCY * Math.max(0, lifetimeFreq - onset);
  return clamp(pressure + wear, 0, 1);
}

/** Lifetime frequency of an ad among the people its ad set effectively reaches (an ad that gets a small
 * share of the ad set's delivery is seen less often per person, so it wears out more slowly). */
export function lifetimeFrequency(ad: MetaAd, adSet: MetaAdSet, pool: number, now: string): number {
  const first = adSet.delivery.firstDeliveredAt ?? ad.delivery.firstDeliveredAt;
  const imps = ad.delivery.lifetimeImpressions;
  if (!first || imps <= 0) return 0;
  const days = Math.max(1, (Date.parse(now) - Date.parse(first)) / 86_400_000);
  const setImps = Math.max(imps, adSet.delivery.lifetimeImpressions);
  return imps / reachFor(imps, effectivePool(pool, days, setImps));
}

function updateAd(state: SimState, campaign: MetaCampaign, adSet: MetaAdSet, ad: MetaAd, date: ISODate) {
  const brand = brandForAccount(state, ad.accountId);
  if (!brand) return;
  const prof = adSetProfile(state, campaign, adSet, date);
  const q = adQuality(state, ad, brand);
  ad.creativeHealth.baseQuality = q;
  // Creative fatigue (fatigueTarget): 7-day frequency above the brand's threshold erodes CTR, and so
  // does wear-out from the ad's lifetime frequency (days running x delivery); rest recovers it.
  const m7 = adWindowMetrics(state, ad.id, date, 7);
  const yesterday = statsIndex(state).byAdDate.get(`${ad.id}|${addDays(date, -1)}`);
  const cf = brand.meta.creativeFatigue;
  const I7 = m7.impressions ?? 0;
  const freq = I7 > 0 && prof ? I7 / windowReach(I7, prof.pool, 7) : 0;
  const lifeFreq = prof ? lifetimeFrequency(ad, adSet, prof.pool, state.now) : 0;
  const target = fatigueTarget(cf, freq, lifeFreq);
  let f = ad.creativeHealth.fatigue;
  if (!yesterday || !yesterday.metrics.impressions) f *= Math.pow(0.5, 1 / Math.max(1, cf.recoveryHalfLifeDays));
  else f = target > f ? f + (target - f) * 0.45 : f + (target - f) * 0.2;
  ad.creativeHealth.fatigue = Math.round(clamp(f, 0, 1) * 1000) / 1000;
  if (ad.creativeHealth.fatigue >= 0.35) {
    setIssue(ad, { code: "CREATIVE_FATIGUE", severity: "info", title: "Creative fatigue", message: "This ad has been shown to the same people many times and its performance is declining. Try new creative or refresh this ad's media and text.", source: "delivery", createdAt: state.now });
  } else clearIssue(ad, "CREATIVE_FATIGUE");
  // Ad relevance diagnostics need at least 500 impressions (last 7 days in the sim).
  if (I7 >= RANKING_MIN_IMPRESSIONS && prof) {
    const ctr = (m7.link_clicks ?? 0) / I7;
    const eng = ((m7.post_engagement ?? 0) + (m7.link_clicks ?? 0)) / I7;
    const benchCtr = brand.meta.baseCtr;
    const engRank = rank((0.5 * ctr) / Math.max(1e-6, benchCtr) + (0.5 * eng) / Math.max(1e-6, benchCtr * 2.4));
    const res = prof.events.find((e) => e.metric === prof.resultMetric);
    let convRank: MetaRanking = "UNKNOWN";
    if (res && (m7.link_clicks ?? 0) > 0) {
      const conv = (m7[`${prof.resultMetric}@7d_click`] ?? 0) + (m7[`${prof.resultMetric}@1d_view`] ?? 0);
      const expected = (m7.link_clicks ?? 0) * res.ratePerClick * Math.min(1, res.coverage);
      convRank = expected > 0.5 ? rank((conv + 0.5) / (expected + 0.5)) : "UNKNOWN";
    }
    ad.rankings = { quality: rank(0.55 + q * 0.95), engagementRate: engRank, conversionRate: convRank, updatedAt: state.now };
  }
}

/** Advantage+ campaign budget allocation (share of yesterday's spend per ad set). */
function snapshotAllocation(state: SimState, tree: MetaTree, c: MetaCampaign, yesterday: ISODate) {
  if (!c.advantageCampaignBudget) return;
  const sets = tree.adSetsByCampaign.get(c.id) ?? [];
  const spends = sets.map((s) => (s.delivery.spendTodayDate === yesterday ? s.delivery.spendToday : 0));
  const total = spends.reduce((a, b) => a + b, 0);
  if (total <= 0) return;
  const alloc: Record<string, number> = {};
  sets.forEach((s, i) => {
    if (spends[i]! > 0) alloc[s.id] = Math.round((spends[i]! / total) * 1000) / 1000;
  });
  c.budgetAllocation = alloc;
}

function limitedContext(state: SimState, tree: MetaTree, c: MetaCampaign, s: MetaAdSet, date: ISODate): LimitedContext | null {
  const prof = adSetProfile(state, c, s, date);
  if (!prof) return null;
  const rb = resolveBudget(c, s);
  let daily = 0;
  if (rb.budget) {
    if (rb.budget.type === "DAILY") daily = rb.budget.amount;
    else {
      const sched = rb.level === "campaign" ? c.schedule ?? s.schedule : s.schedule;
      const days = sched.endTime ? Math.max(1, (Date.parse(sched.endTime) - Date.parse(sched.startTime)) / 86_400_000) : 30;
      daily = rb.budget.amount / days;
    }
    if (rb.level === "campaign") {
      const n = (tree.adSetsByCampaign.get(c.id) ?? []).filter((x) => x.publishedAt && x.status === "ACTIVE").length || 1;
      daily *= c.budgetAllocation[s.id] ?? 1 / n;
    }
  }
  const bid = bidEffect(rb, prof.expectedCpr, prof.valuePerResult);
  const key = JSON.stringify(s.audience.locations.include.map((l) => l.key).sort());
  let overlapping = 0;
  let notShared = 1;
  for (const cc of tree.campaignsByAccount.get(s.accountId) ?? []) {
    if (!cc.publishedAt || cc.status !== "ACTIVE") continue;
    for (const x of tree.adSetsByCampaign.get(cc.id) ?? []) {
      if (!(x.publishedAt && x.status === "ACTIVE" && JSON.stringify(x.audience.locations.include.map((l) => l.key).sort()) === key)) continue;
      overlapping++;
      if (x.id !== s.id) notShared *= 1 - pairOverlap(s, x);
    }
  }
  return { profile: prof, dailyBudget: daily, bidFraction: bid.fraction, overlappingAdSets: overlapping, auctionOverlap: 1 - notShared };
}

/** Learning-phase evaluation for every published ad set (daily: with Learning limited checks). */
export function learningTick(state: SimState, ctx: Ctx, tree: MetaTree, dayStarts: ReadonlySet<string>) {
  for (const c of Object.values(state.meta.campaigns)) {
    if (!c.publishedAt) continue;
    const daily = dayStarts.has(c.accountId);
    const date = accountDate(state, c.accountId, ctx.now);
    for (const s of tree.adSetsByCampaign.get(c.id) ?? []) {
      if (!s.publishedAt || s.status !== "ACTIVE" || !PERFORMANCE_GOALS[s.performanceGoal].learningPhase) continue;
      if (daily) rollLearningWindow(s, date);
      if (s.learning.phase !== "learning" && s.learning.phase !== "learning_limited") continue;
      evaluateLearning(state, ctx, c, s, ctx.now, daily ? limitedContext(state, tree, c, s, date) : null);
    }
  }
}

const AD_LIBRARY_MAX = 100;

/** Competitor ads for the Ad Library, seeded from market brands (bounded). */
export function refreshAdLibrary(state: SimState, ctx: Ctx) {
  const date = dateOf(ctx.now);
  const brands = new Set(Object.values(state.accounts).filter((a) => a.platform === "meta").map((a) => a.brandId));
  const keep: MetaAdLibraryEntry[] = state.meta.adLibrary.filter((e) => e.status === "active" || (e.endedRunning !== null && e.endedRunning >= addDays(date, -30)));
  for (const e of keep) {
    if (e.status === "active" && unit(state.seed, "adlib-end", e.id, date) < 0.04) {
      e.status = "inactive";
      e.endedRunning = date;
    }
  }
  for (const brandId of brands) {
    const raw = state.brands[brandId];
    if (!raw) continue;
    const brand = brandForAccount(state, Object.values(state.accounts).find((a) => a.brandId === brandId && a.platform === "meta")!.id);
    if (!brand) continue;
    for (const comp of brand.competitors) {
      const mine = keep.filter((e) => e.advertiserName === comp.name && e.status === "active");
      const want = Math.max(1, Math.round(1 + comp.aggressiveness * 4));
      for (let i = mine.length; i < want && keep.length < AD_LIBRARY_MAX; i++) {
        const n = Math.floor(unit(state.seed, "adlib", comp.id, date, i) * 1e9);
        const angles = {
          price: [`Prices you'll love. ${comp.name} has the deals this week.`, `Save more with ${comp.name}. Limited-time offer.`],
          premium: [`Made to last. Discover ${comp.name}.`, `The upgrade you deserve. ${comp.name}.`],
          convenience: [`Fast, easy and done right. Book ${comp.name} today.`, `Skip the hassle with ${comp.name}.`],
          brand: [`Join thousands who choose ${comp.name}.`, `${comp.name}: rated 4.8 stars by customers.`],
          local: [`Your neighbors trust ${comp.name}. Serving your area.`, `Local, family owned: ${comp.name}.`],
        }[comp.positioning];
        const started = addDays(date, -Math.floor(unit(state.seed, "adlib-s", comp.id, date, i) * 60));
        keep.push({
          id: `7${String(1_000_000_000_000 + n).slice(-13)}${i}`,
          advertiserName: comp.name,
          pageId: null,
          adId: null,
          brandId: null,
          status: "active",
          startedRunning: started,
          endedRunning: null,
          platforms: unit(state.seed, "adlib-p", comp.id, i) < 0.6 ? ["facebook", "instagram", "messenger", "audience_network"] : ["facebook", "instagram"],
          primaryText: angles[(i + Math.floor(n % 2)) % angles.length]!,
          headline: comp.name,
          mediaSrc: null,
          callToAction: comp.positioning === "convenience" || comp.positioning === "local" ? "CONTACT_US" : "SHOP_NOW",
          linkUrl: `https://${comp.domain}`,
          category: null,
          transparency: null,
          versions: 1 + Math.floor(unit(state.seed, "adlib-v", comp.id, i) * 4),
        });
      }
    }
  }
  state.meta.adLibrary = keep.slice(-AD_LIBRARY_MAX);
}

/** Daily upkeep at 12:00 AM account time, before the first delivery hour of the account's day.
 * `accounts`: the Meta accounts whose local day starts this hour. */
export function dailyTick(state: SimState, ctx: Ctx, tree: MetaTree, accounts: ReadonlySet<string>) {
  for (const c of Object.values(state.meta.campaigns)) {
    if (!c.publishedAt || !accounts.has(c.accountId)) continue;
    const today = accountDate(state, c.accountId, ctx.now);
    const yesterday = addDays(today, -1);
    snapshotAllocation(state, tree, c, yesterday);
    for (const s of tree.adSetsByCampaign.get(c.id) ?? []) {
      if (!s.publishedAt || s.status === "DELETED") continue;
      const est = estimateAudienceSize(state, s.accountId, s.audience, { specialAdCategories: c.specialAdCategories, placements: s.placements });
      s.audienceSize = { lower: est.lower, upper: est.upper };
      for (const a of tree.adsByAdSet.get(s.id) ?? []) if (a.publishedAt && a.status !== "DELETED") updateAd(state, c, s, a, today);
    }
  }
  // Highest monthly spend (ad limits per Page tiers).
  for (const acct of Object.values(state.accounts)) {
    if (acct.platform !== "meta" || !accounts.has(acct.id)) continue;
    const settings = state.meta.accounts[acct.id];
    if (!settings) continue;
    const month = addDays(accountDate(state, acct.id, ctx.now), -1).slice(0, 7);
    let spend = 0;
    for (const r of statsIndex(state).byAccount.get(acct.id) ?? []) if (r.date.startsWith(month)) spend += r.metrics.spend ?? 0;
    settings.runtime.highestMonthlySpend = r2(Math.max(settings.runtime.highestMonthlySpend, spend));
  }
}
