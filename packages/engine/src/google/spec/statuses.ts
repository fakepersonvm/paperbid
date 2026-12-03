// OWNER: google-spec. Status display strings and explanations (Status column, hover bubbles).
// Sources: SOURCES.campaignStatus, SOURCES.campaignPrimaryStatusApi, SOURCES.campaignPrimaryStatusReasonApi,
// SOURCES.keywordStatus, SOURCES.reviewStatus, SOURCES.bidStrategyStatuses, SOURCES.merchantStatus. Verified 2026-11.

import type {
  GoogleBidStrategySystemStatus,
  GoogleCampaignPrimaryStatus,
  GoogleCampaignPrimaryStatusReason,
  GoogleConversionTrackingStatus,
  GoogleExperimentStatus,
  GoogleKeywordServingStatus,
  GooglePolicyApprovalStatus,
  GooglePolicyReviewStatus,
  MerchantProductStatus,
} from "../types.ts";

/** User status (status dot menu: Enabled / Paused / Removed). */
export const ENTITY_STATUS_LABEL = { ENABLED: "Enabled", PAUSED: "Paused", REMOVED: "Removed" } as const;

/** Status filter presets in tables. */
export const STATUS_FILTERS = [
  { id: "ALL_ENABLED", label: "All enabled", statuses: ["ENABLED"] },
  { id: "ALL_BUT_REMOVED", label: "All but removed", statuses: ["ENABLED", "PAUSED"] },
  { id: "ALL", label: "All", statuses: ["ENABLED", "PAUSED", "REMOVED"] },
] as const;

export interface StatusDisplay {
  label: string;
  /** Dot colour hint for the UI. */
  tone: "green" | "yellow" | "red" | "grey";
  explanation: string;
}

/** Campaign primary status as displayed. "Eligible (Limited)" is used for LIMITED with no more specific label. */
export const CAMPAIGN_PRIMARY_STATUS: Record<GoogleCampaignPrimaryStatus, StatusDisplay> = {
  ELIGIBLE: { label: "Eligible", tone: "green", explanation: "Your campaign is active and can show ads." },
  PAUSED: { label: "Paused", tone: "grey", explanation: "Your campaign is paused and isn't showing ads." },
  REMOVED: { label: "Removed", tone: "grey", explanation: "This campaign has been removed and can't show ads." },
  ENDED: { label: "Ended", tone: "grey", explanation: "The end date for this campaign has passed. Change the end date to run it again." },
  PENDING: { label: "Pending", tone: "grey", explanation: "Your campaign's start date is in the future. Ads will start showing on the start date." },
  MISCONFIGURED: { label: "Misconfigured", tone: "red", explanation: "Your campaign has settings that prevent it from serving well." },
  LIMITED: { label: "Eligible (Limited)", tone: "yellow", explanation: "Your campaign is active but limited." },
  LEARNING: { label: "Learning", tone: "yellow", explanation: "Your bid strategy is adjusting to changes. Performance may fluctuate." },
  NOT_ELIGIBLE: { label: "Not eligible", tone: "red", explanation: "Your campaign can't show ads." },
};

/**
 * Reason display strings. When the top reason has a dedicated label, the Status column shows that label
 * (e.g. "Limited by budget", "Bid strategy learning") instead of the generic primary status.
 */
