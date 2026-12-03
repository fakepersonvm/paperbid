// OWNER: meta delivery team. meta.insights: the Ads Manager table / Insights API engine.
//
// Mirrors the Marketing API Insights endpoint (levels, date presets / time_range, time_increment,
// breakdowns, action_attribution_windows, use_account_attribution_setting, action_report_time,
// filtering) and the Ads Manager columns. https://developers.facebook.com/docs/marketing-api/insights
// (verified 2026-11). Deprecated windows 7d_view / 28d_view (removed 2026-01-12) silently return 0.

import { z } from "zod";
import { SimFailure, type Metrics, type SimState, type StatRow } from "../../core/types.ts";
import { zonedStartOfDay, type ISODate } from "../../core/time.ts";
import { accountDate, accountZone } from "../../core/clock.ts";
import { addDays } from "../delivery/util.ts";
import { activeIncidents } from "../../chaos/index.ts";
import type { MetaAd, MetaAdSet, MetaAttributionSetting, MetaCampaign, MetaLevel } from "../types.ts";
import { DATE_PRESETS, COLUMN_PRESETS, RANKING_LABELS, type MetaDatePreset } from "../spec/reporting.ts";
import { META_ATTRIBUTION_WINDOWS, DEPRECATED_ATTRIBUTION_WINDOWS, attributionSettingLabel, type MetaAttributionWindow } from "../spec/attribution.ts";
import { OBJECTIVES, PERFORMANCE_GOALS } from "../spec/objectives.ts";
import { bidStrategyLabel, computeDeliveryStatus, formatMoney, resolveBudget } from "../model.ts";
import { statsIndex, brandForAccount, memo } from "../delivery/cache.ts";
import { adSetProfile } from "../delivery/profile.ts";
import { rowVisibleShare } from "../delivery/attribution.ts";
import { Acc, columnValue, resultLabel, rowResults, type AttributionChoice } from "./columns.ts";
import { visibleMetrics, splitKey } from "./visible.ts";
import { BREAKDOWN_FAMILY, BREAKDOWN_KEYS, segmentsFor, splitRow } from "./breakdowns.ts";
import { bucketIndex, buckets, presetRange, type Bucket, type DateRange } from "./dates.ts";
import { isMoneyKey, r2 } from "../delivery/util.ts";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const DATE_PRESET_IDS = DATE_PRESETS.map((d) => d.id) as [MetaDatePreset, ...MetaDatePreset[]];
const ALL_WINDOWS = [...META_ATTRIBUTION_WINDOWS, ...DEPRECATED_ATTRIBUTION_WINDOWS] as [string, ...string[]];

export const insightsSchema = z.object({
  accountId: z.string().describe("Ad account id (act_...)."),
  level: z.enum(["account", "campaign", "adset", "ad"]).default("campaign").describe("Aggregation level."),
  ids: z.array(z.string()).optional().describe("Only these campaigns / ad sets / ads (any level; children of a selected parent are included)."),
  datePreset: z.enum(DATE_PRESET_IDS).optional().describe("Ads Manager date preset (default last_7d)."),
  timeRange: z.object({ since: isoDate, until: isoDate }).optional().describe("Custom date range (inclusive), instead of datePreset."),
  timeIncrement: z.union([z.literal(1), z.literal(7), z.literal("monthly"), z.literal("all_days")]).default("all_days").describe("1 = daily rows, 7 = weekly, monthly, or all_days."),
  breakdowns: z.array(z.string()).max(3).default([]).describe("Delivery breakdowns: age, gender, age_gender, country, region, publisher_platform, placement, platform_and_device, device_platform, impression_device, hourly_advertiser."),
  fields: z.array(z.string()).optional().describe("Column ids (spec/reporting COLUMNS) or metric keys like purchases@1d_click. Default: the Performance preset."),
  attributionWindows: z.array(z.enum(ALL_WINDOWS)).optional().describe("Compare attribution settings: adds results@<window> (and <metric>@<window> for requested conversion fields)."),
  useAccountAttributionSetting: z.boolean().default(false).describe("Report every ad set with the account's default attribution setting."),
  actionReportTime: z.enum(["impression", "conversion", "mixed"]).default("impression").describe("Date conversions by impression (Ads Manager default) or by conversion time."),
  includeDeleted: z.boolean().default(false),
  includeArchived: z.boolean().default(true),
  includeEmpty: z.boolean().default(false).describe("Include entities with no delivery in the range (zero rows), like the Ads Manager table."),
  filtering: z
    .array(z.object({ field: z.string(), operator: z.enum(["EQUAL", "NOT_EQUAL", "GREATER_THAN", "LESS_THAN", "IN", "NOT_IN", "CONTAIN", "NOT_CONTAIN"]), value: z.union([z.string(), z.number(), z.array(z.string())]) }))
    .optional()
    .describe("Filters on name, delivery, objective, ids or any column value."),
  sort: z.object({ field: z.string(), direction: z.enum(["asc", "desc"]).default("desc") }).optional(),
  limit: z.number().int().positive().max(5000).default(1000),
});
export type InsightsParams = z.infer<typeof insightsSchema>;

