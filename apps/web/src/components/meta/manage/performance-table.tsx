"use client";
// The Ads Manager performance table: checkbox, on/off toggle, Name (with hover actions View charts /
// Edit / Duplicate / Pin), Delivery, then the preset's columns; breakdown sub-rows; comparison
// values; sortable headers; a totals row ("Results from N campaigns"). OWNER: meta ui-manage.

import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, BarChart3, Copy, ImageIcon, Lightbulb, Pencil, Pin, PinOff } from "lucide-react";
import type { SimState } from "@paperbid/engine";
import { cn } from "@/components/ui/cn";
import { metaSpec, type MetaAd } from "@/lib/meta/manage/engine";
import type { TableRow } from "@/lib/meta/manage/rows";
import { metricColumn, pctChange, type Agg } from "@/lib/meta/manage/insights";
import { DASH, fmtDate, fmtMetric, fmtPctChange } from "@/lib/meta/manage/format";
import { metaHref } from "@/lib/meta/manage/account";
import { MBadge, MCheckbox, MHoverCard, MToggle } from "./ui";
import { DeliveryCell } from "./delivery-cell";
import { BudgetCell } from "./budget-cell";

type Lvl = "campaign" | "adset" | "ad";

export interface SortState {
  col: string;
  dir: "asc" | "desc";
}

export interface TableData {
  rows: TableRow[];
  aggs: Map<string, Agg>;
  prev: Map<string, Agg> | null;
  breakdownRows: Map<string, Agg[]> | null;
  total: Agg;
  prevTotal: Agg | null;
}

const COL = new Map(metaSpec.COLUMNS.map((c) => [c.id, c]));
const SETUP = new Set(["name", "delivery", "actions", "bid_strategy", "budget", "attribution_setting", "end_time", "schedule", "objective", "performance_goal", "created", "last_edited", "last_significant_edit", "campaign_id", "adset_id", "ad_id", "quality_ranking", "engagement_rate_ranking", "conversion_rate_ranking"]);
const RIGHT = (id: string) => !SETUP.has(id) || id === "budget";

const NOUN: Record<Lvl, [string, string]> = { campaign: ["campaign", "campaigns"], adset: ["ad set", "ad sets"], ad: ["ad", "ads"] };

/** Sort value for a row and column. */
export function sortValue(row: TableRow, col: string, agg: Agg | undefined): number | string {
  switch (col) {
    case "name":
      return row.name.toLowerCase();
    case "delivery":
      return row.delivery.label;
    case "budget":
      return row.budget.amount ?? -1;
    case "end_time":
      return row.endTime ?? "9999";
    case "created":
      return row.createdAt;
    case "last_edited":
      return row.updatedAt;
    case "bid_strategy":
      return row.bidStrategy;
    case "attribution_setting":
      return row.attribution;
    case "objective":
      return row.objective;
    case "performance_goal":
      return row.performanceGoal;
    default:
      return metricColumn(col, agg) ?? -1;
  }
}

function MetricCell({ col, agg, prev, row }: { col: string; agg: Agg | undefined; prev: Agg | undefined | null; row?: TableRow }) {
  const def = COL.get(col);
  const v = metricColumn(col, agg);
  let sub: string | null = null;
  if (col === "results") {
    if (agg && agg.resultLabels.length > 1) return <span className="text-[12px] text-(--m-ink-3)">Multiple conversions</span>;
    sub = agg?.resultSpec?.label ?? (row?.adSet ? metaSpec.PERFORMANCE_GOALS[row.adSet.performanceGoal]?.resultLabel ?? null : null);
    if (sub?.startsWith("(")) sub = null;
  }
  if (col === "cost_per_result") {
    if (agg && agg.resultLabels.length > 1) return <span className="text-[12px] text-(--m-ink-3)">Multiple conversions</span>;
    sub = agg?.resultSpec?.costLabel ?? null;
  }
  const pv = prev !== null ? metricColumn(col, prev ?? undefined) : null;
  const change = prev !== null ? pctChange(v, pv) : null;
  return (
    <span className="flex flex-col items-end whitespace-nowrap">
      <span className="tabular-nums">{fmtMetric(def?.format ?? "int", v)}</span>
      {sub && v !== null && <span className="max-w-[140px] truncate text-[11px] text-(--m-ink-3)">{sub}</span>}
      {prev !== null && (
        <span className="text-[11px] text-(--m-ink-3) tabular-nums" title={`Previous period: ${fmtMetric(def?.format ?? "int", pv)}`}>
          {fmtMetric(def?.format ?? "int", pv)} <span className={cn(change !== null && change > 0 ? "text-(--m-green)" : change !== null && change < 0 ? "text-(--m-red)" : "")}>{fmtPctChange(change)}</span>
        </span>
      )}
    </span>
  );
}

