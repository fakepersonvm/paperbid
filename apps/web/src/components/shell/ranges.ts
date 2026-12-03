// Home dashboard date presets, matching Ads Manager / Google Ads semantics.
import { addDays, dateOf, type SimState } from "@paperbid/engine";
import { fmtSimDate } from "./format.ts";

export type Range = "today" | "7d" | "30d" | "all";
export const RANGES: Array<{ id: Range; label: string }> = [
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "all", label: "Since start" },
];

/**
 * Same presets as Ads Manager and Google Ads: "Last 7 days" / "Last 30 days" end yesterday and
 * exclude today's partial day (Last 7 days = today-7 .. today-1). "Today" and "Since start" include today.
 * `from > to` means the range has no complete day yet (e.g. day 1 of the workspace).
 */
export function rangeDates(state: Pick<SimState, "now" | "startedAt">, r: Range) {
  const today = dateOf(state.now);
  const start = dateOf(state.startedAt);
  if (r === "all") return { from: start, to: today };
  if (r === "today") return { from: today, to: today };
  const to = addDays(today, -1);
  const from = addDays(today, r === "7d" ? -7 : -30);
  return { from: from < start ? start : from, to };
}

export function rangeCaption(from: string, to: string) {
  if (from > to) return "No complete days yet";
  const f = (d: string) => fmtSimDate(`${d}T00:00:00.000Z`, { month: "short", day: "numeric" });
  return from === to ? f(from) : `${f(from)} - ${f(to)}`;
}
