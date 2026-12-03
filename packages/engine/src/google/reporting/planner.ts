// OWNER: google-delivery. Keyword Planner (simulated): "Discover new keywords" ideas, "Get search volume and
// forecasts" historical metrics, and plan forecasts (clicks, impressions, cost, conversions for the forecast period at a
// max CPC / budget, with a bid curve). Volumes follow Keyword Planner rounding and show ranges for low-spend accounts.
// Source: https://support.google.com/google-ads/answer/7337243 (verified 2026-11), spec KEYWORD_PLANNER.

import { z } from "zod";
import { addDays, type ISODate } from "../../core/time.ts";
import type { SimState } from "../../core/types.ts";
import { dailySearchVolume, marketConditions } from "../../market/conditions.ts";
import { keywordIdeas } from "../../market/keywords.ts";
import type { FullBrand, KeywordData } from "../../market/types.ts";
import { KEYWORD_PLANNER, competitionLevel, roundSearchVolume, searchVolumeRange } from "../spec/keyword-planner.ts";
import type { KeywordMatchType } from "../types.ts";
import { auctionField, evalLadder, tierOf } from "../delivery/auction.ts";
import { brandOf, isLocalBrand, locationCoverage } from "../delivery/context.ts";
import { blockedBy, cachedKeywordData, cachedVariants, normQuery } from "../delivery/matching.ts";
import { landingFactor } from "../delivery/plan.ts";
import { clamp, r2, unit } from "../delivery/util.ts";
import { selectRows } from "./metrics.ts";
import { accountDate } from "../../core/clock.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function geoFactor(brand: FullBrand, geoIds: number[] | undefined, langIds: number[] | undefined): number {
  const ids = geoIds?.length ? geoIds : [brand.google.locationCode];
  const g = Math.min(1.4, ids.reduce((s, id) => s + locationCoverage(id, brand.google.locationCode, isLocalBrand(brand)), 0));
  const lang = !langIds?.length || langIds.includes(1000) ? 1 : langIds.includes(1003) ? 0.12 : 0.04;
  return g * lang;
}

function monthlyFor(kd: KeywordData, brand: FullBrand, monthIdx: number): number {
  const s = kd.seasonality ?? brand.seasonality.monthly;
  const mean = s.reduce((a, b) => a + b, 0) / s.length || 1;
  return kd.monthlyVolume * ((s[monthIdx] ?? 1) / mean);
}

function history(kd: KeywordData, brand: FullBrand, today: ISODate, months: number, factor: number): Array<{ year: number; month: number; monthLabel: string; searches: number }> {
  const out = [];
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  for (let i = months; i >= 1; i--) {
    const idx = (((m - i) % 12) + 12) % 12;
    const yr = y + Math.floor((m - i) / 12);
    const trend = 1 + (unit("kpyoy", kd.text, yr) - 0.5) * 0.24;
    out.push({ year: yr, month: idx + 1, monthLabel: `${MONTHS[idx]} ${yr}`, searches: roundSearchVolume(monthlyFor(kd, brand, idx) * factor * trend) });
  }
  return out;
}

function spendOf(state: SimState, customerId: string): number {
  return state.accounts[customerId]?.amountSpent ?? 0;
}

function accountKeywords(state: SimState, customerId: string): Set<string> {
  const s = new Set<string>();
  for (const k of Object.values(state.google.adGroupCriteria)) if (k.customerId === customerId && !k.negative && k.target.kind === "KEYWORD" && k.status !== "REMOVED") s.add(normQuery(k.target.text));
  return s;
}

function planKeywords(state: SimState, customerId: string): Set<string> {
  const s = new Set<string>();
  for (const p of Object.values(state.google.keywordPlans)) if (p.customerId === customerId && p.status !== "REMOVED") for (const g of p.adGroups) for (const k of g.keywords) s.add(normQuery(k.text));
  return s;
}

