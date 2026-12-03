// OWNER: meta ui-create. Formatting helpers for the simulated Meta surfaces.
// Timestamps are UTC instants; they're shown in the selected ad account's time zone (lib/sim/display-zone.ts, set
// by the Meta shell). Calendar dates ("YYYY-MM-DD") are already account-local and are shown as is.

import { fromZonedInput, toZonedDate, toZonedInput, wallDate } from "../../sim/display-zone.ts";

export const money = (n: number | null | undefined, digits = 2) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : "$" + n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const num = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const pct = (n: number | null | undefined, digits = 2) => (n === null || n === undefined || Number.isNaN(n) ? "—" : `${(n * 100).toFixed(digits)}%`);

export function compact(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return String(Math.round(n));
}

const dtf = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts });
const DATE = dtf({ month: "short", day: "numeric", year: "numeric" });
const DATETIME = dtf({ month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const TIME = dtf({ hour: "numeric", minute: "2-digit" });

export const fmtDate = (iso: string | null | undefined) => (iso ? DATE.format(wallDate(iso)) : "—");
export const fmtDateTime = (iso: string | null | undefined) => (iso ? DATETIME.format(wallDate(iso)) : "—");
export const fmtTime = (iso: string | null | undefined) => (iso ? TIME.format(wallDate(iso)) : "—");

/** Instant -> value for <input type="datetime-local"> in the ad account's time zone. */
export const toLocalInput = (iso: string | null | undefined) => toZonedInput(iso);
/** <input type="datetime-local"> value (account time) -> UTC instant. */
export const fromLocalInput = (v: string) => (v ? fromZonedInput(v) : null);
export const toDateInput = (iso: string | null | undefined) => toZonedDate(iso);

/** "3 hours ago" relative to the sim clock. */
export function ago(iso: string | null | undefined, now: string): string {
  if (!iso) return "Never";
  const ms = new Date(now).getTime() - new Date(iso).getTime();
  if (ms < 0) return `in ${humanDuration(-ms)}`;
  if (ms < 60_000) return "Just now";
  return `${humanDuration(ms)} ago`;
}

export function humanDuration(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"}`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"}`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"}`;
}

export const titleCase = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
export const sentence = (s: string) => {
  const t = s.replace(/_/g, " ").toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Domain from a URL for previews ("northloop.example"). */
export function domainOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//, "").split("/")[0] ?? "";
  }
}

export function isValidUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.includes(".");
  } catch {
    return false;
  }
}

/** CSV download helper (Leads Center "Download"). */
export { downloadCsv } from "../csv.ts";
