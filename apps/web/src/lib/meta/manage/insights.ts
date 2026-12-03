// Client-side Ads Manager reporting math. OWNER: meta ui-manage.
//
// Pure functions over SimState.stats that turn delivery's StatRows into what the Ads Manager tables
// show: date presets (Ads Manager "Last 7 days" excludes today), level roll-ups, breakdowns,
// "Results" and "Cost per result" per ad set performance goal and attribution setting, estimated
// deduplicated reach, previous-period comparison, and daily series for "View charts".
//
// Why not only `meta.insights`? The delivery team owns that query and it is built in parallel; the
// tables must keep working (and stay instant) without a round trip. This module follows the same
// spec (spec/reporting.ts COLUMNS formulas, model.attributedValue) so both agree. Reporting delay is
// honored through core filterStats (StatRow.availableAt vs state.now when settings.reportingDelay).
//
// Sources (verified 2026-11):
// - Date ranges and comparison: Meta Business Help Center "Compare date ranges in Ads Manager"
//   https://www.facebook.com/business/help/1557566767876580 (Last 7 days = the 7 full days before today)
// - Results / cost per result: "About results" https://www.facebook.com/business/help/1384750875176220
// - Reach is deduplicated across days (not summed): Meta ads metrics glossary
//   https://www.facebook.com/business/help/447834205249495
//
// Node-testable (see insights.test.ts): @paperbid/engine resolves to the engine's TypeScript source.

import { addDays, dayOfWeek, daysBetween, filterStats, meta, type Metrics, type SimState, type StatRow } from "@paperbid/engine";
import { toZonedDate } from "../../sim/display-zone.ts";

type MetaAdSet = meta.MetaAdSet;
type MetaLevel = meta.MetaLevel;
type MetaPerformanceGoal = meta.metaSpec.MetaPerformanceGoal;
type MetaAttributionWindow = meta.metaSpec.MetaAttributionWindow;
const { attributedValue, resultMetricFor, valueMetricFor } = meta;
const { PERFORMANCE_GOALS, META_CONVERSION_METRICS } = meta.metaSpec;

export interface DateRange {
  since: string; // ISODate inclusive
  until: string; // ISODate inclusive
}

const today = (now: string) => toZonedDate(now); // the ad account's today (display zone)

/** Resolve an Ads Manager date preset against the sim clock. */
export function presetRange(preset: string, now: string, startedAt: string): DateRange {
  const t = today(now);
  const lastN = (n: number): DateRange => ({ since: addDays(t, -n), until: addDays(t, -1) });
  switch (preset) {
    case "today":
      return { since: t, until: t };
    case "yesterday":
      return { since: addDays(t, -1), until: addDays(t, -1) };
    case "today_and_yesterday":
      return { since: addDays(t, -1), until: t };
    case "last_7d":
      return lastN(7);
    case "last_14d":
      return lastN(14);
    case "last_28d":
      return lastN(28);
    case "last_30d":
      return lastN(30);
    case "this_week_sun_today":
      return { since: addDays(t, -dayOfWeek(t)), until: t };
    case "last_week_sun_sat": {
      const sun = addDays(t, -dayOfWeek(t) - 7);
      return { since: sun, until: addDays(sun, 6) };
    }
    case "this_month":
      return { since: t.slice(0, 8) + "01", until: t };
    case "last_month": {
      const first = t.slice(0, 8) + "01";
      const lastOfPrev = addDays(first, -1);
      return { since: lastOfPrev.slice(0, 8) + "01", until: lastOfPrev };
    }
    case "maximum":
      return { since: addDays(today(startedAt), -37 * 30), until: t };
    default:
      return lastN(7);
  }
}

/** The equally long period right before `r` ("Compare: Previous period"). */
export function previousPeriod(r: DateRange): DateRange {
  const len = daysBetween(r.since, r.until) + 1;
  return { since: addDays(r.since, -len), until: addDays(r.since, -1) };
}

export const rangeDays = (r: DateRange) => daysBetween(r.since, r.until) + 1;

// ---------------------------------------------------------------------------------------------
// Results per performance goal
// ---------------------------------------------------------------------------------------------

const CONVERSION_SET = new Set<string>(META_CONVERSION_METRICS);

