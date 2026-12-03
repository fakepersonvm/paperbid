// OWNER: google-delivery. Daily delivery plan per customer: which searches each keyword / AI Max ad group / PMax asset
// group is eligible for (query universe from the brand's keyword universe and query variants, match types, close
// variants, broad match and AI Max expansion, negative keyword blocking, one ad per advertiser per query with
// Google's keyword prioritization), auction-time quality, reference bids and the competition tier.
//
// Keyword prioritization ("About keyword matching options", https://support.google.com/google-ads/answer/7478529,
// verified 2026-11): a keyword identical to the search term is preferred (exact first); otherwise the keyword with the
// highest Ad Rank. PMax vs Search: an exact-match Search keyword identical to the query wins, otherwise the higher Ad
// Rank (spec PMAX_CONTROLS.auctionPriority).
//
// The plan is a pure function of the workspace (config, runtime memory, market conditions) and the date, so it is
// cached in memory keyed by workspace id/seed, customer, date, the command log sequence and a delivery epoch.

import { dayOfWeek, type ISODate } from "../../core/time.ts";
import type { SimState } from "../../core/types.ts";
import { dailySearchVolume, marketConditions } from "../../market/conditions.ts";
import type { FullBrand, KeywordData } from "../../market/types.ts";
import { BID_STRATEGIES } from "../spec/bidding.ts";
import type {
  GoogleAd,
  GoogleAdGroup,
  GoogleBidStrategySettings,
  GoogleCampaign,
  GoogleCustomer,
  GoogleResponsiveSearchAd,
  KeywordMatchType,
} from "../types.ts";
import { auctionField, tierOf, type AuctionField } from "./auction.ts";
import { QUALITY, SMART_BIDDING } from "./constants.ts";
import {
  TEXT_AD_TYPES,
  assetGroupServes,
  brandOf,
  conversionSetup,
  inFlight,
  isLocalBrand,
  policyReach,
  policyServes,
  servingAds,
  targetingCtx,
  type ConvSetup,
  type TargetingCtx,
} from "./context.ts";
import { blockedBy, cachedKeywordData, cachedMatchType, cachedVariants, normQuery, tokenCoverage, type NegativeRule, type SearchTermMatchType } from "./matching.ts";
import { buildMediaPlan, type MediaPlan } from "./media.ts";
import { buildShoppingPlan, feedServedShare, resolveShoppingConflicts, type ShoppingPlan } from "./shopping.ts";
import { clamp, lastLogSeq, peekCampaignRt, peekCustomerRt, peekQualityRt, streamFor } from "./util.ts";

export type StrategyKind = "MANUAL" | "CLICKS" | "CONV" | "VALUE" | "IS" | "CPM" | "CPV" | "CPC_TARGET";

export interface PlanQuery {
  q: string;
  /** Eligible searches per day for this query (after geo/language, before devices/hours). */
  vol: number;
  rel: number;
  ctrM: number;
  cvrM: number;
  mt: SearchTermMatchType;
  src: "KEYWORD" | "AI_MAX_BROAD_MATCH" | "AI_MAX_KEYWORDLESS" | "PMAX" | "DSA";
  branded: boolean;
  waste?: string;
  /** Identical to the keyword text (exact match IS denominator). */
  exact: boolean;
}

export interface SearchUnit {
  key: string;
  campaignId: string;
  groupId: string;
  /** Keyword criterion id; "" for keywordless (AI Max / PMax / DSA). */
  criterionId: string;
  kwText: string;
  matchType: KeywordMatchType | null;
  daily: number;
  queries: PlanQuery[];
  /** Expected CTR at the top position (blend of queries, quality, assets), before position factor. */
  ctrTop: number;
  /** Attractiveness multiplier inside ctrTop (ad strength x keyword coverage x assets); CTR / attract = average ad. */
  attract: number;
  /** True click -> primary-funnel conversion rate. */
  cvr: number;
  /** Smart Bidding's prediction multiplier today (1 = perfect). */
  predErr: number;
  q: number;
  qc: { e: number; r: number; l: number };
  refBid: number;
  maxCpc: number | null;
  tier: number;
  exactShare: number;
  branded: boolean;
  newShare: number;
  lpRelevance: number;
  reach: number;
}

export interface AdWeight {
  id: string;
  w: number;
  url: string;
}

export interface CampaignPlan {
  id: string;
  type: GoogleCampaign["type"];
  budgetId: string;
  strategy: StrategyKind;
  bidding: GoogleBidStrategySettings;
  smart: boolean;
  conv: ConvSetup;
  targeting: TargetingCtx;
  units: SearchUnit[];
  ads: Record<string, AdWeight[]>;
  partners: boolean;
  displayExpansion: boolean;
  aiMax: boolean;
  /** Final URL expansion share of clicks sent to Google-selected pages. */
  fueShare: number;
  media: MediaPlan | null;
  shopping: ShoppingPlan | null;
  /** Share of traffic this campaign gets in a running experiment (1 when none). */
  expShare: number;
  /** Expected eligible searches per day (all units) for demand-led pacing. */
  demandDaily: number;
  website: string;
}

