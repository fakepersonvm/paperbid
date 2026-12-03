// OWNER: google-delivery. StatRow writing for platform "google" (see google/types.ts GoogleStatGrain and
// docs/platforms/google.md "StatRow conventions").
//
// Performance grains (base, keyword, segments, product, channel) are accumulated in the campaign runtime and written
// every FRESHNESS.batchHours as batch rows (keys.batch) that become visible statsDelayHours after the batch ends. The
// next day the batch rows of a day are compacted into one row per entity / segment. Daily grains (search terms,
// auction insights, landing pages, placements, assets) are written once per day and become visible the next morning
// (search terms) or ~2 days later (auction insights), matching Google's data freshness.

import { addHours, startOfDay, addDays, type ISODate, type ISODateTime } from "../../core/time.ts";
import type { Metrics, SimState, StatRow } from "../../core/types.ts";
import { reportingExtraDelayHours } from "../../chaos/index.ts";
import { CONVERSION_LAG } from "../spec/conversions.ts";
import { FRESHNESS, RETENTION } from "./constants.ts";
import { addInto, compactMetrics, type CampaignRt } from "./util.ts";
import { SUBSET_CONV, SUBSET_CORE, SUBSET_KEYWORD, toMetrics } from "./vec.ts";

export function accAdd(bag: Record<string, Metrics>, key: string, m: Metrics, scale = 1): void {
  const cur = bag[key];
  if (cur) addInto(cur, m, scale);
  else bag[key] = addInto({}, m, scale);
}

function pushRow(draft: SimState, row: StatRow) {
  if (Object.keys(row.metrics).length === 0) return;
  draft.stats.push(row);
}

/**
 * Write a campaign's batch accumulators as StatRows. Accumulator key formats:
 *   base|g|ad   dev|g|DEVICE   net|NETWORK   hr|H   ca|actionId   kw|g|criterionId   ch|g|CHANNEL
 *   pr|g|merchantId|offerId   fmt|FORMAT   cat|CATEGORY
 */
export function flushBatch(draft: SimState, accountId: string, campaignId: string, rt: CampaignRt, date: ISODate, batch: number, batchEnd: ISODateTime): void {
  if (!Object.keys(rt.acc).length) return;
  const extra = reportingExtraDelayHours(draft, "google");
  const availableAt = addHours(batchEnd, CONVERSION_LAG.statsDelayHours + extra);
  const b = String(batch);
  for (const key of Object.keys(rt.acc).sort()) {
    const parts = key.split("|");
    const kind = parts[0];
    const subset = kind === "base" ? undefined : kind === "kw" ? SUBSET_KEYWORD : kind === "ca" ? SUBSET_CONV : kind === "pr" ? SUBSET_KEYWORD : SUBSET_CORE;
    const metrics = compactMetrics(toMetrics(rt.acc[key]!, subset));
    const row: StatRow = { date, platform: "google", accountId, campaignId, metrics, availableAt };
    switch (kind) {
      case "base":
        row.groupId = parts[1] || undefined;
        if (parts[2]) row.adId = parts[2];
        row.keys = { grain: "base", batch: b };
        break;
      case "dev":
        row.groupId = parts[1] || undefined;
        row.keys = { grain: "base", batch: b };
        row.segment = { device: parts[2]! };
        break;
      case "net":
        row.keys = { grain: "base", batch: b };
        row.segment = { network: parts[1]! };
        break;
      case "hr":
        row.keys = { grain: "base", batch: b };
        row.segment = { hour: parts[1]! };
        break;
      case "fmt":
        row.keys = { grain: "base", batch: b };
        row.segment = { adFormat: parts[1]! };
        break;
      case "ca": {
        const action = draft.google.conversionActions[parts[1]!];
        if (action && (metrics.all_conversions ?? 0) > 0) action.lastConversionAt = batchEnd;
        row.keys = { grain: "base", batch: b };
        row.segment = { conversionActionId: parts[1]! };
        break;
      }
      case "ct":
        row.keys = { grain: "base", batch: b };
        row.segment = { customerType: parts[1]! };
        break;
      case "kw":
        row.groupId = parts[1] || undefined;
        row.keys = { grain: "keyword", criterionId: parts[2]!, batch: b };
        break;
      case "ch":
        row.groupId = parts[1] || undefined;
        row.keys = { grain: "channel", batch: b };
        row.segment = { network: parts[2]! };
        break;
      case "pr":
        row.groupId = parts[1] || undefined;
        row.keys = { grain: "product", merchantId: parts[2]!, offerId: parts[3]!, batch: b };
        break;
      default:
        continue;
    }
    pushRow(draft, row);
  }
  rt.acc = {};
}