function Thumb({ state, row }: { state: SimState; row: TableRow }) {
  if (row.level !== "ad") return null;
  const ad = row.entity as MetaAd;
  const m = ad.creative?.media?.[0] ?? ad.creative?.carousel?.cards[0]?.media;
  const src = m ? (m.kind === "image" ? state.meta.images[m.id]?.src : state.meta.videos[m.id]?.thumbnailSrc) : null;
  return (
    <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded border border-(--m-rule-2) bg-(--m-hover)">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        <ImageIcon className="size-4 text-(--m-ink-3)" aria-hidden="true" />
      )}
    </span>
  );
}

function SetupCell({ col, row, state, accountId, recCount }: { col: string; row: TableRow; state: SimState; accountId: string; recCount: number }) {
  switch (col) {
    case "delivery":
      return <DeliveryCell row={row} accountId={accountId} />;
    case "budget":
      return <BudgetCell row={row} />;
    case "bid_strategy":
      return (
        <span title={row.bidStrategy} className={cn("block max-w-[200px] truncate whitespace-nowrap", row.bidStrategy.startsWith("Using") && "text-[12px] text-(--m-ink-3)")}>
          {row.bidStrategy}
        </span>
      );
    case "attribution_setting":
      return (
        <span title={row.attribution} className="block max-w-[200px] truncate text-[12px] whitespace-nowrap">
          {row.attribution}
        </span>
      );
    case "end_time":
      return <span>{row.endTime ? fmtDate(row.endTime) : "Ongoing"}</span>;
    case "schedule":
      return <span className="text-[12px] whitespace-nowrap">{row.startTime ? `${fmtDate(row.startTime)} - ${row.endTime ? fmtDate(row.endTime) : "Ongoing"}` : DASH}</span>;
    case "objective":
      return <span>{row.objective}</span>;
    case "performance_goal":
      return <span className="block max-w-[180px] text-[12px] leading-snug">{row.performanceGoal}</span>;
    case "created":
      return <span>{fmtDate(row.createdAt)}</span>;
    case "last_edited":
      return <span>{fmtDate(row.updatedAt)}</span>;
    case "last_significant_edit":
      return <span>{row.lastSignificantEdit ? fmtDate(row.lastSignificantEdit) : DASH}</span>;
    case "campaign_id":
      return <span className="font-mono text-[12px]">{row.campaignId}</span>;
    case "adset_id":
      return <span className="font-mono text-[12px]">{row.adSetId ?? DASH}</span>;
    case "ad_id":
      return <span className="font-mono text-[12px]">{row.level === "ad" ? row.id : DASH}</span>;
    case "quality_ranking":
    case "engagement_rate_ranking":
    case "conversion_rate_ranking": {
      if (row.level !== "ad") return <span className="text-(--m-ink-3)">{DASH}</span>;
      const r = (row.published as MetaAd).rankings;
      const key = col === "quality_ranking" ? r?.quality : col === "engagement_rate_ranking" ? r?.engagementRate : r?.conversionRate;
      return <span className="text-[12px]">{key ? metaSpec.RANKING_LABELS[key] : DASH}</span>;
    }
    case "actions": {
      const issues = row.issues.filter((i) => i.severity !== "info").length;
      if (!recCount && !issues) return <span className="text-(--m-ink-3)">{DASH}</span>;
      return (
        <Link href={metaHref("/meta/adsmanager/opportunities", accountId)} className="m-focus inline-flex items-center gap-1 rounded text-[12px] font-semibold text-(--m-blue) hover:underline">
          <Lightbulb className="size-3.5" aria-hidden="true" />
          {recCount ? `${recCount} recommendation${recCount === 1 ? "" : "s"}` : `${issues} issue${issues === 1 ? "" : "s"}`}
        </Link>
      );
    }
    default:
      void state;
      return <span>{DASH}</span>;
  }
}

