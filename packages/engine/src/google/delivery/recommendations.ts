// OWNER: google-delivery. Recommendations (generation, refresh, expiry, auto-apply) and optimization score.
// Optimization score: 0-100% per eligible campaign; each recommendation carries a score uplift; applying or dismissing
// raises the score; account score is the spend-weighted average (https://support.google.com/google-ads/answer/9061546,
// verified 2026-11). Types and copy: spec RECOMMENDATION_TYPES (API RecommendationType enum + sim-only types).

import { addHours, type ISODate } from "../../core/time.ts";
import type { Ctx, SimState } from "../../core/types.ts";
import { googleId, defaultBidding, recordChange, formatMoney } from "../model.ts";
import { RECOMMENDATION_TYPES, OPTIMIZATION_SCORE } from "../spec/recommendations.ts";
import { SYSTEM_ACTORS } from "../spec/account.ts";
import type {
  GoogleAdGroupCriterion,
  GoogleCampaign,
  GoogleCustomer,
  GoogleRecommendation,
  GoogleRecommendationPayload,
  GoogleRecommendationType,
  KeywordMatchType,
} from "../types.ts";
import { brandOf, conversionSetup, isLocalBrand } from "./context.ts";
import { cachedKeywordData, negativeBlocks, normQuery as normalizeKeyword } from "./matching.ts";
import { campaignRt, clamp, customerRt, r2, unit } from "./util.ts";
import { accountDate } from "../../core/clock.ts";

interface Proposal {
  type: GoogleRecommendationType;
  campaignId: string | null;
  adGroupId: string | null;
  payload: GoogleRecommendationPayload;
  /** 0..1 severity within the uplift range. */
  weight: number;
  impact?: GoogleRecommendation["impact"];
}

const idCtx = (draft: SimState) => ({
  nextId(key: string) {
    const n = (draft.counters[key] ?? 0) + 1;
    draft.counters[key] = n;
    return n;
  },
});

function weekly(draft: SimState, campaignId: string) {
  const h = campaignRt(draft, campaignId).hist.slice(-7);
  const s = (i: number) => h.reduce((x, d) => x + (d[i] as number), 0);
  return { impressions: s(2), clicks: s(3), cost: r2(s(1)), conversions: r2(s(4)), conversionValue: r2(s(5)) };
}

function scale(b: ReturnType<typeof weekly>, f: number) {
  return { impressions: Math.round(b.impressions * f), clicks: Math.round(b.clicks * f), cost: r2(b.cost * f), conversions: r2(b.conversions * f), conversionValue: r2(b.conversionValue * f) };
}

