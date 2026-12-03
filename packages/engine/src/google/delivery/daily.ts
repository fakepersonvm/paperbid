// OWNER: google-delivery. End-of-day work per campaign: daily report grains (search terms with "(other search terms)"
// roll-up, auction insights, landing pages incl. Final URL expansion, placements, asset performance), Quality Score and
// bid estimates per keyword, keyword serving statuses, quality memory, budget limited status and recommended budget,
// and bid strategy statuses (Learning <= 7 days, Limited, Misconfigured).
// Sources: Quality Score https://support.google.com/google-ads/answer/6167118; bid strategy statuses
// https://support.google.com/google-ads/answer/6263057; search terms https://support.google.com/google-ads/answer/2472708;
// auction insights https://support.google.com/google-ads/answer/2579754 (verified 2026-11).

import type { Rng } from "../../core/rng.ts";
import { addHours, type ISODate } from "../../core/time.ts";
import type { Ctx, Metrics, SimState } from "../../core/types.ts";
import { BID_STRATEGIES, LEARNING } from "../spec/bidding.ts";
import { BUDGET_GUIDANCE } from "../spec/budgets.ts";
import { alertOnce } from "./alerts.ts";
import { QUALITY_SCORE, qualityScoreFromComponents } from "../spec/keywords.ts";
import { SIM_LIMITS } from "../spec/limits.ts";
import type { GoogleBidStrategySystemStatus, GoogleCampaign, QualityComponentRating } from "../types.ts";
import { levelFor, rivalStatsAt, type AuctionField } from "./auction.ts";
import { PACING, QUALITY, RETENTION } from "./constants.ts";
import { PLACEMENT_POOL } from "./media.ts";
import { campaignsUsingBudget, formatMoney } from "../model.ts";
import type { CampaignPlan, CustomerPlan, SearchUnit } from "./plan.ts";
import { centsSplit } from "./serve.ts";
import { dailyReportAvailableAt, writeDailyRow } from "./stats.ts";
import { budgetRt, campaignRt, clamp, compactMetrics, qualityRt, r2, r4, streamFor, type CampaignRt, type DayHist } from "./util.ts";
import { GOOGLE_AUCTION_INSIGHT_METRICS } from "../spec/reporting.ts";

const DAY_FIELDS: Record<string, string[]> = {
  st: ["impressions", "clicks", "spend", "conversions", "conversion_value", "all_conversions"],
  sp: ["impressions", "clicks", "spend", "conversions", "conversion_value", "all_conversions"],
  ai: ["elig", "lgx", "impr", "top", "abs", "shown"],
  qm: ["i", "c", "e", "x"],
  lp: ["impressions", "clicks", "spend", "conversions", "conversion_value"],
  pl: ["impressions", "clicks", "spend", "conversions", "video_views"],
};

/** Named view of a day accumulator vector. */
function dm(rt: CampaignRt, key: string): Metrics {
  const arr = rt.dayAcc[key] ?? [];
  const names = DAY_FIELDS[key.slice(0, 2)] ?? [];
  const m: Metrics = {};
  names.forEach((n, i) => (m[n] = arr[i] ?? 0));
  return m;
}

const TERM_CAP = Math.min(10, SIM_LIMITS.searchTermsPerAdGroupPerDay);

