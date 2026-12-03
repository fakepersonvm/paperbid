// OWNER: meta delivery team. Opportunity score (0-100) and recommendations.
// Meta: "Opportunity score shows how optimized your ad account is... Each recommendation has points;
// applying it increases your score." https://www.facebook.com/business/help/1176080130318380
// (verified 2026-11). Recommendation types and point values: spec/tools.ts RECOMMENDATION_TYPES.
// Each recommendation carries a one-click `apply` command (run by the commands team) when the fix
// is mechanical; guidance-only ones have apply = null.

import type { Ctx, SimState } from "../../core/types.ts";
import type { MetaAdSet, MetaCampaign, MetaLevel, MetaRecommendation } from "../types.ts";
import { RECOMMENDATION_TYPES, OPPORTUNITY_SCORE, type MetaRecommendationType } from "../spec/tools.ts";
import { OBJECTIVES, PERFORMANCE_GOALS } from "../spec/objectives.ts";
import { formatMoney, newMetaId, resolveBudget } from "../model.ts";
import { addHours } from "../../core/time.ts";
import { adHas916, adSetProfile, datasetForAdSet } from "./profile.ts";
import { hoursBetween, unit, r2 } from "./util.ts";
import type { MetaTree } from "./deliver.ts";
import { accountDate } from "../../core/clock.ts";

interface Candidate {
  type: MetaRecommendationType;
  level: MetaLevel | "account";
  entityId: string | null;
  title?: string;
  body: string;
  estimatedImpact: string | null;
  apply: MetaRecommendation["apply"];
}

function impact(seed: number, key: string, lo: number, hi: number, what = "lower cost per result"): string {
  const pct = Math.round(lo + unit(seed, "rec", key) * (hi - lo));
  return `Get ${pct}% ${what}`;
}