const EVENT_RESULT_LABELS: Record<string, string> = {
  Purchase: "Purchases",
  Lead: "Leads",
  AddToCart: "Adds to cart",
  AddToWishlist: "Adds to wishlist",
  InitiateCheckout: "Checkouts initiated",
  AddPaymentInfo: "Adds of payment info",
  CompleteRegistration: "Registrations completed",
  ViewContent: "Content views",
  Search: "Searches",
  Contact: "Contacts",
  Schedule: "Appointments scheduled",
  StartTrial: "Trials started",
  SubmitApplication: "Applications submitted",
  Subscribe: "Subscriptions",
  Donate: "Donations",
  CustomizeProduct: "Products customized",
  FindLocation: "Location searches",
};

const SINGULAR: Record<string, string> = {
  Purchases: "Purchase",
  Leads: "Lead",
  "Adds to cart": "Add to Cart",
  "Checkouts initiated": "Checkout Initiated",
  "Registrations completed": "Registration Completed",
  "Content views": "Content View",
  "Landing page views": "Landing Page View",
  "Link clicks": "Link Click",
  ThruPlays: "ThruPlay",
  "Post engagements": "Post Engagement",
  "Page likes": "Page Like",
  "Messaging conversations started": "Messaging Conversation Started",
  "Instagram profile visits": "Instagram Profile Visit",
  "App installs": "App Install",
  "Calls placed": "Call Placed",
  "Conversion leads": "Conversion Lead",
};

export interface ResultSpec {
  goal: MetaPerformanceGoal;
  /** Label under the Results number ("Website purchases", "Link clicks"). */
  label: string;
  /** Label under Cost per result ("Per Purchase", "Per 1,000 Impressions"). */
  costLabel: string;
  /** Cost per result is per 1,000 (reach / impressions goals). */
  perThousand: boolean;
}

/** What "Results" means for an ad set (goal + conversion event). */
export function resultSpecFor(state: SimState, adSet: Pick<MetaAdSet, "performanceGoal" | "conversionEvent" | "conversionLocation">): ResultSpec {
  const goal = adSet.performanceGoal;
  const info = PERFORMANCE_GOALS[goal];
  let label: string = info?.resultLabel ?? "Results";
  if (goal === "OFFSITE_CONVERSIONS" || goal === "VALUE") {
    const ev = adSet.conversionEvent;
    if (ev?.eventName === "custom_conversion" && ev.customConversionId) {
      label = state.meta.customConversions[ev.customConversionId]?.name ?? "Custom conversions";
    } else if (ev) {
      const base = EVENT_RESULT_LABELS[ev.eventName] ?? "Conversions";
      label = adSet.conversionLocation.startsWith("WEBSITE") ? `Website ${base.charAt(0).toLowerCase()}${base.slice(1)}` : base;
    } else label = "Conversions";
  } else if (goal === "APP_EVENTS") {
    label = "App events";
  } else if (goal === "LEAD_GENERATION") {
    label = adSet.conversionLocation === "MESSAGING_APPS" ? "Messaging leads" : "On-Facebook leads";
  }
  const perThousand = goal === "REACH" || goal === "IMPRESSIONS";
  const plain = label.replace(/^Website /i, "");
  const cap = plain.charAt(0).toUpperCase() + plain.slice(1);
  const singular = SINGULAR[cap] ?? SINGULAR[label] ?? cap.replace(/s$/, "");
  const costLabel = goal === "REACH" ? "Per 1,000 Accounts Center accounts reached" : goal === "IMPRESSIONS" ? "Per 1,000 Impressions" : `Per ${singular}`;
  return { goal, label, costLabel, perThousand };
}

/** Raw result value for one stat row's metrics under an ad set's goal and attribution (reach handled by caller). */
export function rowResults(m: Metrics, adSet: MetaAdSet, compare?: MetaAttributionWindow): number {
  if (!PERFORMANCE_GOALS[adSet.performanceGoal]) return m.results ?? 0;
  if (PERFORMANCE_GOALS[adSet.performanceGoal].resultMetric === "reach") return 0;
  if (adSet.performanceGoal === "LEAD_GENERATION") return attributedValue(m, "leads", adSet.attribution, compare) + (m.leads_on_facebook ?? 0);
  // Delivery stores the optimized event's own metric ("Purchase" -> purchases@7d_click), never a
  // generic "conversions" key; resolve it the same way delivery does.
  const metric = resultMetricFor(adSet);
  if (CONVERSION_SET.has(metric) || metric === "conversions" || metric === "custom_conversions" || metric.startsWith("app_")) {
    return attributedValue(m, metric, adSet.attribution, compare);
  }
  return m[metric] ?? 0;
}

/** Conversion value for a value/conversion-goal ad set (purchase_value for Purchase, ...). */
export function rowResultValue(m: Metrics, adSet: MetaAdSet, compare?: MetaAttributionWindow): number {
  const vm = valueMetricFor(resultMetricFor(adSet));
  return vm ? attributedValue(m, vm, adSet.attribution, compare) : 0;
}

