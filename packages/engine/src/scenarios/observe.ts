// OWNER: scenarios team.
// Hour-by-hour observation of what the learner does to live entities: budget and target changes (with the
// size of each jump), Meta learning resets, and hours where everything was switched off. The command log
// doesn't carry before/after values, so the tracker diffs the live (published) settings every hour.

import type { Platform, SimState } from "../core/types.ts";
import type { ScenarioRun, ScenarioTracking } from "./types.ts";

function scenarioAccounts(state: SimState, platform: Platform): Set<string> {
  return new Set(Object.values(state.accounts).filter((a) => a.platform === platform).map((a) => a.id));
}

/** Current live values to diff: budgets and Smart Bidding targets. */
export function liveValues(state: SimState): Map<string, { value: number; platform: Platform; entityId: string; name: string; kind: "budget" | "target_cpa" | "target_roas" }> {
  const out = new Map<string, { value: number; platform: Platform; entityId: string; name: string; kind: "budget" | "target_cpa" | "target_roas" }>();
  const metaAccts = scenarioAccounts(state, "meta");
  for (const c of Object.values(state.meta.campaigns ?? {})) {
    if (!metaAccts.has(c.accountId) || !c.publishedAt || c.status === "DELETED") continue;
    if (c.advantageCampaignBudget && c.budget) out.set(`meta:campaign:${c.id}`, { value: c.budget.amount, platform: "meta", entityId: c.id, name: c.name, kind: "budget" });
    if (c.bidAmount && (c.bidStrategy === "COST_CAP" || c.bidStrategy === "LOWEST_COST_WITH_BID_CAP")) out.set(`meta:campaignbid:${c.id}`, { value: c.bidAmount, platform: "meta", entityId: c.id, name: c.name, kind: "target_cpa" });
  }
  for (const s of Object.values(state.meta.adSets ?? {})) {
    if (!metaAccts.has(s.accountId) || !s.publishedAt || s.status === "DELETED") continue;
    if (s.budget) out.set(`meta:adset:${s.id}`, { value: s.budget.amount, platform: "meta", entityId: s.id, name: s.name, kind: "budget" });
    if (s.bidAmount && (s.bidStrategy === "COST_CAP" || s.bidStrategy === "LOWEST_COST_WITH_BID_CAP")) out.set(`meta:adsetbid:${s.id}`, { value: s.bidAmount, platform: "meta", entityId: s.id, name: s.name, kind: "target_cpa" });
  }
  const g = state.google;
  const gAccts = scenarioAccounts(state, "google");
  for (const b of Object.values(g.budgets ?? {})) {
    if (!gAccts.has(b.customerId) || b.status === "REMOVED") continue;
    const amount = b.period === "DAILY" ? b.amount : b.totalAmount;
    if (amount) out.set(`google:budget:${b.id}`, { value: amount, platform: "google", entityId: b.id, name: b.name, kind: "budget" });
  }
  for (const c of Object.values(g.campaigns ?? {})) {
    if (!gAccts.has(c.customerId) || c.status === "REMOVED" || c.isDraft) continue;
    if (c.bidding.targetCpa) out.set(`google:tcpa:${c.id}`, { value: c.bidding.targetCpa, platform: "google", entityId: c.id, name: c.name, kind: "target_cpa" });
    if (c.bidding.targetRoas) out.set(`google:troas:${c.id}`, { value: c.bidding.targetRoas, platform: "google", entityId: c.id, name: c.name, kind: "target_roas" });
  }
  return out;
}

