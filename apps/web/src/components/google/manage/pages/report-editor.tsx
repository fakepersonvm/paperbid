"use client";
// Report editor (Insights and reports > Report editor): build a custom report by choosing rows (dimensions) and
// columns (metrics), shown as a table, line chart or bar chart, and download it. A compact version of Google's
// drag-and-drop editor. OWNER: google ui-manage.

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { X } from "lucide-react";
import type { StatRow } from "@paperbid/engine";
import { cn } from "@/components/ui/cn";
import { spec } from "@/components/google/shell/engine";
import { CHART_COLORS } from "@/components/google/shell/theme";
import { CoachTip, GSelect, Menu, UnderlineTabs, gFocus } from "@/components/google/shell/ui";
import { usePref } from "@/components/google/shell/prefs";
import { ManageFrame, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { DataTable, DownloadButton, metricColumns, segmentLabel, type ColumnDef, type TotalRow } from "../data-table";
import { COLUMN_BY_ID, compareBuckets, groupMetrics, metricValue, selectStats, sumMetrics, timeBucket } from "../lib/report";
import { formatValue } from "../lib/format";
import { CHART_METRIC_CHOICES } from "../perf-chart";

interface Dim {
  id: string;
  label: string;
  segmentKey?: string;
  value: (r: StatRow, s: ReadyScope) => string | null | undefined;
  label2?: (v: string, s: ReadyScope) => string;
  sortKey?: string;
}

const DIMENSIONS: Dim[] = [
  { id: "campaign", label: "Campaign", value: (r) => r.campaignId, label2: (v, s) => s.state.google.campaigns[v]?.name ?? v },
  { id: "campaignType", label: "Campaign type", value: (r, s) => s.state.google.campaigns[r.campaignId]?.type, label2: (v) => spec.CAMPAIGN_TYPE_LABEL[v as keyof typeof spec.CAMPAIGN_TYPE_LABEL] ?? v },
  { id: "adGroup", label: "Ad group", value: (r) => r.groupId, label2: (v, s) => s.state.google.adGroups[v]?.name ?? s.state.google.assetGroups[v]?.name ?? v },
  { id: "day", label: "Day", value: (r) => timeBucket(r.date, "date:day"), label2: (v) => segmentLabel("date:day", v), sortKey: "date:day" },
  { id: "week", label: "Week", value: (r) => timeBucket(r.date, "date:week"), label2: (v) => segmentLabel("date:week", v), sortKey: "date:week" },
  { id: "month", label: "Month", value: (r) => timeBucket(r.date, "date:month"), label2: (v) => segmentLabel("date:month", v), sortKey: "date:month" },
  { id: "dayOfWeek", label: "Day of the week", value: (r) => timeBucket(r.date, "date:dayOfWeek"), label2: (v) => segmentLabel("date:dayOfWeek", v), sortKey: "date:dayOfWeek" },
  { id: "device", label: "Device", segmentKey: "device", value: (r) => r.segment?.device, label2: (v) => segmentLabel("device", v) },
  { id: "network", label: "Network (with search partners)", segmentKey: "network", value: (r) => r.segment?.network, label2: (v) => segmentLabel("network", v) },
  { id: "hour", label: "Hour of day", segmentKey: "hour", value: (r) => r.segment?.hour, label2: (v) => segmentLabel("hour", v), sortKey: "hour" },
];

interface Row {
  key: string;
  label: string;
}

export function ReportEditorPage() {
  return <ManageFrame>{(s) => <ReportEditorView s={s} />}</ManageFrame>;
}

function ReportEditorView({ s }: { s: ReadyScope }) {
  const [dimId, setDimId] = usePref<string>("re:dim", "campaign");
  const [metrics, setMetrics] = usePref<string[]>("re:metrics", ["impressions", "clicks", "cost", "conversions", "costPerConv"]);
  const [view, setView] = usePref<"table" | "line" | "bar">("re:view", "table");
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" } | null>(null);
  const dim = DIMENSIONS.find((d) => d.id === dimId) ?? DIMENSIONS[0]!;
  const { rows, byKey, total } = useMemo(() => {
    const stats = selectStats(s.state, { customerId: s.customerId, range: s.range, segmentKey: dim.segmentKey ?? null, campaignIds: s.campaignId ? new Set([s.campaignId]) : null, groupIds: s.adGroupId ? new Set([s.adGroupId]) : null });
    const byKey = groupMetrics(stats, (r) => dim.value(r, s));
    const rows: Row[] = [...byKey.keys()].map((k) => ({ key: k, label: dim.label2 ? dim.label2(k, s) : k }));
    if (dim.sortKey) rows.sort((a, b) => compareBuckets(a.key, b.key, dim.sortKey!));
    else rows.sort((a, b) => a.label.localeCompare(b.label));
    return { rows, byKey, total: sumMetrics(stats) };
  }, [s, dim]);

  const cols: ColumnDef<Row>[] = [
    { id: "dim", header: dim.label, width: "min-w-48", sortValue: (r) => (dim.sortKey ? r.key : r.label.toLowerCase()), csv: (r) => r.label, render: (r) => r.label },
    ...metricColumns<Row>(metrics, (r) => byKey.get(r.key) ?? {}),
  ];
  const totals: TotalRow[] = rows.length ? [{ label: "Total", metrics: total }] : [];
  const chartData = rows.map((r) => ({ name: r.label, ...Object.fromEntries(metrics.slice(0, 4).map((m) => [m, metricValue(m, byKey.get(r.key) ?? {})])) }));

  return (
    <>
      <PageHeader scope={s} title="Report editor" />
      <div className="space-y-3 px-4 pb-8 sm:px-6">
        <CoachTip>Pick what each row represents and which metrics to show. Time rows (Day, Week, Month) make trends easy to chart; Device and Network rows show where results come from.</CoachTip>
        <section className="flex flex-wrap items-end gap-4 rounded-lg border border-(--g-border) bg-(--g-surface) p-4">
          <label className="block text-[13px]">
            <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Rows</span>
            <GSelect value={dim.id} onChange={(e) => setDimId(e.target.value)}>
              {DIMENSIONS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </GSelect>
          </label>
          <div className="min-w-0 flex-1">
            <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Columns</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {metrics.map((m) => (
                <span key={m} className="inline-flex h-8 items-center gap-1 rounded-full bg-(--g-primary-soft) pl-3 pr-1 text-[13px] text-(--g-nav-active-text)">
                  {COLUMN_BY_ID.get(m)?.label ?? m}
                  <button type="button" aria-label={`Remove ${COLUMN_BY_ID.get(m)?.label}`} onClick={() => setMetrics(metrics.filter((x) => x !== m))} className={cn("rounded-full p-1 hover:bg-(--g-hover)", gFocus)}>
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
              ))}
              <Menu
                label="Add column"
                width="w-64"
                items={CHART_METRIC_CHOICES.filter((m) => !metrics.includes(m)).map((m) => ({ label: COLUMN_BY_ID.get(m)?.label ?? m, onSelect: () => setMetrics([...metrics, m]) }))}
                trigger={(p) => (
                  <button type="button" {...p} className={cn("inline-flex h-8 items-center rounded px-2 text-[13px] font-medium text-(--g-primary) hover:bg-(--g-primary-soft)", gFocus)}>
                    + Add column
                  </button>
                )}
              />
            </div>
          </div>
        </section>
        <div className="rounded-lg border border-(--g-border) bg-(--g-surface)">
          <div className="flex items-center justify-between border-b border-(--g-border) pr-2">
            <UnderlineTabs
              className="border-b-0"
              value={view}
              onChange={setView}
              tabs={[
                { id: "table", label: "Table" },
                { id: "line", label: "Line chart" },
                { id: "bar", label: "Bar chart" },
              ]}
            />
            <DownloadButton title={`Custom report (${dim.label})`} range={s.range} columns={cols} rows={rows} />
          </div>
          {view === "table" ? (
            <DataTable rows={rows} columns={cols} rowKey={(r) => r.key} totals={totals} sort={sort} onSort={setSort} empty="No data for this date range" />
          ) : rows.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-(--g-text-2)">No data for this date range</p>
          ) : (
            <div className="h-80 p-4" role="img" aria-label={`${view === "line" ? "Line" : "Bar"} chart by ${dim.label}`}>
              <ResponsiveContainer width="100%" height="100%">
                {view === "line" ? (
                  <LineChart data={chartData}>
                    <CartesianGrid vertical={false} stroke="var(--g-border)" />
                    <XAxis dataKey="name" tick={{ fill: "var(--g-text-2)", fontSize: 11 }} tickLine={false} minTickGap={16} />
                    {metrics.slice(0, 4).map((m, i) => (
                      <YAxis key={m} yAxisId={m} hide={i > 1} orientation={i === 1 ? "right" : "left"} tick={{ fill: "var(--g-text-2)", fontSize: 11 }} axisLine={false} tickLine={false} />
                    ))}
                    <Tooltip formatter={(v, n) => [formatValue(COLUMN_BY_ID.get(String(n))?.format ?? "decimal", typeof v === "number" ? v : null), COLUMN_BY_ID.get(String(n))?.label ?? n]} contentStyle={{ background: "var(--g-surface)", border: "1px solid var(--g-border)", borderRadius: 8, fontSize: 12 }} />
                    <Legend formatter={(v) => COLUMN_BY_ID.get(String(v))?.label ?? v} />
                    {metrics.slice(0, 4).map((m, i) => (
                      <Line key={m} yAxisId={m} dataKey={m} stroke={CHART_COLORS[i]} dot={false} strokeWidth={2} isAnimationActive={false} />
                    ))}
                  </LineChart>
                ) : (
                  <BarChart data={chartData}>
                    <CartesianGrid vertical={false} stroke="var(--g-border)" />
                    <XAxis dataKey="name" tick={{ fill: "var(--g-text-2)", fontSize: 11 }} tickLine={false} minTickGap={8} />
                    <YAxis tick={{ fill: "var(--g-text-2)", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v, n) => [formatValue(COLUMN_BY_ID.get(String(n))?.format ?? "decimal", typeof v === "number" ? v : null), COLUMN_BY_ID.get(String(n))?.label ?? n]} contentStyle={{ background: "var(--g-surface)", border: "1px solid var(--g-border)", borderRadius: 8, fontSize: 12 }} />
                    <Legend formatter={(v) => COLUMN_BY_ID.get(String(v))?.label ?? v} />
                    {metrics.slice(0, 1).map((m, i) => (
                      <Bar key={m} dataKey={m} fill={CHART_COLORS[i]} isAnimationActive={false} />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
