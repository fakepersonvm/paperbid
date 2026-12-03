"use client";
// Insights (Insights and reports > Insights): performance shifts with drivers (clicks vs CPC vs conversion rate),
// search term insights (search categories), demand forecasts from the brand's market calendar, and notable changes.
// Source: https://support.google.com/google-ads/answer/9947584 (Insights page, verified 2026-11). OWNER: google ui-manage.

import { useMemo } from "react";
import Link from "next/link";
import { CalendarDays, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { upcomingEvents } from "@/components/google/shell/engine";
import { Card, CoachTip, Notice, gFocus } from "@/components/google/shell/ui";
import { ManageFrame, scopedCampaigns, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { comparePeriod, groupMetrics, metricValue, relativeChange, selectStats } from "../lib/report";
import { buildSearchTerms } from "../lib/search-terms";
import { fmtInt, fmtMoney, fmtShortDate, formatChange } from "../lib/format";
import { toZonedDate } from "@/lib/sim/display-zone.ts";

export function InsightsPage() {
  return <ManageFrame>{(s) => <InsightsView s={s} />}</ManageFrame>;
}

function InsightsView({ s }: { s: ReadyScope }) {
  const g = s.state.google;
  const campaigns = useMemo(() => scopedCampaigns(s, (c) => c.status !== "REMOVED"), [s]);
  const prevRange = useMemo(() => s.compareRange ?? comparePeriod(s.range, "PREVIOUS_PERIOD"), [s.compareRange, s.range]);
  const data = useMemo(() => {
    const campaignIds = s.campaignId ? new Set([s.campaignId]) : null;
    const cur = groupMetrics(selectStats(s.state, { customerId: s.customerId, range: s.range, campaignIds }), (r) => r.campaignId);
    const prev = groupMetrics(selectStats(s.state, { customerId: s.customerId, range: prevRange, campaignIds }), (r) => r.campaignId);
    const terms = buildSearchTerms(s.state, selectStats(s.state, { customerId: s.customerId, range: s.range, grain: "searchTerm", campaignIds }), 1).rows;
    const prevTerms = buildSearchTerms(s.state, selectStats(s.state, { customerId: s.customerId, range: prevRange, grain: "searchTerm", campaignIds }), 1).rows;
    return { cur, prev, terms, prevTerms };
  }, [s.state, s.customerId, s.range, prevRange, s.campaignId]);

  const shifts = campaigns
    .map((c) => {
      const a = data.cur.get(c.id) ?? {};
      const b = data.prev.get(c.id) ?? {};
      const useConv = (a.conversions ?? 0) + (b.conversions ?? 0) >= 3;
      const metric = useConv ? "conversions" : "clicks";
      const rel = relativeChange(metricValue(metric, a), metricValue(metric, b));
      if (rel === null || Math.abs(rel) < 0.1) return null;
      // Drivers: clicks = impressions × CTR; conversions = clicks × conv. rate; cost = clicks × CPC.
      const drivers = [
        { label: "Impressions", rel: relativeChange(a.impressions ?? 0, b.impressions ?? 0) },
        { label: "CTR", rel: relativeChange(metricValue("ctr", a), metricValue("ctr", b)) },
        ...(useConv ? [{ label: "Conv. rate", rel: relativeChange(metricValue("convRate", a), metricValue("convRate", b)) }] : []),
        { label: "Avg. CPC", rel: relativeChange(metricValue("avgCpc", a), metricValue("avgCpc", b)) },
      ].filter((d) => d.rel !== null && Math.abs(d.rel) >= 0.05);
      const changes = g.changeHistory.filter((e) => e.campaignId === c.id && toZonedDate(e.at) >= prevRange.from && toZonedDate(e.at) <= s.range.to).length;
      return { c, metric, rel, a: metricValue(metric, a) ?? 0, b: metricValue(metric, b) ?? 0, drivers, changes, learning: c.serving.bidStrategy.status.startsWith("LEARNING"), limited: c.serving.limitedByBudget };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort((x, y) => Math.abs(y.rel) - Math.abs(x.rel))
    .slice(0, 6);

  // Search categories: group terms by the keyword (or AI Max) that matched them.
  const categories = useMemo(() => {
    const cat = (r: (typeof data.terms)[number]) => {
      const k = g.adGroupCriteria[r.criterionId];
      return k?.target.kind === "KEYWORD" ? k.target.text : r.source.startsWith("AI_MAX") ? "AI Max matches" : r.source === "PMAX" ? "Performance Max" : r.searchTerm.split(" ").slice(0, 2).join(" ");
    };
    const now = new Map<string, { impressions: number; clicks: number; conversions: number; terms: number }>();
    for (const r of data.terms) {
      const k = cat(r);
      const v = now.get(k) ?? { impressions: 0, clicks: 0, conversions: 0, terms: 0 };
      v.impressions += r.metrics.impressions ?? 0;
      v.clicks += r.metrics.clicks ?? 0;
      v.conversions += r.metrics.conversions ?? 0;
      v.terms++;
      now.set(k, v);
    }
    const before = new Map<string, number>();
    for (const r of data.prevTerms) before.set(cat(r), (before.get(cat(r)) ?? 0) + (r.metrics.impressions ?? 0));
    return [...now.entries()]
      .map(([k, v]) => ({ k, ...v, change: relativeChange(v.impressions, before.get(k) ?? 0) }))
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 8);
  }, [data, g.adGroupCriteria]);

  const brand = s.account ? s.state.brands[s.account.brandId] : undefined;
  const events = useMemo(() => {
    if (!brand) return [];
    try {
      return upcomingEvents(brand, s.today, 90).slice(0, 5);
    } catch {
      return [];
    }
  }, [brand, s.today]);
  const total = [...data.cur.values()].reduce((m, x) => ({ impressions: (m.impressions ?? 0) + (x.impressions ?? 0), spend: (m.spend ?? 0) + (x.spend ?? 0) }), {} as Record<string, number>);

  return (
    <>
      <PageHeader scope={s} title="Insights" />
      <div className="space-y-4 px-4 pb-8 sm:px-6">
        <CoachTip title="Insights">
          Insights explain what changed and why. Compare a shift with its drivers: if clicks fell but impressions held, look at CTR and your ads; if impressions fell, check budget, bids, Ad Rank and seasonality.
        </CoachTip>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Performance shifts" action={<span className="text-xs text-(--g-text-2)">vs {fmtShortDate(prevRange.from)} – {fmtShortDate(prevRange.to)}</span>} className="lg:col-span-2">
            {shifts.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-(--g-text-2)">{(total.impressions ?? 0) > 0 ? "No significant performance shifts in this period." : "Insights appear after your campaigns have run for a while."}</p>
            ) : (
              <ul className="divide-y divide-(--g-border)">
                {shifts.map((x) => (
                  <li key={x.c.id} className="flex flex-wrap items-start gap-4 py-3">
                    <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full", x.rel > 0 ? "bg-(--g-green-soft) text-(--g-green)" : "bg-(--g-red-soft) text-(--g-red)")}>
                      {x.rel > 0 ? <TrendingUp className="size-4" aria-hidden="true" /> : <TrendingDown className="size-4" aria-hidden="true" />}
                    </span>
                    <div className="min-w-0 flex-1 text-[13px]">
                      <p className="font-medium">
                        {x.metric === "conversions" ? "Conversions" : "Clicks"} {x.rel > 0 ? "increased" : "decreased"} {formatChange(x.rel).replace(/^[+-]/, "")} in{" "}
                        <Link className={cn("rounded text-(--g-primary) hover:underline", gFocus)} href={s.href("/google/aw/campaigns", { campaignId: x.c.id })}>
                          {x.c.name}
                        </Link>
                      </p>
                      <p className="text-(--g-text-2)">
                        {x.metric === "conversions" ? x.b.toFixed(1) : fmtInt(x.b)} → {x.metric === "conversions" ? x.a.toFixed(1) : fmtInt(x.a)}
                      </p>
                      {x.drivers.length > 0 && (
                        <p className="mt-1">
                          <span className="text-(--g-text-2)">Driven by: </span>
                          {x.drivers.map((d) => `${d.label} ${formatChange(d.rel)}`).join(" · ")}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-(--g-text-2)">
                        {[x.learning && "Bid strategy is learning", x.limited && "Limited by budget", x.changes > 0 && `${x.changes} change${x.changes === 1 ? "" : "s"} made in this period`].filter(Boolean).join(" · ")}
                        {x.changes > 0 && (
                          <>
                            {" "}
                            <Link className="text-(--g-primary) hover:underline" href={s.href("/google/aw/changehistory", { campaignId: x.c.id })}>
                              View change history
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Search terms insights" action={<Link className="text-[13px] font-medium text-(--g-primary) hover:underline" href={s.href("/google/aw/searchterms")}>Search terms</Link>}>
            {categories.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-(--g-text-2)">Search categories appear once your Search or Performance Max ads have impressions.</p>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-(--g-text-2)">
                    <th className="py-1 font-medium">Search category</th>
                    <th className="py-1 text-right font-medium">Impr.</th>
                    <th className="py-1 text-right font-medium">Change</th>
                    <th className="py-1 text-right font-medium">Conv.</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((c) => (
                    <tr key={c.k} className="border-t border-(--g-border)">
                      <td className="py-1.5 pr-2">
                        {c.k}
                        <span className="block text-xs text-(--g-text-2)">{c.terms} search term{c.terms === 1 ? "" : "s"}</span>
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{fmtInt(c.impressions)}</td>
                      <td className={cn("py-1.5 text-right tabular-nums", c.change == null ? "text-(--g-text-2)" : c.change > 0 ? "text-(--g-green)" : "text-(--g-red)")}>{c.change == null ? "New" : formatChange(c.change)}</td>
                      <td className="py-1.5 text-right tabular-nums">{c.conversions.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Demand forecasts">
            {events.length === 0 ? (
              <Notice>No forecasted demand changes in the next 90 days.</Notice>
            ) : (
              <ul className="space-y-3">
                {events.map((e) => (
                  <li key={e.date + e.name} className="flex gap-3 text-[13px]">
                    <CalendarDays className="mt-0.5 size-4 shrink-0 text-(--g-primary)" aria-hidden="true" />
                    <span>
                      <span className="block font-medium">
                        {e.name} · {fmtShortDate(e.date)}
                      </span>
                      <span className="block text-(--g-text-2)">
                        Search interest is forecast to be {formatChange(e.demandIndex - 1).replace(/^\+/, "+")} vs a typical day; costs per click {e.costIndex >= 1 ? "rise" : "fall"} {formatChange(e.costIndex - 1).replace(/^[+-]/, "")}. Check budgets ahead of time{brand ? ` for ${brand.name}` : ""}.
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-(--g-text-2)">Forecasts use your business&apos;s seasonal search trends. Spend in the selected period: {fmtMoney(total.spend ?? 0)}.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
