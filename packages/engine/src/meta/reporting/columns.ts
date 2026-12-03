// OWNER: meta delivery team. Attribution per row and Ads Manager column formulas (spec/reporting.ts
// COLUMNS). Results use each ad set's performance goal and attribution setting, so mixed ad sets
// roll up the way Ads Manager does (a campaign with different result types shows "Multiple").

import type { Metrics, SimState } from "../../core/types.ts";
import type { MetaAdSet, MetaAttributionSetting } from "../types.ts";
import { META_CONVERSION_METRICS } from "../spec/reporting.ts";
import type { MetaAttributionWindow } from "../spec/attribution.ts";
import { PERFORMANCE_GOALS } from "../spec/objectives.ts";
import { attributedValue } from "../model.ts";
import { incrementalityOf, resultMetricFor } from "../delivery/profile.ts";
import { windowReach } from "../delivery/reach.ts";
import { clamp, r2 } from "../delivery/util.ts";
import { STANDARD_EVENTS, type MetaStandardEvent } from "../spec/events.ts";

export const CONVERSION_METRICS: readonly string[] = META_CONVERSION_METRICS;
const CONV = new Set<string>(META_CONVERSION_METRICS);

export interface AttributionChoice {
  /** Override every ad set's setting (useAccountAttributionSetting). */
  setting?: MetaAttributionSetting;
  /** Compare attribution settings: read exactly one window. */
  window?: MetaAttributionWindow;
}


/** Attributed value of a conversion metric for one row under the chosen attribution. */
export function attributed(state: SimState, metrics: Metrics, metric: string, adSet: MetaAdSet | undefined, choice: AttributionChoice): number {
  const setting = choice.setting ?? adSet?.attribution ?? { model: "STANDARD", clickThroughDays: 7, engageThroughDays: 1, viewThroughDays: 1 };
  if (choice.window) return metrics[`${metric}@${choice.window}`] ?? (choice.window === "28d_click" ? metrics[`${metric}@7d_click`] ?? 0 : 0);
  if (setting.model === "INCREMENTAL" && adSet) {
    const v = attributedValue(metrics, metric, { model: "STANDARD", clickThroughDays: 7, engageThroughDays: 1, viewThroughDays: 1 });
    const x = v * incrementalityOf(state, adSet);
    return metric.endsWith("_value") ? r2(x) : Math.round(x);
  }
  return attributedValue(metrics, metric, setting);
}

/** Result count of a row (the ad set's goal). */
export function rowResults(state: SimState, metrics: Metrics, adSet: MetaAdSet | undefined, choice: AttributionChoice): { metric: string; value: number } {
  if (!adSet) return { metric: "none", value: 0 };
  const metric = resultMetricFor(adSet);
  if (metric === "reach") return { metric, value: metrics.reach ?? 0 };
  if (CONV.has(metric)) {
    let v = attributed(state, metrics, metric, adSet, choice);
    if (metric === "leads") v += metrics.leads_on_facebook ?? 0;
    return { metric, value: v };
  }
  return { metric, value: metrics[metric] ?? 0 };
}

/** Accumulates a group of rows (an entity, a date bucket and/or a breakdown segment). */
export class Acc {
  metrics: Metrics = {};
  attributed: Record<string, number> = {};
  results = 0;
  resultMetrics = new Set<string>();
  /** Per ad set: reachable pool and impressions for deduplicated reach. */
  pools = new Map<string, { pool: number; impressions: number; reachSum: number; maxReach: number }>();
  dates = new Set<string>();
  add(state: SimState, metrics: Metrics, adSet: MetaAdSet | undefined, choice: AttributionChoice, pool: number, date: string | string[], maxDailyReach?: number) {
    for (const [k, v] of Object.entries(metrics)) this.metrics[k] = (this.metrics[k] ?? 0) + v;
    const bases = new Set<string>();
    for (const k of Object.keys(metrics)) {
      const i = k.indexOf("@");
      if (i > 0) bases.add(k.slice(0, i));
    }
    for (const m of bases) {
      if (!CONV.has(m)) continue;
      const v = attributed(state, metrics, m, adSet, choice);
      if (v) this.attributed[m] = (this.attributed[m] ?? 0) + v;
    }
    const r = rowResults(state, metrics, adSet, choice);
    this.results += r.value;
    if (adSet) this.resultMetrics.add(r.metric);
    const key = adSet?.id ?? "_";
    const p = this.pools.get(key) ?? { pool, impressions: 0, reachSum: 0, maxReach: 0 };
    p.pool = Math.max(p.pool, pool);
    p.impressions += metrics.impressions ?? 0;
    p.reachSum += metrics.reach ?? 0;
    p.maxReach = Math.max(p.maxReach, maxDailyReach ?? metrics.reach ?? 0);
    this.pools.set(key, p);
    if (Array.isArray(date)) for (const d of date) this.dates.add(d);
    else this.dates.add(date);
  }
  /** Deduplicated reach across days/ads/ad sets (estimated, like Ads Manager's). */
  reach(): number {
    const days = Math.max(1, this.dates.size);
    let total = 0;
    let max = 0;
    for (const p of this.pools.values()) {
      if (!p.impressions) continue;
      const est = windowReach(p.impressions, p.pool, days);
      const r = clamp(est, p.maxReach, Math.max(p.maxReach, p.reachSum));
      total += r;
      max = Math.max(max, r);
    }
    const n = [...this.pools.values()].filter((p) => p.impressions > 0).length;
    // Different ad sets reach overlapping people.
    return n <= 1 ? Math.round(total) : Math.round(Math.max(max, total * Math.pow(0.92, n - 1)));
  }
}

