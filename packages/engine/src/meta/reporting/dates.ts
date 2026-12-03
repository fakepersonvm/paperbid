// OWNER: meta delivery team. Ads Manager date presets and time increments (spec/reporting.ts
// DATE_PRESETS). Dates are the ad account's local dates (core/clock.ts): "Today" starts at
// 12:00 AM in the account's time zone.

import type { SimState } from "../../core/types.ts";
import type { ISODate } from "../../core/time.ts";
import { accountDate } from "../../core/clock.ts";
import { addDays, dayOfWeek } from "../delivery/util.ts";
import type { MetaDatePreset } from "../spec/reporting.ts";
import { statsIndex } from "../delivery/cache.ts";

export interface DateRange {
  since: ISODate;
  until: ISODate;
}

/** Resolve a preset relative to the sim's current date (Ads Manager semantics: "Last 7 days" excludes today). */
export function presetRange(state: SimState, preset: MetaDatePreset, accountId?: string): DateRange {
  const today = accountDate(state, accountId);
  const y = addDays(today, -1);
  switch (preset) {
    case "today":
      return { since: today, until: today };
    case "yesterday":
      return { since: y, until: y };
    case "today_and_yesterday":
      return { since: y, until: today };
    case "last_7d":
      return { since: addDays(today, -7), until: y };
    case "last_14d":
      return { since: addDays(today, -14), until: y };
    case "last_28d":
      return { since: addDays(today, -28), until: y };
    case "last_30d":
      return { since: addDays(today, -30), until: y };
    case "this_week_sun_today":
      return { since: addDays(today, -dayOfWeek(today)), until: today };
    case "last_week_sun_sat": {
      const start = addDays(today, -dayOfWeek(today) - 7);
      return { since: start, until: addDays(start, 6) };
    }
    case "this_month":
      return { since: `${today.slice(0, 7)}-01`, until: today };
    case "last_month": {
      const first = `${today.slice(0, 7)}-01`;
      const lastPrev = addDays(first, -1);
      return { since: `${lastPrev.slice(0, 7)}-01`, until: lastPrev };
    }
    case "maximum":
    default: {
      let min = today;
      const rows = accountId ? statsIndex(state).byAccount.get(accountId) ?? [] : [];
      for (const r of rows) if (r.date < min) min = r.date;
      const acct = accountId ? state.accounts[accountId] : undefined;
      const created = acct ? accountDate(state, accountId, acct.createdAt) : null;
      if (created && created < min) min = created;
      return { since: min, until: today };
    }
  }
}

export interface Bucket {
  start: ISODate;
  stop: ISODate;
}

/** Split a range into time-increment buckets (1 day, 7 days, calendar month or all days). */
export function buckets(range: DateRange, inc: 1 | 7 | "monthly" | "all_days"): Bucket[] {
  if (inc === "all_days") return [{ start: range.since, stop: range.until }];
  const out: Bucket[] = [];
  let d = range.since;
  let guard = 0;
  while (d <= range.until && guard++ < 1200) {
    let stop: ISODate;
    if (inc === 1) stop = d;
    else if (inc === 7) stop = addDays(d, 6);
    else {
      const next = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 1)).toISOString().slice(0, 10);
      stop = addDays(next, -1);
    }
    if (stop > range.until) stop = range.until;
    out.push({ start: d, stop });
    d = addDays(stop, 1);
  }
  return out;
}

export function bucketIndex(bs: Bucket[], date: ISODate): number {
  if (bs.length === 1) return date >= bs[0]!.start && date <= bs[0]!.stop ? 0 : -1;
  let lo = 0;
  let hi = bs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const b = bs[mid]!;
    if (date < b.start) hi = mid - 1;
    else if (date > b.stop) lo = mid + 1;
    else return mid;
  }
  return -1;
}