export const CAMPAIGN_STATUS_REASON: Record<GoogleCampaignPrimaryStatusReason, { label: string; explanation: string; primary: GoogleCampaignPrimaryStatus }> = {
  CAMPAIGN_REMOVED: { label: "Removed", primary: "REMOVED", explanation: "The campaign was removed." },
  CAMPAIGN_PAUSED: { label: "Paused", primary: "PAUSED", explanation: "The campaign is paused." },
  CAMPAIGN_PENDING: { label: "Pending", primary: "PENDING", explanation: "The campaign's start date is in the future." },
  CAMPAIGN_ENDED: { label: "Ended", primary: "ENDED", explanation: "The campaign's end date has passed." },
  CAMPAIGN_DRAFT: { label: "Draft", primary: "NOT_ELIGIBLE", explanation: "Finish creating this campaign to publish it." },
  BIDDING_STRATEGY_MISCONFIGURED: { label: "Misconfigured", primary: "MISCONFIGURED", explanation: "Your bid strategy has settings that keep it from working. Check conversion tracking and shared budgets." },
  BIDDING_STRATEGY_LIMITED: { label: "Limited", primary: "LIMITED", explanation: "Your bid strategy is limited by its settings, such as bid limits or too little conversion data." },
  BIDDING_STRATEGY_LEARNING: { label: "Bid strategy learning", primary: "LEARNING", explanation: "Your bid strategy is learning because of recent changes. This takes up to 7 days." },
  BIDDING_STRATEGY_CONSTRAINED: { label: "Limited by bid strategy target", primary: "LIMITED", explanation: "Your campaign could get more conversion value by adjusting its CPA or ROAS target." },
  BUDGET_CONSTRAINED: { label: "Limited by budget", primary: "LIMITED", explanation: "This campaign is showing ads, but not as often as it could because of its budget." },
  BUDGET_MISCONFIGURED: { label: "Misconfigured", primary: "MISCONFIGURED", explanation: "The campaign budget has incorrect settings." },
  SEARCH_VOLUME_LIMITED: { label: "Limited by search volume", primary: "LIMITED", explanation: "Your campaign isn't targeting all relevant searches." },
  AD_GROUPS_PAUSED: { label: "Not eligible: All ad groups paused", primary: "NOT_ELIGIBLE", explanation: "All ad groups in this campaign are paused." },
  NO_AD_GROUPS: { label: "Not eligible: No ad groups", primary: "NOT_ELIGIBLE", explanation: "This campaign has no eligible ad groups." },
  KEYWORDS_PAUSED: { label: "Not eligible: All keywords paused", primary: "NOT_ELIGIBLE", explanation: "All keywords in this campaign are paused." },
  NO_KEYWORDS: { label: "Not eligible: No keywords", primary: "NOT_ELIGIBLE", explanation: "This campaign has no eligible keywords." },
  AD_GROUP_ADS_PAUSED: { label: "Not eligible: All ads paused", primary: "NOT_ELIGIBLE", explanation: "All ads in this campaign are paused." },
  NO_AD_GROUP_ADS: { label: "Not eligible: No ads", primary: "NOT_ELIGIBLE", explanation: "This campaign has no eligible ads." },
  HAS_ADS_LIMITED_BY_POLICY: { label: "Eligible (Limited): Some ads limited by policy", primary: "LIMITED", explanation: "At least one ad in this campaign is limited by policy." },
  HAS_ADS_DISAPPROVED: { label: "Eligible (Limited): Some ads disapproved", primary: "LIMITED", explanation: "At least one ad in this campaign is disapproved." },
  MOST_ADS_UNDER_REVIEW: { label: "Under review", primary: "NOT_ELIGIBLE", explanation: "Most ads in this campaign are under review. Most reviews finish within 1 business day." },
  MISSING_LEAD_FORM_EXTENSION: { label: "Not eligible: Missing lead form", primary: "NOT_ELIGIBLE", explanation: "This campaign has a lead form goal but no lead form asset." },
  MISSING_CALL_EXTENSION: { label: "Not eligible: Missing call asset", primary: "NOT_ELIGIBLE", explanation: "This campaign has a call goal but no call asset." },
  LEAD_FORM_EXTENSION_UNDER_REVIEW: { label: "Lead form under review", primary: "NOT_ELIGIBLE", explanation: "The lead form asset is under review." },
  LEAD_FORM_EXTENSION_DISAPPROVED: { label: "Lead form disapproved", primary: "NOT_ELIGIBLE", explanation: "The lead form asset is disapproved." },
  CALL_EXTENSION_UNDER_REVIEW: { label: "Call asset under review", primary: "NOT_ELIGIBLE", explanation: "The call asset is under review." },
  CALL_EXTENSION_DISAPPROVED: { label: "Call asset disapproved", primary: "NOT_ELIGIBLE", explanation: "The call asset is disapproved." },
  NO_MOBILE_APPLICATION_AD_GROUP_CRITERIA: { label: "Not eligible: No app", primary: "NOT_ELIGIBLE", explanation: "No eligible mobile application targeting exists in this campaign." },
  CAMPAIGN_GROUP_PAUSED: { label: "Campaign group paused", primary: "PAUSED", explanation: "The campaign group is paused." },
  CAMPAIGN_GROUP_ALL_GROUP_BUDGETS_ENDED: { label: "Ended", primary: "ENDED", explanation: "All group budgets have ended." },
  APP_NOT_RELEASED: { label: "Not eligible: App not released", primary: "NOT_ELIGIBLE", explanation: "The app isn't released in the campaign's target countries." },
  APP_PARTIALLY_RELEASED: { label: "Eligible (Limited): App partially released", primary: "LIMITED", explanation: "The app is released in only some target countries." },
  HAS_ASSET_GROUPS_DISAPPROVED: { label: "Eligible (Limited): Some asset groups disapproved", primary: "LIMITED", explanation: "At least one asset group is disapproved." },
  HAS_ASSET_GROUPS_LIMITED_BY_POLICY: { label: "Eligible (Limited): Some asset groups limited by policy", primary: "LIMITED", explanation: "At least one asset group is limited by policy." },
  MOST_ASSET_GROUPS_UNDER_REVIEW: { label: "Under review", primary: "NOT_ELIGIBLE", explanation: "Most asset groups are under review." },
  NO_ASSET_GROUPS: { label: "Not eligible: No asset groups", primary: "NOT_ELIGIBLE", explanation: "This campaign has no eligible asset groups." },
  ASSET_GROUPS_PAUSED: { label: "Not eligible: All asset groups paused", primary: "NOT_ELIGIBLE", explanation: "All asset groups in this campaign are paused." },
  MISSING_LOCATION_TARGETING: { label: "Not eligible: Missing location targeting", primary: "NOT_ELIGIBLE", explanation: "The campaign has location restrictions but no location targeting." },
  ACCOUNT_BILLING_ISSUE: { label: "Not eligible: Account suspended", primary: "NOT_ELIGIBLE", explanation: "Your account isn't active because of a billing problem. Fix your payment information to start running ads." },
  ADVERTISER_VERIFICATION_OVERDUE: { label: "Not eligible: Account paused (advertiser verification)", primary: "NOT_ELIGIBLE", explanation: "Google asked you to complete advertiser verification and the deadline passed, so your ads stopped running. Complete verification in Billing > Advertiser verification; ads resume once you're verified. Source: https://support.google.com/adspolicy/answer/9703665 (verified 2026-11)." },
  MERCHANT_CENTER_ISSUE: { label: "Not eligible: No eligible products", primary: "NOT_ELIGIBLE", explanation: "None of the products targeted by this campaign are approved in Merchant Center." },
};