/** Recommendations that apply to an account right now. */
export function candidatesFor(state: SimState, tree: MetaTree, accountId: string): Candidate[] {
  const out: Candidate[] = [];
  const today = accountDate(state, accountId);
  const seed = state.seed;
  const campaigns = (tree.campaignsByAccount.get(accountId) ?? []).filter((c) => c.publishedAt && c.status === "ACTIVE");
  const activeSets: { c: MetaCampaign; s: MetaAdSet }[] = [];
  for (const c of campaigns) for (const s of tree.adSetsByCampaign.get(c.id) ?? []) if (s.publishedAt && s.status === "ACTIVE") activeSets.push({ c, s });

  for (const c of campaigns) {
    const sets = activeSets.filter((x) => x.c.id === c.id).map((x) => x.s);
    if (!c.advantageCampaignBudget && sets.length >= 2 && sets.every((s) => s.budget?.type === "DAILY")) {
      out.push({
        type: "ADVANTAGE_PLUS_CAMPAIGN_BUDGET",
        level: "campaign",
        entityId: c.id,
        body: `Let the delivery system distribute your budget across the ${sets.length} ad sets in "${c.name}" to get more results.`,
        estimatedImpact: impact(seed, `cbo${c.id}`, 4, 12),
        apply: { command: "meta.campaign.update", payload: { campaignId: c.id, changes: { advantageCampaignBudget: true, budget: { type: "DAILY", amount: r2(sets.reduce((a, s) => a + (s.budget?.amount ?? 0), 0)) } }, asDraft: false } },
      });
    }
    if (OBJECTIVES[c.objective].advantagePlusEligible && c.advantageState.state === "DISABLED" && !c.advantagePlusSetup && sets.length) {
      out.push({ type: "MIGRATE_TO_ADVANTAGE_PLUS", level: "campaign", entityId: c.id, body: `Turn on Advantage+ for "${c.name}" to use Advantage+ campaign budget, audience and placements together.`, estimatedImpact: impact(seed, `mig${c.id}`, 6, 14), apply: { command: "meta.campaign.migrateToAdvantagePlus", payload: { campaignId: c.id, mode: "migrate" } } });
    }
    const weak = sets.filter((s) => PERFORMANCE_GOALS[s.performanceGoal].learningPhase && s.learning.eventsLast7d < 50);
    if (weak.length >= 3) {
      out.push({ type: "CONSOLIDATE_AD_SETS", level: "campaign", entityId: c.id, body: `${weak.length} ad sets in "${c.name}" each get fewer than 50 optimization events a week. Combining similar ad sets helps them exit the learning phase.`, estimatedImpact: impact(seed, `cons${c.id}`, 8, 20), apply: null });
    }
  }

  const overlapKey = (s: MetaAdSet) => JSON.stringify(s.audience.locations.include.map((l) => l.key).sort());
  const overlapCount = new Map<string, number>();
  for (const { s } of activeSets) overlapCount.set(overlapKey(s), (overlapCount.get(overlapKey(s)) ?? 0) + 1);

  for (const { c, s } of activeSets) {
    if (!s.audience.advantageAudience) {
      out.push({ type: "ADVANTAGE_PLUS_AUDIENCE", level: "adset", entityId: s.id, body: `Use Advantage+ audience in "${s.name}". Your audience choices become suggestions, and delivery can find more people likely to respond.`, estimatedImpact: impact(seed, `aud${s.id}`, 5, 15), apply: { command: "meta.adset.update", payload: { adSetId: s.id, changes: { audience: { ...s.audience, advantageAudience: true } }, asDraft: false } } });
    }
    if (s.placements.mode === "manual") {
      out.push({ type: "ADVANTAGE_PLUS_PLACEMENTS", level: "adset", entityId: s.id, body: `Use Advantage+ placements in "${s.name}" so your budget can go to the placements where it's likely to perform best.`, estimatedImpact: impact(seed, `pl${s.id}`, 4, 11), apply: { command: "meta.adset.update", payload: { adSetId: s.id, changes: { placements: { ...s.placements, mode: "advantage", platforms: [], positions: [] } }, asDraft: false } } });
    }
    if (s.learning.phase === "learning_limited") {
      const fix = s.issues.find((i) => i.code === "LEARNING_LIMITED")?.fix;
      out.push({ type: "FIX_LEARNING_LIMITED", level: "adset", entityId: s.id, body: `"${s.name}" is Learning limited. ${s.issues.find((i) => i.code === "LEARNING_LIMITED")?.message ?? ""}`.trim(), estimatedImpact: impact(seed, `ll${s.id}`, 10, 25), apply: fix ? { command: fix.command, payload: fix.payload } : null });
    }
    const rb = resolveBudget(c, s);
    const bidIssue = s.issues.find((i) => i.code === "BID_TOO_LOW");
    if (bidIssue && rb.bidStrategy !== "LOWEST_COST_WITHOUT_CAP") {
      out.push({ type: "REMOVE_COST_CAP", level: "adset", entityId: s.id, body: `"${s.name}" is entering fewer auctions because of its bid strategy. Raise or remove your ${rb.bidStrategy === "LOWEST_COST_WITH_MIN_ROAS" ? "ROAS goal" : "cost per result goal"} to get more results.`, estimatedImpact: impact(seed, `bid${s.id}`, 20, 60, "more results"), apply: bidIssue.fix ? { command: bidIssue.fix.command, payload: bidIssue.fix.payload } : null });
    }
    if (rb.level === "adset" && rb.budget?.type === "DAILY" && s.delivery.budgetExhaustedToday && s.learning.phase === "success") {
      const prof = adSetProfile(state, c, s, today);
      const next = r2(rb.budget.amount * 1.2);
      if (prof && prof.trackingOk) out.push({ type: "RAISE_BUDGET", level: "adset", entityId: s.id, body: `"${s.name}" spends its full budget and is getting results efficiently. Increase the budget to ${formatMoney(next)} to get more results.`, estimatedImpact: impact(seed, `rb${s.id}`, 12, 22, "more results"), apply: { command: "meta.adset.update", payload: { adSetId: s.id, changes: { budget: { type: "DAILY", amount: next } }, asDraft: false } } });
    }
    if (!s.audience.advantageAudience && (overlapCount.get(overlapKey(s)) ?? 0) >= 3) {
      out.push({ type: "DUPLICATE_AUDIENCE_OVERLAP", level: "adset", entityId: s.id, body: `"${s.name}" targets the same people as other ad sets in your account, so they compete in the same auctions.`, estimatedImpact: null, apply: null });
    }
    const ads = (tree.adsByAdSet.get(s.id) ?? []).filter((a) => a.publishedAt && a.status === "ACTIVE");
    for (const ad of ads) {
      if (s.placements.mode === "advantage" && !adHas916(state, ad) && ad.creative.format !== "CATALOG" && ad.creative.format !== "EXISTING_POST") {
        out.push({ type: "ADD_REELS_ASSETS", level: "ad", entityId: ad.id, body: `Add 9:16 media to "${ad.name}" so it fills the screen in Stories and Reels.`, estimatedImpact: impact(seed, `916${ad.id}`, 3, 9), apply: null });
      }
      if (!Object.values(ad.creative.enhancements).some(Boolean) && (ad.creative.format === "SINGLE_IMAGE" || ad.creative.format === "SINGLE_VIDEO" || ad.creative.format === "CAROUSEL")) {
        out.push({ type: "ADVANTAGE_PLUS_CREATIVE", level: "ad", entityId: ad.id, body: `Turn on Advantage+ creative enhancements for "${ad.name}" to show each person the version they're most likely to respond to.`, estimatedImpact: impact(seed, `enh${ad.id}`, 2, 8), apply: { command: "meta.ad.update", payload: { adId: ad.id, changes: { creative: { ...ad.creative, enhancements: { ...ad.creative.enhancements, visual_touch_ups: true, text_improvements: true, enhance_cta: true } } }, asDraft: false } } });
      }
    }
    if (ads.filter((a) => a.creative.format === "SINGLE_IMAGE").length >= 3) {
      out.push({ type: "FLEXIBLE_FORMAT", level: "adset", entityId: s.id, body: `"${s.name}" has several single image ads. Use the flexible format so we can show the best format and creative to each person.`, estimatedImpact: impact(seed, `flex${s.id}`, 3, 10), apply: null });
    }
  }

  // Account level: Conversions API and event match quality for website conversion ad sets.
  const datasets = new Map<string, { name: string; eventName: string }>();
  for (const { s } of activeSets) {
    if (!PERFORMANCE_GOALS[s.performanceGoal].requiresConversionEvent) continue;
    const ds = datasetForAdSet(state, s);
    if (ds && s.conversionEvent) datasets.set(ds.id, { name: ds.name, eventName: s.conversionEvent.eventName });
  }
  for (const [id, info] of datasets) {
    const ds = state.meta.datasets[id]!;
    const hasServer = ds.connections.some((c) => c.status === "active" && ["conversions_api", "conversions_api_gateway", "partner_integration"].includes(c.method));
    if (!hasServer) {
      out.push({ type: "CONVERSIONS_API", level: "account", entityId: null, body: `Set up the Conversions API for "${info.name}" to send events from your server. It helps measure conversions that browsers miss.`, estimatedImpact: impact(seed, `capi${id}`, 8, 19), apply: { command: "meta.dataset.setupConnection", payload: { datasetId: id, method: "conversions_api_gateway" } } });
    }
    const emq = ds.emq[info.eventName];
    if (emq !== undefined && emq < 6) {
      out.push({ type: "IMPROVE_EMQ", level: "account", entityId: null, body: `Event match quality for ${info.eventName} in "${info.name}" is ${emq.toFixed(1)}/10. Send more customer information parameters (like email and phone) to improve it.`, estimatedImpact: impact(seed, `emq${id}`, 3, 9), apply: null });
    }
  }
  return out;
}

