// Google Ads style formatting (account currency USD, account-local sim clock). OWNER: google ui-create.
import { wallDate, zoneAbbrev } from "../../../../lib/sim/display-zone.ts";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const dec = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 0 });

export const money = (n: number | null | undefined): string => (n == null || !Number.isFinite(n) ? "—" : usd.format(n));
export const num = (n: number | null | undefined): string => (n == null || !Number.isFinite(n) ? "—" : int.format(n));
export const decimal = (n: number | null | undefined): string => (n == null || !Number.isFinite(n) ? "—" : dec.format(n));
export const pct = (n: number | null | undefined, digits = 2): string => (n == null || !Number.isFinite(n) ? "—" : `${(n * 100).toFixed(digits)}%`);

/** "Dec 1, 2026" from an ISO date or a timestamp (timestamps in the account time zone, lib/sim/display-zone.ts). */
export function gDate(iso: string | null | undefined): string {
  if (!iso) return "None";
  const d = wallDate(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "Dec 1, 2026, 3:00 PM". */
export function gDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = wallDate(iso);
  return `${gDate(iso)}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })}`;
}

/**
 * Billing pages show Pacific time whatever the account zone (engine spec/account.ts BILLING_TIME_ZONE, Google Ads
 * Help answer 17006726). These format billing timestamps there; `tz` is the billing zone.
 */
export function gBillingDate(iso: string | null | undefined, tz: string): string {
  if (!iso) return "None";
  return wallDate(iso, tz).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "Dec 1, 2026, 3:00 PM PST" in the billing zone. */
export function gBillingDateTime(iso: string | null | undefined, tz: string): string {
  if (!iso) return "—";
  const d = wallDate(iso, tz);
  return `${gBillingDate(iso, tz)}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} ${zoneAbbrev(iso, tz)}`;
}

/** "YYYY-MM-DD" / "YYYY-MM" of a billing timestamp in the billing zone (statement months, month filters). */
export const billingDay = (iso: string, tz: string): string => wallDate(iso, tz).toISOString().slice(0, 10);
export const billingMonth = (iso: string, tz: string): string => billingDay(iso, tz).slice(0, 7);

/** Parse a money text field ("$1,234.5" -> 1234.5). Returns null for empty/invalid. */
export function parseMoney(text: string): number | null {
  const t = text.replace(/[$,\s]/g, "");
  if (!t) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** Parse a percent field ("400%" -> 4). */
export function parsePercent(text: string): number | null {
  const t = text.replace(/[%,\s]/g, "");
  if (!t) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v / 100 : null;
}

/** Audience / list size the way Google shows it: "<1K", "4.2K", "1.3M". */
export function sizeLabel(n: number): string {
  if (n < 1000) return "<1K";
  if (n < 1_000_000) return `${(n / 1000).toPrecision(2).replace(/\.0$/, "")}K`;
  if (n < 1_000_000_000) return `${(n / 1_000_000).toPrecision(2).replace(/\.0$/, "")}M`;
  return `${(n / 1_000_000_000).toPrecision(2)}B`;
}

/** "SUBMIT_LEAD_FORM" -> "Submit lead form". */
export function humanize(enumValue: string): string {
  const s = enumValue.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Display URL for text ads: domain + /path1/path2. */
export function displayUrl(finalUrl: string, path1?: string | null, path2?: string | null): string {
  let host = finalUrl;
  try {
    host = new URL(finalUrl).hostname.replace(/^www\./, "");
  } catch {
    host = finalUrl.replace(/^https?:\/\//, "").split("/")[0] ?? finalUrl;
  }
  return [`www.${host}`, path1, path1 ? path2 : null].filter(Boolean).join("/");
}
