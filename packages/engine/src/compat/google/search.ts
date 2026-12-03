// OWNER: api-compat. Executes a parsed GAQL query against SimState (GoogleAdsService.Search / SearchStream).
//
// Attribute-only queries read entities straight from state. Queries with metrics or segments read the
// engine's reporting (google.report / google.searchTerms), so reporting delay, attribution lag and
// impression share delay match the simulated Google Ads UI exactly. Rows whose metrics are all zero
// are left out, as the real API does. Without a date filter, metrics cover all time.

import { query as engineQuery } from "../../core/engine.ts";
import { addDays, dateRange } from "../../core/time.ts";
import type { Metrics, SimState } from "../../core/types.ts";
import type { GoogleCampaign } from "../../google/types.ts";
import { DURING_LITERALS, GaqlError, likeToRegExp, parseGaql, scalarValue, type GaqlCondition, type GaqlQuery, type GaqlScalar } from "./gaql.ts";
import {
  CONVERSION_METRICS,
  CORE_DATE_SEGMENTS,
  ENGINE_SEGMENT,
  FROM_RESOURCES,
  KNOWN_UNSUPPORTED_RESOURCES,
  RESOURCE_FIELDS,
  fieldDef,
  countryOf,
  monthStart,
  quarterStart,
  resourceOf,
  weekStart,
  type FieldDef,
  type GeoInfo,
  type Row,
} from "./resources.ts";
import { accountDate } from "../../core/clock.ts";

export type SummaryRowSetting = "NO_SUMMARY_ROW" | "SUMMARY_ROW_WITH_RESULTS" | "SUMMARY_ROW_ONLY";

export interface GaqlResult {
  query: GaqlQuery;
  /** Projected REST JSON rows (lowerCamelCase). */
  results: Record<string, unknown>[];
  fieldMask: string;
  totalResultsCount: number;
  summaryRow: Record<string, unknown> | null;
}

/** lowerCamelCase a snake_case path segment. */
export const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
export const camelPath = (field: string) => field.split(".").map(camel).join(".");

