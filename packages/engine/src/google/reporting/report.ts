// OWNER: google-delivery. google.report / google.timeseries / google.overview: performance tables at every level with
// segments (time, device, network, hour, top vs. other, conversion action/category, new vs returning, ad format),
// compare ranges, columns (spec COLUMNS / DEFAULT_COLUMNS), filters, sort, totals ("Total: Account") and data freshness.

import { z } from "zod";
import { addDays, dayOfWeek, type ISODate } from "../../core/time.ts";
import type { Metrics, SimState, StatRow } from "../../core/types.ts";
import { fullBrand } from "../delivery/context.ts";
import { adStatus, campaignPrimaryStatus, formatKeyword, formatMoney, keywordStatus } from "../model.ts";
import { AD_GROUP_STATUS, KEYWORD_STATUS, STATUS_FILTERS, BID_STRATEGY_STATUS } from "../spec/statuses.ts";
import { bidStrategyLabel } from "../spec/bidding.ts";
import { CAMPAIGN_TYPE_LABEL } from "../spec/campaign-types.ts";
import { AD_STRENGTH_LABEL } from "../spec/ads.ts";
import { DEFAULT_COLUMNS, NETWORK_SEGMENT_LABELS, SLOT_SEGMENT_LABELS, SEGMENTS } from "../spec/reporting.ts";
import { QUALITY_SCORE } from "../spec/keywords.ts";
import { GEO_TARGETS, AGE_RANGES, GENDERS, DEVICES } from "../spec/targeting.ts";
import { CONVERSION_CATEGORIES } from "../spec/conversions.ts";
import type { GoogleAdGroupCriterion, GoogleCampaign, GoogleConversionCategory } from "../types.ts";
import { COLUMN_BY_ID, compareRange, compareSchema, dataFreshness, dateRangeSchema, metricColumns, resolveRange, selectRows, sumInto, visibleMetrics, type Range } from "./metrics.ts";
import { unit } from "../delivery/util.ts";
import { runSearchTerms } from "./terms.ts";

export const LEVELS = ["account", "campaign", "adGroup", "ad", "assetGroup", "keyword", "product", "asset", "placement", "audience", "demographic", "landingPage", "location", "adSchedule", "device"] as const;
export type ReportLevel = (typeof LEVELS)[number];

const SEGMENT_IDS = SEGMENTS.map((s) => s.id) as [string, ...string[]];

export const reportSchema = z.object({
  customerId: z.string().describe('Google Ads customer id, e.g. "123-456-7890".'),
  level: z.enum(LEVELS).default("campaign"),
  ids: z.array(z.string()).optional().describe("Only these entity ids (campaign ids for level campaign, criterion ids for keyword...)."),
  campaignIds: z.array(z.string()).optional(),
  adGroupIds: z.array(z.string()).optional().describe("Ad group or asset group ids."),
  dateRange: dateRangeSchema,
  compare: compareSchema,
  segments: z.array(z.enum(SEGMENT_IDS)).max(2).optional().describe("Up to two segments, e.g. [\"day\"], [\"device\"], [\"week\", \"network\"]."),
  columns: z.array(z.string()).optional().describe("Column ids from spec COLUMNS; defaults to the table's default column set."),
  statusFilter: z.enum(["ALL_ENABLED", "ALL_BUT_REMOVED", "ALL"]).default("ALL_BUT_REMOVED"),
  filters: z.array(z.object({ column: z.string(), operator: z.enum([">", ">=", "<", "<=", "=", "!=", "contains", "notContains"]), value: z.union([z.number(), z.string()]) })).optional(),
  sort: z.object({ column: z.string(), direction: z.enum(["asc", "desc"]).default("desc") }).optional(),
  limit: z.number().int().positive().max(5000).optional(),
  offset: z.number().int().min(0).default(0),
  includeZero: z.boolean().default(true).describe("Include entities without stats in the range (Google lists every entity that matches the status filter)."),
});
export type ReportParams = z.infer<typeof reportSchema>;

export interface ReportRow {
  key: string;
  entity: Record<string, unknown>;
  segments: Record<string, string>;
  metrics: Metrics;
  columns: Record<string, number | string | null>;
  compare?: { metrics: Metrics; columns: Record<string, number | string | null>; change: Record<string, number | null> };
}

const TABLE_OF: Record<ReportLevel, keyof typeof DEFAULT_COLUMNS> = {
  account: "campaigns",
  campaign: "campaigns",
  adGroup: "adGroups",
  ad: "ads",
  assetGroup: "assetGroups",
  keyword: "keywords",
  product: "products",
  asset: "assets",
  placement: "placements",
  audience: "audiences",
  demographic: "demographics",
  landingPage: "landingPages",
  location: "demographics",
  adSchedule: "demographics",
  device: "adGroups",
};

// ---------------------------------------------------------------------------------------------
// Entity attributes
// ---------------------------------------------------------------------------------------------

function budgetLabel(state: SimState, c: GoogleCampaign): { id: string; amount: number | null; period: string; label: string; shared: boolean } | null {
  const b = state.google.budgets[c.budgetId];
  if (!b) return null;
  return {
    id: b.id,
    amount: b.period === "DAILY" ? b.amount : b.totalAmount,
    period: b.period,
    label: b.period === "DAILY" ? `${formatMoney(b.amount ?? 0)}/day` : `${formatMoney(b.totalAmount ?? 0)} total`,
    shared: b.explicitlyShared,
  };
}