/** Precedence when several reasons apply (first wins for the label). */
export const CAMPAIGN_REASON_PRECEDENCE: readonly GoogleCampaignPrimaryStatusReason[] = [
  "CAMPAIGN_REMOVED",
  "CAMPAIGN_DRAFT",
  "CAMPAIGN_PAUSED",
  "CAMPAIGN_ENDED",
  "CAMPAIGN_PENDING",
  "ACCOUNT_BILLING_ISSUE",
  "ADVERTISER_VERIFICATION_OVERDUE",
  "NO_AD_GROUPS",
  "NO_ASSET_GROUPS",
  "AD_GROUPS_PAUSED",
  "ASSET_GROUPS_PAUSED",
  "NO_AD_GROUP_ADS",
  "AD_GROUP_ADS_PAUSED",
  "NO_KEYWORDS",
  "KEYWORDS_PAUSED",
  "MERCHANT_CENTER_ISSUE",
  "MISSING_LEAD_FORM_EXTENSION",
  "MISSING_CALL_EXTENSION",
  "MOST_ADS_UNDER_REVIEW",
  "MOST_ASSET_GROUPS_UNDER_REVIEW",
  "BIDDING_STRATEGY_MISCONFIGURED",
  "BUDGET_MISCONFIGURED",
  "BUDGET_CONSTRAINED",
  "BIDDING_STRATEGY_LEARNING",
  "BIDDING_STRATEGY_LIMITED",
  "BIDDING_STRATEGY_CONSTRAINED",
  "HAS_ADS_DISAPPROVED",
  "HAS_ASSET_GROUPS_DISAPPROVED",
  "HAS_ADS_LIMITED_BY_POLICY",
  "HAS_ASSET_GROUPS_LIMITED_BY_POLICY",
  "SEARCH_VOLUME_LIMITED",
];