interface DateBounds {
  from: string | null;
  to: string | null;
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

function validate(q: GaqlQuery) {
  const from = FROM_RESOURCES[q.from];
  if (!from) {
    if (KNOWN_UNSUPPORTED_RESOURCES.has(q.from))
      throw new GaqlError("PROHIBITED_RESOURCE_TYPE_IN_FROM_CLAUSE", `Error in query: FROM ${q.from} is a real Google Ads API resource, but Paperbid (simulated) doesn't serve it yet. Supported: ${Object.keys(FROM_RESOURCES).join(", ")}.`);
    throw new GaqlError("BAD_RESOURCE_TYPE_IN_FROM_CLAUSE", `Error in query: invalid resource type '${q.from}' in FROM clause.`);
  }
  const unknown = [...q.select, ...q.where.map((c) => c.field), ...q.orderBy.map((o) => o.field)].filter((x) => !fieldDef(x));
  if (unknown.length) throw new GaqlError("UNRECOGNIZED_FIELD", `Unrecognized fields in the query: ${[...new Set(unknown)].map((u) => `'${u}'`).join(", ")}.`);

  const check = (field: string, clause: "SELECT" | "WHERE" | "ORDER BY") => {
    const res = resourceOf(field);
    if (res === "metrics") {
      if (!from.level) throw new GaqlError("PROHIBITED_METRIC_IN_SELECT_OR_WHERE_CLAUSE", `Error in query: metrics can't be requested FROM ${q.from}. Use keyword_view for keyword metrics.`);
      return;
    }
    if (res === "segments") {
      if (!from.segments.includes(field)) throw new GaqlError("PROHIBITED_SEGMENT_IN_SELECT_OR_WHERE_CLAUSE", `Error in query: '${field}' can't be used with FROM ${q.from}.`);
      return;
    }
    if (!from.attributed.includes(res))
      throw new GaqlError(clause === "WHERE" ? "PROHIBITED_RESOURCE_TYPE_IN_WHERE_CLAUSE" : "PROHIBITED_RESOURCE_TYPE_IN_SELECT_CLAUSE", `Error in query: '${field}' can't be used with FROM ${q.from}. Selectable resources: ${from.attributed.join(", ")}.`);
  };
  for (const s of q.select) check(s, "SELECT");
  for (const c of q.where) {
    check(c.field, "WHERE");
    const d = fieldDef(c.field)!;
    if (d.type === "MESSAGE") throw new GaqlError("PROHIBITED_FIELD_IN_WHERE_CLAUSE", `Error in query: '${c.field}' can't be filtered.`);
    if (c.field.startsWith("segments.") && !CORE_DATE_SEGMENTS.has(c.field) && !q.select.includes(c.field))
      throw new GaqlError("EXPECTED_REFERENCED_FIELD_IN_SELECT_CLAUSE", `Error in query: segment '${c.field}' is used in WHERE, so it must also be in SELECT.`);
    checkOperator(c, d);
  }
  for (const o of q.orderBy) {
    check(o.field, "ORDER BY");
    const d = fieldDef(o.field)!;
    if (d.repeated || d.type === "MESSAGE") throw new GaqlError("PROHIBITED_FIELD_IN_ORDER_BY_CLAUSE", `Error in query: '${o.field}' can't be used in ORDER BY.`);
  }
  if (q.select.every((s) => s.startsWith("segments.")))
    throw new GaqlError("EXPECTED_DIMENSION_FIELD_IN_SELECT_CLAUSE", "Error in query: select at least one resource field or metric.");
  const convSeg = q.select.some((s) => s.startsWith("segments.conversion_action")) || q.from === "conversion_action";
  if (convSeg) {
    const bad = [...q.select, ...q.where.map((c) => c.field)].filter((s) => s.startsWith("metrics.") && !CONVERSION_METRICS.has(s));
    if (bad.length)
      throw new GaqlError(
        q.from === "conversion_action" ? "PROHIBITED_METRIC_IN_SELECT_OR_WHERE_CLAUSE" : "PROHIBITED_SEGMENT_WITH_METRIC_IN_SELECT_OR_WHERE_CLAUSE",
        q.from === "conversion_action"
          ? `Error in query: FROM conversion_action only supports conversion metrics; remove ${bad.map((b) => `'${b}'`).join(", ")}.`
          : `Error in query: conversion action segments can only be used with conversion metrics; remove ${bad.map((b) => `'${b}'`).join(", ")}.`,
      );
  }
  const engineSegs = new Set(q.select.map((s) => ENGINE_SEGMENT[s]).filter((x): x is string => !!x && x !== "day"));
  if (engineSegs.size > MAX_COMBINED_SEGMENTS)
    throw new GaqlError("TOO_MANY_SEGMENTS", `Error in query: Paperbid (simulated) combines at most ${MAX_COMBINED_SEGMENTS} non-date segments per query (got ${[...engineSegs].join(" + ")}).`);
  const dateSel = q.select.some((s) => CORE_DATE_SEGMENTS.has(s));
  if (dateSel && !q.where.some((c) => CORE_DATE_SEGMENTS.has(c.field)))
    throw new GaqlError("EXPECTED_FILTERS_ON_DATE_RANGE", "Error in query: a finite date range filter is expected when a date segment (segments.date, week, month, quarter or year) is selected, e.g. WHERE segments.date DURING LAST_30_DAYS.");
}

/** Non-date segments one query may combine (device x network x hour x conversion action). */
export const MAX_COMBINED_SEGMENTS = 4;

const EQ_OPS = new Set(["=", "!=", "IN", "NOT IN"]);
function checkOperator(c: GaqlCondition, d: FieldDef) {
  const op = c.operator;
  if (op === "DURING" && d.type !== "DATE" && d.name !== "change_event.change_date_time") throw new GaqlError("OPERATOR_FIELD_MISMATCH", `Error in query: DURING can only be used with date segments, not '${c.field}'.`);
  if (op === "DURING" && c.value.kind === "literal" && !(DURING_LITERALS as readonly string[]).includes(c.value.value))
    throw new GaqlError("INVALID_VALUE_WITH_DURING_OPERATOR", `Error in query: invalid value '${c.value.value}' with DURING operator. Use one of ${DURING_LITERALS.join(", ")}.`);
  if (op.startsWith("CONTAINS") && !d.repeated) throw new GaqlError("OPERATOR_FIELD_MISMATCH", `Error in query: ${op} can only be used with repeated fields, not '${c.field}'.`);
  if (d.repeated && !op.startsWith("CONTAINS") && op !== "IS NULL" && op !== "IS NOT NULL") throw new GaqlError("OPERATOR_FIELD_MISMATCH", `Error in query: '${c.field}' is a repeated field; use CONTAINS ANY, CONTAINS ALL or CONTAINS NONE.`);
  if ((op === "LIKE" || op === "NOT LIKE" || op.includes("REGEXP")) && d.type !== "STRING" && d.type !== "RESOURCE_NAME") throw new GaqlError("OPERATOR_FIELD_MISMATCH", `Error in query: ${op} can only be used with string fields, not '${c.field}'.`);
  if (d.type === "ENUM" && d.enumValues && (EQ_OPS.has(op) || op.startsWith("CONTAINS"))) {
    const vals = c.value.kind === "list" ? c.value.items : c.value.kind === "string" || c.value.kind === "literal" ? [c.value] : [];
    for (const v of vals) {
      const s = String(scalarValue(v));
      if (!d.enumValues.includes(s)) throw new GaqlError("BAD_ENUM_CONSTANT", `Error in query: invalid enum value '${s}' for field '${c.field}'. Valid values: ${d.enumValues.filter((e) => e !== "UNSPECIFIED" && e !== "UNKNOWN").join(", ")}.`);
    }
  }
  const quoted = (x: GaqlScalar) => x.kind === "string";
  if ((d.type === "STRING" || d.type === "RESOURCE_NAME" || d.type === "DATE") && op !== "DURING") {
    const vals = c.value.kind === "list" ? c.value.items : c.value.kind === "between" ? [c.value.from, c.value.to] : c.value.kind === "none" ? [] : [c.value];
    if (vals.some((x) => !quoted(x))) throw new GaqlError("INVALID_STRING_VALUE", `Error in query: values for '${c.field}' must be quoted strings, e.g. '${String(scalarValue(vals[0]!))}'.`);
  }
  if (c.value.kind === "list" && c.value.items.length > 20_000) throw new GaqlError("FILTER_HAS_TOO_MANY_VALUES", "Error in query: a filter can have at most 20,000 values.");
}

// ---------------------------------------------------------------------------------------------
// Date range
// ---------------------------------------------------------------------------------------------

function dateValue(s: GaqlScalar, field: string): string {
  const v = String(scalarValue(s));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new GaqlError("INVALID_DATE_FORMAT", `Error in query: invalid date '${v}' for ${field}. Use 'YYYY-MM-DD'.`);
  return v;
}

/** DURING literal -> inclusive range (account time = sim clock date). */
export function duringRange(lit: string, today: string): { from: string; to: string } {
  const y = addDays(today, -1);
  const dow = new Date(today + "T00:00:00Z").getUTCDay(); // 0 = Sunday
  const sunday = addDays(today, -dow);
  const monday = addDays(today, -((dow + 6) % 7));
  switch (lit) {
    case "TODAY":
      return { from: today, to: today };
    case "YESTERDAY":
      return { from: y, to: y };
    case "LAST_7_DAYS":
      return { from: addDays(today, -7), to: y };
    case "LAST_14_DAYS":
      return { from: addDays(today, -14), to: y };
    case "LAST_30_DAYS":
      return { from: addDays(today, -30), to: y };
    case "THIS_MONTH":
      return { from: monthStart(today), to: today };
    case "LAST_MONTH": {
      const first = monthStart(today);
      const lastEnd = addDays(first, -1);
      return { from: monthStart(lastEnd), to: lastEnd };
    }
    case "THIS_WEEK_SUN_TODAY":
      return { from: sunday, to: today };
    case "THIS_WEEK_MON_TODAY":
      return { from: monday, to: today };
    case "LAST_WEEK_SUN_SAT":
      return { from: addDays(sunday, -7), to: addDays(sunday, -1) };
    case "LAST_WEEK_MON_SUN":
      return { from: addDays(monday, -7), to: addDays(monday, -1) };
    case "LAST_BUSINESS_WEEK":
      return { from: addDays(monday, -7), to: addDays(monday, -3) };
  }
  throw new GaqlError("INVALID_VALUE_WITH_DURING_OPERATOR", `Error in query: invalid value '${lit}' with DURING operator.`);
}

function periodRange(field: string, start: string): { from: string; to: string } {
  if (field === "segments.date") return { from: start, to: start };
  if (field === "segments.week") {
    if (weekStart(start) !== start) throw new GaqlError("MISALIGNED_DATE_FOR_FILTER", `Error in query: '${start}' is not the first day (Monday) of a week for segments.week.`);
    return { from: start, to: addDays(start, 6) };
  }
  if (field === "segments.month") {
    if (monthStart(start) !== start) throw new GaqlError("MISALIGNED_DATE_FOR_FILTER", `Error in query: '${start}' is not the first day of a month for segments.month.`);
    const next = monthStart(addDays(start, 31));
    return { from: start, to: addDays(next, -1) };
  }
  if (field === "segments.quarter") {
    if (quarterStart(start) !== start) throw new GaqlError("MISALIGNED_DATE_FOR_FILTER", `Error in query: '${start}' is not the first day of a quarter for segments.quarter.`);
    const next = quarterStart(addDays(start, 95));
    return { from: start, to: addDays(next, -1) };
  }
  return { from: `${start}-01-01`, to: `${start}-12-31` };
}

export function dateBounds(q: GaqlQuery, today: string): DateBounds {
  let from: string | null = null;
  let to: string | null = null;
  const lo = (d: string) => (from = from === null || d > from ? d : from);
  const hi = (d: string) => (to = to === null || d < to ? d : to);
  for (const c of q.where) {
    if (!CORE_DATE_SEGMENTS.has(c.field)) continue;
    const val = (s: GaqlScalar) => (c.field === "segments.year" ? String(scalarValue(s)) : dateValue(s, c.field));
    const range = (s: GaqlScalar) => periodRange(c.field, val(s));
    switch (c.operator) {
      case "DURING": {
        const r = duringRange((c.value as { value: string }).value, today);
        lo(r.from);
        hi(r.to);
        break;
      }
      case "=": {
        const r = range(c.value as GaqlScalar);
        lo(r.from);
        hi(r.to);
        break;
      }
      case "IN": {
        const rs = (c.value as { items: GaqlScalar[] }).items.map(range);
        lo(rs.map((r) => r.from).sort()[0]!);
        hi(rs.map((r) => r.to).sort().at(-1)!);
        break;
      }
      case "BETWEEN": {
        const v = c.value as { from: GaqlScalar; to: GaqlScalar };
        const a = range(v.from);
        const b = range(v.to);
        if (b.to < a.from) throw new GaqlError("DATE_RANGE_TOO_NARROW", `Error in query: the start date of the ${c.field} range is after its end date.`);
        lo(a.from);
        hi(b.to);
        break;
      }
      case ">":
        lo(addDays(range(c.value as GaqlScalar).to, 1));
        break;
      case ">=":
        lo(range(c.value as GaqlScalar).from);
        break;
      case "<":
        hi(addDays(range(c.value as GaqlScalar).from, -1));
        break;
      case "<=":
        hi(range(c.value as GaqlScalar).to);
        break;
      case "!=":
      case "NOT IN":
        break;
      default:
        throw new GaqlError("OPERATOR_FIELD_MISMATCH", `Error in query: operator ${c.operator} can't be used with ${c.field}.`);
    }
  }
  if (from !== null && to !== null && from > to) throw new GaqlError("DATE_RANGE_TOO_NARROW", "Error in query: the date range filters don't overlap (start date is after end date).");
  return { from, to };
}

// ---------------------------------------------------------------------------------------------
// Row building
// ---------------------------------------------------------------------------------------------

function baseRow(state: SimState, customerId: string): Row {
  return { state, customerId, customer: state.google.customers[customerId] ?? null, account: state.accounts[customerId] ?? null, seg: {}, m: null };
}

function withCampaign(r: Row, c: GoogleCampaign | undefined): Row {
  if (!c) return r;
  r.campaign = c;
  r.budget = r.state.google.budgets[c.budgetId];
  return r;
}

function entityRows(state: SimState, customerId: string, q: GaqlQuery): Row[] {
  const g = state.google;
  const includeDrafts = q.parameters.include_drafts === "true";
  const campOk = (c: GoogleCampaign | undefined) => !!c && c.customerId === customerId && (includeDrafts || !c.isDraft);
  const base = () => baseRow(state, customerId);
  switch (q.from) {
    case "customer":
      return [base()];
    case "campaign":
      return Object.values(g.campaigns).filter(campOk).map((c) => withCampaign(base(), c));
    case "campaign_budget":
      return Object.values(g.budgets).filter((b) => b.customerId === customerId).map((b) => Object.assign(base(), { budget: b }));
    case "ad_group":
      return Object.values(g.adGroups)
        .filter((a) => a.customerId === customerId && campOk(g.campaigns[a.campaignId]))
        .map((a) => Object.assign(withCampaign(base(), g.campaigns[a.campaignId]), { adGroup: a }));
    case "ad_group_ad":
      return Object.values(g.ads)
        .filter((a) => a.customerId === customerId && campOk(g.campaigns[a.campaignId]))
        .map((a) => Object.assign(withCampaign(base(), g.campaigns[a.campaignId]), { adGroup: g.adGroups[a.adGroupId], ad: a }));
    case "ad_group_criterion":
    case "keyword_view":
      return Object.values(g.adGroupCriteria)
        .filter((k) => k.customerId === customerId && campOk(g.campaigns[k.campaignId]) && (q.from === "ad_group_criterion" || (k.target.kind === "KEYWORD" && !k.negative)))
        .map((k) => Object.assign(withCampaign(base(), g.campaigns[k.campaignId]), { adGroup: g.adGroups[k.adGroupId], criterion: k }));
    case "asset_group":
      return Object.values(g.assetGroups)
        .filter((a) => a.customerId === customerId && campOk(g.campaigns[a.campaignId]))
        .map((a) => Object.assign(withCampaign(base(), g.campaigns[a.campaignId]), { assetGroup: a }));
    case "bidding_strategy":
      return Object.values(g.biddingStrategies)
        .filter((b) => b.customerId === customerId)
        .map((b) => Object.assign(base(), { bidStrategy: b }));
    case "asset":
      return Object.values(g.assets)
        .filter((a) => a.customerId === customerId)
        .map((a) => Object.assign(base(), { asset: a }));
    case "conversion_action":
      return Object.values(g.conversionActions)
        .filter((a) => a.customerId === customerId)
        .map((a) => Object.assign(base(), { conversionAction: a }));
    case "campaign_criterion":
      return Object.values(g.campaignCriteria)
        .filter((k) => k.customerId === customerId && campOk(g.campaigns[k.campaignId]))
        .map((k) => Object.assign(withCampaign(base(), g.campaigns[k.campaignId]), { campaignCriterion: k }));
    case "label":
      return Object.values(g.labels)
        .filter((l) => l.customerId === customerId)
        .map((l) => Object.assign(base(), { label: l }));
    case "change_event":
      return changeEventRows(state, customerId, q);
    case "geographic_view":
    case "user_location_view":
    case "landing_page_view":
      // Views only have rows where there is traffic: answer from reporting (all time).
      return metricRows(state, customerId, q, { from: null, to: null });
  }
  return [];
}

/** Most change_event rows one query may return (https://developers.google.com/google-ads/api/docs/change-event). */
export const CHANGE_EVENT_MAX_LIMIT = 10_000;
/** change_event only covers the past 30 days. */
export const CHANGE_EVENT_MAX_DAYS = 30;

/**
 * change_event: Change history rows. Like the real API, the query needs a change_date_time range with both ends
 * (ChangeEventError.CHANGE_DATE_RANGE_INFINITE), the start within the past 30 days (START_DATE_TOO_OLD), start before
 * end (CHANGE_DATE_RANGE_NEGATIVE) and a LIMIT of at most 10,000 (LIMIT_NOT_SPECIFIED / INVALID_LIMIT_CLAUSE).
 */
function changeEventRows(state: SimState, customerId: string, q: GaqlQuery): Row[] {
  const today = accountDate(state, customerId);
  const fail = (code: string, message: string) => {
    throw new GaqlError(code, message, null, "changeEventError");
  };
  let lo: string | null = null;
  let hi: string | null = null;
  const during: Array<{ from: string; to: string }> = [];
  const up = (v: string) => (lo = lo === null || v > lo ? v : lo);
  const down = (v: string) => (hi = hi === null || v < hi ? v : hi);
  for (const c of q.where) {
    if (c.field !== "change_event.change_date_time") continue;
    if (c.operator === "DURING" && c.value.kind === "literal") {
      const r = duringRange(c.value.value, today);
      during.push(r);
      up(r.from);
      down(`${r.to} 23:59:59.999999`);
    } else if (c.value.kind === "between") {
      up(String(scalarValue(c.value.from)));
      down(String(scalarValue(c.value.to)));
    } else if (c.value.kind === "string") {
      const v = String(scalarValue(c.value));
      if (c.operator === ">" || c.operator === ">=" || c.operator === "=") up(v);
      if (c.operator === "<" || c.operator === "<=" || c.operator === "=") down(v);
    }
  }
  if (lo === null || hi === null) fail("CHANGE_DATE_RANGE_INFINITE", "The change_event.change_date_time filter must have both a start and an end date.");
  if (lo! > hi!) fail("CHANGE_DATE_RANGE_NEGATIVE", "The change_event.change_date_time range must start before it ends.");
  if (lo!.slice(0, 10) < addDays(today, -CHANGE_EVENT_MAX_DAYS)) fail("START_DATE_TOO_OLD", `The requested start date is too old. Change history covers the past ${CHANGE_EVENT_MAX_DAYS} days.`);
  if (q.limit === null) fail("LIMIT_NOT_SPECIFIED", "The LIMIT is not specified. change_event queries need a LIMIT of at most 10,000.");
  if (q.limit! > CHANGE_EVENT_MAX_LIMIT) fail("INVALID_LIMIT_CLAUSE", `The LIMIT is too high. change_event queries can return at most ${CHANGE_EVENT_MAX_LIMIT.toLocaleString("en-US")} rows.`);
  const g = state.google;
  const rows: Row[] = [];
  for (const ev of g.changeHistory) {
    if (ev.customerId !== customerId) continue;
    const r: Row = Object.assign(baseRow(state, customerId), { changeEvent: ev });
    if (fieldDef("change_event.change_resource_type")!.get(r) === "UNKNOWN") continue; // not a change_event resource type
    const stamp = String(fieldDef("change_event.change_date_time")!.get(r));
    if (during.some((d) => stamp.slice(0, 10) < d.from || stamp.slice(0, 10) > d.to)) continue;
    if (ev.campaignId) withCampaign(r, g.campaigns[ev.campaignId]);
    if (ev.adGroupId) r.adGroup = g.adGroups[ev.adGroupId];
    rows.push(r);
  }
  return rows;
}

interface ReportRow {
  entity: Record<string, unknown>;
  segments: Record<string, string>;
  metrics: Metrics;
}

function reportRows(state: SimState, customerId: string, level: string, segments: string[], range: { from: string; to: string }): ReportRow[] {
  const out: ReportRow[] = [];
  for (let offset = 0; ; offset += 5000) {
    const r = engineQuery<{ rows: ReportRow[]; totalRows: number }>(state, "google.report", {
      customerId,
      level,
      dateRange: range,
      segments: segments.length ? segments : undefined,
      statusFilter: "ALL",
      includeZero: false,
      limit: 5000,
      offset,
    });
    out.push(...r.rows);
    if (r.rows.length < 5000 || out.length >= r.totalRows) break;
  }
  return out;
}

function firstStatDate(state: SimState, customerId: string): string {
  let min: string | null = null;
  for (const r of state.stats) if (r.accountId === customerId && (min === null || r.date < min)) min = r.date;
  return min ?? accountDate(state, customerId);
}

/** Coarser levels whose stored segments can be shared down to a level, nearest first. */
const PARENT_LEVELS: Record<string, string[]> = { keyword: ["adGroup", "campaign"], ad: ["adGroup", "campaign"], adGroup: ["campaign"], assetGroup: ["campaign"] };

function parentSplitRows(state: SimState, customerId: string, level: string, parent: string, stored: string[], wantDay: boolean, range: { from: string; to: string }): ReportRow[] {
  const dayPart = wantDay ? ["day"] : [];
  const parentOf = (rr: ReportRow) => String((parent === "adGroup" ? rr.entity.adGroupId : rr.entity.campaignId) ?? "");
  const pKey = (id: string, day: string | undefined) => `${id}|${day ?? ""}`;
  const totals = new Map<string, Metrics>();
  for (const rr of reportRows(state, customerId, parent, dayPart, range)) totals.set(pKey(String(rr.entity.id), rr.segments.day), rr.metrics);
  const parts = new Map<string, ReportRow[]>();
  const parentRows = stored.length > 1 ? combinedRows(state, customerId, parent, stored, wantDay, range) : reportRows(state, customerId, parent, [...dayPart, ...stored], range);
  for (const rr of parentRows) {
    const k = pKey(String(rr.entity.id), rr.segments.day);
    const list = parts.get(k);
    if (list) list.push(rr);
    else parts.set(k, [rr]);
  }
  if (!parts.size) return [];
  const out: ReportRow[] = [];
  for (const b of reportRows(state, customerId, level, dayPart, range)) {
    const k = pKey(parentOf(b), b.segments.day);
    const total = totals.get(k);
    for (const p of parts.get(k) ?? []) {
      const m: Metrics = {};
      for (const key of Object.keys(b.metrics)) {
        const t = total?.[key] ?? 0;
        m[key] = t > 0 ? (b.metrics[key] ?? 0) * ((p.metrics[key] ?? 0) / t) : 0;
      }
      const seg: Record<string, string> = { ...b.segments };
      for (const sg of stored) {
        seg[sg] = p.segments[sg] ?? "";
        for (const [k2, v] of Object.entries(p.segments)) if (k2.startsWith(sg)) seg[k2] = v;
      }
      out.push({ entity: b.entity, segments: seg, metrics: m });
    }
  }
  return out;
}

/** Key of an engine report row for joining per-segment reports: entity + day. */
const joinKey = (rr: ReportRow) => `${String(rr.entity.id)}|${String(rr.entity.campaignId ?? "")}|${rr.segments.day ?? ""}`;

/**
 * Engine reports split by one stored segment at a time. For queries that combine several (device x
 * network, hour x device, ...), each metric is split proportionally: joint = base x prod(share of
 * each segment value). Every single-segment total is preserved exactly; the cross cells are an
 * estimate (the sim doesn't store every combination, to keep workspaces small). See docs/compat.md.
 */
function combinedRows(state: SimState, customerId: string, level: string, stored: string[], wantDay: boolean, range: { from: string; to: string }): ReportRow[] {
  const dayPart = wantDay ? ["day"] : [];
  const base = new Map<string, ReportRow>();
  for (const rr of reportRows(state, customerId, level, dayPart, range)) base.set(joinKey(rr), rr);
  const splits = stored.map((seg) => {
    const by = new Map<string, ReportRow[]>();
    for (const rr of reportRows(state, customerId, level, [...dayPart, seg], range)) {
      const k = joinKey(rr);
      const list = by.get(k);
      if (list) list.push(rr);
      else by.set(k, [rr]);
    }
    return { seg, by };
  });
  const out: ReportRow[] = [];
  for (const [k, b] of base) {
    let cells: ReportRow[] = [{ entity: b.entity, segments: { ...b.segments }, metrics: { ...b.metrics } }];
    for (const { seg, by } of splits) {
      const parts = by.get(k) ?? [];
      const next: ReportRow[] = [];
      for (const cell of cells)
        for (const p of parts) {
          const m: Metrics = {};
          for (const key of Object.keys(cell.metrics)) {
            const total = b.metrics[key] ?? 0;
            const share = total > 0 ? (p.metrics[key] ?? 0) / total : 0;
            m[key] = (cell.metrics[key] ?? 0) * share;
          }
          next.push({ entity: cell.entity, segments: { ...cell.segments, ...p.segments, [seg]: p.segments[seg] ?? "" }, metrics: m });
        }
      cells = next;
    }
    out.push(...cells);
  }
  return out;
}

function metricRows(state: SimState, customerId: string, q: GaqlQuery, bounds: DateBounds): Row[] {
  const from = FROM_RESOURCES[q.from]!;
  const g = state.google;
  const today = accountDate(state, customerId);
  const range = { from: bounds.from ?? firstStatDate(state, customerId), to: bounds.to ?? today };
  if (range.from > range.to) return [];
  const wantDay = q.select.some((s) => ENGINE_SEGMENT[s] === "day");
  const engineSegs = [...new Set(q.select.map((s) => ENGINE_SEGMENT[s]).filter((x): x is string => !!x))];
  const stored = engineSegs.filter((x) => x !== "day");
  const includeDrafts = q.parameters.include_drafts === "true";
  const out: Row[] = [];
  const mk = (seg: Record<string, string>, m: Metrics): Row => ({ ...baseRow(state, customerId), seg, m });
  const direct = (level: string): ReportRow[] => (stored.length > 1 ? combinedRows(state, customerId, level, stored, wantDay, range) : reportRows(state, customerId, level, engineSegs, range));
  const levelRows = (level: string): ReportRow[] => {
    const rows = direct(level);
    if (rows.length || !stored.length || !PARENT_LEVELS[level]) return rows;
    // The engine stores device rows per ad group and hour rows per campaign (to keep workspaces small), so keyword x
    // device, ad x device or ad group x hour have no rows of their own: split the level's rows by its parent's segment
    // shares (an estimate, like combined segments; every per-entity total stays exact).
    for (const parent of PARENT_LEVELS[level]!) {
      const split = parentSplitRows(state, customerId, level, parent, stored, wantDay, range);
      if (split.length) return split;
    }
    return rows;
  };

  if (from.level === "searchTerm") {
    const days = wantDay ? dateRange(range.from, range.to) : [null];
    for (const day of days) {
      const res = engineQuery<{ rows: Array<{ searchTerm: string; matchType: string; source: string; addedExcluded: string; campaignId: string; adGroupId: string; criterionId: string; keyword: string; metrics: Metrics }> }>(state, "google.searchTerms", {
        customerId,
        dateRange: day ? { from: day, to: day } : range,
        includeOther: false,
        limit: 5000,
      });
      for (const t of res.rows) {
        const r = mk(day ? { day } : {}, t.metrics);
        withCampaign(r, g.campaigns[t.campaignId]);
        r.adGroup = g.adGroups[t.adGroupId];
        r.term = { searchTerm: t.searchTerm, matchType: t.matchType, source: t.source, addedExcluded: t.addedExcluded, criterionId: t.criterionId, keywordText: t.keyword };
        out.push(r);
      }
    }
    return out;
  }

  if (from.level === "budget" || from.level === "biddingStrategy") {
    // Budgets and portfolio strategies report the sum of the campaigns that use them.
    const rows = levelRows("campaign");
    const agg = new Map<string, Row>();
    for (const rr of rows) {
      const c = g.campaigns[String(rr.entity.id)];
      if (!c) continue;
      const owner = from.level === "budget" ? c.budgetId : c.bidding.portfolioId;
      if (!owner) continue;
      const key = `${owner}|${JSON.stringify(rr.segments)}`;
      let r = agg.get(key);
      if (!r) {
        r = mk({ ...rr.segments }, {});
        if (from.level === "budget") r.budget = g.budgets[owner];
        else r.bidStrategy = g.biddingStrategies[owner];
        agg.set(key, r);
      }
      for (const [k, v] of Object.entries(rr.metrics)) r.m![k] = (r.m![k] ?? 0) + v;
    }
    return [...agg.values()].filter((r) => r.budget || r.bidStrategy);
  }

  if (from.level === "conversionAction") {
    for (const rr of reportRows(state, customerId, "account", wantDay ? ["day", "conversionAction"] : ["conversionAction"], range)) {
      const a = g.conversionActions[rr.segments.conversionAction ?? ""];
      if (!a) continue;
      out.push(Object.assign(mk(rr.segments.day ? { day: rr.segments.day } : {}, rr.metrics), { conversionAction: a }));
    }
    return out;
  }

  if (from.level === "location") return locationRows(state, customerId, q, range, wantDay, stored, levelRows, mk);

  if (from.level === "landingPage") {
    const agg = new Map<string, Row>();
    for (const rr of levelRows("landingPage")) {
      const url = String(rr.entity.url ?? rr.entity.id ?? "");
      if (!url) continue;
      // The engine keys landing pages by URL and who picked it (advertiser vs. Final URL expansion).
      const key = `${url}|${JSON.stringify(rr.segments)}`;
      let r = agg.get(key);
      if (!r) agg.set(key, (r = Object.assign(mk({ ...rr.segments }, {}), { landingPage: { url } })));
      for (const [k, v] of Object.entries(rr.metrics)) r.m![k] = (r.m![k] ?? 0) + v;
    }
    return [...agg.values()];
  }

  const rows = levelRows(from.level!);
  for (const rr of rows) {
    const id = String(rr.entity.id);
    const r = mk(rr.segments, rr.metrics);
    switch (from.level) {
      case "account":
        break;
      case "campaign":
        if (!g.campaigns[id] || (!includeDrafts && g.campaigns[id]!.isDraft)) continue;
        withCampaign(r, g.campaigns[id]);
        break;
      case "adGroup": {
        const a = g.adGroups[id];
        if (!a) continue;
        withCampaign(r, g.campaigns[a.campaignId]);
        r.adGroup = a;
        break;
      }
      case "ad": {
        const a = g.ads[id];
        if (!a) continue;
        withCampaign(r, g.campaigns[a.campaignId]);
        r.adGroup = g.adGroups[a.adGroupId];
        r.ad = a;
        break;
      }
      case "keyword": {
        const k = g.adGroupCriteria[id];
        if (!k) continue;
        withCampaign(r, g.campaigns[k.campaignId]);
        r.adGroup = g.adGroups[k.adGroupId];
        r.criterion = k;
        break;
      }
      case "assetGroup": {
        const a = g.assetGroups[id];
        if (!a) continue;
        withCampaign(r, g.campaigns[a.campaignId]);
        r.assetGroup = a;
        break;
      }
    }
    out.push(r);
  }
  return out;
}

/**
 * geographic_view / user_location_view. Google aggregates these per country (and location type): "one row per
 * country", more rows only when other segments are selected. campaign and ad_group are segmenting resources there
 * (selecting their fields splits the rows), and geo_target_* segments split a country into the targeted locations.
 * The engine stores traffic per targeted location and campaign without other segments, so device, network and
 * conversion action splits apply each campaign's location shares to its (or its ad groups') segmented rows: an
 * estimate like other cross-segment cells, with every per-segment total exact.
 */
function locationRows(
  state: SimState,
  customerId: string,
  q: GaqlQuery,
  range: { from: string; to: string },
  wantDay: boolean,
  stored: string[],
  levelRows: (level: string) => ReportRow[],
  mk: (seg: Record<string, string>, m: Metrics) => Row,
): Row[] {
  const g = state.google;
  const includeDrafts = q.parameters.include_drafts === "true";
  const fields = [...q.select, ...q.where.map((c) => c.field), ...q.orderBy.map((o) => o.field)];
  const byAdGroup = fields.some((f) => resourceOf(f) === "ad_group");
  const byCampaign = byAdGroup || fields.some((f) => resourceOf(f) === "campaign");
  const byLocation = q.select.some((f) => f.startsWith("segments.geo_target_"));
  // Location shares per campaign and day: geo target -> location type -> metrics.
  type Part = { geoId: number; locationType: GeoInfo["locationType"]; metrics: Metrics };
  const parts = new Map<string, Part[]>();
  const totals = new Map<string, Metrics>();
  const days = wantDay ? dateRange(range.from, range.to) : [null];
  for (const day of days) {
    for (const rr of reportRows(state, customerId, "location", [], day ? { from: day, to: day } : range)) {
      const c = g.campaigns[String(rr.entity.campaignId ?? "")];
      if (!c || (!includeDrafts && c.isDraft)) continue;
      const key = `${c.id}|${day ?? ""}`;
      // "Presence or interest" campaigns also serve people searching for the location from elsewhere.
      const interest = c.geoTargetTypeSetting.positiveGeoTargetType === "PRESENCE_OR_INTEREST" ? 0.12 : 0;
      const split: Array<[GeoInfo["locationType"], number]> = interest ? [["LOCATION_OF_PRESENCE", 1 - interest], ["AREA_OF_INTEREST", interest]] : [["LOCATION_OF_PRESENCE", 1]];
      const list = parts.get(key) ?? [];
      const tot = totals.get(key) ?? {};
      for (const [k, v] of Object.entries(rr.metrics)) tot[k] = (tot[k] ?? 0) + v;
      for (const [locationType, share] of split) {
        // user_location_view reports where users physically were: presence traffic only, at full weight.
        if (q.from === "user_location_view" && locationType === "AREA_OF_INTEREST") continue;
        const f = q.from === "user_location_view" ? 1 : share;
        const m: Metrics = {};
        for (const [k, v] of Object.entries(rr.metrics)) m[k] = v * f;
        list.push({ geoId: Number(rr.entity.id), locationType, metrics: m });
      }
      parts.set(key, list);
      totals.set(key, tot);
    }
  }
  // Rows to spread over the locations: the location report itself, or segmented campaign / ad group rows.
  const sources: Array<{ campaignId: string; adGroupId?: string; segments: Record<string, string>; metrics: Metrics | null }> = [];
  if (!stored.length && !byAdGroup) {
    for (const key of parts.keys()) {
      const [campaignId, day] = key.split("|");
      sources.push({ campaignId: campaignId!, segments: day ? { day } : {}, metrics: null });
    }
  } else {
    for (const rr of levelRows(byAdGroup ? "adGroup" : "campaign")) {
      const campaignId = String(byAdGroup ? rr.entity.campaignId : rr.entity.id);
      sources.push({ campaignId, adGroupId: byAdGroup ? String(rr.entity.id) : undefined, segments: rr.segments, metrics: rr.metrics });
    }
  }
  const agg = new Map<string, Row>();
  for (const src of sources) {
    const c = g.campaigns[src.campaignId];
    if (!c || (!includeDrafts && c.isDraft)) continue;
    const key = `${src.campaignId}|${src.segments.day ?? ""}`;
    const tot = totals.get(key);
    for (const p of parts.get(key) ?? []) {
      let m: Metrics;
      if (!src.metrics) m = p.metrics;
      else {
        m = {};
        for (const [k, v] of Object.entries(src.metrics)) {
          const t = tot?.[k] ?? 0;
          m[k] = t > 0 ? v * ((p.metrics[k] ?? 0) / t) : 0;
        }
      }
      const countryId = countryOf(p.geoId);
      const geoId = byLocation ? p.geoId : countryId;
      const rowKey = [geoId, p.locationType, byCampaign ? c.id : "", byAdGroup ? src.adGroupId : "", JSON.stringify(src.segments)].join("|");
      let r = agg.get(rowKey);
      if (!r) {
        r = mk({ ...src.segments }, {});
        if (byCampaign) withCampaign(r, c);
        if (byAdGroup && src.adGroupId) r.adGroup = g.adGroups[src.adGroupId];
        r.geo = { geoId, countryId, locationType: p.locationType };
        agg.set(rowKey, r);
      }
      for (const [k, v] of Object.entries(m)) r.m![k] = (r.m![k] ?? 0) + v;
    }
  }
  return [...agg.values()];
}

const isZero = (m: Metrics | null) =>
  !m || ["impressions", "clicks", "spend", "conversions", "all_conversions", "conversion_value", "interactions", "video_views"].every((k) => !m[k]);

// ---------------------------------------------------------------------------------------------
// WHERE evaluation
// ---------------------------------------------------------------------------------------------

function cmpValue(d: FieldDef, raw: unknown): string | number | boolean | null {
  if (raw === undefined || raw === null) return null;
  if (d.type === "INT64" || d.type === "INT32" || d.type === "DOUBLE") return Number(raw);
  if (d.type === "BOOLEAN") return Boolean(raw);
  return String(raw);
}

function scalarFor(d: FieldDef, s: GaqlScalar): string | number | boolean {
  const v = scalarValue(s);
  if (d.type === "BOOLEAN") return String(v).toUpperCase() === "TRUE";
  if (d.type === "INT64" || d.type === "INT32" || d.type === "DOUBLE") {
    const x = Number(v);
    if (Number.isNaN(x)) throw new GaqlError("BAD_NUMBER", `Error in query: '${v}' is not a number for ${d.name}.`);
    return x;
  }
  return String(v);
}

function matches(r: Row, c: GaqlCondition, d: FieldDef, regexCache: Map<string, RegExp>): boolean {
  const raw = d.get(r);
  if (c.operator === "IS NULL") return raw === undefined || raw === null || raw === "" || (Array.isArray(raw) && raw.length === 0);
  if (c.operator === "IS NOT NULL") return !(raw === undefined || raw === null || raw === "" || (Array.isArray(raw) && raw.length === 0));
  if (d.repeated) {
    const have = new Set((Array.isArray(raw) ? raw : []).map((x) => String(x)));
    const want = (c.value as { items: GaqlScalar[] }).items.map((s) => String(scalarValue(s)));
    if (c.operator === "CONTAINS ANY") return want.some((w) => have.has(w));
    if (c.operator === "CONTAINS ALL") return want.every((w) => have.has(w));
    if (c.operator === "CONTAINS NONE") return !want.some((w) => have.has(w));
    return false;
  }
  if (CORE_DATE_SEGMENTS.has(c.field) && c.operator === "DURING") return true; // applied as the report range
  if (c.field === "change_event.change_date_time" && c.operator === "DURING") return true; // applied in changeEventRows
  const v = cmpValue(d, raw);
  switch (c.operator) {
    case "=":
      return v === scalarFor(d, c.value as GaqlScalar);
    case "!=":
      return v !== scalarFor(d, c.value as GaqlScalar);
    case ">":
      return v !== null && v > scalarFor(d, c.value as GaqlScalar);
    case ">=":
      return v !== null && v >= scalarFor(d, c.value as GaqlScalar);
    case "<":
      return v !== null && v < scalarFor(d, c.value as GaqlScalar);
    case "<=":
      return v !== null && v <= scalarFor(d, c.value as GaqlScalar);
    case "IN":
      return (c.value as { items: GaqlScalar[] }).items.some((s) => scalarFor(d, s) === v);
    case "NOT IN":
      return !(c.value as { items: GaqlScalar[] }).items.some((s) => scalarFor(d, s) === v);
    case "BETWEEN": {
      const b = c.value as { from: GaqlScalar; to: GaqlScalar };
      return v !== null && v >= scalarFor(d, b.from) && v <= scalarFor(d, b.to);
    }
    case "LIKE":
    case "NOT LIKE": {
      const pat = String(scalarValue(c.value as GaqlScalar));
      let re = regexCache.get(`L${pat}`);
      if (!re) regexCache.set(`L${pat}`, (re = likeToRegExp(pat)));
      const ok = v !== null && re.test(String(v));
      return c.operator === "LIKE" ? ok : !ok;
    }
    case "REGEXP_MATCH":
    case "NOT REGEXP_MATCH": {
      const pat = String(scalarValue(c.value as GaqlScalar));
      let re = regexCache.get(`R${pat}`);
      if (!re) {
        try {
          // RE2 full-match semantics.
          re = new RegExp(`^(?:${pat})$`, "s");
        } catch {
          throw new GaqlError("BAD_VALUE", `Error in query: invalid regular expression '${pat}'.`);
        }
        regexCache.set(`R${pat}`, re);
      }
      const ok = v !== null && re.test(String(v));
      return c.operator === "REGEXP_MATCH" ? ok : !ok;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------------------------

function jsonValue(d: FieldDef, v: unknown): unknown {
  if (v === undefined || v === null) return undefined;
  if (d.repeated) {
    const arr = Array.isArray(v) ? v : [v];
    return arr.map((x) => jsonScalar(d, x));
  }
  return jsonScalar(d, v);
}

function jsonScalar(d: FieldDef, v: unknown): unknown {
  switch (d.type) {
    case "INT64":
      return String(typeof v === "number" ? Math.round(v) : v);
    case "INT32":
      return Math.round(Number(v));
    case "DOUBLE":
      return Number(v);
    case "BOOLEAN":
      return Boolean(v);
    default:
      return v;
  }
}

function setPath(obj: Record<string, unknown>, path: string[], value: unknown) {
  let cur = obj;
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i]!;
    if (typeof cur[k] !== "object" || cur[k] === null) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[path.at(-1)!] = value;
}

function project(r: Row, q: GaqlQuery, resources: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (q.parameters.omit_unselected_resource_names !== "true") {
    for (const res of resources) {
      const d = RESOURCE_FIELDS[res]?.get(`${res}.resource_name`);
      const v = d?.get(r);
      if (v !== undefined) setPath(out, [camel(res), "resourceName"], v);
    }
  }
  for (const field of q.select) {
    const d = fieldDef(field)!;
    const v = jsonValue(d, d.get(r));
    if (v === undefined) {
      // Keep the parent object present (the API always returns the resource message for selected fields).
      const res = resourceOf(field);
      if (res !== "metrics" && res !== "segments" && out[camel(res)] === undefined) out[camel(res)] = {};
      continue;
    }
    setPath(out, field.split(".").map(camel), v);
  }
  return out;
}

function sortValue(d: FieldDef, r: Row): string | number | boolean | null {
  return cmpValue(d, d.get(r));
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

/** Views that only have rows where there was traffic (they always read reporting). */
const VIEW_RESOURCES = new Set(["search_term_view", "geographic_view", "user_location_view", "landing_page_view"]);

export interface RunGaqlOptions {
  summaryRowSetting?: SummaryRowSetting;
}

/** Parse, validate and run a GAQL query for one customer ("123-456-7890"). Throws GaqlError. */
export function runGaql(state: SimState, customerId: string, queryText: string, opts: RunGaqlOptions = {}): GaqlResult {
  const q = parseGaql(queryText);
  validate(q);
  // DURING presets (TODAY, YESTERDAY, LAST_7_DAYS...) are relative to the account time zone.
  const today = accountDate(state, customerId);
  const bounds = dateBounds(q, today);
  const usesMetrics = q.select.some((s) => s.startsWith("metrics.")) || q.where.some((c) => c.field.startsWith("metrics."));
  const usesSegments = q.select.some((s) => s.startsWith("segments."));
  const reporting = usesMetrics || usesSegments || VIEW_RESOURCES.has(q.from);
  let rows = reporting ? metricRows(state, customerId, q, bounds) : entityRows(state, customerId, q);
  if (reporting && usesMetrics) rows = rows.filter((r) => !isZero(r.m));

  const cache = new Map<string, RegExp>();
  const hasDay = q.select.some((s) => ENGINE_SEGMENT[s] === "day");
  for (const c of q.where) {
    const d = fieldDef(c.field)!;
    if (CORE_DATE_SEGMENTS.has(c.field) && (!reporting || !hasDay)) continue; // applied as the report date range
    rows = rows.filter((r) => matches(r, c, d, cache));
  }
  if (q.orderBy.length) {
    const defs = q.orderBy.map((o) => ({ d: fieldDef(o.field)!, dir: o.direction === "DESC" ? -1 : 1 }));
    rows = rows
      .map((r) => ({ r, keys: defs.map((x) => sortValue(x.d, r)) }))
      .sort((a, b) => {
        for (let i = 0; i < defs.length; i++) {
          const x = a.keys[i]!;
          const y = b.keys[i]!;
          if (x === y) continue;
          if (x === null) return 1;
          if (y === null) return -1;
          return (x < y ? -1 : 1) * defs[i]!.dir;
        }
        return 0;
      })
      .map((x) => x.r);
  }
  const total = rows.length;

  let summaryRow: Record<string, unknown> | null = null;
  const setting = opts.summaryRowSetting ?? "NO_SUMMARY_ROW";
  if (setting !== "NO_SUMMARY_ROW" && usesMetrics) {
    const sum: Metrics = {};
    for (const r of rows) for (const [k, v] of Object.entries(r.m ?? {})) sum[k] = (sum[k] ?? 0) + v;
    const sr: Row = { ...baseRow(state, customerId), m: sum };
    summaryRow = {};
    for (const field of q.select.filter((s) => s.startsWith("metrics."))) {
      const d = fieldDef(field)!;
      const v = jsonValue(d, d.get(sr));
      if (v !== undefined) setPath(summaryRow, field.split(".").map(camel), v);
    }
  }
  if (q.limit !== null) rows = rows.slice(0, q.limit);
  const resources = [...new Set(q.select.map(resourceOf).filter((r) => r !== "metrics" && r !== "segments"))];
  const results = setting === "SUMMARY_ROW_ONLY" ? [] : rows.map((r) => project(r, q, resources));
  return { query: q, results, fieldMask: q.select.map(camelPath).join(","), totalResultsCount: total, summaryRow };
}
