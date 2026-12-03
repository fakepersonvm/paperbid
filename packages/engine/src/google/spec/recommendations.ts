// OWNER: google-spec. Recommendation types, categories, copy, uplift ranges, auto-apply eligibility; optimization score.
// Sources: SOURCES.recommendationTypesApi, SOURCES.optimizationScore. Verified 2026-11.

import type { GoogleCampaignType, GoogleRecommendationType } from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

/** Recommendations page tabs/categories. */
export const RECOMMENDATION_CATEGORIES = [
  { id: "REPAIRS", label: "Repairs" },
  { id: "BIDDING_AND_BUDGETS", label: "Bidding & budgets" },
  { id: "KEYWORDS_AND_TARGETING", label: "Keywords & targeting" },
  { id: "ADS_AND_ASSETS", label: "Ads & assets" },
  { id: "AUTOMATED_CAMPAIGNS", label: "Automated campaigns" },
  { id: "MEASUREMENT", label: "Measurement" },
] as const;
export type RecommendationCategory = (typeof RECOMMENDATION_CATEGORIES)[number]["id"];

export interface RecommendationSpec {
  type: GoogleRecommendationType;
  category: RecommendationCategory;
  /** Card title. */
  title: string;
  /** Card body (may include {placeholders}). */
  description: string;
  /** Primary button. */
  applyLabel: string;
  campaignTypes: GoogleCampaignType[] | "ALL";
  /** Typical optimization score uplift range in points (delivery picks within). */
  upliftRange: [number, number];
  /** Can be opted into auto-apply. */
  autoApplyEligible: boolean;
  /** True for real API enum values, false for sim-only types. */
  apiEnum: boolean;
}

const r = (s: RecommendationSpec) => s;

