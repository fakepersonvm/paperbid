"use client";
// Auction insights (Insights and reports > Auction insights): how you compare with other advertisers in the same
// auctions. Search: Impression share, Overlap rate, Position above rate, Top of page rate, Abs. Top of page rate,
// Outranking share. Shopping: Impression share, Overlap rate, Outranking share. Rows are grain "auctionInsight"
// (keys.domain, "You" for self), eligible-weighted. Competitive metrics update about once a day.
// Source: https://support.google.com/google-ads/answer/2579754 (verified 2026-11). OWNER: google ui-manage.

import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { spec } from "@/components/google/shell/engine";
import { CHART_COLORS } from "@/components/google/shell/theme";
import { CoachTip, Notice, UnderlineTabs } from "@/components/google/shell/ui";
import { ManageFrame, scopedCampaigns, type ReadyScope } from "../frame";
import { PageHeader, DataFreshness } from "../page-header";
import { DataTable, type ColumnDef } from "../data-table";
import { auctionInsights, autoGranularity, selectStats, timeBucket, type AuctionInsightRow } from "../lib/report";
import { fmtPct, fmtShortDate } from "../lib/format";
import { useStaleValue } from "@/components/glitch";
import { useOnRefresh } from "@/components/google/shell/refresh";

export function AuctionInsightsPage() {
  return <ManageFrame>{(s) => <AuctionInsightsView s={s} />}</ManageFrame>;
}

