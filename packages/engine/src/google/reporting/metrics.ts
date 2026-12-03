// OWNER: google-delivery. Reporting read model over Google StatRows: date ranges (Google's presets, "Last 7 days"
// excludes today), visible metrics at read time (conversion lag: conversions are reported on the click date and keep
// rising for days; data-driven attribution data arrives ~15h later, last click ~3h; impression share metrics are
// available ~2 days later), implied-metric expansion, and the COLUMNS formula evaluator.
// Sources: https://support.google.com/google-ads/answer/2544985 (data freshness),
// https://support.google.com/google-ads/answer/6259715 (attribution), spec/reporting.ts COLUMNS. Verified 2026-11.

import { z } from "zod";
import { addDays, dayOfWeek, type ISODate } from "../../core/time.ts";
import type { Metrics, SimState, StatRow } from "../../core/types.ts";
import { CONVERSION_LAG } from "../spec/conversions.ts";
import { COLUMNS, DATE_RANGE_PRESETS, type ColumnSpec } from "../spec/reporting.ts";
import { FRESHNESS } from "../delivery/constants.ts";
import { expandRollups } from "../delivery/stats.ts";
import { accountDate, accountMidnight, accountZone } from "../../core/clock.ts";
import { zonedInstant } from "../../core/time.ts";

// ---------------------------------------------------------------------------------------------
// Date ranges
// ---------------------------------------------------------------------------------------------

const presetIds = DATE_RANGE_PRESETS.map((p) => p.id) as [string, ...string[]];
export const dateRangeSchema = z
  .union([
    z.object({ preset: z.enum(presetIds) }),
    z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  ])
  .default({ preset: "LAST_30_DAYS" })
  .describe('Date range: {preset: "LAST_30_DAYS" | "TODAY" | ...} or {from: "2026-12-01", to: "2026-12-31"}');

export const compareSchema = z
  .union([z.object({ preset: z.enum(["PREVIOUS_PERIOD", "SAME_PERIOD_LAST_YEAR"]) }), z.object({ from: z.string(), to: z.string() })])
  .optional()
  .describe("Compare with: previous period, same period last year, or a custom range.");

export type DateRangeInput = z.infer<typeof dateRangeSchema>;
export interface Range {
  from: ISODate;
  to: ISODate;
  label: string;
}

export function resolveRange(state: SimState, r: DateRangeInput | undefined, accountId?: string): Range {
  // Presets are relative to today in the account time zone (core/clock.ts).
  const today = accountDate(state, accountId);
  const y = addDays(today, -1);
  if (!r) r = { preset: "LAST_30_DAYS" };
  if ("from" in r) return { from: r.from <= r.to ? r.from : r.to, to: r.from <= r.to ? r.to : r.from, label: `${r.from} – ${r.to}` };
  const label = DATE_RANGE_PRESETS.find((p) => p.id === r.preset)?.label ?? r.preset;
  const dow = dayOfWeek(today);
  switch (r.preset) {
    case "TODAY":
      return { from: today, to: today, label };
    case "YESTERDAY":
      return { from: y, to: y, label };
    case "THIS_WEEK_SUN_TODAY":
      return { from: addDays(today, -dow), to: today, label };
    case "LAST_7_DAYS":
      return { from: addDays(today, -7), to: y, label };
    case "LAST_WEEK_SUN_SAT":
      return { from: addDays(today, -dow - 7), to: addDays(today, -dow - 1), label };
    case "LAST_BUSINESS_WEEK": {
      const lastMon = addDays(today, -dow - 6);
      return { from: lastMon, to: addDays(lastMon, 4), label };
    }
    case "LAST_14_DAYS":
      return { from: addDays(today, -14), to: y, label };
    case "THIS_MONTH":
      return { from: today.slice(0, 8) + "01", to: today, label };
    case "LAST_MONTH": {
      const first = today.slice(0, 8) + "01";
      const lastDay = addDays(first, -1);
      return { from: lastDay.slice(0, 8) + "01", to: lastDay, label };
    }
    case "LAST_90_DAYS":
      return { from: addDays(today, -90), to: y, label };
    case "ALL_TIME": {
      const acct = accountId ? state.accounts[accountId] : undefined;
      return { from: accountDate(state, accountId, acct?.createdAt ?? state.startedAt), to: today, label };
    }
    case "LAST_30_DAYS":
    default:
      return { from: addDays(today, -30), to: y, label: DATE_RANGE_PRESETS.find((p) => p.id === "LAST_30_DAYS")!.label };
  }
}

