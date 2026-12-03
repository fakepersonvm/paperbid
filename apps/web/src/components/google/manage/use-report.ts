"use client";
// Memoised report data for a table: current + comparison metrics per entity, segment breakdowns, chart series,
// totals and data-freshness info. Acts out ui_stale_data / ui_blank_table glitches for the table surface.
// OWNER: google ui-manage.

import { useMemo } from "react";
import type { Metrics, StatRow } from "@paperbid/engine";
import type { GoogleScope } from "@/components/google/shell/scope";
import { useBlankTable, useStaleValue } from "@/components/glitch";
import { useOnRefresh } from "@/components/google/shell/refresh";
import type { GoogleStatGrain } from "@/components/google/shell/engine";
import { autoGranularity, compareBuckets, delayedRowCount, groupMetrics, isTimeSegment, selectStats, sumMetrics, timeBucket, timeseries, type DateRange, type SeriesPoint } from "./lib/report";

export interface ReportSpec {
  grain?: GoogleStatGrain;
  /** Entity key for a stat row (campaign id, ad group id, criterion id, search term...). Return null to skip. */
  keyOf: (r: StatRow) => string | null | undefined;
  campaignIds?: ReadonlySet<string> | null;
  groupIds?: ReadonlySet<string> | null;
  /** Segment key (spec SEGMENTS[].key) or null. */
  segmentKey?: string | null;
  /** Metric column ids for the chart. */
  chartMetrics?: readonly string[];
  /** Report on segmented rows carrying this segment key (Devices, Locations, Ad schedule pages) instead of unsegmented rows. */
  selectSegment?: string | null;
  /** Extra row filter (e.g. only rows of selected campaigns' types). */
  filter?: (r: StatRow) => boolean;
}

export interface ReportData {
  cur: Map<string, Metrics>;
  prev: Map<string, Metrics> | null;
  /** entity key -> [bucket, metrics][] sorted. */
  segments: Map<string, Array<[string, Metrics]>> | null;
  total: Metrics;
  prevTotal: Metrics | null;
  series: SeriesPoint[];
  prevSeries: SeriesPoint[] | null;
  rows: StatRow[];
  delayed: number;
  range: DateRange;
  /** Glitch state for the surface. */
  stale: boolean;
  blank: boolean;
  reload: () => void;
}

export function useReport(scope: GoogleScope, surface: string, spec: ReportSpec, deps: unknown[] = []): ReportData {
  const { state, customerId, range, compareRange } = scope;
  const grain = spec.grain ?? "base";
  const seg = spec.segmentKey ?? null;
  const baseSeg = spec.selectSegment ?? null;
  const chartKey = (spec.chartMetrics ?? []).join(",");
  const setKey = (x: ReadonlySet<string> | null | undefined) => (x ? [...x].sort().join(",") || "<none>" : "");
  const campaignKey = setKey(spec.campaignIds);
  const groupKey = setKey(spec.groupIds);
  // Caller-provided invalidation values (at most two, e.g. the entity rows).
  const dep0 = deps[0];
  const dep1 = deps[1];

  const live = useMemo(() => {
    if (!state || !customerId) return null;
    const base = { customerId, grain, campaignIds: spec.campaignIds ?? null, groupIds: spec.groupIds ?? null };
    const pick = (r: DateRange, segmentKey: string | null) => {
      const rows = selectStats(state, { ...base, range: r, segmentKey });
      return spec.filter ? rows.filter(spec.filter) : rows;
    };
    const rows = pick(range, baseSeg);
    const cur = groupMetrics(rows, spec.keyOf);
    const prevRows = compareRange ? pick(compareRange, baseSeg) : null;
    const prev = prevRows ? groupMetrics(prevRows, spec.keyOf) : null;
    let segments: ReportData["segments"] = null;
    if (seg) {
      const segRows = isTimeSegment(seg) || baseSeg ? rows : pick(range, seg);
      const m = new Map<string, Map<string, Metrics>>();
      for (const r of segRows) {
        const k = spec.keyOf(r);
        if (k == null) continue;
        const b = isTimeSegment(seg) ? timeBucket(r.date, seg) : (r.segment?.[seg] ?? "");
        let inner = m.get(k);
        if (!inner) m.set(k, (inner = new Map()));
        let mm = inner.get(b);
        if (!mm) inner.set(b, (mm = {}));
        for (const [mk, v] of Object.entries(r.metrics)) mm[mk] = (mm[mk] ?? 0) + v;
      }
      segments = new Map([...m].map(([k, inner]) => [k, [...inner].sort((a, b) => compareBuckets(a[0], b[0], seg))]));
    }
    const keyed = rows.filter((r) => spec.keyOf(r) != null);
    const total = sumMetrics(keyed);
    const prevTotal = prevRows ? sumMetrics(prevRows.filter((r) => spec.keyOf(r) != null)) : null;
    const g = autoGranularity(range);
    const metrics = spec.chartMetrics ?? [];
    const series = metrics.length ? timeseries(keyed, range, metrics, g) : [];
    const prevSeries = metrics.length && prevRows && compareRange ? timeseries(prevRows.filter((r) => spec.keyOf(r) != null), compareRange, metrics, g) : null;
    return { cur, prev, segments, total, prevTotal, series, prevSeries, rows: keyed, delayed: delayedRowCount(state, customerId, range) };
    // spec callbacks are recreated each render; recompute on data/scope changes and caller deps only.
  }, [state, customerId, range, compareRange, grain, seg, baseSeg, chartKey, campaignKey, groupKey, dep0, dep1]); // eslint-disable-line react-hooks/exhaustive-deps

  const stale = useStaleValue(live, `${surface}.table`, customerId ?? "");
  const blankT = useBlankTable(`${surface}.table`, customerId ?? "");
  useOnRefresh(() => {
    stale.refresh();
    blankT.reload();
  });
  const v = stale.value ?? live;
  const empty = { cur: new Map(), prev: null, segments: null, total: {}, prevTotal: null, series: [], prevSeries: null, rows: [], delayed: 0 };
  const data = v ?? empty;
  return {
    ...(blankT.blank ? { ...empty, total: {} } : data),
    range,
    stale: stale.stale,
    blank: blankT.blank,
    reload: () => {
      stale.refresh();
      blankT.reload();
    },
  };
}
