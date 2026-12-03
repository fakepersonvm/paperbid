"use client";
// Overview (Campaigns > Overview): summary chart with metric chips, optimization score & top recommendations,
// campaigns, biggest changes, search terms, devices, day & hour, and keywords cards — the real Overview's card layout.
// OWNER: google ui-manage.

import { useMemo } from "react";
import Link from "next/link";
import { ArrowRight, TrendingDown, TrendingUp } from "lucide-react";
import type { Metrics } from "@paperbid/engine";
import { cn } from "@/components/ui/cn";
import { spec } from "@/components/google/shell/engine";
import { Card, CoachTip, GLinkButton, StatusDot, gFocus } from "@/components/google/shell/ui";
import { usePref } from "@/components/google/shell/prefs";
import { useStaleValue } from "@/components/glitch";
import { useOnRefresh } from "@/components/google/shell/refresh";
import { ManageFrame, scopedCampaigns, type ReadyScope } from "../frame";
import { PageHeader, DataFreshness } from "../page-header";
import { MetricChips, PerfChart, DEFAULT_CHART_METRICS } from "../perf-chart";
import { autoGranularity, comparePeriod, delayedRowCount, groupMetrics, metricValue, relativeChange, selectStats, sumMetrics, timeseries } from "../lib/report";
import { buildSearchTerms } from "../lib/search-terms";
import { campaignStatusInfo, keywordText } from "../lib/entities";
import { DASH, fmtInt, fmtMoney, fmtPct, formatChange } from "../lib/format";
import { ScoreRing, optimizationScoreOf, scopedRecommendations } from "./recommendations";

export function OverviewPage() {
  return <ManageFrame>{(s) => <OverviewView s={s} />}</ManageFrame>;
}