/** Visibility of daily reports: next morning (search terms etc.) or ~2 days (auction insights / impression share). */
export function dailyReportAvailableAt(draft: SimState, date: ISODate, kind: "daily" | "auction"): ISODateTime {
  const extra = reportingExtraDelayHours(draft, "google");
  if (kind === "auction") return addHours(startOfDay(addDays(date, FRESHNESS.impressionShareReadyDays)), FRESHNESS.impressionShareReadyHour + extra);
  return addHours(startOfDay(addDays(date, 1)), FRESHNESS.dailyReportReadyHour + extra);
}

export function writeDailyRow(draft: SimState, row: Omit<StatRow, "platform">): void {
  pushRow(draft, { ...row, platform: "google", metrics: row.metrics });
}

function mergeKey(r: StatRow): string {
  const keys = r.keys ? Object.keys(r.keys).filter((k) => k !== "batch" && k !== "through").sort().map((k) => `${k}=${r.keys![k]}`).join(",") : "";
  const seg = r.segment ? Object.keys(r.segment).sort().map((k) => `${k}=${r.segment![k]}`).join(",") : "";
  return `${r.accountId}|${r.campaignId}|${r.groupId ?? ""}|${r.adId ?? ""}|${keys}|${seg}`;
}

/**
 * Merge the batch rows of a finished day into one row per entity/segment (in place, keeping array identity) and
 * prune old detail grains. Runs once a day.
 */
export function compactAndPrune(draft: SimState, date: ISODate, only?: ReadonlyMap<string, ISODate>): void {
  // `only`: account id -> that account's finished local day (each account compacts at its own midnight,
  // core/clock.ts). Without it every Google account uses `date`.
  const stats = draft.stats;
  interface Pass { date: ISODate; full: boolean; hourCut: ISODate; detailCut: ISODate; monthCut: ISODate; deviceCut: ISODate; aiCut: ISODate }
  const passes = new Map<string, Pass | null>();
  const passFor = (accountId: string): Pass | null => {
    let p = passes.get(accountId);
    if (p === undefined) {
      const d = only ? only.get(accountId) : date;
      p = d
        ? {
            date: d,
            full: new Date(d + "T00:00:00Z").getUTCDay() === 6, // weekly full pass (prune + drop stale availableAt)
            hourCut: addDays(d, -RETENTION.hourSegmentDays),
            detailCut: addDays(d, -RETENTION.detailGrainDays),
            monthCut: addDays(d, -RETENTION.weeklyRollupDays),
            deviceCut: addDays(d, -RETENTION.deviceSegmentDays),
            aiCut: addDays(d, -RETENTION.auctionInsightDays),
          }
        : null;
      passes.set(accountId, p);
    }
    return p;
  };
  const dates = only ? [...only.values()] : [date];
  const minDate = dates.reduce((a, b) => (b < a ? b : a), dates[0] ?? date);
  const anyFull = dates.some((d) => new Date(d + "T00:00:00Z").getUTCDay() === 6);
  // Batch rows only exist for recent dates: find the tail that can contain them.
  let start = 0;
  if (!anyFull) {
    let older = 0;
    start = stats.length;
    for (let i = stats.length - 1; i >= 0; i--) {
      if (stats[i]!.date < minDate) {
        if (++older > 400) break;
      } else older = 0;
      start = i;
    }
  }
  const merged = new Map<string, StatRow>();
  const rollups = new Map<string, StatRow>();
  const now = draft.now;
  let w = start;
  for (let i = start; i < stats.length; i++) {
    const r = stats[i]!;
    const pass = r.platform === "google" ? passFor(r.accountId) : null;
    if (pass) {
      const { full, hourCut, detailCut, monthCut, deviceCut, aiCut } = pass;
      if (full) {
        const grain = r.keys?.grain ?? "base";
        if (grain === "auctionInsight" && r.date < aiCut) continue;
        // Rows already visible don't need availableAt any more (smaller state).
        if (r.availableAt && r.availableAt <= now && r.keys?.batch === undefined) delete r.availableAt;
        const hourly = r.segment?.hour !== undefined;
        const cut = hourly ? hourCut : grain === "base" && r.segment?.device !== undefined ? deviceCut : ROLLUP_GRAINS.has(grain) ? detailCut : null;
        if (cut && r.keys?.batch === undefined && r.keys?.rollup === undefined && r.date < cut && !r.availableAt) {
          // Hour-of-day rows roll up by month (24 rows per campaign-month), other detail grains by week.
          const ws = hourly ? r.date.slice(0, 8) + "01" : weekStart(r.date);
          const end = hourly ? addDays(addDays(ws, 32).slice(0, 8) + "01", -1) : addDays(ws, 6);
          // A bucket only covers days already rolled up (the rest of it is still daily rows): never spread past the cut.
          const through = end < cut ? end : addDays(cut, -1);
          const k = `${mergeKey(r)}|${ws}`;
          const into = rollups.get(k);
          if (into) {
            addInto(into.metrics, r.metrics);
            // The bucket starts at its first day with data (a campaign that started mid-week isn't spread backwards).
            if (r.date < into.date) into.date = r.date;
            continue;
          }
          r.keys = { ...(r.keys ?? {}), rollup: hourly ? "month" : "week", through };
          rollups.set(k, r);
        } else if (r.keys?.rollup === "week" && ROLLUP_GRAINS.has(grain) && (r.keys.through ?? r.date) < monthCut) {
          // Old weekly rollups fold into one row per month (bounded state for large accounts).
          const k = `${mergeKey(r)}|M|${r.date.slice(0, 7)}`;
          const into = rollups.get(k);
          if (into) {
            addInto(into.metrics, r.metrics);
            if (r.date < into.date) into.date = r.date;
            if ((r.keys.through ?? "") > (into.keys!.through ?? "")) into.keys!.through = r.keys.through;
            continue;
          }
          r.keys = { ...r.keys, rollup: "month" };
          rollups.set(k, r);
        }
      }
      if (r.keys?.batch !== undefined && r.date <= pass.date) {
        const k = mergeKey(r);
        const into = merged.get(k);
        if (into) {
          addInto(into.metrics, r.metrics);
          if ((r.availableAt ?? "") > (into.availableAt ?? "")) into.availableAt = r.availableAt;
          continue;
        }
        const keys = { ...r.keys };
        delete keys.batch;
        r.keys = keys;
        merged.set(k, r);
      }
    }
    stats[w++] = r;
  }
  stats.length = w;
  for (const r of merged.values()) r.metrics = compactMetrics(r.metrics);
  for (const r of rollups.values()) r.metrics = compactMetrics(r.metrics);
  // A week that was rolled up across two passes (rows older than the cut arrive a week apart) merges here.
  if (rollups.size && anyFull) mergeRollups(stats);
}