export interface InsightsRow {
  level: MetaLevel | "account";
  id: string;
  name: string;
  campaignId: string | null;
  campaignName: string | null;
  adSetId: string | null;
  adSetName: string | null;
  adId: string | null;
  dateStart: ISODate;
  dateStop: ISODate;
  /** Breakdown values, e.g. {age:"25-34", gender:"female"}. */
  breakdown: Record<string, string>;
  /** Column id -> value (numbers unformatted; money in USD, CTR in percent). */
  values: Record<string, number | string | null>;
  resultType: string | null;
}

export interface InsightsResult {
  accountId: string;
  level: InsightsParams["level"];
  dateStart: ISODate;
  dateStop: ISODate;
  timeIncrement: InsightsParams["timeIncrement"];
  breakdowns: string[];
  fields: string[];
  attributionSetting: string;
  rows: InsightsRow[];
  summary: InsightsRow;
  /** Ads Manager notices ("Results may be delayed", "Conversions are still being reported"). */
  notices: string[];
  generatedAt: string;
}

export function resolveRange(state: SimState, p: { accountId: string; datePreset?: MetaDatePreset; timeRange?: { since: string; until: string } }): DateRange {
  if (p.timeRange) return p.timeRange.since <= p.timeRange.until ? p.timeRange : { since: p.timeRange.until, until: p.timeRange.since };
  return presetRange(state, p.datePreset ?? "last_7d", p.accountId);
}

/** Reachable pool for an ad set (for deduplicated reach). */
export function poolOf(state: SimState, adSet: MetaAdSet | undefined): number {
  if (!adSet) return 1_000_000;
  const today = accountDate(state, adSet.accountId);
  return memo(state, `pool|${adSet.id}|${today}`, () => {
    const c = state.meta.campaigns[adSet.campaignId];
    const prof = c ? adSetProfile(state, c, adSet, today) : null;
    if (prof && prof.pool > 0) return prof.pool;
    return adSet.audienceSize ? (adSet.audienceSize.lower + adSet.audienceSize.upper) / 2 : 1_000_000;
  });
}