/** Ad group status column (system status after user status). */
export const AD_GROUP_STATUS = {
  ELIGIBLE: { label: "Eligible", tone: "green", explanation: "This ad group is active and can show ads." },
  PAUSED: { label: "Paused", tone: "grey", explanation: "This ad group is paused." },
  REMOVED: { label: "Removed", tone: "grey", explanation: "This ad group was removed." },
  CAMPAIGN_PAUSED: { label: "Campaign paused", tone: "grey", explanation: "The campaign containing this ad group is paused." },
  CAMPAIGN_REMOVED: { label: "Campaign removed", tone: "grey", explanation: "The campaign containing this ad group was removed." },
  CAMPAIGN_PENDING: { label: "Campaign pending", tone: "grey", explanation: "The campaign containing this ad group hasn't started." },
  CAMPAIGN_ENDED: { label: "Campaign ended", tone: "grey", explanation: "The campaign containing this ad group has ended." },
  INCOMPLETE: { label: "Incomplete", tone: "red", explanation: "This ad group needs ads (and keywords) before it can serve." },
  NOT_ELIGIBLE: { label: "Not eligible", tone: "red", explanation: "This ad group can't show ads." },
  LIMITED: { label: "Eligible (Limited)", tone: "yellow", explanation: "This ad group is active but limited." },
} as const satisfies Record<string, StatusDisplay>;

/** Ad review statuses (Ads table "Status" column). Ads say Eligible; assets say Approved. */
export const AD_APPROVAL_STATUS = {
  UNDER_REVIEW: { label: "Under review", tone: "grey", explanation: "The ad or asset is still being reviewed and will be eligible to serve if we determine that it complies with our policies. Most reviews are completed within one business day." },
  ELIGIBLE: { label: "Eligible", tone: "green", explanation: "The ad complies with Google Ads policies and can show to all audiences." },
  ELIGIBLE_LIMITED: { label: "Eligible (limited)", tone: "yellow", explanation: "The ad can run, but not in all situations due to policy restrictions." },
  ELIGIBLE_LIMITED_ALL_LOCATIONS: { label: "Eligible (limited all locations)", tone: "yellow", explanation: "The ad can't run in your targeted locations because of policy and targeting, but can reach people interested in those locations." },
  DISAPPROVED: { label: "Disapproved", tone: "red", explanation: "The ad can't run because its content or destination violates Google Ads policy." },
  NOT_ELIGIBLE: { label: "Not eligible", tone: "red", explanation: "The ad isn't serving because the campaign or ad group is paused, removed, ended, pending or incomplete." },
  PAUSED: { label: "Paused", tone: "grey", explanation: "The ad is paused." },
  REMOVED: { label: "Removed", tone: "grey", explanation: "The ad was removed." },
  SERVING: { label: "Serving", tone: "green", explanation: "The video ad is eligible to appear on YouTube." },
} as const satisfies Record<string, StatusDisplay>;

