// OWNER: scenarios team.
// Metric evaluation for goals and rubric checks. Meta numbers come from the same insights engine Ads Manager
// uses (each ad set's attribution setting, impression-date reporting); Google numbers from the same StatRows
// the Google Ads tables read. Two views:
//   reported (HUD)  what the learner sees right now (reporting delay and conversion lag applied)
//   truth (grade)   every conversion that will eventually report for the window, no delay

import { addDays, daysBetween, type ISODate } from "../core/time.ts";
import type { Platform, SimState, StatRow } from "../core/types.ts";
import { asFullBrand } from "../market/index.ts";
import { insightsSchema, runInsights } from "../meta/reporting/insights.ts";
import { selectRows, visibleMetrics, sumInto } from "../google/reporting/metrics.ts";
import { cachedKeywordData } from "../google/delivery/matching.ts";
import type { MetricRef, MetricScope, MetricWindow, ScenarioRun } from "./types.ts";
import { accountMidnight, accountZone } from "../core/clock.ts";
import { localDateOf, zonedStartOfDay } from "../core/time.ts";

/** A state as reporting would see it with full data (no reporting delay, no stale-data incidents). */
export function truthView(state: SimState): SimState {
  return { ...state, settings: { ...state.settings, reportingDelay: false }, chaos: { ...state.chaos, incidents: [] } };
}

export interface DateWindow {
  from: ISODate;
  to: ISODate;
  days: number;
  /** The window ends before the run's last day (skipLastDays), so every day in it is complete. */
  complete?: boolean;
}

/** Date window of a run: from the learner's start day through the last day with delivery (end or now). */
export function runWindow(state: SimState, run: ScenarioRun, w?: MetricWindow, accountId?: string): DateWindow {
  // Days are the graded account's local days (core/clock.ts).
  const tz = accountZone(state, accountId);
  const start = localDateOf(run.startedAt, tz);
  const endAt = run.endedAt ?? state.now;
  // If the run ended exactly at (local) midnight, the new day has no data yet.
  let end = localDateOf(endAt, tz);
  if (endAt === zonedStartOfDay(end, tz) && end > start) end = addDays(end, -1);
  if (end < start) end = start;
  let from = start;
  if (w?.kind === "last" && w.days) {
    const skip = Math.max(0, Math.floor(w.skipLastDays ?? 0));
    if (skip) {
      const e = addDays(end, -skip);
      end = e > start ? e : start;
    }
    const f = addDays(end, -(w.days - 1));
    from = f > start ? f : start;
  }
  return { from, to: end, days: daysBetween(from, end) + 1, ...(w?.kind === "last" && w.skipLastDays ? { complete: true } : {}) };
}

/** Days covered by the window (calendar days from the window's first midnight to the run's end, fractional). */
function windowDays(run: ScenarioRun, state: SimState, win: DateWindow, accountId: string): number {
  // A window that ends before the run's last day covers whole days.
  if (win.complete) return win.days;
  const endAt = run.endedAt ?? state.now;
  const hours = Math.max(1, (Date.parse(endAt) - Date.parse(accountMidnight(state, accountId, win.from))) / 3_600_000);
  return Math.min(win.days, Math.max(1 / 24, hours / 24));
}

export function accountFor(state: SimState, run: ScenarioRun, scope: MetricScope): string | null {
  if (scope.account) return run.refs[scope.account] ?? scope.account;
  const first = Object.values(state.accounts).find((a) => a.platform === scope.platform);
  return first?.id ?? null;
}

/** Campaign ids in scope ("*new" = created by the learner). null = whole account. */
export function campaignsFor(state: SimState, run: ScenarioRun, scope: MetricScope, accountId: string): string[] | null {
  if (!scope.campaigns) return null;
  const out = new Set<string>();
  const initial = new Set(run.tracking.initialIds);
  for (const c of scope.campaigns) {
    if (c === "*new") {
      if (scope.platform === "meta") {
        for (const x of Object.values(state.meta.campaigns)) if (x.accountId === accountId && !initial.has(x.id)) out.add(x.id);
      } else {
        for (const x of Object.values(state.google.campaigns)) if (x.customerId === accountId && !initial.has(x.id)) out.add(x.id);
      }
    } else {
      const id = run.refs[c] ?? c;
      out.add(id);
    }
  }
  return [...out];
}

const isWaste = (state: SimState, accountId: string, term: string): boolean => {
  const acct = state.accounts[accountId];
  const brand = acct ? state.brands[acct.brandId] : undefined;
  if (!brand || !term || term === "(other search terms)") return false;
  const kd = cachedKeywordData(asFullBrand(brand), term);
  return !!kd.waste || kd.lpRelevance < 0.3;
};

// ---------------------------------------------------------------------------------------------

