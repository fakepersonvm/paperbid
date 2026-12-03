// OWNER: meta-spec. Reporting: stored metric keys, Ads Manager columns, column presets,
// breakdowns, date presets.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Meta Business Help Center, "About column presets in Meta Ads Manager"
//   https://www.facebook.com/business/help/181580096038351 (confirmed 2026-11-30; replaces 1007659352695962,
//   which did not surface): Performance (default), Delivery, Engagement, Video engagement, App engagement,
//   Carousel engagement, Performance and clicks, Sales, Offline conversions, Traffic, Messaging engagement,
//   App installs, Agency fee. "Setup" and "Ad relevance diagnostics" are kept as sim conveniences.
// - Meta Business Help Center, "About breakdowns" (By delivery / By action / By time)
//   https://www.facebook.com/business/help/1012583195515279 did not surface; replaced by "Navigate to breakdowns
//   in Meta Ads Manager" https://www.facebook.com/business/help/1798966537090251 (confirmed 2026-11-30: By time,
//   By delivery, By action; offsite conversions support age, gender, country, impression device, platform,
//   platform and device, and placement under By delivery).
//   "Specifications for breakdowns in Meta ads reporting" https://www.facebook.com/business/help/334565827335725
//   (confirmed) lists By object, By time, By delivery and By action.
// - Marketing API Insights: fields and breakdowns
//   https://developers.facebook.com/docs/marketing-api/insights/breakdowns
// - Metric definitions: "Glossary of ad terms" https://www.facebook.com/business/help/447834205249495 (confirmed
//   2026-11-30: "Glossary of ad terms: 0-B"; D-H is 1462703125551649) and individual metric pages such as
//   "Cost per optimization event" https://www.facebook.com/business/help/1707952432550214

/** Metric keys delivery writes into StatRow.metrics (platform "meta").
 * Conversion metrics are stored PER ATTRIBUTION WINDOW using "<metric>@<window>" keys (see
 * spec/attribution.ts META_ATTRIBUTION_WINDOWS), e.g. "purchases@7d_click", "purchase_value@1d_view".
 * Windows are disjoint buckets ("@1d_click" ⊂ "@7d_click" ⊂ "@28d_click" are CUMULATIVE click windows;
 * "@1d_ev" and "@1d_view" are disjoint from clicks). Results for a setting = clickWindow + ev + view.
 * Plain keys without "@" (e.g. "purchases") are NOT written; reporting derives them per setting. */
export const META_BASE_METRICS = [
  "spend",
  "impressions",
  "reach", // daily unique reach for the row's entity/day; multi-day reach is estimated at read time
  "clicks", // Clicks (all)
  "link_clicks",
  "outbound_clicks",
  "unique_link_clicks",
  "landing_page_views",
  "post_engagement",
  "post_reactions",
  "post_comments",
  "post_shares",
  "post_saves",
  "page_engagement",
  "page_likes",
  "instagram_profile_visits",
  "follows",
  "video_plays", // video starts
  "video_3s_views",
  "video_2s_continuous_views",
  "thruplays",
  "video_p25",
  "video_p50",
  "video_p75",
  "video_p95",
  "video_p100",
  "video_avg_watch_seconds_sum", // divide by video_plays for "Video average play time"
  "estimated_ad_recallers",
  "messaging_conversations_started",
  "calls_placed",
  "event_responses",
  "reminders_set",
  "leads_on_facebook", // instant form leads (not attribution-windowed; counted at submit time)
  "conversion_leads",
  "app_installs_on_meta",
  "instant_experience_opens",
  "carousel_card_clicks",
] as const;
export type MetaBaseMetric = (typeof META_BASE_METRICS)[number];

/** Windowed conversion metrics ("<metric>@<window>"). Value metrics pair with count metrics. */
export const META_CONVERSION_METRICS = [
  "purchases",
  "purchase_value",
  "adds_to_cart",
  "adds_to_cart_value",
  "checkouts_initiated",
  "checkouts_initiated_value",
  "adds_of_payment_info",
  "content_views",
  "searches",
  "adds_to_wishlist",
  "leads", // website leads (Lead pixel event) + on-Meta leads
  "registrations_completed",
  "contacts",
  "appointments_scheduled",
  "trials_started",
  "subscriptions",
  "subscriptions_value",
  "applications_submitted",
  "donations",
  "app_installs",
  "app_events",
  "app_purchases",
  "app_purchase_value",
  "in_store_purchases",
  "in_store_purchase_value",
  "custom_conversions", // per custom conversion: use StatRow.keys {customConversionId}
  "custom_conversion_value",
  "conversions", // count for the ad set's own optimization event (result metric for OFFSITE_CONVERSIONS/VALUE/APP_EVENTS)
  "conversion_value",
] as const;
export type MetaConversionMetric = (typeof META_CONVERSION_METRICS)[number];

