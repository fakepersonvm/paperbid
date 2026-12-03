"use client";
// Account overview: performance summary with trend + previous period, delivery status counts,
// learning status, opportunity score, spending limit and billing, top campaigns, issues.
// OWNER: meta ui-manage. Prefers the delivery team's `meta.account.overview` for opportunity
// score / recommendations when present; everything else is computed from state.
// Source (verified 2026-11): "About account overview in Ads Manager"
// https://www.facebook.com/business/help/1133357283934340

import Link from "next/link";
import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useSimState } from "@/lib/sim/provider";
import { metaHref, useMetaAccountId } from "@/lib/meta/manage/account";
import { adSetDeliveryStatus, adDeliveryStatus, campaignDeliveryStatus, formatMoney, metaSpec } from "@/lib/meta/manage/engine";
import { aggregate, dailySeries, metricColumn, pctChange, presetRange, previousPeriod, total } from "@/lib/meta/manage/insights";
import { fmtMetric, fmtPctChange, fmtRangeLabel } from "@/lib/meta/manage/format";
import { isPrepaidAccount } from "@/lib/meta/billing";
import { cn } from "@/components/ui/cn";
import { MStatusDot } from "./ui";
import { CoachTip } from "./coaching";

const METRICS = [
  { id: "spend", label: "Amount spent", format: "money" as const },
  { id: "results", label: "Results", format: "int" as const },
  { id: "reach", label: "Reach", format: "int" as const },
  { id: "impressions", label: "Impressions", format: "int" as const },
  { id: "link_clicks", label: "Link clicks", format: "int" as const },
  { id: "cpm", label: "CPM", format: "money" as const },
];

function Card({ title, children, action, className }: { title: string; children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border border-(--m-rule) bg-(--m-card) p-4", className)}>
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-[15px] font-bold">{title}</h2>
        <div className="ml-auto">{action}</div>
      </div>
      {children}
    </section>
  );
}