export function compareRange(range: Range, c: z.infer<typeof compareSchema>): Range | null {
  if (!c) return null;
  if ("from" in c) return { from: c.from, to: c.to, label: `${c.from} – ${c.to}` };
  const len = Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1;
  if (c.preset === "PREVIOUS_PERIOD") return { from: addDays(range.from, -len), to: addDays(range.from, -1), label: "Previous period" };
  const shift = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
  return { from: shift(range.from), to: shift(range.to), label: "Same period last year" };
}

// ---------------------------------------------------------------------------------------------
// Visible metrics
// ---------------------------------------------------------------------------------------------

const LAGGED = ["conversions", "conversion_value", "all_conversions", "all_conversions_value", "new_customer_conversions", "new_customer_conversion_value", "view_through_conversions"];
const IS_KEYS = ["search_eligible_impressions", "search_lost_budget_impressions", "search_lost_rank_impressions", "search_exact_eligible_impressions", "search_exact_impressions", "content_eligible_impressions", "content_lost_budget_impressions", "content_lost_rank_impressions"];

interface LagModel {
  cum: number[];
  delayHours: number;
}

const lagCache = new WeakMap<object, Map<string, LagModel>>();

function lagFor(state: SimState, accountId: string): LagModel {
  let byAcct = lagCache.get(state);
  if (!byAcct) lagCache.set(state, (byAcct = new Map()));
  let m = byAcct.get(accountId);
  if (!m) {
    const acct = state.accounts[accountId];
    const brand = acct ? state.brands[acct.brandId] : undefined;
    const by = brand?.conversionLag?.byDay;
    const cum: number[] = [];
    if (by?.length) {
      const tot = by.reduce((s, x) => s + x, 0) || 1;
      let c = 0;
      for (const x of by) cum.push((c += x / tot));
    } else cum.push(...CONVERSION_LAG.cumulativeByDay);
    const dda = Object.values(state.google.conversionActions).some((a) => a.customerId === accountId && a.status === "ENABLED" && a.primaryForGoal && a.attributionModel === "DATA_DRIVEN");
    m = { cum, delayHours: dda ? FRESHNESS.dataDrivenConversionHours : FRESHNESS.lastClickConversionHours };
    byAcct.set(accountId, m);
  }
  return m;
}

/** Share of a row's eventual (click-date) conversions that are reported by now. */
export function reportedConversionShare(state: SimState, row: StatRow): number {
  if (!state.settings.reportingDelay) return 1;
  // Local Services leads are conversions the moment the lead arrives (a charged call, message or
  // booking), with no click-to-conversion lag.
  if (state.google.campaigns[row.campaignId]?.type === "LOCAL_SERVICES") return 1;
  const lag = lagFor(state, row.accountId);
  const b = row.keys?.batch;
  const clickHour = b !== undefined ? Number(b) * FRESHNESS.batchHours + FRESHNESS.batchHours / 2 : 12;
  const t = (Date.parse(state.now) - Date.parse(accountMidnight(state, row.accountId, row.date))) / 3_600_000 - clickHour - lag.delayHours;
  if (t <= 0) return 0;
  const d = t / 24;
  const i = Math.floor(d);
  if (i >= lag.cum.length - 1) return 1;
  const lo = i === 0 ? 0 : lag.cum[i - 1]!;
  const hi = lag.cum[i]!;
  return Math.min(1, lo + (hi - lo) * (d - i));
}

/** Impression share data (and auction insights) arrive about two days after the day. */
export function impressionShareReady(state: SimState, date: ISODate, accountId?: string): boolean {
  if (!state.settings.reportingDelay) return true;
  const ready = Date.parse(zonedInstant(addDays(date, FRESHNESS.impressionShareReadyDays), accountZone(state, accountId), FRESHNESS.impressionShareReadyHour));
  return Date.parse(state.now) >= ready;
}