function proposals(draft: SimState, c: GoogleCustomer): Proposal[] {
  const out: Proposal[] = [];
  const g = draft.google;
  const brand = brandOf(draft, c.id);
  if (!brand) return out;
  const campaigns = Object.values(g.campaigns).filter((x) => x.customerId === c.id && x.status === "ENABLED" && !x.isDraft).sort((a, b) => (a.id < b.id ? -1 : 1));
  const accountKeywords = new Set(Object.values(g.adGroupCriteria).filter((k) => k.customerId === c.id && !k.negative && k.target.kind === "KEYWORD" && k.status !== "REMOVED").map((k) => normalizeKeyword((k.target as { text: string }).text)));
  let anySmartUntracked = false;
  // Indexes (one pass each) to keep the daily refresh cheap.
  const critByGroup = new Map<string, GoogleAdGroupCriterion[]>();
  for (const k of Object.values(g.adGroupCriteria)) {
    if (k.customerId !== c.id || k.target.kind !== "KEYWORD" || k.status === "REMOVED") continue;
    const arr = critByGroup.get(k.adGroupId) ?? [];
    arr.push(k);
    critByGroup.set(k.adGroupId, arr);
  }
  const linkCount = new Map<string, number>();
  for (const l of Object.values(g.assetLinks)) {
    if (l.customerId !== c.id || l.status !== "ENABLED") continue;
    const k = `${l.level}|${l.ownerId}|${l.fieldType}`;
    linkCount.set(k, (linkCount.get(k) ?? 0) + 1);
  }
  const since = addDaysIso(accountDate(draft, c.id), -7);
  const termRows = new Map<string, Array<{ term: string; clicks: number; conv: number; spend: number }>>();
  for (let i = draft.stats.length - 1; i >= 0; i--) {
    const r = draft.stats[i]!;
    if (r.date < since) break;
    if (r.platform !== "google" || r.accountId !== c.id || r.keys?.grain !== "searchTerm") continue;
    const arr = termRows.get(r.campaignId) ?? [];
    arr.push({ term: r.keys.searchTerm ?? "", clicks: r.metrics.clicks ?? 0, conv: r.metrics.conversions ?? 0, spend: r.metrics.spend ?? 0 });
    termRows.set(r.campaignId, arr);
  }
  for (const camp of campaigns) {
    const rt = campaignRt(draft, camp.id);
    const h30 = rt.hist.slice(-30);
    const conv30 = h30.reduce((s, d) => s + d[4], 0);
    const cost30 = h30.reduce((s, d) => s + d[1], 0);
    const value30 = h30.reduce((s, d) => s + d[5], 0);
    const wk = weekly(draft, camp.id);
    const budget = g.budgets[camp.budgetId];
    const conv = conversionSetup(draft, c, camp, brand);
    const smart = ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "TARGET_CPA", "TARGET_ROAS"].includes(camp.bidding.type);
    if (smart && !conv.biddable) anySmartUntracked = true;
    if (camp.serving.limitedByBudget && budget?.serving.recommendedAmount && budget.period === "DAILY") {
      const f = budget.serving.recommendedAmount / Math.max(0.01, budget.amount ?? 1);
      out.push({ type: "CAMPAIGN_BUDGET", campaignId: camp.id, adGroupId: null, payload: { kind: "BUDGET", budgetId: budget.id, currentAmount: budget.amount ?? 0, recommendedAmount: budget.serving.recommendedAmount }, weight: clamp((f - 1) / 1.5, 0.2, 1), impact: { base: wk, potential: scale(wk, 1 + (f - 1) * 0.8) } });
    }
    if (camp.type === "SEARCH") {
      const groups = Object.values(g.adGroups).filter((x) => x.campaignId === camp.id && x.status === "ENABLED").sort((a, b) => (a.id < b.id ? -1 : 1));
      const themes = new Set<string>();
      const kws: GoogleAdGroupCriterion[] = [];
      for (const ag of groups) {
        const agKws = critByGroup.get(ag.id) ?? [];
        for (const k of agKws) if (!k.negative) {
          kws.push(k);
          themes.add(cachedKeywordData(brand, (k.target as { text: string }).text).theme);
        }
        const rsas = Object.values(g.ads).filter((a) => a.adGroupId === ag.id && a.type === "RESPONSIVE_SEARCH_AD" && a.status === "ENABLED");
        if (rsas.length < 2) out.push({ type: "RESPONSIVE_SEARCH_AD", campaignId: camp.id, adGroupId: ag.id, payload: { kind: "RSA", adId: null, headlines: brand.creatives.headlines.slice(0, 8).map((x) => x.text), descriptions: brand.creatives.descriptions.slice(0, 4).map((x) => x.text) }, weight: rsas.length ? 0.4 : 0.9 });
        for (const a of rsas) if (a.adStrength === "POOR" || a.adStrength === "AVERAGE") out.push({ type: "RESPONSIVE_SEARCH_AD_IMPROVE_AD_STRENGTH", campaignId: camp.id, adGroupId: ag.id, payload: { kind: "RSA", adId: a.id, headlines: brand.creatives.headlines.slice(0, 6).map((x) => x.text), descriptions: brand.creatives.descriptions.slice(0, 2).map((x) => x.text) }, weight: a.adStrength === "POOR" ? 0.9 : 0.5 });
        if (ag.adRotation === "ROTATE_FOREVER") out.push({ type: "OPTIMIZE_AD_ROTATION", campaignId: camp.id, adGroupId: ag.id, payload: { kind: "SETTING", setting: "adRotation", value: "OPTIMIZE" }, weight: 0.5 });
        // Conflicting negatives
        const negs = agKws.filter((k) => k.negative);
        const campNegs = Object.values(g.campaignCriteria).filter((x) => x.campaignId === camp.id && x.negative && x.target.kind === "KEYWORD" && x.status !== "REMOVED");
        const conflicts: string[] = [];
        for (const k of agKws.filter((x) => !x.negative && x.status === "ENABLED")) {
          const t = k.target as { text: string };
          for (const n of [...negs, ...campNegs]) {
            const nt = n.target as { text: string; matchType: KeywordMatchType };
            if (negativeBlocks(t.text, nt.text, nt.matchType) && !conflicts.includes(n.id)) conflicts.push(n.id);
          }
        }
        if (conflicts.length) out.push({ type: "REMOVE_CONFLICTING_NEGATIVE_KEYWORD", campaignId: camp.id, adGroupId: ag.id, payload: { kind: "REMOVE_CRITERIA", criterionIds: conflicts }, weight: 0.8 });
      }
      // New keyword ideas from the brand universe in the campaign's themes.
      const ideas = brand.google.keywords
        .filter((k) => themes.has(k.theme) && !accountKeywords.has(normalizeKeyword(k.text)) && k.lpRelevance >= 0.55 && !k.branded)
        .sort((a, b) => b.monthlyVolume - a.monthlyVolume || (a.text < b.text ? -1 : 1))
        .slice(0, 6);
      if (ideas.length && groups.length) out.push({ type: "KEYWORD", campaignId: camp.id, adGroupId: groups[0]!.id, payload: { kind: "KEYWORDS", keywords: ideas.map((k) => ({ text: k.text, matchType: smart ? "BROAD" : "PHRASE", cpcBid: null })) }, weight: clamp(ideas.length / 6, 0.3, 1), impact: { base: wk, potential: scale(wk, 1.12) } });
      const nonBroad = kws.filter((k) => k.status === "ENABLED" && (k.target as { matchType: KeywordMatchType }).matchType !== "BROAD");
      if (smart && conv.biddable && nonBroad.length && conv30 >= 15 && groups.length)
        out.push({ type: "USE_BROAD_MATCH_KEYWORD", campaignId: camp.id, adGroupId: groups[0]!.id, payload: { kind: "KEYWORDS", keywords: nonBroad.slice(0, 10).map((k) => ({ text: (k.target as { text: string }).text, matchType: "BROAD" as const, cpcBid: null })) }, weight: 0.7, impact: { base: wk, potential: scale(wk, 1.18) } });
      if (!camp.networkSettings.targetSearchNetwork) out.push({ type: "SEARCH_PARTNERS_OPT_IN", campaignId: camp.id, adGroupId: null, payload: { kind: "SETTING", setting: "targetSearchNetwork", value: true }, weight: 0.5, impact: { base: wk, potential: scale(wk, 1.06) } });
      if (!camp.networkSettings.targetContentNetwork && smart) out.push({ type: "DISPLAY_EXPANSION_OPT_IN", campaignId: camp.id, adGroupId: null, payload: { kind: "SETTING", setting: "targetContentNetwork", value: true }, weight: 0.4 });
      if (camp.search && !camp.search.aiMax.enabled) out.push({ type: "AI_MAX_OPT_IN", campaignId: camp.id, adGroupId: null, payload: { kind: "SETTING", setting: "aiMax", value: true }, weight: 0.6, impact: { base: wk, potential: scale(wk, 1.14) } });
      // Assets
      const lvl = (ft: string) => (linkCount.get(`CAMPAIGN|${camp.id}|${ft}`) ?? 0) + (linkCount.get(`CUSTOMER|${c.id}|${ft}`) ?? 0) + groups.reduce((x, ag) => x + (linkCount.get(`AD_GROUP|${ag.id}|${ft}`) ?? 0), 0);
      if (lvl("SITELINK") < 4) out.push({ type: "SITELINK_ASSET", campaignId: camp.id, adGroupId: null, payload: { kind: "ASSETS", assetType: "SITELINK", suggestions: brand.creatives.sitelinks.slice(0, 4).map((s) => ({ type: "SITELINK" as const, linkText: s.text.slice(0, 25), description1: s.description1.slice(0, 35), description2: s.description2.slice(0, 35), finalUrls: [`${brand.website.replace(/\/$/, "")}${s.path}`], startDate: null, endDate: null })) }, weight: lvl("SITELINK") === 0 ? 1 : 0.5 });
      if (lvl("CALLOUT") < 4) out.push({ type: "CALLOUT_ASSET", campaignId: camp.id, adGroupId: null, payload: { kind: "ASSETS", assetType: "CALLOUT", suggestions: brand.creatives.callouts.slice(0, 4).map((t) => ({ type: "CALLOUT" as const, calloutText: t.slice(0, 25), startDate: null, endDate: null })) }, weight: 0.5 });
      if (isLocalBrand(brand) && lvl("CALL") === 0 && brand.identity.phone) out.push({ type: "CALL_ASSET", campaignId: camp.id, adGroupId: null, payload: { kind: "ASSETS", assetType: "CALL", suggestions: [{ type: "CALL", countryCode: "US", phoneNumber: brand.identity.phone, callConversionReportingState: "USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION", callConversionActionId: null, adScheduleTargets: [] }] }, weight: 0.7 });
      // Waste search terms (last 7 days) -> negatives
      const waste = new Map<string, number>();
      for (const r of termRows.get(camp.id) ?? []) {
        if (!r.term || r.term.startsWith("(")) continue;
        if (r.clicks > 0 && !r.conv) {
          const kd = cachedKeywordData(brand, r.term);
          if (kd.waste || kd.lpRelevance < 0.3) waste.set(r.term, (waste.get(r.term) ?? 0) + r.spend);
        }
      }
      if (waste.size) out.push({ type: "ADD_NEGATIVE_KEYWORDS", campaignId: camp.id, adGroupId: null, payload: { kind: "NEGATIVE_KEYWORDS", keywords: [...waste.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([t]) => ({ text: t, matchType: "PHRASE" as const })) }, weight: clamp(waste.size / 8, 0.3, 1) });
    }
    // Bidding
    if (conv.biddable && (camp.bidding.type === "MANUAL_CPC" || camp.bidding.type === "MAXIMIZE_CLICKS") && conv30 >= 15 && (camp.type === "SEARCH" || camp.type === "DISPLAY"))
      out.push({ type: "MAXIMIZE_CONVERSIONS_OPT_IN", campaignId: camp.id, adGroupId: null, payload: { kind: "BID_STRATEGY", to: "MAXIMIZE_CONVERSIONS", targetCpa: null, targetRoas: null }, weight: 0.8, impact: { base: wk, potential: { ...scale(wk, 1), conversions: r2(wk.conversions * 1.2) } } });
    if (conv.biddable && camp.bidding.type === "MANUAL_CPC" && conv30 < 15 && camp.type === "SEARCH" && cost30 > 0)
      out.push({ type: "MAXIMIZE_CLICKS_OPT_IN", campaignId: camp.id, adGroupId: null, payload: { kind: "BID_STRATEGY", to: "MAXIMIZE_CLICKS", targetCpa: null, targetRoas: null }, weight: 0.4 });
    if (conv.biddable && camp.bidding.type === "MAXIMIZE_CONVERSIONS" && camp.bidding.targetCpa === null && conv30 >= 30 && ["SEARCH", "PERFORMANCE_MAX", "DEMAND_GEN"].includes(camp.type))
      out.push({ type: "SET_TARGET_CPA", campaignId: camp.id, adGroupId: null, payload: { kind: "TARGET", field: "targetCpa", current: null, recommended: r2(cost30 / conv30) }, weight: 0.6 });
    if (conv.biddable && camp.bidding.type === "MAXIMIZE_CONVERSION_VALUE" && camp.bidding.targetRoas === null && conv30 >= 30 && cost30 > 0 && ["SEARCH", "PERFORMANCE_MAX", "SHOPPING"].includes(camp.type))
      out.push({ type: "SET_TARGET_ROAS", campaignId: camp.id, adGroupId: null, payload: { kind: "TARGET", field: "targetRoas", current: null, recommended: Math.round((value30 / cost30) * 100) / 100 }, weight: 0.6 });
    const tcpa = camp.bidding.targetCpa;
    if (tcpa && conv30 > 0 && cost30 / conv30 > tcpa * 1.3 && rt.hist.length >= 7)
      out.push({ type: rt.hist.slice(-7).reduce((s, d) => s + d[4], 0) < 1 ? "RAISE_TARGET_CPA_BID_TOO_LOW" : "RAISE_TARGET_CPA", campaignId: camp.id, adGroupId: null, payload: { kind: "TARGET", field: "targetCpa", current: tcpa, recommended: r2((cost30 / conv30) * 1.05) }, weight: 0.7 });
    else if (tcpa && rt.hist.length >= 7 && rt.hist.slice(-7).reduce((s, d) => s + d[1], 0) < (budget?.amount ?? 0) * 7 * 0.35)
      out.push({ type: "RAISE_TARGET_CPA_BID_TOO_LOW", campaignId: camp.id, adGroupId: null, payload: { kind: "TARGET", field: "targetCpa", current: tcpa, recommended: r2(tcpa * 1.3) }, weight: 0.8 });
    const troas = camp.bidding.targetRoas;
    if (troas && rt.hist.length >= 7 && cost30 > 0 && rt.hist.slice(-7).reduce((s, d) => s + d[1], 0) < (budget?.amount ?? 0) * 7 * 0.35)
      out.push({ type: "LOWER_TARGET_ROAS", campaignId: camp.id, adGroupId: null, payload: { kind: "TARGET", field: "targetRoas", current: troas, recommended: Math.round(troas * 0.8 * 100) / 100 }, weight: 0.7 });
    if (camp.type === "PERFORMANCE_MAX") {
      for (const ag of Object.values(g.assetGroups)) {
        if (ag.campaignId !== camp.id || ag.status !== "ENABLED") continue;
        if (ag.adStrength !== "GOOD" && ag.adStrength !== "EXCELLENT") out.push({ type: "IMPROVE_PERFORMANCE_MAX_AD_STRENGTH", campaignId: camp.id, adGroupId: null, payload: { kind: "NONE" }, weight: ag.adStrength === "POOR" || ag.adStrength === "INCOMPLETE" ? 1 : 0.5 });
      }
    }
    const merchantId = camp.shopping?.merchantId || camp.performanceMax?.merchant?.merchantId;
    if (merchantId) {
      const products = Object.values(g.merchant.products).filter((p) => p.merchantId === merchantId);
      const dis = products.filter((p) => p.status.shoppingAds === "NOT_APPROVED");
      const noGtin = products.filter((p) => p.issues.some((i) => i.code === "missing_gtin"));
      if (products.length && dis.length / products.length >= 0.1) out.push({ type: "SHOPPING_FIX_DISAPPROVED_PRODUCTS", campaignId: camp.id, adGroupId: null, payload: { kind: "PRODUCTS", merchantId, offerIds: dis.slice(0, 20).map((p) => p.offerId), issue: dis[0]!.issues[0]?.title ?? "Disapproved" }, weight: clamp(dis.length / products.length, 0.2, 1) });
      if (noGtin.length) out.push({ type: "SHOPPING_ADD_GTIN", campaignId: camp.id, adGroupId: null, payload: { kind: "PRODUCTS", merchantId, offerIds: noGtin.slice(0, 20).map((p) => p.offerId), issue: "Missing value [gtin]" }, weight: 0.5 });
      if (g.merchant.accounts[merchantId]?.status === "SUSPENDED") out.push({ type: "SHOPPING_FIX_SUSPENDED_MERCHANT_CENTER_ACCOUNT", campaignId: camp.id, adGroupId: null, payload: { kind: "NONE" }, weight: 1 });
    }
  }
  // Account-level
  const tagMissing = !c.googleTag.installed;
  const noActions = !Object.values(g.conversionActions).some((a) => a.customerId === c.id && a.status === "ENABLED");
  if (campaigns.length && (anySmartUntracked || tagMissing || noActions)) out.push({ type: "FIX_CONVERSION_TRACKING", campaignId: null, adGroupId: null, payload: { kind: "NONE" }, weight: 1 });
  if (c.googleTag.installed && !c.settings.enhancedConversions.web && Object.values(g.conversionActions).some((a) => a.customerId === c.id && a.status === "ENABLED" && a.origin === "WEBSITE"))
    out.push({ type: "ENHANCED_CONVERSIONS_OPT_IN", campaignId: null, adGroupId: null, payload: { kind: "NONE" }, weight: 0.6 });
  if (c.googleTag.installed && c.googleTag.coverage > 0 && c.googleTag.coverage < 0.9) out.push({ type: "IMPROVE_GOOGLE_TAG_COVERAGE", campaignId: null, adGroupId: null, payload: { kind: "NONE" }, weight: 1 - c.googleTag.coverage });
  const searchConv = campaigns.filter((x) => x.type === "SEARCH").reduce((s, x) => s + campaignRt(draft, x.id).hist.slice(-30).reduce((a, d) => a + d[4], 0), 0);
  if (campaigns.length && !campaigns.some((x) => x.type === "PERFORMANCE_MAX") && searchConv >= 20) out.push({ type: "PERFORMANCE_MAX_OPT_IN", campaignId: null, adGroupId: null, payload: { kind: "NONE" }, weight: 0.5 });
  for (const ul of Object.values(g.userLists)) {
    if (ul.customerId === c.id && ul.type === "CRM_BASED" && ul.crm?.lastUploadAt && (Date.parse(draft.now) - Date.parse(ul.crm.lastUploadAt)) / 86_400_000 >= 90)
      out.push({ type: "REFRESH_CUSTOMER_MATCH_LIST", campaignId: null, adGroupId: null, payload: { kind: "NONE" }, weight: 0.5 });
  }
  return out.filter((p) => {
    const spec = RECOMMENDATION_TYPES[p.type];
    if (spec.campaignTypes === "ALL" || !p.campaignId) return true;
    const camp = g.campaigns[p.campaignId];
    return !!camp && spec.campaignTypes.includes(camp.type);
  });
}

