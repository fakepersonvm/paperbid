// OWNER: api-compat. Flat daily performance exports for data platforms (CSV / JSON).
//
// One row per day x entity at the chosen level, with the same numbers the simulated Ads Manager /
// Google Ads UI show at state.now (reporting delay and attribution lag included). Column names are
// snake_case and platform-neutral where the concept is shared (spend, impressions, clicks,
// conversions, conversion_value), so a Windsor-style "file upload" or Google Sheets source can blend
// Meta and Google rows. Platform-specific columns follow.

import { query as engineQuery } from "../core/engine.ts";
import { addDays, dateOf } from "../core/time.ts";
import type { Metrics, SimState } from "../core/types.ts";
import { customerIdDigits } from "../google/model.ts";
import { accountDate } from "../core/clock.ts";

export type ExportPlatform = "meta" | "google";
export type MetaExportLevel = "account" | "campaign" | "adset" | "ad";
export type GoogleExportLevel = "account" | "campaign" | "ad_group" | "ad" | "keyword";

export interface ExportParams {
  platform: ExportPlatform;
  /** Ad account id (act_... / 123-456-7890). Omit for every account of the platform. */
  accountId?: string;
  level?: string;
  /** Inclusive dates; default the last 30 days through today. */
  since?: string;
  until?: string;
}

export type ExportValue = string | number | null;
export interface ExportResult {
  platform: ExportPlatform;
  level: string;
  since: string;
  until: string;
  generatedAt: string;
  columns: string[];
  rows: Record<string, ExportValue>[];
}

export const COMMON_COLUMNS = [
  "date",
  "platform",
  "account_id",
  "account_name",
  "currency",
  "campaign_id",
  "campaign_name",
  "group_id",
  "group_name",
  "ad_id",
  "ad_name",
  "impressions",
  "clicks",
  "spend",
  "conversions",
  "conversion_value",
  "ctr",
  "cpc",
  "cpm",
  "cost_per_conversion",
  "roas",
];
const META_EXTRA = ["reach", "frequency", "link_clicks", "landing_page_views", "purchases", "purchase_value", "leads", "add_to_cart", "initiate_checkout", "results", "result_type", "cost_per_result"];
const GOOGLE_EXTRA = ["keyword_id", "keyword_text", "match_type", "quality_score", "interactions", "all_conversions", "search_impression_share", "search_budget_lost_impression_share", "search_rank_lost_impression_share"];

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10_000) / 10_000;

export class ExportError extends Error {
  readonly field: string;
  constructor(message: string, field: string) {
    super(message);
    this.field = field;
  }
}

function range(state: SimState, p: ExportParams) {
  // Today in the account's time zone (UTC when exporting every account at once).
  const today = p.accountId ? accountDate(state, p.accountId) : dateOf(state.now);
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const since = p.since ?? addDays(today, -30);
  const until = p.until ?? today;
  if (!iso.test(since)) throw new ExportError("since must be YYYY-MM-DD", "since");
  if (!iso.test(until)) throw new ExportError("until must be YYYY-MM-DD", "until");
  if (since > until) throw new ExportError("since must be on or before until", "since");
  return { since, until };
}

function common(m: { impressions: number; clicks: number; spend: number; conversions: number; value: number }) {
  return {
    impressions: Math.round(m.impressions),
    clicks: Math.round(m.clicks),
    spend: r2(m.spend),
    conversions: r2(m.conversions),
    conversion_value: r2(m.value),
    ctr: m.impressions ? r4(m.clicks / m.impressions) : null,
    cpc: m.clicks ? r2(m.spend / m.clicks) : null,
    cpm: m.impressions ? r2((m.spend / m.impressions) * 1000) : null,
    cost_per_conversion: m.conversions ? r2(m.spend / m.conversions) : null,
    roas: m.spend ? r4(m.value / m.spend) : null,
  };
}

function metaRows(state: SimState, accountId: string, level: MetaExportLevel, since: string, until: string): Record<string, ExportValue>[] {
  const acct = state.accounts[accountId]!;
  const res = engineQuery<{
    rows: Array<{ id: string; name: string; campaignId: string | null; campaignName: string | null; adSetId: string | null; adSetName: string | null; adId: string | null; dateStart: string; values: Record<string, number | string | null>; resultType: string | null }>;
  }>(state, "meta.insights", {
    accountId,
    level,
    timeRange: { since, until },
    timeIncrement: 1,
    fields: ["name", "impressions", "reach", "frequency", "clicks_all", "link_clicks", "landing_page_views", "spend", "purchases", "purchase_value", "leads", "adds_to_cart", "checkouts_initiated", "results", "cost_per_result", "conversions", "conversion_value"],
    limit: 5000,
  });
  return res.rows.map((r) => {
    const v = r.values;
    const n = (k: string) => (typeof v[k] === "number" ? (v[k] as number) : 0);
    const conversions = n("purchases") || n("conversions") || n("leads");
    const value = n("purchase_value") || n("conversion_value");
    return {
      date: r.dateStart,
      platform: "meta",
      account_id: accountId,
      account_name: acct.name,
      currency: acct.currency,
      campaign_id: r.campaignId,
      campaign_name: r.campaignName,
      group_id: r.adSetId,
      group_name: r.adSetName,
      ad_id: r.adId,
      ad_name: level === "ad" ? r.name : null,
      ...common({ impressions: n("impressions"), clicks: n("clicks_all"), spend: n("spend"), conversions, value }),
      reach: Math.round(n("reach")),
      frequency: typeof v.frequency === "number" ? r4(v.frequency) : null,
      link_clicks: Math.round(n("link_clicks")),
      landing_page_views: Math.round(n("landing_page_views")),
      purchases: Math.round(n("purchases")),
      purchase_value: r2(n("purchase_value")),
      leads: Math.round(n("leads")),
      add_to_cart: Math.round(n("adds_to_cart")),
      initiate_checkout: Math.round(n("checkouts_initiated")),
      results: typeof v.results === "number" ? Math.round(v.results) : null,
      result_type: r.resultType,
      cost_per_result: typeof v.cost_per_result === "number" ? r2(v.cost_per_result) : null,
    };
  });
}

