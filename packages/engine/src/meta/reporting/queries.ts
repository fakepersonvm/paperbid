// OWNER: meta delivery team. Reporting queries other than meta.insights (see reporting/index.ts for
// the catalog). Pure reads.

import { z } from "zod";
import { createRng, hash } from "../../core/rng.ts";
import { SimFailure, type SimState } from "../../core/types.ts";
import { addHours, dateRange } from "../../core/time.ts";
import { accountDate } from "../../core/clock.ts";
import { addDays } from "../delivery/util.ts";
import { activeIncidents } from "../../chaos/index.ts";
import type { MetaAdSet, MetaAudienceTargeting, MetaCampaign, MetaPlacementSettings } from "../types.ts";
import { computeDeliveryStatus, defaultAttribution, defaultAudience, defaultPlacements, emptyDeliveryRuntime, emptyLearningState, getAdSet, getMetaAdAccount, metaError, resolveBudget, withDraft } from "../model.ts";
import { LEARNING_LIMITED_REASONS, LEARNING_MESSAGES, LEARNING_PHASE, LEARNING_STATUS_LABELS } from "../spec/learning.ts";
import { DATASET_DIAGNOSTICS, emqMeetsRecommendation } from "../spec/events.ts";
import { PERFORMANCE_GOALS, CONVERSION_LOCATION_LABELS } from "../spec/objectives.ts";
import { estimateAudienceSize } from "../delivery/audience.ts";
import { adSetProfile, buildProfile } from "../delivery/profile.ts";
import { brandForAccount } from "../delivery/cache.ts";
import { windowReach } from "../delivery/reach.ts";
import { bidEffect, metaTree, pastImpressions } from "../delivery/deliver.ts";
import { computeExperimentResults } from "../delivery/experiments.ts";
import { isPrepaid } from "../delivery/billing.ts";
import { aggregate } from "./aggregate.ts";
import { adSetResultLabel, columnValue, resultLabel } from "./columns.ts";
import { scaleEffect } from "../delivery/scale.ts";
import { resolveRange, runInsights, insightsSchema } from "./insights.ts";
import { r2 } from "../delivery/util.ts";

const notFound = (id: string, field: string) => new SimFailure(metaError("notFound", { id }, { field }));

// ---------------------------------------------------------------------------------------------
// meta.insights.timeseries
// ---------------------------------------------------------------------------------------------

export const timeseriesSchema = insightsSchema.extend({
  metric: z.string().describe("Column id or metric key to chart, e.g. results, spend, cost_per_result, purchases@7d_click."),
  metrics: z.array(z.string()).optional().describe("Several metrics at once (overrides metric)."),
});

export function timeseries(state: SimState, p: z.infer<typeof timeseriesSchema>) {
  const metrics = p.metrics?.length ? p.metrics : [p.metric];
  const res = runInsights(state, { ...p, level: "account", timeIncrement: 1, breakdowns: [], fields: metrics, includeEmpty: false });
  const range = resolveRange(state, p);
  const byDate = new Map(res.rows.map((r) => [r.dateStart, r]));
  const points = dateRange(range.since, range.until).map((date) => {
    const row = byDate.get(date);
    const values: Record<string, number | null> = {};
    for (const m of metrics) {
      const v = row?.values[m];
      values[m] = typeof v === "number" ? v : row ? null : 0;
    }
    return { date, value: values[metrics[0]!] ?? 0, values };
  });
  return { accountId: p.accountId, metric: metrics[0], metrics, dateStart: range.since, dateStop: range.until, points, summary: res.summary.values };
}

// ---------------------------------------------------------------------------------------------
// meta.account.overview
// ---------------------------------------------------------------------------------------------

export const overviewSchema = z.object({ accountId: z.string(), datePreset: insightsSchema.shape.datePreset, timeRange: insightsSchema.shape.timeRange });