function ideaRow(state: SimState, customerId: string, brand: FullBrand, kd: KeywordData, factor: number, inAccount: Set<string>, inPlan: Set<string>, cpcIndex: number, impressionShare: Map<string, number>) {
  const today = accountDate(state, customerId);
  const avg = kd.monthlyVolume * factor;
  const exact = spendOf(state, customerId) >= KEYWORD_PLANNER.exactVolumeMinSpend;
  const hist = history(kd, brand, today, 12, factor);
  const last = hist.at(-1)!.searches;
  const threeAgo = hist.at(-4)!.searches;
  const t = normQuery(kd.text);
  return {
    keyword: t,
    avgMonthlySearches: exact ? roundSearchVolume(avg) : null,
    avgMonthlySearchesRange: searchVolumeRange(avg),
    threeMonthChange: threeAgo ? Math.round(((last - threeAgo) / threeAgo) * 100) / 100 : null,
    yoyChange: Math.round((unit("kpyoy", kd.text, Number(today.slice(0, 4))) - 0.5) * 0.24 * 100) / 100,
    competition: competitionLevel(kd.competitionIndex),
    competitionIndex: kd.competitionIndex,
    adImpressionShare: impressionShare.get(t) ?? null,
    topOfPageBidLow: r2(kd.lowTopBid * cpcIndex),
    topOfPageBidHigh: r2(kd.highTopBid * cpcIndex),
    accountStatus: inAccount.has(t) ? "In account" : inPlan.has(t) ? "In plan" : null,
    brandOrNonBrand: kd.branded ? "Brand" : kd.competitorBrand ? "Competitor brand" : "Non-brand",
    theme: kd.theme,
    monthlySearchVolumes: hist,
  };
}

function keywordImpressionShare(state: SimState, customerId: string): Map<string, number> {
  const today = accountDate(state, customerId);
  const rows = selectRows(state, { accountId: customerId, from: addDays(today, -30), to: today, grain: "keyword", segment: "none" });
  const by = new Map<string, { i: number; e: number }>();
  for (const r of rows) {
    const k = state.google.adGroupCriteria[r.keys?.criterionId ?? ""];
    if (!k || k.target.kind !== "KEYWORD") continue;
    const t = normQuery(k.target.text);
    const cur = by.get(t) ?? { i: 0, e: 0 };
    cur.i += r.metrics.impressions ?? 0;
    cur.e += r.metrics.search_eligible_impressions ?? 0;
    by.set(t, cur);
  }
  const out = new Map<string, number>();
  for (const [t, v] of by) if (v.e > 0) out.set(t, Math.round((v.i / v.e) * 100) / 100);
  return out;
}

export const ideasSchema = z.object({
  customerId: z.string(),
  seeds: z.array(z.string()).max(KEYWORD_PLANNER.discoverModes[0].maxSeeds).optional().describe("Up to 10 products or services closely related to your business."),
  url: z.string().optional().describe("Start with a website: a page or domain."),
  geoTargetConstantIds: z.array(z.number()).optional(),
  languageConstantIds: z.array(z.number()).optional(),
  network: z.enum(["GOOGLE_SEARCH", "GOOGLE_SEARCH_AND_PARTNERS"]).default("GOOGLE_SEARCH"),
  includeBrand: z.boolean().default(false),
  filters: z
    .object({
      minSearches: z.number().optional(),
      maxSearches: z.number().optional(),
      competition: z.array(z.enum(["Low", "Medium", "High"])).optional(),
      excludeInAccount: z.boolean().optional(),
      textContains: z.string().optional(),
      maxTopOfPageBid: z.number().optional(),
    })
    .optional(),
  limit: z.number().int().positive().max(1000).default(100),
});

