// OWNER: meta delivery team. What reporting can see right now: stored rows hold eventual conversion
// totals by impression date; this reveals them with the conversion lag + processing delay
// (delivery/attribution.ts) and applies chaos reporting_delay incidents (rows written during an
// incident carry a later availableAt; their most recent hours aren't visible yet).

import type { Metrics, SimState, StatRow } from "../../core/types.ts";
import type { FullBrand } from "../../market/types.ts";
import { META_ATTRIBUTION_WINDOWS, type MetaAttributionWindow } from "../spec/attribution.ts";
import { deliveryHourWeights, rowVisibleShare } from "../delivery/attribution.ts";
import { brandForAccount, memo } from "../delivery/cache.ts";
import { isMoneyKey, r2 } from "../delivery/util.ts";
import { accountMidnight, accountZone } from "../../core/clock.ts";

const WINDOWS = new Set<string>(META_ATTRIBUTION_WINDOWS);

/** Split "purchases@7d_click" into ["purchases", "7d_click"]. */
export function splitKey(key: string): [string, MetaAttributionWindow | null] {
  const i = key.indexOf("@");
  if (i < 0) return [key, null];
  const w = key.slice(i + 1);
  return [key.slice(0, i), WINDOWS.has(w) ? (w as MetaAttributionWindow) : null];
}

function windowShare(state: SimState, brand: FullBrand, w: MetaAttributionWindow, date: string, tz: string): number {
  return memo(state, `vis|${brand.id}|${w}|${date}|${tz}|${state.now}`, () => rowVisibleShare(brand, w, date, state.now, tz));
}

/** Share of a row's day already visible given a reporting_delay availableAt in the future. */
function delayedShare(state: SimState, brand: FullBrand, row: StatRow): number {
  if (!row.availableAt || row.availableAt <= state.now) return 1;
  const extraMs = Date.parse(row.availableAt) - Date.parse(state.now);
  const cutoff = Date.parse(state.now) - extraMs;
  const dayStart = Date.parse(accountMidnight(state, row.accountId, row.date));
  const w = deliveryHourWeights(brand);
  let seen = 0;
  let all = 0;
  for (let h = 0; h < 24; h++) {
    const end = dayStart + (h + 1) * 3_600_000;
    if (end > Date.parse(state.now)) break;
    all += w[h]!;
    if (end <= cutoff) seen += w[h]!;
  }
  return all > 0 ? seen / all : 0;
}

export interface VisibleOptions {
  /** Ignore conversion lag and processing delays (settings.reportingDelay false does the same). */
  final?: boolean;
}

/** Metrics of a stored row as Ads Manager would show them at state.now. */
export function visibleMetrics(state: SimState, row: StatRow, opts: VisibleOptions = {}): Metrics {
  const brand = brandForAccount(state, row.accountId);
  if (opts.final || !state.settings.reportingDelay || !brand) return withDerived(row.metrics);
  const delayed = delayedShare(state, brand, row);
  const out: Metrics = {};
  // Count share per (metric, window) so value metrics use the same reveal as their counts.
  for (const [k, v] of Object.entries(row.metrics)) {
    const [, w] = splitKey(k);
    let x = v * delayed;
    if (w) x *= windowShare(state, brand, w, row.date, accountZone(state, row.accountId));
    out[k] = isMoneyKey(k) ? r2(x) : k.includes("@") || delayed < 1 ? Math.floor(x + 1e-9) : x;
  }
  // Click windows are nested: never show 1-day click above 7-day click, or 7-day above 28-day.
  for (const k of Object.keys(out)) {
    if (!k.endsWith("@1d_click")) continue;
    const base = k.slice(0, -"@1d_click".length);
    const c7 = out[`${base}@7d_click`];
    const c28 = out[`${base}@28d_click`];
    if (c7 !== undefined && out[k]! > c7) out[`${base}@7d_click`] = out[k]!;
    if (c28 !== undefined && (out[`${base}@7d_click`] ?? 0) > c28) out[`${base}@28d_click`] = out[`${base}@7d_click`]!;
  }
  return withDerived(out);
}

/** Fill metrics the stored rows leave implicit to stay small: 28-day click equals 7-day click unless
 * stored; unique link clicks and outbound clicks derive from link clicks. */
export function withDerived(m: Metrics): Metrics {
  let out: Metrics | null = null;
  const set = (k: string, v: number) => {
    out ??= { ...m };
    out[k] = v;
  };
  for (const k of Object.keys(m)) {
    if (!k.endsWith("@7d_click")) continue;
    const k28 = k.slice(0, -"7d_click".length) + "28d_click";
    if (m[k28] === undefined) set(k28, m[k]!);
  }
  if (m.link_clicks && m.unique_link_clicks === undefined) set("unique_link_clicks", Math.max(1, Math.round(m.link_clicks * 0.93)));
  return out ?? m;
}