function setupValue(state: SimState, level: MetaLevel | "account", e: MetaCampaign | MetaAdSet | MetaAd | null, col: string): string | number | null {
  const day = (iso: string) => accountDate(state, e?.accountId, iso); // dates in the account's time zone
  if (!e) return null;
  const campaign = level === "campaign" ? (e as MetaCampaign) : state.meta.campaigns[(e as MetaAdSet).campaignId];
  const adSet = level === "adset" ? (e as MetaAdSet) : level === "ad" ? state.meta.adSets[(e as MetaAd).adSetId] : undefined;
  switch (col) {
    case "name":
      return e.name;
    case "delivery": {
      const d = computeDeliveryStatus(state, level as MetaLevel, e.id);
      return d ? d.label : null;
    }
    case "actions":
      return e.issues.length ? `${e.issues.length} issue${e.issues.length > 1 ? "s" : ""}` : null;
    case "bid_strategy": {
      if (!campaign) return null;
      if (level === "campaign") {
        if (!campaign.advantageCampaignBudget) return "Using ad set bid strategy";
        return bidStrategyLabel(campaign.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP", null);
      }
      if (!adSet) return null;
      const rb = resolveBudget(campaign, adSet);
      return bidStrategyLabel(rb.bidStrategy, adSet.performanceGoal);
    }
    case "budget": {
      if (!campaign) return null;
      if (level === "campaign") {
        if (!campaign.advantageCampaignBudget || !campaign.budget) return "Using ad set budget";
        return `${formatMoney(campaign.budget.amount)} ${campaign.budget.type === "DAILY" ? "Daily" : "Lifetime"}`;
      }
      if (!adSet) return null;
      if (campaign.advantageCampaignBudget) return "Using campaign budget";
      return adSet.budget ? `${formatMoney(adSet.budget.amount)} ${adSet.budget.type === "DAILY" ? "Daily" : "Lifetime"}` : null;
    }
    case "attribution_setting":
      return adSet ? attributionSettingLabel(adSet.attribution) : level === "campaign" ? "Multiple attribution settings" : null;
    case "end_time": {
      const end = adSet ? adSet.schedule.endTime : campaign?.schedule?.endTime ?? null;
      return end ? day(end) : "Ongoing";
    }
    case "schedule": {
      const s = adSet ? adSet.schedule : campaign?.schedule ?? null;
      return s ? `${day(s.startTime)} - ${s.endTime ? day(s.endTime) : "Ongoing"}` : null;
    }
    case "objective":
      return campaign ? OBJECTIVES[campaign.objective].label : null;
    case "performance_goal":
      return adSet ? PERFORMANCE_GOALS[adSet.performanceGoal].label : null;
    case "created":
      return day(e.createdAt);
    case "last_edited":
      return day(e.updatedAt);
    case "campaign_id":
      return campaign?.id ?? null;
    case "adset_id":
      return adSet?.id ?? null;
    case "ad_id":
      return level === "ad" ? e.id : null;
    case "last_significant_edit":
      return adSet?.learning.lastSignificantEditAt ? day(adSet.learning.lastSignificantEditAt) : null;
    case "quality_ranking":
      return level === "ad" ? RANKING_LABELS[(e as MetaAd).rankings.quality] : null;
    case "engagement_rate_ranking":
      return level === "ad" ? RANKING_LABELS[(e as MetaAd).rankings.engagementRate] : null;
    case "conversion_rate_ranking":
      return level === "ad" ? RANKING_LABELS[(e as MetaAd).rankings.conversionRate] : null;
  }
  return null;
}

const SETUP_COLUMNS = new Set(["name", "delivery", "actions", "bid_strategy", "budget", "attribution_setting", "end_time", "schedule", "objective", "performance_goal", "created", "last_edited", "campaign_id", "adset_id", "ad_id", "last_significant_edit", "quality_ranking", "engagement_rate_ranking", "conversion_rate_ranking"]);

interface Group {
  key: string;
  level: InsightsParams["level"];
  entityId: string;
  bucket: Bucket;
  breakdown: Record<string, string>;
  acc: Acc;
  compare: Map<string, number>;
  adSets: Set<MetaAdSet>;
}

function entityOf(state: SimState, level: InsightsParams["level"], row: StatRow): { id: string; entity: MetaCampaign | MetaAdSet | MetaAd | null } {
  if (level === "account") return { id: row.accountId, entity: null };
  if (level === "campaign") return { id: row.campaignId, entity: state.meta.campaigns[row.campaignId] ?? null };
  if (level === "adset") return { id: row.groupId!, entity: state.meta.adSets[row.groupId!] ?? null };
  return { id: row.adId!, entity: state.meta.ads[row.adId!] ?? null };
}

function passesStatus(e: { status: string } | null | undefined, p: InsightsParams): boolean {
  if (!e) return true;
  if (e.status === "DELETED" && !p.includeDeleted) return false;
  if (e.status === "ARCHIVED" && !p.includeArchived) return false;
  return true;
}

function conversionShare(state: SimState, row: StatRow, w: MetaAttributionWindow, b: Bucket): number {
  const brand = brandForAccount(state, row.accountId);
  if (!brand) return 0;
  const tz = accountZone(state, row.accountId);
  const start = zonedStartOfDay(b.start, tz);
  const endMs = Math.min(Date.parse(zonedStartOfDay(addDays(b.stop, 1), tz)), Date.parse(state.now));
  const end = new Date(endMs).toISOString();
  if (end <= start) return 0;
  return Math.max(0, rowVisibleShare(brand, w, row.date, end, tz) - rowVisibleShare(brand, w, row.date, start, tz));
}

export function runInsights(state: SimState, p: InsightsParams): InsightsResult {
  const range = resolveRange(state, p);
  const bs = buckets(range, p.timeIncrement);
  const breakdowns = p.breakdowns.filter((b) => b !== "day" && b !== "week" && b !== "month");
  const families = new Set(breakdowns.map((b) => BREAKDOWN_FAMILY[b] ?? "invalid"));
  if (families.has("invalid") || families.size > 1) {
    const bad = breakdowns.filter((b) => !BREAKDOWN_FAMILY[b]);
    throw new SimFailure({
      code: "invalid_parameter",
      platformCode: 100,
      field: "breakdowns",
      title: "Invalid parameter",
      message: bad.length ? `(#100) ${bad[0]} is not a valid breakdown` : `(#100) Current combination of data breakdown columns (${breakdowns.join(", ")}) is invalid`,
    });
  }
  // Pick the most detailed breakdown of the family (e.g. age + gender -> age_gender).
  let bd: string | null = null;
  if (breakdowns.length === 1) bd = breakdowns[0]!;
  else if (breakdowns.length > 1) {
    const s = new Set(breakdowns);
    bd = s.has("age") && s.has("gender") ? "age_gender" : s.has("impression_device") && (s.has("publisher_platform") || s.has("placement")) ? "platform_and_device" : s.has("placement") || (s.has("publisher_platform") && s.has("platform_position")) ? "placement" : breakdowns.at(-1)!;
  }
  const fields = p.fields?.length ? p.fields : COLUMN_PRESETS.performance!.columns;
  const settings = state.meta.accounts[p.accountId];
  const accountSetting: MetaAttributionSetting | undefined = p.useAccountAttributionSetting ? settings?.defaultAttribution : undefined;
  const choice: AttributionChoice = { setting: accountSetting };
  const compareWindows = (p.attributionWindows ?? []) as string[];
  const idSet = p.ids?.length ? new Set(p.ids) : null;
  const convMode = p.actionReportTime !== "impression";
  const minDate = convMode ? addDays(range.since, -28) : range.since;

  const groups = new Map<string, Group>();
  const summary: Group = { key: "summary", level: p.level, entityId: p.accountId, bucket: { start: range.since, stop: range.until }, breakdown: {}, acc: new Acc(), compare: new Map(), adSets: new Set() };
  const rows = statsIndex(state).byAccount.get(p.accountId) ?? [];
  const pending = new Map<string, { id: string; bucket: Bucket; campaign: MetaCampaign; adSet: MetaAdSet; row: StatRow; metrics: Metrics; dates: Set<string>; maxReach: number }>();

  const addTo = (g: Group, metrics: Metrics, adSet: MetaAdSet | undefined, date: string | string[], maxReach?: number) => {
    g.acc.add(state, metrics, adSet, choice, poolOf(state, adSet), date, maxReach);
    if (adSet) g.adSets.add(adSet);
    for (const w of compareWindows) {
      const isDeprecated = (DEPRECATED_ATTRIBUTION_WINDOWS as readonly string[]).includes(w);
      const v = isDeprecated ? 0 : rowResults(state, metrics, adSet, { window: w as MetaAttributionWindow }).value;
      g.compare.set(`results@${w}`, (g.compare.get(`results@${w}`) ?? 0) + v);
    }
  };
  const groupFor = (level: InsightsParams["level"], entityId: string, bucket: Bucket, breakdown: Record<string, string>): Group => {
    const key = `${entityId}|${bucket.start}|${JSON.stringify(breakdown)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, level, entityId, bucket, breakdown, acc: new Acc(), compare: new Map(), adSets: new Set() }));
    return g;
  };

  for (const row of rows) {
    if (row.date < minDate || row.date > range.until) continue;
    const campaign = state.meta.campaigns[row.campaignId];
    const adSet = row.groupId ? state.meta.adSets[row.groupId] : undefined;
    const ad = row.adId ? state.meta.ads[row.adId] : undefined;
    if (!passesStatus(campaign, p) || !passesStatus(adSet, p) || !passesStatus(ad, p)) continue;
    if (idSet && !idSet.has(row.campaignId) && !idSet.has(row.groupId ?? "") && !idSet.has(row.adId ?? "")) continue;
    const { id } = entityOf(state, p.level, row);
    const vis = visibleMetrics(state, row);
    // Rows in range by impression date.
    const parts: { metrics: Metrics; bucket: Bucket }[] = [];
    const bi = bucketIndex(bs, row.date);
    if (!convMode) {
      if (bi >= 0) parts.push({ metrics: vis, bucket: bs[bi]! });
    } else {
      const delivery: Metrics = {};
      for (const [k, v] of Object.entries(vis)) if (!k.includes("@")) delivery[k] = v;
      if (bi >= 0) parts.push({ metrics: delivery, bucket: bs[bi]! });
      // Conversions by conversion date.
      for (const b of bs) {
        if (b.stop < row.date) continue;
        const conv: Metrics = {};
        for (const [k, v] of Object.entries(row.metrics)) {
          const [, w] = splitKey(k);
          if (!w) continue;
          const share = state.settings.reportingDelay ? conversionShare(state, row, w, b) : b.start <= row.date && row.date <= b.stop ? 1 : 0;
          const x = v * share;
          if (x > 0) conv[k] = isMoneyKey(k) ? r2(x) : Math.round(x);
        }
        if (Object.keys(conv).length) parts.push({ metrics: conv, bucket: b });
      }
    }
    for (const part of parts) {
      if (bd && campaign && adSet) {
        // Pre-aggregate per entity x bucket x ad set; split once per group (much cheaper than per row).
        const k = `${id}|${part.bucket.start}|${adSet.id}`;
        let pg = pending.get(k);
        if (!pg) pending.set(k, (pg = { id, bucket: part.bucket, campaign, adSet, row, metrics: {}, dates: new Set(), maxReach: 0 }));
        for (const [mk, mv] of Object.entries(part.metrics)) pg.metrics[mk] = (pg.metrics[mk] ?? 0) + mv;
        pg.dates.add(row.date);
        pg.maxReach = Math.max(pg.maxReach, part.metrics.reach ?? 0);
        if (row.date > pg.row.date) pg.row = row;
      } else addTo(groupFor(p.level, id, part.bucket, {}), part.metrics, adSet, row.date);
      addTo(summary, part.metrics, adSet, row.date);
    }
  }
  for (const pg of pending.values()) {
    const segs = segmentsFor(state, pg.campaign, pg.adSet, pg.row.date, bd!);
    const total = pg.metrics.reach ?? 0;
    for (const s of splitRow(state, { ...pg.row, adId: `${pg.row.adId}|${pg.bucket.start}|${pg.id}` }, pg.metrics, segs)) {
      const share = total > 0 ? (s.metrics.reach ?? 0) / total : 0;
      addTo(groupFor(p.level, pg.id, pg.bucket, s.values), s.metrics, pg.adSet, [...pg.dates], Math.round(pg.maxReach * share));
    }
  }

  // Entities with no delivery (Ads Manager still lists them).
  if (p.includeEmpty && p.level !== "account" && !bd) {
    const list: (MetaCampaign | MetaAdSet | MetaAd)[] = p.level === "campaign" ? Object.values(state.meta.campaigns) : p.level === "adset" ? Object.values(state.meta.adSets) : Object.values(state.meta.ads);
    for (const e of list) {
      if (e.accountId !== p.accountId || !passesStatus(e, p)) continue;
      const cId = p.level === "campaign" ? e.id : (e as MetaAdSet).campaignId;
      const sId = p.level === "adset" ? e.id : p.level === "ad" ? (e as MetaAd).adSetId : "";
      if (idSet && !idSet.has(e.id) && !idSet.has(cId) && !idSet.has(sId)) continue;
      for (const b of bs) {
        const g = groupFor(p.level, e.id, b, {});
        if (p.level === "adset") g.adSets.add(e as MetaAdSet);
        if (p.level === "ad") {
          const s = state.meta.adSets[(e as MetaAd).adSetId];
          if (s) g.adSets.add(s);
        }
      }
    }
  }

  const setupCache = new Map<string, string | number | null>();
  const setup = (level: MetaLevel, entity: MetaCampaign | MetaAdSet | MetaAd | null, f: string) => {
    const k = `${entity?.id}|${f}`;
    if (!setupCache.has(k)) setupCache.set(k, setupValue(state, level, entity, f));
    return setupCache.get(k)!;
  };
  const build = (g: Group): InsightsRow => {
    const entity = g.level === "campaign" ? state.meta.campaigns[g.entityId] ?? null : g.level === "adset" ? state.meta.adSets[g.entityId] ?? null : g.level === "ad" ? state.meta.ads[g.entityId] ?? null : null;
    const campaignId = g.level === "campaign" ? g.entityId : entity && "campaignId" in entity ? entity.campaignId : null;
    const adSetId = g.level === "adset" ? g.entityId : entity && "adSetId" in entity ? entity.adSetId : null;
    const values: Record<string, number | string | null> = {};
    const adSets = [...g.adSets];
    if (!adSets.length && g.level === "campaign") for (const s of Object.values(state.meta.adSets)) if (s.campaignId === g.entityId) adSets.push(s);
    for (const f of fields) {
      if (SETUP_COLUMNS.has(f)) {
        values[f] = g.level === "account" ? (f === "name" ? state.accounts[g.entityId]?.name ?? g.entityId : null) : setup(g.level, entity, f);
        continue;
      }
      if (f.startsWith("results@")) {
        values[f] = g.compare.get(f) ?? 0;
        continue;
      }
      const [base, w] = splitKey(f);
      if ((DEPRECATED_ATTRIBUTION_WINDOWS as readonly string[]).some((d) => f.endsWith(`@${d}`))) {
        values[f] = 0;
        continue;
      }
      values[f] = w ? g.acc.metrics[f] ?? 0 : columnValue(g.acc, base);
    }
    for (const [k, v] of Object.entries(values)) if (typeof v === "number") values[k] = Math.round(v * 10000) / 10000;
    for (const [k, v] of g.compare) values[k] = v;
    if (compareWindows.length) {
      for (const w of compareWindows) if (!(`results@${w}` in values)) values[`results@${w}`] = g.compare.get(`results@${w}`) ?? 0;
    }
    return {
      level: g.level,
      id: g.entityId,
      name: g.level === "account" ? state.accounts[g.entityId]?.name ?? g.entityId : entity?.name ?? g.entityId,
      campaignId,
      campaignName: campaignId ? state.meta.campaigns[campaignId]?.name ?? null : null,
      adSetId,
      adSetName: adSetId ? state.meta.adSets[adSetId]?.name ?? null : null,
      adId: g.level === "ad" ? g.entityId : null,
      dateStart: g.bucket.start,
      dateStop: g.bucket.stop,
      breakdown: g.breakdown,
      values,
      resultType: resultLabel(g.acc, adSets),
    };
  };

  let out = [...groups.values()].map(build);
  for (const f of p.filtering ?? []) {
    out = out.filter((r) => {
      const raw = f.field === "name" || f.field.endsWith(".name") ? r.name : f.field === "id" || f.field.endsWith(".id") ? r.id : r.values[f.field] ?? (f.field in r.breakdown ? r.breakdown[f.field] : null);
      const v = raw === null || raw === undefined ? "" : raw;
      const val = f.value;
      switch (f.operator) {
        case "EQUAL":
          return String(v) === String(val);
        case "NOT_EQUAL":
          return String(v) !== String(val);
        case "GREATER_THAN":
          return Number(v) > Number(val);
        case "LESS_THAN":
          return Number(v) < Number(val);
        case "IN":
          return (Array.isArray(val) ? val : [String(val)]).includes(String(v));
        case "NOT_IN":
          return !(Array.isArray(val) ? val : [String(val)]).includes(String(v));
        case "CONTAIN":
          return String(v).toLowerCase().includes(String(val).toLowerCase());
        case "NOT_CONTAIN":
          return !String(v).toLowerCase().includes(String(val).toLowerCase());
      }
      return true;
    });
  }
  const sortField = p.sort?.field;
  out.sort((a, b) => {
    if (sortField) {
      const av = a.values[sortField] ?? (sortField === "name" ? a.name : null);
      const bv = b.values[sortField] ?? (sortField === "name" ? b.name : null);
      const dir = p.sort!.direction === "asc" ? 1 : -1;
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir || (a.id < b.id ? -1 : 1);
      return String(av ?? "").localeCompare(String(bv ?? "")) * dir || (a.id < b.id ? -1 : 1);
    }
    return a.dateStart < b.dateStart ? -1 : a.dateStart > b.dateStart ? 1 : ((b.values.spend as number) ?? 0) - ((a.values.spend as number) ?? 0) || (a.id < b.id ? -1 : 1);
  });
  out = out.slice(0, p.limit);

  const sum = build(summary);
  sum.name = "Total";
  for (const f of fields) if (SETUP_COLUMNS.has(f) && f !== "name") sum.values[f] = f === "attribution_setting" && accountSetting ? attributionSettingLabel(accountSetting) : null;

  const notices: string[] = [];
  if (activeIncidents(state, "meta").some((i) => i.kind === "reporting_delay")) notices.push("Results in Ads Manager may be delayed. Delivery isn't affected.");
  if (state.settings.reportingDelay && range.until >= addDays(accountDate(state, p.accountId), -7)) notices.push("Conversion results from the last 7 days may be incomplete while conversions are still being reported.");
  if (compareWindows.some((w) => (DEPRECATED_ATTRIBUTION_WINDOWS as readonly string[]).includes(w))) notices.push("7-day view and 28-day view attribution windows are no longer available (since January 12, 2026).");

  return {
    accountId: p.accountId,
    level: p.level,
    dateStart: range.since,
    dateStop: range.until,
    timeIncrement: p.timeIncrement,
    breakdowns: bd ? BREAKDOWN_KEYS[bd] ?? [bd] : [],
    fields,
    attributionSetting: accountSetting ? attributionSettingLabel(accountSetting) : "Using each ad set's attribution setting",
    rows: out,
    summary: sum,
    notices,
    generatedAt: state.now,
  };
}
