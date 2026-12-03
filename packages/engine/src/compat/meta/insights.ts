// OWNER: api-compat. Marketing API Insights (GET /{object}/insights) over the engine's meta.insights.
//
// Reference (verified 2026-11): https://developers.facebook.com/docs/marketing-api/insights/parameters
// and .../reference/ad-account/insights. Shapes reproduced:
//   - every metric is a string ("123", "45.67"); actions / action_values / cost_per_action_type /
//     purchase_roas are arrays of {action_type, value, <window>?}
//   - date_preset (default last_30d, "last_Nd" presets end yesterday), time_range, time_ranges,
//     time_increment (1-90, monthly, all_days), level, breakdowns, action_attribution_windows (1d_click,
//     7d_click, 28d_click, 1d_ev, 1d_view; 7d_view and 28d_view were removed 2026-01-12 and return
//     nothing), action_report_time, use_account_attribution_setting, filtering, sort, summary
//   - rows with no delivery are left out; date_start / date_stop on every row
// The engine applies reporting delay and attribution lag, so recent conversions keep arriving.

import { query as engineQuery } from "../../core/engine.ts";
import { addDays, dateRange } from "../../core/time.ts";
import type { SimState } from "../../core/types.ts";
import type { MetaAd, MetaAdSet, MetaCampaign } from "../../meta/types.ts";
import { computeDeliveryStatus } from "../../meta/model.ts";
import { META_ATTRIBUTION_WINDOWS } from "../../meta/spec/attribution.ts";
import { boolParam, invalidParam, int, jsonParam, listParam, money, num, paginate, type Params } from "./graph.ts";
import { actId } from "./objects.ts";
import { accountDate } from "../../core/clock.ts";

type Obj = Record<string, unknown>;
type Level = "account" | "campaign" | "adset" | "ad";
const LEVEL_DEPTH: Record<Level, number> = { account: 0, campaign: 1, adset: 2, ad: 3 };

export const GRAPH_DATE_PRESETS = [
  "today",
  "yesterday",
  "this_month",
  "last_month",
  "this_quarter",
  "maximum",
  "data_maximum",
  "last_3d",
  "last_7d",
  "last_14d",
  "last_28d",
  "last_30d",
  "last_90d",
  "last_week_mon_sun",
  "last_week_sun_sat",
  "last_quarter",
  "last_year",
  "this_week_mon_today",
  "this_week_sun_today",
  "this_year",
] as const;

const BREAKDOWNS = ["age", "gender", "country", "region", "publisher_platform", "platform_position", "impression_device", "device_platform", "hourly_stats_aggregated_by_advertiser_time_zone", "hourly_stats_aggregated_by_audience_time_zone", "product_id"];
const UNSIMULATED_BREAKDOWNS = ["dma", "frequency_value", "place_page_id", "user_segment_key", "conversion_destination", "is_conversion_id_modeled", "media_asset_url", "body_asset", "title_asset", "image_asset", "video_asset", "description_asset", "call_to_action_asset", "link_url_asset", "ad_format_asset", "skan_conversion_id", "app_id", "mmm", "marketing_messages_btn_name"];
const REMOVED_WINDOWS = ["7d_view", "28d_view"];

