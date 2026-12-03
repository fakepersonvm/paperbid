// Pure reporting helpers for the Google Ads (simulated) management UI. OWNER: google ui-manage.
// Reads Google StatRows (see packages/engine/src/google/types.ts "Reporting contract") straight from SimState so the
// tables work even before/independently of the delivery team's `google.report` query, and stay consistent with it:
// same grains, same column formulas (spec/reporting.ts COLUMNS), same reporting-delay rule (StatRow.availableAt).
// No React, no DOM: unit-tested in report.test.ts (node --test).

import { addDays, dayOfWeek, daysBetween, google, type ISODate, type Metrics, type SimState, type StatRow } from "@paperbid/engine";
import { accountDate } from "@paperbid/engine";

type ColumnSpec = google.googleSpec.ColumnSpec;
type DateRangePreset = google.googleSpec.DateRangePreset;
type GoogleStatGrain = google.GoogleStatGrain;
const { COLUMNS } = google.googleSpec;
const { visibleMetrics, expandRollups } = google;

// ---------------------------------------------------------------------------------------------
// Date ranges (spec DATE_RANGE_PRESETS; "Last N days" excludes today, weeks start Sunday in US accounts)
// ---------------------------------------------------------------------------------------------

export interface DateRange {
  from: ISODate;
  to: ISODate;
}

export type CompareMode = "PREVIOUS_PERIOD" | "SAME_PERIOD_LAST_YEAR" | "CUSTOM";