export function campaignEntity(state: SimState, c: GoogleCampaign): Record<string, unknown> {
  const st = campaignPrimaryStatus(state, c.id);
  const bs = BID_STRATEGY_STATUS[c.serving.bidStrategy.status];
  return {
    id: c.id,
    name: c.name,
    status: c.status,
    statusLabel: st.label,
    statusTone: st.tone,
    statusReasons: st.reasons,
    primaryStatus: st.status,
    type: c.type,
    typeLabel: CAMPAIGN_TYPE_LABEL[c.type],
    subtype: c.subtype,
    budget: budgetLabel(state, c),
    bidStrategy: bidStrategyLabel(c.bidding),
    bidStrategyStatus: bs?.label ?? "Eligible",
    bidStrategyStatusDetail: bs?.detail ?? "",
    optimizationScore: c.serving.optimizationScore,
    limitedByBudget: c.serving.limitedByBudget,
    labelIds: c.labelIds,
  };
}

function entityStatusOk(status: string, filter: ReportParams["statusFilter"]): boolean {
  return (STATUS_FILTERS.find((f) => f.id === filter)?.statuses as readonly string[] | undefined)?.includes(status) ?? true;
}

interface EntityDef {
  key: string;
  entity: Record<string, unknown>;
  attrs: Record<string, number | string | null>;
}

function entitiesFor(state: SimState, p: ReportParams, campaignIds: Set<string> | null, groupIds: Set<string> | null): Map<string, EntityDef> | null {
  const g = state.google;
  const ids = p.ids ? new Set(p.ids) : null;
  const out = new Map<string, EntityDef>();
  const campOk = (c: GoogleCampaign) => c.customerId === p.customerId && (!campaignIds || campaignIds.has(c.id));
  switch (p.level) {
    case "account": {
      const cust = g.customers[p.customerId];
      out.set(p.customerId, { key: p.customerId, entity: { id: p.customerId, name: cust?.descriptiveName ?? state.accounts[p.customerId]?.name ?? p.customerId, optimizationScore: cust?.optimizationScore ?? null }, attrs: { optimizationScore: cust?.optimizationScore ?? null } });
      return out;
    }
    case "campaign":
      for (const c of Object.values(g.campaigns)) {
        if (!campOk(c) || (ids && !ids.has(c.id)) || !entityStatusOk(c.status, p.statusFilter) || c.experiment?.role === "TRIAL") continue;
        const e = campaignEntity(state, c);
        const b = e.budget as { label: string } | null;
        out.set(c.id, { key: c.id, entity: e, attrs: { status: e.statusLabel as string, budget: b?.label ?? null, optimizationScore: c.serving.optimizationScore, campaignType: CAMPAIGN_TYPE_LABEL[c.type], bidStrategyType: `${e.bidStrategy}${e.bidStrategyStatus !== "Eligible" ? ` (${e.bidStrategyStatus})` : ""}` } });
      }
      return out;
    case "adGroup":
      for (const a of Object.values(g.adGroups)) {
        const c = g.campaigns[a.campaignId];
        if (!c || !campOk(c) || (ids && !ids.has(a.id)) || (groupIds && !groupIds.has(a.id)) || !entityStatusOk(a.status, p.statusFilter)) continue;
        const st = a.status !== "ENABLED" ? AD_GROUP_STATUS[a.status as "PAUSED" | "REMOVED"] : c.status === "PAUSED" ? AD_GROUP_STATUS.CAMPAIGN_PAUSED : c.status === "REMOVED" ? AD_GROUP_STATUS.CAMPAIGN_REMOVED : AD_GROUP_STATUS.ELIGIBLE;
        out.set(a.id, { key: a.id, entity: { id: a.id, name: a.name, campaignId: c.id, campaignName: c.name, status: a.status, statusLabel: st.label, type: a.type, defaultMaxCpc: a.cpcBid, targetCpa: a.targetCpa, targetRoas: a.targetRoas }, attrs: { status: st.label, maxCpc: a.cpcBid } });
      }
      return out;
    case "assetGroup":
      for (const a of Object.values(g.assetGroups)) {
        const c = g.campaigns[a.campaignId];
        if (!c || !campOk(c) || (ids && !ids.has(a.id)) || (groupIds && !groupIds.has(a.id)) || !entityStatusOk(a.status, p.statusFilter)) continue;
        out.set(a.id, { key: a.id, entity: { id: a.id, name: a.name, campaignId: c.id, campaignName: c.name, status: a.status, adStrength: a.adStrength, adStrengthLabel: AD_STRENGTH_LABEL[a.adStrength], finalUrl: a.finalUrls[0] ?? null }, attrs: { status: a.status === "ENABLED" ? "Eligible" : a.status === "PAUSED" ? "Paused" : "Removed", adStrength: AD_STRENGTH_LABEL[a.adStrength] } });
      }
      return out;
    case "ad":
      for (const a of Object.values(g.ads)) {
        const c = g.campaigns[a.campaignId];
        if (!c || !campOk(c) || (ids && !ids.has(a.id)) || (groupIds && !groupIds.has(a.adGroupId)) || !entityStatusOk(a.status, p.statusFilter)) continue;
        const st = adStatus(state, a.id);
        const heads = (a as { headlines?: Array<{ text: string }> }).headlines;
        out.set(a.id, { key: a.id, entity: { id: a.id, type: a.type, adGroupId: a.adGroupId, adGroupName: g.adGroups[a.adGroupId]?.name ?? "", campaignId: c.id, campaignName: c.name, status: a.status, statusLabel: st.label, adStrength: a.adStrength, finalUrl: a.finalUrls[0] ?? null, headlines: heads?.slice(0, 3).map((h) => h.text) ?? [], policyTopics: a.policy.topics.map((t) => t.topic) }, attrs: { status: st.label, adStrength: AD_STRENGTH_LABEL[a.adStrength], policyDetails: a.policy.topics.map((t) => t.topic).join(", ") || null } });
      }
      return out;
    case "keyword":
      for (const k of Object.values(g.adGroupCriteria)) {
        if (k.negative || k.target.kind !== "KEYWORD" || k.customerId !== p.customerId) continue;
        const c = g.campaigns[k.campaignId];
        if (!c || !campOk(c) || (ids && !ids.has(k.id)) || (groupIds && !groupIds.has(k.adGroupId)) || !entityStatusOk(k.status, p.statusFilter)) continue;
        out.set(k.id, { key: k.id, entity: keywordEntity(state, k), attrs: keywordAttrs(state, k) });
      }
      return out;
    default:
      return null; // levels keyed by stats (products, assets, placements, landing pages, derived dimensions)
  }
}

