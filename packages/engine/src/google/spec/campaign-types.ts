// OWNER: google-spec. Campaign objectives, campaign types, subtypes and what each type allows.
// Sources: SOURCES.objectives, SOURCES.pmaxAbout, SOURCES.demandGen, SOURCES.videoCampaigns, SOURCES.appCampaigns,
// SOURCES.shopping, SOURCES.displayToDemandGen. Verified 2026-11.

import type {
  GoogleAdGroupType,
  GoogleAdType,
  GoogleBidStrategyType,
  GoogleCampaignSubtype,
  GoogleCampaignType,
  GoogleNetwork,
  GoogleObjective,
} from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

export interface ObjectiveSpec {
  id: GoogleObjective;
  /** Card title in "Choose your objective". */
  label: string;
  description: string;
  /** Campaign types offered for this objective, in the order the creation flow lists them. */
  campaignTypes: GoogleCampaignType[];
  /** Conversion goal categories suggested on the "Use these conversion goals" step. */
  suggestedGoalCategories: string[];
  cite: Cited;
}

/** "What's your objective for this campaign?" Order matches the UI. */
export const OBJECTIVES: readonly ObjectiveSpec[] = [
  {
    id: "SALES",
    label: "Sales",
    description: "Drive sales online, in app, by phone or in store",
    campaignTypes: ["PERFORMANCE_MAX", "SEARCH", "SHOPPING", "DEMAND_GEN", "VIDEO", "DISPLAY"],
    suggestedGoalCategories: ["PURCHASE", "ADD_TO_CART", "BEGIN_CHECKOUT", "SUBSCRIBE_PAID"],
    cite: { source: "objectives", verified: VERIFIED },
  },
  {
    id: "LEADS",
    label: "Leads",
    description: "Get leads and other conversions by encouraging customers to take action",
    campaignTypes: ["PERFORMANCE_MAX", "SEARCH", "SHOPPING", "DEMAND_GEN", "VIDEO", "DISPLAY", "LOCAL_SERVICES"],
    suggestedGoalCategories: ["SUBMIT_LEAD_FORM", "CONTACT", "PHONE_CALL_LEAD", "BOOK_APPOINTMENT", "SIGNUP", "REQUEST_QUOTE"],
    cite: { source: "objectives", verified: VERIFIED },
  },
  {
    id: "WEBSITE_TRAFFIC",
    label: "Website traffic",
    description: "Get the right people to visit your website",
    campaignTypes: ["SEARCH", "SHOPPING", "DEMAND_GEN", "VIDEO", "DISPLAY"],
    suggestedGoalCategories: ["PAGE_VIEW", "ENGAGEMENT"],
    cite: { source: "objectives", verified: VERIFIED, note: "PMax is not offered for Website traffic" },
  },
  {
    id: "APP_PROMOTION",
    label: "App promotion",
    description: "Get more installs, engagement and pre-registration for your app",
    campaignTypes: ["APP"],
    suggestedGoalCategories: ["DOWNLOAD", "ENGAGEMENT"],
    cite: { source: "objectives", verified: VERIFIED },
  },
  {
    id: "YOUTUBE_REACH_VIEWS_ENGAGEMENTS",
    label: "YouTube reach, views and engagements",
    description: "Reach a broad audience and build interest in your products or brand on YouTube",
    campaignTypes: ["VIDEO", "DEMAND_GEN", "DISPLAY"],
    suggestedGoalCategories: [],
    cite: { source: "objectives", verified: VERIFIED, note: "Renamed from 'Awareness and consideration'" },
  },
  {
    id: "LOCAL_STORE_VISITS",
    label: "Local store visits and promotions",
    description: "Drive visits to local stores, including restaurants and dealerships",
    campaignTypes: ["PERFORMANCE_MAX"],
    suggestedGoalCategories: ["STORE_VISIT", "GET_DIRECTIONS"],
    cite: { source: "objectives", verified: VERIFIED, note: "Not listed on the current objectives article; kept because it still appears for store-goal accounts" },
  },
  {
    id: "NONE",
    label: "Create a campaign without guidance",
    description: "You'll choose a campaign next",
    campaignTypes: ["SEARCH", "PERFORMANCE_MAX", "DEMAND_GEN", "SHOPPING", "VIDEO", "DISPLAY", "APP", "LOCAL_SERVICES"],
    suggestedGoalCategories: [],
    cite: { source: "objectives", verified: VERIFIED },
  },
];