export function resolvePreset(preset: DateRangePreset, today: ISODate, allTimeStart?: ISODate, custom?: Partial<DateRange>): DateRange {
  const dow = dayOfWeek(today); // 0 = Sunday
  const monthStart = today.slice(0, 8) + "01";
  switch (preset) {
    case "TODAY":
      return { from: today, to: today };
    case "YESTERDAY":
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case "THIS_WEEK_SUN_TODAY":
      return { from: addDays(today, -dow), to: today };
    case "LAST_7_DAYS":
      return { from: addDays(today, -7), to: addDays(today, -1) };
    case "LAST_WEEK_SUN_SAT": {
      const sun = addDays(today, -dow - 7);
      return { from: sun, to: addDays(sun, 6) };
    }
    case "LAST_BUSINESS_WEEK": {
      const mon = addDays(today, -dow - 6);
      return { from: mon, to: addDays(mon, 4) };
    }
    case "LAST_14_DAYS":
      return { from: addDays(today, -14), to: addDays(today, -1) };
    case "THIS_MONTH":
      return { from: monthStart, to: today };
    case "LAST_30_DAYS":
      return { from: addDays(today, -30), to: addDays(today, -1) };
    case "LAST_MONTH": {
      const lastDay = addDays(monthStart, -1);
      return { from: lastDay.slice(0, 8) + "01", to: lastDay };
    }
    case "LAST_90_DAYS":
      return { from: addDays(today, -90), to: addDays(today, -1) };
    case "ALL_TIME":
      return { from: allTimeStart && allTimeStart < today ? allTimeStart : today, to: today };
    case "CUSTOM": {
      const from = custom?.from ?? addDays(today, -30);
      const to = custom?.to ?? addDays(today, -1);
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

/** Comparison period for "Compare" (Previous period = same length right before). */
export function comparePeriod(range: DateRange, mode: CompareMode, custom?: Partial<DateRange>): DateRange {
  if (mode === "CUSTOM" && custom?.from && custom?.to) return custom.from <= custom.to ? { from: custom.from, to: custom.to } : { from: custom.to, to: custom.from };
  if (mode === "SAME_PERIOD_LAST_YEAR") return { from: shiftYear(range.from, -1), to: shiftYear(range.to, -1) };
  const len = daysBetween(range.from, range.to) + 1;
  return { from: addDays(range.from, -len), to: addDays(range.from, -1) };
}

function shiftYear(d: ISODate, years: number): ISODate {
  const y = Number(d.slice(0, 4)) + years;
  const md = d.slice(5);
  // Feb 29 -> Feb 28 in non-leap years.
  if (md === "02-29" && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) return `${y}-02-28`;
  return `${y}-${md}`;
}

export const rangeDays = (r: DateRange): number => daysBetween(r.from, r.to) + 1;

/** "Nov 1 – 29, 2026" style label used by the date picker button. */
export function formatRange(r: DateRange): string {
  const f = new Date(r.from + "T00:00:00Z");
  const t = new Date(r.to + "T00:00:00Z");
  const md = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  if (r.from === r.to) return `${md(f)}, ${f.getUTCFullYear()}`;
  if (f.getUTCFullYear() !== t.getUTCFullYear()) return `${md(f)}, ${f.getUTCFullYear()} – ${md(t)}, ${t.getUTCFullYear()}`;
  if (f.getUTCMonth() === t.getUTCMonth()) return `${md(f)} – ${t.getUTCDate()}, ${t.getUTCFullYear()}`;
  return `${md(f)} – ${md(t)}, ${t.getUTCFullYear()}`;
}

// ---------------------------------------------------------------------------------------------
// Stat row selection
// ---------------------------------------------------------------------------------------------

export interface StatQuery {
  /** Customer id; null = every Google customer (Merchant Center reads product rows across linked accounts). */
  customerId: string | null;
  range: DateRange;
  grain?: GoogleStatGrain;
  campaignIds?: ReadonlySet<string> | null;
  groupIds?: ReadonlySet<string> | null;
  /** Segment key to select (rows carrying that segment key). null/undefined = unsegmented rows only. */
  segmentKey?: string | null;
  /** Honour reporting delay (state.settings.reportingDelay). Default true. */
  respectDelay?: boolean;
  /** Extra row filter (applied before rollups are expanded). */
  where?: (r: StatRow) => boolean;
}

export const grainOf = (r: StatRow): string => r.keys?.grain ?? "base";

/**
 * Google rows for one customer/range/grain, ready to sum. Hides rows whose availableAt is still in the future
 * (reporting delay). Old detail is stored as weekly or monthly rollups (keys.rollup, keys.through = last covered
 * day); those go through google.expandRollups so only the days inside the range count, including a rollup that
 * starts before `from`. Metrics are the reported ones (google.visibleMetrics: implied metrics, conversion lag).
 */
export function selectStats(state: SimState, q: StatQuery): StatRow[] {
  const grain = q.grain ?? "base";
  const delay = (q.respectDelay ?? true) && state.settings.reportingDelay;
  const now = state.now;
  const raw: StatRow[] = [];
  for (const r of state.stats) {
    if (r.platform !== "google" || (q.customerId !== null && r.accountId !== q.customerId)) continue;
    const last = r.keys?.rollup ? (r.keys.through ?? r.date) : r.date;
    if (last < q.range.from || r.date > q.range.to) continue;
    if (grainOf(r) !== grain) continue;
    if (q.segmentKey) {
      if (!r.segment || r.segment[q.segmentKey] === undefined) continue;
    } else if (r.segment && grain !== "demographic" && grain !== "channel") continue;
    if (q.campaignIds && !q.campaignIds.has(r.campaignId)) continue;
    if (q.groupIds && (!r.groupId || !q.groupIds.has(r.groupId))) continue;
    if (delay && r.availableAt && r.availableAt > now) continue;
    if (q.where && !q.where(r)) continue;
    raw.push(r);
  }
  // Raw rows omit implied metrics (interactions, all_conversions, ...) and hold eventual
  // conversion totals; visibleMetrics applies the same rules the engine's google.report uses.
  return expandRollups(raw, q.range.from, q.range.to).map((r) => ({ ...r, metrics: visibleMetrics(state, r) }));
}

/** How many rows in the range are still held back by reporting delay (drives the "Data may be delayed" notice). */
export function delayedRowCount(state: SimState, customerId: string, range: DateRange): number {
  if (!state.settings.reportingDelay) return 0;
  let n = 0;
  for (const r of state.stats) {
    if (r.platform === "google" && r.accountId === customerId && r.date >= range.from && r.date <= range.to && r.availableAt && r.availableAt > state.now) n++;
  }
  return n;
}

/** Earliest Google stat date for a customer (for "All time"). */
export function firstStatDate(state: SimState, customerId: string): ISODate | undefined {
  let min: ISODate | undefined;
  for (const r of state.stats) if (r.platform === "google" && r.accountId === customerId && (!min || r.date < min)) min = r.date;
  return min;
}

export function sumMetrics(rows: readonly StatRow[]): Metrics {
  const m: Metrics = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.metrics)) m[k] = (m[k] ?? 0) + v;
  return m;
}

/** Sum metrics grouped by a key. Rows with a null key are skipped. */
export function groupMetrics(rows: readonly StatRow[], key: (r: StatRow) => string | null | undefined): Map<string, Metrics> {
  const out = new Map<string, Metrics>();
  for (const r of rows) {
    const k = key(r);
    if (k == null) continue;
    let m = out.get(k);
    if (!m) out.set(k, (m = {}));
    for (const [mk, v] of Object.entries(r.metrics)) m[mk] = (m[mk] ?? 0) + v;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Column formulas: metric keys, numbers, + - * /, parentheses. Divide by zero -> null ("—").
// ---------------------------------------------------------------------------------------------

type Expr = { k: "num"; v: number } | { k: "var"; v: string } | { k: "bin"; op: "+" | "-" | "*" | "/"; a: Expr; b: Expr };
const parsed = new Map<string, Expr>();

export function parseFormula(src: string): Expr {
  const hit = parsed.get(src);
  if (hit) return hit;
  const toks = src.match(/[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|[()+\-*/]/g) ?? [];
  let i = 0;
  const peek = () => toks[i];
  const primary = (): Expr => {
    const t = toks[i++];
    if (t === undefined) throw new Error(`Bad formula: ${src}`);
    if (t === "(") {
      const e = sum();
      i++; // ")"
      return e;
    }
    if (/^\d/.test(t)) return { k: "num", v: Number(t) };
    return { k: "var", v: t };
  };
  const product = (): Expr => {
    let a = primary();
    while (peek() === "*" || peek() === "/") {
      const op = toks[i++] as "*" | "/";
      a = { k: "bin", op, a, b: primary() };
    }
    return a;
  };
  const sum = (): Expr => {
    let a = product();
    while (peek() === "+" || peek() === "-") {
      const op = toks[i++] as "+" | "-";
      a = { k: "bin", op, a, b: product() };
    }
    return a;
  };
  const e = sum();
  parsed.set(src, e);
  return e;
}

function evalExpr(e: Expr, m: Metrics): number | null {
  if (e.k === "num") return e.v;
  if (e.k === "var") return m[e.v] ?? 0;
  const a = evalExpr(e.a, m);
  const b = evalExpr(e.b, m);
  if (a === null || b === null) return null;
  switch (e.op) {
    case "+":
      return a + b;
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
      return b === 0 ? null : a / b;
  }
}

export function evalFormula(formula: string, m: Metrics): number | null {
  return evalExpr(parseFormula(formula), m);
}

export const COLUMN_BY_ID: ReadonlyMap<string, ColumnSpec> = new Map(COLUMNS.map((c) => [c.id, c]));
export const isMetricColumn = (id: string): boolean => !!COLUMN_BY_ID.get(id)?.formula;

/** Value of a metric column for a metrics bag (null when not computable). */
export function metricValue(columnId: string, m: Metrics): number | null {
  const c = COLUMN_BY_ID.get(columnId);
  if (!c?.formula) return null;
  return evalFormula(c.formula, m);
}

/** Relative change for compare columns ("+12.34%"). null when the base is 0 or missing. */
export function relativeChange(cur: number | null, prev: number | null): number | null {
  if (cur === null || prev === null || prev === 0) return null;
  return (cur - prev) / Math.abs(prev);
}

// ---------------------------------------------------------------------------------------------
// Segments ("Segment" button). Time segments are computed from StatRow.date; others read StatRow.segment.
// ---------------------------------------------------------------------------------------------

const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Bucket value for a time segment key ("date:week" etc.). Weeks start Sunday (US accounts). */
export function timeBucket(date: ISODate, key: string): string {
  switch (key) {
    case "date:day":
      return date;
    case "date:week":
      return addDays(date, -dayOfWeek(date));
    case "date:month":
      return date.slice(0, 7);
    case "date:quarter":
      return `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
    case "date:year":
      return date.slice(0, 4);
    case "date:dayOfWeek":
      return String(dayOfWeek(date));
    default:
      return date;
  }
}

export function timeBucketLabel(bucket: string, key: string): string {
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
  switch (key) {
    case "date:day":
      return fmt(bucket, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    case "date:week":
      return `Week of ${fmt(bucket, { month: "short", day: "numeric", year: "numeric" })}`;
    case "date:month":
      return fmt(bucket + "-01", { month: "long", year: "numeric" });
    case "date:dayOfWeek":
      return DOW[Number(bucket)] ?? bucket;
    default:
      return bucket;
  }
}

export const isTimeSegment = (key: string | null | undefined): key is string => !!key && key.startsWith("date:");

/** Sort order of time buckets (dayOfWeek starts Monday like Google's Day of the week segment). */
export function compareBuckets(a: string, b: string, key: string): number {
  if (key === "date:dayOfWeek") return ((Number(a) + 6) % 7) - ((Number(b) + 6) % 7);
  if (key === "hour") return Number(a) - Number(b);
  return a < b ? -1 : a > b ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------
// Time series (charts)
// ---------------------------------------------------------------------------------------------

export type Granularity = "DAY" | "WEEK" | "MONTH";

export function autoGranularity(r: DateRange): Granularity {
  const n = rangeDays(r);
  return n > 180 ? "MONTH" : n > 62 ? "WEEK" : "DAY";
}

export interface SeriesPoint {
  bucket: string;
  /** Index from the start of the range (lets compare series line up). */
  index: number;
  values: Record<string, number | null>;
}

/** Chart points for metric columns over the range; empty days produce zero points so lines don't jump. */
export function timeseries(rows: readonly StatRow[], range: DateRange, metricIds: readonly string[], granularity: Granularity = "DAY"): SeriesPoint[] {
  const key = granularity === "DAY" ? "date:day" : granularity === "WEEK" ? "date:week" : "date:month";
  const by = groupMetrics(rows, (r) => timeBucket(r.date, key));
  const buckets: string[] = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
    const b = timeBucket(d, key);
    if (buckets.at(-1) !== b) buckets.push(b);
  }
  return buckets.map((b, index) => {
    const m = by.get(b) ?? {};
    const values: Record<string, number | null> = {};
    for (const id of metricIds) values[id] = metricValue(id, m) ?? (COLUMN_BY_ID.get(id)?.format === "money" || COLUMN_BY_ID.get(id)?.format === "int" ? 0 : null);
    return { bucket: b, index, values };
  });
}

// ---------------------------------------------------------------------------------------------
// Auction insights (grain auctionInsight, keys.domain, shares weighted by metrics.eligible)
// ---------------------------------------------------------------------------------------------

export interface AuctionInsightRow {
  domain: string;
  isYou: boolean;
  metrics: Record<string, number | null>;
  weight: number;
}

export function auctionInsights(rows: readonly StatRow[], metricKeys: readonly string[]): AuctionInsightRow[] {
  const acc = new Map<string, { w: number; sums: Record<string, number>; ws: Record<string, number> }>();
  for (const r of rows) {
    const domain = r.keys?.domain;
    if (!domain) continue;
    const w = r.metrics.eligible ?? 1;
    let a = acc.get(domain);
    if (!a) acc.set(domain, (a = { w: 0, sums: {}, ws: {} }));
    a.w += w;
    for (const k of metricKeys) {
      const v = r.metrics[k];
      if (v === undefined) continue;
      a.sums[k] = (a.sums[k] ?? 0) + v * w;
      a.ws[k] = (a.ws[k] ?? 0) + w;
    }
  }
  const out: AuctionInsightRow[] = [];
  for (const [domain, a] of acc) {
    const metrics: Record<string, number | null> = {};
    for (const k of metricKeys) metrics[k] = a.ws[k] ? a.sums[k]! / a.ws[k]! : null;
    out.push({ domain, isYou: domain === "You", metrics, weight: a.w });
  }
  // "You" first, then by impression share like Google's default sort.
  return out.sort((x, y) => (x.isYou ? -1 : y.isYou ? 1 : (y.metrics.impression_share ?? 0) - (x.metrics.impression_share ?? 0)));
}

// ---------------------------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------------------------

/** Today in the account's time zone (engine core/clock.ts). */
export const todayOf = (state: SimState, customerId?: string | null): ISODate => accountDate(state, customerId ?? undefined);

const FORMULA_START = /^[=+\-@\t\r]/;
const NUMERIC = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?%?$/i;

/**
 * One CSV cell: text a spreadsheet would run as a formula (starting with = + - @, tab or carriage return) gets a
 * leading apostrophe (OWASP "CSV injection" guard, https://owasp.org/www-community/attacks/CSV_Injection); numbers
 * such as "-12.5" or "+3%" stay as they are. Then RFC 4180 quoting.
 */
export function csvCell(v: string): string {
  const s = FORMULA_START.test(v) && !NUMERIC.test(v.trim().replace(/[$,]/g, "")) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV text for a table (RFC 4180 quoting, formula guard). Google downloads start with a report title and date range line. */
export function toCsv(title: string, range: DateRange, header: string[], rows: string[][]): string {
  const q = csvCell;
  const lines = [q(title), q(formatRange(range)), header.map(q).join(","), ...rows.map((r) => r.map(q).join(","))];
  return lines.join("\n");
}