const div = (a: number, b: number) => (b ? a / b : null);

/** Value of a column (or raw metric key) for an accumulated group. */
export function columnValue(acc: Acc, id: string): number | null {
  const m = acc.metrics;
  const g = (k: string) => m[k] ?? 0;
  const at = (k: string) => acc.attributed[k] ?? 0;
  const spend = r2(g("spend"));
  switch (id) {
    case "results":
      return acc.resultMetrics.size > 1 ? null : acc.results;
    case "cost_per_result":
      return acc.resultMetrics.size > 1 ? null : div(spend, acc.results);
    case "reach":
      return acc.reach();
    case "frequency": {
      const r = acc.reach();
      return r ? g("impressions") / r : null;
    }
    case "impressions":
      return g("impressions");
    case "spend":
      return spend;
    case "cpm":
      return g("impressions") ? (spend / g("impressions")) * 1000 : null;
    case "link_clicks":
      return g("link_clicks");
    case "cpc_link":
      return div(spend, g("link_clicks"));
    case "ctr_link":
      return div(g("link_clicks") * 100, g("impressions"));
    case "clicks_all":
      return g("clicks");
    case "ctr_all":
      return div(g("clicks") * 100, g("impressions"));
    case "cpc_all":
      return div(spend, g("clicks"));
    case "outbound_clicks":
      return g("outbound_clicks");
    case "landing_page_views":
      return g("landing_page_views");
    case "cost_per_landing_page_view":
      return div(spend, g("landing_page_views"));
    case "purchases":
      return at("purchases");
    case "purchase_value":
      return r2(at("purchase_value"));
    case "cost_per_purchase":
      return div(spend, at("purchases"));
    case "purchase_roas":
      return div(at("purchase_value"), spend);
    case "adds_to_cart":
      return at("adds_to_cart");
    case "checkouts_initiated":
      return at("checkouts_initiated");
    case "leads":
      return at("leads") + g("leads_on_facebook");
    case "cost_per_lead":
      return div(spend, at("leads") + g("leads_on_facebook"));
    case "app_installs":
      return at("app_installs");
    case "cost_per_app_install":
      return div(spend, at("app_installs"));
    case "thruplays":
      return g("thruplays");
    case "cost_per_thruplay":
      return div(spend, g("thruplays"));
    case "video_avg_time":
      return div(g("video_avg_watch_seconds_sum"), g("video_plays"));
    case "cost_per_messaging_conversation":
      return div(spend, g("messaging_conversations_started"));
    default: {
      if (id.startsWith("results@")) return null; // handled by insights (needs per-row windows)
      if (CONV.has(id)) return at(id);
      if (id in m || /^[a-z0-9_]+(@[a-z0-9_]+)?$/.test(id)) return g(id);
      return null;
    }
  }
}

/** Human label for the result type ("Purchases", "Link clicks", "Multiple"). */
export function resultLabel(acc: Acc, adSets: MetaAdSet[]): string | null {
  if (acc.resultMetrics.size > 1) return "Multiple";
  const set = adSets[0];
  if (!set) return null;
  return adSetResultLabel(set);
}

/** Results label for one ad set's goal and conversion event, as Ads Manager names it ("Website adds to cart"). */
export function adSetResultLabel(set: Pick<MetaAdSet, "performanceGoal" | "conversionEvent">): string {
  const info = PERFORMANCE_GOALS[set.performanceGoal];
  if (info.resultLabel.startsWith("(")) {
    const ev = set.conversionEvent?.eventName;
    if (ev === "custom_conversion") return "Custom conversions";
    const std = ev ? STANDARD_EVENTS[ev as MetaStandardEvent] : undefined;
    if (std) return RESULT_LABELS[ev!] ?? `Website ${std.label.toLowerCase()}s`;
    return ev ? "App events" : "Results";
  }
  return info.resultLabel;
}

/** Results column labels for website conversion events (as Ads Manager names them). */
const RESULT_LABELS: Record<string, string> = {
  Purchase: "Website purchases",
  Lead: "Website leads",
  AddToCart: "Website adds to cart",
  InitiateCheckout: "Website checkouts initiated",
  CompleteRegistration: "Website registrations completed",
  ViewContent: "Website content views",
  Search: "Website searches",
  AddToWishlist: "Website adds to wishlist",
  AddPaymentInfo: "Website payment info adds",
  Contact: "Website contacts",
  Schedule: "Website appointments scheduled",
  StartTrial: "Website trials started",
  Subscribe: "Website subscriptions",
  SubmitApplication: "Website applications submitted",
  Donate: "Website donations",
  FindLocation: "Website location searches",
  CustomizeProduct: "Website products customized",
};