export function accountOverview(state: SimState, p: z.infer<typeof overviewSchema>) {
  const acct = getMetaAdAccount(state, p.accountId);
  const settings = state.meta.accounts[p.accountId] ?? null;
  const range = resolveRange(state, { accountId: p.accountId, datePreset: p.datePreset ?? "last_7d", timeRange: p.timeRange });
  const days = dateRange(range.since, range.until).length;
  const prev = { since: addDays(range.since, -days), until: addDays(range.since, -1) };
  const cur = aggregate(state, { accountId: p.accountId, since: range.since, until: range.until });
  const before = aggregate(state, { accountId: p.accountId, since: prev.since, until: prev.until });
  const card = (id: string) => {
    const v = columnValue(cur, id);
    const pv = columnValue(before, id);
    return { id, value: v, previous: pv, change: typeof v === "number" && typeof pv === "number" && pv ? Math.round(((v - pv) / pv) * 1000) / 10 : null };
  };
  const top = runInsights(state, { ...insightsSchema.parse({ accountId: p.accountId }), datePreset: p.datePreset ?? "last_7d", timeRange: p.timeRange, level: "campaign", fields: ["name", "delivery", "results", "cost_per_result", "spend", "impressions", "reach"], sort: { field: "spend", direction: "desc" }, limit: 5 });
  const series = timeseries(state, { ...insightsSchema.parse({ accountId: p.accountId }), datePreset: p.datePreset ?? "last_7d", timeRange: p.timeRange, metric: "spend", metrics: ["spend", "results", "impressions", "link_clicks"] });
  const tree = metaTree(state);
  const learning = { learning: 0, learning_limited: 0, active: 0, not_delivering: 0 };
  const issues: { level: string; id: string; name: string; code: string; title: string; severity: string; message: string }[] = [];
  for (const c of tree.campaignsByAccount.get(p.accountId) ?? []) {
    if (!c.publishedAt || c.status === "DELETED") continue;
    for (const i of c.issues) issues.push({ level: "campaign", id: c.id, name: c.name, code: i.code, title: i.title, severity: i.severity, message: i.message });
    for (const s of tree.adSetsByCampaign.get(c.id) ?? []) {
      if (!s.publishedAt || s.status === "DELETED") continue;
      const st = computeDeliveryStatus(state, "adset", s.id)?.status;
      if (st === "learning") learning.learning++;
      else if (st === "learning_limited") learning.learning_limited++;
      else if (st === "active" || st === "with_issues") learning.active++;
      else if (st === "not_delivering" || st === "error") learning.not_delivering++;
      for (const i of s.issues) issues.push({ level: "adset", id: s.id, name: s.name, code: i.code, title: i.title, severity: i.severity, message: i.message });
      for (const a of tree.adsByAdSet.get(s.id) ?? []) if (a.publishedAt && a.status !== "DELETED") for (const i of a.issues) issues.push({ level: "ad", id: a.id, name: a.name, code: i.code, title: i.title, severity: i.severity, message: i.message });
    }
  }
  const recs = Object.values(state.meta.recommendations).filter((r) => r.accountId === p.accountId && r.status === "active");
  const limit = settings?.spendingLimit ?? null;
  const spentSinceReset = r2(acct.amountSpent - (settings?.spendingLimitBaseline ?? 0));
  return {
    account: { id: acct.id, name: acct.name, status: acct.status, balance: acct.balance, amountSpent: acct.amountSpent, currency: acct.currency, timezone: acct.timezone },
    dateStart: range.since,
    dateStop: range.until,
    cards: ["spend", "results", "impressions", "reach", "link_clicks", "ctr_link", "cpm", "cost_per_result", "purchase_roas"].map(card),
    resultType: resultLabel(cur, Object.values(state.meta.adSets).filter((s) => s.accountId === p.accountId && s.publishedAt)),
    chart: series.points,
    topCampaigns: top.rows,
    opportunityScore: settings?.opportunityScore ?? { score: 0, updatedAt: null },
    recommendationsCount: recs.length,
    recommendationPoints: recs.reduce((a, r) => a + r.points, 0),
    learning,
    issues: [...(settings?.accountQuality.issues ?? []).map((i) => ({ level: "account", id: acct.id, name: acct.name, code: i.code, title: i.title, severity: i.severity, message: i.message })), ...issues],
    spendingLimit: limit === null ? null : { limit, spent: spentSinceReset, remaining: r2(Math.max(0, limit - spentSinceReset)), percent: Math.round((spentSinceReset / limit) * 1000) / 10 },
    spendToday: settings?.runtime.spendTodayDate === accountDate(state, acct.id) ? settings.runtime.spendToday : 0,
    notices: activeIncidents(state, "meta").filter((i) => i.banner).map((i) => i.banner!),
  };
}

