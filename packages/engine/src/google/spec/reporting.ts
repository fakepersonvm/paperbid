// OWNER: google-spec. Reporting contract between google-delivery (writes StatRows) and google ui-manage (reads them):
// metric keys, column definitions, segments, date ranges, auction insights, default column sets.
// Sources: SOURCES.columns, SOURCES.segments, SOURCES.dateRanges, SOURCES.auctionInsights, SOURCES.searchTerms. Verified 2026-11.

import { VERIFIED, type Cited } from "./sources.ts";

/**
 * Raw metric keys stored on Google StatRow.metrics. All are additive across rows (sum), except auctionInsight rows.
 * Conversions are fractional (data-driven attribution) and by interaction date unless the key says by_conv_time.
 */
export const GOOGLE_METRIC_KEYS = [
  "impressions",
  "clicks",
  "interactions", // clicks + engagements + views depending on format
  "engagements",
  "spend", // "Cost"
  "video_views",
  "video_q25",
  "video_q50",
  "video_q75",
  "video_q100",
  "conversions", // primary actions in selected goals, by interaction time
  "conversion_value",
  "all_conversions",
  "all_conversions_value",
  "view_through_conversions",
  "conversions_by_conv_time",
  "conversion_value_by_conv_time",
  "new_customer_conversions",
  "new_customer_conversion_value",
  "phone_calls",
  "phone_impressions",
  "top_impressions", // impressions shown above organic results
  "abs_top_impressions", // impressions in the very first ad slot
  "search_eligible_impressions", // denominator for Search impr. share (impressions + lost)
  "search_lost_budget_impressions",
  "search_lost_rank_impressions",
  "search_top_eligible_impressions",
  "search_abs_top_eligible_impressions",
  "search_exact_eligible_impressions", // exact-match denominator (Search exact match IS)
  "search_exact_impressions",
  "content_eligible_impressions",
  "content_lost_budget_impressions",
  "content_lost_rank_impressions",
  "invalid_clicks",
  "unique_users", // reach (video/DG), not additive across days: delivery writes per-day; UI shows "—" for multi-day unless provided
] as const;
export type GoogleMetricKey = (typeof GOOGLE_METRIC_KEYS)[number];

export type ColumnFormat = "int" | "decimal" | "money" | "percent" | "ratio" | "text";

export interface ColumnSpec {
  id: string;
  /** Column header as shown in Google Ads. */
  label: string;
  /** Column picker group ("Performance", "Conversions", "Competitive metrics", "Attributes", "Video", ...). */
  group: "Performance" | "Conversions" | "Competitive metrics" | "Attributes" | "Video" | "Call details" | "Quality Score" | "Attribution";
  format: ColumnFormat;
  /** Raw metric (sum) or formula over raw metric sums. null for attribute columns. */
  formula: string | null;
  description: string;
}

const c = (id: string, label: string, group: ColumnSpec["group"], format: ColumnFormat, formula: string | null, description: string): ColumnSpec => ({ id, label, group, format, formula, description });

