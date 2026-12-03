// OWNER: google-delivery. Search terms report, Auction insights, PMax channel performance and Landing pages.
// Search terms: privacy threshold hides low-volume terms into "Other search terms"; "Match type" is the search term
// match type (incl. close variants, AI Max, Performance Max); "Added/Excluded" compares the term with your keywords and
// negatives (https://support.google.com/google-ads/answer/2472708). Auction insights metrics follow
// https://support.google.com/google-ads/answer/2579754 (verified 2026-11).

import { z } from "zod";
import type { Metrics, SimState } from "../../core/types.ts";
import { formatKeyword } from "../model.ts";
import { GOOGLE_AUCTION_INSIGHT_METRICS, SEARCH_TERMS_REPORT, NETWORK_SEGMENT_LABELS } from "../spec/reporting.ts";
import { PMAX_CHANNELS } from "../spec/pmax.ts";
import type { KeywordMatchType } from "../types.ts";
import { cachedKeywordData, normQuery } from "../delivery/matching.ts";
import { brandOf } from "../delivery/context.ts";
import { compareSchema, dateRangeSchema, metricColumns, resolveRange, selectRows, sumInto, visibleMetrics } from "./metrics.ts";

function roundMetrics(m: Metrics): Metrics {
  const o: Metrics = {};
  for (const k in m) o[k] = Math.round(m[k]! * 100) / 100;
  return o;
}

const TERM_COLS = ["impressions", "clicks", "ctr", "avgCpc", "cost", "convRate", "conversions", "costPerConv", "convValue"];

export const searchTermsSchema = z.object({
  customerId: z.string(),
  campaignId: z.string().optional(),
  adGroupId: z.string().optional(),
  dateRange: dateRangeSchema,
  includeOther: z.boolean().default(true).describe('Include the "Other search terms" row (terms below the privacy threshold).'),
  sort: z.object({ column: z.string(), direction: z.enum(["asc", "desc"]).default("desc") }).optional(),
  limit: z.number().int().positive().max(5000).default(500),
  filter: z.string().optional().describe("Search term contains."),
});

