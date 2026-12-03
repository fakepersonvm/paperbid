// Shared reporting helpers over SimState.stats.

import type { Metrics, Platform, SimState, StatRow } from "./types.ts";
import type { ISODate } from "./time.ts";

export function addStat(draft: SimState, row: StatRow) {
  draft.stats.push(row);
}

/** Add metric values into a metrics bag. */
export function addMetrics(into: Metrics, from: Metrics): Metrics {
  for (const [k, v] of Object.entries(from)) into[k] = (into[k] ?? 0) + v;
  return into;
}

export interface StatFilter {
  platform?: Platform;
  accountId?: string;
  campaignId?: string;
  groupId?: string;
  adId?: string;
  from?: ISODate;
  to?: ISODate;
  /** Only rows with no segment (totals) when true (default). Set false to include segmented rows. */
  totalsOnly?: boolean;
  /** Apply reporting delay: hide rows whose availableAt is after state.now. Default true. */
  respectDelay?: boolean;
}

export function filterStats(state: SimState, f: StatFilter): StatRow[] {
  const totalsOnly = f.totalsOnly ?? true;
  const respectDelay = (f.respectDelay ?? true) && state.settings.reportingDelay;
  return state.stats.filter(
    (r) =>
      (!f.platform || r.platform === f.platform) &&
      (!f.accountId || r.accountId === f.accountId) &&
      (!f.campaignId || r.campaignId === f.campaignId) &&
      (!f.groupId || r.groupId === f.groupId) &&
      (!f.adId || r.adId === f.adId) &&
      (!f.from || r.date >= f.from) &&
      (!f.to || r.date <= f.to) &&
      (!totalsOnly || !r.segment) &&
      (!respectDelay || !r.availableAt || r.availableAt <= state.now),
  );
}

export function sumStats(rows: StatRow[]): Metrics {
  const m: Metrics = {};
  for (const r of rows) addMetrics(m, r.metrics);
  return m;
}

/** Common derived metrics. Safe against divide-by-zero (returns null). */
export function derive(m: Metrics) {
  const div = (a: number | undefined, b: number | undefined) => (a !== undefined && b ? a / b : null);
  return {
    ctr: div(m.clicks, m.impressions),
    cpc: div(m.spend, m.clicks),
    cpm: m.impressions ? ((m.spend ?? 0) / m.impressions) * 1000 : null,
    cpa: div(m.spend, m.conversions),
    roas: div(m.conversion_value, m.spend),
    cvr: div(m.conversions, m.clicks),
    frequency: div(m.impressions, m.reach),
  };
}