export function keywordEntity(state: SimState, k: GoogleAdGroupCriterion): Record<string, unknown> {
  const t = k.target as { text: string; matchType: "BROAD" | "PHRASE" | "EXACT" };
  const st = keywordStatus(state, k.id);
  const ag = state.google.adGroups[k.adGroupId];
  return {
    id: k.id,
    text: t.text,
    matchType: t.matchType,
    keyword: formatKeyword(t.text, t.matchType),
    adGroupId: k.adGroupId,
    adGroupName: ag?.name ?? "",
    campaignId: k.campaignId,
    campaignName: state.google.campaigns[k.campaignId]?.name ?? "",
    status: k.status,
    servingStatus: st,
    statusLabel: KEYWORD_STATUS[st].label,
    maxCpc: k.cpcBid ?? ag?.cpcBid ?? null,
    finalUrl: k.finalUrls[0] ?? null,
    quality: k.quality,
  };
}

function keywordAttrs(state: SimState, k: GoogleAdGroupCriterion): Record<string, number | string | null> {
  const st = keywordStatus(state, k.id);
  const q = k.quality;
  const lbl = (v: string | null | undefined) => (v ? QUALITY_SCORE.ratingLabels[v as "AVERAGE"] : "—");
  return {
    status: KEYWORD_STATUS[st].label,
    maxCpc: k.cpcBid ?? state.google.adGroups[k.adGroupId]?.cpcBid ?? null,
    qualityScore: q?.qualityScore ?? null,
    expectedCtr: lbl(q?.expectedCtr),
    adRelevance: lbl(q?.adRelevance),
    landingPageExp: lbl(q?.landingPageExperience),
    firstPageBid: q?.firstPageCpc ?? null,
    topOfPageBid: q?.topOfPageCpc ?? null,
    firstPositionBid: q?.firstPositionCpc ?? null,
  };
}

// ---------------------------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------------------------

function weekStart(d: ISODate): ISODate {
  return addDays(d, -dayOfWeek(d));
}