/** Column catalog. Formula grammar: metric keys, + - * /, parentheses. Divide-by-zero renders "—". */
export const COLUMNS: readonly ColumnSpec[] = [
  c("impressions", "Impr.", "Performance", "int", "impressions", "How often your ad was shown"),
  c("clicks", "Clicks", "Performance", "int", "clicks", "Number of clicks"),
  c("ctr", "CTR", "Performance", "percent", "clicks / impressions", "Clicks divided by impressions"),
  c("avgCpc", "Avg. CPC", "Performance", "money", "spend / clicks", "Average amount you've been charged for a click"),
  c("cost", "Cost", "Performance", "money", "spend", "Sum of your cost-per-click and cost-per-thousand impressions spend"),
  c("interactions", "Interactions", "Performance", "int", "interactions", "Main action associated with your ad format (clicks, engagements, views)"),
  c("interactionRate", "Interaction rate", "Performance", "percent", "interactions / impressions", "Interactions divided by impressions"),
  c("avgCost", "Avg. cost", "Performance", "money", "spend / interactions", "Average amount you pay per interaction"),
  c("avgCpm", "Avg. CPM", "Performance", "money", "spend / impressions * 1000", "Average cost per 1,000 impressions"),
  c("engagements", "Engagements", "Performance", "int", "engagements", "Engagements with your ad"),
  c("invalidClicks", "Invalid clicks", "Performance", "int", "invalid_clicks", "Clicks Google considers illegitimate (not charged)"),
  c("conversions", "Conversions", "Conversions", "decimal", "conversions", "Conversions from primary actions in your selected goals"),
  c("costPerConv", "Cost / conv.", "Conversions", "money", "spend / conversions", "Cost divided by conversions"),
  c("convRate", "Conv. rate", "Conversions", "percent", "conversions / interactions", "Conversions divided by interactions"),
  c("convValue", "Conv. value", "Conversions", "money", "conversion_value", "Total value of conversions"),
  c("convValuePerCost", "Conv. value / cost", "Conversions", "ratio", "conversion_value / spend", "Conversion value divided by cost (ROAS)"),
  c("valuePerConv", "Value / conv.", "Conversions", "money", "conversion_value / conversions", "Average conversion value"),
  c("allConv", "All conv.", "Conversions", "decimal", "all_conversions", "All conversions including secondary actions"),
  c("allConvValue", "All conv. value", "Conversions", "money", "all_conversions_value", "Value of all conversions"),
  c("costPerAllConv", "Cost / all conv.", "Conversions", "money", "spend / all_conversions", "Cost divided by all conversions"),
  c("viewThroughConv", "View-through conv.", "Conversions", "int", "view_through_conversions", "Conversions after an impression without interaction"),
  c("convByConvTime", "Conversions (by conv. time)", "Conversions", "decimal", "conversions_by_conv_time", "Conversions reported on the date they happened"),
  c("convValueByConvTime", "Conv. value (by conv. time)", "Conversions", "money", "conversion_value_by_conv_time", "Conversion value reported on the date conversions happened"),
  c("newCustomerConv", "New customer conv.", "Conversions", "decimal", "new_customer_conversions", "Conversions from new customers"),
  c("newCustomerConvValue", "New customer conv. value", "Conversions", "money", "new_customer_conversion_value", "Value of conversions from new customers"),
  c("searchImprShare", "Search impr. share", "Competitive metrics", "percent", "impressions / search_eligible_impressions", "Impressions you received divided by the estimated number you were eligible to receive"),
  c("searchLostIsBudget", "Search lost IS (budget)", "Competitive metrics", "percent", "search_lost_budget_impressions / search_eligible_impressions", "Share of impressions lost because of budget"),
  c("searchLostIsRank", "Search lost IS (rank)", "Competitive metrics", "percent", "search_lost_rank_impressions / search_eligible_impressions", "Share of impressions lost because of low Ad Rank"),
  c("searchTopIs", "Search top IS", "Competitive metrics", "percent", "top_impressions / search_top_eligible_impressions", "Impressions in the top location divided by eligible top impressions"),
  c("searchAbsTopIs", "Search abs. top IS", "Competitive metrics", "percent", "abs_top_impressions / search_abs_top_eligible_impressions", "Impressions in the absolute top location divided by eligible ones"),
  c("searchExactMatchIs", "Search exact match IS", "Competitive metrics", "percent", "search_exact_impressions / search_exact_eligible_impressions", "Impression share for searches that exactly match your keywords"),
  c("imprTopPct", "Impr. (Top) %", "Competitive metrics", "percent", "top_impressions / impressions", "Percent of impressions shown above organic results"),
  c("imprAbsTopPct", "Impr. (Abs. Top) %", "Competitive metrics", "percent", "abs_top_impressions / impressions", "Percent of impressions shown as the very first ad"),
  c("displayImprShare", "Display impr. share", "Competitive metrics", "percent", "impressions / content_eligible_impressions", "Display Network impression share"),
  c("videoViews", "Views", "Video", "int", "video_views", "Number of times people watched or engaged with your video ad"),
  c("viewRate", "View rate", "Video", "percent", "video_views / impressions", "Views divided by impressions"),
  c("avgCpv", "Avg. CPV", "Video", "money", "spend / video_views", "Average cost per view"),
  c("videoQ25", "Video played to 25%", "Video", "percent", "video_q25 / impressions", "Share of impressions where the video played to 25%"),
  c("videoQ50", "Video played to 50%", "Video", "percent", "video_q50 / impressions", "Share played to 50%"),
  c("videoQ75", "Video played to 75%", "Video", "percent", "video_q75 / impressions", "Share played to 75%"),
  c("videoQ100", "Video played to 100%", "Video", "percent", "video_q100 / impressions", "Share played to 100%"),
  c("phoneCalls", "Phone calls", "Call details", "int", "phone_calls", "Calls from your ads"),
  c("phoneImpressions", "Phone impr.", "Call details", "int", "phone_impressions", "Times your phone number was shown"),
  c("phoneThroughRate", "PTR", "Call details", "percent", "phone_calls / phone_impressions", "Phone-through rate"),
  c("qualityScore", "Quality Score", "Quality Score", "int", null, "Keyword Quality Score 1–10"),
  c("expectedCtr", "Exp. CTR", "Quality Score", "text", null, "Expected clickthrough rate"),
  c("adRelevance", "Ad relevance", "Quality Score", "text", null, "Ad relevance"),
  c("landingPageExp", "Landing page exp.", "Quality Score", "text", null, "Landing page experience"),
  c("optimizationScore", "Optimization score", "Attributes", "percent", null, "Estimate of how well your campaign is set to perform"),
  c("budget", "Budget", "Attributes", "money", null, "Average daily budget or campaign total budget"),
  c("bidStrategyType", "Bid strategy type", "Attributes", "text", null, "Bid strategy and its status"),
  c("campaignType", "Campaign type", "Attributes", "text", null, "Campaign type"),
  c("status", "Status", "Attributes", "text", null, "Serving status"),
  c("maxCpc", "Max. CPC", "Attributes", "money", null, "Maximum cost per click bid"),
  c("firstPageBid", "First page bid (est.)", "Attributes", "money", null, "Estimated bid to show on the first page"),
  c("topOfPageBid", "Top of page bid (est.)", "Attributes", "money", null, "Estimated bid to show above organic results"),
  c("firstPositionBid", "First position bid (est.)", "Attributes", "money", null, "Estimated bid to show in the first position"),
  c("adStrength", "Ad strength", "Attributes", "text", null, "Ad Strength of the ad or asset group"),
  c("policyDetails", "Policy details", "Attributes", "text", null, "Why an ad or asset isn't Eligible"),
];