function AuctionInsightsView({ s }: { s: ReadyScope }) {
  const g = s.state.google;
  const camps = useMemo(() => scopedCampaigns(s), [s]);
  const hasShopping = camps.some((c) => c.type === "SHOPPING" || c.type === "PERFORMANCE_MAX");
  const hasSearch = camps.some((c) => c.type === "SEARCH");
  const [kind, setKind] = useState<"search" | "shopping">(hasSearch || !hasShopping ? "search" : "shopping");
  const metrics = spec.GOOGLE_AUCTION_INSIGHT_METRICS[kind];
  const campaignIds = useMemo(() => new Set(camps.filter((c) => (kind === "search" ? c.type === "SEARCH" : c.type === "SHOPPING" || c.type === "PERFORMANCE_MAX")).map((c) => c.id)), [camps, kind]);
  const groupIds = useMemo(() => (s.adGroupId ? new Set([s.adGroupId]) : null), [s.adGroupId]);
  const live = useMemo(() => {
    const rows = selectStats(s.state, { customerId: s.customerId, range: s.range, grain: "auctionInsight", campaignIds, groupIds });
    const keywordId = s.params.get("keywordId");
    const scoped = keywordId ? rows.filter((r) => r.keys?.criterionId === keywordId) : rows;
    const keys = metrics.map((m) => m.key);
    const table = auctionInsights(scoped, keys).filter((r) => r.isYou || (r.metrics.overlap_rate ?? 1) >= spec.GOOGLE_AUCTION_INSIGHT_METRICS.minOverlapToShow);
    // Impression share trend for You + top 3 competitors.
    const gran = autoGranularity(s.range);
    const bkey = gran === "DAY" ? "date:day" : gran === "WEEK" ? "date:week" : "date:month";
    const top = table.slice(0, 4).map((r) => r.domain);
    const buckets = new Map<string, Map<string, { w: number; v: number }>>();
    for (const r of scoped) {
      const d = r.keys?.domain;
      if (!d || !top.includes(d)) continue;
      const b = timeBucket(r.date, bkey);
      let m = buckets.get(b);
      if (!m) buckets.set(b, (m = new Map()));
      const w = r.metrics.eligible ?? 1;
      const cur = m.get(d) ?? { w: 0, v: 0 };
      cur.w += w;
      cur.v += (r.metrics.impression_share ?? 0) * w;
      m.set(d, cur);
    }
    const trend = [...buckets.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([b, m]) => ({ bucket: b, ...Object.fromEntries(top.map((d) => [d, m.get(d) ? m.get(d)!.v / m.get(d)!.w : null])) }));
    return { table, trend, top };
  }, [s.state, s.customerId, s.range, campaignIds, groupIds, metrics, s.params]);
  const stale = useStaleValue(live, "google.auctionInsights.table", s.customerId);
  useOnRefresh(stale.refresh);
  const data = stale.value;

  const cols: ColumnDef<AuctionInsightRow>[] = [
    { id: "domain", header: "Display URL domain", width: "min-w-56", sortValue: (r) => (r.isYou ? "" : r.domain), render: (r) => <span className={r.isYou ? "font-medium" : ""}>{r.domain}</span>, csv: (r) => r.domain },
    ...metrics.map((m) => ({
      id: m.key,
      header: m.label,
      align: "right" as const,
      sortValue: (r: AuctionInsightRow) => r.metrics[m.key] ?? null,
      csv: (r: AuctionInsightRow) => cell(r, m.key),
      render: (r: AuctionInsightRow) => <span className="tabular-nums">{cell(r, m.key)}</span>,
    })),
  ];
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" } | null>(null);
  const scopeLabel = s.adGroupId ? g.adGroups[s.adGroupId]?.name : s.campaignId ? g.campaigns[s.campaignId]?.name : "All campaigns";

  return (
    <>
      <PageHeader scope={s} title="Auction insights" />
      {hasShopping && hasSearch && (
        <UnderlineTabs className="mx-4 mb-3 sm:mx-6" value={kind} onChange={setKind} tabs={[{ id: "search", label: "Search" }, { id: "shopping", label: "Shopping" }]} />
      )}
      <div className="space-y-2 px-4 pb-3 sm:px-6">
        <CoachTip title="Auction insights" learnMore="https://support.google.com/google-ads/answer/2579754">
          Impression share is how often you showed out of the auctions you were eligible for. Overlap rate is how often a competitor showed when you did; Outranking share is how often you ranked higher or showed when they didn&apos;t. These come from auctions you participated in, so they can&apos;t tell you about searches you didn&apos;t bid on.
        </CoachTip>
        <div className="flex items-center justify-between text-xs text-(--g-text-2)">
          <span>
            {scopeLabel} · {kind === "search" ? "Search" : "Shopping"} campaigns
          </span>
          <DataFreshness delayed={1} range={s.range} today={s.today} stale={stale.stale} onRefresh={stale.refresh} />
        </div>
      </div>
      {data.table.length === 0 ? (
        <div className="px-4 sm:px-6">
          <Notice>There isn&apos;t enough data to show auction insights for this date range. Auction insights need your ads to have entered enough auctions; try a longer date range.</Notice>
        </div>
      ) : (
        <div className="mx-4 mb-6 rounded-lg border border-(--g-border) bg-(--g-surface) sm:mx-6">
          {data.trend.length > 1 && (
            <div className="h-56 border-b border-(--g-border) p-4" role="img" aria-label="Impression share over time">
              <p className="mb-2 text-xs font-medium text-(--g-text-2)">Impression share</p>
              <ResponsiveContainer width="100%" height="85%">
                <LineChart data={data.trend}>
                  <CartesianGrid vertical={false} stroke="var(--g-border)" />
                  <XAxis dataKey="bucket" tickFormatter={(b: string) => fmtShortDate(b.length === 7 ? b + "-01" : b)} tick={{ fill: "var(--g-text-2)", fontSize: 11 }} tickLine={false} minTickGap={24} />
                  <YAxis tickFormatter={(v: number) => `${Math.round(v * 100)}%`} tick={{ fill: "var(--g-text-2)", fontSize: 11 }} axisLine={false} tickLine={false} width={40} domain={[0, 1]} />
                  <Tooltip formatter={(v) => (typeof v === "number" ? fmtPct(v) : "—")} contentStyle={{ background: "var(--g-surface)", border: "1px solid var(--g-border)", borderRadius: 8, fontSize: 12 }} />
                  {data.top.map((d, i) => (
                    <Line key={d} dataKey={d} stroke={CHART_COLORS[i]} dot={false} strokeWidth={d === "You" ? 2.5 : 1.5} isAnimationActive={false} connectNulls />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <DataTable rows={data.table} columns={cols} rowKey={(r) => r.domain} sort={sort} onSort={setSort} rowClassName={(r) => (r.isYou ? "!bg-(--g-primary-soft)/40" : undefined)} />
        </div>
      )}
    </>
  );
}

function cell(r: AuctionInsightRow, key: string): string {
  const v = r.metrics[key];
  if (v == null) return "—";
  // Google shows "< 10%" for low impression share and blanks the self row's overlap/position-above/outranking.
  if (r.isYou && (key === "overlap_rate" || key === "position_above_rate" || key === "outranking_share")) return "—";
  if (key === "impression_share" && v < 0.1) return "< 10%";
  return fmtPct(v);
}