export function runSearchTerms(state: SimState, p: z.infer<typeof searchTermsSchema>) {
  const range = resolveRange(state, p.dateRange, p.customerId);
  const rows = selectRows(state, { accountId: p.customerId, from: range.from, to: range.to, grain: "searchTerm", campaignIds: p.campaignId ? new Set([p.campaignId]) : null, groupIds: p.adGroupId ? new Set([p.adGroupId]) : null, segment: "any" });
  const g = state.google;
  const brand = brandOf(state, p.customerId);
  const agg = new Map<string, { term: string; matchType: string; criterionId: string; source: string; campaignId: string; adGroupId: string; m: Metrics }>();
  const other: Metrics = {};
  for (const r of rows) {
    const term = r.keys?.searchTerm ?? "";
    const m = visibleMetrics(state, r);
    if (term === "(other search terms)") {
      sumInto(other, m);
      continue;
    }
    const k = `${r.campaignId}|${r.groupId ?? ""}|${term}|${r.keys?.matchType ?? ""}|${r.keys?.criterionId ?? ""}`;
    const cur = agg.get(k);
    if (cur) sumInto(cur.m, m);
    else agg.set(k, { term, matchType: r.keys?.matchType ?? "", criterionId: r.keys?.criterionId ?? "", source: r.keys?.source ?? "", campaignId: r.campaignId, adGroupId: r.groupId ?? "", m: { ...m } });
  }
  // Keywords & negatives for the Added/Excluded column.
  const added = new Set<string>();
  const negatives: Array<{ scope: string; text: string; matchType: KeywordMatchType }> = [];
  for (const k of Object.values(g.adGroupCriteria)) {
    if (k.customerId !== p.customerId || k.status === "REMOVED" || k.target.kind !== "KEYWORD") continue;
    if (k.negative) negatives.push({ scope: `g:${k.adGroupId}`, text: normQuery(k.target.text), matchType: k.target.matchType });
    else added.add(`${k.adGroupId}|${normQuery(k.target.text)}`);
  }
  for (const c of Object.values(g.campaignCriteria)) if (c.customerId === p.customerId && c.negative && c.status !== "REMOVED" && c.target.kind === "KEYWORD") negatives.push({ scope: `c:${c.campaignId}`, text: normQuery(c.target.text), matchType: c.target.matchType });
  const out = [];
  const threshold = state.settings.reportingDelay ? SEARCH_TERMS_REPORT.minImpressionsToShow : 1;
  for (const a of agg.values()) {
    if (p.filter && !a.term.includes(p.filter.toLowerCase())) continue;
    if ((a.m.impressions ?? 0) < threshold && !(a.m.clicks ?? 0)) {
      sumInto(other, a.m);
      continue;
    }
    const isAdded = added.has(`${a.adGroupId}|${a.term}`);
    const isExcluded = negatives.some((n) => (n.scope === `g:${a.adGroupId}` || n.scope === `c:${a.campaignId}`) && n.matchType === "EXACT" && n.text === a.term);
    const kw = g.adGroupCriteria[a.criterionId];
    const kt = kw?.target.kind === "KEYWORD" ? kw.target : null;
    const kd = brand && state.settings.coaching ? cachedKeywordData(brand, a.term) : null;
    out.push({
      searchTerm: a.term,
      matchType: a.matchType,
      matchTypeLabel: (SEARCH_TERMS_REPORT.matchTypeLabels as Record<string, string>)[a.matchType] ?? "—",
      source: a.source,
      sourceLabel: (SEARCH_TERMS_REPORT.sourceLabels as Record<string, string>)[a.source] ?? (a.source === "SHOPPING" ? "Shopping" : ""),
      addedExcluded: isAdded && isExcluded ? "ADDED_EXCLUDED" : isAdded ? "ADDED" : isExcluded ? "EXCLUDED" : "NONE",
      addedExcludedLabel: SEARCH_TERMS_REPORT.statusLabels[isAdded && isExcluded ? "ADDED_EXCLUDED" : isAdded ? "ADDED" : isExcluded ? "EXCLUDED" : "NONE"],
      campaignId: a.campaignId,
      campaignName: g.campaigns[a.campaignId]?.name ?? "",
      adGroupId: a.adGroupId,
      adGroupName: g.adGroups[a.adGroupId]?.name ?? g.assetGroups[a.adGroupId]?.name ?? "",
      criterionId: a.criterionId || null,
      keyword: kt ? formatKeyword(kt.text, kt.matchType) : null,
      metrics: roundMetrics(a.m),
      columns: metricColumns(a.m, TERM_COLS),
      /** Coaching hint (only with settings.coaching): why the term may be wasted spend. */
      insight: kd && (kd.waste || kd.lpRelevance < 0.3) ? (kd.waste ?? "Low relevance to your business") : null,
    });
  }
  const col = p.sort?.column ?? "cost";
  const dir = p.sort?.direction === "asc" ? 1 : -1;
  out.sort((x, y) => (((x.columns[col] ?? -1) as number) - ((y.columns[col] ?? -1) as number)) * dir || (x.searchTerm < y.searchTerm ? -1 : 1));
  const totals: Metrics = {};
  for (const r of out) sumInto(totals, r.metrics);
  sumInto(totals, other);
  return {
    range,
    rows: out.slice(0, p.limit),
    totalRows: out.length,
    other: p.includeOther && Object.keys(other).length ? { label: SEARCH_TERMS_REPORT.otherTermsLabel, metrics: other, columns: metricColumns(other, TERM_COLS) } : null,
    totals: { metrics: totals, columns: metricColumns(totals, TERM_COLS) },
    note: "Search terms data is updated daily. Terms searched by too few people aren't shown.",
  };
}

