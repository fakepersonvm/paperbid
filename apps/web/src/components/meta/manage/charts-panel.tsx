"use client";
// "View charts" panel: Performance (results, reach, amount spent, cost per result by day),
// Demographics (age and gender) and Placement, for the selected rows or the whole account.
// OWNER: meta ui-manage.

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SimState } from "@paperbid/engine";
import { aggregate, dailySeries, metricColumn, total, type DateRange } from "@/lib/meta/manage/insights";
import { fmtMetric } from "@/lib/meta/manage/format";
import { MTabs } from "./ui";

type Lvl = "campaign" | "adset" | "ad";

const AXIS = { fontSize: 11, fill: "var(--m-ink-3)" };
const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function ChartCard({ title, value, children }: { title: string; value: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-(--m-rule) p-3">
      <div className="flex items-baseline justify-between">
        <h4 className="text-[13px] font-semibold">{title}</h4>
        <span className="text-[15px] font-bold">{value}</span>
      </div>
      <div className="mt-2 h-32">{children}</div>
    </div>
  );
}

export function ChartsPanel({ state, accountId, level, ids, range, title, onClose }: { state: SimState; accountId: string; level: Lvl | "account"; ids?: string[]; range: DateRange; title: string; onClose: () => void }) {
  const [tab, setTab] = useState<"performance" | "demographics" | "placement">("performance");
  const series = useMemo(() => dailySeries(state, { accountId, level, ids, range, columns: ["results", "reach", "spend", "cost_per_result", "impressions", "link_clicks"] }), [state, accountId, level, ids, range]);
  const totals = useMemo(() => total(aggregate(state, { accountId, level, ids, range })), [state, accountId, level, ids, range]);
  const demo = useMemo(() => {
    const rows = aggregate(state, { accountId, level, ids, range, breakdown: "age_gender" });
    const byAge = new Map<string, { age: string; Women: number; Men: number; Unknown: number }>();
    for (const r of rows) {
      const [age, gender] = (r.bucket ?? "").split(" · ");
      const e = byAge.get(age!) ?? { age: age!, Women: 0, Men: 0, Unknown: 0 };
      const v = metricColumn("results", r) ?? metricColumn("impressions", r) ?? 0;
      if (gender === "female") e.Women += v;
      else if (gender === "male") e.Men += v;
      else e.Unknown += v;
      byAge.set(age!, e);
    }
    return [...byAge.values()].sort((a, b) => a.age.localeCompare(b.age));
  }, [state, accountId, level, ids, range]);
  const placement = useMemo(
    () =>
      Array.from(
        aggregate(state, { accountId, level, ids, range, breakdown: "publisher_platform" }).reduce((m, r) => m.set(r.bucket!, (m.get(r.bucket!) ?? 0) + (r.metrics.spend ?? 0)), new Map<string, number>()),
        ([platform, spend]) => ({ platform: platform.replace(/_/g, " "), spend: Math.round(spend * 100) / 100 }),
      ),
    [state, accountId, level, ids, range],
  );
  const resultLabel = totals.resultLabels.length === 1 ? totals.resultLabels[0]! : totals.resultLabels.length > 1 ? "Multiple conversions" : "Results";
  const line = (key: string, money = false) => (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={series} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
        <CartesianGrid stroke="var(--m-rule-2)" vertical={false} />
        <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => (money ? `$${v}` : String(v))} />
        <Tooltip formatter={(v) => (money ? fmtMetric("money", Number(v)) : fmtMetric("int", Number(v)))} labelFormatter={(l) => shortDate(String(l))} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
        <Line type="monotone" dataKey={key} stroke="var(--m-blue)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
  return (
    <aside aria-label="Charts" className="flex w-full flex-col rounded-lg border border-(--m-rule) bg-(--m-card) xl:w-[380px] xl:shrink-0">
      <div className="flex items-center gap-2 px-3 pt-2">
        <h3 className="min-w-0 flex-1 truncate text-[14px] font-bold">{title}</h3>
        <button type="button" aria-label="Close charts" onClick={onClose} className="m-focus rounded p-1 text-(--m-ink-3) hover:bg-(--m-hover)">
          <X className="size-4" />
        </button>
      </div>
      <MTabs
        className="px-2"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "performance", label: "Performance" },
          { id: "demographics", label: "Demographics" },
          { id: "placement", label: "Placement" },
        ]}
      />
      <div className="space-y-3 p-3">
        {tab === "performance" && (
          <>
            <ChartCard title={resultLabel} value={fmtMetric("int", metricColumn("results", totals))}>
              {line("results")}
            </ChartCard>
            <ChartCard title="Reach" value={fmtMetric("int", metricColumn("reach", totals))}>
              {line("reach")}
            </ChartCard>
            <ChartCard title="Amount spent" value={fmtMetric("money", metricColumn("spend", totals))}>
              {line("spend", true)}
            </ChartCard>
            <ChartCard title="Cost per result" value={fmtMetric("money", metricColumn("cost_per_result", totals))}>
              {line("cost_per_result", true)}
            </ChartCard>
          </>
        )}
        {tab === "demographics" && (
          <div className="h-64">
            {demo.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-(--m-ink-3)">No demographic data for this date range yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={demo} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
                  <CartesianGrid stroke="var(--m-rule-2)" vertical={false} />
                  <XAxis dataKey="age" tick={AXIS} tickLine={false} axisLine={false} />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} width={48} />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Women" fill="var(--m-blue)" isAnimationActive={false} />
                  <Bar dataKey="Men" fill="#5fb3a1" isAnimationActive={false} />
                  <Bar dataKey="Unknown" fill="var(--m-gray-dot)" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            )}
            <p className="mt-1 text-[11px] text-(--m-ink-3)">{totals.resultLabels.length ? resultLabel : "Impressions"} by age and gender</p>
          </div>
        )}
        {tab === "placement" && (
          <div className="h-64">
            {placement.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-(--m-ink-3)">No placement data for this date range yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={placement} layout="vertical" margin={{ top: 4, right: 12, bottom: 0, left: 24 }}>
                  <CartesianGrid stroke="var(--m-rule-2)" horizontal={false} />
                  <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => `$${v}`} />
                  <YAxis type="category" dataKey="platform" tick={AXIS} tickLine={false} axisLine={false} width={90} />
                  <Tooltip formatter={(v) => fmtMetric("money", Number(v))} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                  <Bar dataKey="spend" name="Amount spent" fill="var(--m-blue)" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            )}
            <p className="mt-1 text-[11px] text-(--m-ink-3)">Amount spent by platform</p>
          </div>
        )}
      </div>
    </aside>
  );
}
