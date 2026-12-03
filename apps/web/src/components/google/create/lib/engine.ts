// Bridge from the Google ui-create components to the engine's public API (@paperbid/engine): the Google spec
// (google.googleSpec), model helpers (google.googleModel) and types, market keyword helpers and policy types.
// Generated list: every runtime export of google.googleSpec / google.googleModel and every exported Google type.
// OWNER: google ui-create.
import { google, market } from "@paperbid/engine";

export const spec = google.googleSpec;
export const {
  ACCESS_LEVELS,
  ACCOUNT_LIMITS,
  ACTION_OPTIMIZATION,
  ADVERTISER_VERIFICATION,
  BILLING_TIME_ZONE,
  AD_APPROVAL_STATUS,
  AD_GROUP_STATUS,
  AD_RANK,
  AD_SCHEDULE_RULES,
  AD_STRENGTH_LABEL,
  AD_STRENGTH_RANK,
  AGE_RANGES,
  APPEAL_OPTIONS,
  APP_AD_LIMITS,
  ASSET_APPROVAL_STATUS,
  ASSET_PERFORMANCE_LABELS,
  ASSET_SOURCE_LABELS,
  ASSET_TYPES,
  AUDIENCE_SEGMENTS,
  AUDIENCE_SETTING,
  BIDDING_ADJUSTMENTS,
  BID_ADJUSTMENTS,
  BID_LIMITS,
  BID_STRATEGIES,
  BID_STRATEGY_STATUS,
  BRAND_ASSETS,
  BUDGET_GUIDANCE,
  CALLOUT_LIMITS,
  CALLS_TO_ACTION,
  CALL_ADS,
  CALL_ASSET_LIMITS,
  CAMPAIGN_PRIMARY_STATUS,
  CAMPAIGN_REASON_PRECEDENCE,
  CAMPAIGN_STATUS_REASON,
  CAMPAIGN_TYPES,
  CAMPAIGN_TYPE_IDS,
  CAMPAIGN_TYPE_LABEL,
  CAMPAIGN_TYPE_ORDER,
  CLOSE_VARIANTS,
  COLUMNS,
  COLUMN_PRESETS,
  COMPARE_OPTIONS,
  COMPONENT_FOLDERS,
  CONSENT_MODE,
  CONTENT_SUITABILITY,
  CONVERSION_CATEGORIES,
  CONVERSION_DEFAULTS,
  CONVERSION_LAG,
  CONVERSION_ORIGINS,
  CONVERSION_SOURCES,
  CONVERSION_TRACKING_STATUS,
  CREATE_MENU,
  DAILY_BUDGET,
  DATA_SOURCE_TYPES,
  DATE_RANGE_PRESETS,
  DEFAULT_COLUMNS,
  DEFAULT_DATE_RANGE,
  DEMAND_GEN_LIMITS,
  DEVICES,
  EDITORIAL_RULES,
  ENHANCED_CONVERSIONS,
  ENTITY_STATUS_LABEL,
  EXPERIMENT_STATUS,
  FIELD_LIMITS,
  FOCUS_TO_STRATEGY,
  GENDERS,
  GEO_TARGETS,
  GOOGLE_AUCTION_INSIGHT_METRICS,
  GOOGLE_ERRORS,
  GOOGLE_METRIC_KEYS,
  GOOGLE_ROUTES,
  IMAGE_FILE_RULES,
  IMAGE_SPECS,
  INCOME_RANGES,
  KEYWORD_NOT_ELIGIBLE_REASONS,
  KEYWORD_PLANNER,
  KEYWORD_STATUS,
  KEYWORD_TEXT_RULES,
  LANGUAGES,
  LEAD_FORM_LIMITS,
  LEARNING,
  LISTING_DIMENSIONS,
  LISTING_GROUP_RULES,
  LOCAL_SERVICES,
  LOCAL_SERVICES_MODEL,
  LOCATION_OPTIONS,
  MATCH_TYPES,
  MERCHANT_ACCOUNT_ISSUES,
  MERCHANT_ITEM_ISSUES,
  MERCHANT_NAV,
  MERCHANT_PRODUCT_STATUS,
  MERCHANT_TIMING,
  NAV_SECTIONS,
  NEGATIVE_KEYWORDS,
  NETWORK_SEGMENT_LABELS,
  NEW_CUSTOMER_ACQUISITION,
  OBJECTIVES,
  OPTIMIZATION_SCORE,
  PARENTAL_STATUSES,
  PAYMENT_SETTINGS,
  PMAX_AD_STRENGTH_MODEL,
  PMAX_ASSET_GROUP_LIMITS,
  PMAX_CHANNELS,
  PMAX_CONTROLS,
  POLICY_MANAGER,
  POLICY_TOPICS,
  PRICE_LIMITS,
  PRODUCT_ATTRIBUTES,
  PROMOTION_LIMITS,
  QUALITY_SCORE,
  RDA_LIMITS,
  RECOMMENDATION_CATEGORIES,
  RECOMMENDATION_STATUS,
  RECOMMENDATION_TYPES,
  RETIRED_CAMPAIGN_TYPES,
  RETIRED_CAMPAIGN_TYPE_IDS,
  REVIEW_TIMING,
  RSA_AD_STRENGTH_MODEL,
  RSA_LIMITS,
  SEARCH_IMAGE_ASSET_LIMITS,
  SEARCH_TERMS_REPORT,
  SEGMENTS,
  SHARED_BUDGETS,
  SHARED_BUDGET_COMPATIBLE,
  SIM_LIMITS,
  SIM_USER,
  SITELINK_LIMITS,
  SLOT_SEGMENT_LABELS,
  SOURCES,
  STATUS_FILTERS,
  STRUCTURED_SNIPPET_LIMITS,
  SYSTEM_ACTORS,
  TAG_INSTALL_METHODS,
  TARGET_IMPRESSION_SHARE_LOCATIONS,
  TOTAL_BUDGET,
  USER_LIST_RULES,
  VERIFIED,
  VIDEO_AD_LIMITS,
  adApprovalKey,
  allowedBidStrategies,
  bidStrategyLabel,
  competitionLevel,
  defaultSubtype,
  formatErrorMessage,
  navTree,
  parseKeywordNotation,
  platformCode,
  qualityScoreFromComponents,
  roundSearchVolume,
  searchVolumeRange,
  subtypeSpec,
} = google.googleSpec;
export const {
  ID_SHAPES,
  adGroupsOf,
  adStatus,
  adsOf,
  approvedPolicy,
  assertCustomerWritable,
  assetGroupsOf,
  assetLinksOf,
  campaignCriteriaOf,
  campaignFlight,
  campaignPrimaryStatus,
  campaignsOf,
  campaignsUsingBudget,
  campaignsUsingPortfolio,
  customerIdDigits,
  defaultBidStrategyServing,
  defaultBidding,
  defaultCampaignServing,
  defaultTypeSettings,
  diffFields,
  displayTextLength,
  emptyGoogleState,
  ensureCustomer,
  formatKeyword,
  formatMoney,
  fromMicros,
  getAd,
  getAdGroup,
  getAdGroupCriterion,
  getAsset,
  getAssetGroup,
  getBudget,
  getCampaign,
  getCampaignCriterion,
  getCustomer,
  googleFail,
  googleId,
  googleTagId,
  isCurrencyUnit,
  keywordStatus,
  keywordsOf,
  listingGroupsOf,
  maxDailyCharge,
  monthlyChargeLimit,
  monthlyLimitAfterChange,
  normalizeKeyword,
  pendingPolicy,
  pmaxAdStrength,
  recordChange,
  resourceName,
  roundMoney,
  rsaAdStrength,
  signalsOf,
  textLength,
  toMicros,
  validateKeywordText,
} = google.googleModel;
export type GoogleId = google.GoogleId;
export type EntityStatus = google.EntityStatus;
export type RemovableStatus = google.RemovableStatus;
export type GoogleCampaignType = google.GoogleCampaignType;
export type GoogleCampaignSubtype = google.GoogleCampaignSubtype;
export type GoogleObjective = google.GoogleObjective;
export type Device = google.Device;
export type DayOfWeek = google.DayOfWeek;
export type GoogleNetwork = google.GoogleNetwork;
export type PerformanceMaxChannel = google.PerformanceMaxChannel;
export type Money = google.Money;
export type GoogleState = google.GoogleState;
export type GoogleCustomer = google.GoogleCustomer;
export type GoogleAccountSettings = google.GoogleAccountSettings;
export type GoogleTagSetup = google.GoogleTagSetup;
export type GoogleBilling = google.GoogleBilling;
export type GoogleBillingTransaction = google.GoogleBillingTransaction;
export type GoogleAccountAccess = google.GoogleAccountAccess;
export type GoogleAccountAlert = google.GoogleAccountAlert;
export type GoogleCustomerConversionGoal = google.GoogleCustomerConversionGoal;
export type GoogleBudget = google.GoogleBudget;
export type GoogleBiddingAdjustment = google.GoogleBiddingAdjustment;
export type GoogleBidStrategyType = google.GoogleBidStrategyType;
export type TargetImpressionShareLocation = google.TargetImpressionShareLocation;
export type GoogleBidStrategySettings = google.GoogleBidStrategySettings;
export type GoogleCampaignBidding = google.GoogleCampaignBidding;
export type GooglePortfolioBidStrategy = google.GooglePortfolioBidStrategy;
export type GoogleBidStrategyServing = google.GoogleBidStrategyServing;
export type GoogleBidStrategySystemStatus = google.GoogleBidStrategySystemStatus;
export type GoogleBidStrategyStatusReason = google.GoogleBidStrategyStatusReason;
export type GoogleCampaign = google.GoogleCampaign;
export type GoogleCampaignConversionGoals = google.GoogleCampaignConversionGoals;
export type GoogleSearchSettings = google.GoogleSearchSettings;
export type GooglePerformanceMaxSettings = google.GooglePerformanceMaxSettings;
export type GoogleDemandGenSettings = google.GoogleDemandGenSettings;
export type GoogleShoppingSettings = google.GoogleShoppingSettings;
export type GoogleVideoSettings = google.GoogleVideoSettings;
export type GoogleLocalServicesSettings = google.GoogleLocalServicesSettings;
export type GoogleLocalServicesLead = google.GoogleLocalServicesLead;
export type GoogleDisplaySettings = google.GoogleDisplaySettings;
export type GoogleAppSettings = google.GoogleAppSettings;
export type GoogleCampaignServing = google.GoogleCampaignServing;
export type GoogleServingBlocker = google.GoogleServingBlocker;
export type GoogleCampaignPrimaryStatus = google.GoogleCampaignPrimaryStatus;
export type GoogleCampaignPrimaryStatusReason = google.GoogleCampaignPrimaryStatusReason;
export type GoogleAdGroupType = google.GoogleAdGroupType;
export type GoogleAdGroup = google.GoogleAdGroup;
export type GooglePolicyReviewStatus = google.GooglePolicyReviewStatus;
export type GooglePolicyApprovalStatus = google.GooglePolicyApprovalStatus;
export type GooglePolicyTopicEntry = google.GooglePolicyTopicEntry;
export type GooglePolicySummary = google.GooglePolicySummary;
export type GoogleAdType = google.GoogleAdType;
export type RsaHeadlinePin = google.RsaHeadlinePin;
export type RsaDescriptionPin = google.RsaDescriptionPin;
export type AdTextAsset<P extends string = never> = google.AdTextAsset<P>;
export type GoogleAssetPerformanceLabel = google.GoogleAssetPerformanceLabel;
export type GoogleAdStrength = google.GoogleAdStrength;
export type GoogleAdBase<T extends GoogleAdType> = google.GoogleAdBase<T>;
export type GoogleResponsiveSearchAd = google.GoogleResponsiveSearchAd;
export type GoogleExpandedTextAd = google.GoogleExpandedTextAd;
export type GoogleDynamicSearchAd = google.GoogleDynamicSearchAd;
export type GoogleResponsiveDisplayAd = google.GoogleResponsiveDisplayAd;
export type GoogleShoppingProductAd = google.GoogleShoppingProductAd;
export type GoogleVideoAdBase<T extends GoogleAdType> = google.GoogleVideoAdBase<T>;
export type GoogleVideoResponsiveAd = google.GoogleVideoResponsiveAd;
export type GoogleInStreamVideoAd = google.GoogleInStreamVideoAd;
export type GoogleNonSkippableVideoAd = google.GoogleNonSkippableVideoAd;
export type GoogleBumperAd = google.GoogleBumperAd;
export type GoogleInFeedVideoAd = google.GoogleInFeedVideoAd;
export type GoogleDemandGenAdBase<T extends GoogleAdType> = google.GoogleDemandGenAdBase<T>;
export type GoogleDemandGenMultiAssetAd = google.GoogleDemandGenMultiAssetAd;
export type GoogleDemandGenCarouselAd = google.GoogleDemandGenCarouselAd;
export type GoogleDemandGenVideoResponsiveAd = google.GoogleDemandGenVideoResponsiveAd;
export type GoogleDemandGenProductAd = google.GoogleDemandGenProductAd;
export type GoogleAppAd = google.GoogleAppAd;
export type GoogleAd = google.GoogleAd;
export type KeywordMatchType = google.KeywordMatchType;
export type GoogleAgeRange = google.GoogleAgeRange;
export type GoogleGender = google.GoogleGender;
export type GoogleParentalStatus = google.GoogleParentalStatus;
export type GoogleIncomeRange = google.GoogleIncomeRange;
export type GoogleCriterionTarget = google.GoogleCriterionTarget;
export type GoogleCriterionKind = google.GoogleCriterionKind;
export type GoogleKeywordServingStatus = google.GoogleKeywordServingStatus;
export type QualityComponentRating = google.QualityComponentRating;
export type GoogleKeywordQuality = google.GoogleKeywordQuality;
export type GoogleAdGroupCriterion = google.GoogleAdGroupCriterion;
export type GoogleCampaignCriterion = google.GoogleCampaignCriterion;
export type GoogleSharedSetType = google.GoogleSharedSetType;
export type GoogleSharedSet = google.GoogleSharedSet;
export type GoogleSharedCriterion = google.GoogleSharedCriterion;
export type GoogleAssetType = google.GoogleAssetType;
export type GoogleAssetFieldType = google.GoogleAssetFieldType;
export type SimImage = google.SimImage;
export type GoogleAssetData = google.GoogleAssetData;
export type GoogleAsset = google.GoogleAsset;
export type GoogleAssetLink = google.GoogleAssetLink;
export type GoogleAssetGroup = google.GoogleAssetGroup;
export type GoogleListingDimensionKind = google.GoogleListingDimensionKind;
export type GoogleListingGroup = google.GoogleListingGroup;
export type GoogleAssetGroupSignal = google.GoogleAssetGroupSignal;
export type GoogleAudience = google.GoogleAudience;
export type GoogleUserList = google.GoogleUserList;
export type GoogleCustomSegment = google.GoogleCustomSegment;
export type GoogleConversionCategory = google.GoogleConversionCategory;
export type GoogleConversionOrigin = google.GoogleConversionOrigin;
export type GoogleConversionSource = google.GoogleConversionSource;
export type GoogleConversionTrackingStatus = google.GoogleConversionTrackingStatus;
export type GoogleConversionAction = google.GoogleConversionAction;
export type GoogleCustomConversionGoal = google.GoogleCustomConversionGoal;
export type GoogleExperimentType = google.GoogleExperimentType;
export type GoogleExperimentStatus = google.GoogleExperimentStatus;
export type GoogleExperiment = google.GoogleExperiment;
export type GoogleRecommendationType = google.GoogleRecommendationType;
export type GoogleRecommendation = google.GoogleRecommendation;
export type GoogleRecommendationPayload = google.GoogleRecommendationPayload;
export type GoogleLabel = google.GoogleLabel;
export type GoogleChangeResourceType = google.GoogleChangeResourceType;
export type GoogleChangeEvent = google.GoogleChangeEvent;
export type GoogleKeywordPlan = google.GoogleKeywordPlan;
export type GoogleMerchantState = google.GoogleMerchantState;
export type MerchantAccount = google.MerchantAccount;
export type MerchantDataSource = google.MerchantDataSource;
export type MerchantProductStatus = google.MerchantProductStatus;
export type MerchantIssue = google.MerchantIssue;
export type MerchantProduct = google.MerchantProduct;
export type GoogleRuntime = google.GoogleRuntime;
export type GoogleStatGrain = google.GoogleStatGrain;
export type GoogleStatSegment = google.GoogleStatSegment;
export type CountLimit = google.googleSpec.CountLimit;
export type ImageSpec = google.googleSpec.ImageSpec;
export type AssetTypeSpec = google.googleSpec.AssetTypeSpec;
export type BiddingAdjustmentUiStatus = google.googleSpec.BiddingAdjustmentUiStatus;
export type BidStrategySpec = google.googleSpec.BidStrategySpec;
export type ObjectiveSpec = google.googleSpec.ObjectiveSpec;
export type SubtypeSpec = google.googleSpec.SubtypeSpec;
export type CampaignTypeSpec = google.googleSpec.CampaignTypeSpec;
export type RetiredCampaignType = google.googleSpec.RetiredCampaignType;
export type GoogleErrorSpec = google.googleSpec.GoogleErrorSpec;
export type GoogleErrorKey = google.googleSpec.GoogleErrorKey;
export type MatchTypeSpec = google.googleSpec.MatchTypeSpec;
export type GoogleUiTeam = google.googleSpec.GoogleUiTeam;
export type GoogleRoute = google.googleSpec.GoogleRoute;
export type PolicyTopicSpec = google.googleSpec.PolicyTopicSpec;
export type RecommendationCategory = google.googleSpec.RecommendationCategory;
export type RecommendationSpec = google.googleSpec.RecommendationSpec;
export type GoogleMetricKey = google.googleSpec.GoogleMetricKey;
export type ColumnFormat = google.googleSpec.ColumnFormat;
export type ColumnSpec = google.googleSpec.ColumnSpec;
export type DateRangePreset = google.googleSpec.DateRangePreset;
export type SpecSource = google.googleSpec.SpecSource;
export type SourceKey = google.googleSpec.SourceKey;
export type Cited = google.googleSpec.Cited;
export type StatusDisplay = google.googleSpec.StatusDisplay;
export type GeoTarget = google.googleSpec.GeoTarget;
export type LanguageSpec = google.googleSpec.LanguageSpec;
export type AudienceSegmentSpec = google.googleSpec.AudienceSegmentSpec;
export type GoogleIdKind = google.googleModel.GoogleIdKind;
export type GoogleFailOptions = google.googleModel.GoogleFailOptions;
export type ChangeInput = google.googleModel.ChangeInput;
export type DerivedStatus<S extends string, R extends string> = google.googleModel.DerivedStatus<S, R>;
export type AssetGroupCounts = google.googleModel.AssetGroupCounts;
export const { keywordIdeas, getKeywordData, queryVariantsFor } = market;
export type KeywordIdea = market.KeywordIdea;
export type { Brand, Product, ImageAsset, KeywordData, ReviewOutcome, PolicyFinding, AdReviewInput, ISODate, ISODateTime } from "@paperbid/engine";
export { addDays, dateOf, daysBetween } from "@paperbid/engine";