function dateSeg(id: string, d: ISODate): string {
  switch (id) {
    case "day":
      return d;
    case "week":
      return weekStart(d);
    case "month":
      return d.slice(0, 7);
    case "quarter":
      return `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
    case "year":
      return d.slice(0, 4);
    case "dayOfWeek":
      return ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][dayOfWeek(d)]!;
    default:
      return "";
  }
}

const DATE_SEGS = new Set(["day", "week", "month", "quarter", "year", "dayOfWeek"]);
const STORED_SEG: Record<string, string> = { device: "device", network: "network", hour: "hour", conversionAction: "conversionActionId", adFormat: "adFormat", conversionCategory: "conversionActionId", customerType: "__base", slot: "__base" };

interface Slice {
  entityKey: string;
  segs: Record<string, string>;
  m: Metrics;
}

function levelGrain(level: ReportLevel): string {
  switch (level) {
    case "keyword":
      return "keyword";
    case "product":
      return "product";
    case "asset":
      return "asset";
    case "placement":
      return "placement";
    case "landingPage":
      return "landingPage";
    default:
      return "base";
  }
}

function entityKeyOf(level: ReportLevel, r: StatRow, state: SimState): string | null {
  switch (level) {
    case "account":
      return r.accountId;
    case "campaign":
      return r.campaignId;
    case "adGroup":
      return r.groupId && state.google.adGroups[r.groupId] ? r.groupId : null;
    case "assetGroup":
      return r.groupId && state.google.assetGroups[r.groupId] ? r.groupId : null;
    case "ad":
      return r.adId ?? null;
    case "keyword":
      return r.keys?.criterionId === "AI_MAX" ? `AI_MAX|${r.groupId}` : (r.keys?.criterionId ?? null);
    case "product":
      return r.keys?.offerId ? `${r.keys.merchantId}|${r.keys.offerId}` : null;
    case "asset":
      return r.keys?.linkId ?? r.keys?.assetId ?? null;
    case "placement":
      return r.keys?.placement ? `${r.keys.channel}|${r.keys.placement}` : null;
    case "landingPage":
      return r.keys?.url ? `${r.keys.url}|${r.keys.selectedBy}` : null;
    case "device":
      return r.segment?.device ?? null;
    default:
      return r.campaignId;
  }
}

/** Derived-dimension splits (demographics, audiences, locations, ad schedule) from base totals. */
function derivedSplits(state: SimState, level: ReportLevel, rows: StatRow[]): Slice[] {
  const g = state.google;
  const byCampaign = new Map<string, Metrics>();
  for (const r of rows) {
    const m = byCampaign.get(r.campaignId) ?? {};
    sumInto(m, visibleMetrics(state, r));
    byCampaign.set(r.campaignId, m);
  }
  const out: Slice[] = [];
  const scale = (m: Metrics, f: number): Metrics => {
    const o: Metrics = {};
    for (const k in m) o[k] = k.includes("impressions") || k === "clicks" || k === "interactions" ? Math.round(m[k]! * f) : m[k]! * f;
    return o;
  };
  for (const [cid, m] of byCampaign) {
    const c = g.campaigns[cid];
    if (!c) continue;
    const brand = state.brands[state.accounts[c.customerId]?.brandId ?? ""];
    if (level === "demographic") {
      const ag = brand ? fullBrand(brand).meta.ageGender : [];
      const ages = AGE_RANGES.map((a) => a.id);
      const ageKey: Record<string, string> = { "18-24": "AGE_RANGE_18_24", "25-34": "AGE_RANGE_25_34", "35-44": "AGE_RANGE_35_44", "45-54": "AGE_RANGE_45_54", "55-64": "AGE_RANGE_55_64", "65+": "AGE_RANGE_65_UP" };
      const excluded = new Set(Object.values(g.adGroupCriteria).filter((k) => k.campaignId === cid && k.negative && (k.target.kind === "AGE_RANGE" || k.target.kind === "GENDER")).map((k) => (k.target.kind === "AGE_RANGE" ? k.target.ageRange : (k.target as { gender: string }).gender)));
      const ageW: Record<string, number> = {};
      let fem = 0;
      let mal = 0;
      for (const cell of ag) {
        ageW[ageKey[cell.age]!] = (ageW[ageKey[cell.age]!] ?? 0) + 0.6 * (cell.female + cell.male) + 0.4 / 6;
        fem += cell.female;
        mal += cell.male;
      }
      const undeterminedA = 0.16;
      const totA = Object.values(ageW).reduce((s, x) => s + x, 0) || 1;
      for (const a of ages) {
        const w = a === "AGE_RANGE_UNDETERMINED" ? undeterminedA : ((ageW[a] ?? 1 / 6) / totA) * (1 - undeterminedA);
        const f = excluded.has(a) ? 0 : w * (0.9 + 0.2 * unit("demo", cid, a));
        out.push({ entityKey: `${cid}|age|${a}`, segs: {}, m: scale(m, f) });
      }
      const gt = fem + mal || 1;
      const gw: Record<string, number> = { FEMALE: (0.55 * fem) / gt + 0.2, MALE: (0.55 * mal) / gt + 0.2, UNDETERMINED: 0.05 };
      const gtot = gw.FEMALE! + gw.MALE! + gw.UNDETERMINED!;
      for (const gg of GENDERS.map((x) => x.id)) out.push({ entityKey: `${cid}|gender|${gg}`, segs: {}, m: scale(m, excluded.has(gg) ? 0 : (gw[gg] ?? 0) / gtot) });
    } else if (level === "location") {
      const locs = Object.values(g.campaignCriteria).filter((x) => x.campaignId === cid && !x.negative && x.target.kind === "LOCATION" && x.status !== "REMOVED");
      const list = locs.length ? locs.map((x) => (x.target as { geoTargetConstantId: number }).geoTargetConstantId) : [brand?.google?.locationCode ?? 2840];
      const ws = list.map((id) => GEO_TARGETS.find((t) => t.id === id)?.populationWeight ?? 0.05);
      const tot = ws.reduce((s, x) => s + x, 0) || 1;
      list.forEach((id, i) => out.push({ entityKey: `${cid}|${id}`, segs: {}, m: scale(m, ws[i]! / tot) }));
    } else if (level === "audience") {
      const crits = Object.values(g.adGroupCriteria).filter((k) => k.campaignId === cid && !k.negative && k.status !== "REMOVED" && (k.target.kind === "AUDIENCE_SEGMENT" || k.target.kind === "AUDIENCE"));
      for (const k of crits) {
        const t = k.target;
        const rem = t.kind === "AUDIENCE_SEGMENT" && t.segmentType === "USER_LIST";
        const share = (rem ? 0.06 : 0.14) * (0.8 + 0.4 * unit("aud", k.id));
        const s = scale(m, share);
        if (rem) {
          for (const key of ["conversions", "conversion_value", "all_conversions", "all_conversions_value"]) if (s[key]) s[key] = s[key]! * 2.6;
        }
        out.push({ entityKey: `${cid}|${k.id}`, segs: {}, m: s });
      }
    }
  }
  return out;
}

function derivedEntity(state: SimState, level: ReportLevel, key: string): Record<string, unknown> {
  const [cid, a, b] = key.split("|");
  const camp = state.google.campaigns[cid!];
  const base = { campaignId: cid, campaignName: camp?.name ?? "" };
  if (level === "demographic") {
    const label = a === "age" ? AGE_RANGES.find((x) => x.id === b)?.label : GENDERS.find((x) => x.id === b)?.label;
    return { ...base, dimension: a, id: b, label: label ?? b };
  }
  if (level === "location") {
    const geo = GEO_TARGETS.find((x) => String(x.id) === a);
    return { ...base, id: a, name: geo?.canonicalName ?? `Location ${a}`, type: geo?.type ?? "Location" };
  }
  if (level === "audience") {
    const k = state.google.adGroupCriteria[a!];
    const t = k?.target;
    const name = t?.kind === "AUDIENCE_SEGMENT" ? (t.segmentType === "USER_LIST" ? (state.google.userLists[t.segmentId]?.name ?? t.segmentId) : t.segmentId) : t?.kind === "AUDIENCE" ? (state.google.audiences[t.audienceId]?.name ?? t.audienceId) : a;
    return { ...base, id: a, name, adGroupId: k?.adGroupId, targetingSetting: state.google.adGroups[k?.adGroupId ?? ""]?.audienceTargetingMode ?? "OBSERVATION", bidAdjustment: k?.bidModifier ?? null };
  }
  return { ...base, id: key };
}

function statsEntity(state: SimState, level: ReportLevel, key: string, sample: StatRow | undefined): Record<string, unknown> {
  const g = state.google;
  switch (level) {
    case "keyword": {
      const [, groupId] = key.split("|");
      return { id: "AI_MAX", text: "AI Max", keyword: "AI Max", matchType: null, adGroupId: groupId, campaignId: sample?.campaignId, statusLabel: "Eligible", note: "Traffic from AI Max search term matching without a matching keyword" };
    }
    case "product": {
      const [merchantId, offerId] = key.split("|");
      const p = Object.values(g.merchant.products).find((x) => x.merchantId === merchantId && x.offerId === offerId);
      return { id: offerId, merchantId, offerId, title: p?.title ?? offerId, price: p?.salePrice ?? p?.price ?? null, brand: p?.brand ?? null, status: p?.status.shoppingAds ?? "UNKNOWN", productType: p?.productTypes[0] ?? null };
    }
    case "asset": {
      const link = g.assetLinks[key];
      const asset = g.assets[link?.assetId ?? sample?.keys?.assetId ?? key];
      const d = asset?.data as { text?: string; linkText?: string; calloutText?: string; header?: string } | undefined;
      return { id: asset?.id ?? key, linkId: link?.id ?? null, type: asset?.type ?? null, fieldType: link?.fieldType ?? sample?.keys?.fieldType, text: d?.text ?? d?.linkText ?? d?.calloutText ?? d?.header ?? asset?.name ?? null, level: link?.level ?? null, performanceLabel: link?.performanceLabel ?? null, source: asset?.source ?? null };
    }
    case "placement": {
      const [channel, placement] = key.split("|");
      return { id: placement, placement, channel, type: placement?.startsWith("mobile app") ? "Mobile application" : placement?.startsWith("youtube.com") ? "YouTube channel" : channel === "DISPLAY" ? "Website" : channel };
    }
    case "landingPage": {
      const [url, selectedBy] = key.split("|");
      return { id: url, url, selectedBy: selectedBy === "AI_MAX" ? "Google (Final URL expansion)" : "Advertiser", selectedByKey: selectedBy };
    }
    case "device":
      return { id: key, device: key, label: DEVICES.find((d) => d.id === key)?.label ?? key };
    case "adSchedule":
      return { id: key, label: key };
    default:
      return { id: key };
  }
}

function applySegments(state: SimState, segs: string[], r: StatRow, m: Metrics): Array<{ segs: Record<string, string>; m: Metrics }> {
  let out: Array<{ segs: Record<string, string>; m: Metrics }> = [{ segs: {}, m }];
  for (const s of segs) {
    const next: typeof out = [];
    for (const o of out) {
      if (DATE_SEGS.has(s)) next.push({ segs: { ...o.segs, [s]: dateSeg(s, r.date) }, m: o.m });
      else if (s === "slot") {
        const top = o.m.top_impressions ?? 0;
        const impr = o.m.impressions ?? 0;
        const ft = impr ? Math.min(1, top / impr) : 0;
        // Top slots click about 2.5x more than other positions.
        const ct = ft ? (2.5 * ft) / (2.5 * ft + (1 - ft)) : 0;
        next.push({ segs: { ...o.segs, slot: "SEARCH_TOP" }, m: splitBy(o.m, ft, ct) });
        if (ft < 1) next.push({ segs: { ...o.segs, slot: "SEARCH_OTHER" }, m: splitBy(o.m, 1 - ft, 1 - ct) });
      } else if (s === "customerType") {
        const conv = o.m.conversions ?? 0;
        const nw = o.m.new_customer_conversions ?? 0;
        const share = conv ? Math.min(1, nw / conv) : 0;
        next.push({ segs: { ...o.segs, customerType: "NEW" }, m: convOnly(o.m, share) });
        next.push({ segs: { ...o.segs, customerType: "RETURNING" }, m: convOnly(o.m, 1 - share) });
      } else if (s === "conversionCategory") {
        const a = state.google.conversionActions[r.segment?.conversionActionId ?? ""];
        next.push({ segs: { ...o.segs, conversionCategory: a?.category ?? "DEFAULT" }, m: o.m });
      } else {
        const key = STORED_SEG[s] ?? s;
        next.push({ segs: { ...o.segs, [s]: r.segment?.[key] ?? "" }, m: o.m });
      }
    }
    out = next;
  }
  return out;
}

function splitBy(m: Metrics, fImpr: number, fClicks: number): Metrics {
  const o: Metrics = {};
  for (const k in m) {
    if (k === "impressions") o[k] = Math.round(m[k]! * fImpr);
    else if (k === "top_impressions") o[k] = fImpr === 1 || fClicks > 0.5 ? m[k]! : 0;
    else if (k.startsWith("search_") || k === "abs_top_impressions") o[k] = m[k]! * fImpr;
    else o[k] = m[k]! * fClicks;
  }
  return o;
}

function convOnly(m: Metrics, f: number): Metrics {
  const o: Metrics = {};
  for (const k of ["conversions", "conversion_value", "all_conversions", "all_conversions_value"]) if (m[k]) o[k] = m[k]! * f;
  return o;
}

// ---------------------------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------------------------

interface Aggregated {
  slices: Map<string, Slice>;
  totals: Metrics;
  samples: Map<string, StatRow>;
}

function aggregate(state: SimState, p: ReportParams, range: Range, campaignIds: Set<string> | null, groupIds: Set<string> | null): Aggregated {
  const segs = p.segments ?? [];
  const stored = segs.find((s) => !DATE_SEGS.has(s) && STORED_SEG[s] !== "__base");
  const level = p.level;
  const grain = levelGrain(level);
  let segFilter: string = "none";
  if (level === "device") segFilter = "device";
  else if (stored) segFilter = STORED_SEG[stored]!;
  if (stored === "conversionCategory") segFilter = "conversionActionId";
  const network = stored === "network";
  const rows = selectRows(state, { accountId: p.customerId, from: range.from, to: range.to, grain, campaignIds, groupIds: grain === "base" || grain === "keyword" || grain === "product" ? groupIds : null, segment: network ? "none" : segFilter });
  const slices = new Map<string, Slice>();
  const samples = new Map<string, StatRow>();
  const totals: Metrics = {};
  const add = (entityKey: string, segsV: Record<string, string>, m: Metrics, r?: StatRow) => {
    const k = `${entityKey}#${Object.entries(segsV).map(([a, b]) => `${a}=${b}`).join("&")}`;
    const cur = slices.get(k);
    if (cur) sumInto(cur.m, m);
    else slices.set(k, { entityKey, segs: segsV, m: { ...m } });
    if (r && !samples.has(entityKey)) samples.set(entityKey, r);
  };
  if (level === "demographic" || level === "location" || level === "audience") {
    for (const s of derivedSplits(state, level, rows)) {
      add(s.entityKey, s.segs, s.m);
      sumInto(totals, s.m);
    }
    return { slices, totals, samples };
  }
  if (level === "adSchedule") {
    const hrRows = selectRows(state, { accountId: p.customerId, from: range.from, to: range.to, campaignIds, segment: "hour" });
    for (const r of hrRows) {
      const m = visibleMetrics(state, r);
      const dow = dateSeg("dayOfWeek", r.date);
      const c = state.google.campaigns[r.campaignId];
      const sched = Object.values(state.google.campaignCriteria).filter((x) => x.campaignId === r.campaignId && x.target.kind === "AD_SCHEDULE" && x.status !== "REMOVED");
      const h = Number(r.segment!.hour);
      const hit = sched.find((x) => {
        const t = x.target as { dayOfWeek: string; startHour: number; endHour: number };
        return t.dayOfWeek === dow && h >= t.startHour && h < t.endHour;
      });
      const label = hit ? `${(hit.target as { dayOfWeek: string }).dayOfWeek} ${(hit.target as { startHour: number }).startHour}:00 - ${(hit.target as { endHour: number }).endHour}:00` : sched.length ? "Outside schedule" : "All days";
      add(`${c?.id ?? r.campaignId}|${label}`, {}, m, r);
      sumInto(totals, m);
    }
    return { slices, totals, samples };
  }
  // Network segment: stored rows for partners / media networks; "Google search" (or Cross-network for PMax) = base - others.
  if (network) {
    const netRows = selectRows(state, { accountId: p.customerId, from: range.from, to: range.to, campaignIds, segment: "network" });
    const other = new Map<string, Metrics>();
    for (const r of netRows) {
      const ek = entityKeyOf(level, r, state);
      if (!ek) continue;
      const m = visibleMetrics(state, r);
      for (const x of applySegments(state, segs.filter((s) => s !== "network"), r, m)) add(ek, { ...x.segs, network: r.segment!.network! }, x.m, r);
      const ok = `${ek}|${segs.filter((s) => DATE_SEGS.has(s)).map((s) => dateSeg(s, r.date)).join("|")}`;
      const cur = other.get(ok) ?? {};
      sumInto(cur, m);
      other.set(ok, cur);
    }
    const baseBy = new Map<string, { ek: string; segs: Record<string, string>; m: Metrics; type: string }>();
    for (const r of rows) {
      const ek = entityKeyOf(level, r, state);
      if (!ek) continue;
      const m = visibleMetrics(state, r);
      sumInto(totals, m);
      const ds = Object.fromEntries(segs.filter((s) => DATE_SEGS.has(s)).map((s) => [s, dateSeg(s, r.date)]));
      const ok = `${ek}|${segs.filter((s) => DATE_SEGS.has(s)).map((s) => dateSeg(s, r.date)).join("|")}`;
      const cur = baseBy.get(ok) ?? { ek, segs: ds, m: {}, type: state.google.campaigns[r.campaignId]?.type ?? "SEARCH" };
      sumInto(cur.m, m);
      baseBy.set(ok, cur);
    }
    for (const [ok, b] of baseBy) {
      const o = other.get(ok) ?? {};
      const rest: Metrics = {};
      for (const k in b.m) rest[k] = Math.max(0, b.m[k]! - (o[k] ?? 0));
      if (Object.values(rest).some((v) => v > 0.0001)) add(b.ek, { ...b.segs, network: b.type === "PERFORMANCE_MAX" ? "CROSS_NETWORK" : b.type === "SEARCH" || b.type === "SHOPPING" ? "SEARCH" : "DISPLAY" }, rest);
    }
    return { slices, totals, samples };
  }
  for (const r of rows) {
    const ek = entityKeyOf(level, r, state);
    if (!ek) continue;
    const m = visibleMetrics(state, r);
    sumInto(totals, m);
    for (const x of applySegments(state, segs, r, m)) add(ek, x.segs, x.m, r);
  }
  return { slices, totals, samples };
}