/** Campaigns that are switched on and could deliver (user-controlled statuses only). */
export function activeCampaigns(state: SimState, platform: Platform): string[] {
  const accts = scenarioAccounts(state, platform);
  if (platform === "meta") {
    const out: string[] = [];
    for (const c of Object.values(state.meta.campaigns ?? {})) {
      if (!accts.has(c.accountId) || !c.publishedAt || c.status !== "ACTIVE") continue;
      const sets = Object.values(state.meta.adSets).filter((s) => s.campaignId === c.id && s.publishedAt && s.status === "ACTIVE");
      if (!sets.length) continue;
      const setIds = new Set(sets.map((s) => s.id));
      if (Object.values(state.meta.ads).some((a) => setIds.has(a.adSetId) && a.publishedAt && a.status === "ACTIVE")) out.push(c.id);
    }
    return out;
  }
  return Object.values(state.google.campaigns ?? {})
    .filter((c) => accts.has(c.customerId) && c.status === "ENABLED" && !c.isDraft && c.experiment?.role !== "TRIAL")
    .map((c) => c.id);
}

/** Every entity id in the world (to tell learner-created entities apart later). */
export function allEntityIds(state: SimState): string[] {
  const g = state.google;
  return [
    ...Object.keys(state.meta.campaigns ?? {}),
    ...Object.keys(state.meta.adSets ?? {}),
    ...Object.keys(state.meta.ads ?? {}),
    ...Object.keys(g.campaigns ?? {}),
    ...Object.keys(g.adGroups ?? {}),
    ...Object.keys(g.ads ?? {}),
    ...Object.keys(g.adGroupCriteria ?? {}),
    ...Object.keys(g.campaignCriteria ?? {}),
    ...Object.keys(g.sharedCriteria ?? {}),
    ...Object.keys(g.assetGroups ?? {}),
  ];
}

export function initialTracking(state: SimState): ScenarioTracking {
  const values: Record<string, number> = {};
  for (const [k, v] of liveValues(state)) values[k] = v.value;
  const resetBaseline: Record<string, number> = {};
  for (const s of Object.values(state.meta.adSets ?? {})) resetBaseline[s.id] = s.learning.resetCount;
  return {
    values,
    events: [],
    resetBaseline,
    activeAtStart: { meta: activeCampaigns(state, "meta"), google: activeCampaigns(state, "google") },
    allPausedHours: { meta: 0, google: 0 },
    daily: [],
    initialIds: allEntityIds(state),
  };
}

const MAX_EVENTS = 400;

/** Diff live settings against the last observation and record jumps. Mutates run.tracking. */
export function observe(state: SimState, run: ScenarioRun, countPause: boolean): void {
  const t = run.tracking;
  const now = state.now;
  for (const [k, v] of liveValues(state)) {
    const prev = t.values[k];
    if (prev !== undefined && prev > 0 && Math.abs(v.value - prev) > 1e-9) {
      t.events.push({ at: now, platform: v.platform, entityId: v.entityId, entityName: v.name, kind: v.kind, from: prev, to: v.value, pct: Math.round(((v.value - prev) / prev) * 10_000) / 10_000 });
      if (t.events.length > MAX_EVENTS) t.events.splice(0, t.events.length - MAX_EVENTS);
    }
    t.values[k] = v.value;
  }
  // Edits before an ad set has ever delivered (adding ads right after creating it) don't cost anything.
  for (const s of Object.values(state.meta.adSets ?? {})) {
    if (t.resetBaseline[s.id] === undefined || !s.delivery.firstDeliveredAt) t.resetBaseline[s.id] = s.learning.resetCount;
  }
  if (countPause) {
    for (const p of ["meta", "google"] as const) {
      if (!t.activeAtStart[p].length) continue;
      if (activeCampaigns(state, p).length === 0) t.allPausedHours[p] += 1;
    }
  }
}

/** Learning resets (significant edits) since the learner took over, per ad set. */
export function learnerResets(state: SimState, run: ScenarioRun, adSetIds?: string[]): number {
  const ids = adSetIds ? new Set(adSetIds) : null;
  let n = 0;
  for (const s of Object.values(state.meta.adSets ?? {})) {
    if (ids && !ids.has(s.id)) continue;
    n += Math.max(0, s.learning.resetCount - (run.tracking.resetBaseline[s.id] ?? 0));
  }
  return n;
}