/** Conversion metrics -> Graph action types (first entry is used for cost_per_* and roas). */
export const ACTION_TYPES: Array<{ metric: string; value?: string; types: string[] }> = [
  { metric: "purchases", value: "purchase_value", types: ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"] },
  { metric: "adds_to_cart", value: "adds_to_cart_value", types: ["omni_add_to_cart", "add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"] },
  { metric: "checkouts_initiated", value: "checkouts_initiated_value", types: ["omni_initiated_checkout", "initiate_checkout", "offsite_conversion.fb_pixel_initiate_checkout"] },
  { metric: "adds_of_payment_info", types: ["add_payment_info", "offsite_conversion.fb_pixel_add_payment_info"] },
  { metric: "content_views", types: ["omni_view_content", "view_content", "offsite_conversion.fb_pixel_view_content"] },
  { metric: "searches", types: ["omni_search", "search", "offsite_conversion.fb_pixel_search"] },
  { metric: "adds_to_wishlist", types: ["add_to_wishlist", "offsite_conversion.fb_pixel_add_to_wishlist"] },
  { metric: "registrations_completed", types: ["omni_complete_registration", "complete_registration", "offsite_conversion.fb_pixel_complete_registration"] },
  { metric: "contacts", types: ["contact_total", "contact_website"] },
  { metric: "appointments_scheduled", types: ["schedule_total", "schedule_website"] },
  { metric: "trials_started", types: ["start_trial_total", "start_trial_website"] },
  { metric: "subscriptions", value: "subscriptions_value", types: ["subscribe_total", "subscribe_website"] },
  { metric: "applications_submitted", types: ["submit_application_total", "submit_application_website"] },
  { metric: "donations", types: ["donate_total", "donate_website"] },
  { metric: "app_installs", types: ["omni_app_install", "mobile_app_install"] },
  { metric: "app_purchases", value: "app_purchase_value", types: ["app_custom_event.fb_mobile_purchase"] },
  { metric: "in_store_purchases", value: "in_store_purchase_value", types: ["offline_conversion.purchase"] },
  { metric: "custom_conversions", value: "custom_conversion_value", types: ["offsite_conversion.fb_pixel_custom"] },
];
/** Engagement actions (not attributed). */
const ENGAGEMENT_ACTIONS: Array<{ type: string; metrics: string[] }> = [
  { type: "link_click", metrics: ["link_clicks"] },
  { type: "landing_page_view", metrics: ["landing_page_views"] },
  { type: "post_engagement", metrics: ["post_engagement"] },
  { type: "page_engagement", metrics: ["post_engagement", "page_likes"] },
  { type: "post_reaction", metrics: ["post_reactions"] },
  { type: "comment", metrics: ["post_comments"] },
  { type: "post", metrics: ["post_shares"] },
  { type: "onsite_conversion.post_save", metrics: ["post_saves"] },
  { type: "like", metrics: ["page_likes"] },
  { type: "video_view", metrics: ["video_3s_views"] },
  { type: "onsite_conversion.messaging_conversation_started_7d", metrics: ["messaging_conversations_started"] },
  { type: "onsite_conversion.lead_grouped", metrics: ["leads_on_facebook"] },
  { type: "leadgen_grouped", metrics: ["leads_on_facebook"] },
  { type: "click_to_call_call_confirm", metrics: ["calls_placed"] },
  { type: "instagram_profile_visit", metrics: ["instagram_profile_visits"] },
];
const RAW_METRICS = [
  "link_clicks",
  "landing_page_views",
  "outbound_clicks",
  "post_engagement",
  "post_reactions",
  "post_comments",
  "post_shares",
  "post_saves",
  "page_likes",
  "video_3s_views",
  "video_2s_continuous_views",
  "video_plays",
  "thruplays",
  "video_p25",
  "video_p50",
  "video_p75",
  "video_p95",
  "video_p100",
  "video_avg_watch_seconds_sum",
  "messaging_conversations_started",
  "leads_on_facebook",
  "calls_placed",
  "instagram_profile_visits",
  "estimated_ad_recallers",
  "unique_link_clicks",
  "event_responses",
  "reminders_set",
];

/** Graph insights fields this layer can produce (anything else -> #100 nonexisting field). */
export const INSIGHTS_FIELDS = new Set([
  "account_id",
  "account_name",
  "account_currency",
  "campaign_id",
  "campaign_name",
  "adset_id",
  "adset_name",
  "ad_id",
  "ad_name",
  "objective",
  "optimization_goal",
  "buying_type",
  "attribution_setting",
  "date_start",
  "date_stop",
  "impressions",
  "reach",
  "frequency",
  "spend",
  "clicks",
  "unique_clicks",
  "cpc",
  "cpm",
  "cpp",
  "ctr",
  "unique_ctr",
  "inline_link_clicks",
  "unique_inline_link_clicks",
  "inline_link_click_ctr",
  "cost_per_inline_link_click",
  "outbound_clicks",
  "outbound_clicks_ctr",
  "cost_per_outbound_click",
  "inline_post_engagement",
  "cost_per_inline_post_engagement",
  "estimated_ad_recallers",
  "estimated_ad_recall_rate",
  "actions",
  "action_values",
  "conversions",
  "conversion_values",
  "cost_per_action_type",
  "cost_per_conversion",
  "purchase_roas",
  "website_purchase_roas",
  "mobile_app_purchase_roas",
  "video_play_actions",
  "video_thruplay_watched_actions",
  "video_p25_watched_actions",
  "video_p50_watched_actions",
  "video_p75_watched_actions",
  "video_p95_watched_actions",
  "video_p100_watched_actions",
  "video_avg_time_watched_actions",
  "video_continuous_2_sec_watched_actions",
  "cost_per_thruplay",
  "quality_ranking",
  "engagement_rate_ranking",
  "conversion_rate_ranking",
  "results",
  "cost_per_result",
  "full_view_impressions",
  "social_spend",
  "created_time",
  "updated_time",
]);
const DEFAULT_FIELDS = ["impressions", "spend", "date_start", "date_stop"];

export interface InsightsScope {
  accountId: string;
  /** Node the edge hangs off. */
  nodeLevel: Level;
  nodeId: string | null;
}

interface Range {
  since: string;
  until: string;
}

function firstStatDate(state: SimState, accountId: string): string {
  let min: string | null = null;
  for (const r of state.stats) if (r.accountId === accountId && (min === null || r.date < min)) min = r.date;
  return min ?? accountDate(state, accountId);
}

export function graphPresetRange(state: SimState, accountId: string, preset: string): Range {
  // date_preset is relative to today in the ad account's time zone.
  const today = accountDate(state, accountId);
  const y = addDays(today, -1);
  const dow = new Date(today + "T00:00:00Z").getUTCDay();
  const sunday = addDays(today, -dow);
  const monday = addDays(today, -((dow + 6) % 7));
  const month = today.slice(0, 8) + "01";
  const q = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1;
  const quarter = `${today.slice(0, 4)}-${String(q).padStart(2, "0")}-01`;
  const lastN = (n: number) => ({ since: addDays(today, -n), until: y });
  switch (preset) {
    case "today":
      return { since: today, until: today };
    case "yesterday":
      return { since: y, until: y };
    case "this_month":
      return { since: month, until: today };
    case "last_month": {
      const end = addDays(month, -1);
      return { since: end.slice(0, 8) + "01", until: end };
    }
    case "this_quarter":
      return { since: quarter, until: today };
    case "last_quarter": {
      const end = addDays(quarter, -1);
      const lq = Math.floor((Number(end.slice(5, 7)) - 1) / 3) * 3 + 1;
      return { since: `${end.slice(0, 4)}-${String(lq).padStart(2, "0")}-01`, until: end };
    }
    case "maximum":
    case "data_maximum":
      return { since: firstStatDate(state, accountId), until: today };
    case "last_3d":
      return lastN(3);
    case "last_7d":
      return lastN(7);
    case "last_14d":
      return lastN(14);
    case "last_28d":
      return lastN(28);
    case "last_30d":
      return lastN(30);
    case "last_90d":
      return lastN(90);
    case "last_week_mon_sun":
      return { since: addDays(monday, -7), until: addDays(monday, -1) };
    case "last_week_sun_sat":
      return { since: addDays(sunday, -7), until: addDays(sunday, -1) };
    case "this_week_mon_today":
      return { since: monday, until: today };
    case "this_week_sun_today":
      return { since: sunday, until: today };
    case "last_year": {
      const yr = Number(today.slice(0, 4)) - 1;
      return { since: `${yr}-01-01`, until: `${yr}-12-31` };
    }
    case "this_year":
      return { since: `${today.slice(0, 4)}-01-01`, until: today };
  }
  throw invalidParam(`(#100) date_preset must be one of the following values: ${GRAPH_DATE_PRESETS.join(", ")}`);
}

function parseRange(v: unknown, name: string): Range {
  const r = jsonParam(v) as Obj;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!r || typeof r !== "object" || !iso.test(String(r.since)) || !iso.test(String(r.until))) throw invalidParam(`(#100) ${name} must be a JSON object like {"since":"2026-11-01","until":"2026-11-30"}`);
  if (String(r.since) > String(r.until)) throw invalidParam(`(#100) ${name}: since must be on or before until`);
  return { since: String(r.since), until: String(r.until) };
}