// ---------------------------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------------------------

export interface Agg {
  key: string;
  /** Entity id at the requested level ("account" for account level). */
  id: string;
  /** Breakdown bucket label (when a breakdown is applied). */
  bucket?: string;
  /** Metrics with windowed conversions resolved to plain keys under each ad set's attribution
   * setting, plus derived `results`, `result_value`, `reach` (estimated, deduplicated). */
  metrics: Metrics;
  /** Distinct result labels seen (more than one = "Multiple conversions"). */
  resultLabels: string[];
  resultSpec: ResultSpec | null;
  days: number;
}

export interface AggregateOptions {
  accountId: string;
  level: MetaLevel | "account";
  range: DateRange;
  /** Breakdown id from spec BREAKDOWNS (delivery or time). */
  breakdown?: string | null;
  /** Compare attribution settings: read one reporting window instead of the ad set setting. */
  compareWindow?: MetaAttributionWindow;
  /** Limit to these entity ids at the level. */
  ids?: string[];
  /** Include rows of deleted entities (Ads Manager hides them unless "Include deleted"). */
  includeDeleted?: boolean;
}

const FAMILY_KEYS: Record<string, string[]> = {
  age: ["age"],
  gender: ["gender"],
  age_gender: ["age", "gender"],
  country: ["country"],
  region: ["region"],
  impression_device: ["impression_device"],
  publisher_platform: ["publisher_platform"],
  placement: ["publisher_platform", "platform_position"],
  platform_and_device: ["publisher_platform", "device_platform"],
  device_platform: ["device_platform"],
};
export const TIME_BREAKDOWNS = ["day", "week", "two_weeks", "month"];

/** True when the breakdown can be computed from the sim's stats. */
export function breakdownSupported(id: string): boolean {
  return id in FAMILY_KEYS || TIME_BREAKDOWNS.includes(id);
}

function bucketOf(row: StatRow, breakdown: string, range: DateRange): string | null {
  if (TIME_BREAKDOWNS.includes(breakdown)) {
    if (row.segment) return null;
    if (breakdown === "day") return row.date;
    if (breakdown === "month") return row.date.slice(0, 7);
    const span = breakdown === "week" ? 7 : 14;
    const idx = Math.floor(daysBetween(range.since, row.date) / span);
    const start = addDays(range.since, idx * span);
    const end = addDays(start, span - 1);
    return `${start}..${end < range.until ? end : range.until}`;
  }
  const keys = FAMILY_KEYS[breakdown];
  if (!keys || !row.segment) return null;
  // A segment row belongs to exactly one family; it must carry all keys of the breakdown and
  // only keys of the same family (placement rows carry 3 keys; age_gender rows carry 2).
  if (!keys.every((k) => row.segment![k] !== undefined)) return null;
  return keys.map((k) => row.segment![k]).join(" · ");
}

function entityKey(row: StatRow, level: AggregateOptions["level"]): string | undefined {
  if (level === "account") return "account";
  if (level === "campaign") return row.campaignId;
  if (level === "adset") return row.groupId;
  return row.adId;
}

/** Estimated unique reach over several days from daily reach (Ads Manager deduplicates). */
export function estimateReach(dailySum: number, dailyMax: number, days: number, impressions: number): number {
  if (dailySum <= 0) return 0;
  const est = days <= 1 ? dailySum : Math.max(dailyMax, dailySum / (1 + 0.28 * Math.log(days)));
  return Math.round(Math.min(est, impressions || est));
}

interface Acc {
  agg: Agg;
  labels: Set<string>;
  reachSum: number;
  reachByDay: Map<string, number>;
  dates: Set<string>;
}

