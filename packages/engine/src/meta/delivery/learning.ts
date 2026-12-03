// OWNER: meta delivery team. Learning phase.
//
// Meta: an ad set exits learning after about 50 optimization events within 7 days of its last
// significant edit; ad sets unlikely to get there show "Learning limited" with a reason (small
// audience, low budget, low bid or cost control, many ad sets, infrequent event).
// https://www.facebook.com/business/help/112167992830700, https://www.facebook.com/business/help/1632113240324155
// (verified 2026-11; thresholds in spec/learning.ts). The commands team resets learning on
// significant edits ([C] writes startedAt / lastSignificantEditAt / resetCount); delivery counts the
// events and moves the phase.

import type { Ctx, SimState } from "../../core/types.ts";
import type { ISODate, ISODateTime } from "../../core/time.ts";
import type { MetaAdSet, MetaCampaign, MetaIssue } from "../types.ts";
import { LEARNING_LIMITED_REASONS, LEARNING_PHASE, type MetaLearningLimitedReason } from "../spec/learning.ts";
import { PERFORMANCE_GOALS } from "../spec/objectives.ts";
import { formatMoney, resolveBudget } from "../model.ts";
import type { AdSetProfile } from "./profile.ts";
import { addDays, hoursBetween, r2 } from "./util.ts";
import { setIssue, clearIssue } from "./issues.ts";

export const learningApplies = (adSet: MetaAdSet) => PERFORMANCE_GOALS[adSet.performanceGoal].learningPhase;

/** First delivery after publish (or after a reset with no start time) starts the learning window. */
export function onDelivered(adSet: MetaAdSet, now: ISODateTime) {
  if (!learningApplies(adSet)) {
    if (adSet.learning.phase !== "not_applicable") adSet.learning.phase = "not_applicable";
    return;
  }
  if (adSet.learning.phase === "not_started" || adSet.learning.phase === "not_applicable") {
    adSet.learning.phase = "learning";
    adSet.learning.startedAt ??= now;
    adSet.learning.eventsSinceStart = 0;
  } else if (adSet.learning.phase === "learning" && !adSet.learning.startedAt) {
    adSet.learning.startedAt = now;
  }
}

/** Add optimization events (results under the ad set's attribution setting). */
export function addLearningEvents(adSet: MetaAdSet, n: number, date: ISODate) {
  if (n <= 0 || !learningApplies(adSet)) return;
  const L = adSet.learning;
  L.eventsSinceStart += n;
  const last = L.dailyEvents.at(-1);
  if (last && last.date === date) last.events += n;
  else L.dailyEvents.push({ date, events: n });
  const cutoff = addDays(date, -6);
  if (L.dailyEvents.length && L.dailyEvents[0]!.date < cutoff) L.dailyEvents = L.dailyEvents.filter((d) => d.date >= cutoff);
  L.eventsLast7d = L.dailyEvents.reduce((a, d) => a + d.events, 0);
}

/** Refresh the rolling 7-day count (days without events fall out of the window). */
export function rollLearningWindow(adSet: MetaAdSet, date: ISODate) {
  const L = adSet.learning;
  const cutoff = addDays(date, -6);
  if (L.dailyEvents.length && L.dailyEvents[0]!.date < cutoff) L.dailyEvents = L.dailyEvents.filter((d) => d.date >= cutoff);
  L.eventsLast7d = L.dailyEvents.reduce((a, d) => a + d.events, 0);
}

export interface LimitedContext {
  profile: AdSetProfile;
  /** Daily budget available to this ad set (its own, or its CBO share). */
  dailyBudget: number;
  /** Share of auctions the bid/cost control lets the ad set enter (1 = unconstrained). */
  bidFraction: number;
  /** Active ad sets in the account competing for overlapping audiences. */
  overlappingAdSets: number;
  /** Estimated share (0-1) of this ad set's auctions that other active ad sets in the account also enter (same
   * locations and optimization event, similar targeting). Optional for older callers (treated as 0). */
  auctionOverlap?: number;
}

/** Overlap above this, with at least one other ad set, reports "High auction overlap". */
export const HIGH_AUCTION_OVERLAP = 0.5;

/** Audiences smaller than this are "small" for learning (Meta's guidance: broad audiences learn faster). */
export const SMALL_AUDIENCE_PEOPLE = 200_000;

/**
 * Why an ad set can't get ~50 events a week: the most binding limit.
 * - No tracked optimization event (or essentially no volume) -> low_event_volume.
 * - Otherwise each limit gets a ratio (1 = just enough for 50 events a week):
 *   budget = weekly events the budget buys at the expected cost per result / 50;
 *   audience = min(weekly events the audience's inventory supports / 50, people / 200k)
 *     (only genuinely small audiences can bind);
 *   bid = share of auctions the bid or cost control lets the ad set enter / 0.6.
 *   The smallest ratio under 1 wins. If none binds: 5+ ad sets on the same locations -> many_ad_sets; other
 *   ad sets entering most of the same auctions (same locations and event, similar targeting) ->
 *   high_auction_overlap; else the event is simply infrequent (low_event_volume).
 */