export interface SubtypeSpec {
  id: GoogleCampaignSubtype;
  label: string;
  description: string;
  bidStrategies: GoogleBidStrategyType[];
  defaultAdGroupType: GoogleAdGroupType;
  adTypes: GoogleAdType[];
}

export interface CampaignTypeSpec {
  id: GoogleCampaignType;
  /** Card label in "Select a campaign type". */
  label: string;
  description: string;
  /** Where ads can show. */
  networks: GoogleNetwork[];
  subtypes: SubtypeSpec[];
  /** Bid strategies available (for STANDARD subtype; see subtypes for video/app). */
  bidStrategies: GoogleBidStrategyType[];
  /** Pre-selected strategy in the bidding step. */
  defaultBidStrategy: GoogleBidStrategyType;
  /** Bidding "focus" options shown in the creation flow, in order. */
  biddingFocusOptions: Array<"CONVERSIONS" | "CONVERSION_VALUE" | "CLICKS" | "IMPRESSION_SHARE" | "VIEWS" | "REACH" | "INSTALLS" | "IN_APP_ACTIONS">;
  /** Uses ad groups (false for PMax, which uses asset groups). */
  hasAdGroups: boolean;
  hasAssetGroups: boolean;
  supportsKeywords: boolean;
  supportsNegativeKeywords: boolean;
  supportsAdSchedule: boolean;
  supportsSharedBudget: boolean;
  supportsTotalBudget: boolean;
  supportsPortfolioStrategies: boolean;
  supportsExperiments: boolean;
  /** Requires a linked Merchant Center account (Shopping); optional for PMax / Demand Gen. */
  merchantCenter: "REQUIRED" | "OPTIONAL" | "NONE";
  /** Requires at least one primary conversion action for Smart Bidding defaults. */
  requiresConversionTracking: boolean;
  /** Creation flow steps (ui-create uses these as wizard step ids, labels in spec/navigation.ts). */
  creationSteps: string[];
  /** Max per account (null = shares the 10,000 campaign limit). */
  maxPerAccount: number | null;
  /** True when the sim still lets you create it (Display stays creatable until Google announces a cut-off date). */
  creatable: boolean;
  /** Notice banner shown in creation (e.g. Display -> Demand Gen migration). */
  notice: string | null;
  cite: Cited;
}

const SEARCH_ADS: GoogleAdType[] = ["RESPONSIVE_SEARCH_AD"];