/** Aggregate stats into Ads Manager rows for a level (optionally broken down). */
export function aggregate(state: SimState, opts: AggregateOptions): Agg[] {
  const rows = filterStats(state, {
    platform: "meta",
    accountId: opts.accountId,
    from: opts.range.since,
    to: opts.range.until,
    totalsOnly: !opts.breakdown || TIME_BREAKDOWNS.includes(opts.breakdown),
  });
  const idSet = opts.ids ? new Set(opts.ids) : null;
  const acc = new Map<string, Acc>();
  const specCache = new Map<string, ResultSpec>();

  for (const row of rows) {
    const id = entityKey(row, opts.level);
    if (!id || (idSet && !idSet.has(id))) continue;
    if (!opts.includeDeleted && opts.level !== "account") {
      const e = opts.level === "campaign" ? state.meta.campaigns[id] : opts.level === "adset" ? state.meta.adSets[id] : state.meta.ads[id];
      if (e && e.status === "DELETED") continue;
    }
    let bucket: string | undefined;
    if (opts.breakdown) {
      const b = bucketOf(row, opts.breakdown, opts.range);
      if (b === null) continue;
      bucket = b;
    } else if (row.segment) continue;
    const key = bucket === undefined ? id : `${id}::${bucket}`;
    let a = acc.get(key);
    if (!a) {
      a = { agg: { key, id, bucket, metrics: {}, resultLabels: [], resultSpec: null, days: 0 }, labels: new Set(), reachSum: 0, reachByDay: new Map(), dates: new Set() };
      acc.set(key, a);
    }
    const m = a.agg.metrics;
    const adSet = row.groupId ? state.meta.adSets[row.groupId] : undefined;
    // Plain metrics + windowed conversions resolved under the ad set's attribution setting.
    const windowedBases = new Set<string>();
    for (const [k, v] of Object.entries(row.metrics)) {
      const at = k.indexOf("@");
      if (at === -1) {
        if (k === "reach") continue;
        m[k] = (m[k] ?? 0) + v;
      } else windowedBases.add(k.slice(0, at));
    }
    for (const base of windowedBases) {
      const v = adSet ? attributedValue(row.metrics, base, adSet.attribution, opts.compareWindow) : (row.metrics[`${base}@7d_click`] ?? 0) + (row.metrics[`${base}@1d_view`] ?? 0);
      m[base] = (m[base] ?? 0) + v;
    }
    const r = row.metrics.reach ?? 0;
    a.reachSum += r;
    a.reachByDay.set(row.date, (a.reachByDay.get(row.date) ?? 0) + r);
    a.dates.add(row.date);
    if (adSet) {
      let spec = specCache.get(adSet.id);
      if (!spec) {
        spec = resultSpecFor(state, adSet);
        specCache.set(adSet.id, spec);
      }
      a.labels.add(spec.label);
      if (!a.agg.resultSpec) a.agg.resultSpec = spec;
      if (spec.goal === "REACH") m.__reach_results = (m.__reach_results ?? 0) + r;
      else m.results = (m.results ?? 0) + rowResults(row.metrics, adSet, opts.compareWindow);
      if (spec.goal === "VALUE" || spec.goal === "OFFSITE_CONVERSIONS") {
        m.result_value = (m.result_value ?? 0) + rowResultValue(row.metrics, adSet, opts.compareWindow);
      }
    }
  }

  const out: Agg[] = [];
  for (const a of acc.values()) {
    const m = a.agg.metrics;
    const days = a.dates.size;
    const maxDay = Math.max(0, ...a.reachByDay.values());
    m.reach = estimateReach(a.reachSum, maxDay, days, m.impressions ?? 0);
    if (m.__reach_results !== undefined) {
      // Reach-goal results are deduplicated reach too.
      const share = a.reachSum > 0 ? m.__reach_results / a.reachSum : 0;
      m.results = (m.results ?? 0) + Math.round(m.reach * share);
      delete m.__reach_results;
    }
    a.agg.days = days;
    a.agg.resultLabels = [...a.labels];
    if (a.labels.size > 1) a.agg.resultSpec = null;
    out.push(a.agg);
  }
  return out;
}

/** Index aggregates by key ("<id>" or "<id>::<bucket>"). */
export const byKey = (aggs: Agg[]) => new Map(aggs.map((a) => [a.key, a]));

/** Sum aggregates (summary row). Reach is re-estimated as the sum capped by impressions (Ads Manager
 * labels the totals row reach "Accounts Center accounts" and dedupes; we approximate). */
export function total(aggs: Agg[]): Agg {
  const m: Metrics = {};
  const labels = new Set<string>();
  let spec: ResultSpec | null = null;
  let days = 0;
  for (const a of aggs) {
    for (const [k, v] of Object.entries(a.metrics)) m[k] = (m[k] ?? 0) + v;
    a.resultLabels.forEach((l) => labels.add(l));
    spec ??= a.resultSpec;
    days = Math.max(days, a.days);
  }
  if (aggs.length > 1 && m.reach) m.reach = Math.round(Math.min(m.impressions ?? m.reach, m.reach * 0.92));
  return { key: "total", id: "total", metrics: m, resultLabels: [...labels], resultSpec: labels.size > 1 ? null : spec, days };
}

// ---------------------------------------------------------------------------------------------
// Column values (spec/reporting.ts COLUMNS formulas)
// ---------------------------------------------------------------------------------------------