/** Default column sets per table (column ids in order) — match Google's out-of-the-box "Performance" view. */
export const DEFAULT_COLUMNS = {
  campaigns: ["status", "budget", "optimizationScore", "campaignType", "impressions", "interactions", "interactionRate", "avgCost", "cost", "bidStrategyType", "conversions", "costPerConv", "convRate"],
  adGroups: ["status", "impressions", "interactions", "interactionRate", "avgCost", "cost", "conversions", "costPerConv", "convRate"],
  ads: ["status", "adStrength", "impressions", "clicks", "ctr", "avgCpc", "cost", "conversions", "costPerConv", "convRate"],
  assetGroups: ["status", "adStrength", "impressions", "interactions", "cost", "conversions", "costPerConv", "convValue"],
  keywords: ["status", "maxCpc", "impressions", "clicks", "ctr", "avgCpc", "cost", "convRate", "conversions", "costPerConv"],
  searchTerms: ["impressions", "clicks", "ctr", "avgCpc", "cost", "convRate", "conversions", "costPerConv"],
  assets: ["status", "impressions", "clicks", "ctr", "cost", "conversions"],
  products: ["impressions", "clicks", "ctr", "avgCpc", "cost", "conversions", "convValue", "convValuePerCost"],
  placements: ["impressions", "interactions", "cost", "conversions"],
  audiences: ["impressions", "interactions", "cost", "conversions", "costPerConv"],
  demographics: ["impressions", "interactions", "cost", "conversions"],
  landingPages: ["impressions", "clicks", "ctr", "cost", "conversions"],
} as const;

