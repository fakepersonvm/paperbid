// OWNER: google-delivery. Recommendations list, optimization score breakdown, experiment results, budget pacing and
// Ad Preview and Diagnosis.

import { z } from "zod";
import { addDays, dayOfWeek } from "../../core/time.ts";
import type { SimState } from "../../core/types.ts";
import { formatMoney, formatKeyword } from "../model.ts";
import { RECOMMENDATION_CATEGORIES, RECOMMENDATION_TYPES, OPTIMIZATION_SCORE } from "../spec/recommendations.ts";
import { DEVICES } from "../spec/targeting.ts";
import type { Device, GoogleRecommendation } from "../types.ts";
import { evalLadder } from "../delivery/auction.ts";
import { brandOf, isLocalBrand, locationCoverage, scheduleAt } from "../delivery/context.ts";
import { computeResult } from "../delivery/experiments.ts";
import { blockedBy, keywordMatches, normQuery } from "../delivery/matching.ts";
import { deliverableCampaigns, getPlan, negativeRules } from "../delivery/plan.ts";
import { accountBlockers } from "../delivery/serve.ts";
import { peekBudgetRt, peekCampaignRt, daysInMonth, dayOfMonth } from "../delivery/util.ts";
import { accountDate, accountHour } from "../../core/clock.ts";

function recCopy(r: GoogleRecommendation): { title: string; description: string } {
  const spec = RECOMMENDATION_TYPES[r.type];
  let target = "";
  if (r.payload.kind === "TARGET") target = r.payload.field === "targetCpa" ? formatMoney(r.payload.recommended) : `${Math.round(r.payload.recommended * 100)}%`;
  let description = spec.description.replace("{target}", target);
  if (r.payload.kind === "BUDGET") description = `${spec.description} Recommended budget: ${formatMoney(r.payload.recommendedAmount)}/day (currently ${formatMoney(r.payload.currentAmount)}/day).`;
  return { title: spec.title, description };
}

export const recsSchema = z.object({
  customerId: z.string(),
  campaignId: z.string().optional(),
  category: z.enum(RECOMMENDATION_CATEGORIES.map((c) => c.id) as [string, ...string[]]).optional(),
  status: z.enum(["ACTIVE", "APPLIED", "DISMISSED", "EXPIRED", "ALL"]).default("ACTIVE"),
});

export function runRecommendations(state: SimState, p: z.infer<typeof recsSchema>) {
  const cust = state.google.customers[p.customerId];
  const recs = Object.values(state.google.recommendations)
    .filter((r) => r.customerId === p.customerId && (p.status === "ALL" || r.status === p.status) && (!p.campaignId || r.campaignId === p.campaignId || r.campaignId === null))
    .filter((r) => !p.category || RECOMMENDATION_TYPES[r.type].category === p.category)
    .sort((a, b) => b.scoreUplift - a.scoreUplift || (a.id < b.id ? -1 : 1));
  const rows = recs.map((r) => {
    const spec = RECOMMENDATION_TYPES[r.type];
    const copy = recCopy(r);
    return {
      id: r.id,
      type: r.type,
      category: spec.category,
      categoryLabel: RECOMMENDATION_CATEGORIES.find((c) => c.id === spec.category)?.label ?? spec.category,
      title: copy.title,
      description: copy.description,
      applyLabel: spec.applyLabel,
      scoreUplift: r.scoreUplift,
      campaignId: r.campaignId,
      campaignName: r.campaignId ? (state.google.campaigns[r.campaignId]?.name ?? "") : null,
      adGroupId: r.adGroupId,
      payload: r.payload,
      impact: r.impact,
      status: r.status,
      autoApplied: r.autoApplied,
      autoApplyEligible: spec.autoApplyEligible,
      autoApplyOn: cust?.autoApplyRecommendationTypes.includes(r.type) ?? false,
      createdAt: r.createdAt,
    };
  });
  const byCategory = RECOMMENDATION_CATEGORIES.map((c) => ({ id: c.id, label: c.label, count: rows.filter((r) => r.category === c.id).length, uplift: Math.round(rows.filter((r) => r.category === c.id).reduce((s, r) => s + r.scoreUplift, 0) * 10) / 10 }));
  return { optimizationScore: p.campaignId ? (state.google.campaigns[p.campaignId]?.serving.optimizationScore ?? null) : (cust?.optimizationScore ?? null), categories: byCategory, recommendations: rows };
}

export const optScoreSchema = z.object({ customerId: z.string(), campaignId: z.string().optional() });