/** Daily: refresh recommendations and the opportunity score for every Meta ad account. */
export function refreshRecommendations(draft: SimState, ctx: Ctx, tree: MetaTree) {
  const now = ctx.now;
  for (const acct of Object.values(draft.accounts)) {
    if (acct.platform !== "meta") continue;
    const settings = draft.meta.accounts[acct.id];
    if (!settings) continue;
    const cands = candidatesFor(draft, tree, acct.id);
    const existing = Object.values(draft.meta.recommendations).filter((r) => r.accountId === acct.id);
    const key = (t: string, id: string | null, body?: string) => `${t}|${id ?? ""}|${t === "CONVERSIONS_API" || t === "IMPROVE_EMQ" ? body ?? "" : ""}`;
    const wanted = new Set(cands.map((c) => key(c.type, c.entityId, c.body)));
    for (const r of existing) {
      if (r.status === "active" && (!wanted.has(key(r.type, r.entityId, r.body)) || r.expiresAt <= now)) r.status = "expired";
    }
    for (const c of cands) {
      const k = key(c.type, c.entityId, c.body);
      const prev = existing.filter((r) => key(r.type, r.entityId, r.body) === k);
      const active = prev.find((r) => r.status === "active");
      if (active) {
        active.body = c.body;
        active.apply = c.apply;
        active.expiresAt = addHours(now, 24 * 7);
        continue;
      }
      if (prev.some((r) => r.status === "dismissed" && hoursBetween(r.createdAt, now) < 24 * 30)) continue;
      if (prev.some((r) => r.status === "applied" && hoursBetween(r.createdAt, now) < 24 * 7)) continue;
      const info = RECOMMENDATION_TYPES[c.type];
      const id = newMetaId(draft, ctx, "recommendation");
      draft.meta.recommendations[id] = { id, accountId: acct.id, type: c.type, level: c.level, entityId: c.entityId, title: c.title ?? info.title, body: c.body, points: info.points, estimatedImpact: c.estimatedImpact, apply: c.apply, status: "active", createdAt: now, expiresAt: addHours(now, 24 * 7), dismissReason: null };
    }
    // Keep storage bounded: drop old non-active recommendations.
    for (const r of Object.values(draft.meta.recommendations)) {
      if (r.accountId === acct.id && r.status !== "active" && hoursBetween(r.createdAt, now) > 24 * 45) delete draft.meta.recommendations[r.id];
    }
    const points = Object.values(draft.meta.recommendations).filter((r) => r.accountId === acct.id && r.status === "active").reduce((a, r) => a + r.points, 0);
    settings.opportunityScore = { score: Math.max(OPPORTUNITY_SCORE.min, Math.min(OPPORTUNITY_SCORE.max, OPPORTUNITY_SCORE.max - points)), updatedAt: now };
  }
}
