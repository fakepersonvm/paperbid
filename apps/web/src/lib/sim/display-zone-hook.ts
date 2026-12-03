"use client";
// React side of display-zone.ts (kept separate so the formatters stay importable from plain node tests).
import { zoneOf } from "@paperbid/engine";
import { useSimSelector } from "./provider";
import { setDisplayZone } from "./display-zone.ts";

/** Select the zone of `accountId` (UTC for legacy accounts that run on UTC days) and make it the display zone. */
export function useDisplayZone(accountId: string | null | undefined): string {
  const tz = useSimSelector((s) => zoneOf(accountId ? s.accounts[accountId] : undefined)) ?? "UTC";
  setDisplayZone(tz);
  return tz;
}