export function runOptimizationScore(state: SimState, p: z.infer<typeof optScoreSchema>) {
  const g = state.google;
  const campaigns = Object.values(g.campaigns).filter((c) => c.customerId === p.customerId && (!p.campaignId || c.id === p.campaignId) && c.serving.optimizationScore !== null);
  const active = Object.values(g.recommendations).filter((r) => r.customerId === p.customerId && r.status === "ACTIVE" && (!p.campaignId || r.campaignId === p.campaignId || r.campaignId === null));
  return {
    score: p.campaignId ? (g.campaigns[p.campaignId]?.serving.optimizationScore ?? null) : (g.customers[p.customerId]?.optimizationScore ?? null),
    aggregation: OPTIMIZATION_SCORE.accountAggregation,
    eligibleCampaignTypes: OPTIMIZATION_SCORE.campaignTypes,
    campaigns: campaigns.map((c) => ({ id: c.id, name: c.name, type: c.type, score: c.serving.optimizationScore })),
    byCategory: RECOMMENDATION_CATEGORIES.map((cat) => ({ id: cat.id, label: cat.label, uplift: Math.round(active.filter((r) => RECOMMENDATION_TYPES[r.type].category === cat.id).reduce((s, r) => s + r.scoreUplift, 0) * 10) / 10 })),
    note: "Optimization score is an estimate of how well your account is set to perform. Applying or dismissing recommendations raises it.",
  };
}

export const experimentResultsSchema = z.object({ experimentId: z.string() });

export function runExperimentResults(state: SimState, p: z.infer<typeof experimentResultsSchema>) {
  const e = state.google.experiments[p.experimentId];
  if (!e) return { error: "Experiment not found" };
  const result = e.status === "ENABLED" || e.status === "ENDED" || e.status === "PROMOTED" || e.status === "GRADUATED" ? (e.result ?? computeResult(state, e)) : null;
  const verdictLabel: Record<string, string> = {
    NOT_ENOUGH_DATA: "Not enough data yet. Results usually need at least 7 days and enough conversions.",
    DIRECTIONAL: "Directional result (80% confidence)",
    SIGNIFICANT_WIN: "Statistically significant: the trial performed better",
    SIGNIFICANT_LOSS: "Statistically significant: the trial performed worse",
    NO_DIFFERENCE: "No significant difference",
  };
  return { experimentId: e.id, name: e.name, status: e.status, baseCampaignId: e.baseCampaignId, trialCampaignId: e.trialCampaignId, trafficSplitPercent: e.trafficSplitPercent, startDate: e.startDate, endDate: e.endDate, result, verdictLabel: result ? verdictLabel[result.verdict] : null };
}

export const pacingSchema = z.object({ customerId: z.string(), budgetIds: z.array(z.string()).optional() });

export function runBudgetPacing(state: SimState, p: z.infer<typeof pacingSchema>) {
  const g = state.google;
  const today = accountDate(state, p.customerId);
  const daysLeft = daysInMonth(today) - dayOfMonth(today);
  const out = [];
  for (const b of Object.values(g.budgets)) {
    if (b.customerId !== p.customerId || b.status === "REMOVED" || (p.budgetIds && !p.budgetIds.includes(b.id))) continue;
    const rt = peekBudgetRt(state, b.id);
    const camps = Object.values(g.campaigns).filter((c) => c.budgetId === b.id && c.status !== "REMOVED");
    const hist = camps.flatMap((c) => peekCampaignRt(state, c.id)?.hist ?? []);
    const byDay = new Map<string, number>();
    for (const h of hist) byDay.set(h[0], (byDay.get(h[0]) ?? 0) + h[1]);
    const last7 = [...byDay.entries()].filter(([d]) => d >= addDays(today, -7) && d < today);
    const avg7 = last7.length ? last7.reduce((s, [, v]) => s + v, 0) / last7.length : (b.amount ?? 0);
    const spentMonth = rt?.month === today.slice(0, 7) ? rt.spentMonth : 0;
    const monthLimit = rt?.month === today.slice(0, 7) ? rt.monthLimit : (b.amount ?? 0) * 30.4;
    const projected = Math.min(monthLimit || Infinity, spentMonth + avg7 * daysLeft);
    out.push({
      budgetId: b.id,
      name: b.name,
      period: b.period,
      amount: b.amount,
      totalAmount: b.totalAmount,
      shared: b.explicitlyShared,
      campaigns: camps.map((c) => ({ id: c.id, name: c.name })),
      spentToday: rt?.day === today ? rt.spentDay : 0,
      dailyMax: b.period === "DAILY" ? Math.round((b.amount ?? 0) * 2 * 100) / 100 : null,
      spentThisMonth: Math.round(spentMonth * 100) / 100,
      monthlyLimit: b.period === "DAILY" ? Math.round(monthLimit * 100) / 100 : null,
      spentTotal: rt?.spentTotal ?? 0,
      projectedMonthSpend: Math.round(projected * 100) / 100,
      limitedDaysLast30: rt?.limitedDays.length ?? 0,
      limited: b.serving.limited,
      recommendedAmount: b.serving.recommendedAmount,
      recommendedImpact: b.serving.recommendedImpact,
      daily: [...byDay.entries()].sort().slice(-30).map(([date, spend]) => ({ date, spend: Math.round(spend * 100) / 100 })),
      note: b.period === "DAILY" ? "You can be charged up to 2x your average daily budget on a day, but no more than 30.4x your average daily budget in a month." : "Campaign total budgets spend over the campaign's run and never exceed the total.",
    });
  }
  return { budgets: out };
}