// ---------------------------------------------------------------------------------------------
// meta.estimate.audience / meta.estimate.dailyResults
// ---------------------------------------------------------------------------------------------

export const estimateAudienceSchema = z.object({
  accountId: z.string(),
  targeting: z.looseObject({}).describe("MetaAudienceTargeting (partial is fine; missing fields use Ads Manager defaults)."),
  specialAdCategories: z.array(z.string()).default([]),
  placements: z.looseObject({}).optional().describe("MetaPlacementSettings (partial)."),
});

function fullTargeting(state: SimState, accountId: string, t: Record<string, unknown>): MetaAudienceTargeting {
  const brand = brandForAccount(state, accountId);
  const country = brand?.meta.countries[0]?.code ?? "US";
  const base = defaultAudience(country);
  const merged = { ...base, ...(t as Partial<MetaAudienceTargeting>) };
  merged.locations = { ...base.locations, ...((t.locations as Partial<MetaAudienceTargeting["locations"]>) ?? {}) };
  return merged;
}

export function estimateAudience(state: SimState, p: z.infer<typeof estimateAudienceSchema>) {
  getMetaAdAccount(state, p.accountId);
  const targeting = fullTargeting(state, p.accountId, p.targeting);
  const placements = p.placements ? ({ ...defaultPlacements(), ...(p.placements as Partial<MetaPlacementSettings>) } as MetaPlacementSettings) : null;
  const e = estimateAudienceSize(state, p.accountId, targeting, { specialAdCategories: p.specialAdCategories as never[], placements });
  return { lower: e.lower, upper: e.upper, breadth: e.breadth, tooNarrow: e.tooNarrow, label: e.label, warnings: e.warnings, display: e.tooNarrow ? "Below 1,000" : `${e.lower.toLocaleString("en-US")} - ${e.upper.toLocaleString("en-US")}` };
}

export const dailyResultsSchema = z.object({
  adSetId: z.string().optional().describe("Estimate a saved ad set (draft edits included)."),
  accountId: z.string().optional(),
  campaign: z.looseObject({}).optional().describe("Unsaved campaign values (objective, budget, bid strategy, advantageCampaignBudget...)."),
  adSet: z.looseObject({}).optional().describe("Unsaved ad set values (performanceGoal, budget, audience, placements, conversionEvent...)."),
});

function skeletonCampaign(accountId: string, now: string, v: Record<string, unknown>): MetaCampaign {
  return {
    id: "preview",
    accountId,
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
    draft: null,
    archivedAt: null,
    deletedAt: null,
    issues: [],
    duplicatedFrom: null,
    experimentId: null,
    name: "Preview",
    status: "ACTIVE",
    objective: "OUTCOME_SALES",
    buyingType: "AUCTION",
    specialAdCategories: [],
    specialAdCategoryCountries: [],
    advantagePlusSetup: false,
    advantageCampaignBudget: false,
    budget: null,
    bidStrategy: null,
    bidAmount: null,
    roasGoal: null,
    budgetSchedules: [],
    spendCap: null,
    catalogId: null,
    schedule: null,
    abTestEnabled: false,
    tags: [],
    advantageState: { state: "DISABLED", budget: "DISABLED", audience: "DISABLED", placement: "DISABLED" },
    lastSignificantEditAt: null,
    delivery: emptyDeliveryRuntime(),
    budgetAllocation: {},
    ...(v as Partial<MetaCampaign>),
  };
}

