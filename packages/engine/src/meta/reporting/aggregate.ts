// OWNER: meta delivery team. Small aggregation helper over visible stats (rules, experiments,
// recommendations, overview cards).

import type { SimState, StatRow } from "../../core/types.ts";
import { type ISODate } from "../../core/time.ts";
import { addDays } from "../delivery/util.ts";
import type { MetaLevel } from "../types.ts";
import { statsIndex } from "../delivery/cache.ts";
import { Acc, type AttributionChoice } from "./columns.ts";
import { visibleMetrics } from "./visible.ts";
import { poolOf } from "./insights.ts";

export interface EntityFilter {
  accountId: string;
  level?: MetaLevel | "account";
  /** Entity ids at `level` (any of campaign/ad set/ad ids when level is omitted). */
  ids?: string[];
  since: ISODate;
  until: ISODate;
  choice?: AttributionChoice;
}

function rowsFor(state: SimState, f: EntityFilter): StatRow[] {
  const idx = statsIndex(state);
  if (!f.ids || !f.level || f.level === "account") {
    const ids = f.ids ? new Set(f.ids) : null;
    return (idx.byAccount.get(f.accountId) ?? []).filter(
      (r) => r.date >= f.since && r.date <= f.until && (!ids || ids.has(r.campaignId) || ids.has(r.groupId ?? "") || ids.has(r.adId ?? "")),
    );
  }
  const ids = new Set(f.ids);
  const adIds = f.level === "ad" ? f.ids : Object.values(state.meta.ads).filter((a) => (f.level === "campaign" ? ids.has(a.campaignId) : ids.has(a.adSetId))).map((a) => a.id);
  const out: StatRow[] = [];
  for (let d = f.since, i = 0; d <= f.until && i < 1200; d = addDays(d, 1), i++) {
    for (const id of adIds) {
      const r = idx.byAdDate.get(`${id}|${d}`);
      if (r && r.accountId === f.accountId) out.push(r);
    }
  }
  return out;
}

/** Accumulate visible metrics for entities over a date range. */
export function aggregate(state: SimState, f: EntityFilter): Acc {
  const acc = new Acc();
  for (const row of rowsFor(state, f)) {
    const adSet = row.groupId ? state.meta.adSets[row.groupId] : undefined;
    acc.add(state, visibleMetrics(state, row), adSet, f.choice ?? {}, poolOf(state, adSet), row.date);
  }
  return acc;
}
