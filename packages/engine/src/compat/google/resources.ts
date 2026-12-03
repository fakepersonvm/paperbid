// OWNER: api-compat. Google Ads API resource / field registry for the GAQL subset Paperbid serves.
//
// Field names, types and enum values follow the Google Ads API v26 reference
// (https://developers.google.com/google-ads/api/fields/v26/overview, verified 2026-11). REST JSON uses
// lowerCamelCase keys, int64 values are JSON strings, doubles are numbers, money is in micros.
// Values come from the simulated state; where the sim has no data for a field the field is omitted,
// like proto3 JSON omits unset optional fields.

import type { AdAccount, Metrics, SimState } from "../../core/types.ts";
import type {
  GoogleAd,
  GoogleAdGroup,
  GoogleAdGroupCriterion,
  GoogleAsset,
  GoogleAssetGroup,
  GoogleBudget,
  GoogleCampaign,
  GoogleCampaignCriterion,
  GoogleChangeEvent,
  GoogleConversionAction,
  GoogleCustomer,
  GoogleLabel,
  GooglePortfolioBidStrategy,
} from "../../google/types.ts";
import { hash } from "../../core/rng.ts";
import { GEO_TARGETS } from "../../google/spec/targeting.ts";
import { adStatus, campaignFlight, campaignPrimaryStatus, campaignsUsingBudget, customerIdDigits, keywordStatus, toMicros } from "../../google/model.ts";
import { accountDate, accountZone } from "../../core/clock.ts";
import { wallTime } from "../../core/time.ts";

export type FieldType = "STRING" | "INT64" | "INT32" | "DOUBLE" | "BOOLEAN" | "ENUM" | "DATE" | "RESOURCE_NAME" | "MESSAGE";

/** One search-term row (search_term_view). */
export interface SearchTermInfo {
  searchTerm: string;
  matchType: string;
  source: string;
  addedExcluded: string;
  criterionId: string | null;
  keywordText: string | null;
}

/** One geographic_view / user_location_view row. */
export interface GeoInfo {
  /** Geo target constant id of the location (country, state, city...). */
  geoId: number;
  /** Country criterion id the location belongs to (2840 = United States). */
  countryId: number;
  /** GeoTargetingType: where the user was (presence) or what they searched for (interest). */
  locationType: "LOCATION_OF_PRESENCE" | "AREA_OF_INTEREST";
}

/** Country criterion id for a geo target constant (states and cities roll up to their country). */
export function countryOf(geoId: number): number {
  const g = GEO_TARGETS.find((x) => x.id === geoId);
  if (!g || g.type === "Country") return geoId;
  return GEO_TARGETS.find((x) => x.type === "Country" && x.countryCode === g.countryCode)?.id ?? 2840;
}

/** Everything a GAQL row can read from. */
export interface Row {
  state: SimState;
  customerId: string;
  customer: GoogleCustomer | null;
  account: AdAccount | null;
  campaign?: GoogleCampaign;
  budget?: GoogleBudget;
  adGroup?: GoogleAdGroup;
  criterion?: GoogleAdGroupCriterion;
  ad?: GoogleAd;
  assetGroup?: GoogleAssetGroup;
  term?: SearchTermInfo;
  bidStrategy?: GooglePortfolioBidStrategy;
  asset?: GoogleAsset;
  conversionAction?: GoogleConversionAction;
  campaignCriterion?: GoogleCampaignCriterion;
  label?: GoogleLabel;
  /** geographic_view / user_location_view row: the targeted location the traffic is attributed to. */
  geo?: GeoInfo;
  /** change_event row. */
  changeEvent?: GoogleChangeEvent;
  /** landing_page_view row. */
  landingPage?: { url: string };
  /** Segment values (engine keys: day, device, network, hour, conversionAction). */
  seg: Record<string, string>;
  /** Raw engine metrics (null for attribute-only rows). */
  m: Metrics | null;
}

export interface FieldDef {
  name: string;
  type: FieldType;
  repeated?: boolean;
  enumValues?: readonly string[];
  /** Filterable in WHERE (default true; MESSAGE and repeated MESSAGE fields are not). */
  filterable?: boolean;
  /** Sortable in ORDER BY (default true except repeated/MESSAGE). */
  sortable?: boolean;
  get(r: Row): unknown;
}