function skeletonAdSet(state: SimState, accountId: string, campaignId: string, now: string, v: Record<string, unknown>): MetaAdSet {
  const s = state.meta.accounts[accountId];
  const goal = (v.performanceGoal as MetaAdSet["performanceGoal"]) ?? "OFFSITE_CONVERSIONS";
  return {
    id: (v.id as string) ?? "preview",
    accountId,
    campaignId,
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
    draft: null,
    archivedAt: null,
    deletedAt: null,
    issues: [],
    duplicatedFrom: null,
    experimentId: null,
    name: "Preview",
    status: "ACTIVE",
    conversionLocation: "WEBSITE",
    performanceGoal: goal,
    conversionEvent: goal === "OFFSITE_CONVERSIONS" || goal === "VALUE" ? { datasetId: s?.defaultDatasetId ?? null, appId: null, eventName: "Purchase", customConversionId: null } : null,
    pageId: s?.defaultPageId ?? null,
    appId: null,
    messagingApps: [],
    budget: null,
    budgetSchedules: [],
    bidStrategy: null,
    bidAmount: null,
    roasGoal: null,
    billingEvent: "IMPRESSIONS",
    spendLimits: null,
    schedule: { startTime: now, endTime: null },
    dayparting: [],
    attribution: defaultAttribution(),
    placements: defaultPlacements(),
    frequencyCap: null,
    productSetId: null,
    dynamicCreative: false,
    dsaBeneficiary: null,
    dsaPayor: null,
    valueRuleSetId: null,
    learning: emptyLearningState(goal),
    delivery: emptyDeliveryRuntime(),
    audienceSize: null,
    pausedAt: null,
    ...(v as Partial<MetaAdSet>),
    audience: fullTargeting(state, accountId, (v.audience as Record<string, unknown>) ?? {}),
  };
}

export function estimateDailyResults(state: SimState, p: z.infer<typeof dailyResultsSchema>) {
  let campaign: MetaCampaign;
  let adSet: MetaAdSet;
  if (p.adSetId) {
    const saved = getAdSet(state, p.adSetId);
    adSet = withDraft(saved);
    const c = state.meta.campaigns[saved.campaignId];
    if (!c) throw notFound(saved.campaignId, "campaignId");
    campaign = { ...withDraft(c), ...(p.campaign as Partial<MetaCampaign> | undefined) };
    if (p.adSet) adSet = { ...adSet, ...(p.adSet as Partial<MetaAdSet>), audience: fullTargeting(state, adSet.accountId, { ...adSet.audience, ...((p.adSet as { audience?: object }).audience ?? {}) }) };
  } else {
    if (!p.accountId) throw new SimFailure(metaError("invalidParameter", { field: "accountId", reason: "accountId or adSetId is required" }, { field: "accountId" }));
    getMetaAdAccount(state, p.accountId);
    campaign = skeletonCampaign(p.accountId, state.now, p.campaign ?? {});
    adSet = skeletonAdSet(state, p.accountId, campaign.id, state.now, p.adSet ?? {});
  }
  const brand = brandForAccount(state, adSet.accountId);
  const goalInfo = PERFORMANCE_GOALS[adSet.performanceGoal];
  const unavailable = (reason: string) => ({ available: false as const, reason, resultLabel: goalInfo ? adSetResultLabel(adSet) : "Results", reach: null, results: null, impressions: null, dailySpend: null, costPerResult: null });
  if (!brand || !goalInfo) return unavailable("Estimated daily results aren't available for this ad set.");
  const rb = resolveBudget(campaign, adSet);
  if (!rb.budget || rb.budget.amount <= 0) return unavailable("Add a budget to see estimated daily results.");
  const prof = buildProfile(state, brand, campaign, adSet, accountDate(state, adSet.accountId));
  if (prof.audience.tooNarrow) return unavailable("Your audience is too narrow. Broaden your audience to see estimated daily results.");
  if (goalInfo.requiresConversionEvent && !prof.trackingOk) return unavailable("Estimated results aren't available because there's not enough data for your conversion event yet.");
  let daily = rb.budget.amount;
  if (rb.budget.type === "LIFETIME") {
    const sched = rb.level === "campaign" ? campaign.schedule ?? adSet.schedule : adSet.schedule;
    const days = sched.endTime ? Math.max(1, (Date.parse(sched.endTime) - Date.parse(sched.startTime)) / 86_400_000) : 1;
    daily = rb.budget.amount / days;
  }
  if (rb.level === "campaign") {
    const n = Object.values(state.meta.adSets).filter((s) => s.campaignId === campaign.id && s.status === "ACTIVE").length || 1;
    daily /= n;
  }
  // Bigger budgets reach less responsive people (diminishing returns, delivery/scale.ts).
  const scale = scaleEffect(daily, prof.cpm, prof.pool);
  const cpm = prof.cpm * scale.cpm * (adSet.learning.phase === "success" ? 1 : 1.14);
  const bid = bidEffect(rb, prof.expectedCpr, prof.valuePerResult);
  const capImp = prof.pool * 0.55 * bid.fraction;
  const imp = Math.min((daily / (cpm * bid.cpmMult)) * 1000, capImp);
  const spend = (imp * cpm * bid.cpmMult) / 1000;
  const reach = windowReach(imp, prof.pool, 1);
  const results = (imp / 1000) * prof.resultsPerMille * (["impressions", "reach"].includes(prof.resultMetric) ? 1 : scale.cvr) * (goalInfo.learningPhase && adSet.learning.phase !== "success" ? 1 / LEARNING_PHASE.learningCostPenalty : 1);
  const resultsCount = goalInfo.resultMetric === "reach" ? reach : results;
  const round = (n: number) => (n >= 1000 ? Math.round(n / 100) * 100 : n >= 100 ? Math.round(n / 10) * 10 : Math.round(n));
  const res = { lower: round(resultsCount * 0.62), upper: Math.max(round(resultsCount * 1.45), round(resultsCount * 0.62) + 1) };
  return {
    available: true as const,
    reason: bid.fraction < 0.5 ? "Your bid control may be too low to get many results." : null,
    resultLabel: adSetResultLabel(adSet),
    reach: { lower: round(reach * 0.78), upper: round(reach * 1.32) },
    results: res,
    impressions: Math.round(imp),
    dailySpend: r2(spend),
    costPerResult: resultsCount > 0 ? { lower: r2(spend / (resultsCount * 1.45)), upper: r2(spend / Math.max(0.01, resultsCount * 0.62)) } : null,
    audienceSize: { lower: prof.audience.lower, upper: prof.audience.upper },
    notes: ["Estimates are based on your budget, targeting and past performance, and aren't guarantees of results.", ...(resultsCount < 1 ? ["Your budget may be too low to get daily results for this performance goal."] : [])],
    conversionLocation: CONVERSION_LOCATION_LABELS[adSet.conversionLocation] ?? adSet.conversionLocation,
  };
}