export function AccountOverview() {
  const state = useSimState()!;
  const accountId = useMetaAccountId()!;
  const [preset, setPreset] = useState("last_7d");
  const [metric, setMetric] = useState("spend");
  const range = presetRange(preset, state.now, state.startedAt);
  const prev = previousPeriod(range);
  const acct = state.accounts[accountId]!;
  const settings = state.meta.accounts[accountId];

  const summary = useMemo(() => {
    const cur = total(aggregate(state, { accountId, level: "account", range }));
    const before = total(aggregate(state, { accountId, level: "account", range: prev }));
    const series = dailySeries(state, { accountId, level: "account", range, columns: METRICS.map((m) => m.id) });
    return { cur, before, series };
  }, [state, accountId, range.since, range.until]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const c = Object.values(state.meta.campaigns).filter((x) => x.accountId === accountId && x.status !== "DELETED");
    const s = Object.values(state.meta.adSets).filter((x) => x.accountId === accountId && x.status !== "DELETED" && x.publishedAt);
    const a = Object.values(state.meta.ads).filter((x) => x.accountId === accountId && x.status !== "DELETED" && x.publishedAt);
    const tally = (list: string[]) => list.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());
    return {
      campaigns: tally(c.map((x) => campaignDeliveryStatus(state, x).status)),
      learning: tally(s.map((x) => adSetDeliveryStatus(state, x).status)),
      ads: tally(a.map((x) => adDeliveryStatus(state, x).status)),
      totalCampaigns: c.length,
    };
  }, [state, accountId]);

  const top = useMemo(() => {
    const aggs = aggregate(state, { accountId, level: "campaign", range });
    return aggs
      .map((a) => ({ a, c: state.meta.campaigns[a.id] }))
      .filter((x) => x.c)
      .sort((x, y) => (y.a.metrics.spend ?? 0) - (x.a.metrics.spend ?? 0))
      .slice(0, 5);
  }, [state, accountId, range.since, range.until]); // eslint-disable-line react-hooks/exhaustive-deps

  const recs = Object.values(state.meta.recommendations).filter((r) => r.accountId === accountId && r.status === "active");
  const score = settings?.opportunityScore.score ?? 0;
  const issues = [
    ...Object.values(state.meta.campaigns),
    ...Object.values(state.meta.adSets),
    ...Object.values(state.meta.ads),
  ]
    .filter((e) => e.accountId === accountId && e.status !== "DELETED")
    .flatMap((e) => e.issues.map((i) => ({ i, name: e.name })))
    .slice(0, 6);
  const m = METRICS.find((x) => x.id === metric)!;
  const limit = settings?.spendingLimit ?? null;
  const spentSince = acct.amountSpent - (settings?.spendingLimitBaseline ?? 0);

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-4 px-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[20px] font-bold">Account overview</h1>
        <select value={preset} onChange={(e) => setPreset(e.target.value)} aria-label="Date range" className="m-focus ml-auto h-8 rounded-md border border-(--m-rule) bg-(--m-card) px-2 text-[13px] font-semibold">
          {metaSpec.DATE_PRESETS.filter((p) => p.id !== "maximum").map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <span className="text-[12px] text-(--m-ink-3)">{fmtRangeLabel(range.since, range.until)} compared to {fmtRangeLabel(prev.since, prev.until)}</span>
      </div>
      <CoachTip id="overview" title="Start with the trend, then drill in">
        Account overview is a quick health check. If spend or results moved, open Campaigns, compare to the previous period and break down by placement or age to see where it changed.
      </CoachTip>

      <Card title="Performance">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {METRICS.map((x) => {
            const v = metricColumn(x.id, summary.cur);
            const p = metricColumn(x.id, summary.before);
            const ch = pctChange(v, p);
            return (
              <button
                key={x.id}
                type="button"
                onClick={() => setMetric(x.id)}
                className={cn("m-focus rounded-lg border p-3 text-left", metric === x.id ? "border-(--m-blue) bg-(--m-blue-soft)" : "border-(--m-rule) hover:bg-(--m-hover)")}
              >
                <span className="block text-[12px] text-(--m-ink-2)">{x.id === "results" && summary.cur.resultLabels.length === 1 ? summary.cur.resultLabels[0] : x.label}</span>
                <span className="block text-[18px] font-bold">{x.id === "results" && summary.cur.resultLabels.length > 1 ? "Multiple" : fmtMetric(x.format, v)}</span>
                <span className={cn("text-[11px]", ch !== null && ch > 0 ? "text-(--m-green)" : ch !== null && ch < 0 ? "text-(--m-red)" : "text-(--m-ink-3)")}>{fmtPctChange(ch)}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={summary.series} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
              <CartesianGrid stroke="var(--m-rule-2)" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--m-ink-3)" }} tickLine={false} axisLine={false} tickFormatter={(d: string) => d.slice(5)} />
              <YAxis tick={{ fontSize: 11, fill: "var(--m-ink-3)" }} tickLine={false} axisLine={false} width={56} />
              <Tooltip formatter={(v) => fmtMetric(m.format, Number(v))} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
              <Area type="monotone" dataKey={metric} name={m.label} stroke="var(--m-blue)" fill="var(--m-blue-soft)" strokeWidth={2} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Opportunity score" action={<Link href={metaHref("/meta/adsmanager/opportunities", accountId)} className="text-[13px] font-semibold text-(--m-blue) hover:underline">See all</Link>}>
          <div className="flex items-center gap-4">
            <div className="relative grid size-20 place-items-center rounded-full" style={{ background: `conic-gradient(var(--m-blue) ${score * 3.6}deg, var(--m-rule-2) 0)` }}>
              <span className="grid size-16 place-items-center rounded-full bg-(--m-card) text-[20px] font-bold">{settings?.opportunityScore.updatedAt ? score : "—"}</span>
            </div>
            <p className="text-[13px] text-(--m-ink-2)">
              {recs.length ? `${recs.length} recommendation${recs.length === 1 ? "" : "s"} could raise your score by up to ${recs.reduce((n, r) => n + r.points, 0)} points.` : "No recommendations right now. Your score updates daily as your campaigns run."}
            </p>
          </div>
        </Card>
        <Card title="Campaign delivery">
          <ul className="space-y-1.5 text-[13px]">
            {counts.totalCampaigns === 0 && <li className="text-(--m-ink-3)">No campaigns yet.</li>}
            {[...counts.campaigns.entries()].map(([k, n]) => (
              <li key={k} className="flex items-center gap-2">
                <MStatusDot tone={metaSpec.DELIVERY_STATUS_INFO[k as keyof typeof metaSpec.DELIVERY_STATUS_INFO]?.tone ?? "gray"} />
                {metaSpec.DELIVERY_STATUS_INFO[k as keyof typeof metaSpec.DELIVERY_STATUS_INFO]?.label ?? k}
                <span className="ml-auto font-semibold">{n}</span>
              </li>
            ))}
          </ul>
          {(counts.learning.get("learning") || counts.learning.get("learning_limited")) && (
            <p className="mt-3 border-t border-(--m-rule-2) pt-2 text-[12px] text-(--m-ink-2)">
              Ad sets: {counts.learning.get("learning") ?? 0} learning, {counts.learning.get("learning_limited") ?? 0} learning limited
            </p>
          )}
          {(counts.ads.get("rejected") ?? 0) > 0 && (
            <p className="mt-1 text-[12px] text-(--m-red)">
              {counts.ads.get("rejected")} rejected ad{counts.ads.get("rejected") === 1 ? "" : "s"}. <Link href={metaHref("/meta/account_quality", accountId)} className="font-semibold underline">Review in Account quality</Link>
            </p>
          )}
        </Card>
        <Card title="Spending and billing" action={<Link href={metaHref("/meta/billing_hub/payment_activity", accountId)} className="text-[13px] font-semibold text-(--m-blue) hover:underline">Billing</Link>}>
          <dl className="space-y-1.5 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-(--m-ink-2)">Prepaid balance (paper money)</dt>
              <dd className="font-semibold">{formatMoney(acct.balance)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-(--m-ink-2)">Amount spent (lifetime)</dt>
              <dd className="font-semibold">{formatMoney(acct.amountSpent)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-(--m-ink-2)">Account spending limit</dt>
              <dd className="font-semibold">{limit === null ? "None" : formatMoney(limit)}</dd>
            </div>
            {limit !== null && (
              <div className="pt-1">
                <div className="h-1.5 overflow-hidden rounded-full bg-(--m-rule-2)">
                  <div className={cn("h-full", spentSince / limit > 0.9 ? "bg-(--m-red)" : "bg-(--m-blue)")} style={{ width: `${Math.min(100, (spentSince / limit) * 100)}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-(--m-ink-3)">{formatMoney(Math.max(0, spentSince))} spent since the limit was set or reset</p>
              </div>
            )}
            {settings &&
              (isPrepaidAccount(settings) ? (
                <div className="flex justify-between">
                  <dt className="text-(--m-ink-2)">Payment method</dt>
                  <dd>Prepaid funds</dd>
                </div>
              ) : (
                <div className="flex justify-between">
                  <dt className="text-(--m-ink-2)">Next bill (threshold)</dt>
                  <dd>
                    {formatMoney(settings.billing.unbilledSpend)} of {formatMoney(settings.billing.threshold)}
                  </dd>
                </div>
              ))}
          </dl>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Top campaigns by amount spent" action={<Link href={metaHref("/meta/adsmanager/manage/campaigns", accountId)} className="text-[13px] font-semibold text-(--m-blue) hover:underline">Go to campaigns</Link>}>
          {top.length === 0 ? (
            <p className="text-[13px] text-(--m-ink-3)">No delivery in this date range.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-(--m-ink-3)">
                  <th className="pb-1 font-semibold">Campaign</th>
                  <th className="pb-1 text-right font-semibold">Results</th>
                  <th className="pb-1 text-right font-semibold">Cost per result</th>
                  <th className="pb-1 text-right font-semibold">Amount spent</th>
                </tr>
              </thead>
              <tbody>
                {top.map(({ a, c }) => (
                  <tr key={a.id} className="border-t border-(--m-rule-2)">
                    <td className="py-1.5">
                      <Link href={metaHref("/meta/adsmanager/manage/adsets", accountId, { selected_campaign_ids: a.id })} className="font-semibold text-(--m-blue) hover:underline">
                        {c!.name}
                      </Link>
                    </td>
                    <td className="py-1.5 text-right">{a.resultLabels.length > 1 ? "Multiple" : fmtMetric("int", metricColumn("results", a))}</td>
                    <td className="py-1.5 text-right">{fmtMetric("money", metricColumn("cost_per_result", a))}</td>
                    <td className="py-1.5 text-right">{fmtMetric("money", metricColumn("spend", a))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Issues">
          {issues.length === 0 ? (
            <p className="text-[13px] text-(--m-ink-3)">No issues found. Issues like rejected ads, learning limited ad sets or payment problems show up here.</p>
          ) : (
            <ul className="space-y-2 text-[13px]">
              {issues.map(({ i, name }, k) => (
                <li key={k} className="flex gap-2">
                  <MStatusDot tone={i.severity === "error" ? "red" : i.severity === "warning" ? "yellow" : "blue"} className="mt-1.5" />
                  <span>
                    <span className="font-semibold">{i.title}</span> <span className="text-(--m-ink-3)">· {name}</span>
                    <span className="block text-[12px] text-(--m-ink-2)">{i.message}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