/** Segment keys delivery writes on segmented StatRows. Each row has exactly one family. */
export const META_SEGMENT_FAMILIES = {
  age_gender: ["age", "gender"],
  country: ["country"],
  region: ["region"],
  placement: ["publisher_platform", "platform_position", "device_platform"],
  impression_device: ["impression_device"],
  hourly: ["hour"], // OPTIONAL: only "today" rows, aggregated; delivery may skip
} as const;
export type MetaSegmentFamily = keyof typeof META_SEGMENT_FAMILIES;

export const AGE_BUCKETS = ["18-24", "25-34", "35-44", "45-54", "55-64", "65+"] as const;
export const GENDER_BUCKETS = ["female", "male", "unknown"] as const;
export const DEVICE_PLATFORMS = ["mobile_app", "mobile_web", "desktop"] as const;
export const IMPRESSION_DEVICES = ["iphone", "android_smartphone", "ipad", "android_tablet", "desktop", "other"] as const;

/** Breakdowns menu (Ads Manager "Breakdown" dropdown). `simulated` = engine supports it. */
export const BREAKDOWNS = {
  delivery: [
    { id: "age", label: "Age", family: "age_gender", simulated: true },
    { id: "gender", label: "Gender", family: "age_gender", simulated: true },
    { id: "age_gender", label: "Age and gender", family: "age_gender", simulated: true },
    { id: "country", label: "Country", family: "country", simulated: true },
    { id: "region", label: "Region", family: "region", simulated: true },
    { id: "dma", label: "DMA region", family: null, simulated: false },
    { id: "impression_device", label: "Impression device", family: "impression_device", simulated: true },
    { id: "publisher_platform", label: "Platform", family: "placement", simulated: true },
    { id: "placement", label: "Placement", family: "placement", simulated: true },
    { id: "platform_and_device", label: "Platform and device", family: "placement", simulated: true },
    { id: "device_platform", label: "Device platform", family: "placement", simulated: true },
    { id: "hourly_advertiser", label: "Time of day (ad account time zone)", family: "hourly", simulated: false },
    { id: "hourly_viewer", label: "Time of day (viewer's time zone)", family: "hourly", simulated: false },
    { id: "product_id", label: "Product ID", family: null, simulated: true },
  ],
  action: [
    { id: "conversion_device", label: "Conversion device", family: null, simulated: false },
    { id: "destination", label: "Destination", family: null, simulated: false },
    { id: "post_reaction_type", label: "Post reaction type", family: null, simulated: false },
    { id: "video_view_type", label: "Video view type", family: null, simulated: false },
    { id: "video_sound", label: "Video sound", family: null, simulated: false },
    { id: "carousel_card", label: "Carousel card", family: null, simulated: false },
  ],
  time: [
    { id: "day", label: "Day", family: null, simulated: true },
    { id: "week", label: "Week", family: null, simulated: true },
    { id: "two_weeks", label: "2 weeks", family: null, simulated: true },
    { id: "month", label: "Month", family: null, simulated: true },
  ],
  dynamicCreative: [
    { id: "image_asset", label: "Image, video and slideshow", family: null, simulated: true },
    { id: "body_asset", label: "Text", family: null, simulated: true },
    { id: "title_asset", label: "Headline", family: null, simulated: true },
    { id: "description_asset", label: "Description", family: null, simulated: true },
    { id: "call_to_action_asset", label: "Call to action", family: null, simulated: true },
  ],
} as const;

export const DATE_PRESETS = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "today_and_yesterday", label: "Today and yesterday" },
  { id: "last_7d", label: "Last 7 days" },
  { id: "last_14d", label: "Last 14 days" },
  { id: "last_28d", label: "Last 28 days" },
  { id: "last_30d", label: "Last 30 days" },
  { id: "this_week_sun_today", label: "This week" },
  { id: "last_week_sun_sat", label: "Last week" },
  { id: "this_month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "maximum", label: "Maximum" },
] as const;
export type MetaDatePreset = (typeof DATE_PRESETS)[number]["id"];
/** Ads Manager default date range. */
export const DEFAULT_DATE_PRESET: MetaDatePreset = "last_7d";

