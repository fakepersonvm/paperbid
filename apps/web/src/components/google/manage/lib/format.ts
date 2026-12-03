// Number formatting as Google Ads tables show it (USD accounts, en-US). OWNER: google ui-manage.
// Divide-by-zero / not applicable renders "—" (spec/reporting.ts COLUMNS comment).

import type { google } from "@paperbid/engine";
import { wallDate } from "../../../../lib/sim/display-zone.ts";

type ColumnFormat = google.googleSpec.ColumnFormat;

export const DASH = "—";

const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const dec2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export function formatValue(format: ColumnFormat, v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  switch (format) {
    case "int":
      return int.format(Math.round(v));
    case "decimal":
      return dec2.format(v);
    case "money":
      return usd.format(v);
    case "percent":
      return `${dec2.format(v * 100)}%`;
    case "ratio":
      return dec2.format(v);
    case "text":
      return String(v);
  }
}

export const fmtMoney = (v: number | null | undefined) => formatValue("money", v);
export const fmtInt = (v: number | null | undefined) => formatValue("int", v);
export const fmtPct = (v: number | null | undefined) => formatValue("percent", v);
export const fmtCompact = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? DASH : compact.format(v));

/** Signed relative change, e.g. "+12.34%" / "-3.10%". */
export function formatChange(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return DASH;
  const s = `${dec2.format(Math.abs(v) * 100)}%`;
  return v > 0 ? `+${s}` : v < 0 ? `-${s}` : s;
}

/** Metrics where "up" is bad or neutral (costs) render their change in grey instead of green/red. */
export const COST_LIKE = new Set(["cost", "avgCpc", "avgCost", "avgCpm", "costPerConv", "costPerAllConv", "avgCpv", "invalidClicks", "searchLostIsBudget", "searchLostIsRank"]);

export function fmtDateTime(iso: string): string {
  const d = wallDate(iso); // account time zone (lib/sim/display-zone.ts)
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })}`;
}

export function fmtShortDate(date: string): string {
  return wallDate(date).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** Parse a money input ("1,250.5" -> 1250.5). NaN when invalid. */
export function parseMoney(s: string): number {
  const t = s.replace(/[$,\s]/g, "");
  if (!/^\d*(\.\d*)?$/.test(t) || t === "" || t === ".") return NaN;
  return Number(t);
}