// ---------------------------------------------------------------------------------------------
// meta.recommendations.list / meta.learning.status
// ---------------------------------------------------------------------------------------------

export const recommendationsSchema = z.object({
  accountId: z.string(),
  level: z.enum(["account", "campaign", "adset", "ad"]).optional(),
  entityId: z.string().optional(),
  status: z.enum(["active", "applied", "dismissed", "expired", "all"]).default("active"),
});

export function listRecommendations(state: SimState, p: z.infer<typeof recommendationsSchema>) {
  getMetaAdAccount(state, p.accountId);
  const recs = Object.values(state.meta.recommendations)
    .filter((r) => r.accountId === p.accountId && (p.status === "all" || r.status === p.status) && (!p.level || r.level === p.level) && (!p.entityId || r.entityId === p.entityId))
    .sort((a, b) => b.points - a.points || (a.createdAt < b.createdAt ? 1 : -1));
  const settings = state.meta.accounts[p.accountId];
  return { opportunityScore: settings?.opportunityScore ?? { score: 0, updatedAt: null }, totalPoints: recs.filter((r) => r.status === "active").reduce((a, r) => a + r.points, 0), recommendations: recs };
}

export const learningStatusSchema = z.object({ adSetId: z.string() });

export function learningStatus(state: SimState, p: z.infer<typeof learningStatusSchema>) {
  const s = getAdSet(state, p.adSetId);
  const L = s.learning;
  const applies = PERFORMANCE_GOALS[s.performanceGoal].learningPhase;
  const windowEndsAt = L.startedAt ? addHours(L.startedAt, LEARNING_PHASE.windowDays * 24) : null;
  const hoursRemaining = windowEndsAt ? Math.max(0, Math.round((Date.parse(windowEndsAt) - Date.parse(state.now)) / 3_600_000)) : null;
  const label = L.phase === "learning" ? LEARNING_STATUS_LABELS.learning : L.phase === "learning_limited" ? LEARNING_STATUS_LABELS.learning_limited : "Active";
  const reason = L.limitedReason ? LEARNING_LIMITED_REASONS[L.limitedReason] : null;
  return {
    adSetId: s.id,
    applies,
    phase: L.phase,
    label,
    eventsSinceStart: L.eventsSinceStart,
    eventsNeeded: LEARNING_PHASE.exitEvents,
    eventsLast7d: L.eventsLast7d,
    dailyEvents: L.dailyEvents,
    progress: Math.min(1, L.eventsSinceStart / LEARNING_PHASE.exitEvents),
    progressLabel: L.phase === "learning" ? LEARNING_MESSAGES.learningProgress(L.eventsSinceStart) : null,
    startedAt: L.startedAt,
    windowEndsAt,
    hoursRemaining,
    exitedAt: L.exitedAt,
    limitedReason: L.limitedReason,
    limitedReasonLabel: reason?.label ?? null,
    limitedReasonBody: reason?.body ?? null,
    lastSignificantEditAt: L.lastSignificantEditAt,
    resetCount: L.resetCount,
    message: L.phase === "learning" ? LEARNING_MESSAGES.learning : L.phase === "learning_limited" ? LEARNING_MESSAGES.limited : null,
  };
}