export const STATUS = ["UNSPECIFIED", "UNKNOWN", "ENABLED", "PAUSED", "REMOVED"] as const;
const DEVICES = ["UNSPECIFIED", "UNKNOWN", "MOBILE", "TABLET", "DESKTOP", "CONNECTED_TV", "OTHER"] as const;
const NETWORKS = ["UNSPECIFIED", "UNKNOWN", "SEARCH", "SEARCH_PARTNERS", "CONTENT", "MIXED", "YOUTUBE", "GOOGLE_TV", "GOOGLE_OWNED_CHANNELS"] as const;
const MONTHS = ["UNSPECIFIED", "UNKNOWN", "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"] as const;
const DAYS = ["UNSPECIFIED", "UNKNOWN", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;
const CHANNELS = ["UNSPECIFIED", "UNKNOWN", "SEARCH", "DISPLAY", "SHOPPING", "HOTEL", "VIDEO", "MULTI_CHANNEL", "LOCAL", "SMART", "PERFORMANCE_MAX", "LOCAL_SERVICES", "TRAVEL", "DEMAND_GEN"] as const;
const BID_TYPES = ["UNSPECIFIED", "UNKNOWN", "COMMISSION", "ENHANCED_CPC", "FIXED_CPM", "INVALID", "MANUAL_CPA", "MANUAL_CPC", "MANUAL_CPM", "MANUAL_CPV", "MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "PAGE_ONE_PROMOTED", "PERCENT_CPC", "TARGET_CPA", "TARGET_CPC", "TARGET_CPM", "TARGET_CPV", "TARGET_IMPRESSION_SHARE", "TARGET_OUTRANK_SHARE", "TARGET_ROAS", "TARGET_SPEND"] as const;
const MATCH_TYPES = ["UNSPECIFIED", "UNKNOWN", "EXACT", "PHRASE", "BROAD"] as const;
const QS_BUCKETS = ["UNSPECIFIED", "UNKNOWN", "BELOW_AVERAGE", "AVERAGE", "ABOVE_AVERAGE"] as const;
const AD_STRENGTH = ["UNSPECIFIED", "UNKNOWN", "PENDING", "NO_ADS", "POOR", "AVERAGE", "GOOD", "EXCELLENT"] as const;
const APPROVAL = ["UNSPECIFIED", "UNKNOWN", "DISAPPROVED", "APPROVED_LIMITED", "APPROVED", "AREA_OF_INTEREST_ONLY"] as const;
const REVIEW = ["UNSPECIFIED", "UNKNOWN", "REVIEW_IN_PROGRESS", "REVIEWED", "UNDER_APPEAL", "ELIGIBLE_MAY_SERVE"] as const;
const SEARCH_TERM_STATUS = ["UNSPECIFIED", "UNKNOWN", "ADDED", "EXCLUDED", "ADDED_EXCLUDED", "NONE"] as const;
const SEARCH_TERM_MATCH = ["UNSPECIFIED", "UNKNOWN", "BROAD", "EXACT", "PHRASE", "NEAR_EXACT", "NEAR_PHRASE"] as const;
const SEARCH_TERM_SOURCE = ["UNSPECIFIED", "UNKNOWN", "ADVERTISER_PROVIDED_KEYWORD", "AI_MAX_KEYWORDLESS", "AI_MAX_BROAD_MATCH", "DYNAMIC_SEARCH_ADS", "PERFORMANCE_MAX"] as const;

// ---------------------------------------------------------------------------------------------
// Enum mappers (engine -> API)
// ---------------------------------------------------------------------------------------------

export const channelType = (t: GoogleCampaign["type"]): string => (t === "APP" ? "MULTI_CHANNEL" : t);
export const channelSubType = (c: GoogleCampaign): string | undefined => {
  const m: Record<string, string> = {
    APP_INSTALLS: "APP_CAMPAIGN",
    APP_ENGAGEMENT: "APP_CAMPAIGN_FOR_ENGAGEMENT",
    APP_PRE_REGISTRATION: "APP_CAMPAIGN_FOR_PRE_REGISTRATION",
    VIDEO_REACH_TARGET_FREQUENCY: "VIDEO_REACH_TARGET_FREQUENCY",
    VIDEO_SEQUENCE: "VIDEO_SEQUENCE",
    VIDEO_REACH_NON_SKIPPABLE: "VIDEO_NON_SKIPPABLE",
    VIDEO_REACH_EFFICIENT: "VIDEO_EFFICIENT_REACH",
    VIDEO_VIEWS: "VIDEO_VIEWS",
  };
  return m[c.subtype];
};
export const bidStrategyType = (t: GoogleCampaign["bidding"]["type"]): string => (t === "MAXIMIZE_CLICKS" ? "TARGET_SPEND" : t);
export const networkType = (n: string): string =>
  ({ SEARCH: "SEARCH", SEARCH_PARTNERS: "SEARCH_PARTNERS", DISPLAY: "CONTENT", YOUTUBE: "YOUTUBE", DISCOVER: "GOOGLE_OWNED_CHANNELS", GMAIL: "GOOGLE_OWNED_CHANNELS", MAPS: "GOOGLE_OWNED_CHANNELS", SHOPPING: "SEARCH", CROSS_NETWORK: "MIXED" })[n] ?? "UNKNOWN";
export const adType = (t: string): string =>
  ({ IN_STREAM_VIDEO_AD: "VIDEO_TRUEVIEW_IN_STREAM_AD", NON_SKIPPABLE_VIDEO_AD: "VIDEO_NON_SKIPPABLE_IN_STREAM_AD", BUMPER_AD: "VIDEO_BUMPER_AD", DYNAMIC_SEARCH_AD: "EXPANDED_DYNAMIC_SEARCH_AD" })[t] ?? t;
export function criterionType(c: GoogleAdGroupCriterion): string {
  const t = c.target;
  if (t.kind === "AUDIENCE_SEGMENT") return t.segmentType === "USER_LIST" ? "USER_LIST" : t.segmentType === "CUSTOM_SEGMENT" ? "CUSTOM_AUDIENCE" : t.segmentType === "LIFE_EVENT" ? "LIFE_EVENT" : "USER_INTEREST";
  if (t.kind === "PROXIMITY") return "PROXIMITY";
  return t.kind;
}
export const searchTermMatchType = (m: string): string => (m === "EXACT" || m === "PHRASE" || m === "BROAD" || m === "NEAR_EXACT" || m === "NEAR_PHRASE" ? m : "BROAD");
export const searchTermSource = (s: string): string =>
  ({ KEYWORD: "ADVERTISER_PROVIDED_KEYWORD", AI_MAX_BROAD_MATCH: "AI_MAX_BROAD_MATCH", AI_MAX_KEYWORDLESS: "AI_MAX_KEYWORDLESS", PERFORMANCE_MAX: "PERFORMANCE_MAX", DSA: "DYNAMIC_SEARCH_ADS", DYNAMIC_SEARCH_ADS: "DYNAMIC_SEARCH_ADS" })[s] ?? (s.startsWith("AI_MAX") ? "AI_MAX_KEYWORDLESS" : "ADVERTISER_PROVIDED_KEYWORD");

// ---------------------------------------------------------------------------------------------
// Resource names
// ---------------------------------------------------------------------------------------------

export const rnCustomer = (cid: string) => `customers/${customerIdDigits(cid)}`;
export const rn = (cid: string, kind: string, ...ids: string[]) => `customers/${customerIdDigits(cid)}/${kind}/${ids.join("~")}`;

/** URL-safe base64 without padding (search term view resource names). */
export function b64url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------------------------------------------------------------------------------------------
// Date helpers for segments
// ---------------------------------------------------------------------------------------------

const DOW = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
export function weekStart(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  const back = (d.getUTCDay() + 6) % 7; // Monday-based weeks (segments.week)
  return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}
export const monthStart = (date: string) => date.slice(0, 8) + "01";
export const quarterStart = (date: string) => `${date.slice(0, 4)}-${String(Math.floor((Number(date.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
export const dayOfWeek = (date: string) => DOW[new Date(date + "T00:00:00Z").getUTCDay()]!;

// ---------------------------------------------------------------------------------------------
// Metrics (computed from the engine's raw metric bag)
// ---------------------------------------------------------------------------------------------

const n = (m: Metrics | null, k: string) => m?.[k] ?? 0;
const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);
/** Impression-share style metric: absent without eligible impressions; < 10% reported as 0.0999, > 90% as 0.9001. */
const share = (a: number, b: number, kind: "share" | "lost" = "share") => {
  if (!(b > 0)) return undefined;
  const v = Math.max(0, Math.min(1, a / b));
  if (kind === "share" && v < 0.1) return 0.0999;
  if (v > 0.9) return 0.9001;
  return Math.round(v * 10000) / 10000;
};

const metric = (name: string, type: FieldType, get: (m: Metrics) => unknown): FieldDef => ({ name: `metrics.${name}`, type, get: (r) => (r.m ? get(r.m) : undefined) });

export const METRIC_FIELDS: FieldDef[] = [
  metric("impressions", "INT64", (m) => Math.round(n(m, "impressions"))),
  metric("clicks", "INT64", (m) => Math.round(n(m, "clicks"))),
  metric("cost_micros", "INT64", (m) => toMicros(n(m, "spend"))),
  metric("ctr", "DOUBLE", (m) => ratio(n(m, "clicks"), n(m, "impressions"))),
  metric("average_cpc", "DOUBLE", (m) => (n(m, "clicks") ? (n(m, "spend") / n(m, "clicks")) * 1e6 : undefined)),
  metric("average_cpm", "DOUBLE", (m) => (n(m, "impressions") ? (n(m, "spend") / n(m, "impressions")) * 1e9 : undefined)),
  metric("average_cost", "DOUBLE", (m) => (n(m, "interactions") || n(m, "clicks") ? (n(m, "spend") / (n(m, "interactions") || n(m, "clicks"))) * 1e6 : undefined)),
  metric("interactions", "INT64", (m) => Math.round(n(m, "interactions") || n(m, "clicks"))),
  metric("interaction_rate", "DOUBLE", (m) => ratio(n(m, "interactions") || n(m, "clicks"), n(m, "impressions"))),
  metric("invalid_clicks", "INT64", (m) => Math.round(n(m, "invalid_clicks"))),
  metric("invalid_click_rate", "DOUBLE", (m) => ratio(n(m, "invalid_clicks"), n(m, "clicks") + n(m, "invalid_clicks"))),
  metric("conversions", "DOUBLE", (m) => Math.round(n(m, "conversions") * 100) / 100),
  metric("conversions_value", "DOUBLE", (m) => Math.round(n(m, "conversion_value") * 100) / 100),
  metric("all_conversions", "DOUBLE", (m) => Math.round((n(m, "all_conversions") || n(m, "conversions")) * 100) / 100),
  metric("all_conversions_value", "DOUBLE", (m) => Math.round((n(m, "all_conversions_value") || n(m, "conversion_value")) * 100) / 100),
  metric("cost_per_conversion", "DOUBLE", (m) => (n(m, "conversions") ? (n(m, "spend") / n(m, "conversions")) * 1e6 : 0)),
  metric("cost_per_all_conversions", "DOUBLE", (m) => ((n(m, "all_conversions") || n(m, "conversions")) ? (n(m, "spend") / (n(m, "all_conversions") || n(m, "conversions"))) * 1e6 : 0)),
  metric("conversions_from_interactions_rate", "DOUBLE", (m) => ratio(n(m, "conversions"), n(m, "interactions") || n(m, "clicks"))),
  metric("value_per_conversion", "DOUBLE", (m) => ratio(n(m, "conversion_value"), n(m, "conversions"))),
  metric("conversions_by_conversion_date", "DOUBLE", (m) => Math.round(n(m, "conversions_by_conv_time") * 100) / 100),
  metric("conversions_value_by_conversion_date", "DOUBLE", (m) => Math.round(n(m, "conversion_value_by_conv_time") * 100) / 100),
  metric("search_impression_share", "DOUBLE", (m) => share(n(m, "impressions"), n(m, "search_eligible_impressions"))),
  metric("search_budget_lost_impression_share", "DOUBLE", (m) => share(n(m, "search_lost_budget_impressions"), n(m, "search_eligible_impressions"), "lost")),
  metric("search_rank_lost_impression_share", "DOUBLE", (m) => share(n(m, "search_lost_rank_impressions"), n(m, "search_eligible_impressions"), "lost")),
  metric("search_top_impression_share", "DOUBLE", (m) => share(n(m, "top_impressions"), n(m, "search_top_eligible_impressions") || n(m, "search_eligible_impressions"))),
  metric("search_absolute_top_impression_share", "DOUBLE", (m) => share(n(m, "abs_top_impressions"), n(m, "search_abs_top_eligible_impressions") || n(m, "search_eligible_impressions"))),
  metric("search_exact_match_impression_share", "DOUBLE", (m) => share(n(m, "search_exact_impressions"), n(m, "search_exact_eligible_impressions"))),
  metric("top_impression_percentage", "DOUBLE", (m) => ratio(n(m, "top_impressions"), n(m, "impressions"))),
  metric("absolute_top_impression_percentage", "DOUBLE", (m) => ratio(n(m, "abs_top_impressions"), n(m, "impressions"))),
  metric("video_views", "INT64", (m) => (m.video_views !== undefined ? Math.round(m.video_views) : undefined)),
  metric("engagements", "INT64", (m) => (m.engagements !== undefined ? Math.round(m.engagements) : undefined)),
];

/** Metrics that can be combined with conversion-action segments. */
export const CONVERSION_METRICS = new Set([
  "metrics.conversions",
  "metrics.conversions_value",
  "metrics.all_conversions",
  "metrics.all_conversions_value",
  "metrics.value_per_conversion",
  "metrics.conversions_by_conversion_date",
  "metrics.conversions_value_by_conversion_date",
]);

// ---------------------------------------------------------------------------------------------
// Segments
// ---------------------------------------------------------------------------------------------

const geoType = (id: number) => GEO_TARGETS.find((x) => x.id === id)?.type;

const seg = (name: string, type: FieldType, get: (r: Row) => unknown, enumValues?: readonly string[]): FieldDef => ({ name: `segments.${name}`, type, get, enumValues });

/** Core date segments (may be used in WHERE without being selected). */
export const CORE_DATE_SEGMENTS = new Set(["segments.date", "segments.week", "segments.month", "segments.quarter", "segments.year"]);

export const SEGMENT_FIELDS: FieldDef[] = [
  seg("date", "DATE", (r) => r.seg.day),
  seg("week", "DATE", (r) => (r.seg.day ? weekStart(r.seg.day) : undefined)),
  seg("month", "DATE", (r) => (r.seg.day ? monthStart(r.seg.day) : undefined)),
  seg("quarter", "DATE", (r) => (r.seg.day ? quarterStart(r.seg.day) : undefined)),
  seg("year", "INT32", (r) => (r.seg.day ? Number(r.seg.day.slice(0, 4)) : undefined)),
  seg("day_of_week", "ENUM", (r) => (r.seg.day ? dayOfWeek(r.seg.day) : undefined), DAYS),
  seg("month_of_year", "ENUM", (r) => (r.seg.day ? MONTHS[Number(r.seg.day.slice(5, 7)) + 1] : undefined), MONTHS),
  seg("hour", "INT32", (r) => (r.seg.hour !== undefined ? Number(r.seg.hour) : undefined)),
  seg("device", "ENUM", (r) => r.seg.device, DEVICES),
  seg("ad_network_type", "ENUM", (r) => (r.seg.network ? networkType(r.seg.network) : undefined), NETWORKS),
  seg("conversion_action", "RESOURCE_NAME", (r) => (r.seg.conversionAction ? rn(r.customerId, "conversionActions", r.seg.conversionAction) : undefined)),
  seg("conversion_action_name", "STRING", (r) => (r.seg.conversionAction ? r.state.google.conversionActions[r.seg.conversionAction]?.name ?? r.seg.conversionActionName : undefined)),
  seg("conversion_action_category", "ENUM", (r) => (r.seg.conversionAction ? r.state.google.conversionActions[r.seg.conversionAction]?.category : undefined)),
  seg("geo_target_most_specific_location", "RESOURCE_NAME", (r) => (r.geo ? `geoTargetConstants/${r.geo.geoId}` : undefined)),
  seg("geo_target_region", "RESOURCE_NAME", (r) => (r.geo && geoType(r.geo.geoId) === "State" ? `geoTargetConstants/${r.geo.geoId}` : undefined)),
  seg("geo_target_state", "RESOURCE_NAME", (r) => (r.geo && geoType(r.geo.geoId) === "State" ? `geoTargetConstants/${r.geo.geoId}` : undefined)),
  seg("geo_target_city", "RESOURCE_NAME", (r) => (r.geo && geoType(r.geo.geoId) === "City" ? `geoTargetConstants/${r.geo.geoId}` : undefined)),
  seg("geo_target_metro", "RESOURCE_NAME", (r) => (r.geo && geoType(r.geo.geoId) === "DMA Region" ? `geoTargetConstants/${r.geo.geoId}` : undefined)),
  seg("search_term_match_type", "ENUM", (r) => (r.term ? searchTermMatchType(r.term.matchType) : undefined), SEARCH_TERM_MATCH),
  seg("search_term_match_source", "ENUM", (r) => (r.term ? searchTermSource(r.term.source) : undefined), SEARCH_TERM_SOURCE),
  seg("keyword.ad_group_criterion", "RESOURCE_NAME", (r) => (r.term && r.adGroup && r.term.criterionId ? rn(r.customerId, "adGroupCriteria", r.adGroup.id, r.term.criterionId) : undefined)),
  seg("keyword.info.text", "STRING", (r) => {
    if (!r.term) return undefined;
    const k = r.term.criterionId ? r.state.google.adGroupCriteria[r.term.criterionId] : undefined;
    return k?.target.kind === "KEYWORD" ? k.target.text : (r.term.keywordText ?? "").replace(/^[["]|[\]"]$/g, "") || undefined;
  }),
  seg("keyword.info.match_type", "ENUM", (r) => {
    if (!r.term) return undefined;
    const k = r.term.criterionId ? r.state.google.adGroupCriteria[r.term.criterionId] : undefined;
    return k?.target.kind === "KEYWORD" ? k.target.matchType : undefined;
  }, MATCH_TYPES),
];

/** Engine report segment needed for each GAQL segment (null = derived from the day, or row data). */
export const ENGINE_SEGMENT: Record<string, string | null> = {
  "segments.date": "day",
  "segments.week": "day",
  "segments.month": "day",
  "segments.quarter": "day",
  "segments.year": "day",
  "segments.day_of_week": "day",
  "segments.month_of_year": "day",
  "segments.hour": "hour",
  "segments.device": "device",
  "segments.ad_network_type": "network",
  "segments.conversion_action": "conversionAction",
  "segments.conversion_action_name": "conversionAction",
  "segments.conversion_action_category": "conversionAction",
  "segments.geo_target_most_specific_location": null,
  "segments.geo_target_region": null,
  "segments.geo_target_state": null,
  "segments.geo_target_city": null,
  "segments.geo_target_metro": null,
  "segments.search_term_match_type": null,
  "segments.search_term_match_source": null,
  "segments.keyword.ad_group_criterion": null,
  "segments.keyword.info.text": null,
  "segments.keyword.info.match_type": null,
};

// ---------------------------------------------------------------------------------------------
// Attribute fields per resource
// ---------------------------------------------------------------------------------------------

const f = (name: string, type: FieldType, get: (r: Row) => unknown, extra: Partial<FieldDef> = {}): FieldDef => ({ name, type, get, ...extra });
const micros = (v: number | null | undefined) => (v === null || v === undefined ? undefined : toMicros(v));

function customerFields(): FieldDef[] {
  const c = (r: Row) => r.customer;
  return [
    f("customer.resource_name", "RESOURCE_NAME", (r) => rnCustomer(r.customerId)),
    f("customer.id", "INT64", (r) => customerIdDigits(r.customerId)),
    f("customer.descriptive_name", "STRING", (r) => c(r)?.descriptiveName ?? r.account?.name),
    f("customer.currency_code", "STRING", (r) => c(r)?.currencyCode ?? "USD"),
    f("customer.time_zone", "STRING", (r) => c(r)?.timeZone ?? r.account?.timezone),
    f("customer.auto_tagging_enabled", "BOOLEAN", (r) => c(r)?.autoTaggingEnabled ?? true),
    f("customer.tracking_url_template", "STRING", (r) => c(r)?.trackingTemplate ?? undefined),
    f("customer.final_url_suffix", "STRING", (r) => c(r)?.finalUrlSuffix ?? undefined),
    f("customer.status", "ENUM", (r) => c(r)?.status ?? "ENABLED", { enumValues: ["UNSPECIFIED", "UNKNOWN", "ENABLED", "CANCELED", "SUSPENDED", "CLOSED"] }),
    f("customer.manager", "BOOLEAN", () => false),
    f("customer.test_account", "BOOLEAN", () => false),
    f("customer.optimization_score", "DOUBLE", (r) => c(r)?.optimizationScore ?? undefined),
  ];
}

function campaignFields(): FieldDef[] {
  const c = (r: Row) => r.campaign;
  const bid = (r: Row) => r.campaign?.bidding;
  return [
    f("campaign.resource_name", "RESOURCE_NAME", (r) => (c(r) ? rn(r.customerId, "campaigns", c(r)!.id) : undefined)),
    f("campaign.id", "INT64", (r) => c(r)?.id),
    f("campaign.name", "STRING", (r) => c(r)?.name),
    f("campaign.status", "ENUM", (r) => c(r)?.status, { enumValues: STATUS }),
    f("campaign.serving_status", "ENUM", (r) => {
      const x = c(r);
      if (!x) return undefined;
      if (x.status === "REMOVED") return "NONE";
      const fl = campaignFlight(x, accountDate(r.state, x.customerId));
      return fl === "ENDED" ? "ENDED" : fl === "PENDING" ? "PENDING" : x.isDraft ? "NONE" : "SERVING";
    }, { enumValues: ["UNSPECIFIED", "UNKNOWN", "SERVING", "NONE", "ENDED", "PENDING", "SUSPENDED"] }),
    f("campaign.primary_status", "ENUM", (r) => (c(r) ? campaignPrimaryStatus(r.state, c(r)!.id).status : undefined), { enumValues: ["UNSPECIFIED", "UNKNOWN", "ELIGIBLE", "PAUSED", "REMOVED", "ENDED", "PENDING", "MISCONFIGURED", "LIMITED", "LEARNING", "NOT_ELIGIBLE"] }),
    f("campaign.primary_status_reasons", "ENUM", (r) => (c(r) ? campaignPrimaryStatus(r.state, c(r)!.id).reasons : undefined), { repeated: true }),
    f("campaign.advertising_channel_type", "ENUM", (r) => (c(r) ? channelType(c(r)!.type) : undefined), { enumValues: CHANNELS }),
    f("campaign.advertising_channel_sub_type", "ENUM", (r) => (c(r) ? channelSubType(c(r)!) : undefined)),
    f("campaign.bidding_strategy_type", "ENUM", (r) => (bid(r) ? bidStrategyType(bid(r)!.type) : undefined), { enumValues: BID_TYPES }),
    f("campaign.bidding_strategy", "RESOURCE_NAME", (r) => (bid(r)?.portfolioId ? rn(r.customerId, "biddingStrategies", bid(r)!.portfolioId!) : undefined)),
    f("campaign.bidding_strategy_system_status", "ENUM", (r) => c(r)?.serving.bidStrategy.status),
    f("campaign.campaign_budget", "RESOURCE_NAME", (r) => (c(r) ? rn(r.customerId, "campaignBudgets", c(r)!.budgetId) : undefined)),
    f("campaign.start_date", "DATE", (r) => c(r)?.startDate),
    f("campaign.end_date", "DATE", (r) => c(r)?.endDate ?? "2037-12-30"),
    f("campaign.network_settings.target_google_search", "BOOLEAN", (r) => c(r)?.networkSettings.targetGoogleSearch),
    f("campaign.network_settings.target_search_network", "BOOLEAN", (r) => c(r)?.networkSettings.targetSearchNetwork),
    f("campaign.network_settings.target_content_network", "BOOLEAN", (r) => c(r)?.networkSettings.targetContentNetwork),
    f("campaign.network_settings.target_partner_search_network", "BOOLEAN", (r) => (c(r) ? false : undefined)),
    f("campaign.network_settings.target_youtube", "BOOLEAN", (r) => c(r)?.networkSettings.targetYouTube),
    f("campaign.geo_target_type_setting.positive_geo_target_type", "ENUM", (r) => c(r)?.geoTargetTypeSetting.positiveGeoTargetType),
    f("campaign.geo_target_type_setting.negative_geo_target_type", "ENUM", (r) => c(r)?.geoTargetTypeSetting.negativeGeoTargetType),
    f("campaign.manual_cpc.enhanced_cpc_enabled", "BOOLEAN", (r) => (bid(r)?.type === "MANUAL_CPC" ? false : undefined)),
    f("campaign.maximize_conversions.target_cpa_micros", "INT64", (r) => (bid(r)?.type === "MAXIMIZE_CONVERSIONS" ? micros(bid(r)!.targetCpa) ?? 0 : undefined)),
    f("campaign.maximize_conversion_value.target_roas", "DOUBLE", (r) => (bid(r)?.type === "MAXIMIZE_CONVERSION_VALUE" ? bid(r)!.targetRoas ?? undefined : undefined)),
    f("campaign.target_cpa.target_cpa_micros", "INT64", (r) => (bid(r)?.type === "TARGET_CPA" ? micros(bid(r)!.targetCpa) : undefined)),
    f("campaign.target_roas.target_roas", "DOUBLE", (r) => (bid(r)?.type === "TARGET_ROAS" ? bid(r)!.targetRoas ?? undefined : undefined)),
    f("campaign.target_spend.cpc_bid_ceiling_micros", "INT64", (r) => (bid(r)?.type === "MAXIMIZE_CLICKS" ? micros(bid(r)!.maxCpcBidLimit) : undefined)),
    f("campaign.target_impression_share.location", "ENUM", (r) => bid(r)?.targetImpressionShare?.location),
    f("campaign.target_impression_share.location_fraction_micros", "INT64", (r) => (bid(r)?.targetImpressionShare ? Math.round(bid(r)!.targetImpressionShare!.fraction * 1e6) : undefined)),
    f("campaign.target_impression_share.cpc_bid_ceiling_micros", "INT64", (r) => micros(bid(r)?.targetImpressionShare?.maxCpcBidLimit)),
    f("campaign.optimization_score", "DOUBLE", (r) => c(r)?.serving.optimizationScore ?? undefined),
    f("campaign.tracking_url_template", "STRING", (r) => c(r)?.trackingTemplate ?? undefined),
    f("campaign.final_url_suffix", "STRING", (r) => c(r)?.finalUrlSuffix ?? undefined),
    f("campaign.labels", "RESOURCE_NAME", (r) => c(r)?.labelIds.map((id) => rn(r.customerId, "labels", id)), { repeated: true }),
    f("campaign.experiment_type", "ENUM", (r) => (c(r) ? (c(r)!.experiment?.role === "TRIAL" ? "EXPERIMENT" : "BASE") : undefined)),
    f("campaign.ad_serving_optimization_status", "ENUM", (r) => (c(r) ? (c(r)!.adRotation === "OPTIMIZE" ? "OPTIMIZE" : "ROTATE_INDEFINITELY") : undefined)),
    f("campaign.contains_eu_political_advertising", "ENUM", (r) => (c(r) ? "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING" : undefined)),
  ];
}

function budgetFields(): FieldDef[] {
  const b = (r: Row) => r.budget;
  return [
    f("campaign_budget.resource_name", "RESOURCE_NAME", (r) => (b(r) ? rn(r.customerId, "campaignBudgets", b(r)!.id) : undefined)),
    f("campaign_budget.id", "INT64", (r) => b(r)?.id),
    f("campaign_budget.name", "STRING", (r) => b(r)?.name),
    f("campaign_budget.amount_micros", "INT64", (r) => micros(b(r)?.amount)),
    f("campaign_budget.total_amount_micros", "INT64", (r) => micros(b(r)?.totalAmount)),
    f("campaign_budget.status", "ENUM", (r) => b(r)?.status, { enumValues: ["UNSPECIFIED", "UNKNOWN", "ENABLED", "REMOVED"] }),
    f("campaign_budget.delivery_method", "ENUM", (r) => b(r)?.deliveryMethod),
    f("campaign_budget.explicitly_shared", "BOOLEAN", (r) => b(r)?.explicitlyShared),
    f("campaign_budget.reference_count", "INT64", (r) => (b(r) ? campaignsUsingBudget(r.state, b(r)!.id).length : undefined)),
    f("campaign_budget.period", "ENUM", (r) => b(r)?.period, { enumValues: ["UNSPECIFIED", "UNKNOWN", "DAILY", "CUSTOM_PERIOD"] }),
    f("campaign_budget.type", "ENUM", (r) => (b(r) ? "STANDARD" : undefined)),
    f("campaign_budget.has_recommended_budget", "BOOLEAN", (r) => (b(r) ? b(r)!.serving.recommendedAmount !== null : undefined)),
    f("campaign_budget.recommended_budget_amount_micros", "INT64", (r) => micros(b(r)?.serving.recommendedAmount)),
  ];
}

function adGroupFields(): FieldDef[] {
  const g = (r: Row) => r.adGroup;
  return [
    f("ad_group.resource_name", "RESOURCE_NAME", (r) => (g(r) ? rn(r.customerId, "adGroups", g(r)!.id) : undefined)),
    f("ad_group.id", "INT64", (r) => g(r)?.id),
    f("ad_group.name", "STRING", (r) => g(r)?.name),
    f("ad_group.status", "ENUM", (r) => g(r)?.status, { enumValues: STATUS }),
    f("ad_group.type", "ENUM", (r) => g(r)?.type),
    f("ad_group.campaign", "RESOURCE_NAME", (r) => (g(r) ? rn(r.customerId, "campaigns", g(r)!.campaignId) : undefined)),
    f("ad_group.cpc_bid_micros", "INT64", (r) => micros(g(r)?.cpcBid)),
    f("ad_group.cpm_bid_micros", "INT64", (r) => micros(g(r)?.cpmBid)),
    f("ad_group.cpv_bid_micros", "INT64", (r) => micros(g(r)?.cpvBid)),
    f("ad_group.target_cpa_micros", "INT64", (r) => micros(g(r)?.targetCpa)),
    f("ad_group.target_roas", "DOUBLE", (r) => g(r)?.targetRoas ?? undefined),
    f("ad_group.ad_rotation_mode", "ENUM", (r) => (g(r) ? (g(r)!.adRotation === "OPTIMIZE" ? "OPTIMIZE" : "ROTATE_FOREVER") : undefined)),
    f("ad_group.primary_status", "ENUM", (r) => {
      const x = g(r);
      if (!x) return undefined;
      if (x.status === "REMOVED") return "REMOVED";
      if (x.status === "PAUSED") return "PAUSED";
      const cp = r.campaign ? campaignPrimaryStatus(r.state, r.campaign.id).status : "ELIGIBLE";
      return cp === "ELIGIBLE" || cp === "LIMITED" || cp === "LEARNING" ? "ELIGIBLE" : "NOT_ELIGIBLE";
    }),
    f("ad_group.labels", "RESOURCE_NAME", (r) => g(r)?.labelIds.map((id) => rn(r.customerId, "labels", id)), { repeated: true }),
    f("ad_group.tracking_url_template", "STRING", (r) => g(r)?.trackingTemplate ?? undefined),
    f("ad_group.final_url_suffix", "STRING", (r) => g(r)?.finalUrlSuffix ?? undefined),
  ];
}

function criterionFields(): FieldDef[] {
  const k = (r: Row) => r.criterion;
  const kw = (r: Row) => (r.criterion?.target.kind === "KEYWORD" ? r.criterion.target : undefined);
  const q = (r: Row) => r.criterion?.quality ?? undefined;
  return [
    f("ad_group_criterion.resource_name", "RESOURCE_NAME", (r) => (k(r) ? rn(r.customerId, "adGroupCriteria", k(r)!.adGroupId, k(r)!.id) : undefined)),
    f("ad_group_criterion.criterion_id", "INT64", (r) => k(r)?.id),
    f("ad_group_criterion.ad_group", "RESOURCE_NAME", (r) => (k(r) ? rn(r.customerId, "adGroups", k(r)!.adGroupId) : undefined)),
    f("ad_group_criterion.status", "ENUM", (r) => k(r)?.status, { enumValues: STATUS }),
    f("ad_group_criterion.type", "ENUM", (r) => (k(r) ? criterionType(k(r)!) : undefined)),
    f("ad_group_criterion.negative", "BOOLEAN", (r) => k(r)?.negative),
    f("ad_group_criterion.keyword.text", "STRING", (r) => kw(r)?.text),
    f("ad_group_criterion.keyword.match_type", "ENUM", (r) => kw(r)?.matchType, { enumValues: MATCH_TYPES }),
    f("ad_group_criterion.cpc_bid_micros", "INT64", (r) => micros(k(r)?.cpcBid)),
    f("ad_group_criterion.effective_cpc_bid_micros", "INT64", (r) => micros(k(r)?.cpcBid ?? r.adGroup?.cpcBid ?? null)),
    f("ad_group_criterion.bid_modifier", "DOUBLE", (r) => k(r)?.bidModifier ?? undefined),
    f("ad_group_criterion.final_urls", "STRING", (r) => k(r)?.finalUrls, { repeated: true }),
    f("ad_group_criterion.quality_info.quality_score", "INT32", (r) => q(r)?.qualityScore ?? undefined),
    f("ad_group_criterion.quality_info.creative_quality_score", "ENUM", (r) => q(r)?.adRelevance ?? undefined, { enumValues: QS_BUCKETS }),
    f("ad_group_criterion.quality_info.post_click_quality_score", "ENUM", (r) => q(r)?.landingPageExperience ?? undefined, { enumValues: QS_BUCKETS }),
    f("ad_group_criterion.quality_info.search_predicted_ctr", "ENUM", (r) => q(r)?.expectedCtr ?? undefined, { enumValues: QS_BUCKETS }),
    f("ad_group_criterion.position_estimates.first_page_cpc_micros", "INT64", (r) => micros(q(r)?.firstPageCpc)),
    f("ad_group_criterion.position_estimates.top_of_page_cpc_micros", "INT64", (r) => micros(q(r)?.topOfPageCpc)),
    f("ad_group_criterion.position_estimates.first_position_cpc_micros", "INT64", (r) => micros(q(r)?.firstPositionCpc)),
    f("ad_group_criterion.system_serving_status", "ENUM", (r) => (k(r) ? (k(r)!.servingStatus === "LOW_SEARCH_VOLUME" || k(r)!.servingStatus === "RARELY_SHOWN_LOW_QUALITY_SCORE" ? "RARELY_SERVED" : "ELIGIBLE") : undefined)),
    f("ad_group_criterion.approval_status", "ENUM", (r) => (k(r) ? k(r)!.policy?.approvalStatus ?? "APPROVED" : undefined), { enumValues: APPROVAL }),
    f("ad_group_criterion.primary_status", "ENUM", (r) => {
      if (!k(r)) return undefined;
      const s = keywordStatus(r.state, k(r)!.id);
      return s === "ELIGIBLE" || s === "BELOW_FIRST_PAGE_BID" || s === "LOW_SEARCH_VOLUME" || s === "RARELY_SHOWN_LOW_QUALITY_SCORE" ? "ELIGIBLE" : s === "PAUSED_LOW_ACTIVITY" ? "PAUSED" : s === "DISAPPROVED" ? "NOT_ELIGIBLE" : s;
    }),
    f("ad_group_criterion.labels", "RESOURCE_NAME", (r) => k(r)?.labelIds.map((id) => rn(r.customerId, "labels", id)), { repeated: true }),
    f("ad_group_criterion.age_range.type", "ENUM", (r) => (k(r)?.target.kind === "AGE_RANGE" ? (k(r)!.target as { ageRange: string }).ageRange : undefined)),
    f("ad_group_criterion.gender.type", "ENUM", (r) => (k(r)?.target.kind === "GENDER" ? (k(r)!.target as { gender: string }).gender : undefined)),
  ];
}

function adFields(): FieldDef[] {
  const a = (r: Row) => r.ad;
  const rsa = (r: Row) => (r.ad?.type === "RESPONSIVE_SEARCH_AD" ? r.ad : undefined);
  const textAssets = (list: { text: string; pinnedField: string | null; performanceLabel?: string }[]) =>
    list.map((t) => ({ text: t.text, ...(t.pinnedField ? { pinnedField: t.pinnedField } : {}), ...(t.performanceLabel ? { assetPerformanceLabel: t.performanceLabel } : {}) }));
  return [
    f("ad_group_ad.resource_name", "RESOURCE_NAME", (r) => (a(r) ? rn(r.customerId, "adGroupAds", a(r)!.adGroupId, a(r)!.id) : undefined)),
    f("ad_group_ad.status", "ENUM", (r) => a(r)?.status, { enumValues: STATUS }),
    f("ad_group_ad.ad_group", "RESOURCE_NAME", (r) => (a(r) ? rn(r.customerId, "adGroups", a(r)!.adGroupId) : undefined)),
    f("ad_group_ad.ad.resource_name", "RESOURCE_NAME", (r) => (a(r) ? rn(r.customerId, "ads", a(r)!.id) : undefined)),
    f("ad_group_ad.ad.id", "INT64", (r) => a(r)?.id),
    f("ad_group_ad.ad.name", "STRING", (r) => a(r)?.name ?? undefined),
    f("ad_group_ad.ad.type", "ENUM", (r) => (a(r) ? adType(a(r)!.type) : undefined)),
    f("ad_group_ad.ad.final_urls", "STRING", (r) => a(r)?.finalUrls, { repeated: true }),
    f("ad_group_ad.ad.final_mobile_urls", "STRING", (r) => a(r)?.finalMobileUrls, { repeated: true }),
    f("ad_group_ad.ad.tracking_url_template", "STRING", (r) => a(r)?.trackingTemplate ?? undefined),
    f("ad_group_ad.ad.responsive_search_ad.headlines", "MESSAGE", (r) => (rsa(r) ? textAssets(rsa(r)!.headlines) : undefined), { repeated: true }),
    f("ad_group_ad.ad.responsive_search_ad.descriptions", "MESSAGE", (r) => (rsa(r) ? textAssets(rsa(r)!.descriptions) : undefined), { repeated: true }),
    f("ad_group_ad.ad.responsive_search_ad.path1", "STRING", (r) => rsa(r)?.path1 ?? undefined),
    f("ad_group_ad.ad.responsive_search_ad.path2", "STRING", (r) => rsa(r)?.path2 ?? undefined),
    f("ad_group_ad.ad_strength", "ENUM", (r) => (a(r) ? (a(r)!.adStrength === "INCOMPLETE" ? "POOR" : a(r)!.adStrength) : undefined), { enumValues: AD_STRENGTH }),
    f("ad_group_ad.action_items", "STRING", (r) => a(r)?.adStrengthActionItems, { repeated: true }),
    f("ad_group_ad.policy_summary.approval_status", "ENUM", (r) => a(r)?.policy.approvalStatus, { enumValues: APPROVAL }),
    f("ad_group_ad.policy_summary.review_status", "ENUM", (r) => a(r)?.policy.reviewStatus, { enumValues: REVIEW }),
    f("ad_group_ad.policy_summary.policy_topic_entries", "MESSAGE", (r) => a(r)?.policy.topics.map((t) => ({ topic: t.topic, type: t.type, evidences: t.evidences.length ? [{ textList: { texts: t.evidences } }] : [] })), { repeated: true }),
    f("ad_group_ad.primary_status", "ENUM", (r) => {
      if (!a(r)) return undefined;
      const s = adStatus(r.state, a(r)!.id).key;
      return s === "UNDER_REVIEW" ? "PENDING" : s === "ELIGIBLE_LIMITED" || s === "ELIGIBLE_LIMITED_ALL_LOCATIONS" ? "LIMITED" : s === "DISAPPROVED" ? "NOT_ELIGIBLE" : s;
    }),
    f("ad_group_ad.labels", "RESOURCE_NAME", (r) => a(r)?.labelIds.map((id) => rn(r.customerId, "labels", id)), { repeated: true }),
  ];
}

function assetGroupFields(): FieldDef[] {
  const g = (r: Row) => r.assetGroup;
  return [
    f("asset_group.resource_name", "RESOURCE_NAME", (r) => (g(r) ? rn(r.customerId, "assetGroups", g(r)!.id) : undefined)),
    f("asset_group.id", "INT64", (r) => g(r)?.id),
    f("asset_group.name", "STRING", (r) => g(r)?.name),
    f("asset_group.status", "ENUM", (r) => g(r)?.status, { enumValues: STATUS }),
    f("asset_group.campaign", "RESOURCE_NAME", (r) => (g(r) ? rn(r.customerId, "campaigns", g(r)!.campaignId) : undefined)),
    f("asset_group.final_urls", "STRING", (r) => g(r)?.finalUrls, { repeated: true }),
    f("asset_group.final_mobile_urls", "STRING", (r) => g(r)?.finalMobileUrls, { repeated: true }),
    f("asset_group.path1", "STRING", (r) => g(r)?.path1 ?? undefined),
    f("asset_group.path2", "STRING", (r) => g(r)?.path2 ?? undefined),
    f("asset_group.ad_strength", "ENUM", (r) => (g(r) ? (g(r)!.adStrength === "INCOMPLETE" ? "POOR" : g(r)!.adStrength) : undefined), { enumValues: AD_STRENGTH }),
    f("asset_group.primary_status", "ENUM", (r) => (g(r) ? (g(r)!.status === "ENABLED" ? "ELIGIBLE" : g(r)!.status) : undefined)),
  ];
}

function keywordViewFields(): FieldDef[] {
  return [f("keyword_view.resource_name", "RESOURCE_NAME", (r) => (r.criterion ? rn(r.customerId, "keywordViews", r.criterion.adGroupId, r.criterion.id) : undefined))];
}

function searchTermViewFields(): FieldDef[] {
  const t = (r: Row) => r.term;
  return [
    f("search_term_view.resource_name", "RESOURCE_NAME", (r) => (t(r) && r.campaign && r.adGroup ? rn(r.customerId, "searchTermViews", r.campaign.id, r.adGroup.id, b64url(t(r)!.searchTerm)) : undefined)),
    f("search_term_view.search_term", "STRING", (r) => t(r)?.searchTerm),
    f("search_term_view.status", "ENUM", (r) => t(r)?.addedExcluded, { enumValues: SEARCH_TERM_STATUS }),
    f("search_term_view.ad_group", "RESOURCE_NAME", (r) => (r.adGroup ? rn(r.customerId, "adGroups", r.adGroup.id) : undefined)),
  ];
}

function biddingStrategyFields(): FieldDef[] {
  const b = (r: Row) => r.bidStrategy;
  const st = (r: Row) => r.bidStrategy?.settings;
  const using = (r: Row, removed: boolean) =>
    b(r) ? Object.values(r.state.google.campaigns).filter((c) => c.bidding.portfolioId === b(r)!.id && (removed || c.status !== "REMOVED")).length : undefined;
  return [
    f("bidding_strategy.resource_name", "RESOURCE_NAME", (r) => (b(r) ? rn(r.customerId, "biddingStrategies", b(r)!.id) : undefined)),
    f("bidding_strategy.id", "INT64", (r) => b(r)?.id),
    f("bidding_strategy.name", "STRING", (r) => b(r)?.name),
    f("bidding_strategy.status", "ENUM", (r) => b(r)?.status, { enumValues: ["UNSPECIFIED", "UNKNOWN", "ENABLED", "REMOVED"] }),
    f("bidding_strategy.type", "ENUM", (r) => (st(r) ? bidStrategyType(st(r)!.type) : undefined), { enumValues: BID_TYPES }),
    f("bidding_strategy.campaign_count", "INT64", (r) => using(r, true)),
    f("bidding_strategy.non_removed_campaign_count", "INT64", (r) => using(r, false)),
    f("bidding_strategy.currency_code", "STRING", (r) => (b(r) ? (r.customer?.currencyCode ?? "USD") : undefined)),
    f("bidding_strategy.effective_currency_code", "STRING", (r) => (b(r) ? (r.customer?.currencyCode ?? "USD") : undefined)),
    f("bidding_strategy.target_cpa.target_cpa_micros", "INT64", (r) => (st(r)?.type === "TARGET_CPA" ? micros(st(r)!.targetCpa) : undefined)),
    f("bidding_strategy.target_cpa.cpc_bid_ceiling_micros", "INT64", (r) => (st(r)?.type === "TARGET_CPA" ? micros(st(r)!.maxCpcBidLimit) : undefined)),
    f("bidding_strategy.target_cpa.cpc_bid_floor_micros", "INT64", (r) => (st(r)?.type === "TARGET_CPA" ? micros(st(r)!.minCpcBidLimit) : undefined)),
    f("bidding_strategy.target_roas.target_roas", "DOUBLE", (r) => (st(r)?.type === "TARGET_ROAS" ? st(r)!.targetRoas ?? undefined : undefined)),
    f("bidding_strategy.target_roas.cpc_bid_ceiling_micros", "INT64", (r) => (st(r)?.type === "TARGET_ROAS" ? micros(st(r)!.maxCpcBidLimit) : undefined)),
    f("bidding_strategy.target_roas.cpc_bid_floor_micros", "INT64", (r) => (st(r)?.type === "TARGET_ROAS" ? micros(st(r)!.minCpcBidLimit) : undefined)),
    f("bidding_strategy.maximize_conversions.target_cpa_micros", "INT64", (r) => (st(r)?.type === "MAXIMIZE_CONVERSIONS" ? micros(st(r)!.targetCpa) ?? 0 : undefined)),
    f("bidding_strategy.maximize_conversions.cpc_bid_ceiling_micros", "INT64", (r) => (st(r)?.type === "MAXIMIZE_CONVERSIONS" ? micros(st(r)!.maxCpcBidLimit) : undefined)),
    f("bidding_strategy.maximize_conversion_value.target_roas", "DOUBLE", (r) => (st(r)?.type === "MAXIMIZE_CONVERSION_VALUE" ? st(r)!.targetRoas ?? undefined : undefined)),
    f("bidding_strategy.maximize_conversion_value.cpc_bid_ceiling_micros", "INT64", (r) => (st(r)?.type === "MAXIMIZE_CONVERSION_VALUE" ? micros(st(r)!.maxCpcBidLimit) : undefined)),
    f("bidding_strategy.target_spend.cpc_bid_ceiling_micros", "INT64", (r) => (st(r)?.type === "MAXIMIZE_CLICKS" ? micros(st(r)!.maxCpcBidLimit) : undefined)),
    f("bidding_strategy.target_impression_share.location", "ENUM", (r) => st(r)?.targetImpressionShare?.location),
    f("bidding_strategy.target_impression_share.location_fraction_micros", "INT64", (r) => (st(r)?.targetImpressionShare ? Math.round(st(r)!.targetImpressionShare!.fraction * 1e6) : undefined)),
    f("bidding_strategy.target_impression_share.cpc_bid_ceiling_micros", "INT64", (r) => micros(st(r)?.targetImpressionShare?.maxCpcBidLimit)),
  ];
}

const ASSET_TYPES = ["UNSPECIFIED", "UNKNOWN", "TEXT", "IMAGE", "YOUTUBE_VIDEO", "SITELINK", "CALLOUT", "STRUCTURED_SNIPPET", "CALL", "LEAD_FORM", "PRICE", "PROMOTION", "LOCATION", "MOBILE_APP", "PAGE_FEED", "CALL_TO_ACTION", "BUSINESS_MESSAGE", "DEMAND_GEN_CAROUSEL_CARD"] as const;

function assetFields(): FieldDef[] {
  const a = (r: Row) => r.asset;
  const d = <T extends GoogleAsset["data"]["type"]>(r: Row, t: T) => (r.asset?.data.type === t ? (r.asset.data as Extract<GoogleAsset["data"], { type: T }>) : undefined);
  return [
    f("asset.resource_name", "RESOURCE_NAME", (r) => (a(r) ? rn(r.customerId, "assets", a(r)!.id) : undefined)),
    f("asset.id", "INT64", (r) => a(r)?.id),
    f("asset.name", "STRING", (r) => a(r)?.name ?? undefined),
    f("asset.type", "ENUM", (r) => a(r)?.type, { enumValues: ASSET_TYPES }),
    f("asset.source", "ENUM", (r) => (a(r) ? (a(r)!.source === "ADVERTISER" ? "ADVERTISER" : "AUTOMATICALLY_CREATED") : undefined), { enumValues: ["UNSPECIFIED", "UNKNOWN", "ADVERTISER", "AUTOMATICALLY_CREATED"] }),
    f("asset.final_urls", "STRING", (r) => d(r, "SITELINK")?.finalUrls ?? d(r, "PROMOTION")?.finalUrls, { repeated: true }),
    f("asset.policy_summary.approval_status", "ENUM", (r) => a(r)?.policy.approvalStatus, { enumValues: APPROVAL }),
    f("asset.policy_summary.review_status", "ENUM", (r) => a(r)?.policy.reviewStatus, { enumValues: REVIEW }),
    f("asset.text_asset.text", "STRING", (r) => d(r, "TEXT")?.text),
    f("asset.image_asset.mime_type", "ENUM", (r) => (d(r, "IMAGE") ? d(r, "IMAGE")!.image.mimeType.replace("image/", "IMAGE_").toUpperCase() : undefined)),
    f("asset.image_asset.file_size", "INT64", (r) => d(r, "IMAGE")?.image.fileSizeBytes),
    f("asset.image_asset.full_size.width_pixels", "INT64", (r) => d(r, "IMAGE")?.image.width),
    f("asset.image_asset.full_size.height_pixels", "INT64", (r) => d(r, "IMAGE")?.image.height),
    f("asset.youtube_video_asset.youtube_video_id", "STRING", (r) => d(r, "YOUTUBE_VIDEO")?.youtubeVideoId),
    f("asset.youtube_video_asset.youtube_video_title", "STRING", (r) => d(r, "YOUTUBE_VIDEO")?.title),
    f("asset.sitelink_asset.link_text", "STRING", (r) => d(r, "SITELINK")?.linkText),
    f("asset.sitelink_asset.description1", "STRING", (r) => d(r, "SITELINK")?.description1 ?? undefined),
    f("asset.sitelink_asset.description2", "STRING", (r) => d(r, "SITELINK")?.description2 ?? undefined),
    f("asset.sitelink_asset.start_date", "STRING", (r) => d(r, "SITELINK")?.startDate ?? undefined),
    f("asset.sitelink_asset.end_date", "STRING", (r) => d(r, "SITELINK")?.endDate ?? undefined),
    f("asset.callout_asset.callout_text", "STRING", (r) => d(r, "CALLOUT")?.calloutText),
    f("asset.structured_snippet_asset.header", "STRING", (r) => d(r, "STRUCTURED_SNIPPET")?.header),
    f("asset.structured_snippet_asset.values", "STRING", (r) => d(r, "STRUCTURED_SNIPPET")?.values, { repeated: true }),
    f("asset.call_asset.country_code", "STRING", (r) => d(r, "CALL")?.countryCode),
    f("asset.call_asset.phone_number", "STRING", (r) => d(r, "CALL")?.phoneNumber),
    f("asset.lead_form_asset.business_name", "STRING", (r) => d(r, "LEAD_FORM")?.businessName),
    f("asset.lead_form_asset.headline", "STRING", (r) => d(r, "LEAD_FORM")?.headline),
    f("asset.lead_form_asset.description", "STRING", (r) => d(r, "LEAD_FORM")?.description),
    f("asset.lead_form_asset.privacy_policy_url", "STRING", (r) => d(r, "LEAD_FORM")?.privacyPolicyUrl),
    f("asset.promotion_asset.promotion_target", "STRING", (r) => d(r, "PROMOTION")?.promotionTarget),
    f("asset.promotion_asset.percent_off", "INT64", (r) => (d(r, "PROMOTION")?.percentOff != null ? Math.round(d(r, "PROMOTION")!.percentOff! * 10_000) : undefined)),
    f("asset.promotion_asset.promotion_code", "STRING", (r) => d(r, "PROMOTION")?.promotionCode ?? undefined),
    f("asset.mobile_app_asset.app_id", "STRING", (r) => d(r, "MOBILE_APP")?.appId),
    f("asset.mobile_app_asset.link_text", "STRING", (r) => d(r, "MOBILE_APP")?.linkText),
    f("asset.page_feed_asset.page_url", "STRING", (r) => d(r, "PAGE_FEED")?.pageUrl),
  ];
}

const CONVERSION_TYPE: Record<string, string> = { STORE_VISITS: "STORE_SALES" };

function conversionActionFields(): FieldDef[] {
  const c = (r: Row) => r.conversionAction;
  return [
    f("conversion_action.resource_name", "RESOURCE_NAME", (r) => (c(r) ? rn(r.customerId, "conversionActions", c(r)!.id) : undefined)),
    f("conversion_action.id", "INT64", (r) => c(r)?.id),
    f("conversion_action.name", "STRING", (r) => c(r)?.name),
    f("conversion_action.status", "ENUM", (r) => c(r)?.status, { enumValues: ["UNSPECIFIED", "UNKNOWN", "ENABLED", "REMOVED", "HIDDEN"] }),
    f("conversion_action.type", "ENUM", (r) => (c(r) ? (CONVERSION_TYPE[c(r)!.source] ?? c(r)!.source) : undefined)),
    f("conversion_action.category", "ENUM", (r) => c(r)?.category),
    f("conversion_action.origin", "ENUM", (r) => c(r)?.origin, { enumValues: ["UNSPECIFIED", "UNKNOWN", "WEBSITE", "GOOGLE_HOSTED", "APP", "CALL_FROM_ADS", "STORE", "YOUTUBE_HOSTED"] }),
    f("conversion_action.primary_for_goal", "BOOLEAN", (r) => c(r)?.primaryForGoal),
    f("conversion_action.include_in_conversions_metric", "BOOLEAN", (r) => (c(r) ? c(r)!.primaryForGoal && c(r)!.status === "ENABLED" : undefined)),
    f("conversion_action.counting_type", "ENUM", (r) => c(r)?.countingType, { enumValues: ["UNSPECIFIED", "UNKNOWN", "ONE_PER_CLICK", "MANY_PER_CLICK"] }),
    f("conversion_action.click_through_lookback_window_days", "INT64", (r) => c(r)?.clickThroughLookbackWindowDays),
    f("conversion_action.view_through_lookback_window_days", "INT64", (r) => c(r)?.viewThroughLookbackWindowDays),
    f("conversion_action.value_settings.default_value", "DOUBLE", (r) => c(r)?.value.defaultValue),
    f("conversion_action.value_settings.default_currency_code", "STRING", (r) => c(r)?.value.currencyCode),
    f("conversion_action.value_settings.always_use_default_value", "BOOLEAN", (r) => c(r)?.value.alwaysUseDefault),
    f("conversion_action.attribution_model_settings.attribution_model", "ENUM", (r) => (c(r) ? (c(r)!.attributionModel === "DATA_DRIVEN" ? "GOOGLE_SEARCH_ATTRIBUTION_DATA_DRIVEN" : "GOOGLE_ADS_LAST_CLICK") : undefined)),
    f("conversion_action.phone_call_duration_seconds", "INT64", (r) => c(r)?.phoneCallDurationSeconds ?? undefined),
  ];
}

function campaignCriterionFields(): FieldDef[] {
  const k = (r: Row) => r.campaignCriterion;
  const t = (r: Row) => r.campaignCriterion?.target;
  const kind = (r: Row) => {
    const x = t(r);
    if (!x) return undefined;
    if (x.kind === "AUDIENCE_SEGMENT") return x.segmentType === "USER_LIST" ? "USER_LIST" : x.segmentType === "CUSTOM_SEGMENT" ? "CUSTOM_AUDIENCE" : "USER_INTEREST";
    return x.kind;
  };
  return [
    f("campaign_criterion.resource_name", "RESOURCE_NAME", (r) => (k(r) ? rn(r.customerId, "campaignCriteria", k(r)!.campaignId, k(r)!.id) : undefined)),
    f("campaign_criterion.campaign", "RESOURCE_NAME", (r) => (k(r) ? rn(r.customerId, "campaigns", k(r)!.campaignId) : undefined)),
    f("campaign_criterion.criterion_id", "INT64", (r) => k(r)?.id),
    f("campaign_criterion.type", "ENUM", kind),
    f("campaign_criterion.negative", "BOOLEAN", (r) => k(r)?.negative),
    f("campaign_criterion.status", "ENUM", (r) => k(r)?.status, { enumValues: STATUS }),
    f("campaign_criterion.bid_modifier", "DOUBLE", (r) => k(r)?.bidModifier ?? undefined),
    f("campaign_criterion.location.geo_target_constant", "RESOURCE_NAME", (r) => (t(r)?.kind === "LOCATION" ? `geoTargetConstants/${(t(r) as { geoTargetConstantId: number }).geoTargetConstantId}` : undefined)),
    f("campaign_criterion.language.language_constant", "RESOURCE_NAME", (r) => (t(r)?.kind === "LANGUAGE" ? `languageConstants/${(t(r) as { languageConstantId: number }).languageConstantId}` : undefined)),
    f("campaign_criterion.keyword.text", "STRING", (r) => (t(r)?.kind === "KEYWORD" ? (t(r) as { text: string }).text : undefined)),
    f("campaign_criterion.keyword.match_type", "ENUM", (r) => (t(r)?.kind === "KEYWORD" ? (t(r) as { matchType: string }).matchType : undefined), { enumValues: MATCH_TYPES }),
    f("campaign_criterion.device.type", "ENUM", (r) => (t(r)?.kind === "DEVICE" ? (t(r) as { device: string }).device : undefined), { enumValues: DEVICES }),
    f("campaign_criterion.ad_schedule.day_of_week", "ENUM", (r) => (t(r)?.kind === "AD_SCHEDULE" ? (t(r) as { dayOfWeek: string }).dayOfWeek : undefined), { enumValues: DAYS }),
    f("campaign_criterion.ad_schedule.start_hour", "INT32", (r) => (t(r)?.kind === "AD_SCHEDULE" ? (t(r) as { startHour: number }).startHour : undefined)),
    f("campaign_criterion.ad_schedule.end_hour", "INT32", (r) => (t(r)?.kind === "AD_SCHEDULE" ? (t(r) as { endHour: number }).endHour : undefined)),
    f("campaign_criterion.proximity.radius", "DOUBLE", (r) => (t(r)?.kind === "PROXIMITY" ? (t(r) as { radius: number }).radius : undefined)),
    f("campaign_criterion.proximity.radius_units", "ENUM", (r) => (t(r)?.kind === "PROXIMITY" ? (t(r) as { radiusUnits: string }).radiusUnits : undefined)),
    f("campaign_criterion.ip_block.ip_address", "STRING", (r) => (t(r)?.kind === "IP_BLOCK" ? (t(r) as { ipAddress: string }).ipAddress : undefined)),
    f("campaign_criterion.display_name", "STRING", (r) => {
      const x = t(r);
      if (!x) return undefined;
      if (x.kind === "LOCATION") return GEO_TARGETS.find((g) => g.id === x.geoTargetConstantId)?.canonicalName ?? String(x.geoTargetConstantId);
      if (x.kind === "KEYWORD") return x.text;
      if (x.kind === "DEVICE") return x.device;
      if (x.kind === "AD_SCHEDULE") return `${x.dayOfWeek} ${x.startHour}:00-${x.endHour}:00`;
      return undefined;
    }),
  ];
}

function labelFields(): FieldDef[] {
  const l = (r: Row) => r.label;
  return [
    f("label.resource_name", "RESOURCE_NAME", (r) => (l(r) ? rn(r.customerId, "labels", l(r)!.id) : undefined)),
    f("label.id", "INT64", (r) => l(r)?.id),
    f("label.name", "STRING", (r) => l(r)?.name),
    f("label.status", "ENUM", (r) => l(r)?.status, { enumValues: ["UNSPECIFIED", "UNKNOWN", "ENABLED", "REMOVED"] }),
    f("label.text_label.background_color", "STRING", (r) => l(r)?.backgroundColor),
    f("label.text_label.description", "STRING", (r) => l(r)?.description || undefined),
  ];
}

/** change_event.change_date_time: "yyyy-MM-dd HH:mm:ss.ssssss" in the account's time zone. */
export function changeDateTime(state: SimState, customerId: string, at: string): string {
  return `${wallTime(at, accountZone(state, customerId)).slice(0, 19).replace("T", " ")}.000000`;
}

const CHANGE_RESOURCE_TYPE: Record<string, string> = {
  CAMPAIGN: "CAMPAIGN", CAMPAIGN_BUDGET: "CAMPAIGN_BUDGET", AD_GROUP: "AD_GROUP", AD: "AD_GROUP_AD", AD_GROUP_CRITERION: "AD_GROUP_CRITERION",
  CAMPAIGN_CRITERION: "CAMPAIGN_CRITERION", ASSET: "ASSET", ASSET_GROUP: "ASSET_GROUP",
};
const CHANGE_RESOURCE_KIND: Record<string, string> = {
  CAMPAIGN: "campaigns", CAMPAIGN_BUDGET: "campaignBudgets", AD_GROUP: "adGroups", AD_GROUP_AD: "adGroupAds", AD_GROUP_CRITERION: "adGroupCriteria",
  CAMPAIGN_CRITERION: "campaignCriteria", ASSET: "assets", ASSET_GROUP: "assetGroups",
};

function changeEventFields(): FieldDef[] {
  const e = (r: Row) => r.changeEvent;
  const type = (r: Row) => (e(r) ? CHANGE_RESOURCE_TYPE[e(r)!.resourceType] ?? "UNKNOWN" : undefined);
  return [
    f("change_event.resource_name", "RESOURCE_NAME", (r) => (e(r) ? rn(r.customerId, "changeEvents", String(Date.parse(e(r)!.at) * 1000), String(Number(e(r)!.id) % 1000), "0") : undefined)),
    f("change_event.change_date_time", "STRING", (r) => (e(r) ? changeDateTime(r.state, r.customerId, e(r)!.at) : undefined)),
    f("change_event.change_resource_type", "ENUM", type, { enumValues: ["UNSPECIFIED", "UNKNOWN", "AD", "AD_GROUP", "AD_GROUP_CRITERION", "CAMPAIGN", "CAMPAIGN_BUDGET", "AD_GROUP_BID_MODIFIER", "CAMPAIGN_CRITERION", "FEED", "FEED_ITEM", "CAMPAIGN_FEED", "AD_GROUP_FEED", "AD_GROUP_AD", "ASSET", "CUSTOMER_ASSET", "CAMPAIGN_ASSET", "AD_GROUP_ASSET", "ASSET_SET", "ASSET_SET_ASSET", "CAMPAIGN_ASSET_SET", "ASSET_GROUP"] }),
    f("change_event.change_resource_name", "RESOURCE_NAME", (r) => {
      const ev = e(r);
      if (!ev) return undefined;
      const kind = CHANGE_RESOURCE_KIND[CHANGE_RESOURCE_TYPE[ev.resourceType] ?? ""];
      if (!kind) return undefined;
      return kind === "adGroupAds" || kind === "adGroupCriteria" ? rn(r.customerId, kind, ev.adGroupId ?? "0", ev.resourceId) : rn(r.customerId, kind, ev.resourceId);
    }),
    f("change_event.client_type", "ENUM", (r) => e(r)?.clientType, { enumValues: ["UNSPECIFIED", "UNKNOWN", "GOOGLE_ADS_WEB_CLIENT", "GOOGLE_ADS_AUTOMATED_RULE", "GOOGLE_ADS_SCRIPTS", "GOOGLE_ADS_BULK_UPLOAD", "GOOGLE_ADS_API", "GOOGLE_ADS_EDITOR", "GOOGLE_ADS_MOBILE_APP", "GOOGLE_ADS_RECOMMENDATIONS", "SEARCH_ADS_360_SYNC", "SEARCH_ADS_360_POST", "INTERNAL_TOOL", "OTHER", "GOOGLE_ADS_RECOMMENDATIONS_SUBSCRIPTION"] }),
    f("change_event.user_email", "STRING", (r) => e(r)?.userEmail),
    f("change_event.resource_change_operation", "ENUM", (r) => e(r)?.operation, { enumValues: ["UNSPECIFIED", "UNKNOWN", "CREATE", "UPDATE", "REMOVE"] }),
    f("change_event.changed_fields", "STRING", (r) => (e(r) ? e(r)!.changedFields.join(",") : undefined)),
    f("change_event.campaign", "RESOURCE_NAME", (r) => (e(r)?.campaignId ? rn(r.customerId, "campaigns", e(r)!.campaignId!) : undefined)),
    f("change_event.ad_group", "RESOURCE_NAME", (r) => (e(r)?.adGroupId ? rn(r.customerId, "adGroups", e(r)!.adGroupId!) : undefined)),
  ];
}

function geographicViewFields(): FieldDef[] {
  return [
    f("geographic_view.resource_name", "RESOURCE_NAME", (r) => (r.geo ? rn(r.customerId, "geographicViews", String(r.geo.countryId), r.geo.locationType) : undefined)),
    f("geographic_view.country_criterion_id", "INT64", (r) => r.geo?.countryId),
    f("geographic_view.location_type", "ENUM", (r) => r.geo?.locationType, { enumValues: ["UNSPECIFIED", "UNKNOWN", "AREA_OF_INTEREST", "LOCATION_OF_PRESENCE"] }),
  ];
}

function userLocationViewFields(): FieldDef[] {
  return [
    f("user_location_view.resource_name", "RESOURCE_NAME", (r) => (r.geo ? rn(r.customerId, "userLocationViews", String(r.geo.countryId), "true") : undefined)),
    f("user_location_view.country_criterion_id", "INT64", (r) => r.geo?.countryId),
    // Paperbid attributes traffic to targeted locations only, so targeting_location is always true.
    f("user_location_view.targeting_location", "BOOLEAN", (r) => (r.geo ? true : undefined)),
  ];
}

function landingPageViewFields(): FieldDef[] {
  return [
    f("landing_page_view.resource_name", "RESOURCE_NAME", (r) => (r.landingPage ? rn(r.customerId, "landingPageViews", String(hash("lpv", r.landingPage.url))) : undefined)),
    f("landing_page_view.unexpanded_final_url", "STRING", (r) => r.landingPage?.url),
  ];
}

const index = (defs: FieldDef[]) => new Map(defs.map((d) => [d.name, d]));

/** All attribute fields by resource prefix. */
export const RESOURCE_FIELDS: Record<string, Map<string, FieldDef>> = {
  customer: index(customerFields()),
  campaign: index(campaignFields()),
  campaign_budget: index(budgetFields()),
  ad_group: index(adGroupFields()),
  ad_group_criterion: index(criterionFields()),
  ad_group_ad: index(adFields()),
  asset_group: index(assetGroupFields()),
  keyword_view: index(keywordViewFields()),
  search_term_view: index(searchTermViewFields()),
  bidding_strategy: index(biddingStrategyFields()),
  asset: index(assetFields()),
  conversion_action: index(conversionActionFields()),
  campaign_criterion: index(campaignCriterionFields()),
  label: index(labelFields()),
  geographic_view: index(geographicViewFields()),
  change_event: index(changeEventFields()),
  user_location_view: index(userLocationViewFields()),
  landing_page_view: index(landingPageViewFields()),
};
export const SEGMENT_INDEX = index(SEGMENT_FIELDS);
export const METRIC_INDEX = index(METRIC_FIELDS);

export interface FromResource {
  /** Resources whose attribute fields may be selected with this FROM resource. */
  attributed: string[];
  /** google.report level used for metrics (null: no metrics). */
  level: "account" | "campaign" | "adGroup" | "ad" | "keyword" | "assetGroup" | "searchTerm" | "budget" | "biddingStrategy" | "conversionAction" | "location" | "landingPage" | null;
  /** Segments this resource supports. */
  segments: string[];
}

const TIME = ["segments.date", "segments.week", "segments.month", "segments.quarter", "segments.year", "segments.day_of_week", "segments.month_of_year"];
// geo_target_* segments per the v26 field reference (geo_target_country isn't selectable on the location views;
// the country is geographic_view.country_criterion_id).
const GEO_SEGMENTS = ["segments.geo_target_most_specific_location", "segments.geo_target_region", "segments.geo_target_state", "segments.geo_target_city", "segments.geo_target_metro"];
// geographic_view / user_location_view also take device, network and conversion action segments, but not
// segments.hour (https://developers.google.com/google-ads/api/fields/v26/geographic_view, read 2026-11-30). The
// airport, canton, county, district, postal code and province segments exist there too; the sim's geo targets
// don't have those types, so they aren't offered.
const LOCATION_VIEW_SEGMENTS = [...GEO_SEGMENTS, "segments.device", "segments.ad_network_type", "segments.conversion_action", "segments.conversion_action_name", "segments.conversion_action_category"];
const PERF = [...TIME, "segments.device", "segments.ad_network_type", "segments.hour", "segments.conversion_action", "segments.conversion_action_name", "segments.conversion_action_category"];

export const FROM_RESOURCES: Record<string, FromResource> = {
  customer: { attributed: ["customer"], level: "account", segments: PERF },
  campaign: { attributed: ["campaign", "campaign_budget", "customer"], level: "campaign", segments: PERF },
  campaign_budget: { attributed: ["campaign_budget", "customer"], level: "budget", segments: [...TIME] },
  ad_group: { attributed: ["ad_group", "campaign", "customer"], level: "adGroup", segments: PERF },
  ad_group_ad: { attributed: ["ad_group_ad", "ad_group", "campaign", "customer"], level: "ad", segments: PERF },
  ad_group_criterion: { attributed: ["ad_group_criterion", "ad_group", "campaign", "customer"], level: null, segments: [] },
  keyword_view: { attributed: ["keyword_view", "ad_group_criterion", "ad_group", "campaign", "customer"], level: "keyword", segments: PERF },
  search_term_view: {
    attributed: ["search_term_view", "ad_group", "campaign", "customer"],
    level: "searchTerm",
    segments: [...TIME, "segments.search_term_match_type", "segments.search_term_match_source", "segments.keyword.ad_group_criterion", "segments.keyword.info.text", "segments.keyword.info.match_type"],
  },
  asset_group: { attributed: ["asset_group", "campaign", "customer"], level: "assetGroup", segments: PERF },
  bidding_strategy: { attributed: ["bidding_strategy", "customer"], level: "biddingStrategy", segments: [...TIME, "segments.device", "segments.ad_network_type", "segments.hour"] },
  asset: { attributed: ["asset", "customer"], level: null, segments: [] },
  conversion_action: { attributed: ["conversion_action", "customer"], level: "conversionAction", segments: [...TIME] },
  campaign_criterion: { attributed: ["campaign_criterion", "campaign", "customer"], level: null, segments: [] },
  label: { attributed: ["label", "customer"], level: null, segments: [] },
  // Location views: customer is attributed, campaign and ad_group are segmenting resources (v26 field reference).
  geographic_view: { attributed: ["geographic_view", "ad_group", "campaign", "customer"], level: "location", segments: [...TIME, ...LOCATION_VIEW_SEGMENTS] },
  user_location_view: { attributed: ["user_location_view", "ad_group", "campaign", "customer"], level: "location", segments: [...TIME, ...LOCATION_VIEW_SEGMENTS] },
  landing_page_view: { attributed: ["landing_page_view", "campaign", "customer"], level: "landingPage", segments: [...TIME, "segments.device"] },
  // Change history (Tools > Change history). Needs a change_date_time range within the past 30 days and a LIMIT of at
  // most 10,000 (https://developers.google.com/google-ads/api/docs/change-event, read 2026-11-30).
  change_event: { attributed: ["change_event", "ad_group", "campaign", "customer"], level: null, segments: [] },
};

/** Resources that exist in the Google Ads API but aren't simulated by this compat layer yet. */
export const KNOWN_UNSUPPORTED_RESOURCES = new Set([
  "ad_group_asset",
  "campaign_asset",
  "shopping_performance_view",
  "change_status",
  "recommendation",
  "shared_set",
  "shared_criterion",
  "asset_group_asset",
  "asset_group_listing_group_filter",
  "audience",
  "user_list",
  "customer_client",
  "geo_target_constant",
  "gender_view",
  "age_range_view",
  "ad_group_audience_view",
  "campaign_audience_view",
  "performance_max_placement_view",
  "detail_placement_view",
  "experiment",
]);

/** Look up any field (attribute, segment or metric). */
export function fieldDef(name: string): FieldDef | undefined {
  if (name.startsWith("segments.")) return SEGMENT_INDEX.get(name);
  if (name.startsWith("metrics.")) return METRIC_INDEX.get(name);
  const res = resourceOf(name);
  return RESOURCE_FIELDS[res]?.get(name);
}

/** "ad_group_criterion.keyword.text" -> "ad_group_criterion". */
export function resourceOf(field: string): string {
  return field.split(".")[0]!;
}

export const isEnumField = (d: FieldDef) => d.type === "ENUM";