const div = (a: number | undefined, b: number | undefined) => (a !== undefined && b ? a / b : null);

/** Numeric value of a metric column for an aggregate, or null when not computable ("—"). */
export function metricColumn(colId: string, a: Agg | undefined): number | null {
  const m = a?.metrics ?? {};
  const has = (k: string) => m[k] !== undefined;
  switch (colId) {
    case "results":
      if (!a || a.resultLabels.length > 1) return null;
      return m.results ?? (a.resultLabels.length ? 0 : null);
    case "cost_per_result": {
      if (!a || a.resultLabels.length > 1) return null;
      const per = a.resultSpec?.perThousand ? 1000 : 1;
      return m.results ? ((m.spend ?? 0) / m.results) * per : null;
    }
    case "reach":
      return m.reach ?? 0;
    case "impressions":
      return m.impressions ?? 0;
    case "frequency":
      return div(m.impressions, m.reach);
    case "spend":
      return m.spend ?? 0;
    case "cpm":
      return m.impressions ? ((m.spend ?? 0) / m.impressions) * 1000 : null;
    case "link_clicks":
      return has("link_clicks") ? m.link_clicks! : null;
    case "cpc_link":
      return div(m.spend, m.link_clicks);
    case "ctr_link":
      return div(m.link_clicks, m.impressions);
    case "clicks_all":
      return has("clicks") ? m.clicks! : null;
    case "ctr_all":
      return div(m.clicks, m.impressions);
    case "cpc_all":
      return div(m.spend, m.clicks);
    case "outbound_clicks":
      return has("outbound_clicks") ? m.outbound_clicks! : null;
    case "landing_page_views":
      return has("landing_page_views") ? m.landing_page_views! : null;
    case "cost_per_landing_page_view":
      return div(m.spend, m.landing_page_views);
    case "purchases":
      return has("purchases") ? m.purchases! : null;
    case "purchase_value":
      return has("purchase_value") ? m.purchase_value! : null;
    case "cost_per_purchase":
      return div(m.spend, m.purchases);
    case "purchase_roas":
      return div(m.purchase_value, m.spend);
    case "adds_to_cart":
      return has("adds_to_cart") ? m.adds_to_cart! : null;
    case "checkouts_initiated":
      return has("checkouts_initiated") ? m.checkouts_initiated! : null;
    case "leads": {
      const v = (m.leads ?? 0) + (m.leads_on_facebook ?? 0);
      return has("leads") || has("leads_on_facebook") ? v : null;
    }
    case "cost_per_lead":
      return div(m.spend, (m.leads ?? 0) + (m.leads_on_facebook ?? 0));
    case "app_installs":
      return has("app_installs") ? m.app_installs! : null;
    case "cost_per_app_install":
      return div(m.spend, m.app_installs);
    case "cost_per_thruplay":
      return div(m.spend, m.thruplays);
    case "video_avg_time":
      return div(m.video_avg_watch_seconds_sum, m.video_plays);
    case "cost_per_messaging_conversation":
      return div(m.spend, m.messaging_conversations_started);
    default:
      return has(colId) ? m[colId]! : null;
  }
}

/** Relative change between two values for comparison mode ("+12.3%"); null when not meaningful. */
export function pctChange(cur: number | null, prev: number | null): number | null {
  if (cur === null || prev === null || prev === 0) return null;
  return (cur - prev) / Math.abs(prev);
}

// ---------------------------------------------------------------------------------------------
// Daily series (View charts / Account overview)
// ---------------------------------------------------------------------------------------------

export interface SeriesPoint {
  date: string;
  [metric: string]: number | string | null;
}

/** One point per day in range for the given entities (or the whole account). */
export function dailySeries(state: SimState, opts: { accountId: string; level: MetaLevel | "account"; ids?: string[]; range: DateRange; columns: string[] }): SeriesPoint[] {
  const aggs = aggregate(state, { accountId: opts.accountId, level: opts.level, ids: opts.ids, range: opts.range, breakdown: "day" });
  const byDate = new Map<string, Agg[]>();
  for (const a of aggs) {
    const list = byDate.get(a.bucket!) ?? [];
    list.push(a);
    byDate.set(a.bucket!, list);
  }
  const out: SeriesPoint[] = [];
  for (let d = opts.range.since; d <= opts.range.until; d = addDays(d, 1)) {
    const t = total(byDate.get(d) ?? []);
    const p: SeriesPoint = { date: d };
    for (const c of opts.columns) p[c] = metricColumn(c, t) ?? 0;
    out.push(p);
  }
  return out;
}