// ---------------------------------------------------------------------------------------------
// meta.experiment.results
// ---------------------------------------------------------------------------------------------

export const experimentResultsSchema = z.object({ experimentId: z.string() });

export function experimentResults(state: SimState, p: z.infer<typeof experimentResultsSchema>) {
  const exp = state.meta.experiments[p.experimentId];
  if (!exp) throw notFound(p.experimentId, "experimentId");
  const results = exp.status === "running" || exp.status === "completed" ? exp.results ?? computeExperimentResults(state, createRng(hash(state.seed, exp.id, state.now)), exp) : null;
  const winner = results?.winnerCellId ? exp.cells.find((c) => c.id === results.winnerCellId) ?? null : null;
  return {
    experimentId: exp.id,
    name: exp.name,
    type: exp.type,
    status: exp.status,
    keyMetric: exp.keyMetric,
    startTime: exp.startTime,
    endTime: exp.endTime,
    cells: exp.cells.map((c) => ({ id: c.id, name: c.name, isHoldout: c.isHoldout, share: c.share, ...(results?.perCell[c.id] ?? { spend: 0, results: 0, keyMetricValue: null }), winProbability: results?.winProbability[c.id] ?? null })),
    winner: winner ? { cellId: winner.id, name: winner.name, confidence: results!.winProbability[winner.id] ?? null } : null,
    lift: results?.lift ?? null,
    updatedAt: results?.updatedAt ?? null,
    summary: !results
      ? "Results will appear after your test starts."
      : exp.type === "AB_TEST"
        ? winner
          ? `"${winner.name}" has the lowest ${exp.keyMetric.replace(/_/g, " ")}. There's a ${Math.round((results.winProbability[winner.id] ?? 0) * 100)}% chance you'd get the same result if you ran this test again.`
          : "No winner yet. Keep the test running so we can be more confident in the results."
        : `Your ads caused an estimated ${results.lift?.incrementalConversions ?? 0} additional ${exp.type === "BRAND_LIFT" ? "people to remember your ads" : "conversions"} (${results.lift?.liftPercent ?? 0}% lift, ${Math.round((results.lift?.confidence ?? 0) * 100)}% confidence).`,
  };
}

// ---------------------------------------------------------------------------------------------
// meta.dataset.overview
// ---------------------------------------------------------------------------------------------

export const datasetOverviewSchema = z.object({ datasetId: z.string(), from: z.string().optional(), to: z.string().optional(), eventName: z.string().optional() });