/** Split a range into time_increment buckets. */
function buckets(r: Range, inc: string): Range[] {
  if (inc === "all_days") return [r];
  if (inc === "monthly") {
    const out: Range[] = [];
    let start = r.since;
    while (start <= r.until) {
      const nextMonth = addDays(start.slice(0, 8) + "28", 4).slice(0, 8) + "01";
      const end = addDays(nextMonth, -1);
      out.push({ since: start, until: end < r.until ? end : r.until });
      start = nextMonth;
    }
    return out;
  }
  const n = Number(inc);
  const out: Range[] = [];
  for (let d = r.since; d <= r.until; d = addDays(d, n)) {
    const end = addDays(d, n - 1);
    out.push({ since: d, until: end < r.until ? end : r.until });
  }
  return out;
}

interface EngineRow {
  level: Level;
  id: string;
  name: string;
  campaignId: string | null;
  adSetId: string | null;
  adId: string | null;
  dateStart: string;
  dateStop: string;
  breakdown: Record<string, string>;
  values: Record<string, number | string | null>;
  resultType: string | null;
}

const num0 = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function mapBreakdowns(list: string[]): string[] {
  for (const b of list) {
    if (UNSIMULATED_BREAKDOWNS.includes(b)) throw invalidParam(`(#100) Paperbid (simulated) doesn't simulate the ${b} breakdown yet. Supported: ${BREAKDOWNS.join(", ")}`);
    if (!BREAKDOWNS.includes(b)) throw invalidParam(`(#100) breakdowns[0] must be one of the following values: ${BREAKDOWNS.join(", ")}`);
  }
  const s = new Set(list);
  const out: string[] = [];
  if (s.has("age")) out.push("age");
  if (s.has("gender")) out.push("gender");
  if (s.has("country")) out.push("country");
  if (s.has("region")) out.push("region");
  if (s.has("platform_position")) out.push(s.has("impression_device") ? "platform_and_device" : "placement");
  else if (s.has("publisher_platform")) out.push(s.has("impression_device") ? "platform_and_device" : "publisher_platform");
  else if (s.has("impression_device")) out.push("impression_device");
  if (s.has("device_platform")) out.push("device_platform");
  if (s.has("hourly_stats_aggregated_by_advertiser_time_zone")) out.push("hourly_advertiser");
  if (s.has("hourly_stats_aggregated_by_audience_time_zone")) out.push("hourly_viewer");
  if (s.has("product_id")) out.push("product_id");
  return out;
}