function metaMetric(view: SimState, run: ScenarioRun, ref: MetricRef, accountId: string, win: DateWindow): number | null {
  const scope = ref.scope;
  const camps = campaignsFor(view, run, scope, accountId);
  const adSets = scope.adSets?.map((r) => run.refs[r] ?? r) ?? null;
  const ids = adSets ?? camps;
  if (ids && ids.length === 0) return zeroValue(ref.metric);
  const conv = scope.conversion ?? "purchases";
  const fields = ["spend", "impressions", "reach", "frequency", "link_clicks", "cpc_link", "ctr_link", "cpm", "results", "purchases", "purchase_value", "leads", "app_installs"];
  const p = insightsSchema.parse({ accountId, level: adSets ? "adset" : "campaign", ...(ids ? { ids } : {}), timeRange: { since: win.from, until: win.to }, fields, includeDeleted: true, includeArchived: true });
  const r = runInsights(view, p);
  const v = r.summary.values;
  const num = (k: string) => (typeof v[k] === "number" ? (v[k] as number) : 0);
  const spend = num("spend");
  const conversions = conv === "results" ? num("results") : num(conv);
  const value = num("purchase_value");
  switch (ref.metric) {
    case "spend":
      return round2(spend);
    case "avg_daily_spend":
      return round2(spend / windowDays(run, view, win, accountId));
    case "impressions":
      return num("impressions");
    case "reach":
      return num("reach");
    case "frequency":
      return typeof v.frequency === "number" ? v.frequency : null;
    case "clicks":
      return num("link_clicks");
    case "ctr":
      return num("impressions") ? num("link_clicks") / num("impressions") : null;
    case "cpc":
      return num("link_clicks") ? spend / num("link_clicks") : null;
    case "cpm":
      return num("impressions") ? (spend / num("impressions")) * 1000 : null;
    case "conversions":
      return Math.round(conversions * 100) / 100;
    case "cpa":
      return conversions > 0 ? spend / conversions : null;
    case "conversion_value":
      return round2(value);
    case "roas":
      return spend > 0 ? value / spend : null;
    default:
      return null;
  }
}

function googleMetric(view: SimState, run: ScenarioRun, ref: MetricRef, accountId: string, win: DateWindow): number | null {
  const camps = campaignsFor(view, run, ref.scope, accountId);
  if (camps && camps.length === 0) return zeroValue(ref.metric);
  const campaignIds = camps ? new Set(camps) : null;
  if (ref.metric === "wasted_spend_share") {
    const rows = selectRows(view, { accountId, from: win.from, to: win.to, grain: "searchTerm", campaignIds, segment: "any" });
    let total = 0;
    let waste = 0;
    for (const r of rows) {
      const cost = r.metrics.spend ?? 0;
      total += cost;
      if (isWaste(view, accountId, r.keys?.searchTerm ?? "")) waste += cost;
    }
    return total > 0 ? waste / total : null;
  }
  const rows = selectRows(view, { accountId, from: win.from, to: win.to, grain: "base", campaignIds });
  const m: Record<string, number> = {};
  for (const r of rows) sumInto(m, visibleMetrics(view, r as StatRow));
  const g = (k: string) => m[k] ?? 0;
  const spend = g("spend");
  switch (ref.metric) {
    case "spend":
      return round2(spend);
    case "avg_daily_spend":
      return round2(spend / windowDays(run, view, win, accountId));
    case "impressions":
      return g("impressions");
    case "clicks":
      return g("clicks");
    case "ctr":
      return g("impressions") ? g("clicks") / g("impressions") : null;
    case "cpc":
      return g("clicks") ? spend / g("clicks") : null;
    case "cpm":
      return g("impressions") ? (spend / g("impressions")) * 1000 : null;
    case "conversions":
      return Math.round(g("conversions") * 100) / 100;
    case "cpa":
      return g("conversions") > 0 ? spend / g("conversions") : null;
    case "conversion_value":
      return round2(g("conversion_value"));
    case "roas":
      return spend > 0 ? g("conversion_value") / spend : null;
    case "search_impression_share":
      return g("search_eligible_impressions") ? g("impressions") / g("search_eligible_impressions") : null;
    case "search_lost_is_budget":
      return g("search_eligible_impressions") ? g("search_lost_budget_impressions") / g("search_eligible_impressions") : null;
    case "search_lost_is_rank":
      return g("search_eligible_impressions") ? g("search_lost_rank_impressions") / g("search_eligible_impressions") : null;
    default:
      return null;
  }
}

function zeroValue(metric: MetricRef["metric"]): number | null {
  return ["spend", "avg_daily_spend", "impressions", "clicks", "conversions", "conversion_value", "reach"].includes(metric) ? 0 : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Evaluate a metric for a run. `truth` grades with every conversion that will eventually report. */
export function evalMetric(state: SimState, run: ScenarioRun, ref: MetricRef, truth: boolean): number | null {
  const view = truth ? truthView(state) : state;
  const accountId = accountFor(state, run, ref.scope);
  if (!accountId || !state.accounts[accountId]) return zeroValue(ref.metric);
  const win = runWindow(state, run, ref.window, accountId);
  try {
    return ref.scope.platform === "meta" ? metaMetric(view, run, ref, accountId, win) : googleMetric(view, run, ref, accountId, win);
  } catch {
    return null;
  }
}

/** Spend for a whole platform account (for "spend" stats in the grade report). */
export function platformSpend(state: SimState, run: ScenarioRun, platform: Platform): number {
  return evalMetric(state, run, { metric: "spend", scope: { platform } }, true) ?? 0;
}
