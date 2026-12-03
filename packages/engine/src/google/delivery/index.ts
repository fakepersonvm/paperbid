// OWNER: google-delivery. Hourly simulation of Google Ads serving: auctions, pacing, learning, policy review
// completion, conversion lag, Merchant Center processing, recommendations and optimization score.
// See docs/platforms/google.md "Delivery & auction model" and ./README.md.
//
// Order each simulated hour:
//   1. policy reviews / appeals, PMax signals, Merchant Center processing
//   2. at midnight: compact yesterday's batch rows, prune, account jobs (billing docs, verification, conversion
//      tracking status, audience sizes, alerts), recommendations + optimization score, experiments, Merchant Center daily
//   3. serving per customer (budgets, bids, auctions, clicks, conversions) + billing / tag
//   4. at 23:00: end-of-day reports (search terms, auction insights, landing pages, placements, assets), Quality Score,
//      statuses
import { addDays, addHours, dateOf, localDateOf } from "../../core/time.ts";
import { localWindow } from "../../core/clock.ts";
import type { Ctx, SimState, TickWindow } from "../../core/types.ts";
import { BID_STRATEGIES, LEARNING } from "../spec/bidding.ts";
import { accountDaily, billingHourly, processOfflineUploads, tagHourly } from "./account.ts";
import { finalizeCampaignDay } from "./daily.ts";
import { experimentsDaily } from "./experiments.ts";
import { demandGenDisplayBackfill } from "./demand-gen.ts";
import { processMerchantDaily, processMerchantHourly } from "./merchant.ts";
import { getPlan } from "./plan.ts";
import { computeOptimizationScores, refreshRecommendations } from "./recommendations.ts";
import { processReviews, processSignals } from "./reviews.ts";
import { serveCustomerHour } from "./serve.ts";
import { serveLocalServicesHour } from "./local-services.ts";
import { compactAndPrune } from "./stats.ts";
import { campaignRt } from "./util.ts";

export { getPlan } from "./plan.ts";

export function googleTick(draft: SimState, ctx: Ctx, window: TickWindow): void {
  const g = draft.google;
  if (!g || !g.customers) return;
  const customers = Object.values(g.customers).sort((a, b) => (a.id < b.id ? -1 : 1));
  // Every account runs on its own local day (core/clock.ts): midnight jobs, budget days and the 23:00
  // end-of-day reports happen in the account's time zone.
  const local = new Map(customers.map((c) => [c.id, localWindow(draft, c.id, window)]));
  const starting = customers.filter((c) => local.get(c.id)!.dayStart);

  processReviews(draft, ctx);
  processSignals(draft);
  if (Object.keys(g.merchant.accounts).length) processMerchantHourly(draft, ctx);

  if (starting.length) {
    const yesterdays = new Map(starting.map((c) => [c.id, addDays(local.get(c.id)!.date, -1)]));
    compactAndPrune(draft, dateOf(window.from), yesterdays);
    for (const c of starting) {
      const y = yesterdays.get(c.id)!;
      accountDaily(draft, ctx, c, y);
      demandGenDisplayBackfill(draft, ctx, c, local.get(c.id)!.date);
      refreshRecommendations(draft, ctx, c);
      computeOptimizationScores(draft, c);
    }
    experimentsDaily(draft, ctx, new Set(starting.map((c) => c.id)));
  }
  // Merchant Center is a separate product with its own (UTC) processing day.
  if (window.dayStart && Object.keys(g.merchant.accounts).length) processMerchantDaily(draft, ctx, dateOf(window.from));

  trackLifecycle(draft);

  for (const c of customers) {
    if (!draft.accounts[c.id]) continue;
    processOfflineUploads(draft, c);
    // Local Services (pay per lead) serves after the auction pass, on the budget books serveCustomerHour rolled.
    const spent = serveCustomerHour(draft, ctx, window, c.id) + serveLocalServicesHour(draft, ctx, window, c.id);
    billingHourly(draft, ctx, c);
    tagHourly(draft, c, spent > 0);
  }

  for (const c of customers) {
    const lw = local.get(c.id)!;
    // Last local hour of the day (23:00; a 23:30 slot in half-hour zones).
    if (lw.date === localDateOf(window.to, lw.tz)) continue;
    const date = lw.date;
    {
      const plan = getPlan(draft, c.id, date);
      for (const camp of Object.values(g.campaigns)) {
        if (camp.customerId !== c.id) continue;
        if (camp.status === "REMOVED" && !Object.keys(campaignRt(draft, camp.id).dayAcc).length) continue;
        finalizeCampaignDay(draft, ctx, plan, camp, date);
      }
    }
  }
  g.runtime.lastTickAt = window.from;
}

/** Learning periods start when an automated strategy is new/changed; reactivation after a long pause re-enters learning. */
function trackLifecycle(draft: SimState): void {
  const now = draft.now;
  for (const c of Object.values(draft.google.campaigns)) {
    if (c.status === "REMOVED" || c.isDraft) continue;
    const s = c.serving.bidStrategy;
    const rt = campaignRt(draft, c.id);
    if (c.status === "PAUSED") {
      if (!rt.pausedSince) rt.pausedSince = now;
      continue;
    }
    if (rt.pausedSince) {
      const days = (Date.parse(now) - Date.parse(rt.pausedSince)) / 86_400_000;
      rt.pausedSince = null;
      if (days > LEARNING.maxDays && BID_STRATEGIES[c.bidding.type].smartBidding && c.serving.firstServedDate) {
        s.status = "LEARNING_NEW";
        s.reasons = ["LEARNING_NEW"];
        s.learningStartedAt = null;
      }
    }
    if (s.status.startsWith("LEARNING") && !s.learningStartedAt) {
      s.learningStartedAt = now;
      s.learningEndsAt = addHours(now, LEARNING.maxDays * 24);
      rt.learnConv = 0;
    }
  }
}