/** Metrics of one row as the learner sees them now (implied values restored, lag applied). */
export function visibleMetrics(state: SimState, row: StatRow): Metrics {
  const m: Metrics = { ...row.metrics };
  if (m.interactions === undefined && (m.clicks || m.video_views)) m.interactions = (m.clicks ?? 0) + (m.video_views ?? 0);
  if (m.all_conversions === undefined && m.conversions) m.all_conversions = m.conversions;
  if (m.all_conversions_value === undefined && m.conversion_value) m.all_conversions_value = m.conversion_value;
  if (m.search_eligible_impressions !== undefined) {
    m.search_top_eligible_impressions = m.search_eligible_impressions;
    m.search_abs_top_eligible_impressions = m.search_eligible_impressions;
  }
  if (state.settings.reportingDelay) {
    const share = reportedConversionShare(state, row);
    if (share < 1) for (const k of LAGGED) if (m[k]) m[k] = m[k]! * share;
    if (!impressionShareReady(state, row.date, row.accountId)) for (const k of IS_KEYS) delete m[k];
  }
  return m;
}

export function sumInto(into: Metrics, m: Metrics): void {
  for (const k in m) into[k] = (into[k] ?? 0) + m[k]!;
}

// ---------------------------------------------------------------------------------------------
// Row selection
// ---------------------------------------------------------------------------------------------

export interface RowFilter {
  accountId: string;
  from: ISODate;
  to: ISODate;
  grain?: string;
  campaignIds?: Set<string> | null;
  groupIds?: Set<string> | null;
  /** "none" = unsegmented rows only, a key = rows segmented by that key, "any" = all. */
  segment?: "none" | "any" | string;
}

export function selectRows(state: SimState, f: RowFilter): StatRow[] {
  const out: StatRow[] = [];
  const respect = state.settings.reportingDelay;
  const grain = f.grain ?? "base";
  const seg = f.segment ?? "none";
  for (const r of state.stats) {
    if (r.platform !== "google" || r.accountId !== f.accountId) continue;
    if (r.date < f.from || r.date > f.to) continue;
    if ((r.keys?.grain ?? "base") !== grain) continue;
    if (respect && r.availableAt && r.availableAt > state.now) continue;
    if (seg === "none" ? !!r.segment : seg !== "any" && (!r.segment || r.segment[seg] === undefined)) continue;
    if (f.campaignIds && !f.campaignIds.has(r.campaignId)) continue;
    if (f.groupIds && (!r.groupId || !f.groupIds.has(r.groupId))) continue;
    out.push(r);
  }
  // Old daily detail is stored as weekly rollups; a rollup dated before `from` can still overlap the range.
  for (const r of state.stats) {
    if (r.platform !== "google" || r.accountId !== f.accountId || !r.keys?.rollup) continue;
    if (r.date >= f.from || (r.keys.through ?? r.date) < f.from) continue;
    if ((r.keys.grain ?? "base") !== grain) continue;
    if (seg === "none" ? !!r.segment : seg !== "any" && (!r.segment || r.segment[seg] === undefined)) continue;
    if (f.campaignIds && !f.campaignIds.has(r.campaignId)) continue;
    if (f.groupIds && (!r.groupId || !f.groupIds.has(r.groupId))) continue;
    out.push(r);
  }
  return expandRollups(out, f.from, f.to);
}