export const auctionInsightsSchema = z.object({
  customerId: z.string(),
  campaignId: z.string().optional(),
  adGroupId: z.string().optional(),
  keywordIds: z.array(z.string()).optional(),
  dateRange: dateRangeSchema,
  compare: compareSchema,
  segment: z.enum(["day", "week", "month"]).optional(),
});

export function runAuctionInsights(state: SimState, p: z.infer<typeof auctionInsightsSchema>) {
  const range = resolveRange(state, p.dateRange, p.customerId);
  const g = state.google;
  let campaignIds: Set<string> | null = p.campaignId ? new Set([p.campaignId]) : null;
  if (!campaignIds && p.adGroupId) campaignIds = new Set([g.adGroups[p.adGroupId]?.campaignId ?? ""]);
  if (!campaignIds && p.keywordIds?.length) campaignIds = new Set(p.keywordIds.map((k) => g.adGroupCriteria[k]?.campaignId ?? ""));
  const rows = selectRows(state, { accountId: p.customerId, from: range.from, to: range.to, grain: "auctionInsight", campaignIds, segment: "any" });
  const shopping = !!p.campaignId && g.campaigns[p.campaignId]?.type === "SHOPPING";
  const keys = (shopping ? GOOGLE_AUCTION_INSIGHT_METRICS.shopping : GOOGLE_AUCTION_INSIGHT_METRICS.search).map((m) => m.key);
  const bucket = (d: string) => (p.segment === "week" ? weekOf(d) : p.segment === "month" ? d.slice(0, 7) : p.segment === "day" ? d : "");
  const agg = new Map<string, { domain: string; seg: string; w: number; sums: Record<string, number> }>();
  for (const r of rows) {
    const domain = r.keys?.domain ?? "";
    const k = `${domain}|${bucket(r.date)}`;
    const w = r.metrics.eligible ?? 0;
    const cur = agg.get(k) ?? { domain, seg: bucket(r.date), w: 0, sums: {} };
    cur.w += w;
    for (const key of keys) if (r.metrics[key] !== undefined) cur.sums[key] = (cur.sums[key] ?? 0) + r.metrics[key]! * w;
    agg.set(k, cur);
  }
  const out = [...agg.values()]
    .map((a) => ({ domain: a.domain, isYou: a.domain === "You", segment: a.seg || null, metrics: Object.fromEntries(keys.map((k) => [k, a.sums[k] !== undefined && a.w ? Math.round((a.sums[k]! / a.w) * 10000) / 10000 : null])) }))
    .sort((a, b) => (a.segment ?? "").localeCompare(b.segment ?? "") || Number(b.isYou) - Number(a.isYou) || (b.metrics.impression_share ?? 0) - (a.metrics.impression_share ?? 0));
  return {
    range,
    columns: (shopping ? GOOGLE_AUCTION_INSIGHT_METRICS.shopping : GOOGLE_AUCTION_INSIGHT_METRICS.search).map((m) => ({ id: m.key, label: m.label })),
    rows: out,
    note: out.length ? "Auction insights are updated once a day. Impression share below 10% is shown as \"< 10%\"." : "There isn't enough data to show auction insights for this date range.",
    scope: p.keywordIds?.length || p.adGroupId ? "Shown for the campaign containing the selected keywords/ad group (sim)." : null,
  };
}

function weekOf(d: string): string {
  const day = new Date(d + "T00:00:00Z").getUTCDay();
  return new Date(Date.parse(d + "T00:00:00Z") - day * 86_400_000).toISOString().slice(0, 10);
}

export const channelPerformanceSchema = z.object({ campaignId: z.string(), dateRange: dateRangeSchema, assetGroupId: z.string().optional(), segment: z.enum(["day", "week"]).optional() });

const CH_COLS = ["impressions", "interactions", "clicks", "cost", "conversions", "convValue", "costPerConv", "convValuePerCost", "videoViews"];