/** Asset review statuses. */
export const ASSET_APPROVAL_STATUS = {
  UNDER_REVIEW: AD_APPROVAL_STATUS.UNDER_REVIEW,
  APPROVED: { label: "Approved", tone: "green", explanation: "The asset complies with Google Ads policies and can show to all audiences." },
  APPROVED_LIMITED: { label: "Approved (limited)", tone: "yellow", explanation: "The asset can run, but not in all situations due to policy restrictions such as trademark use or gambling-related content." },
  DISAPPROVED: { label: "Disapproved", tone: "red", explanation: "The asset can't run because it violates Google Ads policy." },
  NOT_ELIGIBLE: { label: "Not eligible", tone: "red", explanation: "The asset isn't serving because what it's linked to isn't serving." },
} as const satisfies Record<string, StatusDisplay>;

/** Map policy summary -> ad status key. */
export function adApprovalKey(review: GooglePolicyReviewStatus, approval: GooglePolicyApprovalStatus): keyof typeof AD_APPROVAL_STATUS {
  if (review === "REVIEW_IN_PROGRESS" && approval === "UNKNOWN") return "UNDER_REVIEW";
  if (approval === "DISAPPROVED") return "DISAPPROVED";
  if (approval === "AREA_OF_INTEREST_ONLY") return "ELIGIBLE_LIMITED_ALL_LOCATIONS";
  if (approval === "APPROVED_LIMITED") return "ELIGIBLE_LIMITED";
  if (approval === "APPROVED") return "ELIGIBLE";
  return review === "ELIGIBLE_MAY_SERVE" ? "ELIGIBLE" : "UNDER_REVIEW";
}

/** Review timing (delivery applies pendingOutcome at reviewCompletesAt). */
export const REVIEW_TIMING = {
  /** Most reviews within one business day; sim draws 1–20 hours. */
  typicalHours: [1, 20] as const,
  /** Some formats (video, complex) take 3–7 business days. */
  complexBusinessDays: [3, 7] as const,
  /** Edits reset the review clock. */
  editResetsReview: true,
  /** Stuck beyond 7 business days -> suggest a minor edit. */
  stuckAfterBusinessDays: 7,
  /** Appeals usually resolve within 1–2 business days (sim). */
  appealHours: [12, 48] as const,
  /** Text-only RSAs often "Eligible (may serve)" while review completes (ELIGIBLE_MAY_SERVE). */
  cite: { source: "reviewStatus", verified: "2026-11" },
} as const;

/** Keyword Status column. */
export const KEYWORD_STATUS: Record<GoogleKeywordServingStatus, StatusDisplay & { group: "Eligible" | "Eligible (limited)" | "Not eligible" | "Paused" | "Removed" | "Disapproved" }> = {
  ELIGIBLE: { group: "Eligible", label: "Eligible", tone: "green", explanation: "Your keyword can show ads. No action is needed." },
  PAUSED: { group: "Paused", label: "Paused", tone: "grey", explanation: "You paused this keyword. It won't show ads or accrue new costs until you enable it." },
  PAUSED_LOW_ACTIVITY: { group: "Paused", label: "Paused: Keyword paused due to low activity", tone: "grey", explanation: "This keyword had no impressions in the last 13 months, so it was paused automatically." },
  REMOVED: { group: "Removed", label: "Removed", tone: "grey", explanation: "You removed this keyword. It won't show ads." },
  DISAPPROVED: { group: "Disapproved", label: "Disapproved", tone: "red", explanation: "This keyword isn't active because it violates an advertising policy." },
  NOT_ELIGIBLE: { group: "Not eligible", label: "Not eligible", tone: "red", explanation: "This keyword can't show ads because its campaign or ad group isn't active." },
  BELOW_FIRST_PAGE_BID: { group: "Eligible (limited)", label: "Below first page bid estimate", tone: "yellow", explanation: "Your keyword is active, but probably isn't reaching the first page of search results because of its Ad Rank." },
  LOW_SEARCH_VOLUME: { group: "Eligible (limited)", label: "Low search volume", tone: "yellow", explanation: "Your keyword rarely triggers ads because very few people search for it. Bid, Quality Score and ad changes won't change this." },
  RARELY_SHOWN_LOW_QUALITY_SCORE: { group: "Eligible (limited)", label: "Rarely shown due to low Quality Score", tone: "yellow", explanation: "Your keyword isn't showing ads often because of a low Quality Score. Improve ad relevance, landing page experience and expected CTR." },
};

