// OWNER: google-spec (stage 1), then frozen for stage 2. See docs/ARCHITECTURE.md and docs/platforms/google.md.
//
// The complete simulated Google Ads entity model (plus simulated Merchant Center and Keyword Planner).
// Shapes follow the Google Ads API resource model (customer, campaign, campaign_budget, bidding_strategy,
// ad_group, ad_group_ad, ad_group_criterion, campaign_criterion, shared_set, asset, *_asset links,
// asset_group, asset_group_listing_group_filter, asset_group_signal, conversion_action, experiment,
// recommendation, change_event) so the local API / MCP feel like the real thing, but money is stored in
// account currency units (dollars), not micros. Use toMicros()/fromMicros() in model.ts at API edges.
//
// WRITER legend used in comments:
//   [cmd]      written by the google-commands team (command handlers in google/commands/**)
//   [delivery] written by the google-delivery team (googleTick in google/delivery/**)
//   [both]     commands set it on create/edit; delivery updates it while serving
//   [derived]  never stored by handlers directly; computed by model.ts helpers at read time
// Readers (UI, queries) must treat [delivery] fields as possibly stale until the next tick.
//
// Conventions:
//   * Every id is a numeric string (Google style, e.g. "21345678901"). Create them with googleId() in model.ts.
//   * Every record keeps `customerId` (== AdAccount.id, "123-456-7890") for fast filtering.
//   * User-facing status uses the API enum: "ENABLED" | "PAUSED" | "REMOVED". The UI shows
//     "Enabled"/"Paused"/"Removed"; serving status ("Eligible", "Limited by budget", ...) is derived.
//   * Removed entities are kept (status "REMOVED") because Google keeps them visible under
//     "All (including removed)" filters and in change history.
//   * Dates are ISODate ("2026-11-29") in account time; timestamps are ISODateTime (sim clock).

import type { ISODate, ISODateTime } from "../core/time.ts";
import type { ReviewOutcome } from "../policy/types.ts";

// ---------------------------------------------------------------------------------------------
// Shared primitives
// ---------------------------------------------------------------------------------------------

export type GoogleId = string;
export type EntityStatus = "ENABLED" | "PAUSED" | "REMOVED";
export type RemovableStatus = "ENABLED" | "REMOVED";

/**
 * Advertising channel type. App campaigns are MULTI_CHANNEL in the API; we name them APP. LOCAL_SERVICES is the
 * pay-per-lead Local Services campaign that moved into Google Ads in 2026 (spec/campaign-types.ts LOCAL_SERVICES).
 * Smart, Hotel and Things to do campaigns can't be created any more (spec/campaign-types.ts RETIRED_CAMPAIGN_TYPES).
 */
export type GoogleCampaignType = "SEARCH" | "PERFORMANCE_MAX" | "DEMAND_GEN" | "SHOPPING" | "VIDEO" | "DISPLAY" | "APP" | "LOCAL_SERVICES";

/** Advertising channel subtype. "STANDARD" for types with one flavour. */
export type GoogleCampaignSubtype =
  | "STANDARD"
  // Video ("YouTube reach, views and engagements")
  | "VIDEO_REACH_EFFICIENT" // Efficient reach (bumper + skippable + in-feed + Shorts)
  | "VIDEO_REACH_NON_SKIPPABLE" // Non-skippable reach
  | "VIDEO_REACH_TARGET_FREQUENCY" // Target frequency (tCPM)
  | "VIDEO_VIEWS" // Get views (multi-format, Target CPV)
  | "VIDEO_SEQUENCE" // Ad sequence
  // App
  | "APP_INSTALLS"
  | "APP_ENGAGEMENT"
  | "APP_PRE_REGISTRATION";

/** Campaign objective chosen at the top of the creation flow ("What's your objective for this campaign?"). */
export type GoogleObjective =
  | "SALES"
  | "LEADS"
  | "WEBSITE_TRAFFIC"
  | "APP_PROMOTION"
  | "YOUTUBE_REACH_VIEWS_ENGAGEMENTS" // formerly "Awareness and consideration"
  | "LOCAL_STORE_VISITS"
  | "NONE"; // "Create a campaign without guidance"

export type Device = "MOBILE" | "DESKTOP" | "TABLET" | "CONNECTED_TV";

export type DayOfWeek = "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY";

/** Where Google may show ads. Network names match the "Network (with search partners)" segment. */
export type GoogleNetwork =
  | "SEARCH" // Google search
  | "SEARCH_PARTNERS"
  | "DISPLAY" // Google Display Network
  | "YOUTUBE"
  | "DISCOVER"
  | "GMAIL"
  | "MAPS"
  | "SHOPPING" // Shopping tab / Shopping surfaces
  | "CROSS_NETWORK"; // PMax rows not split by channel

export type PerformanceMaxChannel = "SEARCH" | "SHOPPING" | "YOUTUBE" | "DISPLAY" | "DISCOVER" | "GMAIL" | "MAPS";

export interface Money {
  /** Account currency units (USD dollars), 2 decimals. */
  amount: number;
}

// ---------------------------------------------------------------------------------------------
// Root slice
// ---------------------------------------------------------------------------------------------

export interface GoogleState {
  /** Schema version of this slice, bump on breaking changes (migration in google/index.ts). */
  version: 1;

  /** Google Ads accounts ("customers"), keyed by AdAccount.id ("123-456-7890"). [cmd] created lazily by ensureCustomer(). */
  customers: Record<string, GoogleCustomer>;
  campaigns: Record<GoogleId, GoogleCampaign>;
  /** Campaign budgets, incl. shared budgets (explicitlyShared). */
  budgets: Record<GoogleId, GoogleBudget>;
  /** Portfolio bid strategies (Tools > Shared library > Bid strategies). Standard strategies live on the campaign. */
  biddingStrategies: Record<GoogleId, GooglePortfolioBidStrategy>;
  adGroups: Record<GoogleId, GoogleAdGroup>;
  /** Ads (ad_group_ad). */
  ads: Record<GoogleId, GoogleAd>;
  /** Ad-group-level criteria: keywords, negative keywords, audiences, demographics, placements, topics, listing groups for Shopping. */
  adGroupCriteria: Record<GoogleId, GoogleAdGroupCriterion>;
  /** Campaign-level criteria: locations, languages, devices, ad schedule, negative keywords, exclusions. */
  campaignCriteria: Record<GoogleId, GoogleCampaignCriterion>;
  /** Shared sets: negative keyword lists, placement exclusion lists, brand lists, account-level negatives. */
  sharedSets: Record<GoogleId, GoogleSharedSet>;
  /** Members of shared sets. */
  sharedCriteria: Record<GoogleId, GoogleSharedCriterion>;
  /** Asset library (Tools > Shared library > Asset library). */
  assets: Record<GoogleId, GoogleAsset>;
  /** Links from assets to customer / campaign / ad group / asset group (sitelinks, PMax creatives, ...). */
  assetLinks: Record<GoogleId, GoogleAssetLink>;
  /** Performance Max asset groups. */
  assetGroups: Record<GoogleId, GoogleAssetGroup>;
  /** Listing group trees: PMax asset group listing group filters AND Shopping ad group product groups. */
  listingGroups: Record<GoogleId, GoogleListingGroup>;
  /** PMax asset group signals (search themes, audience signals). */
  assetGroupSignals: Record<GoogleId, GoogleAssetGroupSignal>;
  /** Reusable audiences (Tools > Shared library > Audience manager > Audiences): used by PMax signals and Demand Gen. */
  audiences: Record<GoogleId, GoogleAudience>;
  /** "Your data segments" (Customer Match, website visitors, YouTube users, app users, lookalikes). */
  userLists: Record<GoogleId, GoogleUserList>;
  /** Custom segments (people who searched for / have interests / visited URLs / use apps). */
  customSegments: Record<GoogleId, GoogleCustomSegment>;
  conversionActions: Record<GoogleId, GoogleConversionAction>;
  /** Custom goals (Goals > Conversions > Custom goals). */
  customConversionGoals: Record<GoogleId, GoogleCustomConversionGoal>;
  experiments: Record<GoogleId, GoogleExperiment>;
  /** [delivery] generates, [cmd] applies/dismisses. */
  recommendations: Record<GoogleId, GoogleRecommendation>;
  labels: Record<GoogleId, GoogleLabel>;
  keywordPlans: Record<GoogleId, GoogleKeywordPlan>;
  /** Simulated Merchant Center (separate product, own ids). */
  merchant: GoogleMerchantState;
  /** Change history, oldest first, bounded (SIM_LIMITS.maxChangeEvents in spec/limits.ts). [cmd] via recordChange(); [delivery] for auto-applied recs. */
  changeHistory: GoogleChangeEvent[];
  /**
   * Smart Bidding advanced controls (Tools > Bid strategies > Advanced controls): seasonality adjustments and data
   * exclusions (API BiddingSeasonalityAdjustment / BiddingDataExclusion). Optional: created lazily by the first
   * google.seasonalityAdjustment.create / google.dataExclusion.create. [cmd]; delivery reads them.
   */
  biddingAdjustments?: Record<GoogleId, GoogleBiddingAdjustment>;
  /** Local Services leads inbox, newest last, bounded. Optional: created by the first lead. */
  localServicesLeads?: GoogleLocalServicesLead[];
  /** Delivery-private runtime (pacing, learning, auction memory). Only the delivery team writes or reads its internals;
   * UI-relevant results are copied onto entities' `serving` objects. */
  runtime: GoogleRuntime;
}

// ---------------------------------------------------------------------------------------------
// Customer (Google Ads account)
// ---------------------------------------------------------------------------------------------

export interface GoogleCustomer {
  /** == AdAccount.id, formatted "123-456-7890". */
  id: string;
  /** Account name ("descriptive_name"). Mirrors AdAccount.name. [cmd] */
  descriptiveName: string;
  currencyCode: "USD";
  /** IANA time zone, display only (sim clock is account-local). Cannot be changed after creation (real rule). */
  timeZone: string;
  status: "ENABLED" | "SUSPENDED" | "CANCELED" | "CLOSED";
  /** True when the account was created through the guided Smart-mode-style flow; we always run Expert mode. */
  expertMode: true;
  /** Auto-tagging (gclid). Default ON. [cmd] Admin > Account settings. */
  autoTaggingEnabled: boolean;
  trackingTemplate: string | null;
  finalUrlSuffix: string | null;
  /** Account-level settings shown in Admin > Account settings. */
  settings: GoogleAccountSettings;
  billing: GoogleBilling;
  access: GoogleAccountAccess;
  /** Advertiser verification program. [delivery] may request it after N days of spend; [cmd] completes it. */
  advertiserVerification: {
    status: "NOT_STARTED" | "PENDING_USER_ACTION" | "UNDER_REVIEW" | "VERIFIED" | "FAILED";
    /** Deadline before ads are paused (30 days after the request). */
    dueAt: ISODateTime | null;
    verifiedName: string | null;
  };
  /** Financial Services Verification (required to advertise financial services in most countries).
   * Optional: absent = never started. [cmd] submits; the Google tick resolves it at resolvesAt. */
  financialServicesVerification?: {
    status: "UNDER_REVIEW" | "VERIFIED";
    submittedAt: ISODateTime;
    resolvesAt: ISODateTime;
    legalName: string;
    countries: string[];
  };
  /** Google tag installed on the brand website (simulated). */
  googleTag: GoogleTagSetup;
  /** Account default conversion goals (Goals > Summary). [cmd] */
  conversionGoals: GoogleCustomerConversionGoal[];
  /** Account-level negative keywords live in a shared set of type ACCOUNT_LEVEL_NEGATIVE_KEYWORDS; id here. [cmd] */
  accountNegativeKeywordSetId: GoogleId | null;
  /** Account-level placement exclusions shared set (content suitability). */
  accountPlacementExclusionSetId: GoogleId | null;
  /** Content suitability: inventory type for Video/DG/Display (Tools > Content suitability). */
  contentSuitability: {
    inventoryType: "EXPANDED" | "STANDARD" | "LIMITED";
    excludedContentLabels: Array<"DL_G" | "DL_PG" | "DL_T" | "DL_MA" | "LIVE_STREAMING_VIDEO" | "EMBEDDED_VIDEO" | "NOT_YET_RATED">;
    excludedContentTypes: Array<"GAMES" | "PARKED_DOMAINS" | "LIVE_STREAMING">;
  };
  /** Linked accounts (Tools > Data manager / Linked accounts). */
  links: {
    merchantCenterIds: string[];
    ga4PropertyIds: string[];
    youtubeChannelIds: string[];
    appIds: string[];
    businessProfileId: string | null;
  };
  /** Auto-apply recommendations opted in (Recommendations > Auto-apply). [cmd] */
  autoApplyRecommendationTypes: GoogleRecommendationType[];
  /** [delivery] Optimization score 0..1 at account level, recomputed daily. null = not shown (no eligible campaigns). */
  optimizationScore: number | null;
  /** [delivery] Notifications-bell items specific to Google (also mirrored to ctx.notify). */
  alerts: GoogleAccountAlert[];
  /** First-run state: real Google Ads walks new accounts through a guided first campaign. */
  onboarding: { completed: boolean; skippedGuidedFlow: boolean };
  createdAt: ISODateTime;
}