export const RECOMMENDATION_TYPES: Record<GoogleRecommendationType, RecommendationSpec> = {
  CAMPAIGN_BUDGET: r({ type: "CAMPAIGN_BUDGET", category: "BIDDING_AND_BUDGETS", title: "Raise your budget", description: "Your ads stopped running on your busiest days. Fix your limited budget.", applyLabel: "Apply", campaignTypes: "ALL", upliftRange: [1, 15], autoApplyEligible: false, apiEnum: true }),
  FORECASTING_CAMPAIGN_BUDGET: r({ type: "FORECASTING_CAMPAIGN_BUDGET", category: "BIDDING_AND_BUDGETS", title: "Raise your budgets for upcoming traffic", description: "Your campaigns are forecast to become limited by budget during an upcoming high-traffic period.", applyLabel: "Apply", campaignTypes: ["SEARCH", "PERFORMANCE_MAX", "SHOPPING"], upliftRange: [1, 8], autoApplyEligible: false, apiEnum: true }),
  MOVE_UNUSED_BUDGET: r({ type: "MOVE_UNUSED_BUDGET", category: "BIDDING_AND_BUDGETS", title: "Move unused budget", description: "Reallocate unused budget from campaigns that don't spend it to campaigns limited by budget.", applyLabel: "Apply", campaignTypes: "ALL", upliftRange: [0.5, 5], autoApplyEligible: false, apiEnum: true }),
  MARGINAL_ROI_CAMPAIGN_BUDGET: r({ type: "MARGINAL_ROI_CAMPAIGN_BUDGET", category: "BIDDING_AND_BUDGETS", title: "Adjust your budget", description: "Get more conversions at a similar ROI by adjusting your budget.", applyLabel: "Apply", campaignTypes: "ALL", upliftRange: [0.5, 5], autoApplyEligible: false, apiEnum: true }),
  RAISE_BUDGET_PERFORMANCE_TOO_LOW: r({ type: "RAISE_BUDGET_PERFORMANCE_TOO_LOW", category: "BIDDING_AND_BUDGETS", title: "Raise your budget to improve performance", description: "Your budget is too low for your bid strategy to perform well.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [1, 10], autoApplyEligible: false, apiEnum: true }),
  KEYWORD: r({ type: "KEYWORD", category: "KEYWORDS_AND_TARGETING", title: "Add new keywords", description: "Show your ads more often to people searching for what your business offers.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [0.5, 6], autoApplyEligible: true, apiEnum: true }),
  KEYWORD_MATCH_TYPE: r({ type: "KEYWORD_MATCH_TYPE", category: "KEYWORDS_AND_TARGETING", title: "Broaden your keywords' reach", description: "Get more conversions by changing match types to broad match.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [0.5, 5], autoApplyEligible: true, apiEnum: true }),
  USE_BROAD_MATCH_KEYWORD: r({ type: "USE_BROAD_MATCH_KEYWORD", category: "KEYWORDS_AND_TARGETING", title: "Use broad match", description: "Get more conversions at a similar CPA by adding broad match versions of your keywords.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [1, 8], autoApplyEligible: true, apiEnum: true }),
  RESPONSIVE_SEARCH_AD: r({ type: "RESPONSIVE_SEARCH_AD", category: "ADS_AND_ASSETS", title: "Add responsive search ads", description: "Show more relevant ads by adding a responsive search ad to ad groups with fewer than 2.", applyLabel: "View", campaignTypes: ["SEARCH"], upliftRange: [0.5, 5], autoApplyEligible: true, apiEnum: true }),
  RESPONSIVE_SEARCH_AD_ASSET: r({ type: "RESPONSIVE_SEARCH_AD_ASSET", category: "ADS_AND_ASSETS", title: "Add headlines to your responsive search ads", description: "Show more relevant ads by adding more headlines and descriptions.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [0.3, 3], autoApplyEligible: true, apiEnum: true }),
  RESPONSIVE_SEARCH_AD_IMPROVE_AD_STRENGTH: r({ type: "RESPONSIVE_SEARCH_AD_IMPROVE_AD_STRENGTH", category: "ADS_AND_ASSETS", title: "Improve your responsive search ads", description: "Improve Ad Strength to Good or Excellent to get more clicks and conversions.", applyLabel: "View", campaignTypes: ["SEARCH"], upliftRange: [0.3, 3], autoApplyEligible: false, apiEnum: true }),
  SITELINK_ASSET: r({ type: "SITELINK_ASSET", category: "ADS_AND_ASSETS", title: "Add sitelinks", description: "Ads with 4 or more sitelinks get more clicks on average.", applyLabel: "Apply", campaignTypes: ["SEARCH", "PERFORMANCE_MAX"], upliftRange: [0.3, 3], autoApplyEligible: true, apiEnum: true }),
  CALLOUT_ASSET: r({ type: "CALLOUT_ASSET", category: "ADS_AND_ASSETS", title: "Add callouts", description: "Highlight what makes your business unique with callouts.", applyLabel: "Apply", campaignTypes: ["SEARCH", "PERFORMANCE_MAX"], upliftRange: [0.2, 2], autoApplyEligible: true, apiEnum: true }),
  CALL_ASSET: r({ type: "CALL_ASSET", category: "ADS_AND_ASSETS", title: "Add a phone number", description: "Let customers call you directly from your ads.", applyLabel: "Apply", campaignTypes: ["SEARCH", "PERFORMANCE_MAX"], upliftRange: [0.2, 2], autoApplyEligible: false, apiEnum: true }),
  LEAD_FORM_ASSET: r({ type: "LEAD_FORM_ASSET", category: "ADS_AND_ASSETS", title: "Add a lead form", description: "Collect leads directly from your ads.", applyLabel: "View", campaignTypes: ["SEARCH", "PERFORMANCE_MAX", "DEMAND_GEN"], upliftRange: [0.2, 2], autoApplyEligible: false, apiEnum: true }),
  MAXIMIZE_CLICKS_OPT_IN: r({ type: "MAXIMIZE_CLICKS_OPT_IN", category: "BIDDING_AND_BUDGETS", title: "Bid more efficiently with Maximize clicks", description: "Get more clicks at a similar cost with a fully automated bid strategy.", applyLabel: "Apply", campaignTypes: ["SEARCH", "SHOPPING", "DISPLAY"], upliftRange: [1, 10], autoApplyEligible: true, apiEnum: true }),
  MAXIMIZE_CONVERSIONS_OPT_IN: r({ type: "MAXIMIZE_CONVERSIONS_OPT_IN", category: "BIDDING_AND_BUDGETS", title: "Bid more efficiently with Maximize conversions", description: "Get more conversions at a similar cost.", applyLabel: "Apply", campaignTypes: ["SEARCH", "DISPLAY"], upliftRange: [2, 15], autoApplyEligible: true, apiEnum: true }),
  MAXIMIZE_CONVERSION_VALUE_OPT_IN: r({ type: "MAXIMIZE_CONVERSION_VALUE_OPT_IN", category: "BIDDING_AND_BUDGETS", title: "Bid more efficiently with Maximize conversion value", description: "Get more conversion value at a similar cost.", applyLabel: "Apply", campaignTypes: ["SEARCH", "SHOPPING", "DISPLAY"], upliftRange: [2, 15], autoApplyEligible: true, apiEnum: true }),
  TARGET_CPA_OPT_IN: r({ type: "TARGET_CPA_OPT_IN", category: "BIDDING_AND_BUDGETS", title: "Bid more efficiently with Target CPA", description: "Get more conversions at a similar CPA.", applyLabel: "Apply", campaignTypes: ["SEARCH", "DISPLAY"], upliftRange: [2, 12], autoApplyEligible: true, apiEnum: true }),
  TARGET_ROAS_OPT_IN: r({ type: "TARGET_ROAS_OPT_IN", category: "BIDDING_AND_BUDGETS", title: "Bid more efficiently with Target ROAS", description: "Get more conversion value at a similar ROAS.", applyLabel: "Apply", campaignTypes: ["SEARCH", "SHOPPING", "DISPLAY"], upliftRange: [2, 12], autoApplyEligible: true, apiEnum: true }),
  SET_TARGET_CPA: r({ type: "SET_TARGET_CPA", category: "BIDDING_AND_BUDGETS", title: "Set a target CPA", description: "Get more conversions at your desired cost by setting a target CPA of {target}.", applyLabel: "Apply", campaignTypes: ["SEARCH", "PERFORMANCE_MAX", "DEMAND_GEN"], upliftRange: [1, 8], autoApplyEligible: true, apiEnum: true }),
  SET_TARGET_ROAS: r({ type: "SET_TARGET_ROAS", category: "BIDDING_AND_BUDGETS", title: "Set a target ROAS", description: "Get more conversion value at your desired return by setting a target ROAS of {target}.", applyLabel: "Apply", campaignTypes: ["SEARCH", "PERFORMANCE_MAX", "SHOPPING"], upliftRange: [1, 8], autoApplyEligible: true, apiEnum: true }),
  RAISE_TARGET_CPA: r({ type: "RAISE_TARGET_CPA", category: "BIDDING_AND_BUDGETS", title: "Adjust your CPA targets", description: "Get more conversions by raising your target CPA.", applyLabel: "Apply", campaignTypes: ["SEARCH", "PERFORMANCE_MAX", "DEMAND_GEN"], upliftRange: [1, 6], autoApplyEligible: false, apiEnum: true }),
  RAISE_TARGET_CPA_BID_TOO_LOW: r({ type: "RAISE_TARGET_CPA_BID_TOO_LOW", category: "REPAIRS", title: "Raise your target CPA", description: "Your target CPA is too low, and your campaign is getting few or no conversions.", applyLabel: "Apply", campaignTypes: ["SEARCH", "PERFORMANCE_MAX", "DEMAND_GEN", "APP"], upliftRange: [2, 10], autoApplyEligible: false, apiEnum: true }),
  LOWER_TARGET_ROAS: r({ type: "LOWER_TARGET_ROAS", category: "BIDDING_AND_BUDGETS", title: "Adjust your ROAS targets", description: "Get more conversion value by lowering your target ROAS.", applyLabel: "Apply", campaignTypes: ["SEARCH", "PERFORMANCE_MAX", "SHOPPING"], upliftRange: [1, 6], autoApplyEligible: false, apiEnum: true }),
  SEARCH_PARTNERS_OPT_IN: r({ type: "SEARCH_PARTNERS_OPT_IN", category: "KEYWORDS_AND_TARGETING", title: "Expand your reach with Google search partners", description: "Reach more people by showing ads on Google search partner sites.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [0.5, 4], autoApplyEligible: true, apiEnum: true }),
  DISPLAY_EXPANSION_OPT_IN: r({ type: "DISPLAY_EXPANSION_OPT_IN", category: "KEYWORDS_AND_TARGETING", title: "Expand your reach with Display Expansion", description: "Get additional conversions on the Google Display Network at a similar CPA.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [0.5, 4], autoApplyEligible: true, apiEnum: true }),
  OPTIMIZE_AD_ROTATION: r({ type: "OPTIMIZE_AD_ROTATION", category: "ADS_AND_ASSETS", title: "Use optimized ad rotation", description: "Let Google show your best-performing ads more often.", applyLabel: "Apply", campaignTypes: ["SEARCH", "DISPLAY"], upliftRange: [0.2, 2], autoApplyEligible: true, apiEnum: true }),
  PERFORMANCE_MAX_OPT_IN: r({ type: "PERFORMANCE_MAX_OPT_IN", category: "AUTOMATED_CAMPAIGNS", title: "Create a Performance Max campaign", description: "Reach more customers across all of Google's channels.", applyLabel: "View", campaignTypes: "ALL", upliftRange: [1, 10], autoApplyEligible: false, apiEnum: true }),
  PERFORMANCE_MAX_FINAL_URL_OPT_IN: r({ type: "PERFORMANCE_MAX_FINAL_URL_OPT_IN", category: "AUTOMATED_CAMPAIGNS", title: "Turn on Final URL expansion", description: "Get more conversions by letting Google send traffic to the most relevant page on your site.", applyLabel: "Apply", campaignTypes: ["PERFORMANCE_MAX"], upliftRange: [0.5, 4], autoApplyEligible: true, apiEnum: true }),
  IMPROVE_PERFORMANCE_MAX_AD_STRENGTH: r({ type: "IMPROVE_PERFORMANCE_MAX_AD_STRENGTH", category: "ADS_AND_ASSETS", title: "Improve your asset groups", description: "Add more assets to raise Ad Strength to Excellent.", applyLabel: "View", campaignTypes: ["PERFORMANCE_MAX"], upliftRange: [0.5, 4], autoApplyEligible: false, apiEnum: true }),
  IMPROVE_DEMAND_GEN_AD_STRENGTH: r({ type: "IMPROVE_DEMAND_GEN_AD_STRENGTH", category: "ADS_AND_ASSETS", title: "Improve your Demand Gen ads", description: "Add more images, videos and headlines to improve Ad Strength.", applyLabel: "View", campaignTypes: ["DEMAND_GEN"], upliftRange: [0.5, 4], autoApplyEligible: false, apiEnum: true }),
  IMPROVE_GOOGLE_TAG_COVERAGE: r({ type: "IMPROVE_GOOGLE_TAG_COVERAGE", category: "MEASUREMENT", title: "Add the Google tag to more pages", description: "Your Google tag is missing from some pages of your website.", applyLabel: "View", campaignTypes: "ALL", upliftRange: [0.5, 3], autoApplyEligible: false, apiEnum: true }),
  REFRESH_CUSTOMER_MATCH_LIST: r({ type: "REFRESH_CUSTOMER_MATCH_LIST", category: "KEYWORDS_AND_TARGETING", title: "Update your customer list", description: "Your customer list hasn't been updated in 90 days or more.", applyLabel: "View", campaignTypes: "ALL", upliftRange: [0.2, 2], autoApplyEligible: false, apiEnum: true }),
  CUSTOM_AUDIENCE_OPT_IN: r({ type: "CUSTOM_AUDIENCE_OPT_IN", category: "KEYWORDS_AND_TARGETING", title: "Create a custom segment", description: "Reach people based on their interests and searches.", applyLabel: "View", campaignTypes: ["DISPLAY", "DEMAND_GEN", "VIDEO"], upliftRange: [0.2, 2], autoApplyEligible: false, apiEnum: true }),
  SHOPPING_ADD_GTIN: r({ type: "SHOPPING_ADD_GTIN", category: "REPAIRS", title: "Add GTINs to your products", description: "Some of your products are demoted because they're missing a GTIN.", applyLabel: "View", campaignTypes: ["SHOPPING", "PERFORMANCE_MAX"], upliftRange: [0.5, 4], autoApplyEligible: false, apiEnum: true }),
  SHOPPING_ADD_PRODUCTS_TO_CAMPAIGN: r({ type: "SHOPPING_ADD_PRODUCTS_TO_CAMPAIGN", category: "REPAIRS", title: "Add products to your campaign", description: "Your campaign can't serve because it doesn't target any products.", applyLabel: "View", campaignTypes: ["SHOPPING", "PERFORMANCE_MAX"], upliftRange: [5, 20], autoApplyEligible: false, apiEnum: true }),
  SHOPPING_FIX_DISAPPROVED_PRODUCTS: r({ type: "SHOPPING_FIX_DISAPPROVED_PRODUCTS", category: "REPAIRS", title: "Fix disapproved products", description: "A high share of your products are disapproved in Merchant Center.", applyLabel: "View", campaignTypes: ["SHOPPING", "PERFORMANCE_MAX"], upliftRange: [1, 10], autoApplyEligible: false, apiEnum: true }),
  SHOPPING_FIX_SUSPENDED_MERCHANT_CENTER_ACCOUNT: r({ type: "SHOPPING_FIX_SUSPENDED_MERCHANT_CENTER_ACCOUNT", category: "REPAIRS", title: "Fix your suspended Merchant Center account", description: "Your Merchant Center account is suspended, so your products can't show.", applyLabel: "View", campaignTypes: ["SHOPPING", "PERFORMANCE_MAX"], upliftRange: [10, 30], autoApplyEligible: false, apiEnum: true }),
  SHOPPING_MIGRATE_REGULAR_SHOPPING_CAMPAIGN_OFFERS_TO_PERFORMANCE_MAX: r({ type: "SHOPPING_MIGRATE_REGULAR_SHOPPING_CAMPAIGN_OFFERS_TO_PERFORMANCE_MAX", category: "AUTOMATED_CAMPAIGNS", title: "Upgrade to Performance Max", description: "Move products from your Standard Shopping campaign into Performance Max.", applyLabel: "View", campaignTypes: ["SHOPPING"], upliftRange: [1, 8], autoApplyEligible: false, apiEnum: true }),
  AI_MAX_OPT_IN: r({ type: "AI_MAX_OPT_IN", category: "AUTOMATED_CAMPAIGNS", title: "Turn on AI Max for Search campaigns", description: "Find more relevant searches and customize ads with AI Max.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [1, 8], autoApplyEligible: false, apiEnum: false }),
  REMOVE_CONFLICTING_NEGATIVE_KEYWORD: r({ type: "REMOVE_CONFLICTING_NEGATIVE_KEYWORD", category: "REPAIRS", title: "Remove conflicting negative keywords", description: "Some negative keywords are blocking your keywords from showing ads.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [0.5, 4], autoApplyEligible: true, apiEnum: false }),
  REMOVE_REDUNDANT_KEYWORDS: r({ type: "REMOVE_REDUNDANT_KEYWORDS", category: "KEYWORDS_AND_TARGETING", title: "Remove redundant keywords", description: "Make your account easier to manage by removing redundant keywords.", applyLabel: "Apply", campaignTypes: ["SEARCH"], upliftRange: [0.1, 1], autoApplyEligible: true, apiEnum: false }),
  ADD_NEGATIVE_KEYWORDS: r({ type: "ADD_NEGATIVE_KEYWORDS", category: "KEYWORDS_AND_TARGETING", title: "Add negative keywords", description: "Stop showing ads on searches that don't lead to conversions.", applyLabel: "Apply", campaignTypes: ["SEARCH", "SHOPPING", "PERFORMANCE_MAX"], upliftRange: [0.2, 2], autoApplyEligible: false, apiEnum: false }),
  ENHANCED_CONVERSIONS_OPT_IN: r({ type: "ENHANCED_CONVERSIONS_OPT_IN", category: "MEASUREMENT", title: "Set up enhanced conversions", description: "Improve the accuracy of your conversion measurement.", applyLabel: "View", campaignTypes: "ALL", upliftRange: [0.5, 3], autoApplyEligible: false, apiEnum: false }),
  CONSENT_MODE_SETUP: r({ type: "CONSENT_MODE_SETUP", category: "MEASUREMENT", title: "Set up consent mode", description: "Recover conversions from users who decline cookies in the EEA and UK.", applyLabel: "View", campaignTypes: "ALL", upliftRange: [0.2, 2], autoApplyEligible: false, apiEnum: false }),
  FIX_CONVERSION_TRACKING: r({ type: "FIX_CONVERSION_TRACKING", category: "REPAIRS", title: "Fix your conversion tracking", description: "Your conversion tracking isn't recording conversions. Your bid strategy can't optimize without them.", applyLabel: "View", campaignTypes: "ALL", upliftRange: [5, 20], autoApplyEligible: false, apiEnum: false }),
};

export const OPTIMIZATION_SCORE = {
  /** 0–100%; shown for active Search, Display, Video, App, PMax, Demand Gen and Shopping campaigns. */
  min: 0,
  max: 1,
  campaignTypes: ["SEARCH", "DISPLAY", "VIDEO", "APP", "PERFORMANCE_MAX", "DEMAND_GEN", "SHOPPING"] as GoogleCampaignType[],
  /** Uplifts can sum > 100 because applying one can make others unnecessary. */
  upliftsCanExceed100: true,
  /** Applying OR dismissing all recommendations brings the score to 100%. */
  dismissRaisesScore: true,
  /** Account score = spend-weighted average of campaign scores (sim). */
  accountAggregation: "SPEND_WEIGHTED",
  /** Dismissed recommendations may reappear if relevant again (sim: after 30 days). */
  reappearAfterDays: 30,
  cite: { source: "optimizationScore", verified: VERIFIED } satisfies Cited,
} as const;