const GOOGLE_LEVEL: Record<GoogleExportLevel, string> = { account: "account", campaign: "campaign", ad_group: "adGroup", ad: "ad", keyword: "keyword" };

function googleRows(state: SimState, customerId: string, level: GoogleExportLevel, since: string, until: string): Record<string, ExportValue>[] {
  const acct = state.accounts[customerId]!;
  const g = state.google;
  const out: Record<string, ExportValue>[] = [];
  for (let offset = 0; ; offset += 5000) {
    const res = engineQuery<{ rows: Array<{ entity: Record<string, unknown>; segments: Record<string, string>; metrics: Metrics }>; totalRows: number }>(state, "google.report", {
      customerId,
      level: GOOGLE_LEVEL[level],
      dateRange: { from: since, to: until },
      segments: ["day"],
      statusFilter: "ALL",
      includeZero: false,
      limit: 5000,
      offset,
    });
    for (const r of res.rows) {
      const m = r.metrics;
      const n = (k: string) => m[k] ?? 0;
      const id = String(r.entity.id);
      const campaignId = level === "campaign" ? id : (r.entity.campaignId as string | undefined) ?? null;
      const adGroupId = level === "ad_group" ? id : (r.entity.adGroupId as string | undefined) ?? null;
      const k = level === "keyword" ? g.adGroupCriteria[id] : undefined;
      const kw = k?.target.kind === "KEYWORD" ? k.target : null;
      const eligible = n("search_eligible_impressions");
      out.push({
        date: r.segments.day ?? since,
        platform: "google",
        account_id: customerIdDigits(customerId),
        account_name: acct.name,
        currency: acct.currency,
        campaign_id: campaignId,
        campaign_name: campaignId ? g.campaigns[campaignId]?.name ?? null : null,
        group_id: adGroupId,
        group_name: adGroupId ? g.adGroups[adGroupId]?.name ?? null : null,
        ad_id: level === "ad" ? id : null,
        ad_name: level === "ad" ? g.ads[id]?.name ?? null : null,
        ...common({ impressions: n("impressions"), clicks: n("clicks"), spend: n("spend"), conversions: n("conversions"), value: n("conversion_value") }),
        keyword_id: kw ? id : null,
        keyword_text: kw?.text ?? null,
        match_type: kw?.matchType ?? null,
        quality_score: k?.quality?.qualityScore ?? null,
        interactions: Math.round(n("interactions") || n("clicks")),
        all_conversions: r2(n("all_conversions") || n("conversions")),
        search_impression_share: eligible ? r4(Math.min(1, n("impressions") / eligible)) : null,
        search_budget_lost_impression_share: eligible ? r4(Math.min(1, n("search_lost_budget_impressions") / eligible)) : null,
        search_rank_lost_impression_share: eligible ? r4(Math.min(1, n("search_lost_rank_impressions") / eligible)) : null,
      });
    }
    if (res.rows.length < 5000 || offset + res.rows.length >= res.totalRows) break;
  }
  return out;
}

/** Daily performance rows for one platform (all accounts, or one). */
export function exportDaily(state: SimState, p: ExportParams): ExportResult {
  const { since, until } = range(state, p);
  if (p.platform !== "meta" && p.platform !== "google") throw new ExportError("platform must be meta or google", "platform");
  const accounts = Object.values(state.accounts).filter((a) => a.platform === p.platform && (!p.accountId || a.id === p.accountId || customerIdDigits(a.id) === p.accountId.replace(/-/g, "")));
  if (p.accountId && !accounts.length) throw new ExportError(`No ${p.platform === "meta" ? "Meta" : "Google Ads"} account ${p.accountId} in this workspace.`, "accountId");
  const rows: Record<string, ExportValue>[] = [];
  let level: string;
  if (p.platform === "meta") {
    const l = (p.level ?? "campaign") as MetaExportLevel;
    if (!["account", "campaign", "adset", "ad"].includes(l)) throw new ExportError("level must be account, campaign, adset or ad for Meta", "level");
    level = l;
    for (const a of accounts) rows.push(...metaRows(state, a.id, l, since, until));
  } else {
    const l = (p.level === "adgroup" || p.level === "adGroup" ? "ad_group" : p.level ?? "campaign") as GoogleExportLevel;
    if (!(l in GOOGLE_LEVEL)) throw new ExportError("level must be account, campaign, ad_group, ad or keyword for Google Ads", "level");
    level = l;
    for (const a of accounts) rows.push(...googleRows(state, a.id, l, since, until));
  }
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.account_id).localeCompare(String(b.account_id)) || String(a.campaign_id ?? "").localeCompare(String(b.campaign_id ?? "")) || String(a.group_id ?? "").localeCompare(String(b.group_id ?? "")) || String(a.ad_id ?? a.keyword_id ?? "").localeCompare(String(b.ad_id ?? b.keyword_id ?? "")));
  return { platform: p.platform, level, since, until, generatedAt: state.now, columns: [...COMMON_COLUMNS, ...(p.platform === "meta" ? META_EXTRA : GOOGLE_EXTRA)], rows };
}

/** RFC 4180 CSV (CRLF line endings, quotes doubled, fields with , " or newlines quoted). */
export function toCsv(columns: string[], rows: Record<string, ExportValue>[]): string {
  const cell = (v: ExportValue | undefined) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(","), ...rows.map((r) => columns.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}