const DOW_LABEL = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function OverviewView({ s }: { s: ReadyScope }) {
  const g = s.state.google;
  const [metrics, setMetrics] = usePref<string[]>("chart:overview", DEFAULT_CHART_METRICS);
  const campaigns = useMemo(() => scopedCampaigns(s), [s]);
  const live = useMemo(() => {
    const campaignIds = s.campaignId ? new Set([s.campaignId]) : null;
    const groupIds = s.adGroupId ? new Set([s.adGroupId]) : null;
    const base = { customerId: s.customerId, campaignIds, groupIds };
    const prevRange = s.compareRange ?? comparePeriod(s.range, "PREVIOUS_PERIOD");
    const rows = selectStats(s.state, { ...base, range: s.range });
    const prevRows = selectStats(s.state, { ...base, range: prevRange });
    const gran = autoGranularity(s.range);
    const byCampaign = groupMetrics(rows, (r) => r.campaignId);
    const prevByCampaign = groupMetrics(prevRows, (r) => r.campaignId);
    const devices = groupMetrics(selectStats(s.state, { ...base, range: s.range, segmentKey: "device" }), (r) => r.segment?.device);
    const dow = groupMetrics(rows, (r) => String(new Date(r.date + "T00:00:00Z").getUTCDay()));
    const hours = groupMetrics(selectStats(s.state, { ...base, range: s.range, segmentKey: "hour" }), (r) => r.segment?.hour);
    const terms = buildSearchTerms(s.state, selectStats(s.state, { ...base, range: s.range, grain: "searchTerm" }));
    const keywords = groupMetrics(selectStats(s.state, { ...base, range: s.range, grain: "keyword" }), (r) => r.keys?.criterionId);
    return {
      total: sumMetrics(rows),
      prevTotal: s.compareRange ? sumMetrics(prevRows) : null,
      series: timeseries(rows, s.range, metrics, gran),
      prevSeries: s.compareRange ? timeseries(prevRows, s.compareRange, metrics, gran) : null,
      gran,
      byCampaign,
      prevByCampaign,
      devices,
      dow,
      hours,
      terms: terms.rows.slice(0, 8),
      keywords,
      delayed: delayedRowCount(s.state, s.customerId, s.range),
    };
  }, [s, metrics]);
  const stale = useStaleValue(live, "google.overview.summary", s.customerId);
  useOnRefresh(stale.refresh);
  const d = stale.value;

  const score = optimizationScoreOf(s);
  const recs = scopedRecommendations(s);
  const recTypes = [...new Map(recs.map((r) => [r.type, recs.filter((x) => x.type === r.type)])).entries()]
    .map(([type, rs]) => ({ type, uplift: rs.reduce((n, r) => n + r.scoreUplift, 0), n: rs.length }))
    .sort((a, b) => b.uplift - a.uplift)
    .slice(0, 3);

  const topCampaigns = campaigns
    .filter((c) => c.status !== "REMOVED")
    .map((c) => ({ c, m: d.byCampaign.get(c.id) ?? {} }))
    .sort((a, b) => (b.m.spend ?? 0) - (a.m.spend ?? 0) || a.c.name.localeCompare(b.c.name))
    .slice(0, 6);

  const changes = campaigns
    .map((c) => {
      const cur = d.byCampaign.get(c.id) ?? {};
      const prev = d.prevByCampaign.get(c.id) ?? {};
      const metric = (cur.conversions ?? 0) + (prev.conversions ?? 0) > 0 ? "conversions" : "clicks";
      const a = metricValue(metric, cur) ?? 0;
      const b = metricValue(metric, prev) ?? 0;
      return { c, metric, delta: a - b, rel: relativeChange(a, b), a, b };
    })
    .filter((x) => x.delta !== 0)
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
    .slice(0, 5);

  const deviceTotal = [...d.devices.values()].reduce((n, m) => n + (m.clicks ?? 0), 0);
  const dowMax = Math.max(1, ...[...d.dow.values()].map((m) => m.clicks ?? 0));
  const hasData = (d.total.impressions ?? 0) > 0;
  const gk = { DAY: "date:day", WEEK: "date:week", MONTH: "date:month" }[d.gran];
  const topKeywords = [...d.keywords.entries()]
    .filter(([id]) => g.adGroupCriteria[id])
    .sort((a, b) => (b[1].spend ?? 0) - (a[1].spend ?? 0))
    .slice(0, 6);

  return (
    <>
      <PageHeader scope={s} title="Overview" />
      <div className="space-y-4 px-4 pb-8 sm:px-6">
        {campaigns.length === 0 && (
          <CoachTip title="Welcome to Google Ads (simulated)">
            This is your account Overview. Create your first campaign with the Create button, then fast-forward the sim clock in the bar above to watch it deliver. Everything here uses paper money.
          </CoachTip>
        )}
        <section className="rounded-lg border border-(--g-border) bg-(--g-surface) p-4">
          <div className="mb-2 flex items-center justify-end">
            <DataFreshness delayed={d.delayed} range={s.range} today={s.today} stale={stale.stale} onRefresh={stale.refresh} />
          </div>
          <MetricChips metrics={metrics} onChange={setMetrics} total={d.total} prevTotal={d.prevTotal} />
          <div className="mt-3">{hasData ? <PerfChart series={d.series} prevSeries={d.prevSeries} metrics={metrics} granularityKey={gk} height={240} /> : <EmptyChart s={s} />}</div>
        </section>

        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
          <Card title="Recommendations" action={<CardLink href={s.href("/google/aw/recommendations")}>View all</CardLink>}>
            <div className="flex items-center gap-4">
              <ScoreRing value={score} size={84} />
              <div className="min-w-0 text-[13px]">
                <p className="font-medium">Optimization score</p>
                <p className="text-(--g-text-2)">{recs.length ? `${recs.length} recommendation${recs.length === 1 ? "" : "s"} available` : "No recommendations right now"}</p>
              </div>
            </div>
            <ul className="mt-3 space-y-2">
              {recTypes.map((r) => (
                <li key={r.type} className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="min-w-0 truncate">{spec.RECOMMENDATION_TYPES[r.type]?.title}</span>
                  <span className="shrink-0 tabular-nums text-(--g-primary)">+{r.uplift.toFixed(1)}%</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Campaigns" action={<CardLink href={s.href("/google/aw/campaigns")}>View all</CardLink>} className="xl:col-span-2">
            {topCampaigns.length === 0 ? (
              <EmptyCard>No campaigns yet.</EmptyCard>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-(--g-text-2)">
                    <th className="py-1 font-medium">Campaign</th>
                    <th className="py-1 text-right font-medium">Cost</th>
                    <th className="py-1 text-right font-medium">Clicks</th>
                    <th className="py-1 text-right font-medium">Conversions</th>
                    <th className="py-1 text-right font-medium">Cost / conv.</th>
                  </tr>
                </thead>
                <tbody>
                  {topCampaigns.map(({ c, m }) => {
                    const st = campaignStatusInfo(s.state, c);
                    return (
                      <tr key={c.id} className="border-t border-(--g-border)">
                        <td className="py-1.5 pr-2">
                          <span className="flex items-center gap-2">
                            <StatusDot tone={c.status === "ENABLED" ? st.tone : "grey"} hollow={c.status !== "ENABLED"} />
                            <Link href={s.href(c.type === "PERFORMANCE_MAX" ? "/google/aw/assetgroups" : "/google/aw/adgroups", { campaignId: c.id })} className={cn("truncate text-(--g-primary) hover:underline", gFocus)}>
                              {c.name}
                            </Link>
                          </span>
                          <span className="block pl-[18px] text-xs text-(--g-text-2)">
                            {spec.CAMPAIGN_TYPE_LABEL[c.type]} · {st.label}
                          </span>
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{fmtMoney(m.spend ?? 0)}</td>
                        <td className="py-1.5 text-right tabular-nums">{fmtInt(m.clicks ?? 0)}</td>
                        <td className="py-1.5 text-right tabular-nums">{(m.conversions ?? 0).toFixed(2)}</td>
                        <td className="py-1.5 text-right tabular-nums">{fmtMoney(metricValue("costPerConv", m))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Biggest changes" action={<span className="text-xs text-(--g-text-2)">vs previous period</span>}>
            {changes.length === 0 ? (
              <EmptyCard>No notable changes compared with the previous period.</EmptyCard>
            ) : (
              <ul className="space-y-2.5">
                {changes.map((x) => (
                  <li key={x.c.id} className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="min-w-0">
                      <span className="block truncate">{x.c.name}</span>
                      <span className="block text-xs text-(--g-text-2)">
                        {x.metric === "conversions" ? "Conversions" : "Clicks"}: {x.metric === "conversions" ? x.b.toFixed(1) : fmtInt(x.b)} → {x.metric === "conversions" ? x.a.toFixed(1) : fmtInt(x.a)}
                      </span>
                    </span>
                    <span className={cn("flex shrink-0 items-center gap-1 tabular-nums", x.delta > 0 ? "text-(--g-green)" : "text-(--g-red)")}>
                      {x.delta > 0 ? <TrendingUp className="size-4" aria-hidden="true" /> : <TrendingDown className="size-4" aria-hidden="true" />}
                      {x.rel === null ? "New" : formatChange(x.rel)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Search terms" action={<CardLink href={s.href("/google/aw/searchterms")}>View all</CardLink>}>
            {d.terms.length === 0 ? (
              <EmptyCard>Search terms appear after your ads get impressions on Google Search.</EmptyCard>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-(--g-text-2)">
                    <th className="py-1 font-medium">Search term</th>
                    <th className="py-1 text-right font-medium">Clicks</th>
                    <th className="py-1 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {d.terms.map((t) => (
                    <tr key={t.key} className="border-t border-(--g-border)">
                      <td className="max-w-0 truncate py-1.5 pr-2">{t.searchTerm}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtInt(t.metrics.clicks ?? 0)}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtMoney(t.metrics.spend ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Devices" action={<CardLink href={s.href("/google/aw/devices")}>View all</CardLink>}>
            {deviceTotal === 0 ? (
              <EmptyCard>No device data yet.</EmptyCard>
            ) : (
              <ul className="space-y-2.5">
                {spec.DEVICES.filter((x) => d.devices.has(x.id)).map((dev) => {
                  const m = d.devices.get(dev.id) as Metrics;
                  const share = (m.clicks ?? 0) / deviceTotal;
                  return (
                    <li key={dev.id} className="text-[13px]">
                      <span className="flex justify-between">
                        <span>{dev.label}</span>
                        <span className="tabular-nums text-(--g-text-2)">
                          {fmtPct(share)} of clicks · {fmtMoney(m.spend ?? 0)}
                        </span>
                      </span>
                      <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded-full bg-(--g-surface-3)">
                        <span className="block h-full rounded-full bg-(--g-primary)" style={{ width: `${share * 100}%` }} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title="Day & hour" action={<CardLink href={s.href("/google/aw/adschedule")}>View all</CardLink>}>
            {!hasData ? (
              <EmptyCard>No data yet.</EmptyCard>
            ) : (
              <>
                <div className="flex h-28 items-end gap-2" role="img" aria-label="Clicks by day of the week">
                  {[1, 2, 3, 4, 5, 6, 0].map((i) => {
                    const v = d.dow.get(String(i))?.clicks ?? 0;
                    return (
                      <div key={i} className="flex flex-1 flex-col items-center gap-1">
                        <span className="w-full rounded-t bg-(--g-chart-1)" style={{ height: `${Math.max(2, (v / dowMax) * 88)}px` }} title={`${DOW_LABEL[i]}: ${fmtInt(v)} clicks`} />
                        <span className="text-[11px] text-(--g-text-2)">{DOW_LABEL[i]}</span>
                      </div>
                    );
                  })}
                </div>
                {d.hours.size > 0 && (
                  <p className="mt-2 text-xs text-(--g-text-2)">
                    Busiest hour:{" "}
                    {(() => {
                      const best = [...d.hours.entries()].sort((a, b) => (b[1].clicks ?? 0) - (a[1].clicks ?? 0))[0];
                      return best ? `${String(best[0]).padStart(2, "0")}:00 (${fmtInt(best[1].clicks ?? 0)} clicks)` : DASH;
                    })()}
                  </p>
                )}
              </>
            )}
          </Card>

          <Card title="Keywords" action={<CardLink href={s.href("/google/aw/keywords")}>View all</CardLink>}>
            {topKeywords.length === 0 ? (
              <EmptyCard>No keyword data yet.</EmptyCard>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-(--g-text-2)">
                    <th className="py-1 font-medium">Keyword</th>
                    <th className="py-1 text-right font-medium">Cost</th>
                    <th className="py-1 text-right font-medium">Conv.</th>
                  </tr>
                </thead>
                <tbody>
                  {topKeywords.map(([id, m]) => (
                    <tr key={id} className="border-t border-(--g-border)">
                      <td className="max-w-0 truncate py-1.5 pr-2">{keywordText(g.adGroupCriteria[id]!)}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtMoney(m.spend ?? 0)}</td>
                      <td className="py-1.5 text-right tabular-nums">{(m.conversions ?? 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-1 rounded text-[13px] font-medium text-(--g-primary) hover:underline", gFocus)}>
      {children}
      <ArrowRight className="size-3.5" aria-hidden="true" />
    </Link>
  );
}

function EmptyCard({ children }: { children: React.ReactNode }) {
  return <p className="py-4 text-center text-[13px] text-(--g-text-2)">{children}</p>;
}

function EmptyChart({ s }: { s: ReadyScope }) {
  const live = Object.values(s.state.google.campaigns).some((c) => c.customerId === s.customerId && c.status === "ENABLED" && !c.isDraft);
  const reviewing = Object.values(s.state.google.ads).some((a) => a.customerId === s.customerId && a.status === "ENABLED" && a.policy.reviewStatus === "REVIEW_IN_PROGRESS");
  return (
    <div className="flex h-52 flex-col items-center justify-center gap-2 rounded border border-dashed border-(--g-border) text-center text-[13px] text-(--g-text-2)">
      {live ? (
        <>
          <p>{reviewing ? "Your ads are under review. Most reviews finish within one business day." : "No impressions in this date range yet."}</p>
          <p className="text-xs">Fast-forward the sim clock to let your campaigns run. Stats show up about 3 hours after they happen.</p>
        </>
      ) : (
        <>
          <p>No performance data yet.</p>
          <GLinkButton href={s.href("/google/aw/campaigns/new")} variant="primary">
            Create a campaign
          </GLinkButton>
        </>
      )}
    </div>
  );
}
