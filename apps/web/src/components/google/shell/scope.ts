"use client";
// URL-driven scope for Google Ads (simulated) pages, mirroring ads.google.com/aw/... query params:
//   ?ocid=<customer id digits>&campaignId=…&adGroupId=…&range=LAST_30_DAYS[&from=&to=]&compare=PREVIOUS_PERIOD
// OWNER: google ui-manage. ui-create pages may use it read-only to keep the account/scope when linking back.

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { AdAccount, SimState } from "@paperbid/engine";
import { useSimState } from "@/lib/sim/provider";
import { model, spec } from "./engine";
import { comparePeriod, firstStatDate, resolvePreset, todayOf, type CompareMode, type DateRange } from "../manage/lib/report";
import { accountDate } from "@paperbid/engine";

type Preset = (typeof spec.DATE_RANGE_PRESETS)[number]["id"];
const PRESET_IDS = new Set<string>(spec.DATE_RANGE_PRESETS.map((p) => p.id));
const COMPARE_IDS = new Set<string>(spec.COMPARE_OPTIONS.map((c) => c.id));

/** Params kept when navigating between Google Ads pages (like the real UI keeps account + scope + range). */
export const STICKY_PARAMS = ["ocid", "campaignId", "adGroupId", "range", "from", "to", "compare", "cfrom", "cto"] as const;

export const digits = (customerId: string) => customerId.replace(/-/g, "");

const normalized = new WeakMap<SimState, SimState>();
/** Workspaces saved before the full Google model existed only have {campaigns: {}}; read them as an empty Google slice. */
export function normalizeGoogle(state: SimState | null): SimState | null {
  if (!state) return null;
  if ((state.google as { version?: number } | undefined)?.version === 1) return state;
  let n = normalized.get(state);
  if (!n) normalized.set(state, (n = { ...state, google: { ...model.emptyGoogleState(), ...(state.google as object) } as SimState["google"] }));
  return n;
}

export function googleAccounts(state: SimState | null): AdAccount[] {
  if (!state) return [];
  return Object.values(state.accounts)
    .filter((a) => a.platform === "google")
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id)));
}

export interface GoogleScope {
  state: SimState | null;
  accounts: AdAccount[];
  account: AdAccount | null;
  customerId: string | null;
  campaignId: string | null;
  adGroupId: string | null;
  preset: Preset;
  range: DateRange;
  compareMode: CompareMode | null;
  compareRange: DateRange | null;
  today: string;
  params: URLSearchParams;
  /** Link to another Google page keeping sticky params. Pass null to drop a param. */
  href: (path: string, overrides?: Record<string, string | null | undefined>) => string;
  /** Replace current URL params (no history entry). */
  setParams: (overrides: Record<string, string | null | undefined>) => void;
}

export function useGoogleScope(): GoogleScope {
  const state = normalizeGoogle(useSimState());
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? "/google/aw/overview";
  const spKey = sp.toString();

  const accounts = useMemo(() => googleAccounts(state), [state]);
  const ocid = sp.get("ocid");
  const account = accounts.find((a) => digits(a.id) === ocid || a.id === ocid) ?? accounts[0] ?? null;
  const customerId = account?.id ?? null;

  const rawCampaign = sp.get("campaignId");
  const campaign = rawCampaign && state ? state.google.campaigns[rawCampaign] : undefined;
  const campaignId = campaign && campaign.customerId === customerId ? campaign.id : null;
  const rawAdGroup = sp.get("adGroupId");
  const adGroup = rawAdGroup && state ? (state.google.adGroups[rawAdGroup] ?? state.google.assetGroups[rawAdGroup]) : undefined;
  const adGroupId = adGroup && adGroup.customerId === customerId && (!campaignId || adGroup.campaignId === campaignId) ? adGroup.id : null;

  const rangeParam = sp.get("range") ?? "";
  const preset = (PRESET_IDS.has(rangeParam) ? rangeParam : spec.DEFAULT_DATE_RANGE) as Preset;
  const today = state ? todayOf(state, customerId) : "2026-11-30";
  const allTime = state && customerId ? (firstStatDate(state, customerId) ?? (account ? accountDate(state, customerId, account.createdAt) : undefined)) : undefined;
  const from = sp.get("from") ?? undefined;
  const to = sp.get("to") ?? undefined;
  const range = useMemo(() => resolvePreset(preset, today, allTime, { from, to }), [preset, today, allTime, from, to]);
  const cmp = sp.get("compare");
  const compareMode = cmp && COMPARE_IDS.has(cmp) ? (cmp as CompareMode) : null;
  const cfrom = sp.get("cfrom") ?? undefined;
  const cto = sp.get("cto") ?? undefined;
  const compareRange = useMemo(() => (compareMode ? comparePeriod(range, compareMode, { from: cfrom, to: cto }) : null), [compareMode, range, cfrom, cto]);

  const params = useMemo(() => new URLSearchParams(spKey), [spKey]);

  const href = useCallback(
    (rawPath: string, extra: Record<string, string | null | undefined> = {}) => {
      // Paths may carry their own query (e.g. "/google/aw/ads?adId=1"): those params override sticky ones.
      const [path, query] = rawPath.split("?") as [string, string | undefined];
      const overrides: Record<string, string | null | undefined> = { ...Object.fromEntries(new URLSearchParams(query ?? "")), ...extra };
      const next = new URLSearchParams();
      for (const k of STICKY_PARAMS) {
        const v = params.get(k);
        if (v) next.set(k, v);
      }
      if (customerId && !next.get("ocid")) next.set("ocid", digits(customerId));
      for (const [k, v] of Object.entries(overrides)) {
        if (v === null || v === undefined || v === "") next.delete(k);
        else next.set(k, v);
      }
      const q = next.toString();
      return q ? `${path}?${q}` : path;
    },
    [params, customerId],
  );

  const setParams = useCallback(
    (overrides: Record<string, string | null | undefined>) => {
      const next = new URLSearchParams(spKey);
      for (const [k, v] of Object.entries(overrides)) {
        if (v === null || v === undefined || v === "") next.delete(k);
        else next.set(k, v);
      }
      const q = next.toString();
      router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
    },
    [router, pathname, spKey],
  );

  return useMemo(
    () => ({ state, accounts, account, customerId, campaignId, adGroupId, preset, range, compareMode, compareRange, today, params, href, setParams }),
    [state, accounts, account, customerId, campaignId, adGroupId, preset, range, compareMode, compareRange, today, params, href, setParams],
  );
}