export function datasetOverview(state: SimState, p: z.infer<typeof datasetOverviewSchema>) {
  const ds = state.meta.datasets[p.datasetId];
  if (!ds) throw notFound(p.datasetId, "datasetId");
  const to = p.to ?? accountDate(state, ds.accountIds[0]);
  const from = p.from ?? addDays(to, -6);
  const rows = ds.eventStats.filter((r) => r.date >= from && r.date <= to && (!p.eventName || r.eventName === p.eventName));
  const chart = dateRange(from, to).map((date) => {
    const day = rows.filter((r) => r.date === date);
    return { date, events: day.reduce((a, r) => a + Math.max(r.browser, r.server) + Math.min(r.browser, r.server) - r.deduplicated, 0), browser: day.reduce((a, r) => a + r.browser, 0), server: day.reduce((a, r) => a + r.server, 0) };
  });
  const names = [...new Set([...ds.trackedEvents.map((t) => t.eventName), ...rows.map((r) => r.eventName)])];
  const events = names.map((eventName) => {
    const rs = rows.filter((r) => r.eventName === eventName);
    const browser = rs.reduce((a, r) => a + r.browser, 0);
    const server = rs.reduce((a, r) => a + r.server, 0);
    const dedup = rs.reduce((a, r) => a + r.deduplicated, 0);
    const te = ds.trackedEvents.find((t) => t.eventName === eventName);
    const last = [...ds.eventStats].reverse().find((r) => r.eventName === eventName);
    return {
      eventName,
      totalEvents: browser + server - dedup,
      browser,
      server,
      deduplicated: dedup,
      fromAds: rs.reduce((a, r) => a + r.fromAds, 0),
      value: r2(rs.reduce((a, r) => a + r.value, 0)),
      integration: te ? [te.browser ? "Browser" : null, te.server ? "Server" : null].filter(Boolean).join(" • ") || "Not set up" : eventName === "PageView" ? "Browser" : "Not set up",
      deduplicationSetUp: te?.deduplication ?? false,
      emq: ds.emq[eventName] ?? null,
      emqMeetsRecommendation: ds.emq[eventName] === undefined ? null : emqMeetsRecommendation(ds.emq[eventName]),
      lastReceived: last ? last.date : null,
    };
  });
  return {
    datasetId: ds.id,
    name: ds.name,
    from,
    to,
    connections: ds.connections,
    lastReceivedAt: ds.lastReceivedAt,
    status: ds.connections.some((c) => c.status === "active") ? (ds.lastReceivedAt && Date.parse(state.now) - Date.parse(ds.lastReceivedAt) < 24 * 3_600_000 ? "Active" : "No recent activity") : "Not set up",
    chart,
    events,
    diagnostics: ds.diagnostics.filter((d) => !d.dismissed).map((d) => ({ ...d, ...DATASET_DIAGNOSTICS[d.code] })),
    testEvents: ds.testEvents,
  };
}

// ---------------------------------------------------------------------------------------------
// meta.deliveryInsights
// ---------------------------------------------------------------------------------------------

export const deliveryInsightsSchema = z.object({ adSetId: z.string(), days: z.number().int().min(7).max(90).default(14) });

export function deliveryInsights(state: SimState, p: z.infer<typeof deliveryInsightsSchema>) {
  const s = getAdSet(state, p.adSetId);
  const c = state.meta.campaigns[s.campaignId];
  if (!c) throw notFound(s.campaignId, "campaignId");
  const brand = brandForAccount(state, s.accountId);
  const today = accountDate(state, s.accountId);
  const prof = adSetProfile(state, c, s, today);
  const ads = Object.values(state.meta.ads).filter((a) => a.adSetId === s.id);
  const pool = prof?.pool ?? 1_000_000;
  const days = dateRange(addDays(today, -p.days), addDays(today, -1));
  const daily = days.map((date) => {
    const acc = aggregate(state, { accountId: s.accountId, level: "adset", ids: [s.id], since: date, until: date });
    const past = pastImpressions(state, ads.map((a) => a.id), addDays(date, 1), 7);
    const freq7 = past > 0 ? past / windowReach(past, pool, 7) : 0;
    return { date, impressions: acc.metrics.impressions ?? 0, spend: r2(acc.metrics.spend ?? 0), cpm: columnValue(acc, "cpm"), ctr: columnValue(acc, "ctr_link"), frequency7d: Math.round(freq7 * 100) / 100, results: acc.results };
  });
  const lifetimeImp = s.delivery.lifetimeImpressions;
  const reachedShare = Math.min(1, windowReach(lifetimeImp, pool, 30) / Math.max(1, pool));
  const benchCpm = (brand?.meta.baseCpm ?? 10) * (brand?.meta.byObjective[c.objective]?.cpmMult ?? 1);
  const recent = daily.slice(-7).filter((d) => d.cpm !== null);
  const avgCpm = recent.length ? recent.reduce((a, d) => a + (d.cpm ?? 0) * d.impressions, 0) / Math.max(1, recent.reduce((a, d) => a + d.impressions, 0)) : null;
  const key = JSON.stringify(s.audience.locations.include.map((l) => l.key).sort());
  const overlap = Object.values(state.meta.adSets)
    .filter((x) => x.id !== s.id && x.accountId === s.accountId && x.publishedAt && x.status === "ACTIVE" && JSON.stringify(x.audience.locations.include.map((l) => l.key).sort()) === key)
    .map((x) => ({ adSetId: x.id, name: x.name, overlapPercent: Math.round((x.audience.advantageAudience && s.audience.advantageAudience ? 0.85 : 0.35 + 0.3 * Number(x.audience.advantageAudience || s.audience.advantageAudience)) * 1000) / 10 }));
  return {
    adSetId: s.id,
    audienceSaturation: {
      estimatedAudience: prof ? { lower: prof.audience.lower, upper: prof.audience.upper } : s.audienceSize,
      shareReached: Math.round(reachedShare * 1000) / 10,
      frequency7d: daily.at(-1)?.frequency7d ?? 0,
      trend: daily.map((d) => ({ date: d.date, frequency7d: d.frequency7d })),
      note: (daily.at(-1)?.frequency7d ?? 0) > 3 ? "Frequency is rising: people in your audience are seeing your ads more often, which can make your results more expensive. Consider broadening your audience or refreshing your creative." : null,
    },
    auctionCompetition: {
      cpm: avgCpm === null ? null : r2(avgCpm),
      benchmarkCpm: r2(benchCpm),
      marketCostIndex: prof?.market.costIndex ?? 1,
      events: prof?.market.events ?? [],
      note: prof && prof.market.costIndex > 1.25 ? "Competition is higher than usual. More advertisers are bidding for the same people (seasonal demand or competitor promotions), so costs are up." : null,
    },
    auctionOverlap: { adSets: overlap, note: overlap.length ? "Some of your ad sets are competing for the same people. Meta enters only one of your ad sets per auction, so overlapping ad sets can under-deliver." : null },
    creatives: ads.filter((a) => a.publishedAt).map((a) => ({ adId: a.id, name: a.name, fatigue: a.creativeHealth.fatigue, rankings: a.rankings, lifetimeImpressions: a.delivery.lifetimeImpressions, shareOfDelivery: s.delivery.lifetimeImpressions ? Math.round((a.delivery.lifetimeImpressions / s.delivery.lifetimeImpressions) * 1000) / 10 : 0 })),
    daily,
  };
}