const GRAPH_TO_ENGINE_COLUMN: Record<string, string> = {
  impressions: "impressions",
  reach: "reach",
  frequency: "frequency",
  spend: "spend",
  clicks: "clicks_all",
  ctr: "ctr_all",
  cpc: "cpc_all",
  cpm: "cpm",
  inline_link_clicks: "link_clicks",
  inline_link_click_ctr: "ctr_link",
  cost_per_inline_link_click: "cpc_link",
};

function filteringFor(v: unknown): { engine: Obj[]; post: Array<{ field: string; operator: string; value: unknown }> } {
  const list = jsonParam(v);
  if (list === undefined) return { engine: [], post: [] };
  if (!Array.isArray(list)) throw invalidParam("(#100) filtering must be a JSON array like [{\"field\":\"campaign.name\",\"operator\":\"CONTAIN\",\"value\":\"Sale\"}]");
  const engine: Obj[] = [];
  const post: Array<{ field: string; operator: string; value: unknown }> = [];
  for (const f of list as Obj[]) {
    const field = String(f.field ?? "");
    const operator = String(f.operator ?? "").toUpperCase();
    if (!field || !operator) throw invalidParam("(#100) filtering: each filter needs field, operator and value");
    if (field.endsWith("effective_status") || field.endsWith(".delivery_info") || field === "action_type") {
      post.push({ field, operator, value: f.value });
      continue;
    }
    const engField = field.endsWith(".name") ? field : field.endsWith(".id") ? field : GRAPH_TO_ENGINE_COLUMN[field] ?? field;
    const ops: Record<string, string> = { EQUAL: "EQUAL", NOT_EQUAL: "NOT_EQUAL", GREATER_THAN: "GREATER_THAN", LESS_THAN: "LESS_THAN", IN: "IN", NOT_IN: "NOT_IN", CONTAIN: "CONTAIN", NOT_CONTAIN: "NOT_CONTAIN", GREATER_THAN_OR_EQUAL: "GREATER_THAN", LESS_THAN_OR_EQUAL: "LESS_THAN", IN_RANGE: "GREATER_THAN" };
    if (!ops[operator]) throw invalidParam(`(#100) filtering: operator ${operator} is not supported`);
    engine.push({ field: engField, operator: ops[operator], value: Array.isArray(f.value) ? (f.value as unknown[]).map(String) : typeof f.value === "number" ? f.value : String(f.value) });
  }
  return { engine, post };
}

export interface GraphInsightsOptions {
  baseUrl: string | null;
}