export interface CustomerPlan {
  key: string;
  customerId: string;
  date: ISODate;
  brand: FullBrand;
  field: AuctionField;
  campaigns: CampaignPlan[];
  cpcIndex: number;
  ctrIndex: number;
  cvrIndex: number;
}

// Keyed by the identity of the state's campaign map (a new object after every apply()/advance() clone), so plans are
// never shared between different workspaces or state versions; within one advance() they're reused hour to hour.
const planCache = new WeakMap<object, Map<string, CustomerPlan>>();

/** Headroom over the daily budget before a budget-limited campaign hands auctions to another campaign's keyword
 * (budgets can overdeliver up to 2x on a day; demand estimates are rough). Sim constant. */
const BUDGET_FALLBACK_SLACK = 1.25;

export function planKey(state: SimState, customerId: string, date: ISODate): string {
  return `${state.id}|${state.seed}|${customerId}|${date}|${lastLogSeq(state)}|${peekCustomerRt(state, customerId)?.epoch ?? 0}|${state.brands[state.accounts[customerId]?.brandId ?? ""]?.market?.history.length ?? 0}`;
}

export function getPlan(state: SimState, customerId: string, date: ISODate): CustomerPlan | null {
  const key = planKey(state, customerId, date);
  let bucket = planCache.get(state.google.campaigns);
  if (!bucket) planCache.set(state.google.campaigns, (bucket = new Map()));
  const hit = bucket.get(key);
  if (hit) return hit;
  const plan = buildPlan(state, customerId, date, key);
  if (plan) {
    if (bucket.size > 50) bucket.clear();
    bucket.set(key, plan);
  }
  return plan;
}

export function effectiveBidding(state: SimState, c: GoogleCampaign): GoogleBidStrategySettings {
  if (c.bidding.portfolioId) {
    const p = state.google.biddingStrategies[c.bidding.portfolioId];
    if (p && p.status === "ENABLED") return p.settings;
  }
  return c.bidding;
}

export function strategyKind(b: GoogleBidStrategySettings): StrategyKind {
  switch (b.type) {
    case "MANUAL_CPC":
    case "COMMISSION":
      return "MANUAL";
    case "MAXIMIZE_CLICKS":
      return "CLICKS";
    case "MAXIMIZE_CONVERSIONS":
    case "TARGET_CPA":
      return "CONV";
    case "MAXIMIZE_CONVERSION_VALUE":
    case "TARGET_ROAS":
      return "VALUE";
    case "TARGET_IMPRESSION_SHARE":
      return "IS";
    case "MANUAL_CPM":
    case "TARGET_CPM":
      return "CPM";
    case "MANUAL_CPV":
    case "TARGET_CPV":
      return "CPV";
    case "TARGET_CPC":
      return "CPC_TARGET";
  }
}