export function runChannelPerformance(state: SimState, p: z.infer<typeof channelPerformanceSchema>) {
  const c = state.google.campaigns[p.campaignId];
  if (!c) return { range: resolveRange(state, p.dateRange), rows: [], totals: null, note: "Campaign not found" };
  const range = resolveRange(state, p.dateRange, c.customerId);
  const rows = selectRows(state, { accountId: c.customerId, from: range.from, to: range.to, grain: "channel", campaignIds: new Set([c.id]), groupIds: p.assetGroupId ? new Set([p.assetGroupId]) : null, segment: "network" });
  const by = new Map<string, Metrics>();
  for (const r of rows) {
    const ch = r.segment!.network!;
    const k = p.segment ? `${ch}|${p.segment === "week" ? weekOf(r.date) : r.date}` : ch;
    const cur = by.get(k) ?? {};
    sumInto(cur, visibleMetrics(state, r));
    by.set(k, cur);
  }
  const totals: Metrics = {};
  for (const m of by.values()) sumInto(totals, m);
  const totalCost = totals.spend ?? 0;
  const out = [];
  if (p.segment) {
    for (const [k, m] of [...by.entries()].sort()) {
      const [ch, seg] = k.split("|");
      out.push({ channel: ch, label: PMAX_CHANNELS.find((x) => x.id === ch)?.label ?? ch, segment: seg, metrics: m, columns: metricColumns(m, CH_COLS), costShare: totalCost ? (m.spend ?? 0) / totalCost : 0 });
    }
  } else
    for (const ch of PMAX_CHANNELS) {
      const m = by.get(ch.id) ?? {};
      out.push({ channel: ch.id, label: ch.label, segment: null, metrics: m, columns: metricColumns(m, CH_COLS), costShare: totalCost ? Math.round(((m.spend ?? 0) / totalCost) * 10000) / 10000 : 0 });
    }
  return { range, campaignId: c.id, rows: out, totals: { metrics: totals, columns: metricColumns(totals, CH_COLS) }, note: c.type === "PERFORMANCE_MAX" ? "Channel performance (beta)" : "Channel performance is available for Performance Max campaigns.", networkLabels: NETWORK_SEGMENT_LABELS };
}

export const landingPagesSchema = z.object({ customerId: z.string(), campaignId: z.string().optional(), dateRange: dateRangeSchema });

export function runLandingPages(state: SimState, p: z.infer<typeof landingPagesSchema>) {
  const range = resolveRange(state, p.dateRange, p.customerId);
  const rows = selectRows(state, { accountId: p.customerId, from: range.from, to: range.to, grain: "landingPage", campaignIds: p.campaignId ? new Set([p.campaignId]) : null, segment: "any" });
  const brand = brandOf(state, p.customerId);
  const by = new Map<string, { url: string; selectedBy: string; m: Metrics }>();
  for (const r of rows) {
    const k = `${r.keys?.url}|${r.keys?.selectedBy}`;
    const cur = by.get(k) ?? { url: r.keys?.url ?? "", selectedBy: r.keys?.selectedBy ?? "ADVERTISER", m: {} };
    sumInto(cur.m, visibleMetrics(state, r));
    by.set(k, cur);
  }
  const lp = brand?.landingPage;
  return {
    range,
    rows: [...by.values()]
      .sort((a, b) => (b.m.clicks ?? 0) - (a.m.clicks ?? 0))
      .map((x) => ({
        url: x.url,
        selectedBy: x.selectedBy === "AI_MAX" ? "Google" : "Advertiser",
        selectedByKey: x.selectedBy,
        metrics: roundMetrics(x.m),
        columns: metricColumns(x.m, ["impressions", "clicks", "ctr", "cost", "conversions", "costPerConv"]),
        mobileFriendlyClickRate: lp ? (lp.mobileFriendly ? 1 : 0.35) : null,
        mobileSpeedScore: lp ? (lp.loadTimeSec <= 2.5 ? 9 : lp.loadTimeSec <= 4 ? 6 : 3) : null,
      })),
  };
}