/** Saved column sets in the column picker. */
export const COLUMN_PRESETS = [
  { id: "PERFORMANCE", label: "Performance", columns: DEFAULT_COLUMNS.campaigns },
  { id: "CONVERSIONS", label: "Conversions", columns: ["conversions", "costPerConv", "convRate", "convValue", "convValuePerCost", "allConv", "allConvValue", "viewThroughConv"] },
  { id: "COMPETITIVE", label: "Competitive metrics", columns: ["searchImprShare", "searchLostIsBudget", "searchLostIsRank", "searchTopIs", "searchAbsTopIs", "imprTopPct", "imprAbsTopPct"] },
  { id: "VIDEO", label: "Video", columns: ["impressions", "videoViews", "viewRate", "avgCpv", "videoQ25", "videoQ50", "videoQ75", "videoQ100"] },
] as const;

/** Segment menu ("Segment" button). `key` = GoogleStatSegment key, or "date:*" computed from StatRow.date. */
export const SEGMENTS = [
  { group: "Time", id: "day", label: "Day", key: "date:day" },
  { group: "Time", id: "week", label: "Week", key: "date:week" },
  { group: "Time", id: "month", label: "Month", key: "date:month" },
  { group: "Time", id: "quarter", label: "Quarter", key: "date:quarter" },
  { group: "Time", id: "year", label: "Year", key: "date:year" },
  { group: "Time", id: "dayOfWeek", label: "Day of the week", key: "date:dayOfWeek" },
  { group: "Time", id: "hour", label: "Hour of day", key: "hour" },
  { group: "Network", id: "network", label: "Network (with search partners)", key: "network" },
  { group: "Device", id: "device", label: "Device", key: "device" },
  { group: "Top vs. Other", id: "slot", label: "Top vs. Other", key: "slot" },
  { group: "Conversions", id: "conversionAction", label: "Conversion action", key: "conversionActionId" },
  { group: "Conversions", id: "conversionCategory", label: "Conversion category", key: "conversionCategory" },
  { group: "Conversions", id: "customerType", label: "New vs. returning customers", key: "customerType" },
  { group: "Ad format", id: "adFormat", label: "Ad format (video)", key: "adFormat" },
] as const;

export const NETWORK_SEGMENT_LABELS = {
  SEARCH: "Google search",
  SEARCH_PARTNERS: "Search partners",
  DISPLAY: "Display Network",
  YOUTUBE: "YouTube",
  DISCOVER: "Discover",
  GMAIL: "Gmail",
  MAPS: "Maps",
  SHOPPING: "Shopping",
  CROSS_NETWORK: "Cross-network",
} as const;

export const SLOT_SEGMENT_LABELS = {
  SEARCH_TOP: "Google search: Top",
  SEARCH_OTHER: "Google search: Other",
  SEARCH_PARTNER_TOP: "Search partners: Top",
  SEARCH_PARTNER_OTHER: "Search partners: Other",
  CONTENT: "Display Network",
  YOUTUBE_SEARCH: "YouTube search",
  YOUTUBE_WATCH: "YouTube videos",
} as const;