/** Keyword "Not eligible" sub-reasons (from parent). */
export const KEYWORD_NOT_ELIGIBLE_REASONS = {
  CAMPAIGN_PAUSED: "Campaign paused",
  CAMPAIGN_PENDING: "Campaign pending",
  CAMPAIGN_REMOVED: "Campaign removed",
  CAMPAIGN_ENDED: "Campaign ended",
  AD_GROUP_PAUSED: "Ad group paused",
  AD_GROUP_REMOVED: "Ad group removed",
} as const;

/** Bid strategy status display ("Bid strategy type" column status line). */
export const BID_STRATEGY_STATUS: Record<GoogleBidStrategySystemStatus, { label: string; detail: string }> = {
  ENABLED: { label: "Eligible", detail: "Your bid strategy is setting bids to optimize performance." },
  LEARNING_NEW: { label: "Learning", detail: "New strategy: the bid strategy was recently created or reactivated." },
  LEARNING_SETTING_CHANGE: { label: "Learning", detail: "Setting change: the bid strategy settings recently changed." },
  LEARNING_BUDGET_CHANGE: { label: "Learning", detail: "Budget change: the budget recently changed." },
  LEARNING_COMPOSITION_CHANGE: { label: "Learning", detail: "Composition change: campaigns, ad groups or keywords were added or removed." },
  LEARNING_CONVERSION_TYPE_CHANGE: { label: "Learning", detail: "Goal change: the conversion goals or actions this strategy optimizes for changed significantly." },
  LEARNING_CONVERSION_SETTING_CHANGE: { label: "Learning", detail: "Conversion setting change: conversion settings recently changed." },
  LIMITED_BY_CPC_BID_CEILING: { label: "Limited", detail: "Bid limits: your maximum bid limit is keeping the strategy from fully optimizing. Consider raising it." },
  LIMITED_BY_CPC_BID_FLOOR: { label: "Limited", detail: "Bid limits: your minimum bid limit is keeping the strategy from fully optimizing. Consider lowering it." },
  LIMITED_BY_DATA: { label: "Limited", detail: "Limited data: there's too little conversion data for the strategy to optimize well." },
  LIMITED_BY_BUDGET: { label: "Limited", detail: "Budget constrained: many keywords are limited by budget. Consider increasing the associated budgets." },
  LIMITED_BY_LOW_PRIORITY_SPEND: { label: "Limited", detail: "Most spend is on low-priority traffic." },
  LIMITED_BY_LOW_QUALITY: { label: "Limited", detail: "Low quality is limiting the strategy." },
  LIMITED_BY_INVENTORY: { label: "Limited", detail: "Inventory: there are few eligible searches. Expand targeting with more keywords, broad match or AI Max." },
  MISCONFIGURED_ZERO_ELIGIBILITY: { label: "Misconfigured", detail: "Nothing eligible to optimize." },
  MISCONFIGURED_CONVERSION_TYPES: { label: "Misconfigured", detail: "Conversion setting: no conversion actions are available to optimize. Make sure a conversion action is enabled and set as a primary action." },
  MISCONFIGURED_CONVERSION_SETTINGS: { label: "Misconfigured", detail: "Conversion setting: your conversion settings prevent the strategy from working." },
  MISCONFIGURED_SHARED_BUDGET: { label: "Misconfigured", detail: "Maximize bid strategy with shared budget: campaigns sharing this budget use different bid strategies. Put them on one portfolio strategy or remove the shared budget." },
  MISCONFIGURED_STRATEGY_TYPE: { label: "Misconfigured", detail: "This strategy type isn't supported for the campaign." },
  PAUSED: { label: "Inactive", detail: "The strategy isn't running: its campaigns are paused or have no active keywords or ads." },
  UNAVAILABLE: { label: "Unavailable", detail: "Status unavailable." },
  MULTIPLE_LEARNING: { label: "Learning", detail: "Multiple learning statuses during the period." },
  MULTIPLE_LIMITED: { label: "Limited", detail: "Multiple limited statuses during the period." },
  MULTIPLE_MISCONFIGURED: { label: "Misconfigured", detail: "Multiple misconfigured statuses during the period." },
  MULTIPLE: { label: "Multiple", detail: "Multiple statuses during the period." },
};

