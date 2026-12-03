"use client";
// Ads Reporting: saved reports list and the report editor (pivot table / trend / bar chart) with
// level, date range, breakdown, metrics, save, export. OWNER: meta ui-manage.
// Source (verified 2026-11): "About Ads Reporting" https://www.facebook.com/business/help/1695754927158071

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Download, LineChart as LineIcon, Plus, Table2, Trash2 } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { metaHref, useMetaAccountId } from "@/lib/meta/manage/account";
import { metaSpec } from "@/lib/meta/manage/engine";
import { aggregate, breakdownSupported, dailySeries, metricColumn, presetRange, total, type Agg } from "@/lib/meta/manage/insights";
import { fmtDate, fmtMetric, fmtRangeLabel } from "@/lib/meta/manage/format";
import { cn } from "@/components/ui/cn";
import { MButton, MCheckbox, MDialog, MIconButton } from "./ui";
import { BUILTIN_SETS } from "./columns-menu";
import { useMetaCommand } from "./use-meta-command";
import { downloadCsv } from "./csv";
import { CoachTip } from "./coaching";

type Level = "account" | "campaign" | "adset" | "ad";
type View = "pivot" | "trend" | "bar";
const LEVELS: { id: Level; label: string }[] = [
  { id: "account", label: "Account" },
  { id: "campaign", label: "Campaign name" },
  { id: "adset", label: "Ad set name" },
  { id: "ad", label: "Ad name" },
];
const METRIC_COLUMNS = metaSpec.COLUMNS.filter((c) => !["setup", "settings", "rankings"].includes(c.group) && c.id !== "name");
const COL = new Map(metaSpec.COLUMNS.map((c) => [c.id, c]));
const BREAKDOWN_OPTIONS = [...metaSpec.BREAKDOWNS.delivery, ...metaSpec.BREAKDOWNS.time].filter((b) => breakdownSupported(b.id));