export const adPreviewSchema = z.object({
  customerId: z.string(),
  query: z.string().min(1).describe("Search term to preview, e.g. \"rain jacket women\"."),
  geoTargetConstantId: z.number().optional(),
  device: z.enum(["MOBILE", "DESKTOP", "TABLET"]).default("MOBILE"),
  languageConstantId: z.number().optional(),
});

export function runAdPreview(state: SimState, p: z.infer<typeof adPreviewSchema>) {
  const q = normQuery(p.query);
  const brand = brandOf(state, p.customerId);
  const g = state.google;
  const today = accountDate(state, p.customerId);
  const reasons: Array<{ code: string; message: string; campaignId?: string; adGroupId?: string; keyword?: string }> = [];
  if (!brand || !g.customers[p.customerId]) return { status: "NOT_SHOWING", message: "Account not found", reasons };
  const acctBlock = accountBlockers(state, p.customerId);
  for (const b of acctBlock) reasons.push({ code: b, message: b === "ACCOUNT_OUT_OF_FUNDS" ? "Your account has no funds. Add funds in Billing." : b === "ADVERTISER_VERIFICATION_OVERDUE" ? "Advertiser verification is overdue." : "Your account can't run ads right now." });
  const plan = getPlan(state, p.customerId, today);
  let best: { campaignId: string; groupId: string; key: string; criterionId: string; mt: string; show: number; top: number; cpBlockers: string[] } | null = null;
  const hour = accountHour(state, p.customerId);
  const dow = dayOfWeek(today);
  for (const cp of plan?.campaigns ?? []) {
    const c = g.campaigns[cp.id]!;
    for (const u of cp.units) {
      const pq = u.queries.find((x) => x.q === q);
      if (!pq) continue;
      const bl: string[] = [...c.serving.blockers];
      const sched = scheduleAt(cp.targeting, dow, hour);
      if (sched.f <= 0) bl.push("OUTSIDE_AD_SCHEDULE");
      if (cp.targeting.device[p.device as Device].share <= 0) bl.push("DEVICE_EXCLUDED");
      if (p.geoTargetConstantId && cp.targeting.locationIds.length && !cp.targeting.locationIds.some((id) => id === p.geoTargetConstantId || locationCoverage(p.geoTargetConstantId!, id, isLocalBrand(brand)) >= 0.99)) bl.push("LOCATION_NOT_TARGETED");
      const rt = peekCampaignRt(state, cp.id);
      if (rt && rt.targetToday > 0 && rt.spentToday >= rt.targetToday * 0.98) bl.push("BUDGET");
      const bid = u.maxCpc ?? u.refBid * (rt?.lambda ?? 1);
      const o = evalLadder(plan!.field.ladders[u.tier]!, (bid * u.q) / u.refBid);
      if (!best || o.show > best.show) best = { campaignId: cp.id, groupId: u.groupId, key: u.key, criterionId: u.criterionId, mt: pq.mt, show: o.show, top: o.top, cpBlockers: bl };
    }
  }
  if (best) {
    const c = g.campaigns[best.campaignId]!;
    const kw = g.adGroupCriteria[best.criterionId];
    const kt = kw?.target.kind === "KEYWORD" ? kw.target : null;
    const ad = Object.values(g.ads).find((a) => a.adGroupId === best!.groupId && a.status === "ENABLED");
    const heads = (ad as { headlines?: Array<{ text: string }> } | undefined)?.headlines?.slice(0, 3).map((h) => h.text) ?? [];
    const base = { campaign: { id: c.id, name: c.name }, adGroup: { id: best.groupId, name: g.adGroups[best.groupId]?.name ?? g.assetGroups[best.groupId]?.name ?? "" }, keyword: kt ? formatKeyword(kt.text, kt.matchType) : best.key.startsWith("PMAX") ? "Performance Max" : "AI Max (keywordless)", matchType: best.mt, preview: { headlines: heads, displayUrl: brand.identity.domain, device: DEVICES.find((d) => d.id === p.device)?.label } };
    const blockers = [...acctBlock, ...best.cpBlockers];
    if (blockers.length) {
      for (const b of best.cpBlockers) reasons.push({ code: b, message: blockerMessage(b), campaignId: c.id });
      return { status: "NOT_SHOWING", message: "Your ad isn't showing right now", reasons, ...base };
    }
    if (best.show < 0.3) {
      reasons.push({ code: "LOW_AD_RANK", message: "Your ad isn't showing often because its Ad Rank is low. Improve your ad quality or raise your bid.", campaignId: c.id, keyword: base.keyword });
      return { status: "NOT_SHOWING", message: "Your ad isn't showing on this search term right now", reasons, ...base };
    }
    return { status: "SHOWING", message: best.top > best.show * 0.5 ? "Your ad is showing: top of page" : "Your ad is showing: bottom of page", showProbability: Math.round(best.show * 100) / 100, reasons, ...base };
  }
  // Not matched: explain why.
  for (const c of deliverableCampaigns(state, p.customerId, today)) {
    if (c.type !== "SEARCH") continue;
    const negs = negativeRules(state, g.customers[p.customerId]!, c);
    for (const k of Object.values(g.adGroupCriteria)) {
      if (k.campaignId !== c.id || k.negative || k.status !== "ENABLED" || k.target.kind !== "KEYWORD") continue;
      if (!keywordMatches(brand, q, k.target.text, k.target.matchType)) continue;
      const blocked = blockedBy(q, [...negs.campaign, ...(negs.byGroup.get(k.adGroupId) ?? [])]);
      if (blocked) {
        reasons.push({ code: "NEGATIVE_KEYWORD", message: `Your ad isn't showing because of a negative keyword: ${formatKeyword(blocked.text, blocked.matchType)} (${blocked.level === "AD_GROUP" ? "ad group" : blocked.level === "ACCOUNT" ? "account" : blocked.level === "SHARED_LIST" ? "negative keyword list" : "campaign"}).`, campaignId: c.id, adGroupId: k.adGroupId, keyword: formatKeyword(k.target.text, k.target.matchType) });
      } else {
        const ag = g.adGroups[k.adGroupId];
        if (ag?.status !== "ENABLED") reasons.push({ code: "AD_GROUP_PAUSED", message: "The ad group is paused.", campaignId: c.id, adGroupId: k.adGroupId });
        else reasons.push({ code: "NO_ELIGIBLE_ADS", message: "The ad group has no eligible ads (ads may be under review or disapproved).", campaignId: c.id, adGroupId: k.adGroupId });
      }
    }
  }
  if (!reasons.length) reasons.push({ code: "NO_MATCHING_KEYWORD", message: "Your ad isn't showing because none of your keywords match this search term. Add keywords or use broad match." });
  return { status: "NOT_SHOWING", message: "Your ad isn't showing", reasons };
}

function blockerMessage(b: string): string {
  const m: Record<string, string> = {
    OUTSIDE_AD_SCHEDULE: "Your ad schedule doesn't include this time.",
    DEVICE_EXCLUDED: "This device is excluded (-100% bid adjustment).",
    LOCATION_NOT_TARGETED: "This location isn't targeted by the campaign.",
    BUDGET: "Your campaign has used its budget for today.",
    ACCOUNT_OUT_OF_FUNDS: "Your account has no funds.",
    ADVERTISER_VERIFICATION_OVERDUE: "Advertiser verification is overdue, so your account is paused. Complete it in Billing > Advertiser verification.",
    MONTHLY_LIMIT_REACHED: "Your campaign reached its monthly spending limit.",
    TOTAL_BUDGET_EXHAUSTED: "Your campaign spent its total budget.",
    MERCHANT_CENTER_SUSPENDED: "Your Merchant Center account is suspended.",
    NO_APPROVED_PRODUCTS: "No approved products.",
  };
  return m[b] ?? b;
}