export const CAMPAIGN_TYPES: Record<GoogleCampaignType, CampaignTypeSpec> = {
  SEARCH: {
    id: "SEARCH",
    label: "Search",
    description: "Reach people interested in your products and services with text ads on Google Search",
    networks: ["SEARCH", "SEARCH_PARTNERS", "DISPLAY"],
    subtypes: [
      {
        id: "STANDARD",
        label: "Standard",
        description: "Text ads on Google Search results",
        bidStrategies: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "MAXIMIZE_CLICKS", "TARGET_IMPRESSION_SHARE", "MANUAL_CPC"],
        defaultAdGroupType: "SEARCH_STANDARD",
        adTypes: SEARCH_ADS,
      },
    ],
    bidStrategies: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "MAXIMIZE_CLICKS", "TARGET_IMPRESSION_SHARE", "MANUAL_CPC"],
    defaultBidStrategy: "MAXIMIZE_CONVERSIONS",
    biddingFocusOptions: ["CONVERSIONS", "CONVERSION_VALUE", "CLICKS", "IMPRESSION_SHARE"],
    hasAdGroups: true,
    hasAssetGroups: false,
    supportsKeywords: true,
    supportsNegativeKeywords: true,
    supportsAdSchedule: true,
    supportsSharedBudget: true,
    supportsTotalBudget: true,
    supportsPortfolioStrategies: true,
    supportsExperiments: true,
    merchantCenter: "NONE",
    requiresConversionTracking: false,
    creationSteps: ["objective", "type", "goals", "name", "bidding", "settings", "aiMax", "keywordsAndAds", "assets", "budget", "review"],
    maxPerAccount: null,
    creatable: true,
    notice: null,
    cite: { source: "objectives", verified: VERIFIED },
  },
  PERFORMANCE_MAX: {
    id: "PERFORMANCE_MAX",
    label: "Performance Max",
    description: "Reach audiences across all of Google with a single campaign",
    networks: ["SEARCH", "SHOPPING", "YOUTUBE", "DISPLAY", "DISCOVER", "GMAIL", "MAPS", "SEARCH_PARTNERS"],
    subtypes: [
      {
        id: "STANDARD",
        label: "Standard",
        description: "Goal-based campaign across all Google channels",
        bidStrategies: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE"],
        defaultAdGroupType: "SEARCH_STANDARD",
        adTypes: [],
      },
    ],
    bidStrategies: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE"],
    defaultBidStrategy: "MAXIMIZE_CONVERSIONS",
    biddingFocusOptions: ["CONVERSIONS", "CONVERSION_VALUE"],
    hasAdGroups: false,
    hasAssetGroups: true,
    supportsKeywords: false,
    supportsNegativeKeywords: true,
    supportsAdSchedule: true,
    supportsSharedBudget: false,
    supportsTotalBudget: true,
    supportsPortfolioStrategies: true,
    supportsExperiments: true,
    merchantCenter: "OPTIONAL",
    requiresConversionTracking: true,
    creationSteps: ["objective", "type", "goals", "name", "merchant", "bidding", "settings", "assetGroup", "budget", "review"],
    maxPerAccount: 100,
    creatable: true,
    notice: null,
    cite: { source: "pmaxAbout", verified: VERIFIED },
  },
  DEMAND_GEN: {
    id: "DEMAND_GEN",
    label: "Demand Gen",
    description: "Drive demand and conversions on YouTube, Discover, Gmail and the Display Network with image and video ads",
    networks: ["YOUTUBE", "DISCOVER", "GMAIL", "DISPLAY", "MAPS"],
    subtypes: [
      {
        id: "STANDARD",
        label: "Standard",
        description: "Image, carousel, video and product ads",
        bidStrategies: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "MAXIMIZE_CLICKS", "TARGET_CPC"],
        defaultAdGroupType: "DEMAND_GEN",
        adTypes: ["DEMAND_GEN_MULTI_ASSET_AD", "DEMAND_GEN_CAROUSEL_AD", "DEMAND_GEN_VIDEO_RESPONSIVE_AD", "DEMAND_GEN_PRODUCT_AD"],
      },
    ],
    bidStrategies: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "MAXIMIZE_CLICKS", "TARGET_CPC"],
    defaultBidStrategy: "MAXIMIZE_CONVERSIONS",
    biddingFocusOptions: ["CONVERSIONS", "CONVERSION_VALUE", "CLICKS"],
    hasAdGroups: true,
    hasAssetGroups: false,
    supportsKeywords: false,
    supportsNegativeKeywords: false,
    supportsAdSchedule: true,
    supportsSharedBudget: false,
    supportsTotalBudget: true,
    supportsPortfolioStrategies: false,
    supportsExperiments: true,
    merchantCenter: "OPTIONAL",
    requiresConversionTracking: false,
    creationSteps: ["objective", "type", "goals", "name", "bidding", "budgetAndDates", "settings", "adGroup", "ads", "review"],
    maxPerAccount: null,
    creatable: true,
    notice: "Display is managed at the ad group level in Demand Gen from the week of December 1, 2026.",
    cite: { source: "demandGen", verified: VERIFIED, note: "Target CPC for Demand Gen (2025 launch) not re-verified in Help Center; Display opt-out moved to ad group per SOURCES.demandGenDisplayDec2026" },
  },
  SHOPPING: {
    id: "SHOPPING",
    label: "Shopping",
    description: "Promote your products from Merchant Center on Google Search, Shopping and more",
    networks: ["SEARCH", "SHOPPING", "SEARCH_PARTNERS", "YOUTUBE", "DISCOVER", "GMAIL"],
    subtypes: [
      {
        id: "STANDARD",
        label: "Standard Shopping campaign",
        description: "Product ads with manual control over product groups and bids",
        bidStrategies: ["MAXIMIZE_CONVERSION_VALUE", "TARGET_ROAS", "MAXIMIZE_CLICKS", "MANUAL_CPC"],
        defaultAdGroupType: "SHOPPING_PRODUCT_ADS",
        adTypes: ["SHOPPING_PRODUCT_AD"],
      },
    ],
    bidStrategies: ["MAXIMIZE_CONVERSION_VALUE", "TARGET_ROAS", "MAXIMIZE_CLICKS", "MANUAL_CPC"],
    defaultBidStrategy: "MAXIMIZE_CLICKS",
    biddingFocusOptions: ["CONVERSION_VALUE", "CLICKS"],
    hasAdGroups: true,
    hasAssetGroups: false,
    supportsKeywords: false,
    supportsNegativeKeywords: true,
    supportsAdSchedule: true,
    supportsSharedBudget: true,
    supportsTotalBudget: true,
    supportsPortfolioStrategies: true,
    supportsExperiments: true,
    merchantCenter: "REQUIRED",
    requiresConversionTracking: false,
    creationSteps: ["objective", "type", "merchant", "name", "bidding", "settings", "adGroup", "budget", "review"],
    maxPerAccount: null,
    creatable: true,
    notice: null,
    cite: { source: "totalBudgetsFaq", verified: VERIFIED, note: "Shopping bid strategies per total budget FAQ: Target ROAS, Max conv. value, Max clicks, Manual CPC" },
  },
  VIDEO: {
    id: "VIDEO",
    label: "Video",
    description: "Reach and engage viewers on YouTube and across the web",
    networks: ["YOUTUBE", "DISPLAY"],
    subtypes: [
      {
        id: "VIDEO_REACH_EFFICIENT",
        label: "Video reach campaign: Efficient reach",
        description: "Get the most reach for your budget using bumper, skippable in-stream, in-feed and Shorts ads",
        bidStrategies: ["TARGET_CPM"],
        defaultAdGroupType: "VIDEO_EFFICIENT_REACH",
        adTypes: ["VIDEO_RESPONSIVE_AD", "BUMPER_AD", "IN_STREAM_VIDEO_AD"],
      },
      {
        id: "VIDEO_REACH_NON_SKIPPABLE",
        label: "Video reach campaign: Non-skippable reach",
        description: "Reach people with your entire message using 15-second non-skippable in-stream ads",
        bidStrategies: ["TARGET_CPM"],
        defaultAdGroupType: "VIDEO_NON_SKIPPABLE_IN_STREAM",
        adTypes: ["NON_SKIPPABLE_VIDEO_AD", "BUMPER_AD"],
      },
      {
        id: "VIDEO_REACH_TARGET_FREQUENCY",
        label: "Video reach campaign: Target frequency",
        description: "Reach the same people repeatedly with a target weekly frequency",
        bidStrategies: ["TARGET_CPM"],
        defaultAdGroupType: "VIDEO_EFFICIENT_REACH",
        adTypes: ["VIDEO_RESPONSIVE_AD", "BUMPER_AD", "IN_STREAM_VIDEO_AD", "NON_SKIPPABLE_VIDEO_AD"],
      },
      {
        id: "VIDEO_VIEWS",
        label: "Video views campaign",
        description: "Get the most views using skippable in-stream, in-feed and Shorts ads",
        bidStrategies: ["TARGET_CPV"],
        defaultAdGroupType: "VIDEO_RESPONSIVE",
        adTypes: ["VIDEO_RESPONSIVE_AD"],
      },
      {
        id: "VIDEO_SEQUENCE",
        label: "Ad sequence",
        description: "Tell your story by showing ads in a particular order",
        bidStrategies: ["TARGET_CPM"],
        defaultAdGroupType: "VIDEO_TRUE_VIEW_IN_STREAM",
        adTypes: ["IN_STREAM_VIDEO_AD", "BUMPER_AD", "NON_SKIPPABLE_VIDEO_AD"],
      },
    ],
    bidStrategies: ["TARGET_CPM", "TARGET_CPV"],
    defaultBidStrategy: "TARGET_CPM",
    biddingFocusOptions: ["REACH", "VIEWS"],
    hasAdGroups: true,
    hasAssetGroups: false,
    supportsKeywords: true,
    supportsNegativeKeywords: true,
    supportsAdSchedule: true,
    supportsSharedBudget: false,
    supportsTotalBudget: true,
    supportsPortfolioStrategies: false,
    supportsExperiments: true,
    merchantCenter: "NONE",
    requiresConversionTracking: false,
    creationSteps: ["objective", "type", "subtype", "name", "bidding", "budgetAndDates", "settings", "adGroup", "ads", "review"],
    maxPerAccount: null,
    creatable: true,
    notice: "Video action campaigns have been upgraded to Demand Gen. For conversions on YouTube, use Demand Gen.",
    cite: { source: "videoCampaigns", verified: VERIFIED, note: "Conversion-focused video campaigns live in Demand Gen" },
  },
  DISPLAY: {
    id: "DISPLAY",
    label: "Display",
    description: "Reach customers across 3 million sites and apps with engaging creative",
    networks: ["DISPLAY"],
    subtypes: [
      {
        id: "STANDARD",
        label: "Standard",
        description: "Responsive display ads on the Google Display Network",
        bidStrategies: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "MAXIMIZE_CLICKS", "TARGET_CPA", "TARGET_ROAS", "MANUAL_CPC", "TARGET_CPM"],
        defaultAdGroupType: "DISPLAY_STANDARD",
        adTypes: ["RESPONSIVE_DISPLAY_AD"],
      },
    ],
    bidStrategies: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "MAXIMIZE_CLICKS", "TARGET_CPA", "TARGET_ROAS", "MANUAL_CPC", "TARGET_CPM"],
    defaultBidStrategy: "MAXIMIZE_CONVERSIONS",
    biddingFocusOptions: ["CONVERSIONS", "CONVERSION_VALUE", "CLICKS"],
    hasAdGroups: true,
    hasAssetGroups: false,
    supportsKeywords: true, // content keywords
    supportsNegativeKeywords: true,
    supportsAdSchedule: true,
    supportsSharedBudget: true,
    supportsTotalBudget: false,
    supportsPortfolioStrategies: true,
    supportsExperiments: true,
    merchantCenter: "OPTIONAL",
    requiresConversionTracking: false,
    creationSteps: ["objective", "type", "name", "bidding", "settings", "budget", "adGroup", "ads", "review"],
    maxPerAccount: null,
    creatable: true,
    notice: "Display campaigns are moving into Demand Gen. Google hasn't announced the date when new Display campaigns can only be created in Demand Gen; you can upgrade existing ones with the migration tool.",
    // https://support.google.com/google-ads/answer/17051545 (re-read 2026-11-30): the migration tool rolls out in
    // phases from June 2026; "New Google Display Ads campaigns can only be created within Demand Gen" is listed as
    // "Coming later" with no date. The "January 2027" cut-off came from industry press, so the sim doesn't enforce it.
    cite: { source: "displayToDemandGen", verified: VERIFIED, note: "No official cut-off date; creation stays open until Google announces one" },
  },
  APP: {
    id: "APP",
    label: "App",
    description: "Drive app installs and engagement across Google Search, Play, YouTube, Discover and Display",
    networks: ["SEARCH", "YOUTUBE", "DISPLAY", "DISCOVER"],
    subtypes: [
      {
        id: "APP_INSTALLS",
        label: "App installs",
        description: "Get new users to install your app",
        bidStrategies: ["TARGET_CPA", "MAXIMIZE_CONVERSIONS", "TARGET_ROAS"],
        defaultAdGroupType: "APP",
        adTypes: ["APP_AD"],
      },
      {
        id: "APP_ENGAGEMENT",
        label: "App engagement",
        description: "Get existing users to take actions in your app",
        bidStrategies: ["TARGET_CPA", "MAXIMIZE_CONVERSIONS", "TARGET_ROAS"],
        defaultAdGroupType: "APP",
        adTypes: ["APP_ENGAGEMENT_AD"],
      },
      {
        id: "APP_PRE_REGISTRATION",
        label: "App pre-registration (Android only)",
        description: "Get people to pre-register before your app launches on Google Play",
        bidStrategies: ["TARGET_CPA", "MAXIMIZE_CONVERSIONS"],
        defaultAdGroupType: "APP",
        adTypes: ["APP_PRE_REGISTRATION_AD"],
      },
    ],
    bidStrategies: ["TARGET_CPA", "MAXIMIZE_CONVERSIONS", "TARGET_ROAS"],
    defaultBidStrategy: "TARGET_CPA",
    biddingFocusOptions: ["INSTALLS", "IN_APP_ACTIONS"],
    hasAdGroups: true,
    hasAssetGroups: false,
    supportsKeywords: false,
    supportsNegativeKeywords: false,
    supportsAdSchedule: false,
    supportsSharedBudget: false,
    supportsTotalBudget: false,
    supportsPortfolioStrategies: false,
    supportsExperiments: true,
    merchantCenter: "NONE",
    requiresConversionTracking: true,
    creationSteps: ["objective", "type", "subtype", "app", "name", "settings", "budgetAndBidding", "adGroup", "review"],
    maxPerAccount: null,
    creatable: true,
    notice: null,
    cite: { source: "appCampaigns", verified: VERIFIED, note: "App campaigns don't support ad scheduling (SOURCES.budgetPacingSchedule)" },
  },
  LOCAL_SERVICES: {
    id: "LOCAL_SERVICES",
    label: "Local Services",
    description: "Pay only for leads (calls, messages and bookings) from people looking for local services on Google Search and Maps",
    networks: ["SEARCH", "MAPS"],
    subtypes: [
      {
        id: "STANDARD",
        label: "Pay per lead",
        description: "Keywordless ads built from your Business Profile; you're charged for valid leads, not clicks",
        bidStrategies: ["MAXIMIZE_CONVERSIONS"],
        defaultAdGroupType: "SEARCH_STANDARD",
        adTypes: [],
      },
    ],
    // "Manual bidding, such as setting a maximum cost per lead, is discontinued"; one campaign-level Target CPA.
    bidStrategies: ["MAXIMIZE_CONVERSIONS"],
    defaultBidStrategy: "MAXIMIZE_CONVERSIONS",
    biddingFocusOptions: ["CONVERSIONS"],
    hasAdGroups: false,
    hasAssetGroups: false,
    supportsKeywords: false,
    supportsNegativeKeywords: false,
    supportsAdSchedule: true,
    supportsSharedBudget: false,
    supportsTotalBudget: false,
    supportsPortfolioStrategies: false,
    supportsExperiments: false,
    merchantCenter: "NONE",
    requiresConversionTracking: false,
    creationSteps: ["objective", "type", "businessProfile", "name", "serviceArea", "jobTypes", "budgetAndBidding", "review"],
    maxPerAccount: null,
    creatable: true,
    notice: "Local Services Ads now run as campaigns in Google Ads: budgets, targeting and lead replies moved here from the Local Services dashboard. Manual lead disputes are no longer supported.",
    cite: { source: "lsaToPmax", verified: "2026-11-30", note: "US home and storefront services first (Aug 2026), broader rollout late 2026. Modelled as its own type (API AdvertisingChannelType LOCAL_SERVICES); Google describes it as a Performance Max campaign with pay-per-lead goals." },
  },
};