// ---------------------------------------------------------------------------------------------
// meta.billing.forecast
// ---------------------------------------------------------------------------------------------

export const billingForecastSchema = z.object({ accountId: z.string() });

export function billingForecast(state: SimState, p: z.infer<typeof billingForecastSchema>) {
  const acct = getMetaAdAccount(state, p.accountId);
  const s = state.meta.accounts[p.accountId];
  if (!s) return null;
  const today = accountDate(state, p.accountId);
  const acc = aggregate(state, { accountId: p.accountId, since: addDays(today, -7), until: addDays(today, -1) });
  const avgDaily = r2((acc.metrics.spend ?? 0) / 7);
  const prepaid = isPrepaid(s);
  const toThreshold = prepaid ? null : r2(Math.max(0, s.billing.threshold - s.billing.unbilledSpend));
  const limitRemaining = s.spendingLimit === null ? null : r2(Math.max(0, s.spendingLimit - (acct.amountSpent - s.spendingLimitBaseline)));
  return {
    paymentModel: s.billing.paymentModel,
    prepaid,
    balance: acct.balance,
    averageDailySpend: avgDaily,
    daysOfFundsLeft: avgDaily > 0 ? Math.floor(acct.balance / avgDaily) : null,
    unbilledSpend: s.billing.unbilledSpend,
    threshold: prepaid ? null : s.billing.threshold,
    remainingToThreshold: toThreshold,
    nextThresholdChargeInDays: toThreshold !== null && avgDaily > 0 ? Math.ceil(toThreshold / avgDaily) : null,
    nextBillDate: prepaid ? null : s.billing.nextBillDate,
    projectedNextBill: prepaid || !s.billing.nextBillDate ? null : r2(Math.min(s.billing.threshold, s.billing.unbilledSpend + avgDaily * Math.max(0, (Date.parse(s.billing.nextBillDate) - Date.parse(today)) / 86_400_000))),
    spendingLimitRemaining: limitRemaining,
    spendingLimitReachedInDays: limitRemaining !== null && avgDaily > 0 ? Math.floor(limitRemaining / avgDaily) : null,
    failedPayment: s.billing.failedPayment,
  };
}