function filterMatch(v: number | string | null | undefined, op: string, val: number | string): boolean {
  if (op === "contains" || op === "notContains") {
    const has = String(v ?? "").toLowerCase().includes(String(val).toLowerCase());
    return op === "contains" ? has : !has;
  }
  if (v === null || v === undefined) return false;
  const a = typeof v === "number" ? v : Number(v);
  const b = typeof val === "number" ? val : Number(val);
  if (Number.isNaN(a) || Number.isNaN(b)) return op === "=" ? String(v) === String(val) : op === "!=" ? String(v) !== String(val) : false;
  switch (op) {
    case ">":
      return a > b;
    case ">=":
      return a >= b;
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case "=":
      return a === b;
    case "!=":
      return a !== b;
  }
  return true;
}

export function runReport(state: SimState, p: ReportParams) {
  const g = state.google;
  if (!g.customers[p.customerId] && !state.accounts[p.customerId]) return { rows: [] as ReportRow[], totals: { metrics: {}, columns: {} }, totalRows: 0, range: resolveRange(state, p.dateRange), compareRange: null, dataFreshness: dataFreshness(state, p.customerId), columns: [] as string[], note: "Account not found" };
  const range = resolveRange(state, p.dateRange, p.customerId);
  const cmpRange = compareRange(range, p.compare);
  const campaignIds = p.campaignIds ? new Set(p.campaignIds) : p.level === "campaign" && p.ids ? new Set(p.ids) : null;
  const groupIds = p.adGroupIds ? new Set(p.adGroupIds) : null;
  const table = TABLE_OF[p.level];
  const columns = p.columns?.length ? p.columns : [...DEFAULT_COLUMNS[table]];
  const metricCols = columns.filter((c) => COLUMN_BY_ID.get(c)?.formula);
  const allMetricCols = [...new Set([...metricCols, ...(p.sort ? [p.sort.column] : []), ...(p.filters ?? []).map((f) => f.column)])].filter((c) => COLUMN_BY_ID.get(c)?.formula);
  const agg = aggregate(state, p, range, campaignIds, groupIds);
  const cmp = cmpRange ? aggregate(state, p, cmpRange, campaignIds, groupIds) : null;
  const ents = entitiesFor(state, p, campaignIds, groupIds);
  const segs = p.segments ?? [];
  const rows: ReportRow[] = [];
  const seenEntities = new Set<string>();
  const statusOkForStats = (ek: string): boolean => {
    if (ents) return ents.has(ek) || ek.startsWith("AI_MAX|");
    return true;
  };
  for (const s of agg.slices.values()) {
    if (!statusOkForStats(s.entityKey)) continue;
    seenEntities.add(s.entityKey);
    const def = ents?.get(s.entityKey);
    const entity = def?.entity ?? (["demographic", "location", "audience"].includes(p.level) ? derivedEntity(state, p.level, s.entityKey) : statsEntity(state, p.level, s.entityKey, agg.samples.get(s.entityKey)));
    const cols: Record<string, number | string | null> = { ...(def?.attrs ?? {}), ...metricColumns(s.m, allMetricCols) };
    const row: ReportRow = { key: `${s.entityKey}#${JSON.stringify(s.segs)}`, entity, segments: labelSegs(state, s.segs), metrics: roundM(s.m), columns: cols };
    if (cmp) {
      const ck = [...cmp.slices.values()].find((x) => x.entityKey === s.entityKey && JSON.stringify(x.segs) === JSON.stringify(s.segs));
      const cm = ck?.m ?? {};
      const ccols = metricColumns(cm, allMetricCols);
      const change: Record<string, number | null> = {};
      for (const c of allMetricCols) {
        const a = cols[c];
        const b = ccols[c];
        change[c] = typeof a === "number" && typeof b === "number" && b !== 0 ? Math.round(((a - b) / Math.abs(b)) * 10000) / 10000 : null;
      }
      row.compare = { metrics: roundM(cm), columns: ccols, change };
    }
    rows.push(row);
  }
  if (ents && p.includeZero && !segs.length) {
    for (const [k, def] of ents) {
      if (seenEntities.has(k)) continue;
      rows.push({ key: `${k}#{}`, entity: def.entity, segments: {}, metrics: {}, columns: { ...def.attrs, ...metricColumns({}, allMetricCols) } });
    }
  }
  let filtered = rows.filter((r) => (p.filters ?? []).every((f) => filterMatch(r.columns[f.column] ?? (r.entity[f.column] as string | number | undefined), f.operator, f.value)));
  const sortCol = p.sort?.column ?? (columns.includes("cost") ? "cost" : columns.includes("impressions") ? "impressions" : null);
  const dir = p.sort?.direction === "asc" ? 1 : -1;
  if (segs.some((s) => DATE_SEGS.has(s)) && !p.sort) filtered.sort((a, b) => (Object.values(a.segments).join() < Object.values(b.segments).join() ? -1 : 1));
  else if (sortCol)
    filtered.sort((a, b) => {
      const x = a.columns[sortCol];
      const y = b.columns[sortCol];
      const xv = typeof x === "number" ? x : x === null || x === undefined ? -Infinity : String(x);
      const yv = typeof y === "number" ? y : y === null || y === undefined ? -Infinity : String(y);
      if (xv === yv) return a.key < b.key ? -1 : 1;
      return (xv < yv ? -1 : 1) * dir;
    });
  const totalRows = filtered.length;
  if (p.limit) filtered = filtered.slice(p.offset, p.offset + p.limit);
  const totalCols = metricColumns(agg.totals, allMetricCols);
  const totals: { label: string; metrics: Metrics; columns: Record<string, number | string | null>; compare?: { metrics: Metrics; columns: Record<string, number | null> } } = { label: p.level === "campaign" || p.level === "account" ? "Total: Account" : `Total: ${p.level}`, metrics: roundM(agg.totals), columns: totalCols };
  if (cmp) totals.compare = { metrics: roundM(cmp.totals), columns: metricColumns(cmp.totals, allMetricCols) };
  return { rows: filtered, totals, totalRows, range, compareRange: cmpRange, columns, dataFreshness: dataFreshness(state, p.customerId), note: segmentNote(p) };
}