function multinomial(rng: Rng, n: number, weights: number[]): number[] {
  const out = weights.map(() => 0);
  let left = Math.round(n);
  let wl = weights.reduce((s, x) => s + x, 0);
  for (let i = 0; i < weights.length && left > 0; i++) {
    if (i === weights.length - 1) {
      out[i] = left;
      break;
    }
    const p = wl > 0 ? clamp(weights[i]! / wl, 0, 1) : 0;
    const k = rng.binomial(left, p);
    out[i] = k;
    left -= k;
    wl -= weights[i]!;
  }
  return out;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Split one unit's day totals into its search terms. */
function writeSearchTerms(draft: SimState, accountId: string, cp: CampaignPlan | undefined, c: GoogleCampaign, rt: CampaignRt, date: ISODate, rng: Rng) {
  const availableAt = dailyReportAvailableAt(draft, date, "daily");
  const perGroup = new Map<string, Array<{ keys: Record<string, string>; m: Metrics }>>();
  for (const key of Object.keys(rt.dayAcc).sort()) {
    if (!key.startsWith("st|") && !key.startsWith("sp|")) continue;
    const tot = dm(rt, key);
    if (!(tot.impressions ?? 0)) continue;
    const unitKey = key.slice(3);
    let groupId = "";
    let terms: Array<{ q: string; w: number; ctrM: number; cvrM: number; mt: string; src: string; criterionId: string }> = [];
    if (key.startsWith("st|")) {
      const u: SearchUnit | undefined = cp?.units.find((x) => x.key === unitKey);
      if (u) {
        groupId = u.groupId;
        terms = u.queries.map((q) => ({ q: q.q, w: q.vol, ctrM: q.ctrM, cvrM: q.cvrM, mt: q.mt, src: q.src, criterionId: q.src === "AI_MAX_KEYWORDLESS" || q.src === "PMAX" || q.src === "DSA" ? "" : u.criterionId }));
      } else {
        const k = draft.google.adGroupCriteria[unitKey];
        if (k && k.target.kind === "KEYWORD") {
          groupId = k.adGroupId;
          terms = [{ q: k.target.text.toLowerCase(), w: 1, ctrM: 1, cvrM: 1, mt: k.target.matchType, src: "KEYWORD", criterionId: k.id }];
        } else continue;
      }
    } else {
      const u = cp?.shopping?.units.find((x) => x.key === unitKey);
      if (!u) continue;
      groupId = u.groupId;
      const mt = c.type === "PERFORMANCE_MAX" ? "PERFORMANCE_MAX" : "";
      const src = c.type === "PERFORMANCE_MAX" ? "PMAX" : "SHOPPING";
      terms = u.queries.map((q) => ({ q: q.q, w: q.vol, ctrM: 1, cvrM: 1, mt, src, criterionId: "" }));
      if (!terms.length) terms = [{ q: u.title.toLowerCase().split(" ").slice(0, 3).join(" "), w: 1, ctrM: 1, cvrM: 1, mt, src, criterionId: "" }];
    }
    if (!terms.length) continue;
    const impr = multinomial(rng, tot.impressions ?? 0, terms.map((t) => t.w));
    const clicks = terms.map(() => 0);
    let leftC = Math.round(tot.clicks ?? 0);
    // clicks follow impressions x relative CTR, bounded by impressions
    const cw = terms.map((t, i) => impr[i]! * t.ctrM);
    const cs = multinomial(rng, leftC, cw);
    for (let i = 0; i < terms.length; i++) {
      clicks[i] = Math.min(impr[i]!, cs[i]!);
      leftC -= clicks[i]!;
    }
    if (leftC > 0) for (let i = 0; i < terms.length && leftC > 0; i++) {
      const add = Math.min(leftC, impr[i]! - clicks[i]!);
      clicks[i]! += add;
      leftC -= add;
    }
    const totalClicks = clicks.reduce((s, x) => s + x, 0);
    const convW = terms.map((t, i) => clicks[i]! * t.cvrM);
    const convWSum = convW.reduce((s, x) => s + x, 0) || 1;
    // Cost splits by clicks in whole cents, so the terms of a keyword add up to the keyword row exactly.
    const spendCents = Math.round((tot.spend ?? 0) * 100);
    const cents = centsSplit(terms.map((_, i) => (totalClicks ? clicks[i]! / totalClicks : impr[i]! / Math.max(1, tot.impressions ?? 1)) * spendCents));
    const arr = perGroup.get(groupId) ?? [];
    for (let i = 0; i < terms.length; i++) {
      if (!impr[i]) continue;
      const t = terms[i]!;
      const vshare = convW[i]! / convWSum;
      arr.push({
        keys: { grain: "searchTerm", searchTerm: t.q, matchType: t.mt, criterionId: t.criterionId, source: t.src },
        m: { impressions: impr[i]!, clicks: clicks[i]!, interactions: clicks[i]!, spend: cents[i]! / 100, conversions: (tot.conversions ?? 0) * vshare, conversion_value: (tot.conversion_value ?? 0) * vshare, all_conversions: (tot.all_conversions ?? 0) * vshare },
      });
    }
    perGroup.set(groupId, arr);
  }
  for (const [groupId, rows] of [...perGroup.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    // Merge duplicates (same term from different units), cap and roll up low-volume terms.
    const merged = new Map<string, { keys: Record<string, string>; m: Metrics }>();
    for (const r of rows) {
      const k = `${r.keys.searchTerm}|${r.keys.criterionId}|${r.keys.matchType}`;
      const ex = merged.get(k);
      if (ex) for (const mk in r.m) ex.m[mk] = (ex.m[mk] ?? 0) + r.m[mk]!;
      else merged.set(k, { keys: r.keys, m: { ...r.m } });
    }
    const list = [...merged.values()].sort((a, b) => (b.m.impressions ?? 0) - (a.m.impressions ?? 0) || (a.keys.searchTerm! < b.keys.searchTerm! ? -1 : 1));
    const other: Metrics = {};
    list.forEach((r, i) => {
      if (i >= TERM_CAP || ((r.m.impressions ?? 0) < 2 && (r.m.clicks ?? 0) === 0)) {
        for (const mk in r.m) other[mk] = (other[mk] ?? 0) + r.m[mk]!;
        return;
      }
      writeDailyRow(draft, { date, accountId, campaignId: c.id, groupId: groupId || undefined, keys: r.keys, metrics: round(r.m), availableAt });
    });
    if ((other.impressions ?? 0) > 0) writeDailyRow(draft, { date, accountId, campaignId: c.id, groupId: groupId || undefined, keys: { grain: "searchTerm", searchTerm: "(other search terms)", matchType: "", criterionId: "", source: "" }, metrics: round(other), availableAt });
  }
}

function round(m: Metrics): Metrics {
  return compactMetrics(m);
}

function writeAuctionInsights(draft: SimState, accountId: string, c: GoogleCampaign, rt: CampaignRt, field: AuctionField, date: ISODate) {
  const availableAt = dailyReportAvailableAt(draft, date, "auction");
  const agg = new Map<string, { eligible: number; is: number; overlap: number; above: number; top: number; abs: number; outrank: number }>();
  let you = { eligible: 0, impr: 0, top: 0, abs: 0 };
  for (const key of Object.keys(rt.dayAcc)) {
    if (!key.startsWith("ai|")) continue;
    const a = dm(rt, key);
    const elig = a.elig ?? 0;
    if (elig <= 0) continue;
    const tier = Number(key.slice(3));
    const ladder = field.ladders[tier];
    if (!ladder) continue;
    const x = Math.exp((a.lgx ?? 0) / elig);
    const myShow = (a.shown ?? 0) / elig;
    you = { eligible: you.eligible + elig, impr: you.impr + (a.impr ?? 0), top: you.top + (a.top ?? 0), abs: you.abs + (a.abs ?? 0) };
    const stats = rivalStatsAt(ladder, x);
    stats.forEach((s, j) => {
      const r = field.rivals[j]!;
      if (s.shown <= 0) return;
      const cur = agg.get(r.domain) ?? { eligible: 0, is: 0, overlap: 0, above: 0, top: 0, abs: 0, outrank: 0 };
      const overlap = myShow > 0 ? clamp(s.both / myShow, 0, 1) : 0;
      const above = s.both > 0 ? clamp(s.above / s.both, 0, 1) : 0;
      const outrank = clamp(myShow - s.above, 0, 1);
      cur.eligible += elig;
      cur.is += elig * s.shown;
      cur.overlap += elig * overlap;
      cur.above += elig * above;
      cur.top += elig * (s.shown > 0 ? clamp(s.top / s.shown, 0, 1) : 0);
      cur.abs += elig * (s.shown > 0 ? clamp(s.abs / s.shown, 0, 1) : 0);
      cur.outrank += elig * outrank;
      agg.set(r.domain, cur);
    });
  }
  if (you.eligible <= 0) return;
  const shopping = c.type === "SHOPPING";
  const youRow: Metrics = { eligible: you.eligible, impression_share: you.impr / you.eligible };
  if (!shopping) Object.assign(youRow, { top_of_page_rate: you.impr ? you.top / you.impr : 0, abs_top_of_page_rate: you.impr ? you.abs / you.impr : 0 });
  writeDailyRow(draft, { date, accountId, campaignId: c.id, keys: { grain: "auctionInsight", domain: "You" }, metrics: r4m(youRow), availableAt });
  const rows = [...agg.entries()]
    .map(([domain, v]) => ({ domain, v }))
    .filter((x) => x.v.overlap / x.v.eligible >= GOOGLE_AUCTION_INSIGHT_METRICS.minOverlapToShow)
    .sort((a, b) => b.v.is - a.v.is || (a.domain < b.domain ? -1 : 1))
    .slice(0, Math.min(5, SIM_LIMITS.auctionInsightCompetitors));
  for (const { domain, v } of rows) {
    const e = v.eligible;
    const m: Metrics = { eligible: e, impression_share: v.is / e, overlap_rate: v.overlap / e, outranking_share: v.outrank / e };
    if (!shopping) Object.assign(m, { position_above_rate: v.above / e, top_of_page_rate: v.top / e, abs_top_of_page_rate: v.abs / e });
    writeDailyRow(draft, { date, accountId, campaignId: c.id, keys: { grain: "auctionInsight", domain }, metrics: r4m(m), availableAt });
  }
}

function r4m(m: Metrics): Metrics {
  const o: Metrics = {};
  for (const k in m) o[k] = k === "eligible" ? Math.round(m[k]!) : r4(m[k]!);
  return o;
}

function writeLandingPages(draft: SimState, accountId: string, cp: CampaignPlan | undefined, c: GoogleCampaign, rt: CampaignRt, plan: CustomerPlan, date: ISODate, rng: Rng) {
  const availableAt = dailyReportAvailableAt(draft, date, "daily");
  const fue = cp?.fueShare ?? 0;
  const themes = [...new Set(plan.brand.google.keywords.filter((k) => !k.branded).map((k) => k.theme))].slice(0, 6);
  const out = new Map<string, Metrics>();
  for (const key of Object.keys(rt.dayAcc).sort()) {
    if (!key.startsWith("lp|")) continue;
    const g = key.slice(3);
    const m = dm(rt, key);
    if (!(m.impressions ?? 0)) continue;
    const ads = cp?.ads[g] ?? [];
    const urls = ads.length ? ads.map((a) => ({ url: a.url || plan.brand.website, w: a.w })) : [{ url: plan.brand.website, w: 1 }];
    const parts: Array<{ url: string; sel: string; w: number }> = urls.map((u) => ({ url: u.url, sel: "ADVERTISER", w: u.w * (1 - fue) }));
    if (fue > 0) for (const t of themes) parts.push({ url: `${plan.brand.website.replace(/\/$/, "")}/${slug(t)}`, sel: "AI_MAX", w: fue / themes.length });
    const impr = multinomial(rng, m.impressions ?? 0, parts.map((p) => p.w));
    const tw = parts.reduce((s, p) => s + p.w, 0) || 1;
    parts.forEach((p, i) => {
      const k = `${p.url}|${p.sel}`;
      const share = p.w / tw;
      const cur = out.get(k) ?? {};
      cur.impressions = (cur.impressions ?? 0) + impr[i]!;
      cur.clicks = (cur.clicks ?? 0) + Math.min(impr[i]!, Math.round((m.clicks ?? 0) * share));
      cur.spend = (cur.spend ?? 0) + (m.spend ?? 0) * share;
      cur.conversions = (cur.conversions ?? 0) + (m.conversions ?? 0) * share;
      cur.conversion_value = (cur.conversion_value ?? 0) + (m.conversion_value ?? 0) * share;
      out.set(k, cur);
    });
  }
  for (const [k, m] of out) {
    const [url, sel] = k.split("|");
    if ((m.impressions ?? 0) <= 0) continue;
    writeDailyRow(draft, { date, accountId, campaignId: c.id, keys: { grain: "landingPage", url: url!, selectedBy: sel! }, metrics: round(m), availableAt });
  }
}

function writePlacements(draft: SimState, accountId: string, c: GoogleCampaign, rt: CampaignRt, date: ISODate, rng: Rng) {
  const availableAt = dailyReportAvailableAt(draft, date, "daily");
  for (const key of Object.keys(rt.dayAcc).sort()) {
    if (!key.startsWith("pl|")) continue;
    const [, g, chn] = key.split("|");
    const m = dm(rt, key);
    const pool = PLACEMENT_POOL[chn!] ?? PLACEMENT_POOL.DISPLAY!;
    const n = Math.min(pool.length, SIM_LIMITS.placementsPerAdGroupPerDay);
    const weights = pool.slice(0, n).map((_, i) => 1 / Math.pow(i + 1 + (rng.next() * 2), 0.9));
    const impr = multinomial(rng, m.impressions ?? 0, weights);
    const tw = weights.reduce((s, x) => s + x, 0);
    for (let i = 0; i < n; i++) {
      if (!impr[i]) continue;
      const share = weights[i]! / tw;
      const clicks = Math.min(impr[i]!, Math.round((m.clicks ?? 0) * share * (0.6 + rng.next() * 0.8)));
      writeDailyRow(draft, {
        date, accountId, campaignId: c.id, groupId: g || undefined,
        keys: { grain: "placement", placement: pool[i]!, channel: chn! },
        metrics: round({ impressions: impr[i]!, clicks, interactions: clicks + Math.round((m.video_views ?? 0) * share), video_views: (m.video_views ?? 0) * share, spend: (m.spend ?? 0) * share, conversions: (m.conversions ?? 0) * share }),
        availableAt,
      });
    }
  }
}

/** Asset performance rows (sitelinks, callouts, snippets, images, PMax assets) and performance labels. */
function writeAssets(draft: SimState, accountId: string, c: GoogleCampaign, rt: CampaignRt, date: ISODate, rng: Rng) {
  const availableAt = dailyReportAvailableAt(draft, date, "daily");
  let impr = 0;
  let clicks = 0;
  let conv = 0;
  for (const key of Object.keys(rt.dayAcc)) {
    if (!key.startsWith("lp|")) continue;
    impr += dm(rt, key).impressions ?? 0;
    clicks += dm(rt, key).clicks ?? 0;
    conv += dm(rt, key).conversions ?? 0;
  }
  if (impr <= 0) return;
  const groups = new Set(Object.keys(rt.dayAcc).filter((k) => k.startsWith("lp|")).map((k) => k.slice(3)));
  const links = Object.values(draft.google.assetLinks)
    .filter((l) => l.status === "ENABLED" && ((l.level === "CAMPAIGN" && l.ownerId === c.id) || ((l.level === "AD_GROUP" || l.level === "ASSET_GROUP") && groups.has(l.ownerId)) || (l.level === "CUSTOMER" && l.ownerId === accountId)))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .slice(0, 30);
  const SHOW: Record<string, number> = { SITELINK: 0.35, CALLOUT: 0.45, STRUCTURED_SNIPPET: 0.3, AD_IMAGE: 0.18, CALL: 0.12, HEADLINE: 0.28, DESCRIPTION: 0.45, LONG_HEADLINE: 0.3, MARKETING_IMAGE: 0.2, SQUARE_MARKETING_IMAGE: 0.2, PORTRAIT_MARKETING_IMAGE: 0.12, LOGO: 0.5, BUSINESS_NAME: 0.6, YOUTUBE_VIDEO: 0.15 };
  for (const l of links) {
    const p = (SHOW[l.fieldType] ?? 0.2) * (0.7 + 0.6 * rng.next());
    const ai = rng.binomial(Math.round(impr), clamp(p, 0, 1));
    if (!ai) continue;
    const ac = l.fieldType === "SITELINK" ? rng.binomial(Math.round(clicks), clamp(p * 0.25, 0, 1)) : rng.binomial(Math.round(clicks), clamp(p, 0, 1));
    writeDailyRow(draft, { date, accountId, campaignId: c.id, groupId: l.level === "AD_GROUP" || l.level === "ASSET_GROUP" ? l.ownerId : undefined, keys: { grain: "asset", assetId: l.assetId, fieldType: l.fieldType, linkId: l.id }, metrics: round({ impressions: ai, clicks: ac, interactions: ac, conversions: conv * (ai / impr) }), availableAt });
    // Performance label: Learning for new links, then by relative performance (Low / Good / Best).
    const asset = draft.google.assets[l.assetId];
    const ageDays = (Date.parse(draft.now) - Date.parse(l.createdAt)) / 86_400_000;
    if (asset && asset.policy.reviewStatus === "REVIEW_IN_PROGRESS") l.performanceLabel = "PENDING";
    else if (ageDays < 7) l.performanceLabel = "LEARNING";
    else {
      const u = rng.next() * 0.3 + (SHOW[l.fieldType] ?? 0.2) / Math.max(0.01, p) * 0.7;
      l.performanceLabel = u > 1.05 ? "LOW" : u > 0.82 ? "GOOD" : "BEST";
    }
  }
}

function rating(v: number, hi: number, lo: number): QualityComponentRating {
  return v >= hi ? "ABOVE_AVERAGE" : v < lo ? "BELOW_AVERAGE" : "AVERAGE";
}

/** Daily Quality Score, bid estimates and serving status for each keyword of a Search campaign. */
function updateKeywords(draft: SimState, cp: CampaignPlan | undefined, c: GoogleCampaign, plan: CustomerPlan) {
  const g = draft.google;
  const units = new Map((cp?.units ?? []).map((u) => [u.criterionId || u.key, u]));
  for (const k of Object.values(g.adGroupCriteria)) {
    if (k.campaignId !== c.id || k.negative || k.target.kind !== "KEYWORD" || k.status === "REMOVED") continue;
    const u = units.get(k.id);
    const mem = qualityRt(draft, `kw:${k.id}`);
    if (k.lastImpressionAt === null && mem.lastImpAt) k.lastImpressionAt = mem.lastImpAt;
    else if (mem.lastImpAt && (!k.lastImpressionAt || mem.lastImpAt > k.lastImpressionAt)) k.lastImpressionAt = mem.lastImpAt;
    if (!u) {
      if (k.status === "ENABLED") {
        const ageDays = (Date.parse(draft.now) - Date.parse(k.createdAt)) / 86_400_000;
        const lastImp = k.lastImpressionAt ? (Date.parse(draft.now) - Date.parse(k.lastImpressionAt)) / 86_400_000 : ageDays;
        if (ageDays > 395 && lastImp > 395) k.servingStatus = "PAUSED_LOW_ACTIVITY";
        else if (k.servingStatus !== "PAUSED_LOW_ACTIVITY") k.servingStatus = "LOW_SEARCH_VOLUME";
      }
      continue;
    }
    const ladder = plan.field.ladders[u.tier]!;
    const est = (lvl: number | null) => (lvl === null ? null : r2(Math.max(0.01, (lvl * u.refBid) / Math.max(0.05, u.q))));
    const firstPage = est(levelFor(ladder, "show", 0.5));
    const topPage = est(levelFor(ladder, "top", 0.5));
    const firstPos = est(levelFor(ladder, "abs", 0.5));
    let qsNum: number | null = null;
    let comps: { expectedCtr: QualityComponentRating; adRelevance: QualityComponentRating; landingPageExperience: QualityComponentRating } | null = null;
    if (mem.x + mem.i * 0.5 >= QUALITY_SCORE.minImpressionsForScore) {
      comps = { expectedCtr: rating(u.qc.e, 1.06, 0.9), adRelevance: rating(u.qc.r, 1.02, 0.86), landingPageExperience: rating(u.qc.l, 0.98, 0.78) };
      qsNum = qualityScoreFromComponents(comps);
    }
    k.quality = { qualityScore: qsNum, expectedCtr: comps?.expectedCtr ?? null, adRelevance: comps?.adRelevance ?? null, landingPageExperience: comps?.landingPageExperience ?? null, firstPageCpc: firstPage, topOfPageCpc: topPage, firstPositionCpc: firstPos };
    if (k.status !== "ENABLED") continue;
    const bid = k.cpcBid ?? g.adGroups[k.adGroupId]?.cpcBid ?? null;
    if (u.daily < 0.35) k.servingStatus = "LOW_SEARCH_VOLUME";
    else if (qsNum !== null && qsNum <= 3) k.servingStatus = "RARELY_SHOWN_LOW_QUALITY_SCORE";
    else if (cp?.strategy === "MANUAL" && bid !== null && firstPage !== null && bid < firstPage) k.servingStatus = "BELOW_FIRST_PAGE_BID";
    else k.servingStatus = "ELIGIBLE";
  }
}

function updateQualityMemory(draft: SimState, rt: CampaignRt) {
  for (const key of Object.keys(rt.dayAcc)) {
    if (!key.startsWith("qm|")) continue;
    const unitKey = key.slice(3);
    const m = dm(rt, key);
    const memKey = unitKey.startsWith("AI_MAX:") || unitKey.startsWith("DSA:") ? `kl:${unitKey.split(":").slice(1).join(":")}` : unitKey.startsWith("PMAX:") ? `pm:${unitKey.slice(5)}` : `kw:${unitKey}`;
    const q = qualityRt(draft, memKey);
    q.i = q.i * QUALITY.dailyDecay + (m.i ?? 0);
    q.c = q.c * QUALITY.dailyDecay + (m.c ?? 0);
    q.e = q.e * QUALITY.dailyDecay + (m.e ?? 0);
    q.x = q.x * QUALITY.dailyDecay + (m.x ?? 0);
    if ((m.i ?? 0) > 0) q.lastImpAt = draft.now;
  }
}

/** Bid strategy status (Learning / Limited / Misconfigured / Eligible). */
export function updateBidStrategyStatus(draft: SimState, ctx: Ctx, c: GoogleCampaign, cp: CampaignPlan | undefined, rt: CampaignRt) {
  const b = cp?.bidding ?? c.bidding;
  const spec = BID_STRATEGIES[b.type];
  const s = c.serving.bidStrategy;
  const now = draft.now;
  const set = (status: GoogleBidStrategySystemStatus, reasons: GoogleBidStrategySystemStatus[] = [status]) => {
    s.status = status;
    s.reasons = reasons;
  };
  if (!spec.automated) {
    if (s.status !== "ENABLED") set("ENABLED", []);
    s.learningStartedAt = null;
    s.learningEndsAt = null;
    return;
  }
  if (c.status === "PAUSED") {
    if (!s.status.startsWith("LEARNING")) set("PAUSED");
    return;
  }
  const shared = draft.google.budgets[c.budgetId]?.explicitlyShared && campaignsUsingBudget(draft, c.budgetId).length > 1;
  if (shared && !c.bidding.portfolioId && (b.type === "MAXIMIZE_CONVERSIONS" || b.type === "MAXIMIZE_CONVERSION_VALUE" || b.type === "MAXIMIZE_CLICKS")) {
    set("MISCONFIGURED_SHARED_BUDGET");
    return;
  }
  if (spec.needsConversions && cp && !cp.conv.hasPrimary) {
    set("MISCONFIGURED_CONVERSION_TYPES");
    return;
  }
  // Learning: start if never served yet with an automated strategy, or after a long pause.
  if (s.status.startsWith("LEARNING")) {
    if (!s.learningStartedAt) {
      s.learningStartedAt = now;
      s.learningEndsAt = addHours(now, LEARNING.maxDays * 24);
      rt.learnConv = 0;
    }
    const done = (s.learningEndsAt && now >= s.learningEndsAt) || rt.learnConv >= LEARNING.conversionsToExitEarly;
    if (!done) return;
    s.learningEndsAt = null;
    s.learningStartedAt = null;
  } else if (spec.smartBidding && !c.serving.firstServedDate && s.status !== "LEARNING_NEW" && !s.learningStartedAt && rt.hist.length === 0) {
    set("LEARNING_NEW");
    s.learningStartedAt = now;
    s.learningEndsAt = addHours(now, LEARNING.maxDays * 24);
    rt.learnConv = 0;
    return;
  }
  if (c.serving.blockers.some((x) => x !== "OUTSIDE_AD_SCHEDULE")) return;
  const h30 = rt.hist.slice(-30);
  const conv30 = h30.reduce((x, d) => x + d[4], 0);
  const elig7 = rt.hist.slice(-7).reduce((x, d) => x + d[6], 0) / Math.max(1, Math.min(7, rt.hist.length));
  const reasons: GoogleBidStrategySystemStatus[] = [];
  if (spec.smartBidding && rt.hist.length >= 7 && conv30 < LEARNING.minConversions30dForSmartBidding) reasons.push("LIMITED_BY_DATA");
  if (rt.t.bidEvals > 20 && rt.t.ceilingHits / rt.t.bidEvals > 0.3) reasons.push("LIMITED_BY_CPC_BID_CEILING");
  const hasTarget = !!(b.targetCpa || b.targetRoas);
  if (hasTarget && c.serving.limitedByBudget) reasons.push("LIMITED_BY_BUDGET");
  if ((c.type === "SEARCH" || c.type === "SHOPPING") && rt.hist.length >= 3 && elig7 < 25) reasons.push("LIMITED_BY_INVENTORY");
  if (reasons.length) set(reasons.length > 1 ? "MULTIPLE_LIMITED" : reasons[0]!, reasons);
  else set("ENABLED", []);
  void ctx;
}

/** Finalize a campaign's day: daily grains, quality, history, limited-by-budget, statuses. */
export function finalizeCampaignDay(draft: SimState, ctx: Ctx, plan: CustomerPlan | null, c: GoogleCampaign, date: ISODate) {
  const rt = campaignRt(draft, c.id);
  const cp = plan?.campaigns.find((x) => x.id === c.id);
  const rng = streamFor(draft, "dayend", c.id, date);
  const accountId = c.customerId;
  if (Object.keys(rt.dayAcc).length) {
    writeSearchTerms(draft, accountId, cp, c, rt, date, rng);
    if (plan && (c.type === "SEARCH" || c.type === "SHOPPING")) writeAuctionInsights(draft, accountId, c, rt, plan.field, date);
    if (plan) writeLandingPages(draft, accountId, cp, c, rt, plan, date, rng);
    writePlacements(draft, accountId, c, rt, date, rng);
    writeAssets(draft, accountId, c, rt, date, rng);
    updateQualityMemory(draft, rt);
  }
  if (plan && c.type === "SEARCH") updateKeywords(draft, cp, c, plan);
  const t = rt.t;
  if (rt.day === date) {
    const lostShare = t.elig > 0 ? t.lostBudget / t.elig : 0;
    const spentAll = rt.targetToday > 0 && rt.spentToday >= rt.targetToday * 0.96;
    const dgBudget = draft.google.budgets[c.budgetId];
    // Demand Gen with a target CPA under 20x its daily budget: Google's low-budget diagnosis (spec BUDGET_GUIDANCE).
    const dgLowBudget = c.type === "DEMAND_GEN" && !!c.bidding.targetCpa && dgBudget?.period === "DAILY" && (dgBudget.amount ?? 0) < c.bidding.targetCpa * BUDGET_GUIDANCE.demandGenLowBudgetMultipleOfTargetCpa;
    const limited = lostShare > PACING.limitedLostShare || (spentAll && (t.lostBudget > 0 || !!cp?.media)) || dgLowBudget;
    if (dgLowBudget)
      alertOnce(draft, ctx, c.customerId, `dg-low-budget|${c.id}`, 7, {
        severity: "WARNING",
        kind: "BUDGET_LIMITED",
        title: `Low budget: "${c.name}"`,
        body: `Demand Gen campaigns need a daily budget of at least ${BUDGET_GUIDANCE.demandGenLowBudgetMultipleOfTargetCpa} times the target CPA to get enough conversions (${formatMoney(c.bidding.targetCpa! * BUDGET_GUIDANCE.demandGenLowBudgetMultipleOfTargetCpa)} for a ${formatMoney(c.bidding.targetCpa!)} target CPA). Raise the budget or lower the target CPA.`,
        ref: { kind: "campaign", id: c.id },
      }, "warning");
    c.serving.limitedByBudget = limited;
    c.serving.searchLostIsBudget = t.elig > 0 ? r4(lostShare) : null;
    const hist: DayHist = [date, r2(rt.spentToday), t.impr, t.clicks, r4(t.conv), r2(t.value), t.elig, t.lostBudget, t.lostRank, r2(rt.demandToday)];
    rt.hist.push(hist);
    if (rt.hist.length > RETENTION.campaignHistoryDays) rt.hist.splice(0, rt.hist.length - RETENTION.campaignHistoryDays);
    const b = draft.google.budgets[c.budgetId];
    if (b) {
      const brt = budgetRt(draft, b.id);
      if (limited) {
        if (!brt.limitedDays.includes(date)) brt.limitedDays.push(date);
      }
      brt.limitedDays = brt.limitedDays.filter((d) => d > addDaysStr(date, -30));
      b.serving.limited = campaignsUsingBudget(draft, b.id).some((x) => x.serving.limitedByBudget);
      if (b.serving.limited && b.period === "DAILY" && b.amount) {
        const shown = t.impr + t.lostBudget;
        const mult = clamp(t.impr > 0 ? shown / t.impr : 1.5, 1.1, 3);
        const rec = Math.ceil(b.amount * mult);
        const cpc = t.clicks ? rt.spentToday / t.clicks : 1;
        const extraClicks = (t.clicks * (mult - 1)) * 7 * 0.85;
        b.serving.recommendedAmount = rec;
        b.serving.recommendedImpact = { clicks: Math.round(extraClicks), conversions: r2((t.conv / Math.max(1, t.clicks)) * extraClicks), cost: r2(extraClicks * cpc * 1.08) };
      } else if (!b.serving.limited) {
        b.serving.recommendedAmount = null;
        b.serving.recommendedImpact = null;
      }
    }
  }
  updateBidStrategyStatus(draft, ctx, c, cp, rt);
  rt.dayAcc = {};
}

function addDaysStr(date: ISODate, n: number): ISODate {
  return new Date(Date.parse(date + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
}