export function runIdeas(state: SimState, p: z.infer<typeof ideasSchema>) {
  const brand = brandOf(state, p.customerId);
  if (!brand) return { rows: [], note: "Account not found" };
  let seeds = (p.seeds ?? []).map(normQuery).filter(Boolean);
  if (p.url) {
    const urlWords = p.url.replace(/^https?:\/\//, "").split(/[/?#.\-_]+/).slice(1).filter((w) => w.length > 2 && !/^(com|www|html|php)$/.test(w));
    const onSite = p.url.includes(brand.identity.domain) || p.url.includes(brand.website.replace(/^https?:\/\//, ""));
    seeds = [...seeds, ...(urlWords.length ? [urlWords.join(" ")] : []), ...(onSite && !urlWords.length ? [...new Set(brand.google.keywords.filter((k) => !k.branded).map((k) => k.theme))].slice(0, 4) : [])];
  }
  const factor = geoFactor(brand, p.geoTargetConstantIds, p.languageConstantIds) * (p.network === "GOOGLE_SEARCH_AND_PARTNERS" ? 1.08 : 1);
  const ideas = keywordIdeas(brand, seeds, { limit: Math.max(p.limit * 2, 200), includeBrand: p.includeBrand });
  const cpcIndex = marketConditions(state, "google", state.now.slice(0, 10), brand.id).costIndex;
  const inAccount = accountKeywords(state, p.customerId);
  const inPlan = planKeywords(state, p.customerId);
  const is = keywordImpressionShare(state, p.customerId);
  const f = p.filters ?? {};
  const rows = ideas
    .map((kd) => ({ ...ideaRow(state, p.customerId, brand, kd, factor, inAccount, inPlan, cpcIndex, is), ideaScore: kd.ideaScore }))
    .filter((r) => {
      const v = r.avgMonthlySearches ?? r.monthlySearchVolumes.reduce((s, x) => s + x.searches, 0) / 12;
      if (f.minSearches !== undefined && v < f.minSearches) return false;
      if (f.maxSearches !== undefined && v > f.maxSearches) return false;
      if (f.competition?.length && !f.competition.includes(r.competition)) return false;
      if (f.excludeInAccount && r.accountStatus === "In account") return false;
      if (f.textContains && !r.keyword.includes(f.textContains.toLowerCase())) return false;
      if (f.maxTopOfPageBid !== undefined && r.topOfPageBidHigh > f.maxTopOfPageBid) return false;
      return true;
    })
    .slice(0, p.limit);
  const seedRows = rows.filter((r) => seeds.includes(r.keyword));
  return {
    location: p.geoTargetConstantIds?.length ? p.geoTargetConstantIds : [brand.google.locationCode],
    language: p.languageConstantIds?.length ? p.languageConstantIds : KEYWORD_PLANNER.defaults.languageConstantIds,
    network: p.network,
    exactVolumes: spendOf(state, p.customerId) >= KEYWORD_PLANNER.exactVolumeMinSpend,
    note: spendOf(state, p.customerId) >= KEYWORD_PLANNER.exactVolumeMinSpend ? null : "Your account shows search volume ranges. Run campaigns to see exact average monthly searches.",
    keywordsYouProvided: seedRows,
    keywordIdeas: rows.filter((r) => !seeds.includes(r.keyword)),
    totalIdeas: rows.length,
  };
}

export const historicalSchema = z.object({
  customerId: z.string(),
  keywords: z.array(z.union([z.string(), z.object({ text: z.string(), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]).optional() })])).min(1).max(10_000),
  geoTargetConstantIds: z.array(z.number()).optional(),
  languageConstantIds: z.array(z.number()).optional(),
  months: z.number().int().min(1).max(48).default(12),
});

export function runHistorical(state: SimState, p: z.infer<typeof historicalSchema>) {
  const brand = brandOf(state, p.customerId);
  if (!brand) return { rows: [] };
  const factor = geoFactor(brand, p.geoTargetConstantIds, p.languageConstantIds);
  const cpcIndex = marketConditions(state, "google", state.now.slice(0, 10), brand.id).costIndex;
  const exact = spendOf(state, p.customerId) >= KEYWORD_PLANNER.exactVolumeMinSpend;
  return {
    rows: p.keywords.map((k) => {
      const text = typeof k === "string" ? k : k.text;
      const kd = cachedKeywordData(brand, text);
      const hist = history(kd, brand, state.now.slice(0, 10), p.months, factor);
      const avg = hist.slice(-12).reduce((s, x) => s + x.searches, 0) / Math.min(12, hist.length);
      return {
        keyword: normQuery(text),
        avgMonthlySearches: exact ? roundSearchVolume(avg) : null,
        avgMonthlySearchesRange: searchVolumeRange(avg),
        competition: competitionLevel(kd.competitionIndex),
        competitionIndex: kd.competitionIndex,
        topOfPageBidLow: r2(kd.lowTopBid * cpcIndex),
        topOfPageBidHigh: r2(kd.highTopBid * cpcIndex),
        monthlySearchVolumes: hist,
        estimated: kd.estimated,
      };
    }),
  };
}

const planKw = z.object({ text: z.string(), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]).default("BROAD"), maxCpc: z.number().positive().nullable().optional() });
export const forecastSchema = z.object({
  planId: z.string().optional(),
  customerId: z.string().optional(),
  adGroups: z.array(z.object({ name: z.string().default("Ad group 1"), maxCpc: z.number().positive().nullable().optional(), keywords: z.array(planKw) })).optional(),
  keywords: z.array(planKw).optional().describe("Shortcut for a single ad group."),
  negativeKeywords: z.array(z.object({ text: z.string(), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]) })).optional(),
  bidStrategy: z.object({ type: z.enum(["MANUAL_CPC", "MAXIMIZE_CLICKS", "MAXIMIZE_CONVERSIONS"]).default("MANUAL_CPC"), maxCpc: z.number().positive().nullable().optional(), dailyBudget: z.number().positive().nullable().optional(), targetCpa: z.number().positive().nullable().optional() }).optional(),
  forecastStart: z.string().optional(),
  forecastEnd: z.string().optional(),
  geoTargetConstantIds: z.array(z.number()).optional(),
  languageConstantIds: z.array(z.number()).optional(),
  network: z.enum(["GOOGLE_SEARCH", "GOOGLE_SEARCH_AND_PARTNERS"]).optional(),
  conversionRate: z.number().min(0).max(1).nullable().optional(),
  conversionValue: z.number().min(0).nullable().optional(),
});

