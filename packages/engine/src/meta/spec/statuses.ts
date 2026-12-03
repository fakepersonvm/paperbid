// OWNER: meta-spec. Configured statuses, effective statuses, Delivery column strings, ad review statuses.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Meta Business Help Center, "View campaign, ad set or ad delivery status in Meta Ads Manager"
//   https://www.facebook.com/business/help/650774041651557 (confirmed; replaces 2224914561162373).
//   Common statuses: Rejected, Learning limited, Scheduled, In review, Processing (usually minutes, up
//   to 8 hours), Preparing (passed review, before the first impression; significant edits return an ad
//   to Preparing), Active, Learning, No ads, Ads off / Ad set off, Completed, Off.
// - Meta Business Help Center, "About the ad review process" (most ads reviewed within 24 hours,
//   can take longer) https://www.facebook.com/business/help/204798856225114 (confirmed: re-review on
//   targeting, creative, optimization or billing event changes; not on bid, budget or schedule changes)
// - Marketing API: status (ACTIVE, PAUSED, DELETED, ARCHIVED) and effective_status (ACTIVE, PAUSED,
//   DELETED, PENDING_REVIEW, DISAPPROVED, PREAPPROVED, PENDING_BILLING_INFO, CAMPAIGN_PAUSED,
//   ARCHIVED, ADSET_PAUSED, IN_PROCESS, WITH_ISSUES)
//   https://developers.facebook.com/docs/marketing-api/reference/adgroup

/** What the advertiser sets (the on/off toggle, archive, delete). */
export const META_CONFIGURED_STATUSES = ["ACTIVE", "PAUSED", "ARCHIVED", "DELETED"] as const;
export type MetaConfiguredStatus = (typeof META_CONFIGURED_STATUSES)[number];

/** API effective_status. */
export const META_EFFECTIVE_STATUSES = [
  "ACTIVE",
  "PAUSED",
  "DELETED",
  "ARCHIVED",
  "PENDING_REVIEW",
  "DISAPPROVED",
  "PREAPPROVED",
  "PENDING_BILLING_INFO",
  "CAMPAIGN_PAUSED",
  "ADSET_PAUSED",
  "IN_PROCESS",
  "WITH_ISSUES",
] as const;
export type MetaEffectiveStatus = (typeof META_EFFECTIVE_STATUSES)[number];

/** Delivery column value in Ads Manager tables (what learners see). */
export const META_DELIVERY_STATUSES = [
  "draft", // never published
  "in_draft", // published entity with unpublished edits (shown alongside the real status)
  "active",
  "learning",
  "learning_limited",
  "scheduled",
  "off",
  "campaign_off",
  "ad_set_off",
  "ads_off",
  "no_ads",
  "in_review",
  "processing",
  "rejected",
  "with_issues",
  "not_delivering",
  "completed",
  "recently_completed",
  "archived",
  "deleted",
  "error",
  "account_disabled",
  "account_unsettled",
  "spending_limit_reached",
  "pending_billing_info",
] as const;
export type MetaDeliveryStatus = (typeof META_DELIVERY_STATUSES)[number];

export interface DeliveryStatusInfo {
  label: string;
  /** Dot color in the Delivery column. */
  tone: "green" | "gray" | "yellow" | "red" | "blue";
  description: string;
}

export const DELIVERY_STATUS_INFO: Record<MetaDeliveryStatus, DeliveryStatusInfo> = {
  draft: { label: "Draft", tone: "gray", description: "This hasn't been published yet." },
  in_draft: { label: "In draft", tone: "gray", description: "You have unpublished edits." },
  active: { label: "Active", tone: "green", description: "Your ads are running." },
  learning: { label: "Learning", tone: "green", description: "The delivery system is still learning the best way to deliver your ad set." },
  learning_limited: { label: "Learning limited", tone: "yellow", description: "This ad set isn't likely to get enough results to exit the learning phase." },
  scheduled: { label: "Scheduled", tone: "blue", description: "Your ad set will start running on its scheduled start date." },
  off: { label: "Off", tone: "gray", description: "This was turned off." },
  campaign_off: { label: "Campaign off", tone: "gray", description: "The campaign containing this is turned off." },
  ad_set_off: { label: "Ad set off", tone: "gray", description: "The ad set containing this ad is turned off." },
  ads_off: { label: "Ads off", tone: "gray", description: "All of the ads in this ad set are turned off." },
  no_ads: { label: "No ads", tone: "gray", description: "There are no ads in this ad set." },
  in_review: { label: "In review", tone: "blue", description: "Your ad is being reviewed to make sure it follows our Advertising Standards. Most ads are reviewed within 24 hours." },
  processing: { label: "Processing", tone: "blue", description: "Your edits are being processed." },
  rejected: { label: "Rejected", tone: "red", description: "Your ad doesn't follow our Advertising Standards." },
  with_issues: { label: "With issues", tone: "yellow", description: "There are issues with your ad that may prevent it from delivering." },
  not_delivering: { label: "Not delivering", tone: "yellow", description: "This ad set isn't delivering." },
  completed: { label: "Completed", tone: "gray", description: "Your campaign has finished running." },
  recently_completed: { label: "Recently completed", tone: "gray", description: "Your ad set finished running recently." },
  archived: { label: "Archived", tone: "gray", description: "This has been archived." },
  deleted: { label: "Deleted", tone: "gray", description: "This has been deleted." },
  error: { label: "Error", tone: "red", description: "There's an error that is preventing delivery." },
  account_disabled: { label: "Account disabled", tone: "red", description: "Your ad account is disabled." },
  account_unsettled: { label: "Account unsettled", tone: "red", description: "Your ad account has an outstanding balance. Your ads will stop running until you pay." },
  spending_limit_reached: { label: "Account spending limit reached", tone: "red", description: "Your ads stopped running because your account reached its spending limit." },
  pending_billing_info: { label: "Pending billing info", tone: "yellow", description: "Add a payment method to publish your ads." },
};

/** Ad review lifecycle (stored on MetaAd.review.status). */
export const META_REVIEW_STATUSES = ["NOT_SUBMITTED", "PENDING_REVIEW", "APPROVED", "APPROVED_LIMITED", "REJECTED", "APPEAL_IN_REVIEW"] as const;
export type MetaReviewStatus = (typeof META_REVIEW_STATUSES)[number];

/** Review timing (simulated distribution; Meta: "most ads are reviewed within 24 hours"). */
export const REVIEW_TIMING = {
  medianHours: 2,
  p90Hours: 12,
  maxHours: 48,
  /** Edits to creative, targeting or destination trigger re-review; budget/schedule/name edits don't. */
  reReviewFields: ["creative", "identity", "audience", "placements", "destination"],
  appealMedianHours: 24,
} as const;

/** Statuses during which the entity can't be edited at all. */
export const NON_EDITABLE_STATUSES: MetaConfiguredStatus[] = ["DELETED"];
/** Archived entities: only the name can change; the only status transition allowed is to DELETED
 * (Marketing API: "archived objects can only be renamed or deleted"). */
export const ARCHIVED_EDITABLE_FIELDS = ["name"] as const;