/**
 * Campaign types that can't be created any more (late 2026). Accepted by google.campaign.create only to return the
 * error Google returns, with the replacement.
 */
export const RETIRED_CAMPAIGN_TYPES = {
  SMART: {
    label: "Smart",
    replacement: "PERFORMANCE_MAX",
    message: "New Smart campaigns can no longer be created (since September 23, 2026). Existing Smart campaigns keep running. Create a Performance Max or Search campaign instead.",
    platformCode: "SMART_CAMPAIGN_ERROR.CREATION_FAILED",
    cite: { source: "smartCampaignsApi2026", verified: "2026-11-30", note: "API creation cut-off moved from Aug 5 to Sep 23, 2026; SOURCES.smartToPmax for the Performance Max conversion path. The sim always runs Expert mode, so no Smart campaigns exist to keep serving." } satisfies Cited,
  },
  HOTEL: {
    label: "Hotel",
    replacement: "SEARCH",
    message: "Hotel campaigns are moving to Search campaigns for Travel (starting Q4 2026). New travel campaigns need a Hotel Center or travel feed, which simulated accounts don't have. Hotels can also use Performance Max for travel goals.",
    platformCode: "CAMPAIGN_ERROR.OPERATION_NOT_PERMITTED_FOR_CONTEXT",
    cite: { source: "travelGoalsHelp", verified: "2026-11-30", note: "Help Center banner: 'Starting Q4 2026, Hotel campaigns will migrate to new Search campaigns for Travel.' None of the fictional brands is a travel advertiser." } satisfies Cited,
  },
  TRAVEL: {
    label: "Things to do",
    replacement: "SEARCH",
    message: "Travel campaigns for Things to do are moving to Search campaigns for Travel (starting Q3 2026). They need a Things to do feed in Hotel Center, which simulated accounts don't have.",
    platformCode: "CAMPAIGN_ERROR.OPERATION_NOT_PERMITTED_FOR_CONTEXT",
    cite: { source: "thingsToDo", verified: "2026-11-30", note: "SOURCES.thingsToDo (About Travel campaigns for Things to do) says migration starts Q3 2026." } satisfies Cited,
  },
} as const;
export type RetiredCampaignType = keyof typeof RETIRED_CAMPAIGN_TYPES;
export const RETIRED_CAMPAIGN_TYPE_IDS = ["SMART", "HOTEL", "TRAVEL"] as const satisfies readonly RetiredCampaignType[];