interface Fx {
  impressions: number;
  clicks: number;
  cost: number;
  conversions: number;
  convValue: number;
}

export function runForecast(state: SimState, p: z.infer<typeof forecastSchema>) {
  const plan = p.planId ? state.google.keywordPlans[p.planId] : undefined;
  const customerId = plan?.customerId ?? p.customerId ?? "";
  const brand = brandOf(state, customerId);
  if (!brand) return { error: "Plan or account not found", adGroups: [], totals: null, bidCurve: [] };
  const today = accountDate(state, customerId);
  const nextMonthStart = (() => {
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7));
    return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  })();
  const start = p.forecastStart ?? plan?.forecastStart ?? nextMonthStart;
  const end = p.forecastEnd ?? plan?.forecastEnd ?? (start.endsWith("-01") ? addDays(addDays(start, 32).slice(0, 8) + "01", -1) : addDays(start, 29));
  const days: ISODate[] = [];
  for (let d = start; d <= end && days.length < 366; d = addDays(d, 1)) days.push(d);
  const groups = plan
    ? plan.adGroups.map((g) => ({ name: g.name, maxCpc: g.maxCpc, keywords: g.keywords.map((k) => ({ text: k.text, matchType: k.matchType as KeywordMatchType, maxCpc: k.maxCpc })) }))
    : p.adGroups ?? [{ name: "Ad group 1", maxCpc: null, keywords: (p.keywords ?? []).map((k) => ({ text: k.text, matchType: k.matchType, maxCpc: k.maxCpc ?? null })) }];
  const negs = (plan?.negativeKeywords ?? p.negativeKeywords ?? []).map((n, i) => ({ text: n.text, matchType: n.matchType as KeywordMatchType, level: "CAMPAIGN" as const, id: String(i) }));
  const bs = plan?.bidStrategy ?? { type: p.bidStrategy?.type ?? "MANUAL_CPC", maxCpc: p.bidStrategy?.maxCpc ?? null, dailyBudget: p.bidStrategy?.dailyBudget ?? null, targetCpa: p.bidStrategy?.targetCpa ?? null };
  const geoIds = plan?.geoTargetConstantIds ?? p.geoTargetConstantIds;
  const langIds = plan?.languageConstantIds ?? p.languageConstantIds;
  const factor = geoFactor(brand, geoIds, langIds) * ((plan?.network ?? p.network) === "GOOGLE_SEARCH_AND_PARTNERS" ? 1.08 : 1);
  const cvr = plan?.conversionRate ?? p.conversionRate ?? brand.funnel.searchCvr;
  const value = plan?.conversionValue ?? p.conversionValue ?? brand.economics.aov;
  const field = auctionField(state, brand, start);
  const cpcIndex = marketConditions(state, "google", start, brand.id).costIndex;
  // Per keyword: forecast-period searches over matched queries.
  const units = groups.flatMap((g, gi) =>
    g.keywords.map((k) => {
      const kd = cachedKeywordData(brand, k.text);
      const set = cachedVariants(brand, k.text, k.matchType);
      const self = set.variants[0]?.share || 1;
      let searches = 0;
      for (const d of days) searches += dailySearchVolume(state, brand, kd, d);
      let matched = 0;
      for (const v of set.variants) if (!blockedBy(v.query, negs)) matched += (searches * v.share) / self;
      const ctrRel = set.variants.reduce((s, v) => s + v.share * (0.3 + 0.7 * v.relevance), 0);
      const q = landingFactor(brand, kd.lpRelevance, brand.website);
      return { gi, group: g.name, text: normQuery(k.text), matchType: k.matchType, kd, searches: matched * factor, ctrRel, q, refBid: ((kd.lowTopBid + kd.highTopBid) / 2) * cpcIndex, maxCpc: k.maxCpc ?? g.maxCpc ?? bs.maxCpc ?? null };
    }),
  );
  const evalAt = (mult: number, fixed: number | null) => {
    const per = units.map((u) => {
      const bid = fixed ?? (u.maxCpc ?? u.refBid) * mult;
      const o = evalLadder(field.ladders[tierOf(u.kd.competitionIndex, u.kd.branded)]!, (bid * u.q) / u.refBid);
      const impressions = u.searches * o.show;
      const ctr = clamp(u.kd.expectedCtr * o.ctrF * u.ctrRel, 0, 0.6);
      const clicks = impressions * ctr;
      const cpc = Math.min(bid, bid * o.rho + 0.01);
      const kcvr = cvr * (u.kd.branded ? brand.funnel.brandSearchCvr / Math.max(0.001, brand.funnel.searchCvr) : u.kd.cvrMult);
      return { u, fx: { impressions, clicks, cost: clicks * cpc, conversions: clicks * kcvr, convValue: clicks * kcvr * value } as Fx };
    });
    return per;
  };
  const budgetTotal = bs.dailyBudget ? bs.dailyBudget * days.length : null;
  const scaleToBudget = (per: Array<{ u: (typeof units)[number]; fx: Fx }>) => {
    const cost = per.reduce((s, x) => s + x.fx.cost, 0);
    if (!budgetTotal || cost <= budgetTotal) return per;
    const f = budgetTotal / cost;
    return per.map((x) => ({ u: x.u, fx: { impressions: x.fx.impressions * f, clicks: x.fx.clicks * f, cost: x.fx.cost * f, conversions: x.fx.conversions * f, convValue: x.fx.convValue * f } }));
  };
  let mult = 1;
  if (bs.type !== "MANUAL_CPC" && budgetTotal) {
    // Automated bidding: find the bid level that spends the budget.
    let lo = 0.1;
    let hi = 5;
    for (let i = 0; i < 25; i++) {
      const mid = (lo + hi) / 2;
      const cost = evalAt(mid, null).reduce((s, x) => s + x.fx.cost, 0);
      if (cost > budgetTotal) hi = mid;
      else lo = mid;
    }
    mult = lo;
  }
  const per = scaleToBudget(evalAt(mult, null));
  const tot = (xs: Fx[]) => {
    const t = xs.reduce((a, x) => ({ impressions: a.impressions + x.impressions, clicks: a.clicks + x.clicks, cost: a.cost + x.cost, conversions: a.conversions + x.conversions, convValue: a.convValue + x.convValue }), { impressions: 0, clicks: 0, cost: 0, conversions: 0, convValue: 0 });
    return { impressions: Math.round(t.impressions), clicks: Math.round(t.clicks), cost: r2(t.cost), conversions: Math.round(t.conversions * 100) / 100, convValue: r2(t.convValue), ctr: t.impressions ? Math.round((t.clicks / t.impressions) * 10000) / 10000 : null, avgCpc: t.clicks ? r2(t.cost / t.clicks) : null, costPerConv: t.conversions ? r2(t.cost / t.conversions) : null };
  };
  const curve = [0.4, 0.6, 0.8, 1, 1.25, 1.6, 2, 2.6].map((m) => {
    const x = scaleToBudget(evalAt(m * mult, null));
    const t = tot(x.map((y) => y.fx));
    return { bidMultiplier: m, maxCpc: r2((units.reduce((s, u) => s + (u.maxCpc ?? u.refBid), 0) / Math.max(1, units.length)) * m * mult), ...t };
  });
  return {
    planId: p.planId ?? null,
    forecastPeriod: { from: start, to: end, days: days.length },
    bidStrategy: bs,
    conversionRate: cvr,
    conversionValue: value,
    adGroups: groups.map((g, gi) => ({ name: g.name, totals: tot(per.filter((x) => x.u.gi === gi).map((x) => x.fx)) })),
    keywords: per.map((x) => ({ adGroup: x.u.group, keyword: x.u.text, matchType: x.u.matchType, ...tot([x.fx]) })),
    totals: tot(per.map((x) => x.fx)),
    bidCurve: curve,
  };
}
