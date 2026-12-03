// OWNER: meta delivery team. Delivery column statuses and delivery issues.
// Status strings follow "About delivery statuses in Meta Ads Manager"
// (https://www.facebook.com/business/help/2224914561162373, verified 2026-11) via model.computeDeliveryStatus.

import type { Ctx, SimState } from "../../core/types.ts";
import { accountDate } from "../../core/clock.ts";
import { policyDeliveryBlocked } from "../../policy/enforcement.ts";
import { adDeliveryStatus, adSetDeliveryStatus, campaignDeliveryStatus, formatMoney, resolveBudget } from "../model.ts";
import { PERFORMANCE_GOALS } from "../spec/objectives.ts";
import { BID_STRATEGIES } from "../spec/bidding.ts";
import type { AdSetPlan, MetaTree } from "./deliver.ts";
import { adSetProfile } from "./profile.ts";
import { setIssue, clearIssue } from "./issues.ts";

/** Update delivery issues from this hour's plans (bid/cost control under-delivery). */
export function issuesFromPlans(plans: AdSetPlan[], now: string) {
  for (const p of plans) {
    const rb = resolveBudget(p.campaign, p.adSet);
    if (rb.bidStrategy === "LOWEST_COST_WITHOUT_CAP") {
      clearIssue(p.adSet, "BID_TOO_LOW");
      continue;
    }
    if (p.bid.fraction < 0.45) {
      const label = BID_STRATEGIES[rb.bidStrategy].label;
      const goal = rb.bidStrategy === "LOWEST_COST_WITH_MIN_ROAS" ? `ROAS goal of ${Math.round((rb.roasGoal ?? 0) * 100)}%` : `${label.toLowerCase()} of ${formatMoney(rb.bidAmount ?? 0)}`;
      setIssue(p.adSet, {
        code: "BID_TOO_LOW",
        severity: "warning",
        title: "Low delivery",
        message: `Your ${goal} may be too ${rb.bidStrategy === "LOWEST_COST_WITH_MIN_ROAS" ? "high" : "low"} to get results. Your ad set is entering fewer auctions than it could. Try ${rb.bidStrategy === "LOWEST_COST_WITH_MIN_ROAS" ? "lowering your ROAS goal" : "raising your bid control"} or switching to Highest volume.`,
        source: "delivery",
        createdAt: now,
        fix: rb.level === "adset" && rb.bidStrategy !== "LOWEST_COST_WITH_MIN_ROAS" ? { label: "Switch to Highest volume", command: "meta.adset.update", payload: { adSetId: p.adSet.id, changes: { bidStrategy: "LOWEST_COST_WITHOUT_CAP", bidAmount: null }, asDraft: false } } : undefined,
      });
    } else if (p.bid.fraction >= 0.65) clearIssue(p.adSet, "BID_TOO_LOW");
  }
}

/** Write delivery.status on every published entity of the Meta accounts and refresh setup issues. */
export function refreshStatuses(draft: SimState, ctx: Ctx, tree: MetaTree, checkSetup: boolean) {
  for (const acct of Object.values(draft.accounts)) {
    if (acct.platform !== "meta") continue;
    const date = accountDate(draft, acct.id);
    const settings = draft.meta.accounts[acct.id];
    if (settings) {
      const blocked = policyDeliveryBlocked(draft, acct.id);
      if (blocked) setIssue(settings.accountQuality, { code: "ACCOUNT_RESTRICTED", severity: "error", title: "Ad account restricted", message: blocked.message, source: "delivery", createdAt: draft.now });
      else clearIssue(settings.accountQuality, "ACCOUNT_RESTRICTED");
    }
    for (const c of tree.campaignsByAccount.get(acct.id) ?? []) {
      if (c.publishedAt === null) continue;
      for (const s of tree.adSetsByCampaign.get(c.id) ?? []) {
        if (s.publishedAt === null) continue;
        if (checkSetup && s.status === "ACTIVE") {
          const prof = adSetProfile(draft, c, s, date);
          if (prof && PERFORMANCE_GOALS[s.performanceGoal].requiresConversionEvent && !prof.trackingOk) {
            const name = s.conversionEvent?.eventName === "custom_conversion" ? "custom conversion" : s.conversionEvent?.eventName ?? "conversion event";
            setIssue(s, {
              code: "NO_DATASET_EVENTS",
              severity: "warning",
              title: "No recent activity for this conversion event",
              message: s.performanceGoal === "QUALITY_LEAD"
                ? "Conversion leads optimization needs CRM events. Connect your CRM to the instant form so we can learn which leads become customers."
                : `Your dataset hasn't received any ${name} events recently. Set up this event in Events Manager (Meta Pixel or Conversions API) so we can optimize your ad set and report results.`,
              source: "delivery",
              createdAt: draft.now,
            });
          } else clearIssue(s, "NO_DATASET_EVENTS");
          if (prof && prof.audience.tooNarrow) {
            setIssue(s, { code: "AUDIENCE_TOO_NARROW", severity: "warning", title: "Audience too narrow", message: "Your audience is too small for your ads to be delivered. Try broadening your locations, age range or detailed targeting, or turn on Advantage+ audience.", source: "delivery", createdAt: draft.now });
          } else clearIssue(s, "AUDIENCE_TOO_NARROW");
        }
        for (const a of tree.adsByAdSet.get(s.id) ?? []) if (a.publishedAt !== null) a.delivery.status = adDeliveryStatus(draft, a).status;
        s.delivery.status = adSetDeliveryStatus(draft, s).status;
        const done = s.delivery.status === "completed" || s.delivery.status === "recently_completed";
        if (done && !s.delivery.completedAt) s.delivery.completedAt = draft.now;
      }
      const before = c.delivery.status;
      c.delivery.status = campaignDeliveryStatus(draft, c).status;
      const done = c.delivery.status === "completed" || c.delivery.status === "recently_completed";
      if (done && !c.delivery.completedAt) {
        c.delivery.completedAt = draft.now;
        if (before !== "completed" && before !== "recently_completed" && c.delivery.lifetimeSpend > 0) {
          ctx.notify({ platform: "meta", accountId: c.accountId, severity: "info", title: "Your campaign has finished running", body: `"${c.name}" completed. It spent ${formatMoney(c.delivery.lifetimeSpend)}. View the results in Ads Manager.`, ref: { kind: "campaign", id: c.id } });
        }
      } else if (!done && c.delivery.completedAt) c.delivery.completedAt = null;
    }
  }
}