export function limitedReason(c: LimitedContext): MetaLearningLimitedReason {
  const p = c.profile;
  if (!p.trackingOk || !(p.resultsPerMille > 1e-4) || !Number.isFinite(p.expectedCpr)) return "low_event_volume";
  const need = LEARNING_PHASE.exitEvents;
  const weeklyByBudget = (c.dailyBudget * 7) / Math.max(0.01, p.expectedCpr);
  const weeklyByAudience = (p.pool * 0.55 * 7 * p.resultsPerMille) / 1000;
  const ratios: [MetaLearningLimitedReason, number][] = [
    ["low_budget", weeklyByBudget / (need * 1.1)],
    ["small_audience", Math.min(weeklyByAudience / need, p.audience.estimate / SMALL_AUDIENCE_PEOPLE)],
    ["low_bid", c.bidFraction / 0.6],
  ];
  const binding = ratios.filter(([, r]) => r < 1).sort((a, b) => a[1] - b[1]);
  if (binding.length) return binding[0]![0];
  if (c.overlappingAdSets >= 5) return "many_ad_sets";
  if (c.overlappingAdSets >= 2 && (c.auctionOverlap ?? 0) >= HIGH_AUCTION_OVERLAP) return "high_auction_overlap";
  return "low_event_volume";
}

function limitedIssue(adSet: MetaAdSet, campaign: MetaCampaign, reason: MetaLearningLimitedReason, now: ISODateTime, c: LimitedContext): MetaIssue {
  const info = LEARNING_LIMITED_REASONS[reason];
  const rb = resolveBudget(campaign, adSet);
  let fix: MetaIssue["fix"];
  if (reason === "low_budget" && rb.budget?.type === "DAILY") {
    const suggested = r2(Math.max(rb.budget.amount * 1.5, (LEARNING_PHASE.exitEvents / 7) * c.profile.expectedCpr * 1.1));
    fix = rb.level === "campaign"
      ? { label: `Increase budget to ${formatMoney(suggested)}`, command: "meta.campaign.update", payload: { campaignId: campaign.id, changes: { budget: { type: "DAILY", amount: suggested } }, asDraft: false } }
      : { label: `Increase budget to ${formatMoney(suggested)}`, command: "meta.adset.update", payload: { adSetId: adSet.id, changes: { budget: { type: "DAILY", amount: suggested } }, asDraft: false } };
  } else if (reason === "small_audience" && !adSet.audience.advantageAudience) {
    fix = { label: "Turn on Advantage+ audience", command: "meta.adset.update", payload: { adSetId: adSet.id, changes: { audience: { ...adSet.audience, advantageAudience: true } }, asDraft: false } };
  } else if (reason === "low_bid" && rb.level === "adset" && rb.bidAmount) {
    fix = { label: "Raise your cost per result goal", command: "meta.adset.update", payload: { adSetId: adSet.id, changes: { bidAmount: r2(Math.max(rb.bidAmount * 1.3, c.profile.expectedCpr * 1.15)) }, asDraft: false } };
  }
  return { code: "LEARNING_LIMITED", severity: "warning", title: "Learning limited", message: `${info.label}: ${info.body}`, source: "delivery", createdAt: now, fix };
}

/** Move the learning phase forward; returns true when the phase changed. */
export function evaluateLearning(draft: SimState, ctx: Ctx, campaign: MetaCampaign, adSet: MetaAdSet, now: ISODateTime, c: LimitedContext | null): boolean {
  const L = adSet.learning;
  if (!learningApplies(adSet)) return false;
  if (L.phase === "learning") {
    if (L.eventsSinceStart >= LEARNING_PHASE.exitEvents) {
      L.phase = "success";
      L.exitedAt = now;
      L.limitedReason = null;
      clearIssue(adSet, "LEARNING_LIMITED");
      return true;
    }
    if (!L.startedAt || !c) return false;
    const elapsedDays = hoursBetween(L.startedAt, now) / 24;
    const projected = elapsedDays > 0 ? (L.eventsSinceStart / elapsedDays) * LEARNING_PHASE.windowDays : Infinity;
    if (elapsedDays >= LEARNING_PHASE.windowDays || (elapsedDays >= 3 && projected < LEARNING_PHASE.exitEvents * 0.5)) {
      const reason = limitedReason(c);
      L.phase = "learning_limited";
      L.limitedReason = reason;
      setIssue(adSet, limitedIssue(adSet, campaign, reason, now, c));
      ctx.notify({
        platform: "meta",
        accountId: adSet.accountId,
        severity: "warning",
        title: "Learning limited",
        body: `Your ad set "${adSet.name}" isn't likely to get enough results to exit the learning phase. ${LEARNING_LIMITED_REASONS[reason].body}`,
        ref: { kind: "adset", id: adSet.id },
      });
      return true;
    }
    return false;
  }
  if (L.phase === "learning_limited") {
    if (L.eventsLast7d >= LEARNING_PHASE.exitEvents) {
      L.phase = "success";
      L.exitedAt = now;
      L.limitedReason = null;
      clearIssue(adSet, "LEARNING_LIMITED");
      return true;
    }
    if (c) {
      const reason = limitedReason(c);
      if (reason !== L.limitedReason) {
        L.limitedReason = reason;
        setIssue(adSet, limitedIssue(adSet, campaign, reason, now, c));
      }
    }
  }
  void draft;
  return false;
}