/** Grains that keep daily rows for RETENTION.detailGrainDays, then weekly rollups (rollup keys are excluded from
 * mergeKey via the bucket date, so a week rolled up across two passes merges in mergeRollups). */
const ROLLUP_GRAINS = new Set(["searchTerm", "placement", "landingPage", "asset", "keyword", "product", "channel"]);

/** Monday of the week containing `date` (rollup buckets). */
export function weekStart(date: ISODate): ISODate {
  const dow = new Date(date + "T00:00:00Z").getUTCDay();
  return addDays(date, -((dow + 6) % 7));
}

function mergeRollups(stats: StatRow[]) {
  const seen = new Map<string, StatRow>();
  let w = 0;
  for (let i = 0; i < stats.length; i++) {
    const r = stats[i]!;
    if (r.platform === "google" && r.keys?.rollup) {
      const k = `${mergeKey(r)}|${r.keys.rollup === "month" ? r.date.slice(0, 7) : weekStart(r.date)}`;
      const into = seen.get(k);
      if (into) {
        addInto(into.metrics, r.metrics);
        into.metrics = compactMetrics(into.metrics);
        if ((r.keys.through ?? "") > (into.keys!.through ?? "")) into.keys!.through = r.keys.through;
        if (r.date < into.date) into.date = r.date;
        continue;
      }
      seen.set(k, r);
    }
    stats[w++] = r;
  }
  stats.length = w;
}

/**
 * Expand weekly rollup rows (keys.rollup = "week") that overlap [from, to] into per-day rows, spreading each metric
 * evenly over the 7 days (whole numbers stay whole: the remainder goes to the first days; money/conversions keep
 * cents and the last day absorbs rounding). Daily rows pass through untouched. Any reader that sums Google rows over
 * a date range should go through this (selectRows does).
 */
export function expandRollups(rows: StatRow[], from: ISODate, to: ISODate): StatRow[] {
  if (!rows.some((r) => r.keys?.rollup)) return rows;
  const out: StatRow[] = [];
  for (const r of rows) {
    const through = r.keys?.rollup ? r.keys.through : undefined;
    if (!through) {
      out.push(r);
      continue;
    }
    const days: ISODate[] = [];
    for (let d = r.date; d <= through; d = addDays(d, 1)) days.push(d);
    const n = days.length;
    const split: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(r.metrics)) split[k] = splitEven(v, n, Number.isInteger(v));
    const { rollup: _r, through: _t, ...keys } = r.keys!;
    void _r;
    void _t;
    days.forEach((d, i) => {
      if (d < from || d > to) return;
      const metrics: Metrics = {};
      for (const k in split) if (split[k]![i]) metrics[k] = split[k]![i]!;
      out.push({ ...r, date: d, keys, metrics });
    });
  }
  return out;
}

function splitEven(v: number, n: number, whole: boolean): number[] {
  if (whole) {
    const base = Math.trunc(v / n);
    let rem = v - base * n;
    return Array.from({ length: n }, () => base + (rem-- > 0 ? 1 : 0));
  }
  const each = Math.floor((v / n) * 1000) / 1000;
  const parts = Array.from({ length: n }, () => each);
  parts[n - 1] = Math.round((v - each * (n - 1)) * 1000) / 1000;
  return parts;
}