export function ReportsList() {
  const state = useSimState()!;
  const accountId = useMetaAccountId()!;
  const run = useMetaCommand();
  const params = useSearchParams();
  const reports = Object.values(state.meta.savedReports)
    .filter((r) => r.accountId === accountId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (params.get("new") === "1") return <ReportEditor reportId={null} />;
  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-4 px-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[20px] font-bold">Ads Reporting</h1>
        <Link href={metaHref("/meta/adsmanager/reporting", accountId, { new: "1" })} className="ml-auto">
          <MButton variant="create" icon={<Plus className="size-4" />} tabIndex={-1}>
            Create report
          </MButton>
        </Link>
      </div>
      <CoachTip id="reporting" title="Reports answer one question each">
        Build a pivot table to compare, for example, cost per result by age or placement over the last 30 days. Remember: today and yesterday are still filling in.
      </CoachTip>
      <div className="overflow-hidden rounded-lg border border-(--m-rule) bg-(--m-card)">
        <table className="w-full text-[13px]">
          <thead className="bg-(--m-card-2) text-left text-[12px] text-(--m-ink-2)">
            <tr>
              <th className="px-3 py-2 font-semibold">Report name</th>
              <th className="px-3 py-2 font-semibold">Type</th>
              <th className="px-3 py-2 font-semibold">Date range</th>
              <th className="px-3 py-2 font-semibold">Last modified</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {reports.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-10 text-center text-(--m-ink-3)">
                  You haven&apos;t saved any reports yet. Create a report to analyze results by level, breakdown and date.
                </td>
              </tr>
            )}
            {reports.map((r) => (
              <tr key={r.id} className="border-t border-(--m-rule-2)">
                <td className="px-3 py-2">
                  <Link href={metaHref(`/meta/adsmanager/reporting/${r.id}`, accountId)} className="font-semibold text-(--m-blue) hover:underline">
                    {r.name}
                  </Link>
                </td>
                <td className="px-3 py-2 capitalize">{r.view === "pivot" ? "Pivot table" : r.view === "trend" ? "Trend" : "Bar chart"}</td>
                <td className="px-3 py-2">{r.dateRange ? fmtRangeLabel(r.dateRange.from, r.dateRange.to) : (metaSpec.DATE_PRESETS.find((p) => p.id === r.datePreset)?.label ?? r.datePreset)}</td>
                <td className="px-3 py-2">{fmtDate(r.updatedAt)}</td>
                <td className="px-3 py-2 text-right">
                  <MIconButton label={`Delete ${r.name}`} onClick={() => void run({ type: "meta.report.delete", payload: { reportId: r.id, id: r.id, accountId } }, { success: { title: "Report deleted", variant: "default" } })}>
                    <Trash2 className="size-4" />
                  </MIconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface Pivot {
  rows: { key: string; label: string; sub?: string; agg: Agg }[];
  total: Agg;
}

export function ReportEditor({ reportId }: { reportId: string | null }) {
  const state = useSimState()!;
  const accountId = useMetaAccountId()!;
  const run = useMetaCommand();
  const router = useRouter();
  const params = useSearchParams();
  const saved = reportId ? state.meta.savedReports[reportId] : undefined;
  const presetCols = BUILTIN_SETS.find((s) => s.id === params.get("preset"))?.columns.filter((c) => COL.get(c) && !["setup", "settings", "rankings"].includes(COL.get(c)!.group));
  const [name, setName] = useState(saved?.name ?? "Untitled report");
  const [level, setLevel] = useState<Level>((saved?.level as Level | undefined) ?? ((params.get("level") as Level | null) ?? "campaign"));
  const [preset, setPreset] = useState(saved?.datePreset ?? "last_30d");
  const [breakdown, setBreakdown] = useState<string>(saved?.breakdowns[0] ?? "");
  const [cols, setCols] = useState<string[]>(saved?.columns ?? presetCols ?? ["results", "cost_per_result", "reach", "impressions", "spend", "link_clicks", "ctr_link"]);
  const [view, setView] = useState<View>((saved?.view as View | undefined) ?? "pivot");
  const [pickCols, setPickCols] = useState(false);
  const range = saved?.dateRange ? { since: saved.dateRange.from, until: saved.dateRange.to } : presetRange(preset, state.now, state.startedAt);

  const pivot = useMemo<Pivot>(() => {
    const base = aggregate(state, { accountId, level, range, breakdown: breakdown || null });
    const nameOf = (id: string) => (level === "campaign" ? state.meta.campaigns[id]?.name : level === "adset" ? state.meta.adSets[id]?.name : level === "ad" ? state.meta.ads[id]?.name : "All campaigns") ?? id;
    const rows = base
      .map((a) => ({ key: a.key, label: nameOf(a.id), sub: a.bucket, agg: a }))
      .sort((x, y) => x.label.localeCompare(y.label) || (x.sub ?? "").localeCompare(y.sub ?? ""));
    const totals = total(breakdown ? aggregate(state, { accountId, level, range }) : base);
    return { rows, total: totals };
  }, [state, accountId, level, breakdown, range.since, range.until]); // eslint-disable-line react-hooks/exhaustive-deps

  const series = useMemo(() => dailySeries(state, { accountId, level: "account", range, columns: cols }), [state, accountId, cols, range.since, range.until]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const body = { accountId, name: name.trim() || "Untitled report", level, datePreset: preset, dateRange: null, breakdowns: breakdown ? [breakdown] : [], columns: cols, filters: [], view };
    if (saved) {
      await run({ type: "meta.report.update", payload: { reportId: saved.id, id: saved.id, changes: body, ...body } }, { success: { title: "Report saved", variant: "success" } });
    } else {
      const res = await run<{ id?: string }>({ type: "meta.report.save", payload: body }, { success: { title: "Report saved", variant: "success" } });
      if (res.ok && res.data?.id) router.replace(metaHref(`/meta/adsmanager/reporting/${res.data.id}`, accountId));
    }
  };
  const exportCsv = () =>
    downloadCsv(`${name.replace(/\s+/g, "-")}.csv`, [
      ["Reporting starts", "Reporting ends", LEVELS.find((l) => l.id === level)!.label, ...(breakdown ? [BREAKDOWN_OPTIONS.find((b) => b.id === breakdown)?.label ?? breakdown] : []), ...cols.map((c) => COL.get(c)?.label ?? c)],
      ...pivot.rows.map((r) => [range.since, range.until, r.label, ...(breakdown ? [r.sub ?? ""] : []), ...cols.map((c) => metricColumn(c, r.agg) ?? "")]),
    ]);

  if (reportId && !saved) return <p className="px-4 py-10 text-center text-(--m-ink-3)">This report doesn&apos;t exist or was deleted.</p>;
  return (
    <div className="w-full space-y-3 px-4 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={metaHref("/meta/adsmanager/reporting", accountId)} className="text-[13px] font-semibold text-(--m-blue) hover:underline">
          Ads Reporting
        </Link>
        <span className="text-(--m-ink-3)">/</span>
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Report name" className="m-focus h-8 w-72 rounded-md border border-transparent bg-transparent px-1 text-[18px] font-bold hover:border-(--m-rule)" />
        <div className="ml-auto flex gap-2">
          <MButton icon={<Download className="size-4" />} onClick={exportCsv}>
            Export
          </MButton>
          <MButton variant="primary" onClick={() => void save()}>
            Save
          </MButton>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-(--m-rule) bg-(--m-card) p-2 text-[13px]">
        <label className="flex items-center gap-1">
          Rows:
          <select value={level} onChange={(e) => setLevel(e.target.value as Level)} className="m-focus h-8 rounded-md border border-(--m-rule) bg-(--m-card) px-2">
            {LEVELS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          Breakdown:
          <select value={breakdown} onChange={(e) => setBreakdown(e.target.value)} className="m-focus h-8 rounded-md border border-(--m-rule) bg-(--m-card) px-2">
            <option value="">None</option>
            {BREAKDOWN_OPTIONS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          Date:
          <select value={preset} onChange={(e) => setPreset(e.target.value)} className="m-focus h-8 rounded-md border border-(--m-rule) bg-(--m-card) px-2">
            {metaSpec.DATE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <span className="text-(--m-ink-3)">{fmtRangeLabel(range.since, range.until)}</span>
        <MButton size="sm" onClick={() => setPickCols(true)}>
          Metrics ({cols.length})
        </MButton>
        <div className="ml-auto flex gap-1">
          <MIconButton label="Pivot table" active={view === "pivot"} onClick={() => setView("pivot")}>
            <Table2 className="size-4" />
          </MIconButton>
          <MIconButton label="Trend" active={view === "trend"} onClick={() => setView("trend")}>
            <LineIcon className="size-4" />
          </MIconButton>
          <MIconButton label="Bar chart" active={view === "bar"} onClick={() => setView("bar")}>
            <BarChart3 className="size-4" />
          </MIconButton>
        </div>
      </div>

      {view === "pivot" && (
        <div className="m-scroll overflow-auto rounded-lg border border-(--m-rule) bg-(--m-card)" style={{ maxHeight: "calc(100dvh - 260px)" }}>
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-(--m-card-2) text-[12px] text-(--m-ink-2)">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">{LEVELS.find((l) => l.id === level)!.label}</th>
                {breakdown && <th className="px-3 py-2 text-left font-semibold">{BREAKDOWN_OPTIONS.find((b) => b.id === breakdown)?.label}</th>}
                {cols.map((c) => (
                  <th key={c} className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                    {COL.get(c)?.label ?? c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pivot.rows.length === 0 && (
                <tr>
                  <td colSpan={cols.length + 2} className="px-3 py-10 text-center text-(--m-ink-3)">
                    No data for this date range.
                  </td>
                </tr>
              )}
              {pivot.rows.map((r) => (
                <tr key={r.key} className="border-t border-(--m-rule-2)">
                  <td className="px-3 py-1.5">{r.label}</td>
                  {breakdown && <td className="px-3 py-1.5">{r.sub && /^\d{4}-\d{2}-\d{2}$/.test(r.sub) ? fmtDate(r.sub) : r.sub}</td>}
                  {cols.map((c) => (
                    <td key={c} className="px-3 py-1.5 text-right tabular-nums">
                      {c === "results" && r.agg.resultLabels.length > 1 ? "Multiple" : fmtMetric(COL.get(c)?.format ?? "int", metricColumn(c, r.agg))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {pivot.rows.length > 0 && (
              <tfoot className="sticky bottom-0 bg-(--m-card-2) font-semibold">
                <tr className="border-t border-(--m-rule)">
                  <td className="px-3 py-2">Total</td>
                  {breakdown && <td />}
                  {cols.map((c) => (
                    <td key={c} className="px-3 py-2 text-right tabular-nums">
                      {c === "results" && pivot.total.resultLabels.length > 1 ? "Multiple" : fmtMetric(COL.get(c)?.format ?? "int", metricColumn(c, pivot.total))}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {view !== "pivot" && (
        <div className="h-[420px] rounded-lg border border-(--m-rule) bg-(--m-card) p-3">
          <ResponsiveContainer width="100%" height="100%">
            {view === "trend" ? (
              <LineChart data={series} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--m-rule-2)" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--m-ink-3)" }} tickFormatter={(d: string) => d.slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: "var(--m-ink-3)" }} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {cols.slice(0, 4).map((c, i) => (
                  <Line key={c} dataKey={c} name={COL.get(c)?.label ?? c} stroke={["var(--m-blue)", "#5fb3a1", "#e0a03c", "#a66cd1"][i]} dot={false} strokeWidth={2} isAnimationActive={false} />
                ))}
              </LineChart>
            ) : (
              <BarChart data={pivot.rows.slice(0, 20).map((r) => ({ name: r.sub ? `${r.label} · ${r.sub}` : r.label, value: metricColumn(cols[0] ?? "spend", r.agg) ?? 0 }))} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--m-rule-2)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: "var(--m-ink-3)" }} interval={0} angle={-20} textAnchor="end" height={70} />
                <YAxis tick={{ fontSize: 11, fill: "var(--m-ink-3)" }} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Bar dataKey="value" name={COL.get(cols[0] ?? "spend")?.label} fill="var(--m-blue)" isAnimationActive={false} />
              </BarChart>
            )}
          </ResponsiveContainer>
          {view === "trend" && cols.length > 4 && <p className="text-[11px] text-(--m-ink-3)">Trend shows the first 4 metrics.</p>}
        </div>
      )}

      <MDialog open={pickCols} onClose={() => setPickCols(false)} title="Metrics" width={640} footer={<MButton variant="primary" onClick={() => setPickCols(false)}>Done</MButton>}>
        <div className="grid gap-x-4 sm:grid-cols-2">
          {METRIC_COLUMNS.map((c) => (
            <label key={c.id} className={cn("flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[13px] hover:bg-(--m-hover)")}>
              <MCheckbox checked={cols.includes(c.id)} onChange={(v) => setCols((p) => (v ? [...p, c.id] : p.filter((x) => x !== c.id)))} label={c.label} />
              {c.label}
            </label>
          ))}
        </div>
      </MDialog>
    </div>
  );
}
