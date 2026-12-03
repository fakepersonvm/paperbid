// OWNER: google-spec. Account limits and field length limits.
// Sources: SOURCES.accountLimits (support.google.com/google-ads/answer/6372658),
// SOURCES.apiSystemLimits (developers.google.com/google-ads/api/docs/best-practices/system-limits). Verified 2026-11.

import { VERIFIED, type Cited } from "./sources.ts";

export const ACCOUNT_LIMITS = {
  campaignsPerAccount: 10_000, // active + paused
  performanceMaxCampaignsPerAccount: 100,
  campaignDrafts: 25,
  adGroupsPerCampaign: 20_000,
  adGroupsPerAppCampaign: 100,
  adGroupTargetingItemsPerAdGroup: 20_000,
  adGroupTargetingItemsPerAccount: 5_000_000,
  campaignTargetingItemsPerAccount: 1_000_000,
  locationTargetsPerCampaign: 10_500, // 10,000 individual + 500 proximity
  proximityTargetsPerCampaign: 500,
  enabledRsasPerAdGroup: 3,
  textAdsPerAdGroup: 50,
  imageAdsPerAdGroup: 300,
  adsPerAccount: 4_000_000,
  negativeKeywordListsPerAccount: 20,
  keywordsPerNegativeList: 5_000,
  negativeKeywordsPerCampaign: 10_000,
  negativeKeywordsPerDisplayOrVideoCampaign: 1_000,
  accountLevelNegativeKeywords: 1_000,
  pmaxNegativeKeywordsPerCampaign: 10_000,
  sharedPlacementExclusionLists: 20,
  exclusionsPerPlacementList: 65_000,
  sharedBudgetsPerAccount: 11_000,
  unsharedBudgetsPerAccount: 20_000,
  pmaxAssetGroupsPerCampaign: 100,
  pmaxListingGroupFiltersPerAssetGroup: 1_000,
  pmaxListingGroupSubdivisionDepth: 7,
  shoppingListingGroupsPerAdGroup: 20_000,
  pmaxSearchThemesPerAssetGroup: 50,
  campaignLevelAssetsPerAccount: 50_000,
  adGroupLevelAssetsPerAccount: 250_000,
  adGroupLevelAssetsPerCampaign: 10_000,
  labelsPerEntity: 50,
  googleAdsAccountsPerMerchantCenter: 500,
  excludedIpBlocksPerCampaign: 500,
  /** Experiments: trial campaigns count toward account limits. */
  cite: { source: "accountLimits", verified: VERIFIED } satisfies Cited,
} as const;

/** Character/byte limits on fields. Double-width (CJK) characters count as 2 — see textLength() in model.ts. */
export const FIELD_LIMITS = {
  accountName: 255,
  campaignName: 256,
  adGroupName: 256,
  assetGroupName: 256,
  budgetName: 256,
  labelName: 80,
  keywordText: 80,
  keywordMaxWords: 10,
  finalUrlBytes: 2_084,
  criterionFinalUrlBytes: 2_047,
  placementUrl: 250,
  trackingTemplate: 16_000,
  finalUrlSuffix: 16_000,
  customParameterKey: 16,
  customParameterValue: 250,
  customParametersPerEntity: 8,
  displayPath: 15,
  conversionActionName: 100,
  experimentName: 1024,
  maxProximityRadiusMiles: 500,
  maxProximityRadiusKm: 800,
  cite: { source: "apiSystemLimits", verified: VERIFIED } satisfies Cited,
} as const;

/** Sim-internal bounds (keep the JSON state small). */
export const SIM_LIMITS = {
  maxChangeEvents: 5_000,
  /** Change history UI shows up to 2 years; we keep the newest maxChangeEvents. */
  changeHistoryLookbackDays: 730,
  maxAlerts: 200,
  maxBillingTransactions: 1_000,
  /** Search term rows per ad group per day before rolling into "(other search terms)". */
  searchTermsPerAdGroupPerDay: 40,
  /** Product rows per campaign per day before rolling up. */
  productsPerCampaignPerDay: 200,
  /** Placement rows per ad group per day. */
  placementsPerAdGroupPerDay: 25,
  /** Auction insight competitors tracked per campaign. */
  auctionInsightCompetitors: 8,
  /** Reporting lookback for granular segments (37 months from June 1, 2026). */
  granularSegmentLookbackMonths: 37,
} as const;
