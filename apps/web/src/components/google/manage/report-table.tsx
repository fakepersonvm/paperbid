"use client";
// One full Google Ads table card: metric chips + chart, filter bar, Segment / Columns / Download toolbar,
// "Data may be delayed" note, the table with totals and bulk actions, and the edit side panel.
// Every table page (Campaigns, Ad groups, Keywords, ...) is a configuration of this. OWNER: google ui-manage.

import { useMemo, useState, type ReactNode } from "react";
import { ChartLine, RefreshCw } from "lucide-react";
import type { Metrics, StatRow } from "@paperbid/engine";
import { cn } from "@/components/ui/cn";
import { Drawer } from "@/components/ui/drawer";
import { GoogleEditPanel, type GoogleEditPanelProps } from "@/components/google/create/edit-panel";
import type { GoogleScope } from "@/components/google/shell/scope";
import type { GoogleStatGrain } from "@/components/google/shell/engine";
import { gFocus } from "@/components/google/shell/ui";
import { useReport, type ReportData } from "./use-report";
import { DataFreshness } from "./page-header";
import { MetricChips, PerfChart } from "./perf-chart";
import {
  ColumnsButton,
  DataTable,
  DownloadButton,
  FilterBar,
  SegmentMenu,
  applyFilters,
  metricColumns,
  metricFilterFields,
  useTablePrefs,
  type ActiveFilter,
  type ColumnDef,
  type FilterField,
  type TotalRow,
} from "./data-table";
import { autoGranularity, isMetricColumn } from "./lib/report";

export interface EditTarget {
  entity: GoogleEditPanelProps["entity"];
  id: string;
}

export interface ReportTableProps<R> {
  scope: GoogleScope;
  /** Prefs key + glitch surface ("google.<tableId>.table"). */
  tableId: string;
  title: string;
  /** Entity rows (already scoped). Each must have a stable key. */
  rows: R[];
  rowKey: (r: R) => string;
  /** Entity status for the status filter (omit for report-only tables). */
  statusOf?: (r: R) => "ENABLED" | "PAUSED" | "REMOVED";
  /** Stats → entity key. */
  grain?: GoogleStatGrain;
  keyOf: (s: StatRow) => string | null | undefined;
  campaignIds?: ReadonlySet<string> | null;
  groupIds?: ReadonlySet<string> | null;
  statFilter?: (s: StatRow) => boolean;
  /** Report on rows segmented by this key (e.g. "device") instead of unsegmented rows. */
  selectSegment?: string;
  /** Attribute columns keyed by id. Columns listed here can appear in the column list by id. */
  attributes: ColumnDef<R>[];
  /** Attribute ids always shown first (name etc.), not part of the picker. */
  fixed: string[];
  defaultColumns: readonly string[];
  /** Metric/attribute column ids the picker offers. */
  available: readonly string[];
  filterFields?: FilterField<R>[];
  bulkActions?: (ids: string[], clear: () => void) => ReactNode;
  selectable?: boolean;
  totalsLabel?: string;
  accountTotalsLabel?: string | null;
  totalCells?: Record<string, ReactNode>;
  empty?: ReactNode;
  segments?: readonly string[] | false;
  chart?: boolean;
  /** Extra toolbar buttons (left of Segment). */
  toolbar?: ReactNode;
  /** Row key to highlight (deep links like ?keywordId=). */
  highlightKey?: string | null;
  edit?: EditTarget | null;
  onCloseEdit?: () => void;
  /** Re-run report when these change. */
  deps?: unknown[];
  /** Render-prop access to report data (e.g. for side summaries). */
  children?: (data: ReportData) => ReactNode;
}

