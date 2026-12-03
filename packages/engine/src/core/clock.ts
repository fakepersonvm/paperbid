// Per-account clocks. The sim clock (state.now) is one UTC instant for the whole workspace; every
// ad account reads days and hours in its own time zone, like the real platforms:
//   - Meta: daily budgets reset and "daily" reporting cuts off at midnight in the ad account's time
//     zone. Changing the zone closes the ad account and creates a new one, so an account's zone is
//     fixed (Meta Business Help Center, "How to change the time zone for your ad account in Meta Ads
//     Manager", https://www.facebook.com/business/help/754049591334898, verified 2026-11-30 via
//     Meta's Help Center search API).
//   - Google Ads: reports and statistics, including time segments, follow the account time zone,
//     and time zone changes are no longer supported in serving accounts (Google Ads Help, "About your
//     Google Ads time zone setting", https://support.google.com/google-ads/answer/17006726, and
//     "About your language, number format, time zone, and currency settings",
//     https://support.google.com/google-ads/answer/9842104, verified 2026-11-30). Google's billing
//     pages display Pacific time; the sim keeps billing days on the account zone for simplicity of
//     invoices per local day, and labels billing dates with the account zone.
//
//   accountZone(state, accountId)            IANA zone that drives this account's days
//   accountDate(state, accountId, iso?)      local calendar date (StatRow.date, "today")
//   accountHour(state, accountId, iso?)      local hour 0-23 (pacing hour, dayparting)
//   accountDayOfWeek(state, accountId, iso?) local weekday 0=Sunday
//   accountDayStart(state, accountId, from)  does the hour starting at `from` open a new local day?
//   accountMidnight(state, accountId, date)  UTC instant of local midnight on `date`
//   localWindow(state, accountId, w)         TickWindow plus the account's local date/hour/dayStart
//
// Back-compat: accounts saved before per-account time zones existed have no `clockZone`; their stored
// StatRow dates and budget days are UTC days. Since a real account's zone can't be changed, loading
// migrates them to an explicit "Etc/UTC" (`timezone` and `clockZone`, core/migrate.ts), so the zone
// shown matches how their days were computed. Accounts created now get clockZone = timezone.

import type { AdAccount, SimState, TickWindow } from "./types.ts";
import { dayOfWeek, isLocalDayStart, localDateOf, localHourOf, UTC_ZONE, zonedStartOfDay, type ISODate, type ISODateTime } from "./time.ts";

/** Zone that drives an account's days (UTC for legacy accounts or unknown ids). */
export function zoneOf(acct: Pick<AdAccount, "clockZone"> | undefined | null): string {
  return acct?.clockZone || UTC_ZONE;
}

export function accountZone(state: Pick<SimState, "accounts">, accountId: string | undefined): string {
  return zoneOf(accountId ? state.accounts[accountId] : undefined);
}

export function accountDate(state: Pick<SimState, "accounts" | "now">, accountId: string | undefined, iso: ISODateTime = state.now): ISODate {
  return localDateOf(iso, accountZone(state, accountId));
}

export function accountHour(state: Pick<SimState, "accounts" | "now">, accountId: string | undefined, iso: ISODateTime = state.now): number {
  return localHourOf(iso, accountZone(state, accountId));
}

export function accountDayOfWeek(state: Pick<SimState, "accounts" | "now">, accountId: string | undefined, iso: ISODateTime = state.now): number {
  return dayOfWeek(accountDate(state, accountId, iso));
}

export function accountDayStart(state: Pick<SimState, "accounts">, accountId: string | undefined, from: ISODateTime): boolean {
  return isLocalDayStart(from, accountZone(state, accountId));
}

export function accountMidnight(state: Pick<SimState, "accounts">, accountId: string | undefined, date: ISODate): ISODateTime {
  return zonedStartOfDay(date, accountZone(state, accountId));
}

/** A tick window seen from one account: `from`/`to` stay UTC instants; `date`, `hour`, `dow` and
 * `dayStart` are local to the account's zone. */
export interface LocalWindow extends TickWindow {
  tz: string;
  date: ISODate;
  hour: number;
  dow: number;
}

export function windowInZone(w: TickWindow, tz: string): LocalWindow {
  const date = localDateOf(w.from, tz);
  return { from: w.from, to: w.to, tz, date, hour: localHourOf(w.from, tz), dow: dayOfWeek(date), dayStart: isLocalDayStart(w.from, tz) };
}

export function localWindow(state: Pick<SimState, "accounts">, accountId: string | undefined, w: TickWindow): LocalWindow {
  return windowInZone(w, accountZone(state, accountId));
}
