// Ads Manager number/date formatting. OWNER: meta ui-manage.
// Ads Manager shows "—" for metrics with no data, money with 2 decimals ("$12.34"), percents with
// 2 decimals ("1.23%"), frequency with 2 decimals, dates as "Nov 29, 2026".

import type { meta } from "@paperbid/engine";
import { wallDate } from "../../sim/display-zone.ts";

type MetaColumnDef = meta.metaSpec.MetaColumnDef;

export const DASH = "—";
const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const dec = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function fmtMetric(format: MetaColumnDef["format"], v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  switch (format) {
    case "money":
      return usd.format(v);
    case "int":
      return int.format(Math.round(v));
    case "decimal":
      return dec.format(v);
    case "percent":
      return `${dec.format(v * 100)}%`;
    case "ratio":
      return dec.format(v);
    default:
      return String(v);
  }
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return DASH;
  return wallDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const d = wallDate(iso); // account time zone
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })}`;
}

export function fmtRangeLabel(since: string, until: string): string {
  const f = (d: string, y: boolean) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: y ? "numeric" : undefined, timeZone: "UTC" });
  if (since === until) return f(since, true);
  const sameYear = since.slice(0, 4) === until.slice(0, 4);
  return `${f(since, !sameYear)} - ${f(until, true)}`;
}

export function fmtPctChange(p: number | null): string {
  if (p === null || !Number.isFinite(p)) return DASH;
  const s = `${(Math.abs(p) * 100).toFixed(1)}%`;
  return p > 0 ? `+${s}` : p < 0 ? `-${s}` : "0.0%";
}
