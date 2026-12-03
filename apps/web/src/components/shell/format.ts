// Formatting helpers for Paperbid surfaces. The workspace sim clock is one UTC instant shared by every ad account, so
// workspace-level surfaces (sim bar, home, settings) show it in UTC and say so. Each account runs on its own time zone
// (engine core/clock.ts); the platform UIs show their timestamps in the account's zone (lib/sim/display-zone.ts).

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export const fmtMoney = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "--" : usd.format(n));
export const fmtMoney0 = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "--" : usd0.format(n));
export const fmtInt = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "--" : int.format(n));
export const fmtCompact = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "--" : compact.format(n));
export const fmtPct = (n: number | null | undefined, digits = 2) => (n == null || !Number.isFinite(n) ? "--" : `${(n * 100).toFixed(digits)}%`);
export const fmtRatio = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "--" : `${n.toFixed(2)}x`);

export function fmtSimDate(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) {
  return new Date(iso).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}
export function fmtSimTime(iso: string) {
  return `${new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`;
}
export function fmtSimDateTime(iso: string) {
  return `${fmtSimDate(iso, { month: "short", day: "numeric", year: "numeric" })}, ${fmtSimTime(iso)}`;
}

/** "3 hours ago" relative to the sim clock (not the wall clock). */
export function fmtSimAgo(iso: string, now: string) {
  const mins = Math.round((new Date(now).getTime() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return fmtSimDate(iso, { month: "short", day: "numeric", year: "numeric" });
}

/** Days elapsed since the workspace started, 1-based ("Day 3"). */
export function simDayNumber(startedAt: string, now: string) {
  const ms = new Date(now.slice(0, 10) + "T00:00:00Z").getTime() - new Date(startedAt.slice(0, 10) + "T00:00:00Z").getTime();
  return Math.floor(ms / 86_400_000) + 1;
}
