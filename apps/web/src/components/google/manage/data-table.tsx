"use client";
// The Google Ads table: sticky header + first columns, sortable headers with metric descriptions, row checkboxes with
// a bulk-action bar, totals rows ("Total: …"), segment sub-rows, comparison deltas, empty/blank states.
// Plus the toolbar pieces: filter bar (status filter + "Add filter"), Segment menu, Columns picker, Download.
// OWNER: google ui-manage.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Columns3, Download, ListFilter, Rows3, X } from "lucide-react";
import type { Metrics } from "@paperbid/engine";
import { cn } from "@/components/ui/cn";
import { Drawer } from "@/components/ui/drawer";
import { useColumnsReset } from "@/components/glitch";
import { spec } from "@/components/google/shell/engine";
import { usePref } from "@/components/google/shell/prefs";
import { GButton, GCheckbox, GInput, GSelect, HoverCard, Menu, gFocus } from "@/components/google/shell/ui";
import { COLUMN_BY_ID, metricValue, relativeChange, timeBucketLabel, toCsv, type DateRange } from "./lib/report";
import { DASH, formatChange, formatValue } from "./lib/format";
import { changeTone } from "./perf-chart";

// ---------------------------------------------------------------------------------------------
// Column model
// ---------------------------------------------------------------------------------------------

export interface ColumnDef<R> {
  id: string;
  header: string;
  description?: string;
  align?: "left" | "right";
  /** min width class */
  width?: string;
  /**
   * Let cell text wrap. Off by default: Google Ads keeps one line per row and scrolls horizontally.
   * Columns with a max width (ad / asset previews) wrap automatically.
   */
  wrap?: boolean;
  render: (row: R) => ReactNode;
  sortValue?: (row: R) => number | string | null;
  csv?: (row: R) => string;
  /** Metric column: renders for totals and segment rows too. */
  metric?: { id: string; get: (row: R) => Metrics; prev?: (row: R) => Metrics | null };
}

/** Metric columns from spec COLUMNS ids. */
export function metricColumns<R>(ids: readonly string[], get: (row: R) => Metrics, prev?: (row: R) => Metrics | null): ColumnDef<R>[] {
  const out: ColumnDef<R>[] = [];
  for (const id of ids) {
    const c = COLUMN_BY_ID.get(id);
    if (!c?.formula) continue;
    out.push({
      id,
      header: c.label,
      description: c.description,
      align: "right",
      render: (r) => <MetricCell id={id} m={get(r)} prev={prev ? prev(r) : null} />,
      sortValue: (r) => metricValue(id, get(r)),
      csv: (r) => formatValue(c.format, metricValue(id, get(r))),
      metric: { id, get, prev },
    });
  }
  return out;
}

