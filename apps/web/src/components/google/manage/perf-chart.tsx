"use client";
// Performance chart above tables and on Overview: up to 4 metrics chosen from metric "chips" (Google shows totals in
// coloured chips and plots each on its own scale), dashed lines for the comparison period. OWNER: google ui-manage.

import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronDown, X } from "lucide-react";
import type { Metrics } from "@paperbid/engine";
import { cn } from "@/components/ui/cn";
import { spec } from "@/components/google/shell/engine";
import { CHART_COLORS } from "@/components/google/shell/theme";
import { Menu, gFocus } from "@/components/google/shell/ui";
import { COLUMN_BY_ID, metricValue, relativeChange, timeBucketLabel, type SeriesPoint } from "./lib/report";
import { COST_LIKE, formatChange, formatValue, fmtShortDate } from "./lib/format";

export const CHART_METRIC_CHOICES = spec.COLUMNS.filter((c) => c.formula && c.group !== "Quality Score").map((c) => c.id);
export const DEFAULT_CHART_METRICS = ["clicks", "impressions", "avgCpc", "cost"];

export function MetricChips({
  metrics,
  onChange,
  total,
  prevTotal,
  max = 4,
}: {
  metrics: string[];
  onChange: (m: string[]) => void;
  total: Metrics;
  prevTotal: Metrics | null;
  max?: number;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {metrics.map((id, i) => {
        const c = COLUMN_BY_ID.get(id);
        if (!c) return null;
        const v = metricValue(id, total);
        const ch = prevTotal ? relativeChange(v, metricValue(id, prevTotal)) : null;
        return (
          <div key={id} className="relative min-w-36 overflow-hidden rounded-md border border-(--g-border) bg-(--g-surface)">
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1" style={{ background: CHART_COLORS[i] }} />
            <Menu
              label={`Change metric ${c.label}`}
              width="w-64"
              items={CHART_METRIC_CHOICES.filter((m) => m === id || !metrics.includes(m)).map((m) => ({
                label: COLUMN_BY_ID.get(m)?.label ?? m,
                checked: m === id,
                onSelect: () => onChange(metrics.map((x) => (x === id ? m : x))),
              }))}
              trigger={(p) => (
                <button type="button" {...p} className={cn("block w-full px-3 pb-2 pt-2.5 text-left hover:bg-(--g-hover)", gFocus)}>
                  <span className="flex items-center gap-1 text-xs text-(--g-text-2)">
                    {c.label}
                    <ChevronDown className="size-3" aria-hidden="true" />
                  </span>
                  <span className="block text-xl font-normal tabular-nums text-(--g-text)">{formatValue(c.format, v)}</span>
                  {prevTotal && <span className={cn("block text-xs tabular-nums", changeTone(id, ch))}>{formatChange(ch)}</span>}
                </button>
              )}
            />
            {metrics.length > 1 && (
              <button type="button" aria-label={`Remove ${c.label}`} onClick={() => onChange(metrics.filter((x) => x !== id))} className={cn("absolute right-1 top-2 rounded-full p-0.5 text-(--g-text-3) hover:bg-(--g-hover)", gFocus)}>
                <X className="size-3" aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}
      {metrics.length < max && (
        <Menu
          label="Add metric"
          width="w-64"
          items={CHART_METRIC_CHOICES.filter((m) => !metrics.includes(m)).map((m) => ({ label: COLUMN_BY_ID.get(m)?.label ?? m, onSelect: () => onChange([...metrics, m]) }))}
          trigger={(p) => (
            <button type="button" {...p} className={cn("min-w-28 rounded-md border border-dashed border-(--g-border-strong) px-3 text-sm text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
              + Add metric
            </button>
          )}
        />
      )}
    </div>
  );
}

export function changeTone(id: string, ch: number | null): string {
  if (ch === null || ch === 0) return "text-(--g-text-2)";
  if (COST_LIKE.has(id)) return "text-(--g-text-2)";
  return ch > 0 ? "text-(--g-green)" : "text-(--g-red)";
}

export function PerfChart({ series, prevSeries, metrics, height = 220, granularityKey = "date:day" }: { series: SeriesPoint[]; prevSeries: SeriesPoint[] | null; metrics: string[]; height?: number; granularityKey?: string }) {
  const data = useMemo(
    () =>
      series.map((p, i) => {
        const row: Record<string, number | string | null> = { bucket: p.bucket };
        for (const m of metrics) {
          row[m] = p.values[m] ?? null;
          if (prevSeries) row[`prev:${m}`] = prevSeries[i]?.values[m] ?? null;
        }
        if (prevSeries?.[i]) row.prevBucket = prevSeries[i]!.bucket;
        return row;
      }),
    [series, prevSeries, metrics],
  );
  if (!series.length) return null;
  const label = (b: string) => (granularityKey === "date:day" ? fmtShortDate(b) : b.length === 7 ? new Date(b + "-01T00:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : fmtShortDate(b));
  return (
    <div style={{ height }} className="w-full" role="img" aria-label={`Performance chart: ${metrics.map((m) => COLUMN_BY_ID.get(m)?.label ?? m).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--g-border)" />
          <XAxis dataKey="bucket" tickFormatter={label} tick={{ fill: "var(--g-text-2)", fontSize: 11 }} tickLine={false} axisLine={{ stroke: "var(--g-border)" }} minTickGap={24} />
          {metrics.map((m, i) => (
            <YAxis
              key={m}
              yAxisId={m}
              orientation={i === 1 ? "right" : "left"}
              hide={i > 1}
              tick={{ fill: "var(--g-text-2)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={i > 1 ? 0 : 48}
              tickFormatter={(v: number) => compactTick(m, v)}
            />
          ))}
          <Tooltip
            contentStyle={{ background: "var(--g-surface)", border: "1px solid var(--g-border)", borderRadius: 8, fontSize: 12, color: "var(--g-text)" }}
            labelFormatter={(b) => timeBucketLabel(String(b), granularityKey)}
            formatter={(value, name) => {
              const id = String(name).replace(/^prev:/, "");
              const c = COLUMN_BY_ID.get(id);
              return [formatValue(c?.format ?? "decimal", typeof value === "number" ? value : null), `${c?.label ?? id}${String(name).startsWith("prev:") ? " (compare)" : ""}`];
            }}
          />
          {metrics.map((m, i) => (
            <Line key={m} yAxisId={m} type="linear" dataKey={m} stroke={CHART_COLORS[i]} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          ))}
          {prevSeries &&
            metrics.map((m, i) => <Line key={`prev:${m}`} yAxisId={m} type="linear" dataKey={`prev:${m}`} stroke={CHART_COLORS[i]} strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} connectNulls />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function compactTick(id: string, v: number): string {
  const f = COLUMN_BY_ID.get(id)?.format;
  if (f === "percent") return `${Math.round(v * 100)}%`;
  const n = Math.abs(v) >= 1000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v) : String(Math.round(v * 100) / 100);
  return f === "money" ? `$${n}` : n;
}