/** Call-only ads (ad type CALL_AD): retired in favor of responsive search ads with call assets. */
export const CALL_ADS = {
  creatable: false,
  /** API: no new CallAdInfo from Jan 1, 2026; Help Center: all creation options removed Feb 2026. */
  creationEnded: "2026-02-01",
  /** Existing call ads stop receiving impressions. */
  servingEnds: "2027-02-01",
  replacement: "Responsive search ad with a call asset",
  cite: { source: "callAdsTransition", verified: "2026-11-30", note: "SOURCES.apiDeprecations lists Jan 1, 2026; the Help Center says February 2026. No sim account can hold an older call ad." } satisfies Cited,
} as const;

/** Every campaign type id, as a tuple for zod enums. */
/**
 * Demand Gen campaign-level Display, from the Google Ads Developer Blog (SOURCES.demandGenDisplayDec2026, Nov 9, 2026):
 * starting the week of December 1, 2026, network_settings.target_content_network can't be set to false on create or
 * update (OPERATION_NOT_PERMITTED_FOR_CONTEXT), new campaigns default to true (before: false, and a campaign-level false
 * overrode the ad groups' Display setting), and existing campaigns set to false are backfilled to true with their ad
 * groups adjusted so serving doesn't change: ALL_CHANNELS becomes ALL_OWNED_AND_OPERATED_CHANNELS, selected channels
 * that include Display turn Display off, and Display-only ad groups are paused (channel controls left as they were).
 */