/** Run GET /{node}/insights. Returns the Graph JSON body {data, paging?, summary?}. */
export function graphInsights(state: SimState, scope: InsightsScope, params: Params, opts: GraphInsightsOptions): Obj {
  const level = (params.level ?? scope.nodeLevel) as Level;
  if (!(level in LEVEL_DEPTH)) throw invalidParam("(#100) level must be one of the following values: ad, adset, campaign, account");
  if (LEVEL_DEPTH[level] < LEVEL_DEPTH[scope.nodeLevel]) throw invalidParam(`(#100) level ${level} is not valid for a ${scope.nodeLevel === "adset" ? "ad set" : scope.nodeLevel} node. Use ${Object.keys(LEVEL_DEPTH).filter((l) => LEVEL_DEPTH[l as Level] >= LEVEL_DEPTH[scope.nodeLevel]).join(", ")}.`);
  const fields = listParam(params.fields) ?? DEFAULT_FIELDS;
  for (const f of fields) if (!INSIGHTS_FIELDS.has(f)) throw invalidParam(`(#100) ${f} is not valid for fields param. Paperbid (simulated) supports: ${[...INSIGHTS_FIELDS].join(", ")}`);
  const windows = listParam(params.action_attribution_windows) ?? [];
  for (const w of windows) if (w !== "default" && !(META_ATTRIBUTION_WINDOWS as readonly string[]).includes(w) && !REMOVED_WINDOWS.includes(w)) throw invalidParam(`(#100) action_attribution_windows[0] must be one of the following values: 1d_view, 1d_ev, 1d_click, 7d_click, 28d_click, default`);
  const liveWindows = windows.filter((w) => (META_ATTRIBUTION_WINDOWS as readonly string[]).includes(w));
  const inc = params.time_increment === undefined ? "all_days" : String(params.time_increment);
  if (inc !== "all_days" && inc !== "monthly" && !(Number.isInteger(Number(inc)) && Number(inc) >= 1 && Number(inc) <= 90)) throw invalidParam("(#100) time_increment must be an integer between 1 and 90, monthly or all_days");
  const breakdowns = mapBreakdowns(listParam(params.breakdowns) ?? []);
  const reportTime = params.action_report_time === undefined ? "impression" : String(params.action_report_time);
  if (!["impression", "conversion", "mixed", "lifetime"].includes(reportTime)) throw invalidParam("(#100) action_report_time must be one of the following values: impression, conversion, mixed, lifetime");

  const ranges: Range[] = [];
  if (params.time_ranges !== undefined) {
    const list = jsonParam(params.time_ranges);
    if (!Array.isArray(list) || !list.length) throw invalidParam("(#100) time_ranges must be a JSON array of {since, until}");
    for (const r of list) ranges.push(parseRange(r, "time_ranges"));
  } else if (params.time_range !== undefined) ranges.push(parseRange(params.time_range, "time_range"));
  else ranges.push(graphPresetRange(state, scope.accountId, String(params.date_preset ?? "last_30d")));
  const today = accountDate(state, scope.accountId);
  for (const r of ranges) {
    if (r.since < addDays(today, -37 * 31)) throw invalidParam("(#3018) The start date of the time range cannot be beyond 37 months from the current date");
  }

  const { engine: engineFilters, post } = filteringFor(params.filtering);
  const includeDeleted = post.some((f) => f.field.endsWith("effective_status") && JSON.stringify(f.value).includes("DELETED"));
  const sortSpec = listParam(params.sort)?.[0];
  let sort: Obj | undefined;
  if (sortSpec) {
    const m = /^(.+)_(ascending|descending)$/.exec(sortSpec);
    if (!m) throw invalidParam("(#100) sort must look like spend_descending or impressions_ascending");
    sort = { field: GRAPH_TO_ENGINE_COLUMN[m[1]!] ?? m[1], direction: m[2] === "ascending" ? "asc" : "desc" };
  }

  const engineFields = new Set<string>(["name", "results", "cost_per_result", "impressions", "reach", "frequency", "spend", "clicks_all", "cpm", ...RAW_METRICS]);
  for (const a of ACTION_TYPES) {
    engineFields.add(a.metric);
    if (a.value) engineFields.add(a.value);
    for (const w of liveWindows) {
      engineFields.add(`${a.metric}@${w}`);
      if (a.value) engineFields.add(`${a.value}@${w}`);
    }
  }
  engineFields.add("leads");
  for (const w of liveWindows) engineFields.add(`leads@${w}`);

  const rows: EngineRow[] = [];
  let summaryValues: Record<string, number | string | null> | null = null;
  const base = {
    accountId: scope.accountId,
    level,
    ids: scope.nodeId ? [scope.nodeId] : undefined,
    breakdowns,
    fields: [...engineFields],
    actionReportTime: reportTime === "lifetime" ? "impression" : reportTime,
    useAccountAttributionSetting: boolParam(params.use_account_attribution_setting) ?? false,
    includeDeleted,
    filtering: engineFilters.length ? engineFilters : undefined,
    sort,
    limit: 5000,
  };
  for (const r of ranges) {
    const parts = inc === "1" ? [r] : buckets(r, inc);
    for (const b of parts) {
      const res = engineQuery<{ rows: EngineRow[]; summary: EngineRow }>(state, "meta.insights", { ...base, timeRange: b, timeIncrement: inc === "1" ? 1 : "all_days" });
      rows.push(...res.rows);
      if (!summaryValues) summaryValues = res.summary.values;
    }
  }
  let filtered = rows;
  for (const f of post) {
    if (!f.field.endsWith("effective_status")) continue;
    const want = (Array.isArray(f.value) ? f.value : [f.value]).map(String);
    filtered = filtered.filter((r) => {
      const lvl = f.field.startsWith("campaign") ? "campaign" : f.field.startsWith("adset") ? "adset" : f.field.startsWith("ad") ? "ad" : level;
      const id = lvl === "campaign" ? r.campaignId : lvl === "adset" ? r.adSetId : lvl === "ad" ? r.adId : null;
      if (!id || lvl === "account") return true;
      const eff = computeDeliveryStatus(state, lvl as "campaign" | "adset" | "ad", id)?.effectiveStatus ?? "";
      const inList = want.includes(eff);
      return f.operator === "NOT_IN" ? !inList : inList;
    });
  }
  const out = filtered.map((r) => toGraphRow(state, r, fields, liveWindows, scope.accountId));
  const page = paginate(out, params, opts.baseUrl);
  const body: Obj = { ...page };
  const summaryFields = params.summary !== undefined ? listParam(params.summary) : boolParam(params.default_summary) ? fields : undefined;
  if (summaryFields && summaryValues) {
    const s = toGraphRow(state, { level: "account", id: scope.accountId, name: "", campaignId: null, adSetId: null, adId: null, dateStart: ranges[0]!.since, dateStop: ranges.at(-1)!.until, breakdown: {}, values: summaryValues, resultType: null }, summaryFields.filter((f) => !["account_id", "account_name", "campaign_id", "campaign_name", "adset_id", "adset_name", "ad_id", "ad_name"].includes(f)), liveWindows, scope.accountId);
    body.summary = s;
  }
  return body;
}