export interface GoogleAccountSettings {
  /** Default for new campaigns' location option. */
  defaultLocationTargetType: "PRESENCE_OR_INTEREST" | "PRESENCE";
  /** "Call reporting" for call assets (Google forwarding numbers). */
  callReportingEnabled: boolean;
  /** Customer data terms accepted (required for Customer Match & enhanced conversions). */
  customerDataTermsAccepted: boolean;
  /** Customer Match eligibility (policy compliant + good payment history + 90 days + $50k lifetime spend, sim may relax). [derived by delivery] */
  customerMatchEligible: boolean;
  /** Enhanced conversions for leads / web account setting. */
  enhancedConversions: { web: boolean; leads: boolean; method: "GOOGLE_TAG" | "GTM" | "API" | null };
  /** Consent mode status of the tag (EEA/UK traffic). */
  consentMode: { status: "NOT_SET_UP" | "BASIC" | "ADVANCED"; /** share of EEA users granting ad_storage */ consentRate: number };
  /** Allow Google to use data-driven attribution for new website conversion actions (default). */
  defaultAttributionModel: "DATA_DRIVEN" | "LAST_CLICK";
  /** Account-level brand guidelines defaults (business name/logo) used by PMax and Demand Gen. */
  brand: { businessName: string | null; logoAssetId: GoogleId | null };
  /** Ad suggestions (auto-created ad variations), now rarely used; default off in sim. */
  adSuggestionsEnabled: boolean;
  /** Account-level automatically created assets setting ("Dynamic image assets", "Dynamic sitelinks", ...). */
  automatedAssets: {
    dynamicSitelinks: boolean;
    dynamicCallouts: boolean;
    dynamicStructuredSnippets: boolean;
    dynamicImages: boolean;
    businessLogoAndName: boolean;
  };
}

export interface GoogleTagSetup {
  /** e.g. "AW-17012345678". */
  tagId: string;
  /** Simulated "Google tag detected" on the brand site. [cmd] google.tag.install sets true. */
  installed: boolean;
  installedAt: ISODateTime | null;
  /** Share of site pages the tag covers 0..1 (IMPROVE_GOOGLE_TAG_COVERAGE recommendation). */
  coverage: number;
  /** [delivery] last time a hit was seen. */
  lastHitAt: ISODateTime | null;
}

export interface GoogleBilling {
  /** Payments profile shown in Billing > Settings. */
  paymentsProfileName: string;
  paymentsProfileId: string; // "1234-5678-9012"
  paymentsAccountId: string; // "1234-5678-9012-3456"
  /** Automatic payments (pay after ads run, charged at threshold or monthly) or Manual payments (prepay). */
  setup: "AUTOMATIC" | "MANUAL" | "MONTHLY_INVOICING";
  paymentMethod: { kind: "CARD" | "BANK_ACCOUNT" | "PAPER_MONEY"; label: string; last4: string } | null;
  /** Automatic payments: payment threshold in currency. New accounts start at $50 and rise with good history. [delivery] raises it. */
  paymentThreshold: number;
  /** [delivery] Unbilled cost accrued since the last automatic charge. */
  unbilledCost: number;
  /** Billing documents & transactions (Billing > Transactions). [delivery] for charges, [cmd] for payments/credits. */
  transactions: GoogleBillingTransaction[];
  /** Promotional credit (e.g. "Spend $500, get $500"), paper money only. */
  promotions: Array<{ id: string; title: string; requiredSpend: number; credit: number; spendProgress: number; status: "IN_PROGRESS" | "EARNED" | "EXPIRED"; expiresAt: ISODate }>;
  /** Billing problem shown as a red banner ("Your payment was declined"). [delivery] sets from chaos billing_hold / zero balance. */
  issue: null | { kind: "PAYMENT_DECLINED" | "PAYMENT_METHOD_MISSING" | "PREPAY_BALANCE_DEPLETED" | "VERIFICATION_REQUIRED"; since: ISODateTime };
}

export interface GoogleBillingTransaction {
  id: string;
  at: ISODateTime;
  kind: "AUTOMATIC_PAYMENT" | "MANUAL_PAYMENT" | "COST" | "PROMOTION_CREDIT" | "ADJUSTMENT" | "REFUND" | "FAILED_PAYMENT";
  description: string; // "Automatic payment: Visa •••• 4242", "Google Ads 1234567890: Nov 1 - 30"
  /** Positive = cost/charge to the advertiser, negative = credit/payment. */
  amount: number;
  /** Running balance after this item, as shown on Billing > Transactions. */
  balanceAfter: number;
  documentId: string | null; // receipt / invoice id
}

export interface GoogleAccountAccess {
  users: Array<{
    email: string;
    name: string;
    accessLevel: "ADMIN" | "STANDARD" | "READ_ONLY" | "EMAIL_ONLY" | "BILLING";
    status: "ACTIVE" | "PENDING_INVITE";
    invitedAt: ISODateTime;
    /** The simulated learner is always "you". */
    isYou: boolean;
  }>;
  /** Manager (MCC) links, display only. */
  managers: Array<{ customerId: string; name: string; status: "ACTIVE" | "PENDING" }>;
  /** Admin > Security: 2-step verification required for all users. */
  require2sv: boolean;
}

export interface GoogleAccountAlert {
  id: string;
  at: ISODateTime;
  severity: "INFO" | "WARNING" | "CRITICAL";
  /** e.g. "AD_DISAPPROVED", "BUDGET_LIMITED", "PAYMENT_DECLINED", "CONVERSION_TRACKING_INACTIVE", "MERCHANT_CENTER_ISSUE". */
  kind: string;
  title: string;
  body: string;
  ref?: { kind: string; id: string };
  dismissed: boolean;
}

/** Account-default goal row (Goals > Summary). category x origin, e.g. Purchases (Website). */
export interface GoogleCustomerConversionGoal {
  category: GoogleConversionCategory;
  origin: GoogleConversionOrigin;
  /** "Account-default goal" (used for bidding by campaigns that use account defaults). */
  biddable: boolean;
}

// ---------------------------------------------------------------------------------------------
// Budgets & bidding
// ---------------------------------------------------------------------------------------------

export interface GoogleBudget {
  id: GoogleId;
  customerId: string;
  /** Required for shared budgets; implicit budgets are named after the campaign ("Budget for <campaign>" in API). */
  name: string;
  status: RemovableStatus;
  /**
   * DAILY: "Average daily budget" (can spend up to 2x on a day, at most 30.4x in a calendar month).
   * CUSTOM_PERIOD: "Campaign total budget" for a fixed run (3–90 days) on Search, Shopping, PMax, Demand Gen, Video.
   */
  period: "DAILY" | "CUSTOM_PERIOD";
  /** Daily amount (period DAILY). */
  amount: number | null;
  /** Total amount (period CUSTOM_PERIOD). */
  totalAmount: number | null;
  /** Shared budget (Tools > Shared library > Shared budgets) usable by multiple campaigns. */
  explicitlyShared: boolean;
  /** Only "STANDARD" since accelerated delivery was removed for Search/Shopping (kept for API parity). */
  deliveryMethod: "STANDARD" | "ACCELERATED";
  /** [delivery] budget pacing outputs (read by the UI budget column and "Limited by budget" bubble). */
  serving: {
    /** Spend for the current account-local date across all campaigns using this budget. */
    spentToday: number;
    /** Spend in the current calendar month. */
    spentThisMonth: number;
    /** Lifetime spend against a total budget. */
    spentTotal: number;
    /** True when the budget limited delivery on the most recent full day. */
    limited: boolean;
    /** Recommended daily amount shown in the "Limited by budget" popover / CAMPAIGN_BUDGET recommendation. */
    recommendedAmount: number | null;
    /** Estimated extra weekly conversions/clicks at the recommended amount. */
    recommendedImpact: { clicks: number; conversions: number; cost: number } | null;
  };
  createdAt: ISODateTime;
}