/** Campaigns that can enter auctions today (config only; hourly gating handles budget/schedule/account). */
export function deliverableCampaigns(state: SimState, customerId: string, date: ISODate): GoogleCampaign[] {
  return Object.values(state.google.campaigns)
    .filter((c) => c.customerId === customerId && c.status === "ENABLED" && !c.isDraft && inFlight(c, date))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

function experimentShare(state: SimState, c: GoogleCampaign, date: ISODate): number {
  if (!c.experiment) return 1;
  const e = state.google.experiments[c.experiment.experimentId];
  if (!e || e.status !== "ENABLED" || date < e.startDate || (e.endDate && date > e.endDate)) return c.experiment.role === "TRIAL" ? 0 : 1;
  const split = clamp(e.trafficSplitPercent / 100, 0.01, 0.99);
  return c.experiment.role === "TRIAL" ? split : 1 - split;
}

interface AssetCounts {
  sitelinks: number;
  callouts: number;
  snippets: number;
  images: number;
  call: number;
  businessName: number;
}

function assetCounts(state: SimState, customerId: string, campaignId: string, adGroupId: string | null): AssetCounts {
  const n: AssetCounts = { sitelinks: 0, callouts: 0, snippets: 0, images: 0, call: 0, businessName: 0 };
  for (const l of Object.values(state.google.assetLinks)) {
    if (l.status !== "ENABLED") continue;
    const ok = (l.level === "CUSTOMER" && l.ownerId === customerId) || (l.level === "CAMPAIGN" && l.ownerId === campaignId) || (adGroupId !== null && l.level === "AD_GROUP" && l.ownerId === adGroupId);
    if (!ok) continue;
    const a = state.google.assets[l.assetId];
    if (!a || !policyServes(a.policy)) continue;
    if (l.fieldType === "SITELINK") n.sitelinks++;
    else if (l.fieldType === "CALLOUT") n.callouts++;
    else if (l.fieldType === "STRUCTURED_SNIPPET") n.snippets++;
    else if (l.fieldType === "AD_IMAGE" || l.fieldType === "MARKETING_IMAGE" || l.fieldType === "SQUARE_MARKETING_IMAGE") n.images++;
    else if (l.fieldType === "CALL") n.call++;
    else if (l.fieldType === "BUSINESS_NAME" || l.fieldType === "BUSINESS_LOGO") n.businessName++;
  }
  // Account-level automatically created assets (dynamic sitelinks/callouts) partly fill gaps.
  return n;
}

function assetImpact(n: AssetCounts, customer: GoogleCustomer): { rank: number; ctr: number } {
  const A = QUALITY.assets;
  const C = QUALITY.assetsCtr;
  const auto = customer.settings.automatedAssets;
  const sl = n.sitelinks + (auto.dynamicSitelinks && n.sitelinks < 2 ? 1 : 0);
  let rank = 1;
  let ctr = 1;
  const apply = (r: number, c: number) => {
    rank *= r;
    ctr *= c;
  };
  if (sl >= 4) apply(A.sitelinks4, C.sitelinks4);
  else if (sl >= 2) apply(A.sitelinks2, C.sitelinks2);
  if (n.callouts + (auto.dynamicCallouts ? 1 : 0) >= 2) apply(A.callouts, C.callouts);
  if (n.snippets + (auto.dynamicStructuredSnippets ? 1 : 0) >= 1) apply(A.snippets, C.snippets);
  if (n.images >= 1 || auto.dynamicImages) apply(A.images, n.images >= 1 ? C.images : 1.02);
  if (n.call >= 1) apply(A.call, C.call);
  if (n.businessName >= 1 || auto.businessLogoAndName) rank *= A.businessName;
  return { rank, ctr };
}

function domainOf(url: string): string {
  return url.replace(/^https?:\/\//, "").split("/")[0]!.replace(/^www\./, "").toLowerCase();
}

/** Landing page experience factor 0.5..1.2 (brand page quality, speed, keyword relevance, final URL on the brand site). */
export function landingFactor(brand: FullBrand, lpRelevance: number, url: string): number {
  const lp = brand.landingPage;
  const onSite = !url || domainOf(url) === domainOf(brand.website) || domainOf(url) === domainOf(lp.url);
  const quality = clamp(lp.quality / 10, 0.1, 1);
  const speed = lp.loadTimeSec <= 2.5 ? 1 : lp.loadTimeSec <= 4 ? 0.93 : 0.82;
  const mobile = lp.mobileFriendly ? 1 : 0.88;
  return clamp((0.52 + 0.68 * (0.6 * quality + 0.4 * clamp(lpRelevance, 0, 1))) * speed * mobile * (onSite ? 1 : 0.6), 0.45, 1.22);
}

function adTextBlob(a: GoogleAd): string {
  const x = a as GoogleResponsiveSearchAd & { headlines?: Array<{ text: string }>; headline?: string; headlinePart1?: string; headlinePart2?: string };
  const parts: string[] = [];
  if (Array.isArray(x.headlines)) for (const h of x.headlines) parts.push(h.text);
  if (x.headlinePart1) parts.push(x.headlinePart1, x.headlinePart2 ?? "");
  if (x.headline) parts.push(x.headline);
  return parts.join(" ");
}

export function negativeRules(state: SimState, customer: GoogleCustomer, c: GoogleCampaign): { campaign: NegativeRule[]; byGroup: Map<string, NegativeRule[]> } {
  const out: NegativeRule[] = [];
  const g = state.google;
  const setIds = new Set(c.sharedSetIds);
  const accountSet = customer.accountNegativeKeywordSetId;
  const accountApplies = c.type === "SEARCH" || c.type === "SHOPPING" || c.type === "PERFORMANCE_MAX";
  for (const sc of Object.values(g.sharedCriteria)) {
    if (sc.target.kind !== "KEYWORD") continue;
    const set = g.sharedSets[sc.sharedSetId];
    if (!set || set.status !== "ENABLED") continue;
    if (set.type === "NEGATIVE_KEYWORDS" && setIds.has(set.id)) out.push({ text: sc.target.text, matchType: sc.target.matchType, level: "SHARED_LIST", id: sc.id });
    else if (set.type === "ACCOUNT_LEVEL_NEGATIVE_KEYWORDS" && accountApplies && (set.id === accountSet || set.customerId === customer.id))
      out.push({ text: sc.target.text, matchType: sc.target.matchType, level: "ACCOUNT", id: sc.id });
  }
  for (const cc of Object.values(g.campaignCriteria)) {
    if (cc.campaignId !== c.id || !cc.negative || cc.status === "REMOVED" || cc.target.kind !== "KEYWORD") continue;
    out.push({ text: cc.target.text, matchType: cc.target.matchType, level: "CAMPAIGN", id: cc.id });
  }
  const byGroup = new Map<string, NegativeRule[]>();
  for (const k of Object.values(g.adGroupCriteria)) {
    if (k.campaignId !== c.id || !k.negative || k.status === "REMOVED" || k.target.kind !== "KEYWORD") continue;
    const arr = byGroup.get(k.adGroupId) ?? [];
    arr.push({ text: k.target.text, matchType: k.target.matchType, level: "AD_GROUP", id: k.id });
    byGroup.set(k.adGroupId, arr);
  }
  return { campaign: out, byGroup };
}

/** Brand / competitor names excluded via brand lists (PMax brand exclusions, AI Max brand exclusions). */
function brandExclusions(state: SimState, setIds: string[]): string[] {
  if (!setIds.length) return [];
  const ids = new Set(setIds);
  const names: string[] = [];
  for (const sc of Object.values(state.google.sharedCriteria)) if (ids.has(sc.sharedSetId) && sc.target.kind === "BRAND") names.push(normQuery(sc.target.brandName));
  return names;
}

interface Candidate {
  c: GoogleCampaign;
  cp: CampaignPlan;
  groupId: string;
  criterionId: string;
  kwText: string;
  matchType: KeywordMatchType | null;
  src: PlanQuery["src"];
  mt: SearchTermMatchType;
  rel: number;
  waste?: string;
  identical: boolean;
  estRank: number;
  kd: KeywordData;
  unitKey: string;
  coverage: number;
  geoBoost: number;
  qInfo: { e: number; a: number; r: number; l: number; ctrAsset: number; rankAsset: number; reach: number };
  maxCpc: number | null;
}

function buildPlan(state: SimState, customerId: string, date: ISODate, key: string): CustomerPlan | null {
  const customer = state.google.customers[customerId];
  const brand = brandOf(state, customerId);
  if (!customer || !brand) return null;
  const campaigns = deliverableCampaigns(state, customerId, date);
  const gc = marketConditions(state, "google", date, brand.id);
  const field = auctionField(state, brand, date);
  const plan: CustomerPlan = { key, customerId, date, brand, field, campaigns: [], cpcIndex: gc.costIndex, ctrIndex: gc.ctrIndex, cvrIndex: gc.cvrIndex };
  if (!campaigns.length) return plan;
  const rng = streamFor(state, "plan", customerId, date);
  const refBidOf = (kd: KeywordData) => Math.max(0.05, ((kd.lowTopBid + kd.highTopBid) / 2) * gc.costIndex);
  const universe = new Map<string, KeywordData>();
  for (const k of brand.google.keywords) universe.set(normQuery(k.text), k);
  const dailyCache = new Map<string, number>();
  const dailyOf = (kd: KeywordData): number => {
    const k = normQuery(kd.text);
    let v = dailyCache.get(k);
    if (v === undefined) {
      v = dailySearchVolume(state, brand, kd, date);
      dailyCache.set(k, v);
    }
    return v;
  };
  const brandTok = normQuery(brand.name).split(" ").filter((t) => t.length > 3)[0] ?? normQuery(brand.name);
  const isBranded = (q: string) => (" " + q + " ").includes(" " + brandTok) || q.replace(/ /g, "").includes(normQuery(brand.name).replace(/ /g, ""));

  // Query volumes: known universe queries use Keyword Planner data; synthesized variants derive from their parent.
  const vol = new Map<string, number>();
  const noteVol = (q: string, v: number) => {
    const known = universe.get(q);
    const val = known ? dailyOf(known) : v;
    if (val > (vol.get(q) ?? 0)) vol.set(q, val);
  };

  const candidates = new Map<string, Candidate[]>();
  const push = (q: string, cand: Candidate) => {
    const arr = candidates.get(q);
    if (arr) arr.push(cand);
    else candidates.set(q, [cand]);
  };

  for (const c of campaigns) {
    const bidding = effectiveBidding(state, c);
    const strategy = strategyKind(bidding);
    const conv = conversionSetup(state, customer, c, brand);
    const targeting = targetingCtx(state, c, brand);
    const cp: CampaignPlan = {
      id: c.id,
      type: c.type,
      budgetId: c.budgetId,
      strategy,
      bidding,
      smart: BID_STRATEGIES[bidding.type].smartBidding,
      conv,
      targeting,
      units: [],
      ads: {},
      partners: c.type === "SEARCH" ? c.networkSettings.targetSearchNetwork : c.type === "PERFORMANCE_MAX" ? (c.performanceMax?.searchPartners ?? true) : c.type === "SHOPPING" ? c.networkSettings.targetSearchNetwork : false,
      displayExpansion: c.type === "SEARCH" && c.networkSettings.targetContentNetwork,
      aiMax: c.type === "SEARCH" && !!c.search?.aiMax.enabled,
      fueShare: c.type === "SEARCH" ? (c.search?.aiMax.enabled && c.search.aiMax.finalUrlExpansion ? 0.22 : 0) : c.type === "PERFORMANCE_MAX" ? (c.performanceMax?.finalUrlExpansion ? 0.3 : 0) : 0,
      media: null,
      shopping: null,
      expShare: experimentShare(state, c, date),
      demandDaily: 0,
      website: brand.website,
    };
    if (cp.expShare <= 0) continue;
    plan.campaigns.push(cp);
    const lambda = peekCampaignRt(state, c.id)?.lambda || SMART_BIDDING.initialLambda;
    const geoCov = Math.min(1, targeting.geo);
    const geoBoost = Math.max(1, targeting.geo) * targeting.lang * (1 + targeting.interest) * cp.expShare;
    if (geoCov <= 0 || targeting.lang <= 0) continue;
    const neg = c.type === "SEARCH" || c.type === "PERFORMANCE_MAX" || c.type === "SHOPPING" ? negativeRules(state, customer, c) : { campaign: [], byGroup: new Map<string, NegativeRule[]>() };

    if (c.type === "SEARCH") {
      const groups = Object.values(state.google.adGroups).filter((g) => g.campaignId === c.id && g.status === "ENABLED").sort((a, b) => (a.id < b.id ? -1 : 1));
      for (const g of groups) {
        const ads = servingAds(state, g, TEXT_AD_TYPES);
        if (!ads.length) continue;
        cp.ads[g.id] = adWeights(ads, g, brand);
        const text = ads.map(adTextBlob).join(" ");
        const bestStrength = Math.max(...ads.map((a) => QUALITY.adStrength[a.adStrength] ?? 0.92));
        const reach = Math.max(...ads.map((a) => policyReach(a.policy)));
        const url = cp.ads[g.id]![0]!.url;
        const counts = assetCounts(state, customerId, c.id, g.id);
        const impact = assetImpact(counts, customer);
        const groupNeg = [...neg.campaign, ...(neg.byGroup.get(g.id) ?? [])];
        const kws = Object.values(state.google.adGroupCriteria)
          .filter((k) => k.adGroupId === g.id && !k.negative && k.status === "ENABLED" && k.target.kind === "KEYWORD" && policyServes(k.policy))
          .sort((a, b) => (a.id < b.id ? -1 : 1));
        const themes = new Map<string, number>();
        const kdOf = new Map<string, KeywordData>();
        for (const k of kws) {
          const kd = cachedKeywordData(brand, (k.target as { text: string }).text);
          kdOf.set(k.id, kd);
          themes.set(kd.theme, (themes.get(kd.theme) ?? 0) + 1);
        }
        const aiMaxGroup = cp.aiMax && (g.aiMax?.searchTermMatching ?? true);
        const exclBrands = cp.aiMax ? brandExclusions(state, c.search?.aiMax.brandExclusionSetIds ?? []) : [];
        for (const k of kws) {
          const t = k.target as { text: string; matchType: KeywordMatchType };
          const kd = kdOf.get(k.id)!;
          const mt: KeywordMatchType = c.search?.broadMatchForAllKeywords ? "BROAD" : t.matchType;
          const qi = qualityInputs(state, `kw:${k.id}`, bestStrength, tokenCoverage(t.text, text), (themes.get(kd.theme) ?? 1) / kws.length, landingFactor(brand, kd.lpRelevance, k.finalUrls[0] ?? url), impact, reach);
          const maxCpc = k.cpcBid ?? g.cpcBid ?? null;
          const estBid = strategy === "MANUAL" ? (maxCpc ?? 1) : refBidOf(kd) * lambda * (strategy === "CONV" || strategy === "VALUE" ? 1.05 : 1);
          const est = estBid * qi.e * qi.r * qi.l * qi.rankAsset;
          const base = { c, cp, groupId: g.id, criterionId: k.id, kwText: normQuery(t.text), matchType: mt, kd, unitKey: k.id, coverage: geoCov, geoBoost, qInfo: qi, maxCpc, estRank: est };
          const set = cachedVariants(brand, t.text, mt);
          const self = set.variants[0]?.share || 1;
          const selfDaily = dailyOf(kd);
          const seen = new Set<string>();
          for (const v of set.variants) {
            if (blockedBy(v.query, groupNeg) || exclBrands.some((b) => v.query.includes(b))) continue;
            seen.add(v.query);
            noteVol(v.query, (selfDaily * v.share) / self);
            push(v.query, { ...base, src: "KEYWORD", mt: cachedMatchType(v.query, t.text, mt), rel: v.relevance, waste: v.waste, identical: v.query === normQuery(t.text) });
          }
          if (aiMaxGroup && mt !== "BROAD") {
            // AI Max search term matching extends exact/phrase keywords with broad match.
            const broad = cachedVariants(brand, t.text, "BROAD");
            const bself = broad.variants[0]?.share || 1;
            for (const v of broad.variants) {
              if (seen.has(v.query) || blockedBy(v.query, groupNeg) || exclBrands.some((b) => v.query.includes(b))) continue;
              noteVol(v.query, (selfDaily * v.share) / bself);
              push(v.query, { ...base, src: "AI_MAX_BROAD_MATCH", mt: "AI_MAX", rel: v.relevance, waste: v.waste, identical: false, estRank: est * 0.95 });
            }
          }
        }
        if (aiMaxGroup || g.type === "SEARCH_DYNAMIC_ADS") {
          // Keywordless matching from landing pages and assets (AI Max) or the website (DSA).
          const src = g.type === "SEARCH_DYNAMIC_ADS" && !aiMaxGroup ? "DSA" : "AI_MAX_KEYWORDLESS";
          const themesSet = new Set(themes.keys());
          const pool = brand.google.keywords
            .filter((kd) => (themesSet.has(kd.theme) || (themesSet.size === 0 && kd.lpRelevance >= 0.6)) && !exclBrands.some((b) => normQuery(kd.text).includes(b)))
            .sort((a, b) => b.monthlyVolume - a.monthlyVolume)
            .slice(0, 30);
          const lpF = landingFactor(brand, 0.75, url);
          for (const kd of pool) {
            const q = normQuery(kd.text);
            if (blockedBy(q, groupNeg)) continue;
            const branded = kd.branded || isBranded(q);
            const qi = qualityInputs(state, `kl:${g.id}:${branded ? "b" : "n"}`, bestStrength, tokenCoverage(q, text) * 0.9, 0.7, lpF, impact, reach);
            const estBid = strategy === "MANUAL" ? (g.cpcBid ?? 1) : refBidOf(kd) * lambda;
            noteVol(q, dailyOf(kd));
            push(q, {
              c, cp, groupId: g.id, criterionId: "", kwText: "", matchType: null, kd, unitKey: `${src === "DSA" ? "DSA" : "AI_MAX"}:${g.id}:${branded ? "b" : "n"}`,
              coverage: geoCov, geoBoost, qInfo: qi, maxCpc: g.cpcBid, estRank: estBid * qi.e * qi.r * qi.l * qi.rankAsset * 1.0,
              src, mt: src === "DSA" ? "DSA" : "AI_MAX", rel: kd.lpRelevance, identical: false,
            });
          }
        }
      }
      cp.media = buildMediaPlan(state, customer, c, cp, brand, date, rng);
    } else if (c.type === "PERFORMANCE_MAX") {
      const groups = Object.values(state.google.assetGroups).filter((ag) => ag.campaignId === c.id && assetGroupServes(state, ag)).sort((a, b) => (a.id < b.id ? -1 : 1));
      const exclBrands = brandExclusions(state, c.performanceMax?.brandExclusionSetIds ?? []);
      const counts = assetCounts(state, customerId, c.id, null);
      const impact = assetImpact(counts, customer);
      // Feed-based PMax serves retail searches mostly as product listings (cp.shopping); its text ads take a share of
      // each non-brand search and stand in for products that can't serve (disapproved best sellers): 25% with a
      // healthy feed, up to 70% when none of it serves. Without a feed, text ads cover 85% of the searches they reach.
      // The share is the candidate's coverage, so the rest of the query is left to listings (or other campaigns).
      const textShare = c.performanceMax?.merchant ? 0.25 + 0.45 * (1 - feedServedShare(state, c, brand)) : 0.85;
      for (const ag of groups) {
        cp.ads[ag.id] = [{ id: "", w: 1, url: ag.finalUrls[0] ?? brand.website }];
        const strength = QUALITY.adStrength[ag.adStrength] ?? 0.92;
        const themesTexts = Object.values(state.google.assetGroupSignals)
          .filter((s) => s.assetGroupId === ag.id && s.signal.kind === "SEARCH_THEME" && s.approvalStatus !== "DISAPPROVED")
          .map((s) => (s.signal as { text: string }).text);
        const pool = new Map<string, { kd: KeywordData; rel: number; daily: number }>();
        for (const t of themesTexts) {
          const kd = cachedKeywordData(brand, t);
          const set = cachedVariants(brand, t, "BROAD");
          const self = set.variants[0]?.share || 1;
          for (const v of set.variants) pool.set(v.query, { kd: universe.get(v.query) ?? kd, rel: v.relevance, daily: (dailyOf(kd) * v.share) / self });
        }
        // PMax also reaches relevant searches from the landing pages, assets and the feed (and your brand terms).
        for (const kd of brand.google.keywords) {
          const q = normQuery(kd.text);
          if (pool.has(q)) continue;
          if (kd.lpRelevance >= 0.55 || kd.branded) pool.set(q, { kd, rel: kd.lpRelevance, daily: dailyOf(kd) });
        }
        const url = ag.finalUrls[0] ?? brand.website;
        for (const [q, info] of pool) {
          if (blockedBy(q, neg.campaign) || exclBrands.some((b) => q.includes(b))) continue;
          const branded = info.kd.branded || isBranded(q);
          const qi = qualityInputs(state, `pm:${ag.id}:${branded ? "b" : "n"}`, strength, 0.8, 0.8, landingFactor(brand, info.kd.lpRelevance, url), impact, 1);
          const estBid = refBidOf(info.kd) * lambda;
          noteVol(q, info.daily);
          push(q, {
            c, cp, groupId: ag.id, criterionId: "", kwText: "", matchType: null, kd: info.kd, unitKey: `PMAX:${ag.id}:${branded ? "b" : "n"}`, coverage: geoCov * (branded ? 1 : textShare), geoBoost, qInfo: qi, maxCpc: null,
            estRank: estBid * qi.e * qi.r * qi.l * qi.rankAsset, src: "PMAX", mt: "PERFORMANCE_MAX", rel: info.rel, identical: false,
          });
        }
      }
      cp.shopping = buildShoppingPlan(state, customer, c, cp, brand, date, gc.costIndex);
      cp.media = buildMediaPlan(state, customer, c, cp, brand, date, rng);
    } else if (c.type === "SHOPPING") {
      cp.shopping = buildShoppingPlan(state, customer, c, cp, brand, date, gc.costIndex);
    } else {
      cp.media = buildMediaPlan(state, customer, c, cp, brand, date, rng);
    }
  }

  // Assign each query: identical keywords first (exact > phrase > broad), then highest estimated Ad Rank; PMax only
  // loses to an identical exact-match keyword. Campaigns with partial geo coverage pass the rest on.
  const units = new Map<string, SearchUnit>();
  const mtRank: Record<string, number> = { EXACT: 0, PHRASE: 1, BROAD: 2 };
  const pools: Array<{ q: string; v: number; pool: Candidate[] }> = [];
  for (const [q, cands] of candidates) {
    const v = vol.get(q) ?? 0;
    if (v <= 0) continue;
    const trials = cands.filter((x) => x.c.experiment?.role === "TRIAL");
    const main = cands.filter((x) => x.c.experiment?.role !== "TRIAL");
    for (const pool of [main, trials]) {
      if (!pool.length) continue;
      pool.sort((a, b) => {
        const ai = a.identical && a.src === "KEYWORD" ? 1 : 0;
        const bi = b.identical && b.src === "KEYWORD" ? 1 : 0;
        if (ai !== bi) return bi - ai;
        if (ai && bi) return (mtRank[a.matchType ?? "BROAD"] ?? 3) - (mtRank[b.matchType ?? "BROAD"] ?? 3) || b.estRank - a.estRank;
        return b.estRank - a.estRank || (a.unitKey < b.unitKey ? -1 : 1);
      });
      pools.push({ q, v, pool });
    }
  }
  // Budget can change which keyword serves: "Your campaign's daily budget can affect whether the preferences above
  // are applied ... the keyword won't always be able to trigger an ad even if it otherwise could" (Google Ads Help,
  // "About ad group and asset group prioritization within a Google Ads account",
  // https://support.google.com/google-ads/answer/2756257, verified 2026-11-30). So a budget-limited winner only takes
  // the share of a query its budget can pay for; the auctions it sits out go to the next eligible keyword in another
  // campaign. First estimate what each budget would be asked to pay if every query went to its top keyword.
  const estCost = (cand: Candidate, qv: number) => qv * cand.kd.expectedCtr * cand.qInfo.a * cand.qInfo.ctrAsset * gc.ctrIndex * refBidOf(cand.kd) * 0.8;
  const asked = new Map<string, number>();
  for (const { v, pool } of pools) {
    let remaining = 1;
    const used = new Set<string>();
    for (const cand of pool) {
      if (remaining <= 0.001) break;
      if (used.has(cand.c.id)) continue;
      const take = remaining * cand.coverage;
      remaining -= take;
      used.add(cand.c.id);
      asked.set(cand.cp.budgetId, (asked.get(cand.cp.budgetId) ?? 0) + estCost(cand, v * take * cand.geoBoost));
      if (cand.coverage >= 1) break;
    }
  }
  const affordable = new Map<string, number>();
  for (const [budgetId, cost] of asked) {
    const b = state.google.budgets[budgetId];
    const daily = b?.period === "DAILY" ? (b.amount ?? 0) : null;
    if (daily !== null && cost > 0) affordable.set(budgetId, Math.min(1, (daily * BUDGET_FALLBACK_SLACK) / cost));
  }
  for (const { q, v, pool } of pools) {
    let remaining = 1;
    const usedCampaigns = new Set<string>();
    for (let i = 0; i < pool.length; i++) {
      const cand = pool[i]!;
      if (remaining <= 0.001) break;
      if (usedCampaigns.has(cand.c.id)) continue;
      // Trial arms take the base's place; skip bases in the trial pool.
      let share = cand.coverage;
      const fallback = pool.slice(i + 1).some((x) => x.c.id !== cand.c.id && !usedCampaigns.has(x.c.id) && x.cp.budgetId !== cand.cp.budgetId);
      if (fallback) share *= affordable.get(cand.cp.budgetId) ?? 1;
      const take = remaining * share;
      remaining -= take;
      usedCampaigns.add(cand.c.id);
      const qv = v * take * cand.geoBoost;
      if (qv <= 0) continue;
      addToUnit(units, cand, q, qv, isBranded(q) || cand.kd.branded, brand, gc.cvrIndex, gc.ctrIndex, refBidOf(cand.kd), rng);
      if (share >= 1) break;
    }
  }
  for (const u of units.values()) finalizeUnit(u);
  resolveShoppingConflicts(plan.campaigns);
  for (const cp of plan.campaigns) {
    cp.units = [...units.values()].filter((u) => u.campaignId === cp.id).sort((a, b) => (a.key < b.key ? -1 : 1));
    cp.demandDaily = cp.units.reduce((s, u) => s + u.daily, 0) + (cp.shopping?.units.reduce((s, u) => s + u.daily, 0) ?? 0) + (cp.media?.units.reduce((s, u) => s + u.capDaily * 0.01, 0) ?? 0);
  }
  return plan;
}

function adWeights(ads: GoogleAd[], g: GoogleAdGroup, brand: FullBrand): AdWeight[] {
  const ws = ads.map((a) => ({ id: a.id, w: g.adRotation === "ROTATE_FOREVER" ? 1 : Math.pow(QUALITY.adStrength[a.adStrength] ?? 0.92, 6), url: a.finalUrls[0] ?? brand.website }));
  const tot = ws.reduce((s, x) => s + x.w, 0) || 1;
  for (const x of ws) x.w /= tot;
  return ws;
}

function qualityInputs(
  state: SimState,
  memKey: string,
  strength: number,
  coverage: number,
  cohesion: number,
  lp: number,
  impact: { rank: number; ctr: number },
  reach: number,
): Candidate["qInfo"] {
  // True ad attractiveness (what actually drives CTR): Ad Strength and how well the ad text covers the keyword.
  const a = clamp(strength * (0.88 + 0.18 * clamp(coverage, 0, 1)), 0.5, 1.4);
  // Expected CTR is Google's estimate: the prior (Ad Strength) blended with observed CTR vs an average ad in the same
  // positions, weighted by how much history there is (Quality Score uses ~90 days).
  const mem = peekQualityRt(state, memKey);
  let e = strength;
  if (mem && mem.e > 0) {
    const w = mem.i / (mem.i + QUALITY.ctrPriorImpressions);
    // 1.08 = attractiveness of an average competing ad (sim calibration).
    const ratio = clamp(mem.c / Math.max(1e-6, mem.e) / 1.08, 0.3, 2.5);
    e = Math.exp((1 - w) * Math.log(strength) + w * Math.log(ratio));
  }
  e = clamp(e, 0.5, 1.6);
  const r = clamp((0.72 + 0.42 * clamp(coverage, 0, 1)) * (0.9 + 0.15 * clamp(cohesion, 0, 1)), 0.6, 1.25);
  return { e, a, r, l: lp, ctrAsset: impact.ctr, rankAsset: impact.rank, reach };
}

function addToUnit(
  units: Map<string, SearchUnit>,
  cand: Candidate,
  q: string,
  qv: number,
  branded: boolean,
  brand: FullBrand,
  cvrIndex: number,
  ctrIndex: number,
  refBid: number,
  rng: ReturnType<typeof streamFor>,
) {
  let u = units.get(cand.unitKey);
  if (!u) {
    const qi = cand.qInfo;
    const sigma = cand.cp.smart ? (cand.cp.conv.biddable ? SMART_BIDDING.sigma.normal : SMART_BIDDING.sigma.untracked) : 0;
    u = {
      key: cand.unitKey,
      campaignId: cand.c.id,
      groupId: cand.groupId,
      criterionId: cand.criterionId,
      kwText: cand.kwText,
      matchType: cand.matchType,
      daily: 0,
      queries: [],
      ctrTop: cand.kd.expectedCtr * qi.a * qi.ctrAsset * ctrIndex,
      attract: qi.a * qi.ctrAsset,
      cvr: 0,
      predErr: Math.exp(rng.normal(0, sigma)),
      q: qi.e * qi.r * qi.l * qi.rankAsset,
      qc: { e: qi.e, r: qi.r, l: qi.l },
      refBid,
      maxCpc: cand.maxCpc,
      tier: tierOf(cand.kd.competitionIndex, cand.kd.branded || cand.unitKey.endsWith(":b")),
      exactShare: 0,
      branded: cand.kd.branded || cand.unitKey.endsWith(":b"),
      newShare: 1 - brand.economics.repeatRate * (cand.kd.branded ? 0.9 : 0.35),
      lpRelevance: cand.kd.lpRelevance,
      reach: qi.reach,
    };
    // Base conversion rate: brand vs non-brand search CVR, keyword multiplier, landing page and market conditions.
    const base = (u.branded ? brand.funnel.brandSearchCvr : brand.funnel.searchCvr * cand.kd.cvrMult) * cvrIndex * clamp(0.75 + 0.3 * qi.l, 0.7, 1.15) * cand.cp.targeting.cvrGeo;
    (u as SearchUnit & { _baseCvr: number })._baseCvr = base;
    units.set(cand.unitKey, u);
  }
  const ctrM = 0.3 + 0.7 * clamp(cand.rel, 0, 1);
  const cvrM = clamp(Math.pow(clamp(cand.rel, 0, 1) / 0.9, 1.6), 0, 1.3);
  u.queries.push({ q, vol: qv, rel: cand.rel, ctrM, cvrM, mt: cand.mt, src: cand.src, branded, waste: cand.waste, exact: cand.identical });
  u.daily += qv;
}

function finalizeUnit(u: SearchUnit) {
  const base = (u as SearchUnit & { _baseCvr?: number })._baseCvr ?? 0.02;
  delete (u as SearchUnit & { _baseCvr?: number })._baseCvr;
  let wc = 0;
  let wcv = 0;
  let w = 0;
  let ex = 0;
  for (const q of u.queries) {
    w += q.vol;
    wc += q.vol * q.ctrM;
    wcv += q.vol * q.ctrM * q.cvrM;
    if (q.exact) ex += q.vol;
  }
  u.queries.sort((a, b) => b.vol - a.vol || (a.q < b.q ? -1 : 1));
  u.ctrTop *= w ? wc / w : 1;
  u.cvr = base * (wc ? wcv / wc : 1);
  u.exactShare = w ? ex / w : 0;
}

/** Day of week 0..6 for a plan date. */
export const planDow = (date: ISODate): number => dayOfWeek(date);
export const isLocal = isLocalBrand;