/** Latest data time visible (Data freshness: "Data is up to date as of ..."). */
export function dataFreshness(state: SimState, accountId: string): { asOf: string; conversionsStillArrivingFrom: ISODate | null; impressionShareThrough: ISODate | null; delayed: boolean } {
  let latest = "";
  for (let i = state.stats.length - 1; i >= 0 && i > state.stats.length - 4000; i--) {
    const r = state.stats[i]!;
    if (r.platform !== "google" || r.accountId !== accountId) continue;
    const a = r.availableAt ?? zonedInstant(r.date, accountZone(state, accountId), 23);
    if (a <= state.now && a > latest) latest = a;
  }
  const lag = lagFor(state, accountId);
  const today = accountDate(state, accountId);
  let isDate: ISODate | null = null;
  for (let d = 0; d < 5; d++) if (impressionShareReady(state, addDays(today, -d), accountId)) {
    isDate = addDays(today, -d);
    break;
  }
  return {
    asOf: latest || state.now,
    conversionsStillArrivingFrom: state.settings.reportingDelay ? addDays(today, -(lag.cum.findIndex((c) => c >= 0.99) + 1 || lag.cum.length)) : null,
    impressionShareThrough: isDate,
    delayed: false,
  };
}

// ---------------------------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------------------------

type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function lex(s: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?)|([a-z_][a-z0-9_]*)|([+\-*/()]))/gy;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m[1]) out.push({ t: "num", v: Number(m[1]) });
    else if (m[2]) out.push({ t: "id", v: m[2] });
    else if (m[3]) out.push({ t: "op", v: m[3] });
  }
  return out;
}

const compiled = new Map<string, (m: Metrics) => number | null>();

/** Compile a COLUMNS formula ("clicks / impressions", "spend / impressions * 1000"). Division by zero -> null. */
export function compileFormula(f: string): (m: Metrics) => number | null {
  const hit = compiled.get(f);
  if (hit) return hit;
  const toks = lex(f);
  let i = 0;
  type Node = (m: Metrics) => number | null;
  const primary = (): Node => {
    const t = toks[i++];
    if (!t) return () => null;
    if (t.t === "num") return () => t.v;
    if (t.t === "id") return (m) => m[t.v] ?? 0;
    if (t.v === "(") {
      const e = expr();
      i++;
      return e;
    }
    if (t.v === "-") {
      const p = primary();
      return (m) => {
        const v = p(m);
        return v === null ? null : -v;
      };
    }
    return () => null;
  };
  const term = (): Node => {
    let left = primary();
    while (toks[i]?.t === "op" && (toks[i]!.v === "*" || toks[i]!.v === "/")) {
      const op = toks[i++]!.v;
      const l = left;
      const r = primary();
      left = (m) => {
        const a = l(m);
        const b = r(m);
        if (a === null || b === null) return null;
        if (op === "/") return b === 0 ? null : a / b;
        return a * b;
      };
    }
    return left;
  };
  const expr = (): Node => {
    let left = term();
    while (toks[i]?.t === "op" && (toks[i]!.v === "+" || toks[i]!.v === "-")) {
      const op = toks[i++]!.v;
      const l = left;
      const r = term();
      left = (m) => {
        const a = l(m);
        const b = r(m);
        if (a === null || b === null) return null;
        return op === "+" ? a + b : a - b;
      };
    }
    return left;
  };
  const fn = expr();
  compiled.set(f, fn);
  return fn;
}

export const COLUMN_BY_ID = new Map<string, ColumnSpec>(COLUMNS.map((c) => [c.id, c]));

const IS_COLUMNS = new Set(["searchImprShare", "searchLostIsBudget", "searchLostIsRank", "searchTopIs", "searchAbsTopIs", "searchExactMatchIs", "displayImprShare"]);

/** Evaluate metric columns over summed metrics. Impression share columns are "—" (null) without data; Google caps
 * the displayed share at "< 10%" / "> 90%" in the UI, which is left to the UI. */
export function metricColumns(m: Metrics, ids: readonly string[]): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const id of ids) {
    const spec = COLUMN_BY_ID.get(id);
    if (!spec || !spec.formula) continue;
    if (IS_COLUMNS.has(id) && !m.search_eligible_impressions && !m.content_eligible_impressions) {
      out[id] = null;
      continue;
    }
    const v = compileFormula(spec.formula)(m);
    out[id] = v === null || !Number.isFinite(v) ? null : spec.format === "money" ? Math.round(v * 100) / 100 : spec.format === "int" ? Math.round(v) : Math.round(v * 10000) / 10000;
  }
  return out;
}
