// The time zone the simulated platform UIs show timestamps in: the selected ad account's zone, like Ads Manager and
// Google Ads (engine core/clock.ts). Instants in SimState are UTC; calendar dates (StatRow.date, "YYYY-MM-DD") are
// already the account's local dates and are formatted as plain dates.
//
// Each platform shell calls useDisplayZone(accountId) (display-zone-hook.ts) while it renders, before its pages, so
// module-level formatters (fmtDate, fmtDateTime, gDateTime...) read displayZone() without threading the zone through
// every call site. Workspace-level surfaces (sim bar, home, settings) show the shared clock in UTC instead.

import { localDateOf, timeZoneLabel, wallTime, zonedInstant } from "@paperbid/engine";

let current = "UTC";

export function displayZone(): string {
  return current;
}

export function setDisplayZone(tz: string | null | undefined): void {
  current = tz || "UTC";
}

/** A Date whose UTC fields read as the wall clock in `tz` (format it with timeZone "UTC"). Date-only strings stay as is. */
export function wallDate(iso: string, tz: string = current): Date {
  return new Date(iso.length === 10 ? `${iso}T00:00:00.000Z` : wallTime(new Date(iso).toISOString(), tz));
}

/** Instant -> "YYYY-MM-DDTHH:mm" for <input type="datetime-local">, in the display zone. */
export function toZonedInput(iso: string | null | undefined, tz: string = current): string {
  return iso ? wallTime(new Date(iso).toISOString(), tz).slice(0, 16) : "";
}

/** <input type="datetime-local"> value (account wall time) -> UTC instant. */
export function fromZonedInput(v: string, tz: string = current): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(v);
  return m ? zonedInstant(m[1]!, tz, Number(m[2]), Number(m[3])) : null;
}

/** Instant -> "YYYY-MM-DD" (the account-local calendar date). */
export function toZonedDate(iso: string | null | undefined, tz: string = current): string {
  return iso ? (iso.length === 10 ? iso : localDateOf(new Date(iso).toISOString(), tz)) : "";
}

/** Short zone label for a time ("CST", "PDT"; "UTC" for UTC). */
export function zoneAbbrev(iso: string, tz: string = current): string {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(iso)).find((p) => p.type === "timeZoneName");
  return part?.value ?? tz;
}

/**
 * An account's time zone as account settings and billing pages show it: "(GMT-06:00) America/Chicago", and
 * "(GMT+00:00) UTC" for UTC accounts, including legacy workspaces migrated to "Etc/UTC" (engine core/migrate.ts).
 * The offset is the one in effect at `nowIso` (the sim clock), so it follows daylight saving time.
 */
export function accountZoneLabel(tz: string | null | undefined, nowIso: string | null | undefined): string {
  return timeZoneLabel(tz || "UTC", nowIso ? Date.parse(nowIso) : 0);
}
