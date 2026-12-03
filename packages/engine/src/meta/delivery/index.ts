// OWNER: meta delivery team. Hourly Meta simulation: ad review completion, housekeeping (media,
// audiences, catalogs, business verification), automated rules, experiments, the auction and
// pacing, funnel and attribution, stats, billing, learning phase, delivery statuses, issues,
// notifications and recommendations. See docs/platforms/meta.md "Delivery model" and
// delivery/README.md. metaSystem calls metaTick() once per simulated hour after bootstrapping
// every Meta ad account.
import type { Ctx, SimState, TickWindow } from "../../core/types.ts";
import { accountDate, accountDayStart, accountHour } from "../../core/clock.ts";
import { deliverHour, metaTree } from "./deliver.ts";
import { housekeepingDaily, housekeepingHourly } from "./housekeeping.ts";
import { resolveReviews } from "./review.ts";
import { dailyTick, learningTick, refreshAdLibrary } from "./daily.ts";
import { datasetsDaily, datasetsHourly } from "./datasets.ts";
import { billingDaily, billingHourly, spendingLimitNotices } from "./billing.ts";
import { runRules } from "./rules.ts";
import { experimentsTick } from "./experiments.ts";
import { refreshRecommendations } from "./recommendations.ts";
import { issuesFromPlans, refreshStatuses } from "./status.ts";

export { estimateAudienceSize, type AudienceSizeEstimate, type EstimateOptions } from "./audience.ts";
export { reachFor, windowPool } from "./reach.ts";
export { adQuality, adSetProfile, resultMetricFor, eventCoverage, incrementalityOf, type AdSetProfile } from "./profile.ts";
export { customAudiencePeople } from "./housekeeping.ts";
export { computeEmq } from "./datasets.ts";
export { effectiveReviewCompletion } from "./review.ts";

export function metaTick(draft: SimState, ctx: Ctx, window: TickWindow): void {
  if (!draft.meta?.accounts) return;
  const hasMeta = Object.values(draft.accounts).some((a) => a.platform === "meta");
  if (!hasMeta) return;
  const tree = metaTree(draft);
  // Each ad account runs on its own local day (core/clock.ts): budgets reset, daily upkeep and the
  // monthly bill happen at the account's midnight, not the workspace's UTC midnight.
  const metaIds = Object.keys(draft.meta.accounts).filter((id) => draft.accounts[id]);
  const dayStarts = new Set(metaIds.filter((id) => accountDayStart(draft, id, window.from)));

  housekeepingHourly(draft, ctx, window.to);
  resolveReviews(draft, ctx, window.to);

  const firstRun = Object.values(draft.meta.accounts).some((s) => s.opportunityScore.updatedAt === null && (tree.campaignsByAccount.get(s.accountId) ?? []).some((c) => c.publishedAt));
  if (dayStarts.size) {
    dailyTick(draft, ctx, tree, dayStarts);
    for (const id of dayStarts) billingDaily(draft, ctx, draft.meta.accounts[id]!, accountDate(draft, id, window.from));
  }
  if (window.dayStart) {
    refreshAdLibrary(draft, ctx);
    housekeepingDaily(draft, ctx);
    datasetsDaily(draft, ctx.now);
  }

  runRules(draft, ctx);
  experimentsTick(draft, ctx, dayStarts);

  const results = deliverHour(draft, ctx, window);
  issuesFromPlans(results.flatMap((r) => r.plans), ctx.now);
  datasetsHourly(draft, ctx, window.from);
  learningTick(draft, ctx, tree, dayStarts);

  for (const s of Object.values(draft.meta.accounts)) {
    if (!draft.accounts[s.accountId]) continue;
    billingHourly(draft, ctx, s, accountDate(draft, s.accountId, window.from));
    spendingLimitNotices(draft, ctx, s);
  }
  const anyHour = metaIds.some((id) => accountHour(draft, id, window.from) % 6 === 0);
  if (dayStarts.size || firstRun) refreshRecommendations(draft, ctx, tree);
  refreshStatuses(draft, ctx, tree, dayStarts.size > 0 || anyHour || firstRun);
}