function addDaysIso(date: ISODate, n: number): ISODate {
  return new Date(Date.parse(date + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
}

const keyOf = (r: { type: string; campaignId: string | null; adGroupId: string | null }) => `${r.type}|${r.campaignId ?? ""}|${r.adGroupId ?? ""}`;

export function refreshRecommendations(draft: SimState, ctx: Ctx, c: GoogleCustomer): void {
  const g = draft.google;
  const props = proposals(draft, c);
  const now = draft.now;
  const existing = new Map<string, GoogleRecommendation>();
  for (const r of Object.values(g.recommendations)) {
    if (r.customerId !== c.id) continue;
    const k = keyOf(r);
    const cur = existing.get(k);
    if (!cur || r.createdAt > cur.createdAt) existing.set(k, r);
  }
  const seen = new Set<string>();
  for (const p of props) {
    const k = keyOf(p);
    seen.add(k);
    const spec = RECOMMENDATION_TYPES[p.type];
    const [lo, hi] = spec.upliftRange;
    const uplift = Math.round((lo + (hi - lo) * clamp(p.weight * (0.75 + 0.5 * unit("rec", k)), 0, 1)) * 10) / 10;
    const cur = existing.get(k);
    if (cur && cur.status === "ACTIVE") {
      cur.payload = p.payload;
      cur.impact = p.impact ?? cur.impact;
      cur.scoreUplift = uplift;
      continue;
    }
    if (cur && (cur.status === "DISMISSED" || cur.status === "APPLIED") && cur.resolvedAt && (Date.parse(now) - Date.parse(cur.resolvedAt)) / 86_400_000 < OPTIMIZATION_SCORE.reappearAfterDays) continue;
    const id = googleId(idCtx(draft), "recommendation");
    const rec: GoogleRecommendation = { id, customerId: c.id, type: p.type, campaignId: p.campaignId, adGroupId: p.adGroupId, payload: p.payload, impact: p.impact ?? null, scoreUplift: uplift, status: "ACTIVE", autoApplied: false, createdAt: now, expiresAt: addHours(now, 24 * 30), resolvedAt: null };
    g.recommendations[id] = rec;
    if (c.autoApplyRecommendationTypes.includes(p.type) && spec.autoApplyEligible) autoApply(draft, ctx, rec);
  }
  for (const r of Object.values(g.recommendations)) {
    if (r.customerId !== c.id || r.status !== "ACTIVE") continue;
    if (!seen.has(keyOf(r)) || (r.expiresAt && now >= r.expiresAt)) {
      r.status = "EXPIRED";
      r.resolvedAt = now;
    }
  }
  // Bound stored recommendations: expired ones (never acted on, not shown) go after 7 days; dismissed/applied ones
  // (Recommendations history, reappear cooldown) after 60 days; and at most MAX_RESOLVED_RECS resolved per customer.
  const resolved: Array<[string, GoogleRecommendation]> = [];
  for (const [id, r] of Object.entries(g.recommendations)) {
    if (r.customerId !== c.id || r.status === "ACTIVE" || !r.resolvedAt) continue;
    const age = (Date.parse(now) - Date.parse(r.resolvedAt)) / 86_400_000;
    if (age > (r.status === "EXPIRED" ? 7 : 60)) delete g.recommendations[id];
    else resolved.push([id, r]);
  }
  if (resolved.length > MAX_RESOLVED_RECS) {
    resolved.sort((a, b) => (a[1].resolvedAt! < b[1].resolvedAt! ? -1 : a[1].resolvedAt! > b[1].resolvedAt! ? 1 : a[0] < b[0] ? -1 : 1));
    for (const [id] of resolved.slice(0, resolved.length - MAX_RESOLVED_RECS)) delete g.recommendations[id];
  }
  customerRt(draft, c.id).lastRecsDay = accountDate(draft, c.id, now);
}

/** Auto-apply (Recommendations > Auto-apply) for the types delivery can apply safely. */
function autoApply(draft: SimState, ctx: Ctx, rec: GoogleRecommendation): void {
  const g = draft.google;
  const camp = rec.campaignId ? g.campaigns[rec.campaignId] : undefined;
  const sysCtx = { nextId: idCtx(draft).nextId, now: draft.now, actor: "system" as const };
  const change = (resourceType: Parameters<typeof recordChange>[2]["resourceType"], resourceId: string, summary: string, changedFields: string[], oldValue: Record<string, unknown> | null, newValue: Record<string, unknown> | null, operation: "CREATE" | "UPDATE" | "REMOVE" = "UPDATE") =>
    recordChange(draft, sysCtx, { customerId: rec.customerId, resourceType, resourceId, operation, campaignId: rec.campaignId, adGroupId: rec.adGroupId, changedFields, oldValue, newValue, summary, clientType: "GOOGLE_ADS_RECOMMENDATIONS", userEmail: SYSTEM_ACTORS.autoApply });
  let applied = false;
  const p = rec.payload;
  if ((rec.type === "KEYWORD" || rec.type === "USE_BROAD_MATCH_KEYWORD") && p.kind === "KEYWORDS" && rec.adGroupId && camp) {
    const existing = new Set(Object.values(g.adGroupCriteria).filter((k) => k.adGroupId === rec.adGroupId && k.target.kind === "KEYWORD").map((k) => `${normalizeKeyword((k.target as { text: string }).text)}|${(k.target as { matchType: string }).matchType}`));
    for (const kw of p.keywords) {
      if (existing.has(`${normalizeKeyword(kw.text)}|${kw.matchType}`)) continue;
      const id = googleId(idCtx(draft), "criterion");
      g.adGroupCriteria[id] = {
        id, customerId: rec.customerId, campaignId: camp.id, adGroupId: rec.adGroupId, negative: false, status: "ENABLED", target: { kind: "KEYWORD", text: kw.text, matchType: kw.matchType },
        cpcBid: kw.cpcBid, bidModifier: null, finalUrls: [], finalMobileUrls: [], trackingTemplate: null, finalUrlSuffix: null, labelIds: [], policy: null, quality: null, servingStatus: null, lastImpressionAt: null, source: "RECOMMENDATION", createdAt: draft.now, updatedAt: draft.now,
      };
      change("AD_GROUP_CRITERION", id, `Keyword added: ${kw.matchType === "EXACT" ? `[${kw.text}]` : kw.matchType === "PHRASE" ? `"${kw.text}"` : kw.text}`, ["text", "matchType"], null, { text: kw.text, matchType: kw.matchType }, "CREATE");
    }
    applied = true;
  } else if (p.kind === "SETTING" && camp) {
    if (p.setting === "targetSearchNetwork" || p.setting === "targetContentNetwork") {
      const old = camp.networkSettings[p.setting];
      camp.networkSettings[p.setting] = true;
      change("CAMPAIGN", camp.id, p.setting === "targetSearchNetwork" ? "Networks changed: Google search partners added" : "Networks changed: Display Network added", [`networkSettings.${p.setting}`], { [p.setting]: old }, { [p.setting]: true });
      applied = true;
    } else if (p.setting === "adRotation" && rec.adGroupId && g.adGroups[rec.adGroupId]) {
      g.adGroups[rec.adGroupId]!.adRotation = "OPTIMIZE";
      change("AD_GROUP", rec.adGroupId, "Ad rotation changed from Do not optimize to Optimize", ["adRotation"], { adRotation: "ROTATE_FOREVER" }, { adRotation: "OPTIMIZE" });
      applied = true;
    }
  } else if (p.kind === "TARGET" && camp && (rec.type === "SET_TARGET_CPA" || rec.type === "SET_TARGET_ROAS")) {
    const old = camp.bidding[p.field];
    camp.bidding[p.field] = p.recommended;
    change("CAMPAIGN", camp.id, p.field === "targetCpa" ? `Target CPA set to ${formatMoney(p.recommended)}` : `Target ROAS set to ${Math.round(p.recommended * 100)}%`, [`bidding.${p.field}`], { [p.field]: old }, { [p.field]: p.recommended });
    applied = true;
  } else if (p.kind === "BID_STRATEGY" && camp && (rec.type === "MAXIMIZE_CONVERSIONS_OPT_IN" || rec.type === "MAXIMIZE_CLICKS_OPT_IN")) {
    const old = camp.bidding.type;
    camp.bidding = { ...defaultBidding(p.to), focus: camp.bidding.focus };
    camp.serving.bidStrategy = { status: "LEARNING_NEW", reasons: ["LEARNING_NEW"], learningStartedAt: null, learningEndsAt: null };
    change("CAMPAIGN", camp.id, `Bid strategy changed from ${old} to ${p.to}`, ["bidding.type"], { type: old }, { type: p.to });
    applied = true;
  } else if (rec.type === "REMOVE_CONFLICTING_NEGATIVE_KEYWORD" && p.kind === "REMOVE_CRITERIA") {
    for (const id of p.criterionIds) {
      const k = g.adGroupCriteria[id] ?? g.campaignCriteria[id];
      if (!k) continue;
      k.status = "REMOVED";
      change(g.adGroupCriteria[id] ? "AD_GROUP_CRITERION" : "CAMPAIGN_CRITERION", id, "Negative keyword removed", ["status"], { status: "ENABLED" }, { status: "REMOVED" }, "REMOVE");
    }
    applied = true;
  }
  if (applied) {
    rec.status = "APPLIED";
    rec.autoApplied = true;
    rec.resolvedAt = draft.now;
    ctx.notify({ platform: "google", accountId: rec.customerId, severity: "info", title: `Auto-applied: ${RECOMMENDATION_TYPES[rec.type].title}`, body: camp ? `Applied to "${camp.name}". You can review this in Change history.` : "Review this in Change history.", ref: camp ? { kind: "campaign", id: camp.id } : undefined });
  }
}

/** Cap on resolved (applied / dismissed / expired) recommendations kept per customer (state size bound). */
const MAX_RESOLVED_RECS = 60;

/** Campaign and account optimization score from active recommendations. */
export function computeOptimizationScores(draft: SimState, c: GoogleCustomer): void {
  const g = draft.google;
  const recs = Object.values(g.recommendations).filter((r) => r.customerId === c.id && r.status === "ACTIVE");
  const accountUplift = recs.filter((r) => !r.campaignId).reduce((s, r) => s + r.scoreUplift, 0);
  let wsum = 0;
  let ssum = 0;
  let any = false;
  for (const camp of Object.values(g.campaigns)) {
    if (camp.customerId !== c.id) continue;
    if (camp.status !== "ENABLED" || camp.isDraft || !OPTIMIZATION_SCORE.campaignTypes.includes(camp.type)) {
      camp.serving.optimizationScore = null;
      continue;
    }
    const up = recs.filter((r) => r.campaignId === camp.id).reduce((s, r) => s + r.scoreUplift, 0) + accountUplift * 0.6;
    const score = Math.round(clamp(1 - up / 100, 0.05, 1) * 1000) / 1000;
    camp.serving.optimizationScore = score;
    const spend = campaignRt(draft, camp.id).hist.slice(-30).reduce((s, d) => s + d[1], 0);
    const w = spend > 0 ? spend : 0.01;
    wsum += w;
    ssum += w * score;
    any = true;
  }
  c.optimizationScore = any ? Math.round((ssum / wsum) * 1000) / 1000 : null;
}

export type { GoogleCampaign };