export function ReportTable<R>(p: ReportTableProps<R>) {
  const prefs = useTablePrefs(p.tableId, { columns: p.defaultColumns, statusFilter: "ALL_BUT_REMOVED" });
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const chartOn = (p.chart ?? true) && prefs.showChart;
  const segmentKey = p.segments === false ? null : prefs.segment;

  const data = useReport(
    p.scope,
    `google.${p.tableId}`,
    { grain: p.grain, keyOf: p.keyOf, campaignIds: p.campaignIds, groupIds: p.groupIds, segmentKey, chartMetrics: chartOn ? prefs.chartMetrics : [], filter: p.statFilter, selectSegment: p.selectSegment },
    p.deps ?? [],
  );

  const metricsOf = (r: R): Metrics => data.cur.get(p.rowKey(r)) ?? {};
  const prevOf = data.prev ? (r: R): Metrics | null => data.prev!.get(p.rowKey(r)) ?? {} : undefined;

  const statuses = useMemo(() => {
    const f = p.statusOf ? ({ ALL_ENABLED: ["ENABLED"], ALL_BUT_REMOVED: ["ENABLED", "PAUSED"], ALL: ["ENABLED", "PAUSED", "REMOVED"] } as Record<string, string[]>)[prefs.statusFilter] : null;
    return f ?? null;
  }, [p.statusOf, prefs.statusFilter]);

  const metricKey = p.available.filter(isMetricColumn).join(",");
  const allFilterFields = useMemo(() => [...(p.filterFields ?? []), ...metricFilterFields<R>(metricKey.split(",").filter(Boolean), metricsOf)], [p.filterFields, metricKey, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibleRows = useMemo(() => {
    let rows = p.rows;
    if (statuses && p.statusOf) rows = rows.filter((r) => statuses.includes(p.statusOf!(r)));
    if (data.blank) return [];
    return applyFilters(rows, allFilterFields, filters);
  }, [p.rows, statuses, p.statusOf, allFilterFields, filters, data.blank]);

  const columns = useMemo(() => {
    const byId = new Map(p.attributes.map((a) => [a.id, a]));
    const chosen = prefs.columns.filter((c) => p.available.includes(c) && !p.fixed.includes(c));
    const metricCols = new Map(metricColumns<R>(chosen.filter(isMetricColumn), metricsOf, prevOf).map((c) => [c.id, c]));
    return [...p.fixed.map((id) => byId.get(id)).filter((c): c is ColumnDef<R> => !!c), ...chosen.map((id) => byId.get(id) ?? metricCols.get(id)).filter((c): c is ColumnDef<R> => !!c)];
  }, [p.attributes, p.fixed, p.available, prefs.columns, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const totals: TotalRow[] = [];
  if (visibleRows.length || p.rows.length) {
    const keys = new Set(visibleRows.map(p.rowKey));
    const sum = (map: Map<string, Metrics>) => {
      const m: Metrics = {};
      for (const [k, v] of map) if (keys.has(k)) for (const [mk, x] of Object.entries(v)) m[mk] = (m[mk] ?? 0) + x;
      return m;
    };
    const filtered = filters.length > 0 || (statuses && statuses.length < 3);
    totals.push({ label: p.totalsLabel ?? `Total: ${p.title}`, metrics: filtered ? sum(data.cur) : data.total, prev: data.prev ? (filtered ? sum(data.prev) : data.prevTotal) : null, cells: p.totalCells });
    if (p.accountTotalsLabel !== null && filtered) totals.push({ label: p.accountTotalsLabel ?? "Total: Account", metrics: data.total, prev: data.prevTotal });
  }

  const ids = [...selected].filter((k) => visibleRows.some((r) => p.rowKey(r) === k));

  return (
    <div className="mx-4 mb-6 rounded-lg border border-(--g-border) bg-(--g-surface) sm:mx-6">
      {chartOn && (
        <div className="border-b border-(--g-border) p-4">
          <MetricChips metrics={prefs.chartMetrics} onChange={prefs.setChartMetrics} total={data.total} prevTotal={data.prevTotal} />
          <div className="mt-3">
            <PerfChart series={data.series} prevSeries={data.prevSeries} metrics={prefs.chartMetrics} granularityKey={{ DAY: "date:day", WEEK: "date:week", MONTH: "date:month" }[autoGranularity(data.range)]} />
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--g-border) px-3 py-1.5">
        <FilterBar
          statusFilter={p.statusOf ? prefs.statusFilter : undefined}
          onStatusFilter={p.statusOf ? prefs.setStatusFilter : undefined}
          fields={allFilterFields}
          filters={filters}
          onFilters={setFilters}
          showStatus={!!p.statusOf}
        />
        <div className="flex items-center gap-0.5">
          {p.toolbar}
          {p.segments !== false && <SegmentMenu value={prefs.segment} onChange={prefs.setSegment} allowed={p.segments || undefined} />}
          <ColumnsButton tableId={p.tableId} columns={prefs.columns} onChange={prefs.setColumns} available={p.available.filter((c) => !p.fixed.includes(c))} defaults={p.defaultColumns} />
          <DownloadButton title={p.title} range={data.range} columns={columns} rows={visibleRows} />
          {(p.chart ?? true) && (
            <button type="button" onClick={() => prefs.setShowChart(!prefs.showChart)} className={cn("inline-flex h-9 flex-col items-center justify-center gap-0.5 rounded px-2 text-[11px] text-(--g-text-2) hover:bg-(--g-hover)", prefs.showChart && "text-(--g-primary)", gFocus)}>
              <ChartLine className="size-[18px]" aria-hidden="true" />
              {prefs.showChart ? "Hide chart" : "Show chart"}
            </button>
          )}
        </div>
      </div>
      <div className="flex min-h-7 items-center justify-between gap-2 px-4 py-1">
        <DataFreshness delayed={data.delayed} range={data.range} today={p.scope.today} stale={data.stale} onRefresh={data.reload} />
        {data.blank && (
          <button type="button" onClick={data.reload} className={cn("inline-flex items-center gap-1 rounded text-xs font-medium text-(--g-primary) hover:underline", gFocus)}>
            <RefreshCw className="size-3.5" aria-hidden="true" /> Reload table
          </button>
        )}
      </div>
      <DataTable
        rows={visibleRows}
        columns={columns}
        rowKey={p.rowKey}
        selectable={p.selectable ?? !!p.bulkActions}
        selected={selected}
        onSelected={setSelected}
        totals={totals}
        segmentKey={segmentKey}
        segmentRows={(r) => data.segments?.get(p.rowKey(r))}
        sort={prefs.sort}
        onSort={prefs.setSort}
        empty={data.blank ? "No data to show" : p.empty}
        bulkActions={p.bulkActions?.(ids, () => setSelected(new Set()))}
        rowClassName={p.highlightKey ? (r) => (p.rowKey(r) === p.highlightKey ? "!bg-(--g-yellow-soft)" : undefined) : undefined}
      />
      {p.children?.(data)}
      {p.edit && (
        <Drawer open bare onClose={() => p.onCloseEdit?.()} title={`Edit ${EDIT_LABEL[p.edit.entity]}`} width="min(760px, 100vw)">
          <GoogleEditPanel entity={p.edit.entity} id={p.edit.id} onClose={() => p.onCloseEdit?.()} />
        </Drawer>
      )}
    </div>
  );
}

const EDIT_LABEL: Record<EditTarget["entity"], string> = { campaign: "campaign", adGroup: "ad group", ad: "ad", keyword: "keyword", assetGroup: "asset group" };
