// Draft summaries for the publish bar and the Review and publish dialog. OWNER: meta ui-manage.
// Uses the commands team's `meta.drafts.list` / `meta.drafts.validate` queries when present and
// falls back to model.draftsOf() + a local field diff, so the bar always works.

import { query, type SimError, type SimState } from "@paperbid/engine";
import { draftsOf, formatMoney, metaSpec, type MetaLevel } from "@/lib/meta/manage/engine";
import { toZonedDate } from "@/lib/sim/display-zone.ts";

export interface DraftChange {
  field: string;
  label: string;
  before: string | null;
  after: string;
}

export interface DraftItem {
  level: MetaLevel;
  id: string;
  name: string;
  isNew: boolean;
  parentName: string | null;
  changes: DraftChange[];
  errors: SimError[];
  warnings: { message: string; field?: string }[];
}

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  status: "Status",
  budget: "Budget",
  bidStrategy: "Bid strategy",
  bidAmount: "Bid amount",
  roasGoal: "ROAS goal",
  schedule: "Schedule",
  audience: "Audience",
  placements: "Placements",
  creative: "Ad creative",
  identity: "Identity",
  tracking: "Tracking",
  performanceGoal: "Performance goal",
  conversionLocation: "Conversion location",
  conversionEvent: "Conversion event",
  attribution: "Attribution setting",
  advantageCampaignBudget: "Advantage+ campaign budget",
  advantagePlusSetup: "Advantage+ campaign setup",
  specialAdCategories: "Special ad categories",
  spendCap: "Campaign spending limit",
  budgetSchedules: "Budget scheduling",
  dayparting: "Ad scheduling",
  spendLimits: "Ad set spend limits",
  frequencyCap: "Frequency cap",
};

function show(field: string, v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (field === "budget" && typeof v === "object") {
    const b = v as { type: string; amount: number };
    return `${formatMoney(b.amount)} ${b.type === "LIFETIME" ? "lifetime" : "daily"}`;
  }
  if (field === "status") return v === "ACTIVE" ? "On" : v === "PAUSED" ? "Off" : String(v);
  if ((field === "bidAmount" || field === "spendCap") && typeof v === "number") return formatMoney(v);
  if (field === "performanceGoal") return metaSpec.PERFORMANCE_GOALS[v as keyof typeof metaSpec.PERFORMANCE_GOALS]?.label ?? String(v);
  if (field === "bidStrategy") return metaSpec.BID_STRATEGIES[v as keyof typeof metaSpec.BID_STRATEGIES]?.label ?? String(v);
  if (field === "schedule" && typeof v === "object") {
    const s = v as { startTime: string; endTime: string | null };
    return `${toZonedDate(s.startTime)} - ${s.endTime ? toZonedDate(s.endTime) : "Ongoing"}`;
  }
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  return "Edited";
}

function safeQuery<T>(state: SimState, name: string, params: unknown): T | null {
  try {
    return query<T>(state, name, params);
  } catch {
    return null;
  }
}

function entityOf(state: SimState, level: MetaLevel, id: string) {
  return level === "campaign" ? state.meta.campaigns[id] : level === "adset" ? state.meta.adSets[id] : state.meta.ads[id];
}

/** All drafts in the account with human-readable changes (and validation when available). */
export function draftItems(state: SimState, accountId: string, withValidation = false): DraftItem[] {
  const list = draftsOf(state, accountId);
  let validation: Map<string, { errors: SimError[]; warnings: { message: string; field?: string }[] }> | null = null;
  if (withValidation) {
    const v = safeQuery<{ items?: { id: string; errors?: SimError[]; warnings?: { message: string; field?: string }[] }[] }>(state, "meta.drafts.validate", { accountId });
    if (v?.items) validation = new Map(v.items.map((i) => [i.id, { errors: i.errors ?? [], warnings: i.warnings ?? [] }]));
  }
  const order: Record<MetaLevel, number> = { campaign: 0, adset: 1, ad: 2 };
  return list
    .map((d) => {
      const e = entityOf(state, d.level, d.id);
      const changes: DraftChange[] = [];
      if (e && !d.isNew && e.draft) {
        for (const [field, after] of Object.entries(e.draft.changes as Record<string, unknown>)) {
          const before = (e as unknown as Record<string, unknown>)[field];
          if (JSON.stringify(before) === JSON.stringify(after)) continue;
          changes.push({ field, label: FIELD_LABELS[field] ?? field, before: show(field, before), after: show(field, after) });
        }
      }
      const name = (e?.draft?.changes as { name?: string } | undefined)?.name ?? e?.name ?? d.id;
      const parentName =
        d.level === "adset" ? (state.meta.campaigns[(e as { campaignId: string }).campaignId]?.name ?? null) : d.level === "ad" ? (state.meta.adSets[(e as { adSetId: string }).adSetId]?.name ?? null) : null;
      const val = validation?.get(d.id);
      return { level: d.level, id: d.id, name, isNew: d.isNew, parentName, changes, errors: val?.errors ?? [], warnings: val?.warnings ?? [] };
    })
    .sort((a, b) => order[a.level] - order[b.level]);
}

export const LEVEL_NOUN: Record<MetaLevel, [string, string]> = {
  campaign: ["campaign", "campaigns"],
  adset: ["ad set", "ad sets"],
  ad: ["ad", "ads"],
};