function segmentNote(p: ReportParams): string | null {
  const segs = p.segments ?? [];
  if (segs.includes("hour") && !["account", "campaign"].includes(p.level)) return "Hour of day is available at the account and campaign level.";
  if (segs.includes("network") && !["account", "campaign"].includes(p.level)) return "Network segments are available at the account and campaign level.";
  return null;
}

function labelSegs(state: SimState, segs: Record<string, string>): Record<string, string> {
  const o: Record<string, string> = {};
  for (const [k, v] of Object.entries(segs)) {
    o[k] = v;
    if (k === "network") o.networkLabel = NETWORK_SEGMENT_LABELS[v as keyof typeof NETWORK_SEGMENT_LABELS] ?? v;
    if (k === "slot") o.slotLabel = SLOT_SEGMENT_LABELS[v as keyof typeof SLOT_SEGMENT_LABELS] ?? v;
    if (k === "device") o.deviceLabel = DEVICES.find((d) => d.id === v)?.label ?? v;
    if (k === "conversionAction") o.conversionActionName = state.google.conversionActions[v]?.name ?? v;
    if (k === "conversionCategory") o.conversionCategoryLabel = CONVERSION_CATEGORIES[v as GoogleConversionCategory]?.action ?? v;
    if (k === "customerType") o.customerTypeLabel = v === "NEW" ? "New customers" : "Returning customers";
  }
  return o;
}