export function PerformanceTable({
  state,
  accountId,
  level,
  columns,
  data,
  selected,
  pinned,
  sort,
  onSort,
  onSelect,
  onSelectAll,
  onToggle,
  onOpen,
  onEdit,
  onDuplicate,
  onCharts,
  onPin,
  breakdownLabel,
  emptyState,
  recCounts,
}: {
  state: SimState;
  accountId: string;
  level: Lvl;
  columns: string[];
  data: TableData;
  selected: string[];
  pinned: string[];
  sort: SortState;
  onSort: (col: string) => void;
  onSelect: (id: string, on: boolean) => void;
  onSelectAll: (on: boolean) => void;
  onToggle: (row: TableRow, on: boolean) => void;
  onOpen: (row: TableRow) => void;
  onEdit: (row: TableRow) => void;
  onDuplicate: (row: TableRow) => void;
  onCharts: (row: TableRow) => void;
  onPin: (row: TableRow) => void;
  breakdownLabel: string | null;
  emptyState: React.ReactNode;
  recCounts: Map<string, number>;
}) {
  const cols = columns.filter((c) => c !== "name" && c !== "delivery");
  const showDelivery = columns.includes("delivery");
  const allSel = data.rows.length > 0 && data.rows.every((r) => selected.includes(r.id));
  const someSel = data.rows.some((r) => selected.includes(r.id));
  const comparing = data.prev !== null;
  const th = (id: string, label: string, extra?: string) => {
    const active = sort.col === id;
    const def = COL.get(id);
    return (
      <th key={id} scope="col" className={cn("border-b border-(--m-rule) bg-(--m-card-2) px-3 py-2 text-[12px] font-semibold whitespace-nowrap text-(--m-ink-2)", RIGHT(id) ? "text-right" : "text-left", extra)}>
        <MHoverCard width={260} content={<div><p className="font-semibold">{def?.label ?? label}</p><p className="mt-1 text-[12px] text-(--m-ink-2)">{def?.description}</p></div>}>
          <button type="button" onClick={() => onSort(id)} className={cn("m-focus inline-flex items-center gap-1 rounded hover:text-(--m-ink)", active && "text-(--m-ink)")}>
            {label}
            {active && (sort.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
          </button>
        </MHoverCard>
      </th>
    );
  };
  const [one, many] = NOUN[level];
  const empty = data.rows.length === 0;
  return (
    <div className="relative overflow-hidden rounded-lg border border-(--m-rule) bg-(--m-card)">
    <ScrollFade>
    <div className="m-scroll relative overflow-auto" style={{ maxHeight: "calc(100dvh - 280px)", minHeight: empty ? undefined : 240 }}>
      <table className="w-full border-separate border-spacing-0 text-[13px]">
        <thead className="sticky top-0 z-20">
          <tr>
            <th scope="col" className="sticky left-0 z-30 w-10 border-b border-(--m-rule) bg-(--m-card-2) px-3 py-2">
              <MCheckbox checked={allSel} indeterminate={someSel} onChange={onSelectAll} label={`Select all ${many}`} />
            </th>
            <th scope="col" className="sticky left-10 z-30 w-14 border-b border-(--m-rule) bg-(--m-card-2) px-2 py-2 text-left text-[12px] font-semibold text-(--m-ink-2)">
              Off / On
            </th>
            {th("name", level === "campaign" ? "Campaign" : level === "adset" ? "Ad set" : "Ad", "sticky left-24 z-30 min-w-[220px] border-r border-r-(--m-rule-2)")}
            {showDelivery && th("delivery", "Delivery")}
            {cols.map((c) => th(c, COL.get(c)?.label ?? c))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row) => {
            const agg = data.aggs.get(row.id);
            const prev = comparing ? (data.prev!.get(row.id) ?? undefined) : null;
            const sel = selected.includes(row.id);
            const dead = row.configuredStatus === "DELETED" || row.configuredStatus === "ARCHIVED";
            const sub = data.breakdownRows?.get(row.id) ?? [];
            const cellBg = sel ? "bg-(--m-sel)" : "bg-(--m-card) group-hover/row:bg-(--m-hover)";
            return (
              <Fragment key={row.id}>
                <tr className={cn("group/row", dead && "opacity-60")}>
                  <td className={cn("sticky left-0 z-10 border-b border-(--m-rule-2) px-3 py-2 align-top", cellBg)}>
                    <MCheckbox checked={sel} onChange={(v) => onSelect(row.id, v)} label={`Select ${row.name}`} className="mt-0.5" />
                  </td>
                  <td className={cn("sticky left-10 z-10 border-b border-(--m-rule-2) px-2 py-2 align-top", cellBg)}>
                    <MToggle
                      checked={row.configuredStatus === "ACTIVE"}
                      disabled={dead}
                      label={row.configuredStatus === "ACTIVE" ? `Turn off ${row.name}` : `Turn on ${row.name}`}
                      onChange={(v) => onToggle(row, v)}
                    />
                  </td>
                  <td className={cn("sticky left-24 z-10 max-w-[320px] min-w-[220px] border-r border-b border-r-(--m-rule-2) border-b-(--m-rule-2) px-3 py-2 align-top", cellBg)}>
                    <div className="flex items-start gap-2">
                      <Thumb state={state} row={row} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {pinned.includes(row.id) && <Pin className="size-3 shrink-0 text-(--m-blue)" aria-label="Pinned" />}
                          <button type="button" onClick={() => onOpen(row)} className="m-focus truncate rounded text-left font-semibold text-(--m-blue) hover:underline">
                            {row.name || "Untitled"}
                          </button>
                          {row.isNew && <MBadge tone="gray">Draft</MBadge>}
                        </div>
                        <div className="mt-0.5 flex h-4 items-center gap-2 text-[12px] text-(--m-ink-3) opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
                          <button type="button" onClick={() => onCharts(row)} className="m-focus inline-flex items-center gap-1 rounded hover:text-(--m-blue)">
                            <BarChart3 className="size-3" aria-hidden="true" /> View charts
                          </button>
                          <button type="button" disabled={row.configuredStatus === "DELETED"} onClick={() => onEdit(row)} className="m-focus inline-flex items-center gap-1 rounded hover:text-(--m-blue) disabled:opacity-40">
                            <Pencil className="size-3" aria-hidden="true" /> Edit
                          </button>
                          <button type="button" disabled={row.configuredStatus === "DELETED"} onClick={() => onDuplicate(row)} className="m-focus inline-flex items-center gap-1 rounded hover:text-(--m-blue) disabled:opacity-40">
                            <Copy className="size-3" aria-hidden="true" /> Duplicate
                          </button>
                          <button type="button" onClick={() => onPin(row)} className="m-focus inline-flex items-center gap-1 rounded hover:text-(--m-blue)">
                            {pinned.includes(row.id) ? <PinOff className="size-3" aria-hidden="true" /> : <Pin className="size-3" aria-hidden="true" />}
                            {pinned.includes(row.id) ? "Unpin" : "Pin"}
                          </button>
                        </div>
                        {level !== "campaign" && row.campaign && <div className="truncate text-[11px] text-(--m-ink-3)">{level === "ad" && row.adSet ? row.adSet.name : row.campaign.name}</div>}
                      </div>
                    </div>
                  </td>
                  {showDelivery && (
                    <td className={cn("border-b border-(--m-rule-2) px-3 py-2 align-top", cellBg)}>
                      <SetupCell col="delivery" row={row} state={state} accountId={accountId} recCount={0} />
                    </td>
                  )}
                  {cols.map((c) => (
                    <td key={c} className={cn("border-b border-(--m-rule-2) px-3 py-2 align-top", RIGHT(c) ? "text-right whitespace-nowrap" : "text-left", cellBg)}>
                      {SETUP.has(c) ? <SetupCell col={c} row={row} state={state} accountId={accountId} recCount={recCounts.get(row.id) ?? 0} /> : <MetricCell col={c} agg={agg} prev={prev} row={row} />}
                    </td>
                  ))}
                </tr>
                {sub.map((b) => (
                  <tr key={b.key} className="bg-(--m-card-2)">
                    <td className="sticky left-0 z-10 border-b border-(--m-rule-2) bg-(--m-card-2)" />
                    <td className="sticky left-10 z-10 border-b border-(--m-rule-2) bg-(--m-card-2)" />
                    <td className="sticky left-24 z-10 border-r border-b border-r-(--m-rule-2) border-b-(--m-rule-2) bg-(--m-card-2) px-3 py-1.5 pl-14 text-[12px] text-(--m-ink-2)">
                      {breakdownLabel}: <span className="font-semibold text-(--m-ink)">{prettyBucket(b.bucket ?? "")}</span>
                    </td>
                    {showDelivery && <td className="border-b border-(--m-rule-2)" />}
                    {cols.map((c) => (
                      <td key={c} className="border-b border-(--m-rule-2) px-3 py-1.5 text-right text-[12px]">
                        {SETUP.has(c) ? null : <MetricCell col={c} agg={b} prev={null} />}
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            );
          })}
        </tbody>
        {data.rows.length > 0 && (
          <tfoot className="sticky bottom-0 z-20">
            <tr>
              <td className="sticky left-0 z-10 border-t border-(--m-rule) bg-(--m-card-2)" />
              <td className="sticky left-10 z-10 border-t border-(--m-rule) bg-(--m-card-2)" />
              <td className="sticky left-24 z-10 border-t border-r border-(--m-rule) border-r-(--m-rule-2) bg-(--m-card-2) px-3 py-2">
                <span className="block font-semibold">
                  Results from {data.rows.length} {data.rows.length === 1 ? one : many}
                </span>
                <span className="block text-[11px] text-(--m-ink-3)">Excludes deleted items</span>
              </td>
              {showDelivery && <td className="border-t border-(--m-rule) bg-(--m-card-2)" />}
              {cols.map((c) => (
                <td key={c} className="border-t border-(--m-rule) bg-(--m-card-2) px-3 py-2 text-right font-semibold whitespace-nowrap">
                  {SETUP.has(c) ? null : (
                    <span className="flex flex-col items-end">
                      <MetricCell col={c} agg={data.total} prev={data.prevTotal} />
                      {c === "reach" && <span className="text-[11px] font-normal text-(--m-ink-3)">Accounts Center accounts</span>}
                      {c === "frequency" && <span className="text-[11px] font-normal text-(--m-ink-3)">Per Accounts Center account</span>}
                      {c === "spend" && <span className="text-[11px] font-normal text-(--m-ink-3)">Total spent</span>}
                      {c === "impressions" && <span className="text-[11px] font-normal text-(--m-ink-3)">Total</span>}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
    </ScrollFade>
      {/* Empty state lives outside the horizontal scroller so it is centered in the visible card,
          not across the full (wider than the phone) table width. */}
      {empty && <div className="border-t border-(--m-rule-2) px-4 py-14">{emptyState}</div>}
    </div>
  );
}

/** Right-edge fade that hints more columns are off-screen; hides once scrolled to the end. */
function ScrollFade({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const update = useCallback(() => {
    const el = ref.current?.firstElementChild as HTMLElement | null | undefined;
    if (!el) return;
    setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);
  useEffect(() => {
    const el = ref.current?.firstElementChild as HTMLElement | null | undefined;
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
    <div ref={ref} className="relative">
      {children}
      <div aria-hidden="true" className={cn("pointer-events-none absolute inset-y-0 right-0 z-40 w-8 bg-gradient-to-l from-(--m-card) to-transparent transition-opacity", more ? "opacity-100" : "opacity-0")} />
    </div>
  );
}

const GENDER: Record<string, string> = { female: "Women", male: "Men", unknown: "Unknown" };
function prettyBucket(b: string): string {
  if (b.includes("..")) {
    const [s, e] = b.split("..");
    return `${fmtDate(s)} - ${fmtDate(e)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(b)) return fmtDate(b);
  if (/^\d{4}-\d{2}$/.test(b)) return new Date(`${b}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  return b
    .split(" · ")
    .map((p) => GENDER[p] ?? metaSpec.PLACEMENTS[p as keyof typeof metaSpec.PLACEMENTS]?.label ?? p.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()))
    .join(" · ");
}