function actionList(values: Record<string, number | string | null>, windows: string[], kind: "count" | "value"): Obj[] {
  const out: Obj[] = [];
  const g = (k: string) => num0(values[k]);
  for (const e of kind === "count" ? ENGAGEMENT_ACTIONS : []) {
    const v = e.metrics.reduce((a, m) => a + g(m), 0);
    if (v > 0) out.push({ action_type: e.type, value: int(v) });
  }
  const leads = g("leads");
  const leadsOnMeta = g("leads_on_facebook");
  if (kind === "count" && leads > 0) {
    const row: Obj = { action_type: "lead", value: int(leads) };
    for (const w of windows) row[w] = int(g(`leads@${w}`) + leadsOnMeta);
    out.push(row);
    if (leads - leadsOnMeta > 0) {
      const web: Obj = { action_type: "offsite_conversion.fb_pixel_lead", value: int(leads - leadsOnMeta) };
      for (const w of windows) web[w] = int(g(`leads@${w}`));
      out.push(web);
    }
  }
  for (const a of ACTION_TYPES) {
    const key = kind === "count" ? a.metric : a.value;
    if (!key) continue;
    const v = g(key);
    if (v <= 0 && !windows.some((w) => g(`${key}@${w}`) > 0)) continue;
    for (const t of a.types) {
      const row: Obj = { action_type: t, value: kind === "count" ? int(v) : money(v) };
      for (const w of windows) row[w] = kind === "count" ? int(g(`${key}@${w}`)) : money(g(`${key}@${w}`));
      out.push(row);
    }
  }
  return out;
}