/** Smart Bidding seasonality adjustment or data exclusion (customer-level resource with CAMPAIGN or CHANNEL scope). */
export interface GoogleBiddingAdjustment {
  id: GoogleId;
  customerId: string;
  kind: "SEASONALITY_ADJUSTMENT" | "DATA_EXCLUSION";
  /** Unique per kind among non-removed items. */
  name: string;
  description: string;
  /** API SeasonalityEventStatus: ENABLED | REMOVED. The UI derives Upcoming / Active / Ended from the dates. */
  status: RemovableStatus;
  /** CAMPAIGN: the listed campaigns. CHANNEL: every campaign of the listed types (incl. ones created later). */
  scope: "CAMPAIGN" | "CHANNEL";
  campaignIds: GoogleId[];
  channelTypes: GoogleCampaignType[];
  /** Empty = all devices. */
  devices: Device[];
  /** Account time, hour precision ("2026-12-04T00:00:00.000Z"). */
  start: ISODateTime;
  end: ISODateTime;
  /** Seasonality adjustments only: expected conversion rate multiplier, 0.1-10 (1.5 = +50%). null for exclusions. */
  conversionRateModifier: number | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type GoogleBidStrategyType =
  | "MAXIMIZE_CONVERSIONS" // optional targetCpa ("Set a target cost per action")
  | "MAXIMIZE_CONVERSION_VALUE" // optional targetRoas ("Set a target return on ad spend")
  | "TARGET_CPA" // legacy standalone / portfolio form; UI shows "Target CPA"
  | "TARGET_ROAS" // legacy standalone / portfolio form; Standard Shopping still offers it directly
  | "TARGET_IMPRESSION_SHARE"
  | "MAXIMIZE_CLICKS" // API TARGET_SPEND
  | "MANUAL_CPC"
  | "MANUAL_CPM"
  | "MANUAL_CPV" // legacy video
  | "TARGET_CPM"
  | "TARGET_CPV"
  | "TARGET_CPC" // Demand Gen "Target CPC"
  | "COMMISSION"; // hotel only; not offered in sim UI

export type TargetImpressionShareLocation = "ANYWHERE_ON_PAGE" | "TOP_OF_PAGE" | "ABSOLUTE_TOP_OF_PAGE";

/** Bid strategy settings, either standard (on the campaign) or portfolio. */
export interface GoogleBidStrategySettings {
  type: GoogleBidStrategyType;
  /** Maximize conversions / Target CPA target. */
  targetCpa: number | null;
  /** Maximize conversion value / Target ROAS target as a ratio (4.0 = 400%). */
  targetRoas: number | null;
  /** Target impression share settings. */
  targetImpressionShare: { location: TargetImpressionShareLocation; fraction: number; maxCpcBidLimit: number | null } | null;
  /** Maximize clicks optional "Maximum CPC bid limit". Also portfolio tCPA/tROAS bid limits. */
  maxCpcBidLimit: number | null;
  /** Portfolio tCPA/tROAS only ("Bid limits"). */
  minCpcBidLimit: number | null;
  /** Manual CPC: Enhanced CPC was removed for Search/Display (Mar 2025); always false, kept so old payloads fail clearly. */
  enhancedCpcEnabled: false;
  /** Target CPM / CPV / CPC amounts (Video, Demand Gen). */
  targetCpm: number | null;
  targetCpv: number | null;
  targetCpc: number | null;
  /** PMax/Shopping "Smart Bidding Exploration" tROAS tolerance (beta); null when off. */
  exploration: { enabled: boolean; roasTolerancePercent: number } | null;
}

/** Bidding on a campaign: either a standard strategy, or a link to a portfolio strategy. */
export interface GoogleCampaignBidding extends GoogleBidStrategySettings {
  /** When set, the portfolio strategy's settings win and the other fields mirror it. */
  portfolioId: GoogleId | null;
  /** Search campaigns: "What do you want to focus on?" step result (Conversions / Conversion value / Clicks / Impression share). */
  focus: "CONVERSIONS" | "CONVERSION_VALUE" | "CLICKS" | "IMPRESSION_SHARE" | "VIEWS" | "REACH" | "INSTALLS" | "IN_APP_ACTIONS" | null;
  /** Video & app: bid per view / install etc. App campaigns: "Target cost per install". */
  appBiddingFocus: "INSTALLS" | "IN_APP_ACTIONS" | "IN_APP_ACTION_VALUE" | "PRE_REGISTRATION" | null;
}

export interface GooglePortfolioBidStrategy {
  id: GoogleId;
  customerId: string;
  name: string;
  status: RemovableStatus;
  settings: GoogleBidStrategySettings;
  /** [derived] campaigns using it — compute from campaigns, never store. */
  createdAt: ISODateTime;
  /** [delivery] learning / limited status for the portfolio. */
  serving: GoogleBidStrategyServing;
}

/** Bid strategy status as shown in the "Bid strategy type" column ("Learning", "Limited", ...). [delivery] */
export interface GoogleBidStrategyServing {
  status: GoogleBidStrategySystemStatus;
  /** Reasons shown in the hover bubble (e.g. "Learning: composition change", "Limited by inventory"). */
  reasons: GoogleBidStrategyStatusReason[];
  /** When the current learning period started / ends (never more than ~7 days after the trigger). */
  learningStartedAt: ISODateTime | null;
  learningEndsAt: ISODateTime | null;
}

export type GoogleBidStrategySystemStatus =
  | "ENABLED" // shown as "Eligible" / "Active"
  | "LEARNING_NEW"
  | "LEARNING_SETTING_CHANGE"
  | "LEARNING_BUDGET_CHANGE"
  | "LEARNING_COMPOSITION_CHANGE"
  | "LEARNING_CONVERSION_TYPE_CHANGE"
  | "LEARNING_CONVERSION_SETTING_CHANGE"
  | "LIMITED_BY_CPC_BID_CEILING"
  | "LIMITED_BY_CPC_BID_FLOOR"
  | "LIMITED_BY_DATA"
  | "LIMITED_BY_BUDGET"
  | "LIMITED_BY_LOW_PRIORITY_SPEND"
  | "LIMITED_BY_LOW_QUALITY"
  | "LIMITED_BY_INVENTORY"
  | "MISCONFIGURED_ZERO_ELIGIBILITY"
  | "MISCONFIGURED_CONVERSION_TYPES"
  | "MISCONFIGURED_CONVERSION_SETTINGS"
  | "MISCONFIGURED_SHARED_BUDGET"
  | "MISCONFIGURED_STRATEGY_TYPE"
  | "PAUSED"
  | "UNAVAILABLE"
  | "MULTIPLE_LEARNING"
  | "MULTIPLE_LIMITED"
  | "MULTIPLE_MISCONFIGURED"
  | "MULTIPLE";

export type GoogleBidStrategyStatusReason = GoogleBidStrategySystemStatus;

// ---------------------------------------------------------------------------------------------
// Campaign
// ---------------------------------------------------------------------------------------------

export interface GoogleCampaign {
  id: GoogleId;
  customerId: string;
  name: string;
  /** User status. [cmd] */
  status: EntityStatus;
  type: GoogleCampaignType;
  subtype: GoogleCampaignSubtype;
  objective: GoogleObjective;
  /** Draft campaigns from an unfinished creation flow ("Campaign draft"). Not served. [cmd] */
  isDraft: boolean;
  budgetId: GoogleId;
  bidding: GoogleCampaignBidding;
  /** Conversion goals used for bidding/reporting in "Conversions" column. [cmd] */
  conversionGoals: GoogleCampaignConversionGoals;
  startDate: ISODate;
  /** null = "None" (runs indefinitely). Required for total budgets. */
  endDate: ISODate | null;
  /** Search & Display networks. */
  networkSettings: {
    targetGoogleSearch: boolean;
    targetSearchNetwork: boolean; // "Include Google search partners"
    targetContentNetwork: boolean; // Search campaigns: "Include Google Display Network" (Display Expansion); Demand Gen: campaign-level Display (false overrides ad groups; locked to true from the week of Dec 1, 2026)
    targetYouTube: boolean;
  };
  /** Location options (Campaign settings > Locations > Location options). */
  geoTargetTypeSetting: {
    positiveGeoTargetType: "PRESENCE_OR_INTEREST" | "PRESENCE";
    negativeGeoTargetType: "PRESENCE";
  };
  /** Ad rotation lives at the ad group level in Google Ads; this is the campaign default. */
  adRotation: "OPTIMIZE" | "ROTATE_FOREVER";
  trackingTemplate: string | null;
  finalUrlSuffix: string | null;
  customParameters: Array<{ key: string; value: string }>;
  /** Frequency caps (Display, Video, Demand Gen). */
  frequencyCaps: Array<{ events: number; eventType: "IMPRESSION" | "VIDEO_VIEW"; timeUnit: "DAY" | "WEEK" | "MONTH"; level: "CAMPAIGN" | "AD_GROUP" | "AD" }>;
  /** Inventory type override for Video/Display/DG ("Content suitability"). null = account default. */
  inventoryType: "EXPANDED" | "STANDARD" | "LIMITED" | null;
  /** Shared sets attached (negative keyword lists, placement exclusion lists, PMax brand exclusion lists). [cmd] */
  sharedSetIds: GoogleId[];
  labelIds: GoogleId[];
  /** Campaign URL options / "Page feeds" used by AI Max, DSA and PMax URL rules. */
  pageFeedAssetSetIds: GoogleId[];
  /** Data exclusions / seasonality adjustments (Tools > Bid strategies > Advanced controls). */
  seasonalityAdjustments: Array<{ id: GoogleId; name: string; start: ISODateTime; end: ISODateTime; conversionRateModifier: number }>;
  /** Type-specific settings (exactly the one matching `type` is non-null). */
  search: GoogleSearchSettings | null;
  performanceMax: GooglePerformanceMaxSettings | null;
  demandGen: GoogleDemandGenSettings | null;
  shopping: GoogleShoppingSettings | null;
  video: GoogleVideoSettings | null;
  display: GoogleDisplaySettings | null;
  app: GoogleAppSettings | null;
  /** Local Services (pay per lead) settings; absent or null for other types. Optional so older states stay valid. */
  localServices?: GoogleLocalServicesSettings | null;
  /** Experiment linkage (trial campaigns are full campaigns with experimentId set). */
  experiment: { experimentId: GoogleId; role: "BASE" | "TRIAL" } | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** [delivery] serving state. */
  serving: GoogleCampaignServing;
}

export interface GoogleCampaignConversionGoals {
  /** true = "Use account-default goals". */
  useAccountDefault: boolean;
  /** Campaign-specific goals when !useAccountDefault (category x origin). */
  goals: Array<{ category: GoogleConversionCategory; origin: GoogleConversionOrigin; biddable: boolean }>;
  /** Or a single custom goal. */
  customGoalId: GoogleId | null;
  /** Customer acquisition goal (PMax / Search / Shopping): "Bid higher for new customers" etc. */
  customerAcquisition: {
    mode: "BID_EQUALLY" | "BID_HIGHER_FOR_NEW_CUSTOMERS" | "ONLY_BID_FOR_NEW_CUSTOMERS";
    /** Extra conversion value credited per new customer (BID_HIGHER). */
    newCustomerValue: number | null;
    /** How new customers are identified. */
    identification: "CUSTOMER_LISTS" | "GOOGLE_TAG" | "CUSTOMER_LISTS_AND_TAG" | "AUTO_DETECT";
  } | null;
}

export interface GoogleSearchSettings {
  /** AI Max for Search campaigns ("one-click" optimisation layer). */
  aiMax: {
    enabled: boolean;
    /** Campaign-level "Text customization" (formerly automatically created assets). */
    textCustomization: boolean;
    /** Campaign-level "Final URL expansion" (requires textCustomization). */
    finalUrlExpansion: boolean;
    /** Campaign-level URL exclusions (requires finalUrlExpansion). Full URLs or "URL contains" rules. */
    urlExclusions: Array<{ kind: "URL_EQUALS" | "URL_CONTAINS"; value: string }>;
    /** Text guidelines: term exclusions and messaging restrictions applied to generated text. */
    textGuidelines: { termExclusions: string[]; messagingRestrictions: string[] };
    /** Campaign-level brand inclusions/exclusions (shared sets of type BRAND_LIST). */
    brandInclusionSetIds: GoogleId[];
    brandExclusionSetIds: GoogleId[];
  };
  /** Dynamic Search Ads settings (domain-based targeting) — legacy, Google steers to AI Max. */
  dynamicSearchAds: { domainName: string; languageCode: string; useSuppliedUrlsOnly: boolean } | null;
  /** Broad match setting at campaign level ("Use broad match for all keywords"). */
  broadMatchForAllKeywords: boolean;
}

export interface GooglePerformanceMaxSettings {
  /** Merchant Center link for retail PMax (feed-based). null = no feed. */
  merchant: { merchantId: string; feedLabel: string | null; /** listing groups narrow products per asset group */ enableLocal: boolean } | null;
  /** Final URL expansion (on by default for PMax). Off = traffic goes only to provided Final URLs. */
  finalUrlExpansion: boolean;
  urlExclusions: Array<{ kind: "URL_EQUALS" | "URL_CONTAINS"; value: string }>;
  /** URL inclusion rules (page feed / "URL contains") when expansion is on. */
  urlInclusions: Array<{ kind: "URL_EQUALS" | "URL_CONTAINS"; value: string }>;
  /** Asset optimization ("Text customization", "Video enhancements", "Image enhancements", "Landing page images"). */
  assetAutomation: {
    textCustomization: boolean;
    imageEnhancement: boolean;
    videoEnhancement: boolean;
    landingPageImages: boolean;
    autoGeneratedVideos: boolean;
  };
  /** Brand guidelines (campaign-level business name, logos, colours, fonts). */
  brandGuidelines: { enabled: boolean; businessNameAssetId: GoogleId | null; logoAssetIds: GoogleId[]; mainColor: string | null; accentColor: string | null; font: string | null };
  /** Brand exclusions (shared sets of type BRAND_LIST) — Search & Shopping inventory only. */
  brandExclusionSetIds: GoogleId[];
  /** Campaign-level negative keywords are campaignCriteria with negative=true (max 10,000). */
  /** Device targeting (now available in PMax). Empty = all devices. */
  devices: Device[];
  /** Demographic controls: age targeting (GA) and gender (beta). Empty = all. */
  ageRanges: GoogleAgeRange[];
  genders: GoogleGender[];
  /** "Optimize for": PMax goals for store visits / leads etc. are expressed via conversionGoals. */
  /** Show ads on Search partners/third-party inventory ("Search partner network" setting). */
  searchPartners: boolean;
  /** Feed-only PMax (no creative assets) is allowed when merchant != null. */
  feedOnly: boolean;
}

export interface GoogleDemandGenSettings {
  /** Product feed link (Demand Gen product ads). */
  merchant: { merchantId: string; feedLabel: string | null } | null;
  /** Locations/languages may be set per ad group in Demand Gen ("ad group-level targeting"). */
  adGroupLevelTargeting: boolean;
}

export interface GoogleShoppingSettings {
  merchantId: string;
  feedLabel: string | null;
  /** Campaign priority: 0 Low (default), 1 Medium, 2 High. */
  campaignPriority: 0 | 1 | 2;
  /** Local inventory ads. */
  enableLocal: boolean;
  /** Inventory filter (Campaign settings > Inventory filter). */
  inventoryFilter: Array<{ dimension: GoogleListingDimensionKind; value: string }>;
}

export interface GoogleVideoSettings {
  /** YouTube channel linked for video ads. */
  youtubeChannelId: string | null;
  /** Ad formats allowed for Video reach (efficient reach) / views. */
  adFormats: Array<"SKIPPABLE_IN_STREAM" | "NON_SKIPPABLE_IN_STREAM" | "BUMPER" | "IN_FEED" | "SHORTS">;
  /** Target frequency settings (VIDEO_REACH_TARGET_FREQUENCY). */
  targetFrequency: { count: number; timeUnit: "WEEK" } | null;
  /** Networks: YouTube videos / YouTube search results / Google video partners. */
  networks: { youtubeVideos: boolean; youtubeSearch: boolean; videoPartners: boolean };
}

/** Local Services campaign (pay per lead on Search and Maps; keywordless; business info from the Business Profile). */
export interface GoogleLocalServicesSettings {
  /** Service category from the brand (e.g. "Plumbing", "House cleaning"). */
  category: string;
  /** Job types the business wants leads for (empty = every job type in the category). */
  jobTypes: string[];
  /** Lead types: phone calls are always on; messages and bookings can be turned off. */
  messageLeads: boolean;
  bookingLeads: boolean;
  /** Business Profile the campaign syncs name, address and hours from (one-way). */
  businessProfileId: string;
}

/** One Local Services lead (Leads inbox). Bounded per account (spec LOCAL_SERVICES_LIMITS.leadInbox). [delivery] writes, [cmd] updates status. */
export interface GoogleLocalServicesLead {
  id: GoogleId;
  customerId: string;
  campaignId: GoogleId;
  at: ISODateTime;
  type: "PHONE_CALL" | "MESSAGE" | "BOOKING";
  jobType: string;
  /** Charged leads count as Conversions; leads Google filtered as invalid (spam, out of area, repeat) aren't charged. */
  charged: boolean;
  /** Amount charged in account currency (0 when not charged). */
  cost: number;
  /** Advertiser-set status in the Leads inbox. */
  status: "NEW" | "ACTIVE" | "BOOKED" | "COMPLETED" | "ARCHIVED";
}

export interface GoogleDisplaySettings {
  /** Display campaigns are moving into Demand Gen. Google lists "new Display campaigns only in Demand Gen" as "Coming later" with no date (spec CAMPAIGN_TYPES.DISPLAY). */
  migrationNotice: boolean;
  /** "Optimized targeting" is per ad group; this is the default. */
  optimizedTargetingDefault: boolean;
}

export interface GoogleAppSettings {
  appId: string; // "com.example.app" or "id123456789"
  appStore: "GOOGLE_PLAY" | "APPLE_APP_STORE";
  /** In-app action conversion actions optimised for (APP_ENGAGEMENT / IN_APP_ACTIONS). */
  selectedConversionActionIds: GoogleId[];
}

/** Derived + delivery serving info for a campaign (Status column, bubble, Bid strategy type column). */
export interface GoogleCampaignServing {
  /** [delivery] True on days where the budget capped delivery. */
  limitedByBudget: boolean;
  /** [delivery] Bid strategy status (Learning, Limited, Misconfigured). */
  bidStrategy: GoogleBidStrategyServing;
  /** [delivery] Search lost IS (budget) yesterday 0..1, for the bubble. */
  searchLostIsBudget: number | null;
  /** [delivery] last hour the campaign served an impression. */
  lastServedAt: ISODateTime | null;
  /** [delivery] campaign-level optimization score 0..1 (null = not applicable). */
  optimizationScore: number | null;
  /** [delivery] reasons the campaign isn't serving beyond config (e.g. MERCHANT_CENTER_SUSPENDED, ACCOUNT_UNSETTLED). */
  blockers: GoogleServingBlocker[];
  /** [delivery] First full day of serving — used by learning and "Recently created" hints. */
  firstServedDate: ISODate | null;
}

export type GoogleServingBlocker =
  | "ACCOUNT_SUSPENDED"
  | "ACCOUNT_BILLING_ISSUE"
  | "ACCOUNT_OUT_OF_FUNDS"
  | "ACCOUNT_SPENDING_LIMIT_REACHED"
  | "ADVERTISER_VERIFICATION_OVERDUE"
  | "MERCHANT_CENTER_NOT_LINKED"
  | "MERCHANT_CENTER_SUSPENDED"
  | "NO_APPROVED_PRODUCTS"
  | "NO_CONVERSION_TRACKING"
  | "TOTAL_BUDGET_EXHAUSTED"
  | "MONTHLY_LIMIT_REACHED"
  | "OUTSIDE_AD_SCHEDULE"
  | "CHAOS_INCIDENT";

/** Campaign primary status (API CampaignPrimaryStatus), computed by model.ts campaignPrimaryStatus(). [derived] */
export type GoogleCampaignPrimaryStatus =
  | "ELIGIBLE"
  | "PAUSED"
  | "REMOVED"
  | "ENDED"
  | "PENDING"
  | "MISCONFIGURED"
  | "LIMITED"
  | "LEARNING"
  | "NOT_ELIGIBLE";

/** API CampaignPrimaryStatusReason (subset that the sim produces) — see spec/statuses.ts for display strings. */
export type GoogleCampaignPrimaryStatusReason =
  | "CAMPAIGN_REMOVED"
  | "CAMPAIGN_PAUSED"
  | "CAMPAIGN_PENDING"
  | "CAMPAIGN_ENDED"
  | "CAMPAIGN_DRAFT"
  | "BIDDING_STRATEGY_MISCONFIGURED"
  | "BIDDING_STRATEGY_LIMITED"
  | "BIDDING_STRATEGY_LEARNING"
  | "BIDDING_STRATEGY_CONSTRAINED"
  | "BUDGET_CONSTRAINED"
  | "BUDGET_MISCONFIGURED"
  | "SEARCH_VOLUME_LIMITED"
  | "AD_GROUPS_PAUSED"
  | "NO_AD_GROUPS"
  | "KEYWORDS_PAUSED"
  | "NO_KEYWORDS"
  | "AD_GROUP_ADS_PAUSED"
  | "NO_AD_GROUP_ADS"
  | "HAS_ADS_LIMITED_BY_POLICY"
  | "HAS_ADS_DISAPPROVED"
  | "MOST_ADS_UNDER_REVIEW"
  | "MISSING_LEAD_FORM_EXTENSION"
  | "MISSING_CALL_EXTENSION"
  | "LEAD_FORM_EXTENSION_UNDER_REVIEW"
  | "LEAD_FORM_EXTENSION_DISAPPROVED"
  | "CALL_EXTENSION_UNDER_REVIEW"
  | "CALL_EXTENSION_DISAPPROVED"
  | "NO_MOBILE_APPLICATION_AD_GROUP_CRITERIA"
  | "CAMPAIGN_GROUP_PAUSED"
  | "CAMPAIGN_GROUP_ALL_GROUP_BUDGETS_ENDED"
  | "APP_NOT_RELEASED"
  | "APP_PARTIALLY_RELEASED"
  | "HAS_ASSET_GROUPS_DISAPPROVED"
  | "HAS_ASSET_GROUPS_LIMITED_BY_POLICY"
  | "MOST_ASSET_GROUPS_UNDER_REVIEW"
  | "NO_ASSET_GROUPS"
  | "ASSET_GROUPS_PAUSED"
  | "MISSING_LOCATION_TARGETING"
  // Sim-only, rendered with real-looking copy:
  | "ACCOUNT_BILLING_ISSUE"
  | "ADVERTISER_VERIFICATION_OVERDUE"
  | "MERCHANT_CENTER_ISSUE";

// ---------------------------------------------------------------------------------------------
// Ad group
// ---------------------------------------------------------------------------------------------

export type GoogleAdGroupType =
  | "SEARCH_STANDARD"
  | "SEARCH_DYNAMIC_ADS"
  | "DISPLAY_STANDARD"
  | "SHOPPING_PRODUCT_ADS"
  | "VIDEO_RESPONSIVE" // Get views / multi-format
  | "VIDEO_EFFICIENT_REACH"
  | "VIDEO_NON_SKIPPABLE_IN_STREAM"
  | "VIDEO_BUMPER"
  | "VIDEO_TRUE_VIEW_IN_STREAM"
  | "DEMAND_GEN"
  | "APP";

export interface GoogleAdGroup {
  id: GoogleId;
  customerId: string;
  campaignId: GoogleId;
  name: string;
  status: EntityStatus;
  type: GoogleAdGroupType;
  /** "Default max. CPC" (Manual CPC, also Shopping). */
  cpcBid: number | null;
  /** Manual CPM / Target CPM / Target CPV ad-group-level amounts. */
  cpmBid: number | null;
  cpvBid: number | null;
  /** Ad-group-level target overrides (Smart Bidding). */
  targetCpa: number | null;
  targetRoas: number | null;
  adRotation: "OPTIMIZE" | "ROTATE_FOREVER";
  trackingTemplate: string | null;
  finalUrlSuffix: string | null;
  /** Audience segments setting: Targeting (restrict reach) vs Observation (bid only, reporting). */
  audienceTargetingMode: "OBSERVATION" | "TARGETING";
  /** Display / Demand Gen "Optimized targeting". */
  optimizedTargeting: boolean;
  /** Search ad group AI Max controls (only meaningful when campaign.search.aiMax.enabled). */
  aiMax: {
    /** Ad group "Search term matching" (on by default with AI Max). */
    searchTermMatching: boolean;
    /** Ad-group-level brand inclusions (shared sets of type BRAND_LIST). */
    brandInclusionSetIds: GoogleId[];
    /** Locations of interest (geo intent), criterion ids from spec/targeting GEO_TARGETS. */
    locationsOfInterest: number[];
    /** URL inclusions (pages not captured by Final URL expansion). */
    urlInclusions: Array<{ kind: "URL_EQUALS" | "URL_CONTAINS"; value: string }>;
  } | null;
  /** Demand Gen ad group settings. */
  demandGen: {
    channelControls: {
      strategy: "ALL_CHANNELS" | "ALL_OWNED_AND_OPERATED_CHANNELS" | "SELECTED_CHANNELS";
      selected: { youtubeInStream: boolean; youtubeInFeed: boolean; youtubeShorts: boolean; discover: boolean; gmail: boolean; display: boolean; maps: boolean };
    };
    /** Ad-group-level locations & languages (geo target constant ids / language ids). Empty = inherit campaign. */
    locations: number[];
    languages: number[];
  } | null;
  /** Bid adjustments (Search/Display): device modifiers live in criteria too; this holds the ad group copy. */
  labelIds: GoogleId[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** [delivery] */
  serving: { lastServedAt: ISODateTime | null };
}

// ---------------------------------------------------------------------------------------------
// Policy (shared by ads, assets, keywords, asset groups)
// ---------------------------------------------------------------------------------------------

export type GooglePolicyReviewStatus = "REVIEW_IN_PROGRESS" | "REVIEWED" | "UNDER_APPEAL" | "ELIGIBLE_MAY_SERVE";
export type GooglePolicyApprovalStatus = "APPROVED" | "APPROVED_LIMITED" | "AREA_OF_INTEREST_ONLY" | "DISAPPROVED" | "UNKNOWN";

export interface GooglePolicyTopicEntry {
  /** Policy topic id, e.g. "DESTINATION_NOT_WORKING", "TRADEMARKS_IN_AD_TEXT", "HEALTHCARE_AND_MEDICINES" (spec/policy.ts). */
  topic: string;
  type: "PROHIBITED" | "LIMITED" | "FULLY_LIMITED" | "DESCRIPTIVE" | "BROADENING" | "AREA_OF_INTEREST_ONLY";
  /** Offending text / url evidence. */
  evidences: string[];
  /** Which surfaces/locations it limits, display text. */
  constraints: string[];
}

export interface GooglePolicySummary {
  /** [both] commands set REVIEW_IN_PROGRESS on create/edit; delivery completes the review when reviewCompletesAt passes. */
  reviewStatus: GooglePolicyReviewStatus;
  approvalStatus: GooglePolicyApprovalStatus;
  topics: GooglePolicyTopicEntry[];
  /** When the pending review resolves (decided up-front by the policy library, applied by delivery). */
  reviewStartedAt: ISODateTime | null;
  reviewCompletesAt: ISODateTime | null;
  /** Precomputed outcome applied when the review completes (keeps it deterministic and hidden from the UI). */
  pendingOutcome: { approvalStatus: GooglePolicyApprovalStatus; topics: GooglePolicyTopicEntry[] } | null;
  /**
   * [cmd] Raw result of the shared policy library (src/policy reviewAd) for this review, kept for appeals
   * (submitAppeal/requestReview need it) and the Policy manager. UI must not reveal `falsePositive`.
   * Mapping: decision approved -> APPROVED, approved_limited -> APPROVED_LIMITED, rejected -> DISAPPROVED;
   * findings[].topic -> GooglePolicyTopicEntry.topic, triggers[].excerpt -> evidences.
   */
  review?: ReviewOutcome | null;
  /** Appeal (Policy manager > Appeal). */
  appeal: null | {
    reason: "DISPUTE_DECISION" | "MADE_CHANGES";
    submittedAt: ISODateTime;
    resolvesAt: ISODateTime;
    /** Pre-decided outcome, applied by delivery at resolvesAt. */
    outcome: "UPHELD" | "OVERTURNED";
    status: "IN_PROGRESS" | "UPHELD" | "OVERTURNED";
  };
}

// ---------------------------------------------------------------------------------------------
// Ads
// ---------------------------------------------------------------------------------------------

export type GoogleAdType =
  | "RESPONSIVE_SEARCH_AD"
  | "EXPANDED_TEXT_AD" // legacy, read-only (can't be created since June 2022)
  | "CALL_AD" // call-only ad: can't be created since Jan/Feb 2026, existing ones stop serving Feb 2027 (spec/ads.ts CALL_ADS)
  | "DYNAMIC_SEARCH_AD" // "Expanded dynamic search ad" (descriptions only)
  | "RESPONSIVE_DISPLAY_AD"
  | "SHOPPING_PRODUCT_AD"
  | "VIDEO_RESPONSIVE_AD"
  | "IN_STREAM_VIDEO_AD" // skippable in-stream
  | "NON_SKIPPABLE_VIDEO_AD"
  | "BUMPER_AD"
  | "IN_FEED_VIDEO_AD"
  | "DEMAND_GEN_MULTI_ASSET_AD" // single image ad
  | "DEMAND_GEN_CAROUSEL_AD"
  | "DEMAND_GEN_VIDEO_RESPONSIVE_AD"
  | "DEMAND_GEN_PRODUCT_AD"
  | "APP_AD"
  | "APP_ENGAGEMENT_AD"
  | "APP_PRE_REGISTRATION_AD";

export type RsaHeadlinePin = "HEADLINE_1" | "HEADLINE_2" | "HEADLINE_3";
export type RsaDescriptionPin = "DESCRIPTION_1" | "DESCRIPTION_2";

export interface AdTextAsset<P extends string = never> {
  text: string;
  pinnedField: P | null;
  /** Asset id in the library if the text is reused (Google stores RSA text as assets). */
  assetId?: GoogleId;
  /** [delivery] asset performance label in the ad's "View asset details". */
  performanceLabel?: GoogleAssetPerformanceLabel;
}

export type GoogleAssetPerformanceLabel = "PENDING" | "LEARNING" | "LOW" | "GOOD" | "BEST" | "UNRATED";
export type GoogleAdStrength = "PENDING" | "NO_ADS" | "INCOMPLETE" | "POOR" | "AVERAGE" | "GOOD" | "EXCELLENT" | "UNSPECIFIED";

export interface GoogleAdBase<T extends GoogleAdType> {
  id: GoogleId;
  customerId: string;
  campaignId: GoogleId;
  adGroupId: GoogleId;
  type: T;
  status: EntityStatus;
  /** Optional internal name (Display / Video / Demand Gen ads have "Ad name"). */
  name: string | null;
  finalUrls: string[];
  finalMobileUrls: string[];
  trackingTemplate: string | null;
  finalUrlSuffix: string | null;
  /** "Display URL" for text ads is derived from the final URL domain + paths. */
  policy: GooglePolicySummary;
  /** [cmd] computed on save via model/spec Ad Strength rules; [delivery] may move PENDING -> rating once reviewed. */
  adStrength: GoogleAdStrength;
  /** Ad Strength action items ("Add more headlines", "Include popular keywords", "Make headlines more unique", "Use fewer pins"). */
  adStrengthActionItems: string[];
  labelIds: GoogleId[];
  /** Edits to ads create a new ad in Google Ads (ads are immutable); the old id is removed. Tracks lineage. */
  replacedAdId: GoogleId | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface GoogleResponsiveSearchAd extends GoogleAdBase<"RESPONSIVE_SEARCH_AD"> {
  headlines: AdTextAsset<RsaHeadlinePin>[]; // 3–15, ≤30 chars
  descriptions: AdTextAsset<RsaDescriptionPin>[]; // 2–4, ≤90 chars
  path1: string | null; // ≤15
  path2: string | null; // ≤15, requires path1
  /** Automatically created / AI Max generated variants served in addition (shown with "Created by Google"). [delivery] */
  generatedHeadlines: string[];
  generatedDescriptions: string[];
}

export interface GoogleExpandedTextAd extends GoogleAdBase<"EXPANDED_TEXT_AD"> {
  headlinePart1: string;
  headlinePart2: string;
  headlinePart3: string | null;
  description: string;
  description2: string | null;
  path1: string | null;
  path2: string | null;
}

export interface GoogleDynamicSearchAd extends GoogleAdBase<"DYNAMIC_SEARCH_AD"> {
  description: string; // ≤90
  description2: string | null;
}

export interface GoogleResponsiveDisplayAd extends GoogleAdBase<"RESPONSIVE_DISPLAY_AD"> {
  marketingImageAssetIds: GoogleId[]; // landscape 1.91:1
  squareMarketingImageAssetIds: GoogleId[];
  portraitMarketingImageAssetIds: GoogleId[];
  logoImageAssetIds: GoogleId[];
  squareLogoImageAssetIds: GoogleId[];
  youtubeVideoAssetIds: GoogleId[];
  headlines: AdTextAsset[]; // 1–5, ≤30
  longHeadline: AdTextAsset; // ≤90
  descriptions: AdTextAsset[]; // 1–5, ≤90
  businessName: string; // ≤25
  callToActionText: string | null; // "Automated" when null
  mainColor: string | null;
  accentColor: string | null;
  allowFlexibleColor: boolean;
  formatSetting: "ALL_FORMATS" | "NON_NATIVE" | "NATIVE";
}

export type GoogleShoppingProductAd = GoogleAdBase<"SHOPPING_PRODUCT_AD">;

export interface GoogleVideoAdBase<T extends GoogleAdType> extends GoogleAdBase<T> {
  youtubeVideoAssetIds: GoogleId[];
  /** Companion banner (auto from channel when null). */
  companionBannerAssetId: GoogleId | null;
  callToAction: string | null; // ≤10 chars on video ads
  displayUrl: string | null;
}

export interface GoogleVideoResponsiveAd extends GoogleVideoAdBase<"VIDEO_RESPONSIVE_AD"> {
  headlines: AdTextAsset[]; // ≤30 (VIDEO_RESPONSIVE_AD_LIMITS in spec/ads.ts)
  longHeadlines: AdTextAsset[]; // ≤90
  descriptions: AdTextAsset[]; // ≤90
  callToActions: string[];
}
export type GoogleInStreamVideoAd = GoogleVideoAdBase<"IN_STREAM_VIDEO_AD">;
export type GoogleNonSkippableVideoAd = GoogleVideoAdBase<"NON_SKIPPABLE_VIDEO_AD">;
export type GoogleBumperAd = GoogleVideoAdBase<"BUMPER_AD">;
export interface GoogleInFeedVideoAd extends GoogleVideoAdBase<"IN_FEED_VIDEO_AD"> {
  headline: string; // ≤100
  description1: string; // ≤35
  description2: string | null;
  thumbnail: "DEFAULT" | "THUMBNAIL_1" | "THUMBNAIL_2" | "THUMBNAIL_3";
}

export interface GoogleDemandGenAdBase<T extends GoogleAdType> extends GoogleAdBase<T> {
  businessName: string; // ≤25
  logoImageAssetIds: GoogleId[];
  callToActionText: string | null; // null = "Automated"
  headlines: AdTextAsset[]; // up to 5, ≤40
  descriptions: AdTextAsset[]; // up to 5, ≤90
  breadcrumb1: string | null;
  breadcrumb2: string | null;
}
export interface GoogleDemandGenMultiAssetAd extends GoogleDemandGenAdBase<"DEMAND_GEN_MULTI_ASSET_AD"> {
  marketingImageAssetIds: GoogleId[];
  squareMarketingImageAssetIds: GoogleId[];
  portraitMarketingImageAssetIds: GoogleId[];
  tallPortraitMarketingImageAssetIds: GoogleId[]; // 9:16
}
export interface GoogleDemandGenCarouselAd extends GoogleAdBase<"DEMAND_GEN_CAROUSEL_AD"> {
  businessName: string;
  logoImageAssetId: GoogleId | null;
  headline: string; // ≤40
  description: string; // ≤90
  callToActionText: string | null;
  /** 2–10 cards. */
  cards: Array<{ headline: string; marketingImageAssetId: GoogleId | null; squareMarketingImageAssetId: GoogleId | null; portraitMarketingImageAssetId: GoogleId | null; finalUrl: string; callToActionText: string | null }>;
}
export interface GoogleDemandGenVideoResponsiveAd extends GoogleDemandGenAdBase<"DEMAND_GEN_VIDEO_RESPONSIVE_AD"> {
  youtubeVideoAssetIds: GoogleId[];
  longHeadlines: AdTextAsset[]; // ≤90
}
export type GoogleDemandGenProductAd = GoogleDemandGenAdBase<"DEMAND_GEN_PRODUCT_AD">;

export interface GoogleAppAd extends GoogleAdBase<"APP_AD" | "APP_ENGAGEMENT_AD" | "APP_PRE_REGISTRATION_AD"> {
  headlines: AdTextAsset[]; // up to 5, ≤30
  descriptions: AdTextAsset[]; // up to 5, ≤90
  imageAssetIds: GoogleId[];
  youtubeVideoAssetIds: GoogleId[];
  html5AssetIds: GoogleId[];
}

export type GoogleAd =
  | GoogleResponsiveSearchAd
  | GoogleExpandedTextAd
  | GoogleDynamicSearchAd
  | GoogleResponsiveDisplayAd
  | GoogleShoppingProductAd
  | GoogleVideoResponsiveAd
  | GoogleInStreamVideoAd
  | GoogleNonSkippableVideoAd
  | GoogleBumperAd
  | GoogleInFeedVideoAd
  | GoogleDemandGenMultiAssetAd
  | GoogleDemandGenCarouselAd
  | GoogleDemandGenVideoResponsiveAd
  | GoogleDemandGenProductAd
  | GoogleAppAd;

// ---------------------------------------------------------------------------------------------
// Criteria (keywords, targeting, exclusions)
// ---------------------------------------------------------------------------------------------

export type KeywordMatchType = "BROAD" | "PHRASE" | "EXACT";

export type GoogleAgeRange = "AGE_RANGE_18_24" | "AGE_RANGE_25_34" | "AGE_RANGE_35_44" | "AGE_RANGE_45_54" | "AGE_RANGE_55_64" | "AGE_RANGE_65_UP" | "AGE_RANGE_UNDETERMINED";
export type GoogleGender = "MALE" | "FEMALE" | "UNDETERMINED";
export type GoogleParentalStatus = "PARENT" | "NOT_A_PARENT" | "UNDETERMINED";
export type GoogleIncomeRange =
  | "INCOME_RANGE_0_50" // Lower 50%
  | "INCOME_RANGE_50_60" // 41-50%
  | "INCOME_RANGE_60_70"
  | "INCOME_RANGE_70_80"
  | "INCOME_RANGE_80_90"
  | "INCOME_RANGE_90_UP" // Top 10%
  | "INCOME_RANGE_UNDETERMINED";

/** Criterion payloads (discriminated by `kind`). Shared by ad group and campaign criteria where applicable. */
export type GoogleCriterionTarget =
  | { kind: "KEYWORD"; text: string; matchType: KeywordMatchType }
  | { kind: "LOCATION"; geoTargetConstantId: number }
  | { kind: "PROXIMITY"; lat: number; lng: number; radius: number; radiusUnits: "MILES" | "KILOMETERS"; address: string | null }
  | { kind: "LANGUAGE"; languageConstantId: number }
  | { kind: "DEVICE"; device: Device }
  | { kind: "AD_SCHEDULE"; dayOfWeek: DayOfWeek; startHour: number; startMinute: 0 | 15 | 30 | 45; endHour: number; endMinute: 0 | 15 | 30 | 45 }
  | { kind: "AGE_RANGE"; ageRange: GoogleAgeRange }
  | { kind: "GENDER"; gender: GoogleGender }
  | { kind: "PARENTAL_STATUS"; parentalStatus: GoogleParentalStatus }
  | { kind: "INCOME_RANGE"; incomeRange: GoogleIncomeRange }
  /** Audience segment: user list, affinity / in-market / life event / detailed demographic (spec/targeting AUDIENCE_SEGMENTS), or custom segment. */
  | { kind: "AUDIENCE_SEGMENT"; segmentType: "USER_LIST" | "AFFINITY" | "IN_MARKET" | "LIFE_EVENT" | "DETAILED_DEMOGRAPHIC" | "CUSTOM_SEGMENT"; segmentId: string }
  /** Combined audience (Demand Gen / PMax use GoogleAudience). */
  | { kind: "AUDIENCE"; audienceId: GoogleId }
  | { kind: "PLACEMENT"; url: string } // website, YouTube channel/video, app
  | { kind: "YOUTUBE_CHANNEL"; channelId: string }
  | { kind: "YOUTUBE_VIDEO"; videoId: string }
  | { kind: "MOBILE_APP_CATEGORY"; categoryId: number }
  | { kind: "TOPIC"; topicId: number; path: string[] }
  | { kind: "CONTENT_LABEL"; label: string }
  | { kind: "WEBPAGE"; conditions: Array<{ operand: "URL" | "PAGE_TITLE" | "PAGE_CONTENT" | "CATEGORY"; operator: "EQUALS" | "CONTAINS"; argument: string }>; criterionName: string }
  | { kind: "IP_BLOCK"; ipAddress: string }
  | { kind: "BRAND_LIST"; sharedSetId: GoogleId }
  | { kind: "KEYWORD_THEME"; text: string };

export type GoogleCriterionKind = GoogleCriterionTarget["kind"];

/** Keyword (ad group criterion) system serving status ("Status" column). [derived]/[delivery] */
export type GoogleKeywordServingStatus =
  | "ELIGIBLE"
  | "PAUSED"
  | "REMOVED"
  | "DISAPPROVED"
  | "NOT_ELIGIBLE" // campaign/ad group paused/removed/pending/ended
  | "BELOW_FIRST_PAGE_BID"
  | "LOW_SEARCH_VOLUME"
  | "RARELY_SHOWN_LOW_QUALITY_SCORE"
  | "PAUSED_LOW_ACTIVITY"; // zero impressions over 13 months

export type QualityComponentRating = "BELOW_AVERAGE" | "AVERAGE" | "ABOVE_AVERAGE";

export interface GoogleKeywordQuality {
  /** 1–10, null shown as "—" (not enough exact-match impressions). */
  qualityScore: number | null;
  expectedCtr: QualityComponentRating | null;
  adRelevance: QualityComponentRating | null;
  landingPageExperience: QualityComponentRating | null;
  /** Bid estimates (Keywords > columns). */
  firstPageCpc: number | null;
  topOfPageCpc: number | null;
  firstPositionCpc: number | null;
}

export interface GoogleAdGroupCriterion {
  id: GoogleId; // criterion id
  customerId: string;
  campaignId: GoogleId;
  adGroupId: GoogleId;
  /** Negative ad-group criteria (negative keywords, excluded audiences/placements/demographics). */
  negative: boolean;
  status: EntityStatus;
  target: GoogleCriterionTarget;
  /** Keyword or placement max CPC ("Max. CPC" column). null = use ad group default. */
  cpcBid: number | null;
  /** Bid adjustment for observation audiences / demographics (1.0 = none, 1.2 = +20%). */
  bidModifier: number | null;
  finalUrls: string[];
  finalMobileUrls: string[];
  trackingTemplate: string | null;
  finalUrlSuffix: string | null;
  labelIds: GoogleId[];
  /** Keyword policy (trademarks, prohibited terms). */
  policy: GooglePolicySummary | null;
  /** [delivery] Quality Score & bid estimates (keywords only). */
  quality: GoogleKeywordQuality | null;
  /** [delivery] system status beyond the user status (Eligible (limited) reasons). */
  servingStatus: GoogleKeywordServingStatus | null;
  /** [delivery] last impression time; keywords auto-pause after 13 months of zero impressions. */
  lastImpressionAt: ISODateTime | null;
  /** Source: added by user, by a recommendation, or from search terms report. */
  source: "USER" | "RECOMMENDATION" | "SEARCH_TERMS_REPORT" | "KEYWORD_PLANNER" | "API";
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface GoogleCampaignCriterion {
  id: GoogleId;
  customerId: string;
  campaignId: GoogleId;
  negative: boolean;
  status: EntityStatus;
  target: GoogleCriterionTarget;
  /** Location / device / ad schedule / demographic bid adjustment (1.0 none; device 0 = -100% exclude). */
  bidModifier: number | null;
  createdAt: ISODateTime;
}

export type GoogleSharedSetType =
  | "NEGATIVE_KEYWORDS" // Negative keyword lists (Tools > Shared library > Exclusion lists)
  | "ACCOUNT_LEVEL_NEGATIVE_KEYWORDS" // Admin > Account settings > Negative keywords (one per account)
  | "NEGATIVE_PLACEMENTS" // Placement exclusion lists
  | "ACCOUNT_LEVEL_NEGATIVE_PLACEMENTS"
  | "BRAND_LIST" // Brand lists (PMax brand exclusions, AI Max brand inclusions/exclusions)
  | "WEBPAGE_LIST"; // Page feeds used by AI Max / DSA / PMax URL rules

export interface GoogleSharedSet {
  id: GoogleId;
  customerId: string;
  type: GoogleSharedSetType;
  name: string;
  status: RemovableStatus;
  createdAt: ISODateTime;
}

export interface GoogleSharedCriterion {
  id: GoogleId;
  customerId: string;
  sharedSetId: GoogleId;
  target:
    | { kind: "KEYWORD"; text: string; matchType: KeywordMatchType }
    | { kind: "PLACEMENT"; url: string }
    | { kind: "YOUTUBE_CHANNEL"; channelId: string }
    | { kind: "BRAND"; brandName: string; /** Google brand entity id; "unverified" brands are allowed for exclusions. */ entityId: string | null }
    | { kind: "WEBPAGE"; url: string; labels: string[] };
  createdAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------------------------

export type GoogleAssetType =
  | "TEXT"
  | "IMAGE"
  | "YOUTUBE_VIDEO"
  | "SITELINK"
  | "CALLOUT"
  | "STRUCTURED_SNIPPET"
  | "CALL"
  | "LEAD_FORM"
  | "PRICE"
  | "PROMOTION"
  | "LOCATION"
  | "MOBILE_APP"
  | "PAGE_FEED"
  | "CALL_TO_ACTION"
  | "MEDIA_BUNDLE"; // HTML5

export type GoogleAssetFieldType =
  | "HEADLINE"
  | "LONG_HEADLINE"
  | "DESCRIPTION"
  | "BUSINESS_NAME"
  | "MARKETING_IMAGE"
  | "SQUARE_MARKETING_IMAGE"
  | "PORTRAIT_MARKETING_IMAGE"
  | "TALL_PORTRAIT_MARKETING_IMAGE"
  | "LOGO"
  | "LANDSCAPE_LOGO"
  | "BUSINESS_LOGO"
  | "YOUTUBE_VIDEO"
  | "CALL_TO_ACTION_SELECTION"
  | "SITELINK"
  | "CALLOUT"
  | "STRUCTURED_SNIPPET"
  | "CALL"
  | "LEAD_FORM"
  | "PRICE"
  | "PROMOTION"
  | "AD_IMAGE" // image assets on Search ("Image" asset)
  | "LOCATION"
  | "MOBILE_APP";

/** Simulated image: no binary, just the metadata Google validates. UI renders a generated placeholder. */
export interface SimImage {
  width: number;
  height: number;
  fileSizeBytes: number;
  mimeType: "image/jpeg" | "image/png" | "image/gif";
  /** Placeholder render hints (brand colour, emoji, alt text). */
  alt: string;
  placeholder: { background: string; foreground: string; glyph: string };
  /** Learner-provided data URL (optional, kept small), never required. */
  dataUrl?: string;
}

export type GoogleAssetData =
  | { type: "TEXT"; text: string }
  | { type: "IMAGE"; image: SimImage }
  | { type: "YOUTUBE_VIDEO"; youtubeVideoId: string; title: string; durationSeconds: number; orientation: "LANDSCAPE" | "SQUARE" | "VERTICAL" }
  | { type: "SITELINK"; linkText: string; description1: string | null; description2: string | null; finalUrls: string[]; startDate: ISODate | null; endDate: ISODate | null }
  | { type: "CALLOUT"; calloutText: string; startDate: ISODate | null; endDate: ISODate | null }
  | { type: "STRUCTURED_SNIPPET"; header: string; values: string[] }
  | { type: "CALL"; countryCode: string; phoneNumber: string; callConversionReportingState: "DISABLED" | "USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION" | "USE_RESOURCE_LEVEL_CALL_CONVERSION_ACTION"; callConversionActionId: GoogleId | null; adScheduleTargets: Array<{ dayOfWeek: DayOfWeek; startHour: number; endHour: number }> }
  | {
      type: "LEAD_FORM";
      businessName: string; // ≤30
      headline: string; // ≤30
      description: string; // ≤200
      callToActionType: "LEARN_MORE" | "GET_QUOTE" | "APPLY_NOW" | "SIGN_UP" | "CONTACT_US" | "SUBSCRIBE" | "DOWNLOAD" | "BOOK_NOW" | "GET_OFFER" | "REGISTER" | "GET_INFO" | "REQUEST_DEMO" | "JOIN_NOW" | "GET_STARTED";
      callToActionDescription: string; // ≤30
      fields: Array<"FULL_NAME" | "FIRST_NAME" | "LAST_NAME" | "EMAIL" | "PHONE_NUMBER" | "POSTAL_CODE" | "CITY" | "REGION" | "COUNTRY" | "WORK_EMAIL" | "COMPANY_NAME" | "WORK_PHONE" | "JOB_TITLE">;
      customQuestions: Array<{ question: string; answers: string[] }>;
      privacyPolicyUrl: string;
      postSubmitHeadline: string | null;
      postSubmitDescription: string | null;
      desiredIntent: "LOW_INTENT" | "HIGH_INTENT"; // "More volume" vs "More qualified"
      deliveryMethod: "DOWNLOAD_ONLY" | "WEBHOOK" | "CRM";
    }
  | { type: "PRICE"; priceType: "BRANDS" | "EVENTS" | "LOCATIONS" | "NEIGHBORHOODS" | "PRODUCT_CATEGORIES" | "PRODUCT_TIERS" | "SERVICES" | "SERVICE_CATEGORIES" | "SERVICE_TIERS"; priceQualifier: "FROM" | "UP_TO" | "AVERAGE" | null; languageCode: string; offerings: Array<{ header: string; description: string; price: number; unit: "PER_HOUR" | "PER_DAY" | "PER_WEEK" | "PER_MONTH" | "PER_YEAR" | "PER_NIGHT" | null; finalUrl: string }> }
  | {
      type: "PROMOTION";
      occasion: string | null; // spec/assets PROMOTION_OCCASIONS, e.g. "BLACK_FRIDAY"
      promotionTarget: string; // "Item" ≤20
      discountModifier: "UP_TO" | null;
      percentOff: number | null;
      moneyAmountOff: number | null;
      promotionCode: string | null; // ≤15
      ordersOverAmount: number | null;
      startDate: ISODate | null;
      endDate: ISODate | null;
      finalUrls: string[];
      languageCode: string;
    }
  | { type: "LOCATION"; businessProfileLocationId: string; businessName: string; address: string; placeId: string }
  | { type: "MOBILE_APP"; appId: string; appStore: "GOOGLE_PLAY" | "APPLE_APP_STORE"; linkText: string }
  | { type: "PAGE_FEED"; pageUrl: string; labels: string[] }
  | { type: "CALL_TO_ACTION"; callToAction: string }
  | { type: "MEDIA_BUNDLE"; fileName: string; sizeBytes: number };

export interface GoogleAsset {
  id: GoogleId;
  customerId: string;
  /** Optional asset name (images/videos). */
  name: string | null;
  type: GoogleAssetType;
  data: GoogleAssetData;
  /** Who made it: you, or Google ("Automatically created" / AI Max text customization / PMax generated). */
  source: "ADVERTISER" | "AUTOMATICALLY_CREATED" | "AI_GENERATED";
  /** Asset-level policy (assets show Approved / Approved (limited) / Disapproved / Under review). */
  policy: GooglePolicySummary;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface GoogleAssetLink {
  id: GoogleId;
  customerId: string;
  assetId: GoogleId;
  level: "CUSTOMER" | "CAMPAIGN" | "AD_GROUP" | "ASSET_GROUP";
  /** customerId, campaignId, adGroupId or assetGroupId depending on level. */
  ownerId: string;
  fieldType: GoogleAssetFieldType;
  status: EntityStatus;
  source: "ADVERTISER" | "AUTOMATICALLY_CREATED" | "AI_GENERATED";
  /** [delivery] performance label (PMax asset groups, RSAs, sitelinks...). */
  performanceLabel: GoogleAssetPerformanceLabel;
  /** Link-level primary status ("Eligible", "Not eligible", "Limited") shown in Assets table. [derived] */
  createdAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Performance Max
// ---------------------------------------------------------------------------------------------

export interface GoogleAssetGroup {
  id: GoogleId;
  customerId: string;
  campaignId: GoogleId;
  name: string;
  status: EntityStatus;
  finalUrls: string[];
  finalMobileUrls: string[];
  path1: string | null;
  path2: string | null;
  /** [cmd] computed on save; PMax Ad Strength uses asset counts/diversity (spec/ads.ts). */
  adStrength: GoogleAdStrength;
  adStrengthActionItems: string[];
  /** Asset group primary status (Eligible, Limited, Not eligible, Under review, Disapproved). [derived from asset policies] */
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type GoogleListingDimensionKind =
  | "PRODUCT_CATEGORY_L1"
  | "PRODUCT_CATEGORY_L2"
  | "PRODUCT_CATEGORY_L3"
  | "PRODUCT_CATEGORY_L4"
  | "PRODUCT_CATEGORY_L5"
  | "PRODUCT_BRAND"
  | "PRODUCT_ITEM_ID"
  | "PRODUCT_CONDITION"
  | "PRODUCT_TYPE_L1"
  | "PRODUCT_TYPE_L2"
  | "PRODUCT_TYPE_L3"
  | "PRODUCT_TYPE_L4"
  | "PRODUCT_TYPE_L5"
  | "PRODUCT_CUSTOM_ATTRIBUTE_0"
  | "PRODUCT_CUSTOM_ATTRIBUTE_1"
  | "PRODUCT_CUSTOM_ATTRIBUTE_2"
  | "PRODUCT_CUSTOM_ATTRIBUTE_3"
  | "PRODUCT_CUSTOM_ATTRIBUTE_4"
  | "PRODUCT_CHANNEL"; // online / local

/** Node of a listing group tree. Root has parentId null and no dimension ("All products"). */
export interface GoogleListingGroup {
  id: GoogleId;
  customerId: string;
  campaignId: GoogleId;
  /** "ASSET_GROUP" for PMax listing group filters, "AD_GROUP" for Shopping product groups. */
  ownerKind: "ASSET_GROUP" | "AD_GROUP";
  ownerId: GoogleId;
  parentId: GoogleId | null;
  type: "SUBDIVISION" | "UNIT_INCLUDED" | "UNIT_EXCLUDED";
  /** null on the root. value null = "Everything else in <parent>". */
  dimension: { kind: GoogleListingDimensionKind; value: string | null } | null;
  /** Shopping product group max CPC (units only). */
  cpcBid: number | null;
}

export interface GoogleAssetGroupSignal {
  id: GoogleId;
  customerId: string;
  campaignId: GoogleId;
  assetGroupId: GoogleId;
  /** Search themes (up to 50 per asset group) or an audience signal (one audience per asset group). */
  signal: { kind: "SEARCH_THEME"; text: string } | { kind: "AUDIENCE"; audienceId: GoogleId };
  /** Search themes can be disapproved for policy (e.g. trademark). */
  approvalStatus: "APPROVED" | "DISAPPROVED" | "UNDER_REVIEW";
  createdAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Audiences
// ---------------------------------------------------------------------------------------------

export interface GoogleAudience {
  id: GoogleId;
  customerId: string;
  name: string;
  description: string;
  status: RemovableStatus;
  /** "Your data" segments. */
  userListIds: GoogleId[];
  customSegmentIds: GoogleId[];
  /** Google segment ids from spec/targeting AUDIENCE_SEGMENTS (affinity, in-market, life events, detailed demographics). */
  googleSegmentIds: string[];
  demographics: { ageRanges: GoogleAgeRange[]; genders: GoogleGender[]; parentalStatuses: GoogleParentalStatus[]; incomeRanges: GoogleIncomeRange[] };
  /** Exclusions (only "Your data" can be excluded in Demand Gen audiences). */
  excludedUserListIds: GoogleId[];
  createdAt: ISODateTime;
}

export interface GoogleUserList {
  id: GoogleId;
  customerId: string;
  name: string;
  description: string;
  type: "CRM_BASED" | "RULE_BASED" | "YOUTUBE" | "APP" | "LOOKALIKE" | "COMBINED" | "ALL_VISITORS" | "ALL_CONVERTERS";
  /** Customer Match upload metadata. */
  crm: { uploadKeyType: "CONTACT_INFO" | "CRM_ID" | "MOBILE_ADVERTISING_ID"; recordsUploaded: number; matchRate: number; lastUploadAt: ISODateTime | null } | null;
  /** Website visitors rule (e.g. URL contains "/cart"). */
  rule: { kind: "URL_CONTAINS" | "URL_EQUALS" | "EVENT"; value: string } | null;
  /** Lookalike seed list and expansion ("Narrow", "Balanced", "Broad"). Demand Gen only. */
  lookalike: { seedUserListIds: GoogleId[]; expansion: "NARROW" | "BALANCED" | "BROAD"; countryCodes: string[] } | null;
  /** Membership duration in days (max 540). */
  membershipLifeSpanDays: number;
  membershipStatus: "OPEN" | "CLOSED";
  /** [delivery] Size columns (rounded as Google shows: "<1K", "4.2K"). */
  sizeForSearch: number;
  sizeForDisplay: number;
  sizeForYouTube: number;
  sizeForGmail: number;
  /** [derived] eligibility: Search/YouTube need ≥1,000 active users, Display ≥100. */
  eligibleForSearch: boolean;
  eligibleForDisplay: boolean;
  /** Seeded automatically for every account ("All visitors (Google Ads)", "All converters"). */
  systemDefined: boolean;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface GoogleCustomSegment {
  id: GoogleId;
  customerId: string;
  name: string;
  /** "People with any of these interests or purchase intentions" (keywords), "People who searched for any of these terms on Google", "People who browse types of websites", "People who use types of apps". */
  type: "AUTO" | "INTEREST" | "PURCHASE_INTENT" | "SEARCH";
  members: Array<{ kind: "KEYWORD" | "URL" | "APP" | "PLACE_CATEGORY"; value: string }>;
  status: RemovableStatus;
  createdAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Conversions
// ---------------------------------------------------------------------------------------------

export type GoogleConversionCategory =
  | "PURCHASE"
  | "ADD_TO_CART"
  | "BEGIN_CHECKOUT"
  | "SUBSCRIBE_PAID"
  | "PAGE_VIEW"
  | "CONTACT"
  | "SUBMIT_LEAD_FORM"
  | "BOOK_APPOINTMENT"
  | "SIGNUP"
  | "REQUEST_QUOTE"
  | "GET_DIRECTIONS"
  | "OUTBOUND_CLICK"
  | "PHONE_CALL_LEAD"
  | "IMPORTED_LEAD"
  | "QUALIFIED_LEAD"
  | "CONVERTED_LEAD"
  | "DOWNLOAD"
  | "STORE_VISIT"
  | "STORE_SALE"
  | "ENGAGEMENT"
  | "DEFAULT"; // "Other"

export type GoogleConversionOrigin = "WEBSITE" | "APP" | "CALL_FROM_ADS" | "STORE" | "GOOGLE_HOSTED" | "YOUTUBE_HOSTED";

export type GoogleConversionSource =
  | "WEBPAGE" // Website (Google tag)
  | "WEBPAGE_CODELESS" // Website, "URL rules" / manual setup from the website scan
  | "GOOGLE_ANALYTICS_4_CUSTOM"
  | "GOOGLE_ANALYTICS_4_PURCHASE"
  | "UPLOAD_CLICKS" // Offline conversion import (gclid / enhanced conversions for leads)
  | "UPLOAD_CALLS"
  | "AD_CALL" // Calls from ads
  | "WEBSITE_CALL" // Calls to a phone number on your website
  | "CLICK_TO_CALL"
  | "FIREBASE_ANDROID_FIRST_OPEN"
  | "FIREBASE_IOS_FIRST_OPEN"
  | "GOOGLE_PLAY_DOWNLOAD"
  | "STORE_VISITS"
  | "STORE_SALES"
  | "GOOGLE_HOSTED"; // lead form submissions

export type GoogleConversionTrackingStatus =
  | "RECORDING_CONVERSIONS"
  | "NO_RECENT_CONVERSIONS"
  | "UNVERIFIED" // tag not detected yet
  | "TAG_INACTIVE" // no tag hits in 7 days
  | "NEEDS_ATTENTION"
  | "REMOVED";

export interface GoogleConversionAction {
  id: GoogleId;
  customerId: string;
  name: string; // ≤100
  category: GoogleConversionCategory;
  origin: GoogleConversionOrigin;
  source: GoogleConversionSource;
  status: "ENABLED" | "REMOVED" | "HIDDEN";
  /** "Primary action" (used for bidding, counted in Conversions) vs "Secondary action" (All conv. only). */
  primaryForGoal: boolean;
  countingType: "ONE_PER_CLICK" | "MANY_PER_CLICK"; // "One" vs "Every"
  value: { mode: "SAME_VALUE" | "DIFFERENT_VALUES" | "NO_VALUE"; defaultValue: number; currencyCode: "USD"; alwaysUseDefault: boolean };
  /** Click-through conversion window, 1–90 days (default 30). */
  clickThroughLookbackWindowDays: number;
  /** Engaged-view conversion window (YouTube), 1–30 days (default 3). */
  engagedViewLookbackWindowDays: number;
  /** View-through conversion window, 1–30 days (default 1). */
  viewThroughLookbackWindowDays: number;
  attributionModel: "DATA_DRIVEN" | "LAST_CLICK";
  /** Enhanced conversions for this action. */
  enhancedConversions: boolean;
  /** Counts new-customer flag (new customer acquisition reporting). */
  reportsNewCustomers: boolean;
  /** Phone call conversions: minimum call length seconds (default 60). */
  phoneCallDurationSeconds: number | null;
  /** Google tag event snippet label, e.g. "AW-17012345678/AbC-D_efG-h12_34-567". */
  tagSnippetLabel: string | null;
  /** [delivery] tracking status + last conversion time. */
  trackingStatus: GoogleConversionTrackingStatus;
  lastConversionAt: ISODateTime | null;
  /** Conversion-action level brand: the "Goal" it rolls up into (category x origin). [derived] */
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface GoogleCustomConversionGoal {
  id: GoogleId;
  customerId: string;
  name: string;
  conversionActionIds: GoogleId[];
  status: "ENABLED" | "REMOVED";
  createdAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Experiments
// ---------------------------------------------------------------------------------------------

export type GoogleExperimentType =
  | "SEARCH_CUSTOM" // Custom experiment (Search)
  | "DISPLAY_CUSTOM"
  | "AD_VARIATION" // Ad variations (find & replace in ad text)
  | "PERFORMANCE_MAX_UPLIFT" // PMax uplift (PMax on vs off)
  | "PERFORMANCE_MAX_VS_SHOPPING" // Optimization experiment: PMax vs Standard Shopping
  | "PERFORMANCE_MAX_ASSET_OPTIMIZATION" // final URL expansion / text customization A/B
  | "VIDEO" // Video experiments (2+ arms)
  | "DEMAND_GEN" // Demand Gen A/B
  | "AI_MAX"; // AI Max for Search experiment (one-click)

export type GoogleExperimentStatus =
  | "SETUP"
  | "INITIATED" // being created / "Creating"
  | "SCHEDULED"
  | "ENABLED" // Running
  | "HALTED" // ended early
  | "ENDED"
  | "GRADUATED" // converted trial into a standalone campaign
  | "PROMOTED" // applied trial changes to base
  | "REMOVED";

export interface GoogleExperiment {
  id: GoogleId;
  customerId: string;
  name: string;
  description: string;
  type: GoogleExperimentType;
  status: GoogleExperimentStatus;
  baseCampaignId: GoogleId;
  /** Trial (treatment) campaign created as a copy of the base. */
  trialCampaignId: GoogleId | null;
  /** Traffic split 1–99, % of traffic to the trial arm (default 50). */
  trafficSplitPercent: number;
  /** Search custom experiments: "Search-based" or "Cookie-based" split. */
  splitType: "SEARCH_BASED" | "COOKIE_BASED";
  /** Sync base-campaign changes into the trial (default on). */
  syncEnabled: boolean;
  startDate: ISODate;
  endDate: ISODate | null;
  /** Experiment goals: metric + desired direction (up to 2). */
  goals: Array<{ metric: "CLICKS" | "CONVERSIONS" | "CONVERSION_VALUE" | "COST" | "CPC" | "CPA" | "ROAS" | "IMPRESSIONS" | "CTR"; direction: "INCREASE" | "DECREASE" | "NO_CHANGE" }>;
  /** Ad variation definition (AD_VARIATION). */
  adVariation: { scope: "ALL_CAMPAIGNS" | "SELECTED_CAMPAIGNS"; campaignIds: GoogleId[]; find: string; replace: string; field: "HEADLINES" | "DESCRIPTIONS" | "FINAL_URL" } | null;
  /** Video/Demand Gen arms (ad group ids per arm). */
  arms: Array<{ name: string; campaignIds: GoogleId[]; isControl: boolean; trafficSplitPercent: number }>;
  /** [delivery] confidence-based result summary once enough data ("Your experiment results"). */
  result: null | {
    computedAt: ISODateTime;
    /** Per goal metric: relative change trial vs base, confidence interval, significance. */
    metrics: Array<{ metric: string; base: number; trial: number; relativeChange: number; ciLow: number; ciHigh: number; significant: boolean; confidence: number }>;
    /** "Directional results" (80% CI) vs "Statistically significant" (95%). */
    verdict: "NOT_ENOUGH_DATA" | "DIRECTIONAL" | "SIGNIFICANT_WIN" | "SIGNIFICANT_LOSS" | "NO_DIFFERENCE";
  };
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Recommendations & optimization score
// ---------------------------------------------------------------------------------------------

export type GoogleRecommendationType =
  | "CAMPAIGN_BUDGET"
  | "FORECASTING_CAMPAIGN_BUDGET"
  | "MOVE_UNUSED_BUDGET"
  | "MARGINAL_ROI_CAMPAIGN_BUDGET"
  | "RAISE_BUDGET_PERFORMANCE_TOO_LOW"
  | "KEYWORD"
  | "KEYWORD_MATCH_TYPE"
  | "USE_BROAD_MATCH_KEYWORD"
  | "RESPONSIVE_SEARCH_AD"
  | "RESPONSIVE_SEARCH_AD_ASSET"
  | "RESPONSIVE_SEARCH_AD_IMPROVE_AD_STRENGTH"
  | "SITELINK_ASSET"
  | "CALLOUT_ASSET"
  | "CALL_ASSET"
  | "LEAD_FORM_ASSET"
  | "MAXIMIZE_CLICKS_OPT_IN"
  | "MAXIMIZE_CONVERSIONS_OPT_IN"
  | "MAXIMIZE_CONVERSION_VALUE_OPT_IN"
  | "TARGET_CPA_OPT_IN"
  | "TARGET_ROAS_OPT_IN"
  | "SET_TARGET_CPA"
  | "SET_TARGET_ROAS"
  | "RAISE_TARGET_CPA"
  | "RAISE_TARGET_CPA_BID_TOO_LOW"
  | "LOWER_TARGET_ROAS"
  | "SEARCH_PARTNERS_OPT_IN"
  | "DISPLAY_EXPANSION_OPT_IN"
  | "OPTIMIZE_AD_ROTATION"
  | "PERFORMANCE_MAX_OPT_IN"
  | "PERFORMANCE_MAX_FINAL_URL_OPT_IN"
  | "IMPROVE_PERFORMANCE_MAX_AD_STRENGTH"
  | "IMPROVE_DEMAND_GEN_AD_STRENGTH"
  | "IMPROVE_GOOGLE_TAG_COVERAGE"
  | "REFRESH_CUSTOMER_MATCH_LIST"
  | "CUSTOM_AUDIENCE_OPT_IN"
  | "SHOPPING_ADD_GTIN"
  | "SHOPPING_ADD_PRODUCTS_TO_CAMPAIGN"
  | "SHOPPING_FIX_DISAPPROVED_PRODUCTS"
  | "SHOPPING_FIX_SUSPENDED_MERCHANT_CENTER_ACCOUNT"
  | "SHOPPING_MIGRATE_REGULAR_SHOPPING_CAMPAIGN_OFFERS_TO_PERFORMANCE_MAX"
  | "AI_MAX_OPT_IN"
  | "REMOVE_CONFLICTING_NEGATIVE_KEYWORD"
  | "REMOVE_REDUNDANT_KEYWORDS"
  | "ADD_NEGATIVE_KEYWORDS"
  | "ENHANCED_CONVERSIONS_OPT_IN"
  | "CONSENT_MODE_SETUP"
  | "FIX_CONVERSION_TRACKING";

export interface GoogleRecommendation {
  id: GoogleId;
  customerId: string;
  type: GoogleRecommendationType;
  campaignId: GoogleId | null;
  adGroupId: GoogleId | null;
  /** Type-specific payload; applying uses it as the default (users may edit before applying). */
  payload: GoogleRecommendationPayload;
  /** Estimated weekly impact (base vs potential). */
  impact: { base: { impressions: number; clicks: number; cost: number; conversions: number; conversionValue: number }; potential: { impressions: number; clicks: number; cost: number; conversions: number; conversionValue: number } } | null;
  /** Optimization score uplift in percentage points (0–100). */
  scoreUplift: number;
  status: "ACTIVE" | "APPLIED" | "DISMISSED" | "EXPIRED";
  /** Applied by auto-apply (shows "Auto-applied" in history). */
  autoApplied: boolean;
  createdAt: ISODateTime;
  /** Recommendations refresh; stale ones expire (EXPIRED) when conditions no longer hold. */
  expiresAt: ISODateTime | null;
  resolvedAt: ISODateTime | null;
}

export type GoogleRecommendationPayload =
  | { kind: "BUDGET"; budgetId: GoogleId; currentAmount: number; recommendedAmount: number }
  | { kind: "MOVE_BUDGET"; fromBudgetId: GoogleId; toBudgetId: GoogleId; amount: number }
  | { kind: "KEYWORDS"; keywords: Array<{ text: string; matchType: KeywordMatchType; cpcBid: number | null }> }
  | { kind: "MATCH_TYPE"; criterionIds: GoogleId[]; to: KeywordMatchType }
  | { kind: "NEGATIVE_KEYWORDS"; keywords: Array<{ text: string; matchType: KeywordMatchType }> }
  | { kind: "REMOVE_CRITERIA"; criterionIds: GoogleId[] }
  | { kind: "BID_STRATEGY"; to: GoogleBidStrategyType; targetCpa: number | null; targetRoas: number | null }
  | { kind: "TARGET"; field: "targetCpa" | "targetRoas"; current: number | null; recommended: number }
  | { kind: "RSA"; adId: GoogleId | null; headlines: string[]; descriptions: string[] }
  | { kind: "ASSETS"; assetType: GoogleAssetType; suggestions: GoogleAssetData[] }
  | { kind: "SETTING"; setting: string; value: boolean | string }
  | { kind: "PRODUCTS"; merchantId: string; offerIds: string[]; issue: string }
  | { kind: "NONE" };

// ---------------------------------------------------------------------------------------------
// Labels, change history
// ---------------------------------------------------------------------------------------------

export interface GoogleLabel {
  id: GoogleId;
  customerId: string;
  name: string; // ≤80
  description: string;
  backgroundColor: string; // "#CF6A0C"
  status: RemovableStatus;
}

export type GoogleChangeResourceType =
  | "CUSTOMER"
  | "CAMPAIGN"
  | "CAMPAIGN_BUDGET"
  | "BIDDING_STRATEGY"
  | "AD_GROUP"
  | "AD"
  | "AD_GROUP_CRITERION"
  | "CAMPAIGN_CRITERION"
  | "SHARED_SET"
  | "SHARED_CRITERION"
  | "ASSET"
  | "ASSET_LINK"
  | "ASSET_GROUP"
  | "LISTING_GROUP"
  | "ASSET_GROUP_SIGNAL"
  | "AUDIENCE"
  | "USER_LIST"
  | "CONVERSION_ACTION"
  | "EXPERIMENT"
  | "RECOMMENDATION"
  | "LABEL"
  | "BILLING"
  | "ACCESS";

export interface GoogleChangeEvent {
  id: GoogleId;
  at: ISODateTime;
  customerId: string;
  /** "you@paperbid.dev", "Google Ads API", "Recommendations auto-apply", "Google Ads (system)". */
  userEmail: string;
  clientType: "GOOGLE_ADS_WEB_CLIENT" | "GOOGLE_ADS_API" | "GOOGLE_ADS_EDITOR" | "GOOGLE_ADS_RECOMMENDATIONS" | "GOOGLE_ADS_RECOMMENDATIONS_SUBSCRIPTION" | "GOOGLE_ADS_AUTOMATED_RULE" | "GOOGLE_ADS_SCRIPTS" | "INTERNAL_TOOL" | "OTHER";
  resourceType: GoogleChangeResourceType;
  resourceId: string;
  operation: "CREATE" | "UPDATE" | "REMOVE";
  campaignId: GoogleId | null;
  adGroupId: GoogleId | null;
  /** Field paths changed, API style ("status", "campaign_budget.amount_micros" style simplified to "amount"). */
  changedFields: string[];
  /** Shallow snapshots of the changed fields only (keep small). */
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  /** One-line human summary as shown in Change history ("Budget changed from $50.00/day to $75.00/day"). */
  summary: string;
}

// ---------------------------------------------------------------------------------------------
// Keyword Planner
// ---------------------------------------------------------------------------------------------

export interface GoogleKeywordPlan {
  id: GoogleId;
  customerId: string;
  name: string;
  status: RemovableStatus;
  /** Forecast date range (next month by default). */
  forecastStart: ISODate;
  forecastEnd: ISODate;
  network: "GOOGLE_SEARCH" | "GOOGLE_SEARCH_AND_PARTNERS";
  geoTargetConstantIds: number[];
  languageConstantIds: number[];
  bidStrategy: { type: "MANUAL_CPC" | "MAXIMIZE_CLICKS" | "MAXIMIZE_CONVERSIONS"; maxCpc: number | null; dailyBudget: number | null; targetCpa: number | null };
  adGroups: Array<{ name: string; maxCpc: number | null; keywords: Array<{ text: string; matchType: KeywordMatchType; maxCpc: number | null }> }>;
  negativeKeywords: Array<{ text: string; matchType: KeywordMatchType }>;
  /** Conversion rate & value assumptions shown on the Forecast page. */
  conversionRate: number | null;
  conversionValue: number | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Merchant Center (simulated)
// ---------------------------------------------------------------------------------------------

export interface GoogleMerchantState {
  accounts: Record<string, MerchantAccount>;
  dataSources: Record<string, MerchantDataSource>;
  /** Keyed by `${merchantId}:${feedLabel}:${offerId}` (Merchant Center product id is "online:en:US:<offerId>"). */
  products: Record<string, MerchantProduct>;
}

export interface MerchantAccount {
  id: string; // 9–10 digit merchant id, e.g. "5301234567"
  name: string;
  businessName: string;
  website: string;
  websiteVerified: boolean;
  websiteClaimed: boolean;
  /** Business info completion gates (Business info > ...). */
  shippingConfigured: boolean;
  returnPolicyConfigured: boolean;
  /** US: sales tax is now handled by Google; kept for display. */
  taxConfigured: boolean;
  phoneVerified: boolean;
  /** Programs (Marketing > ...). */
  programs: { freeListings: boolean; shoppingAds: boolean; localInventoryAds: boolean };
  /** Linked Google Ads customers (Settings > Apps & services). Linking requires acceptance on the Ads side. */
  linkedCustomerIds: string[];
  pendingLinkCustomerIds: string[];
  /** Account status. Misrepresentation suspensions block all products. [delivery] */
  status: "ACTIVE" | "WARNING" | "SUSPENDED" | "UNDER_REVIEW";
  /** Account-level issues ("Needs attention" on Overview). */
  accountIssues: MerchantIssue[];
  /** Review request after fixing a suspension (one at a time, cooldown after failures). */
  reviewRequest: null | { requestedAt: ISODateTime; resolvesAt: ISODateTime; outcome: "APPROVED" | "REJECTED"; status: "IN_PROGRESS" | "APPROVED" | "REJECTED" };
  createdAt: ISODateTime;
}

export interface MerchantDataSource {
  id: string;
  merchantId: string;
  name: string;
  /** Primary product sources, supplementary sources, website crawl ("Products from your website"), promotions, local inventory. */
  type: "PRIMARY" | "SUPPLEMENTAL" | "WEBSITE_CRAWL" | "PROMOTIONS" | "LOCAL_INVENTORY";
  input: "FILE_UPLOAD" | "SCHEDULED_FETCH" | "GOOGLE_SHEETS" | "API" | "WEBSITE" | "MANUAL";
  feedLabel: string; // e.g. "US"
  contentLanguage: string; // "en"
  countries: string[]; // ["US"]
  /** Scheduled fetch: daily at hour. */
  fetchSchedule: { frequency: "DAILY" | "WEEKLY" | "MONTHLY"; hour: number } | null;
  fileName: string | null;
  /** [both] Last processing run summary (Data sources table). */
  lastProcessedAt: ISODateTime | null;
  lastProcessStatus: "SUCCESS" | "WARNINGS" | "FAILED" | "PROCESSING" | null;
  itemsTotal: number;
  itemsWithIssues: number;
  createdAt: ISODateTime;
}

export type MerchantProductStatus = "APPROVED" | "LIMITED" | "NOT_APPROVED" | "UNDER_REVIEW" | "PROCESSING";

export interface MerchantIssue {
  /** Machine code, e.g. "missing_gtin", "image_too_small", "price_mismatch", "landing_page_error", "misrepresentation" (spec/merchant.ts). */
  code: string;
  severity: "DISAPPROVED" | "DEMOTED" | "NOT_IMPACTED"; // Not approved / Limited performance / Info
  /** Offending attribute, e.g. "gtin", "image_link", "price". */
  attribute: string | null;
  /** Short title ("Missing value [gtin]"). */
  title: string;
  detail: string;
  /** Where the issue applies ("Shopping ads", "Free listings"). */
  destinations: Array<"SHOPPING_ADS" | "FREE_LISTINGS" | "LOCAL_INVENTORY_ADS" | "DEMAND_GEN" | "DISPLAY_ADS">;
  resolution: "MERCHANT_ACTION" | "PENDING_PROCESSING";
  documentationUrl: string;
  /** When Google will act if unfixed (e.g. account warnings 28 days). */
  deadline: ISODateTime | null;
}

export interface MerchantProduct {
  /** Key in products map. */
  key: string;
  merchantId: string;
  dataSourceId: string;
  /** [id] attribute ≤50 chars. */
  offerId: string;
  feedLabel: string;
  contentLanguage: string;
  channel: "ONLINE" | "LOCAL";
  title: string; // ≤150
  description: string; // ≤5000
  link: string;
  imageLink: string;
  additionalImageLinks: string[];
  /** Simulated image dimensions for "Image too small" checks. */
  image: { width: number; height: number; hasPromotionalOverlay: boolean } | null;
  price: number;
  salePrice: number | null;
  /** Price on the landing page (crawl) — mismatch triggers "Mismatched value (page crawl) [price]". [delivery may set] */
  landingPagePrice: number | null;
  availability: "in_stock" | "out_of_stock" | "preorder" | "backorder";
  condition: "new" | "refurbished" | "used";
  brand: string | null;
  gtin: string | null;
  mpn: string | null;
  identifierExists: boolean;
  googleProductCategory: string | null; // "Home & Garden > Kitchen & Dining > ..."
  productTypes: string[]; // "Home > Kitchen > Knives"
  itemGroupId: string | null;
  color: string | null;
  size: string | null;
  gender: "male" | "female" | "unisex" | null;
  ageGroup: "newborn" | "infant" | "toddler" | "kids" | "adult" | null;
  customLabels: [string | null, string | null, string | null, string | null, string | null];
  shippingPrice: number | null;
  /** Cost of goods sold (for profit reporting). */
  costOfGoodsSold: number | null;
  /** Per-destination status. [delivery] after processing; [cmd] sets UNDER_REVIEW/PROCESSING on insert/update. */
  status: { shoppingAds: MerchantProductStatus; freeListings: MerchantProductStatus };
  issues: MerchantIssue[];
  /** [delivery] Price competitiveness & click potential. */
  insights: { benchmarkPrice: number | null; clickPotential: "LOW" | "MEDIUM" | "HIGH" | null; popularityRank: number | null } | null;
  /** Products expire 30 days after last update unless refreshed. */
  expiresAt: ISODateTime;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Delivery-private runtime
// ---------------------------------------------------------------------------------------------

/** Owned entirely by the google-delivery team. Kept as open records so they can evolve it without spec changes.
 * Keep it small: no per-hour history; daily aggregates only for windows actually used (e.g. 7-28 days). */
export interface GoogleRuntime {
  /** Per-campaign pacing & learning memory. */
  campaigns: Record<GoogleId, Record<string, unknown>>;
  /** Per-keyword / per-asset-group memory (e.g. smoothed CTR, QS inputs). */
  entities: Record<string, Record<string, unknown>>;
  /** Market/auction memory per customer (competitor pressure, seasonality state). */
  customers: Record<string, Record<string, unknown>>;
  /** Last processed tick (debug). */
  lastTickAt: ISODateTime | null;
}

// ---------------------------------------------------------------------------------------------
// Reporting contract (StatRow conventions for platform "google")
// ---------------------------------------------------------------------------------------------

/**
 * Every Google StatRow sets `keys.grain` to one of these. Rows of one grain for one campaign/day partition
 * that campaign's totals (except "asset", "auctionInsight", "audience", "demographic" grains which are
 * overlapping views). Never sum across grains.
 *
 *   base         groupId = ad group id or asset group id, adId optional (absent for PMax/Shopping rows w/o ad).
 *                The canonical totals for campaign/ad group/ad tables. Segmented copies carry `segment`.
 *   keyword      keys.criterionId (Search keywords incl. "AI Max" summary row keys.criterionId = "AI_MAX").
 *   searchTerm   keys.searchTerm, keys.matchType (search term match type), keys.criterionId (triggering keyword or ""),
 *                keys.source ("KEYWORD" | "AI_MAX_BROAD_MATCH" | "AI_MAX_KEYWORDLESS" | "PMAX" | "DSA"). Low-volume
 *                terms are rolled into keys.searchTerm = "(other search terms)".
 *   product      keys.offerId (+ keys.merchantId) for Shopping/PMax retail.
 *   asset        keys.assetId, keys.fieldType (asset performance; overlapping).
 *   placement    keys.placement (where ads showed: Display/YouTube).
 *   audience     keys.criterionId or keys.segmentId (overlapping).
 *   demographic  segment.age / segment.gender (overlapping view).
 *   landingPage  keys.url (+ keys.selectedBy "ADVERTISER" | "AI_MAX" for AI Max/PMax final URL expansion).
 *   auctionInsight  keys.domain ("You" for self); metrics are shares, see GOOGLE_AUCTION_INSIGHT_METRICS.
 *   channel      segment.network = PMax channel (channel performance report), overlapping with base totals.
 */
export type GoogleStatGrain =
  | "base"
  | "keyword"
  | "searchTerm"
  | "product"
  | "asset"
  | "placement"
  | "audience"
  | "demographic"
  | "landingPage"
  | "auctionInsight"
  | "channel";

/** Allowed `segment` keys on Google StatRows (one dimension per row). */
export interface GoogleStatSegment {
  device?: Device;
  network?: GoogleNetwork;
  /** 0–23 */
  hour?: string;
  dayOfWeek?: DayOfWeek;
  /** "TOP" (Google search: Top) | "ABSOLUTE_TOP" | "OTHER" (Top vs. Other). */
  slot?: "SEARCH_TOP" | "SEARCH_OTHER" | "SEARCH_PARTNER_TOP" | "SEARCH_PARTNER_OTHER" | "CONTENT" | "YOUTUBE_SEARCH" | "YOUTUBE_WATCH";
  age?: GoogleAgeRange;
  gender?: GoogleGender;
  /** Geo target constant id as string (User location). */
  location?: string;
  /** Conversion action id (conversion segments only change conversion metrics). */
  conversionActionId?: string;
  /** "Conversion category" segment. */
  conversionCategory?: GoogleConversionCategory;
  /** New vs returning customers. */
  customerType?: "NEW" | "RETURNING" | "UNKNOWN";
  /** Video ad format (YouTube). */
  adFormat?: "SKIPPABLE_IN_STREAM" | "NON_SKIPPABLE_IN_STREAM" | "BUMPER" | "IN_FEED" | "SHORTS";
  [key: string]: string | undefined;
}
