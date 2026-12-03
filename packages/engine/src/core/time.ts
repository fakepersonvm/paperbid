// Simulation time. The sim clock (state.now) is a UTC ISO instant that only moves forward, in whole
// hours, via advance(). Each ad account sees days and hours in its own IANA time zone
// (core/clock.ts: accountZone, accountDate, accountHour): budget days, pacing hours, dayparting,
// StatRow.date, "today / yesterday" and billing days all follow the account's local midnight,
// DST included. The zone helpers at the bottom of this file do the conversions.

export type ISODate = string; // "2026-11-29"
export type ISODateTime = string; // "2026-11-29T13:00:00.000Z"

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

export const toDate = (iso: ISODateTime): Date => new Date(iso);
export const dateOf = (iso: ISODateTime | Date): ISODate =>
  (typeof iso === "string" ? iso : iso.toISOString()).slice(0, 10);
export const hourOf = (iso: ISODateTime | Date): number =>
  (typeof iso === "string" ? new Date(iso) : iso).getUTCHours();
export const addHours = (iso: ISODateTime, hours: number): ISODateTime =>
  new Date(new Date(iso).getTime() + hours * HOUR_MS).toISOString();
export const addDays = (date: ISODate, days: number): ISODate =>
  new Date(new Date(date + "T00:00:00.000Z").getTime() + days * DAY_MS).toISOString().slice(0, 10);
export const startOfDay = (date: ISODate): ISODateTime => date + "T00:00:00.000Z";
/** Whole days from a to b (b - a). */
export const daysBetween = (a: ISODate, b: ISODate): number =>
  Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / DAY_MS);
export const dayOfWeek = (date: ISODate): number => new Date(date + "T00:00:00Z").getUTCDay();
/** Inclusive list of dates from..to. */
export function dateRange(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Time zones. Instants (the sim clock, timestamps) are always UTC. Days and hours an ad account
// sees (budget days, pacing hours, StatRow.date, "today", dayparting, billing days) are wall-clock
// values in the account's IANA time zone, computed with Intl so DST is handled. Results are pure
// functions of (instant, zone), memoized, so the engine stays deterministic.
// ---------------------------------------------------------------------------------------------

export const UTC_ZONE = "UTC";
/** The explicit zone legacy (pre-time-zone) accounts are migrated to: their days were always UTC days. */
export const LEGACY_UTC_ZONE = "Etc/UTC";
/** "UTC" and "Etc/UTC" name the same zone (offset 0, no DST); both take the fast paths below. */
export const isUtcZone = (tz: string): boolean => tz === UTC_ZONE || tz === LEGACY_UTC_ZONE;

/** True for an IANA zone name the JS runtime knows ("America/Chicago", "Europe/London", "UTC"). */
export function isIanaTimeZone(tz: string): boolean {
  if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function zoneFormatter(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    dtfCache.set(tz, f);
  }
  return f;
}

/** Time zone as the platforms list it in account settings: "(GMT-06:00) America/Chicago", with the
 * offset at instant `ms` (DST aware). UTC zones read "(GMT+00:00) UTC". */
export function timeZoneLabel(tz: string, ms: number): string {
  const off = zoneOffsetMinutes(ms, tz);
  const a = Math.abs(off);
  const gmt = `(GMT${off < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")})`;
  return `${gmt} ${isUtcZone(tz) ? "UTC" : tz}`;
}

const offsetCache = new Map<string, number>();
/** Offset of `tz` from UTC at instant `ms`, in minutes (America/Chicago in January: -360). */
export function zoneOffsetMinutes(ms: number, tz: string): number {
  if (isUtcZone(tz)) return 0;
  const key = `${tz}|${ms}`;
  let v = offsetCache.get(key);
  if (v === undefined) {
    const p: Record<string, number> = {};
    for (const part of zoneFormatter(tz).formatToParts(new Date(ms))) if (part.type !== "literal") p[part.type] = Number(part.value);
    const wall = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! === 24 ? 0 : p.hour!, p.minute!, p.second!);
    v = Math.round((wall - (ms - (ms % 1000 + 1000) % 1000)) / 60_000);
    if (offsetCache.size > 100_000) offsetCache.clear();
    offsetCache.set(key, v);
  }
  return v;
}

/** The wall clock in `tz` at `iso`, written as a "Z" ISO string (2026-11-29T18:00:00.000Z means
 * 18:00 local). Only for reading date / hour / weekday; never compare it with real instants. */
const wallCache = new Map<string, ISODateTime>();
export function wallTime(iso: ISODateTime, tz: string): ISODateTime {
  if (isUtcZone(tz)) return iso;
  const key = tz + "|" + iso;
  let v = wallCache.get(key);
  if (v === undefined) {
    const ms = Date.parse(iso);
    v = new Date(ms + zoneOffsetMinutes(ms, tz) * 60_000).toISOString();
    if (wallCache.size > 100_000) wallCache.clear();
    wallCache.set(key, v);
  }
  return v;
}

/** Calendar date in `tz` at instant `iso`. */
export const localDateOf = (iso: ISODateTime, tz: string): ISODate => (isUtcZone(tz) ? iso.slice(0, 10) : wallTime(iso, tz).slice(0, 10));
/** Hour of day (0-23) in `tz` at instant `iso`. */
export const localHourOf = (iso: ISODateTime, tz: string): number => Number(wallTime(iso, tz).slice(11, 13));
/** Minute of day (0-1439) in `tz` at instant `iso`. */
export const localMinuteOf = (iso: ISODateTime, tz: string): number => {
  const w = wallTime(iso, tz);
  return Number(w.slice(11, 13)) * 60 + Number(w.slice(14, 16));
};

/** True when the hour starting at `from` is the first hour of a new local day in `tz` (the local
 * date differs from an hour earlier). Works for half-hour zones and DST days (23 or 25 hours). */
export function isLocalDayStart(from: ISODateTime, tz: string): boolean {
  return localDateOf(from, tz) !== localDateOf(new Date(Date.parse(from) - HOUR_MS).toISOString(), tz);
}

/** The UTC instant of local wall time `date` + `hour`:`minute` in `tz`. A wall time skipped by a
 * DST jump resolves to the first instant after the gap; a repeated one to its first occurrence. */
export function zonedInstant(date: ISODate, tz: string, hour = 0, minute = 0): ISODateTime {
  const base = Date.parse(`${date}T00:00:00.000Z`) + (hour * 60 + minute) * 60_000;
  if (isUtcZone(tz)) return new Date(base).toISOString();
  let u = base - zoneOffsetMinutes(base, tz) * 60_000;
  u = base - zoneOffsetMinutes(u, tz) * 60_000;
  // Prefer the earlier occurrence of a repeated wall time (fall back).
  const earlier = u - HOUR_MS;
  if (earlier + zoneOffsetMinutes(earlier, tz) * 60_000 === base) u = earlier;
  const wall = u + zoneOffsetMinutes(u, tz) * 60_000;
  if (wall < base) u += base - wall; // inside a spring-forward gap
  return new Date(u).toISOString();
}

/** UTC instant of local midnight starting `date` in `tz`. */
export const zonedStartOfDay = (date: ISODate, tz: string): ISODateTime => zonedInstant(date, tz);

/** Hours in local day `date` in `tz` (23 or 25 on DST transition days, else 24). */
export function hoursInLocalDay(date: ISODate, tz: string): number {
  return Math.round((Date.parse(zonedStartOfDay(addDays(date, 1), tz)) - Date.parse(zonedStartOfDay(date, tz))) / HOUR_MS);
}