/** Date range picker presets. Weeks start Sunday in US accounts ("This week (Sun – Today)"). */
export const DATE_RANGE_PRESETS = [
  { id: "TODAY", label: "Today" },
  { id: "YESTERDAY", label: "Yesterday" },
  { id: "THIS_WEEK_SUN_TODAY", label: "This week (Sun – Today)" },
  { id: "LAST_7_DAYS", label: "Last 7 days" },
  { id: "LAST_WEEK_SUN_SAT", label: "Last week (Sun – Sat)" },
  { id: "LAST_BUSINESS_WEEK", label: "Last business week (Mon – Fri)" },
  { id: "LAST_14_DAYS", label: "Last 14 days" },
  { id: "THIS_MONTH", label: "This month" },
  { id: "LAST_30_DAYS", label: "Last 30 days" },
  { id: "LAST_MONTH", label: "Last month" },
  { id: "LAST_90_DAYS", label: "Last 90 days" },
  { id: "ALL_TIME", label: "All time" },
  { id: "CUSTOM", label: "Custom" },
] as const;
export type DateRangePreset = (typeof DATE_RANGE_PRESETS)[number]["id"];
/** Default range for tables. "Last 7 days" excludes today in Google Ads. */
export const DEFAULT_DATE_RANGE: DateRangePreset = "LAST_30_DAYS";

export const COMPARE_OPTIONS = [
  { id: "PREVIOUS_PERIOD", label: "Previous period" },
  { id: "SAME_PERIOD_LAST_YEAR", label: "Same period last year" },
  { id: "CUSTOM", label: "Custom" },
] as const;

/** Auction insights. Rows: grain "auctionInsight", keys.domain. Metrics are shares 0..1 weighted by `eligible`. */
export const GOOGLE_AUCTION_INSIGHT_METRICS = {
  search: [
    { key: "impression_share", label: "Impression share" },
    { key: "overlap_rate", label: "Overlap rate" },
    { key: "position_above_rate", label: "Position above rate" },
    { key: "top_of_page_rate", label: "Top of page rate" },
    { key: "abs_top_of_page_rate", label: "Abs. Top of page rate" },
    { key: "outranking_share", label: "Outranking share" },
  ],
  shopping: [
    { key: "impression_share", label: "Impression share" },
    { key: "overlap_rate", label: "Overlap rate" },
    { key: "outranking_share", label: "Outranking share" },
  ],
  /** Weight metric for averaging across days. */
  weightKey: "eligible",
  /** Self row uses keys.domain = "You". Competitors need ≥10% overlap... sim threshold for appearing: */
  minOverlapToShow: 0.05,
  cite: { source: "auctionInsights", verified: VERIFIED } satisfies Cited,
} as const;

/** Search terms report specifics. */
export const SEARCH_TERMS_REPORT = {
  /** "Match type" column = search term match type (how the term matched the keyword). */
  matchTypeLabels: { EXACT: "Exact match", EXACT_CLOSE_VARIANT: "Exact match (close variant)", PHRASE: "Phrase match", PHRASE_CLOSE_VARIANT: "Phrase match (close variant)", BROAD: "Broad match", AI_MAX: "AI Max", PERFORMANCE_MAX: "Performance Max", DSA: "Dynamic Search Ads" },
  /** "Added/Excluded" column. */
  statusLabels: { ADDED: "Added", EXCLUDED: "Excluded", ADDED_EXCLUDED: "Added/Excluded", NONE: "None" },
  /** AI Max "Source" column. */
  sourceLabels: { KEYWORD: "Keyword", AI_MAX_BROAD_MATCH: "Broad match (AI Max)", AI_MAX_KEYWORDLESS: "Keywordless (AI Max)", PMAX: "Performance Max", DSA: "Dynamic Search Ads" },
  /** Privacy threshold: terms searched by too few people are hidden; totals row "Other search terms". */
  otherTermsLabel: "Other search terms",
  /** Sim privacy threshold: a term needs this many impressions in the selected range to be listed. */
  minImpressionsToShow: 10,
  cite: { source: "searchTerms", verified: VERIFIED } satisfies Cited,
} as const;
