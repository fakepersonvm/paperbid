"use client";
// Browser-local "working plan" for Keyword Planner (keywords added from ideas before the plan is saved with
// google.keywordPlan.create). A tiny external store over localStorage. OWNER: google ui-create.
import { useSyncExternalStore } from "react";
import type { KeywordMatchType } from "@/components/google/create/lib/engine";

export interface WorkingPlan {
  name: string;
  planId: string | null;
  keywords: Array<{ text: string; matchType: KeywordMatchType; maxCpc: number | null; adGroup: string }>;
  negatives: Array<{ text: string; matchType: KeywordMatchType }>;
  geoTargetConstantIds: number[];
  languageConstantIds: number[];
  network: "GOOGLE_SEARCH" | "GOOGLE_SEARCH_AND_PARTNERS";
  bidStrategy: "MANUAL_CPC" | "MAXIMIZE_CLICKS" | "MAXIMIZE_CONVERSIONS";
  maxCpc: number | null;
  dailyBudget: number | null;
  conversionRate: number | null;
  conversionValue: number | null;
}

export function emptyPlan(name = "Plan 1"): WorkingPlan {
  return { name, planId: null, keywords: [], negatives: [], geoTargetConstantIds: [2840], languageConstantIds: [1000], network: "GOOGLE_SEARCH", bidStrategy: "MAXIMIZE_CLICKS", maxCpc: null, dailyBudget: null, conversionRate: null, conversionValue: null };
}

const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; value: WorkingPlan | null }>();

function read(key: string): WorkingPlan | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    raw = null;
  }
  const c = cache.get(key);
  if (c && c.raw === raw) return c.value;
  let value: WorkingPlan | null = null;
  try {
    value = raw ? (JSON.parse(raw) as WorkingPlan) : null;
  } catch {
    value = null;
  }
  cache.set(key, { raw, value });
  return value;
}

export function writeWorkingPlan(key: string, plan: WorkingPlan | null) {
  try {
    if (plan) window.localStorage.setItem(key, JSON.stringify(plan));
    else window.localStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
  for (const l of listeners) l();
}

export function useWorkingPlan(key: string): WorkingPlan | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      window.addEventListener("storage", cb);
      return () => {
        listeners.delete(cb);
        window.removeEventListener("storage", cb);
      };
    },
    () => read(key),
    () => null,
  );
}

export const planKey = (workspaceId: string | undefined, accountId: string | null) => `paperbid:google:kpWorking:${workspaceId ?? "ws"}:${accountId ?? "none"}`;
