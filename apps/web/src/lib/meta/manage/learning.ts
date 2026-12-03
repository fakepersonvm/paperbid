// OWNER: meta ui-manage. What Ads Manager suggests next for a Learning limited ad set, by reason.
// The reason copy itself comes from the engine (spec/learning.ts LEARNING_LIMITED_REASONS). For
// "High auction overlap" and "Many ad sets" there's no one-click fix: Meta's suggestion is to combine
// similar ad sets or campaigns, so the UI sends people to the campaign's ad sets and to the
// recommendations in Opportunity score. Source: Meta Business Help Center "About the learning phase"
// https://www.facebook.com/business/help/112167992830700 and the delivery statuses article
// https://www.facebook.com/business/help/2224914561162373.

import { actParam, metaSpec } from "./engine.ts";

// Same shape as account.ts metaHref (kept here so this module stays free of React and Next imports).
function metaHref(path: string, accountId: string, extra: Record<string, string> = {}): string {
  const qs = new URLSearchParams({ act: actParam(accountId), ...extra });
  return `${path}?${qs.toString()}`;
}

export type LearningLimitedReason = keyof typeof metaSpec.LEARNING_LIMITED_REASONS;

/** Reasons fixed by combining ad sets rather than by editing this ad set. */
export const COMBINE_AD_SETS_REASONS: readonly LearningLimitedReason[] = ["high_auction_overlap", "many_ad_sets"];

export interface LearningGuidance {
  label: string;
  body: string;
  /** Links to show under the reason (no one-click fix exists for these). */
  links: { label: string; href: string }[];
}

export function learningLimitedGuidance(reason: LearningLimitedReason, ids: { accountId: string; campaignId: string }): LearningGuidance {
  const info = metaSpec.LEARNING_LIMITED_REASONS[reason];
  const links: LearningGuidance["links"] = [];
  if (COMBINE_AD_SETS_REASONS.includes(reason)) {
    links.push({ label: "Review ad sets in this campaign", href: metaHref("/meta/adsmanager/manage/adsets", ids.accountId, { selected_campaign_ids: ids.campaignId }) });
    links.push({ label: "See recommendations", href: metaHref("/meta/adsmanager/opportunities", ids.accountId) });
  }
  return { label: info.label, body: info.body, links };
}

/** Recommendation types with no Apply action that are handled by combining ad sets. */
const COMBINE_RECOMMENDATIONS = new Set(["CONSOLIDATE_AD_SETS", "DUPLICATE_AUDIENCE_OVERLAP"]);

/** For a recommendation without an Apply action, the link that lets people act on it (or null). */
export function recommendationReviewLink(r: { type: string; level: string; entityId: string | null; apply: unknown }, accountId: string, campaignOf: (adSetId: string) => string | null): { label: string; href: string } | null {
  if (r.apply || !r.entityId) return null;
  const combine = COMBINE_RECOMMENDATIONS.has(r.type) || r.type === "FIX_LEARNING_LIMITED";
  if (!combine) return null;
  const campaignId = r.level === "campaign" ? r.entityId : r.level === "adset" ? campaignOf(r.entityId) : null;
  if (!campaignId) return null;
  return { label: "Review ad sets", href: metaHref("/meta/adsmanager/manage/adsets", accountId, { selected_campaign_ids: campaignId }) };
}