function roundM(m: Metrics): Metrics {
  const o: Metrics = {};
  for (const k in m) o[k] = k === "spend" || k.endsWith("value") ? Math.round(m[k]! * 100) / 100 : k.includes("conversion") ? Math.round(m[k]! * 100) / 100 : Math.round(m[k]! * 100) / 100;
  return o;
}

// ---------------------------------------------------------------------------------------------
// Time series & overview
// ---------------------------------------------------------------------------------------------

export const timeseriesSchema = z.object({
  customerId: z.string(),
  level: z.enum(LEVELS).default("account"),
  ids: z.array(z.string()).optional(),
  campaignIds: z.array(z.string()).optional(),
  adGroupIds: z.array(z.string()).optional(),
  dateRange: dateRangeSchema,
  compare: compareSchema,
  metrics: z.array(z.string()).min(1).max(4).default(["clicks", "impressions"]).describe("Up to 4 column ids, e.g. [\"clicks\", \"cost\", \"conversions\", \"costPerConv\"]."),
  granularity: z.enum(["day", "week", "month", "hour"]).default("day"),
});

export function runTimeseries(state: SimState, p: z.infer<typeof timeseriesSchema>) {
  const seg = p.granularity === "hour" ? "hour" : p.granularity;
  const rep = runReport(state, reportSchema.parse({ customerId: p.customerId, level: p.level === "keyword" || p.level === "ad" ? p.level : p.level, ids: p.ids, campaignIds: p.campaignIds, adGroupIds: p.adGroupIds, dateRange: p.dateRange, segments: [seg], columns: p.metrics, includeZero: false, statusFilter: "ALL" }));
  const range = rep.range;
  const buckets = new Map<string, Metrics>();
  for (const r of rep.rows) {
    const b = r.segments[seg] ?? "";
    const cur = buckets.get(b) ?? {};
    sumInto(cur, r.metrics);
    buckets.set(b, cur);
  }
  const keys: string[] = [];
  if (seg === "hour") for (let h = 0; h < 24; h++) keys.push(String(h));
  else for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
    const k = dateSeg(seg, d);
    if (!keys.includes(k)) keys.push(k);
  }
  const points = keys.map((k) => ({ x: k, values: metricColumns(buckets.get(k) ?? {}, p.metrics), metrics: roundM(buckets.get(k) ?? {}) }));
  let comparePoints: typeof points | null = null;
  if (p.compare) {
    const crange = compareRange(range, p.compare)!;
    const cr = runReport(state, reportSchema.parse({ customerId: p.customerId, level: p.level, ids: p.ids, campaignIds: p.campaignIds, adGroupIds: p.adGroupIds, dateRange: { from: crange.from, to: crange.to }, segments: [seg], columns: p.metrics, includeZero: false, statusFilter: "ALL" }));
    const cb = new Map<string, Metrics>();
    for (const r of cr.rows) {
      const b = r.segments[seg] ?? "";
      const cur = cb.get(b) ?? {};
      sumInto(cur, r.metrics);
      cb.set(b, cur);
    }
    const ckeys = [...cb.keys()].sort();
    comparePoints = ckeys.map((k) => ({ x: k, values: metricColumns(cb.get(k) ?? {}, p.metrics), metrics: roundM(cb.get(k) ?? {}) }));
  }
  return { range, granularity: p.granularity, metrics: p.metrics, points, comparePoints, totals: rep.totals.columns };
}