function toGraphRow(state: SimState, r: EngineRow, fields: string[], windows: string[], accountId: string): Obj {
  const v = r.values;
  const g = (k: string) => num0(v[k]);
  const spend = g("spend");
  const imps = g("impressions");
  const reach = g("reach");
  const clicks = g("clicks_all");
  const link = g("link_clicks");
  const campaign: MetaCampaign | undefined = r.campaignId ? state.meta.campaigns[r.campaignId] : undefined;
  const adSet: MetaAdSet | undefined = r.adSetId ? state.meta.adSets[r.adSetId] : undefined;
  const ad: MetaAd | undefined = r.adId ? state.meta.ads[r.adId] : undefined;
  const out: Obj = {};
  const per = (a: number, b: number, scale = 1) => (b > 0 ? num((a / b) * scale) : undefined);
  const actions = () => actionList(v, windows, "count");
  for (const f of fields) {
    let x: unknown;
    switch (f) {
      case "account_id":
        x = actId(accountId);
        break;
      case "account_name":
        x = state.accounts[accountId]?.name;
        break;
      case "account_currency":
        x = state.accounts[accountId]?.currency ?? "USD";
        break;
      case "campaign_id":
        x = r.campaignId ?? undefined;
        break;
      case "campaign_name":
        x = campaign?.name;
        break;
      case "adset_id":
        x = r.adSetId ?? undefined;
        break;
      case "adset_name":
        x = adSet?.name;
        break;
      case "ad_id":
        x = r.adId ?? undefined;
        break;
      case "ad_name":
        x = ad?.name;
        break;
      case "objective":
        x = campaign?.objective;
        break;
      case "optimization_goal":
        x = adSet?.performanceGoal;
        break;
      case "buying_type":
        x = campaign?.buyingType;
        break;
      case "attribution_setting":
        x = adSet ? `${adSet.attribution.clickThroughDays}d_click${adSet.attribution.viewThroughDays ? "_1d_view" : ""}${adSet.attribution.engageThroughDays ? "_1d_ev" : ""}` : "mixed";
        break;
      case "date_start":
        x = r.dateStart;
        break;
      case "date_stop":
        x = r.dateStop;
        break;
      case "impressions":
        x = int(imps);
        break;
      case "reach":
        x = int(reach);
        break;
      case "frequency":
        x = per(imps, reach);
        break;
      case "spend":
        x = money(spend);
        break;
      case "social_spend":
        x = "0";
        break;
      case "clicks":
        x = int(clicks);
        break;
      case "unique_clicks":
        x = int(Math.min(clicks, Math.round(clicks * 0.91)));
        break;
      case "cpc":
        x = per(spend, clicks);
        break;
      case "cpm":
        x = per(spend, imps, 1000);
        break;
      case "cpp":
        x = per(spend, reach, 1000);
        break;
      case "ctr":
        x = per(clicks, imps, 100) ?? "0";
        break;
      case "unique_ctr":
        x = per(Math.round(clicks * 0.91), reach, 100);
        break;
      case "inline_link_clicks":
        x = int(link);
        break;
      case "unique_inline_link_clicks":
        x = int(g("unique_link_clicks") || link);
        break;
      case "inline_link_click_ctr":
        x = per(link, imps, 100);
        break;
      case "cost_per_inline_link_click":
        x = per(spend, link);
        break;
      case "outbound_clicks":
        x = g("outbound_clicks") ? [{ action_type: "outbound_click", value: int(g("outbound_clicks")) }] : undefined;
        break;
      case "outbound_clicks_ctr":
        x = g("outbound_clicks") ? [{ action_type: "outbound_click", value: per(g("outbound_clicks"), imps, 100) }] : undefined;
        break;
      case "cost_per_outbound_click":
        x = g("outbound_clicks") ? [{ action_type: "outbound_click", value: per(spend, g("outbound_clicks")) }] : undefined;
        break;
      case "inline_post_engagement":
        x = int(g("post_engagement"));
        break;
      case "cost_per_inline_post_engagement":
        x = per(spend, g("post_engagement"));
        break;
      case "estimated_ad_recallers":
        x = g("estimated_ad_recallers") ? int(g("estimated_ad_recallers")) : undefined;
        break;
      case "estimated_ad_recall_rate":
        x = g("estimated_ad_recallers") ? per(g("estimated_ad_recallers"), reach, 100) : undefined;
        break;
      case "actions":
      case "conversions": {
        const list = actions();
        x = list.length ? (f === "conversions" ? list.filter((a) => String(a.action_type).startsWith("offsite_conversion") || String(a.action_type).startsWith("omni_")) : list) : undefined;
        break;
      }
      case "action_values":
      case "conversion_values": {
        const list = actionList(v, windows, "value");
        x = list.length ? list : undefined;
        break;
      }
      case "cost_per_action_type":
      case "cost_per_conversion": {
        const list = actions()
          .filter((a) => Number(a.value) > 0)
          .map((a) => {
            const row: Obj = { action_type: a.action_type, value: num(spend / Number(a.value)) };
            for (const w of windows) if (Number(a[w]) > 0) row[w] = num(spend / Number(a[w]));
            return row;
          });
        x = list.length ? list : undefined;
        break;
      }
      case "purchase_roas":
      case "website_purchase_roas":
      case "mobile_app_purchase_roas": {
        const valueKey = f === "mobile_app_purchase_roas" ? "app_purchase_value" : "purchase_value";
        const type = f === "purchase_roas" ? "omni_purchase" : f === "website_purchase_roas" ? "offsite_conversion.fb_pixel_purchase" : "app_custom_event.fb_mobile_purchase";
        if (spend > 0 && (g(valueKey) > 0 || windows.some((w) => g(`${valueKey}@${w}`) > 0))) {
          const row: Obj = { action_type: type, value: num(g(valueKey) / spend) };
          for (const w of windows) row[w] = num(g(`${valueKey}@${w}`) / spend);
          x = [row];
        }
        break;
      }
      case "video_play_actions":
        x = g("video_plays") ? [{ action_type: "video_view", value: int(g("video_plays")) }] : undefined;
        break;
      case "video_thruplay_watched_actions":
        x = g("thruplays") ? [{ action_type: "video_view", value: int(g("thruplays")) }] : undefined;
        break;
      case "video_continuous_2_sec_watched_actions":
        x = g("video_2s_continuous_views") ? [{ action_type: "video_view", value: int(g("video_2s_continuous_views")) }] : undefined;
        break;
      case "video_p25_watched_actions":
      case "video_p50_watched_actions":
      case "video_p75_watched_actions":
      case "video_p95_watched_actions":
      case "video_p100_watched_actions": {
        const k = f.replace("_watched_actions", "");
        x = g(k) ? [{ action_type: "video_view", value: int(g(k)) }] : undefined;
        break;
      }
      case "video_avg_time_watched_actions":
        x = g("video_plays") ? [{ action_type: "video_view", value: int(g("video_avg_watch_seconds_sum") / g("video_plays")) }] : undefined;
        break;
      case "cost_per_thruplay":
        x = g("thruplays") ? [{ action_type: "video_view", value: num(spend / g("thruplays")) }] : undefined;
        break;
      case "full_view_impressions":
        x = int(Math.round(imps * 0.31));
        break;
      case "quality_ranking":
        x = ad ? ad.rankings.quality : undefined;
        break;
      case "engagement_rate_ranking":
        x = ad ? ad.rankings.engagementRate : undefined;
        break;
      case "conversion_rate_ranking":
        x = ad ? ad.rankings.conversionRate : undefined;
        break;
      case "results":
      case "cost_per_result": {
        const res = v.results;
        if (typeof res === "number" && adSet) {
          const indicator = resultIndicator(adSet);
          x = [{ indicator, values: [{ value: f === "results" ? int(res) : res > 0 ? num(spend / res) : undefined, attribution_windows: ["default"] }] }];
        }
        break;
      }
      case "created_time":
        x = (ad ?? adSet ?? campaign)?.createdAt.slice(0, 10);
        break;
      case "updated_time":
        x = (ad ?? adSet ?? campaign)?.updatedAt.slice(0, 10);
        break;
    }
    if (x !== undefined) out[f] = x;
  }
  for (const [k, val] of Object.entries(r.breakdown)) out[k] = val;
  if (!("date_start" in out)) out.date_start = r.dateStart;
  if (!("date_stop" in out)) out.date_stop = r.dateStop;
  return out;
}