export interface MetaColumnDef {
  id: string;
  label: string;
  group: "setup" | "delivery" | "performance" | "engagement" | "video" | "conversions" | "app" | "messaging" | "rankings" | "settings";
  /** "money" | "int" | "percent" | "ratio" | "text" | "status" | "date". */
  format: "money" | "int" | "decimal" | "percent" | "ratio" | "text" | "status" | "date";
  /** Formula over metric keys (reporting team implements); "setup" columns read entity fields. */
  formula?: string;
  description: string;
}

const col = (id: string, label: string, group: MetaColumnDef["group"], format: MetaColumnDef["format"], description: string, formula?: string): MetaColumnDef => ({ id, label, group, format, description, formula });

export const COLUMNS: MetaColumnDef[] = [
  col("name", "Name", "setup", "text", "The name of the campaign, ad set or ad."),
  col("delivery", "Delivery", "setup", "status", "The current status of your campaign, ad set or ad."),
  col("actions", "Actions", "setup", "text", "Recommendations and issues."),
  col("bid_strategy", "Bid strategy", "setup", "text", "The bid strategy for your campaign or ad set."),
  col("budget", "Budget", "setup", "money", "The maximum amount you're willing to spend on average each day (daily) or over the schedule (lifetime)."),
  col("attribution_setting", "Attribution setting", "setup", "text", "The attribution setting used for Results and other conversion columns."),
  col("results", "Results", "performance", "int", "The number of times your ad achieved an outcome, based on the objective and settings you selected.", "result metric under attribution setting"),
  col("reach", "Reach", "delivery", "int", "The number of Accounts Center accounts that saw your ads at least once.", "reach (estimated, deduplicated)"),
  col("frequency", "Frequency", "delivery", "decimal", "The average number of times each Accounts Center account saw your ad.", "impressions / reach"),
  col("impressions", "Impressions", "delivery", "int", "The number of times your ads were on screen.", "impressions"),
  col("cost_per_result", "Cost per result", "performance", "money", "The average cost per result from your ads.", "spend / results"),
  col("spend", "Amount spent", "performance", "money", "The estimated total amount of money you've spent on your campaign, ad set or ad during its schedule.", "spend"),
  col("end_time", "Ends", "setup", "date", "The end date of your schedule, or 'Ongoing'."),
  col("schedule", "Schedule", "setup", "text", "The start and end date of your schedule."),
  col("cpm", "CPM (cost per 1,000 impressions)", "delivery", "money", "The average cost for 1,000 impressions.", "spend / impressions * 1000"),
  col("link_clicks", "Link clicks", "engagement", "int", "The number of clicks on links within the ad that led to destinations or experiences, on or off Meta technologies.", "link_clicks"),
  col("cpc_link", "CPC (cost per link click)", "performance", "money", "The average cost for each link click.", "spend / link_clicks"),
  col("ctr_link", "CTR (link click-through rate)", "performance", "percent", "The percentage of times people saw your ad and performed a link click.", "link_clicks / impressions"),
  col("clicks_all", "Clicks (all)", "engagement", "int", "The number of clicks, likes, comments or shares on your ads.", "clicks"),
  col("ctr_all", "CTR (all)", "performance", "percent", "The percentage of times people saw your ad and performed a click (all).", "clicks / impressions"),
  col("cpc_all", "CPC (all)", "performance", "money", "The average cost for each click (all).", "spend / clicks"),
  col("outbound_clicks", "Outbound clicks", "engagement", "int", "The number of clicks on links that take people off Meta technologies.", "outbound_clicks"),
  col("landing_page_views", "Landing page views", "conversions", "int", "The number of times a person clicked an ad link and loaded the destination webpage.", "landing_page_views"),
  col("cost_per_landing_page_view", "Cost per landing page view", "conversions", "money", "The average cost for each landing page view.", "spend / landing_page_views"),
  col("purchases", "Purchases", "conversions", "int", "The number of purchase events attributed to your ads.", "purchases@setting"),
  col("purchase_value", "Purchases conversion value", "conversions", "money", "The total value of purchase conversions.", "purchase_value@setting"),
  col("cost_per_purchase", "Cost per purchase", "conversions", "money", "The average cost of a purchase.", "spend / purchases@setting"),
  col("purchase_roas", "Purchase ROAS (return on ad spend)", "conversions", "ratio", "The total return on ad spend (ROAS) from purchases.", "purchase_value@setting / spend"),
  col("adds_to_cart", "Adds to cart", "conversions", "int", "The number of add to cart events attributed to your ads.", "adds_to_cart@setting"),
  col("checkouts_initiated", "Checkouts initiated", "conversions", "int", "The number of initiate checkout events attributed to your ads.", "checkouts_initiated@setting"),
  col("leads", "Leads", "conversions", "int", "The number of leads attributed to your ads.", "leads@setting + leads_on_facebook"),
  col("cost_per_lead", "Cost per lead", "conversions", "money", "The average cost of a lead.", "spend / leads"),
  col("app_installs", "App installs", "app", "int", "The number of app installs attributed to your ads.", "app_installs@setting"),
  col("cost_per_app_install", "Cost per app install", "app", "money", "The average cost of an app install.", "spend / app_installs"),
  col("thruplays", "ThruPlays", "video", "int", "The number of times your video was played to completion, or for at least 15 seconds.", "thruplays"),
  col("cost_per_thruplay", "Cost per ThruPlay", "video", "money", "The average cost for each ThruPlay.", "spend / thruplays"),
  col("video_3s_views", "3-second video plays", "video", "int", "The number of times your video played for at least 3 seconds.", "video_3s_views"),
  col("video_p25", "Video plays at 25%", "video", "int", "The number of times your video was played at 25% of its length.", "video_p25"),
  col("video_p50", "Video plays at 50%", "video", "int", "The number of times your video was played at 50% of its length.", "video_p50"),
  col("video_p75", "Video plays at 75%", "video", "int", "The number of times your video was played at 75% of its length.", "video_p75"),
  col("video_p95", "Video plays at 95%", "video", "int", "The number of times your video was played at 95% of its length.", "video_p95"),
  col("video_p100", "Video plays at 100%", "video", "int", "The number of times your video was played at 100% of its length.", "video_p100"),
  col("video_avg_time", "Video average play time", "video", "decimal", "The average time a video was played.", "video_avg_watch_seconds_sum / video_plays"),
  col("post_engagement", "Post engagements", "engagement", "int", "The total number of actions people take involving your ads.", "post_engagement"),
  col("post_reactions", "Post reactions", "engagement", "int", "The number of reactions on your ads.", "post_reactions"),
  col("post_comments", "Post comments", "engagement", "int", "The number of comments on your ads.", "post_comments"),
  col("post_shares", "Post shares", "engagement", "int", "The number of shares of your ads.", "post_shares"),
  col("post_saves", "Post saves", "engagement", "int", "The number of times your ad was saved.", "post_saves"),
  col("page_likes", "Page likes", "engagement", "int", "The number of likes of your Facebook Page attributed to your ads.", "page_likes"),
  col("instagram_profile_visits", "Instagram profile visits", "engagement", "int", "The number of times your Instagram profile was visited from your ad.", "instagram_profile_visits"),
  col("messaging_conversations_started", "Messaging conversations started", "messaging", "int", "The number of times people started a conversation with your business after at least 7 days of inactivity.", "messaging_conversations_started"),
  col("cost_per_messaging_conversation", "Cost per messaging conversation started", "messaging", "money", "The average cost per messaging conversation started.", "spend / messaging_conversations_started"),
  col("estimated_ad_recallers", "Estimated ad recall lift (people)", "delivery", "int", "An estimate of the number of additional people who may remember seeing your ads, if asked, within 2 days.", "estimated_ad_recallers"),
  col("quality_ranking", "Quality ranking", "rankings", "text", "A ranking of your ad's perceived quality compared to ads competing for the same audience."),
  col("engagement_rate_ranking", "Engagement rate ranking", "rankings", "text", "A ranking of your ad's expected engagement rate compared to ads competing for the same audience."),
  col("conversion_rate_ranking", "Conversion rate ranking", "rankings", "text", "A ranking of your ad's expected conversion rate compared to ads with your optimization goal competing for the same audience."),
  col("last_significant_edit", "Last significant edit", "settings", "date", "The date of the last edit that caused your ad set to re-enter the learning phase."),
  col("objective", "Objective", "settings", "text", "The objective you selected for your campaign."),
  col("performance_goal", "Performance goal", "settings", "text", "The performance goal of your ad set."),
  col("created", "Date created", "settings", "date", "The date the campaign, ad set or ad was created."),
  col("last_edited", "Date last edited", "settings", "date", "The date the campaign, ad set or ad was last edited."),
  col("campaign_id", "Campaign ID", "settings", "text", "The ID number of your campaign."),
  col("adset_id", "Ad set ID", "settings", "text", "The ID number of your ad set."),
  col("ad_id", "Ad ID", "settings", "text", "The ID number of your ad."),
];