export const overviewSchema = z.object({ customerId: z.string(), dateRange: dateRangeSchema, compare: compareSchema.default({ preset: "PREVIOUS_PERIOD" }) });

export function runOverview(state: SimState, p: z.infer<typeof overviewSchema>) {
  const cols = ["clicks", "impressions", "avgCpc", "cost", "conversions", "costPerConv", "convRate", "convValue", "convValuePerCost", "ctr"];
  const acct = runReport(state, reportSchema.parse({ customerId: p.customerId, level: "account", dateRange: p.dateRange, compare: p.compare, columns: cols }));
  const camps = runReport(state, reportSchema.parse({ customerId: p.customerId, level: "campaign", dateRange: p.dateRange, compare: p.compare, columns: ["cost", "clicks", "conversions", "costPerConv", "impressions", "searchImprShare"], statusFilter: "ALL_BUT_REMOVED", includeZero: false }));
  const devices = runReport(state, reportSchema.parse({ customerId: p.customerId, level: "device", dateRange: p.dateRange, columns: ["clicks", "impressions", "cost", "conversions"] }));
  const biggest = camps.rows
    .filter((r) => r.compare)
    .map((r) => ({ campaign: r.entity, metric: "cost", current: r.columns.cost, previous: r.compare!.columns.cost, change: r.compare!.change.cost ?? null }))
    .filter((x) => x.change !== null)
    .sort((a, b) => Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0))
    .slice(0, 5);
  const recs = Object.values(state.google.recommendations).filter((r) => r.customerId === p.customerId && r.status === "ACTIVE").sort((a, b) => b.scoreUplift - a.scoreUplift).slice(0, 3);
  return {
    range: acct.range,
    compareRange: acct.compareRange,
    summary: acct.rows[0]?.columns ?? metricColumns({}, cols),
    summaryCompare: acct.rows[0]?.compare ?? null,
    topCampaigns: camps.rows.slice(0, 5).map((r) => ({ campaign: r.entity, columns: r.columns })),
    biggestChanges: biggest,
    devices: devices.rows.map((r) => ({ device: r.entity, columns: r.columns })),
    searchTerms: runSearchTerms(state, { customerId: p.customerId, dateRange: p.dateRange, includeOther: false, limit: 5 }).rows.map((r) => ({ searchTerm: r.searchTerm, matchTypeLabel: r.matchTypeLabel, columns: r.columns })),
    optimizationScore: state.google.customers[p.customerId]?.optimizationScore ?? null,
    recommendations: recs.map((r) => ({ id: r.id, type: r.type, campaignId: r.campaignId, scoreUplift: r.scoreUplift })),
    dataFreshness: acct.dataFreshness,
  };
}