function resultIndicator(s: MetaAdSet): string {
  const ev = s.conversionEvent?.eventName;
  switch (s.performanceGoal) {
    case "LINK_CLICKS":
      return "actions:link_click";
    case "LANDING_PAGE_VIEWS":
      return "actions:landing_page_view";
    case "REACH":
      return "reach";
    case "IMPRESSIONS":
      return "impressions";
    case "THRUPLAY":
      return "video_thruplay_watched_actions";
    case "POST_ENGAGEMENT":
      return "actions:post_engagement";
    case "LEAD_GENERATION":
    case "QUALITY_LEAD":
      return "actions:onsite_conversion.lead_grouped";
    case "CONVERSATIONS":
      return "actions:onsite_conversion.messaging_conversation_started_7d";
    case "APP_INSTALLS":
      return "actions:mobile_app_install";
    case "OFFSITE_CONVERSIONS":
    case "VALUE": {
      const t = ACTION_TYPES.find((a) => a.metric === ({ Purchase: "purchases", AddToCart: "adds_to_cart", InitiateCheckout: "checkouts_initiated", Lead: "leads", CompleteRegistration: "registrations_completed", ViewContent: "content_views" } as Record<string, string>)[ev ?? ""]);
      return t ? `actions:${t.types.at(-1)}` : ev === "Lead" ? "actions:offsite_conversion.fb_pixel_lead" : "actions:offsite_conversion.fb_pixel_custom";
    }
  }
  return `actions:${s.performanceGoal.toLowerCase()}`;
}

/** All dates in a Graph range (used by exports). */
export const rangeDays = (r: Range) => dateRange(r.since, r.until);