export const DEMAND_GEN_DISPLAY_CHANGE = {
  /** Monday of the week of December 1, 2026 (account-local date). */
  lockDate: "2026-11-30",
  defaultBefore: false,
  defaultFrom: true,
  cite: { source: "demandGenDisplayDec2026", verified: VERIFIED } satisfies Cited,
} as const;

/** Default target_content_network for a new Demand Gen campaign created on this account-local date. */
export function demandGenDefaultContentNetwork(date: string): boolean {
  return date >= DEMAND_GEN_DISPLAY_CHANGE.lockDate ? DEMAND_GEN_DISPLAY_CHANGE.defaultFrom : DEMAND_GEN_DISPLAY_CHANGE.defaultBefore;
}

export const CAMPAIGN_TYPE_IDS = ["SEARCH", "PERFORMANCE_MAX", "DEMAND_GEN", "SHOPPING", "VIDEO", "DISPLAY", "APP", "LOCAL_SERVICES"] as const satisfies readonly GoogleCampaignType[];

/** Order of cards in "Select a campaign type". */
export const CAMPAIGN_TYPE_ORDER: readonly GoogleCampaignType[] = ["PERFORMANCE_MAX", "SEARCH", "DEMAND_GEN", "VIDEO", "SHOPPING", "DISPLAY", "APP", "LOCAL_SERVICES"];

/** Display label used in tables ("Campaign type" column). */
export const CAMPAIGN_TYPE_LABEL: Record<GoogleCampaignType, string> = {
  SEARCH: "Search",
  PERFORMANCE_MAX: "Performance Max",
  DEMAND_GEN: "Demand Gen",
  SHOPPING: "Shopping",
  VIDEO: "Video",
  DISPLAY: "Display",
  APP: "App",
  LOCAL_SERVICES: "Local Services",
};

export function subtypeSpec(type: GoogleCampaignType, subtype: GoogleCampaignSubtype): SubtypeSpec | undefined {
  return CAMPAIGN_TYPES[type].subtypes.find((s) => s.id === subtype);
}

/** Bid strategies allowed for a campaign type + subtype (falls back to the type list). */
export function allowedBidStrategies(type: GoogleCampaignType, subtype: GoogleCampaignSubtype = "STANDARD"): GoogleBidStrategyType[] {
  return subtypeSpec(type, subtype)?.bidStrategies ?? CAMPAIGN_TYPES[type].bidStrategies;
}

/** Default subtype for a type. */
export function defaultSubtype(type: GoogleCampaignType): GoogleCampaignSubtype {
  return CAMPAIGN_TYPES[type].subtypes[0]!.id;
}