export function MetricCell({ id, m, prev }: { id: string; m: Metrics; prev?: Metrics | null }) {
  const c = COLUMN_BY_ID.get(id);
  const v = metricValue(id, m);
  const text = formatValue(c?.format ?? "decimal", v);
  if (!prev) return <span className="tabular-nums">{text}</span>;
  const ch = relativeChange(v, metricValue(id, prev));
  return (
    <span className="block tabular-nums">
      {text}
      <span className={cn("block text-[11px]", changeTone(id, ch))}>{formatChange(ch)}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Preferences per table
// ---------------------------------------------------------------------------------------------

export interface TablePrefs {
  columns: string[];
  setColumns: (c: string[] | undefined) => void;
  segment: string | null;
  setSegment: (s: string | null) => void;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  sort: { id: string; dir: "asc" | "desc" } | null;
  setSort: (s: { id: string; dir: "asc" | "desc" } | null) => void;
  chartMetrics: string[];
  setChartMetrics: (m: string[]) => void;
  showChart: boolean;
  setShowChart: (v: boolean) => void;
}

export function useTablePrefs(tableId: string, defaults: { columns: readonly string[]; statusFilter?: string; chart?: string[] }): TablePrefs {
  const [columns, setColumns] = usePref<string[]>(`cols:${tableId}`, [...defaults.columns]);
  const [segment, setSegment] = usePref<string | null>(`seg:${tableId}`, null);
  const [statusFilter, setStatusFilter] = usePref<string>(`status:${tableId}`, defaults.statusFilter ?? "ALL_BUT_REMOVED");
  const [sort, setSort] = usePref<TablePrefs["sort"]>(`sort:${tableId}`, null);
  const [chartMetrics, setChartMetrics] = usePref<string[]>(`chart:${tableId}`, defaults.chart ?? ["clicks", "impressions", "avgCpc", "cost"]);
  const [showChart, setShowChart] = usePref<boolean>(`showChart:${tableId}`, true);
  // ui_columns_reset: Google resets to the default column set once per incident.
  useColumnsReset(`google.${tableId}.columns`, () => setColumns(undefined));
  return {
    columns,
    setColumns,
    segment,
    setSegment: (s) => setSegment(s),
    statusFilter,
    setStatusFilter: (s) => setStatusFilter(s),
    sort,
    setSort: (s) => setSort(s),
    chartMetrics,
    setChartMetrics: (m) => setChartMetrics(m),
    showChart,
    setShowChart: (v) => setShowChart(v),
  };
}

// ---------------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------------

export interface FilterField<R> {
  id: string;
  label: string;
  kind: "text" | "enum" | "number";
  options?: Array<{ id: string; label: string }>;
  get: (row: R) => string | number | null;
}

export interface ActiveFilter {
  id: string;
  op: "contains" | "not_contains" | "equals" | "gt" | "lt" | "in";
  value: string;
}

export function applyFilters<R>(rows: R[], fields: FilterField<R>[], filters: ActiveFilter[]): R[] {
  if (!filters.length) return rows;
  return rows.filter((r) =>
    filters.every((f) => {
      const field = fields.find((x) => x.id === f.id);
      if (!field) return true;
      const v = field.get(r);
      if (field.kind === "number") {
        const n = Number(f.value);
        if (!Number.isFinite(n)) return true;
        const x = typeof v === "number" ? v : Number(v);
        return f.op === "gt" ? x > n : f.op === "lt" ? x < n : x === n;
      }
      const s = String(v ?? "").toLowerCase();
      const q = f.value.toLowerCase();
      if (f.op === "in") return f.value.split("|").includes(String(v ?? ""));
      if (f.op === "equals") return s === q;
      if (f.op === "not_contains") return !s.includes(q);
      return s.includes(q);
    }),
  );
}

/** Metric filter fields for every metric column id given. */
export function metricFilterFields<R>(ids: readonly string[], get: (r: R) => Metrics): FilterField<R>[] {
  return ids.flatMap((id) => {
    const c = COLUMN_BY_ID.get(id);
    if (!c?.formula) return [];
    return [{ id: `m:${id}`, label: c.label, kind: "number" as const, get: (r: R) => {
      const v = metricValue(id, get(r));
      return v === null ? null : c.format === "percent" ? v * 100 : v;
    } }];
  });
}

export function FilterBar<R>({
  statusFilter,
  onStatusFilter,
  fields,
  filters,
  onFilters,
  showStatus = true,
}: {
  statusFilter?: string;
  onStatusFilter?: (s: string) => void;
  fields: FilterField<R>[];
  filters: ActiveFilter[];
  onFilters: (f: ActiveFilter[]) => void;
  showStatus?: boolean;
}) {
  const [editing, setEditing] = useState<FilterField<R> | null>(null);
  const [op, setOp] = useState<ActiveFilter["op"]>("contains");
  const [value, setValue] = useState("");
  const statusLabel = spec.STATUS_FILTERS.find((s) => s.id === statusFilter)?.label;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <ListFilter className="size-4 text-(--g-text-2)" aria-hidden="true" />
      {showStatus && statusFilter && onStatusFilter && (
        <Menu
          label="Status filter"
          items={spec.STATUS_FILTERS.map((s) => ({ label: s.label, checked: s.id === statusFilter, onSelect: () => onStatusFilter(s.id) }))}
          trigger={(p) => (
            <button type="button" {...p} className={cn("inline-flex h-8 items-center gap-1 rounded-full bg-(--g-primary-soft) px-3 text-[13px] font-medium text-(--g-nav-active-text)", gFocus)}>
              Status: {statusLabel}
            </button>
          )}
        />
      )}
      {filters.map((f, i) => {
        const field = fields.find((x) => x.id === f.id);
        const opLabel = { contains: "contains", not_contains: "doesn't contain", equals: "is", gt: ">", lt: "<", in: "is" }[f.op];
        const val = field?.kind === "enum" ? f.value.split("|").map((v) => field.options?.find((o) => o.id === v)?.label ?? v).join(", ") : f.value;
        return (
          <span key={i} className="inline-flex h-8 items-center gap-1 rounded-full bg-(--g-primary-soft) pl-3 pr-1 text-[13px] text-(--g-nav-active-text)">
            {field?.label ?? f.id} {opLabel} {val}
            <button type="button" aria-label="Remove filter" onClick={() => onFilters(filters.filter((_, j) => j !== i))} className={cn("rounded-full p-1 hover:bg-(--g-hover)", gFocus)}>
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        );
      })}
      <Menu
        label="Add filter"
        width="w-64"
        items={fields.map((f) => ({
          label: f.label,
          onSelect: () => {
            setEditing(f);
            setOp(f.kind === "number" ? "gt" : f.kind === "enum" ? "in" : "contains");
            setValue(f.kind === "enum" ? "" : "");
          },
        }))}
        trigger={(p) => (
          <button type="button" {...p} className={cn("inline-flex h-8 items-center rounded px-2 text-[13px] font-medium text-(--g-primary) hover:bg-(--g-primary-soft)", gFocus)}>
            Add filter
          </button>
        )}
      />
      {editing && (
        <form
          className="flex flex-wrap items-center gap-2 rounded-lg border border-(--g-border) bg-(--g-surface) p-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!value) return;
            onFilters([...filters, { id: editing.id, op, value }]);
            setEditing(null);
          }}
        >
          <span className="text-[13px] font-medium">{editing.label}</span>
          {editing.kind === "text" && (
            <GSelect aria-label="Operator" value={op} onChange={(e) => setOp(e.target.value as ActiveFilter["op"])}>
              <option value="contains">contains</option>
              <option value="not_contains">doesn&apos;t contain</option>
              <option value="equals">equals</option>
            </GSelect>
          )}
          {editing.kind === "number" && (
            <GSelect aria-label="Operator" value={op} onChange={(e) => setOp(e.target.value as ActiveFilter["op"])}>
              <option value="gt">&gt;</option>
              <option value="lt">&lt;</option>
              <option value="equals">=</option>
            </GSelect>
          )}
          {editing.kind === "enum" ? (
            <span className="flex flex-wrap gap-2">
              {editing.options?.map((o) => {
                const set = value ? value.split("|") : [];
                return (
                  <label key={o.id} className="flex items-center gap-1 text-[13px]">
                    <input type="checkbox" className="accent-(--g-primary)" checked={set.includes(o.id)} onChange={(e) => setValue((e.target.checked ? [...set, o.id] : set.filter((x) => x !== o.id)).join("|"))} />
                    {o.label}
                  </label>
                );
              })}
            </span>
          ) : (
            <GInput aria-label="Value" autoFocus className="w-40" value={value} onChange={(e) => setValue(e.target.value)} inputMode={editing.kind === "number" ? "decimal" : undefined} />
          )}
          <GButton type="submit" variant="primary" size="sm" disabled={!value}>
            Apply
          </GButton>
          <GButton variant="text" size="sm" onClick={() => setEditing(null)}>
            Cancel
          </GButton>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Toolbar buttons
// ---------------------------------------------------------------------------------------------

const toolBtn = cn("inline-flex h-9 flex-col items-center justify-center gap-0.5 rounded px-2 text-[11px] text-(--g-text-2) hover:bg-(--g-hover)", gFocus);

export function SegmentMenu({ value, onChange, allowed }: { value: string | null; onChange: (k: string | null) => void; allowed?: readonly string[] }) {
  const segs = spec.SEGMENTS.filter((s) => !allowed || allowed.includes(s.key));
  const groups = [...new Set(segs.map((s) => s.group))];
  return (
    <Menu
      label="Segment"
      align="end"
      width="w-64"
      items={[
        { label: "None", checked: value === null, onSelect: () => onChange(null) },
        ...groups.flatMap((g) => [{ heading: g }, ...segs.filter((s) => s.group === g).map((s) => ({ label: s.label, checked: value === s.key, onSelect: () => onChange(s.key) }))]),
      ]}
      trigger={(p) => (
        <button type="button" {...p} className={cn(toolBtn, value && "text-(--g-primary)")}>
          <Rows3 className="size-[18px]" aria-hidden="true" />
          Segment
        </button>
      )}
    />
  );
}

export function ColumnsButton({ tableId, columns, onChange, available, defaults }: { tableId: string; columns: string[]; onChange: (c: string[] | undefined) => void; available: readonly string[]; defaults: readonly string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={toolBtn} onClick={() => setOpen(true)}>
        <Columns3 className="size-[18px]" aria-hidden="true" />
        Columns
      </button>
      {open && <ColumnsDrawer key={tableId} columns={columns} onClose={() => setOpen(false)} onApply={(c) => onChange(c)} available={available} defaults={defaults} />}
    </>
  );
}

function ColumnsDrawer({ columns, onClose, onApply, available, defaults }: { columns: string[]; onClose: () => void; onApply: (c: string[] | undefined) => void; available: readonly string[]; defaults: readonly string[] }) {
  const [draft, setDraft] = useState<string[]>(columns.filter((c) => available.includes(c)));
  const [q, setQ] = useState("");
  const cols = spec.COLUMNS.filter((c) => available.includes(c.id) && c.label.toLowerCase().includes(q.toLowerCase()));
  const groups = [...new Set(cols.map((c) => c.group))];
  const move = (i: number, d: -1 | 1) => {
    const n = [...draft];
    const j = i + d;
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j]!, n[i]!];
    setDraft(n);
  };
  return (
    <Drawer
      open
      onClose={onClose}
      title="Modify columns"
      width="min(720px, 100vw)"
      footer={
        <>
          <GButton variant="text" onClick={() => setDraft([...defaults])}>
            Reset to default
          </GButton>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton
            variant="primary"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            Apply
          </GButton>
        </>
      }
    >
      <div className="grid gap-4 p-5 text-sm sm:grid-cols-[1fr_15rem]">
        <div>
          <div className="mb-3 flex flex-wrap gap-2">
            {spec.COLUMN_PRESETS.map((p) => (
              <GButton key={p.id} size="sm" onClick={() => setDraft(p.columns.filter((c) => available.includes(c)))}>
                {p.label}
              </GButton>
            ))}
          </div>
          <GInput placeholder="Search columns" aria-label="Search columns" value={q} onChange={(e) => setQ(e.target.value)} />
          {groups.map((g) => (
            <fieldset key={g} className="mt-3">
              <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-(--g-text-2)">{g}</legend>
              <div className="grid gap-x-3 sm:grid-cols-2">
                {cols
                  .filter((c) => c.group === g)
                  .map((c) => (
                    <label key={c.id} className="flex items-start gap-2 rounded px-1 py-1 hover:bg-(--g-hover)" title={c.description}>
                      <input type="checkbox" className="mt-0.5 accent-(--g-primary)" checked={draft.includes(c.id)} onChange={(e) => setDraft(e.target.checked ? [...draft, c.id] : draft.filter((x) => x !== c.id))} />
                      <span>{c.label}</span>
                    </label>
                  ))}
              </div>
            </fieldset>
          ))}
        </div>
        <div className="rounded-lg border border-(--g-border) p-2">
          <p className="px-1 pb-2 text-xs font-medium text-(--g-text-2)">Your columns ({draft.length})</p>
          <ol className="space-y-0.5">
            {draft.map((id, i) => (
              <li key={id} className="flex items-center gap-1 rounded px-1 py-0.5 hover:bg-(--g-hover)">
                <span className="min-w-0 flex-1 truncate">{COLUMN_BY_ID.get(id)?.label ?? id}</span>
                <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className={cn("rounded p-0.5 text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
                  <ArrowUp className="size-3.5" aria-hidden="true" />
                </button>
                <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className={cn("rounded p-0.5 text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
                  <ArrowDown className="size-3.5" aria-hidden="true" />
                </button>
                <button type="button" aria-label="Remove column" onClick={() => setDraft(draft.filter((x) => x !== id))} className={cn("rounded p-0.5 text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Drawer>
  );
}

export function DownloadButton<R>({ title, range, columns, rows }: { title: string; range: DateRange; columns: ColumnDef<R>[]; rows: R[] }) {
  const download = () => {
    const header = columns.map((c) => c.header);
    const body = rows.map((r) => columns.map((c) => (c.csv ? c.csv(r) : textOf(c.render(r)))));
    const blob = new Blob([toCsv(title, range, header, body)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^\w]+/g, "_")}_${range.from}_${range.to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Menu
      label="Download"
      align="end"
      items={[{ label: ".csv", hint: "Comma-separated values", onSelect: download }]}
      trigger={(p) => (
        <button type="button" {...p} className={toolBtn}>
          <Download className="size-[18px]" aria-hidden="true" />
          Download
        </button>
      )}
    />
  );
}

function textOf(n: ReactNode): string {
  if (n === null || n === undefined || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(textOf).join("");
  if (typeof n === "object" && "props" in n) return textOf((n as { props: { children?: ReactNode } }).props.children);
  return "";
}

// ---------------------------------------------------------------------------------------------
// Table
// ---------------------------------------------------------------------------------------------

export interface TotalRow {
  label: string;
  metrics: Metrics;
  prev?: Metrics | null;
  /** Non-metric cells by column id (e.g. budget total). */
  cells?: Record<string, ReactNode>;
}

export function DataTable<R>({
  rows,
  columns,
  rowKey,
  selectable = false,
  selected,
  onSelected,
  totals = [],
  segmentKey,
  segmentRows,
  sort,
  onSort,
  empty,
  stickyCols = 1,
  rowClassName,
  bulkActions,
}: {
  rows: R[];
  columns: ColumnDef<R>[];
  rowKey: (r: R) => string;
  selectable?: boolean;
  selected?: ReadonlySet<string>;
  onSelected?: (s: Set<string>) => void;
  totals?: TotalRow[];
  segmentKey?: string | null;
  segmentRows?: (r: R) => Array<[string, Metrics]> | undefined;
  sort?: { id: string; dir: "asc" | "desc" } | null;
  onSort?: (s: { id: string; dir: "asc" | "desc" } | null) => void;
  empty?: ReactNode;
  stickyCols?: number;
  rowClassName?: (r: R) => string | undefined;
  bulkActions?: ReactNode;
}) {
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.id === sort.id);
    if (!col?.sortValue) return rows;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = col.sortValue!(a);
      const y = col.sortValue!(b);
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (x < y ? -1 : 1) * dir;
    });
  }, [rows, columns, sort]);

  const sel = selected ?? new Set<string>();
  const allKeys = sorted.map(rowKey);
  const allSelected = allKeys.length > 0 && allKeys.every((k) => sel.has(k));
  const someSelected = allKeys.some((k) => sel.has(k));
  const segLabel = (b: string) => segmentLabel(segmentKey ?? "", b);
  const stickyClass = (i: number) => (i < stickyCols ? "sticky z-[1] bg-inherit" : "");

  return (
    <div className="relative">
      {selectable && sel.size > 0 && (
        <div className="sticky left-0 top-0 z-[3] flex flex-wrap items-center gap-2 bg-(--g-primary) px-4 py-1.5 text-sm text-(--g-on-primary)">
          <span className="font-medium">{sel.size} selected</span>
          <span className="flex flex-wrap items-center gap-1 [&_button]:text-(--g-on-primary)">{bulkActions}</span>
          <button type="button" onClick={() => onSelected?.(new Set())} className={cn("ml-auto rounded px-2 py-1 text-[13px] font-medium hover:bg-white/15", gFocus)}>
            Clear selection
          </button>
        </div>
      )}
      <HScroll>
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-(--g-border) bg-(--g-surface)">
              {selectable && (
                <th scope="col" className="sticky left-0 z-[2] w-10 bg-(--g-surface) px-3 py-2">
                  <GCheckbox
                    label="Select all rows"
                    checked={allSelected}
                    indeterminate={someSelected}
                    onChange={(v) => onSelected?.(v ? new Set(allKeys) : new Set())}
                  />
                </th>
              )}
              {columns.map((c, i) => {
                const active = sort?.id === c.id;
                const head = (
                  <button
                    type="button"
                    disabled={!c.sortValue || !onSort}
                    onClick={() => onSort?.(active ? (sort!.dir === "desc" ? { id: c.id, dir: "asc" } : null) : { id: c.id, dir: c.metric ? "desc" : "asc" })}
                    className={cn("inline-flex items-center gap-0.5 rounded text-left font-medium text-(--g-text-2) enabled:hover:text-(--g-text)", c.align === "right" && "flex-row-reverse text-right", gFocus)}
                  >
                    <span className="underline decoration-dotted decoration-transparent underline-offset-4 hover:decoration-(--g-text-3)">{c.header}</span>
                    {active && (sort!.dir === "desc" ? <ArrowDown className="size-3.5" aria-hidden="true" /> : <ArrowUp className="size-3.5" aria-hidden="true" />)}
                  </button>
                );
                return (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn("whitespace-nowrap bg-(--g-surface) px-3 py-2 align-bottom", c.align === "right" ? "text-right" : "text-left", c.width, i < stickyCols && "sticky z-[2]")}
                    style={i < stickyCols ? { left: selectable ? 40 : 0 } : undefined}
                  >
                    {c.description ? (
                      <HoverCard content={<span className="block text-(--g-text-2)">{c.description}</span>} width="w-64">
                        {head}
                      </HoverCard>
                    ) : (
                      head
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={columns.length + (selectable ? 1 : 0)} className="px-4 py-12 text-center text-sm text-(--g-text-2)">
                  {empty ?? "No data to show"}
                </td>
              </tr>
            )}
            {sorted.map((r) => {
              const k = rowKey(r);
              const segs = segmentKey && segmentRows ? segmentRows(r) : undefined;
              const isSel = sel.has(k);
              return (
                <Fragment key={k}>
                  <tr className={cn("border-b border-(--g-border) hover:bg-(--g-surface-2)", isSel ? "bg-(--g-primary-soft)" : "bg-(--g-surface)", rowClassName?.(r))}>
                    {selectable && (
                      <td className="sticky left-0 z-[1] w-10 bg-inherit px-3 py-2 align-top">
                        <GCheckbox
                          label="Select row"
                          checked={isSel}
                          onChange={(v) => {
                            const n = new Set(sel);
                            if (v) n.add(k);
                            else n.delete(k);
                            onSelected?.(n);
                          }}
                        />
                      </td>
                    )}
                    {columns.map((c, i) => (
                      <td key={c.id} className={cn("px-3 py-2 align-top", c.align === "right" ? "text-right" : "text-left", c.width, !(c.wrap || c.width?.includes("max-w")) && "whitespace-nowrap", stickyClass(i))} style={i < stickyCols ? { left: selectable ? 40 : 0 } : undefined}>
                        {c.render(r)}
                      </td>
                    ))}
                  </tr>
                  {segs?.map(([bucket, m]) => (
                    <tr key={`${k}:${bucket}`} className="border-b border-(--g-border) bg-(--g-surface-2)/60 text-(--g-text-2)">
                      {selectable && <td />}
                      {columns.map((c, i) => (
                        <td key={c.id} className={cn("whitespace-nowrap px-3 py-1.5", c.align === "right" ? "text-right" : "text-left")}>
                          {c.metric ? <MetricCell id={c.metric.id} m={m} /> : i === 0 ? <span className="pl-4">{segLabel(bucket)}</span> : null}
                        </td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
          {totals.length > 0 && (
            <tfoot>
              {totals.map((t) => (
                <tr key={t.label} className="border-b border-(--g-border) bg-(--g-surface-2) font-medium">
                  {selectable && <td className="sticky left-0 bg-inherit" />}
                  {columns.map((c, i) => (
                    <td key={c.id} className={cn("whitespace-nowrap px-3 py-2", c.align === "right" ? "text-right" : "text-left", i < stickyCols && "sticky z-[1] bg-inherit")} style={i < stickyCols ? { left: selectable ? 40 : 0 } : undefined}>
                      {c.metric ? <MetricCell id={c.metric.id} m={t.metrics} prev={t.prev ?? null} /> : i === 0 ? t.label : (t.cells?.[c.id] ?? null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tfoot>
          )}
        </table>
      </HScroll>
    </div>
  );
}

/** Horizontal scroller with a right-edge fade while more columns are off-screen. */
function HScroll({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const update = useCallback(() => {
    const el = ref.current;
    if (el) setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      ro?.disconnect();
    };
  }, [update]);
  return (
    <div className="relative">
      <div ref={ref} className="overflow-x-auto">
        {children}
      </div>
      <div aria-hidden="true" className={cn("pointer-events-none absolute inset-y-0 right-0 z-[3] w-8 bg-gradient-to-l from-(--g-surface) to-transparent transition-opacity", more ? "opacity-100" : "opacity-0")} />
    </div>
  );
}

export function segmentLabel(key: string, bucket: string): string {
  if (!key) return bucket;
  if (key.startsWith("date:")) return timeBucketLabel(bucket, key);
  if (key === "device") return spec.DEVICES.find((d) => d.id === bucket)?.label ?? bucket;
  if (key === "network") return (spec.NETWORK_SEGMENT_LABELS as Record<string, string>)[bucket] ?? bucket;
  if (key === "slot") return (spec.SLOT_SEGMENT_LABELS as Record<string, string>)[bucket] ?? bucket;
  if (key === "hour") return `${bucket}:00`;
  if (key === "customerType") return bucket === "NEW" ? "New customers" : bucket === "RETURNING" ? "Returning customers" : "Unknown";
  if (key === "conversionCategory") return spec.CONVERSION_CATEGORIES[bucket as keyof typeof spec.CONVERSION_CATEGORIES]?.action ?? bucket;
  if (key === "adFormat") return bucket.toLowerCase().replace(/_/g, " ");
  return bucket || DASH;
}