export const CONVERSION_TRACKING_STATUS: Record<GoogleConversionTrackingStatus, StatusDisplay> = {
  RECORDING_CONVERSIONS: { label: "Recording conversions", tone: "green", explanation: "This conversion action recorded a conversion in the last 7 days." },
  NO_RECENT_CONVERSIONS: { label: "No recent conversions", tone: "yellow", explanation: "The tag is active, but no conversions were recorded in the last 7 days." },
  UNVERIFIED: { label: "Unverified", tone: "grey", explanation: "We haven't detected the tag yet. It can take a few hours after installing." },
  TAG_INACTIVE: { label: "Inactive", tone: "red", explanation: "We haven't detected the tag in the last 7 days." },
  NEEDS_ATTENTION: { label: "Needs attention", tone: "red", explanation: "There's a problem with how this conversion action is set up." },
  REMOVED: { label: "Removed", tone: "grey", explanation: "This conversion action was removed." },
};

export const MERCHANT_PRODUCT_STATUS: Record<MerchantProductStatus, StatusDisplay> = {
  APPROVED: { label: "Approved", tone: "green", explanation: "This product can show on Google." },
  LIMITED: { label: "Limited", tone: "yellow", explanation: "This product is visible, but only in some places. Fix issues to improve its performance." },
  NOT_APPROVED: { label: "Not approved", tone: "red", explanation: "This product can't show on Google until you fix the issues." },
  UNDER_REVIEW: { label: "Under review", tone: "grey", explanation: "We're reviewing this product. Most reviews finish within 3 business days." },
  PROCESSING: { label: "Processing", tone: "grey", explanation: "We're processing your product data." },
};

export const EXPERIMENT_STATUS: Record<GoogleExperimentStatus, StatusDisplay> = {
  SETUP: { label: "Draft", tone: "grey", explanation: "Finish setting up this experiment to schedule it." },
  INITIATED: { label: "Creating", tone: "grey", explanation: "We're creating your experiment." },
  SCHEDULED: { label: "Scheduled", tone: "grey", explanation: "Your experiment will start on its start date." },
  ENABLED: { label: "Running", tone: "green", explanation: "Your experiment is running." },
  HALTED: { label: "Ended", tone: "grey", explanation: "Your experiment was ended early." },
  ENDED: { label: "Ended", tone: "grey", explanation: "Your experiment has ended." },
  GRADUATED: { label: "Converted", tone: "green", explanation: "The experiment was converted into a new campaign." },
  PROMOTED: { label: "Applied", tone: "green", explanation: "The experiment changes were applied to the original campaign." },
  REMOVED: { label: "Removed", tone: "grey", explanation: "This experiment was removed." },
};

export const RECOMMENDATION_STATUS = { ACTIVE: "Active", APPLIED: "Applied", DISMISSED: "Dismissed", EXPIRED: "Expired" } as const;