export const COLUMN_PRESETS: Record<string, { label: string; columns: string[] }> = {
  performance: { label: "Performance", columns: ["name", "delivery", "actions", "bid_strategy", "budget", "attribution_setting", "results", "reach", "frequency", "cost_per_result", "spend", "end_time"] },
  setup: { label: "Setup", columns: ["name", "delivery", "objective", "performance_goal", "bid_strategy", "budget", "attribution_setting", "schedule", "last_significant_edit", "created", "last_edited"] },
  delivery: { label: "Delivery", columns: ["name", "delivery", "reach", "frequency", "impressions", "cpm", "spend", "end_time", "schedule"] },
  engagement: { label: "Engagement", columns: ["name", "delivery", "post_engagement", "post_reactions", "post_comments", "post_shares", "post_saves", "page_likes", "link_clicks", "cpc_link", "spend"] },
  video_engagement: { label: "Video engagement", columns: ["name", "delivery", "impressions", "video_3s_views", "thruplays", "cost_per_thruplay", "video_p25", "video_p50", "video_p75", "video_p95", "video_p100", "video_avg_time", "spend"] },
  app_engagement: { label: "App engagement", columns: ["name", "delivery", "app_installs", "cost_per_app_install", "link_clicks", "cpc_link", "spend"] },
  carousel_engagement: { label: "Carousel engagement", columns: ["name", "delivery", "reach", "impressions", "clicks_all", "ctr_all", "link_clicks", "ctr_link", "spend"] },
  messaging_engagement: { label: "Messaging engagement", columns: ["name", "delivery", "messaging_conversations_started", "cost_per_messaging_conversation", "link_clicks", "spend"] },
  performance_and_clicks: { label: "Performance and clicks", columns: ["name", "delivery", "results", "reach", "impressions", "cost_per_result", "spend", "cpm", "link_clicks", "cpc_link", "ctr_link", "clicks_all", "ctr_all", "cpc_all"] },
  sales: { label: "Sales", columns: ["name", "delivery", "results", "cost_per_result", "link_clicks", "ctr_link", "cpc_link", "purchases", "purchase_roas", "spend"] },
  traffic: { label: "Traffic", columns: ["name", "delivery", "link_clicks", "results", "cost_per_result", "reach", "frequency", "landing_page_views", "cost_per_landing_page_view", "spend"] },
  app_installs: { label: "App installs", columns: ["name", "delivery", "app_installs", "cost_per_app_install", "reach", "impressions", "spend"] },
  ad_relevance: { label: "Ad relevance diagnostics", columns: ["name", "delivery", "quality_ranking", "engagement_rate_ranking", "conversion_rate_ranking", "impressions", "spend"] },
};
export const DEFAULT_COLUMN_PRESET = "performance";

/** Ad relevance diagnostics ranking values (need >= 500 impressions). */
export const RANKING_VALUES = ["ABOVE_AVERAGE", "AVERAGE", "BELOW_AVERAGE_35", "BELOW_AVERAGE_20", "BELOW_AVERAGE_10", "UNKNOWN"] as const;
export type MetaRanking = (typeof RANKING_VALUES)[number];
export const RANKING_LABELS: Record<MetaRanking, string> = {
  ABOVE_AVERAGE: "Above average",
  AVERAGE: "Average",
  BELOW_AVERAGE_35: "Below average (bottom 35% of ads)",
  BELOW_AVERAGE_20: "Below average (bottom 20% of ads)",
  BELOW_AVERAGE_10: "Below average (bottom 10% of ads)",
  UNKNOWN: "—",
};
export const RANKING_MIN_IMPRESSIONS = 500;

/** Reporting freshness (simulated; Ads Manager stats generally refresh within ~15 minutes, conversion
 * data can take longer, especially server events and view-through). */
export const REPORTING_DELAY = {
  deliveryMinutes: 15,
  clickConversionsHours: 1,
  serverEventHoursMax: 3,
  viewThroughHours: 6,
  /** Conversions keep arriving for up to the click window after the impression day. */
} as const;
