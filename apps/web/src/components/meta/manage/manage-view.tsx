"use client";
// Ads Manager main view (Campaigns / Ad sets / Ads tabs). OWNER: meta ui-manage.
// Behaviors mirrored from Ads Manager (verified 2026-11):
// - Selection carries over: selecting campaigns filters the Ad sets and Ads tabs ("Ad sets for 1
//   Campaign"); URL params selected_campaign_ids / selected_adset_ids / selected_ad_ids like
//   adsmanager.facebook.com. Clicking a name drills into the next level.
// - Toolbar: + Create, Duplicate, Edit, A/B test, More; right: Columns, Breakdown, Reports, charts.
// - On/off toggle applies immediately; inline budget edits and the Edit panel save drafts.
// - Reporting: date presets (Last 7 days excludes today), Compare, Results per objective, totals row,
//   reporting delays, and chaos UI glitches (stale data, blank table, columns reset, toast errors).

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { BarChart3, ChevronDown, Copy, Download, FlaskConical, MoreHorizontal, Pencil, Plus, RefreshCw, X } from "lucide-react";
import { catalog } from "@paperbid/engine";
import { useSimState } from "@/lib/sim/provider";
import { metaHref, useMetaAccountId, useSetParams } from "@/lib/meta/manage/account";
import { activeIncidents, metaSpec } from "@/lib/meta/manage/engine";
import { buildRows, type TableRow } from "@/lib/meta/manage/rows";
import { aggregate, byKey, total, type Agg } from "@/lib/meta/manage/insights";
import { fmtDateTime } from "@/lib/meta/manage/format";
import { useBlankTable, useColumnsReset, useStaleValue } from "@/components/glitch";
import { cn } from "@/components/ui/cn";
import { MButton, MDialog, MIconButton, MMenu, MMenuItem, MMenuSep, MNotice, MTabs } from "./ui";
import { DatePicker, resolveSelection, type DateSelection } from "./date-picker";
import { BUILTIN_SETS, ColumnsMenu, type ColumnSet } from "./columns-menu";
import { BreakdownMenu, breakdownLabel } from "./breakdown-menu";
import { DELIVERY_FILTERS, EMPTY_FILTERS, FilterBar, type TableFilters } from "./filter-bar";
import { PerformanceTable, sortValue, type SortState, type TableData } from "./performance-table";
import { MetaPublishBar } from "./publish-bar";
import { EditDrawer, type EditLevel, type EditSelection } from "./edit-drawer";
import { DuplicateDialog } from "./duplicate-dialog";
import { ChartsPanel } from "./charts-panel";
import { CoachTip } from "./coaching";
import { useMetaCommand } from "./use-meta-command";
import { downloadCsv } from "./csv";
import { CreateCampaignDialog } from "@/components/meta/create/create-campaign-dialog";

type Lvl = EditLevel;
const TAB_PATH: Record<Lvl, string> = { campaign: "/meta/adsmanager/manage/campaigns", adset: "/meta/adsmanager/manage/adsets", ad: "/meta/adsmanager/manage/ads" };
const PARAM: Record<Lvl, string> = { campaign: "selected_campaign_ids", adset: "selected_adset_ids", ad: "selected_ad_ids" };
const NOUN: Record<Lvl, [string, string]> = { campaign: ["campaign", "campaigns"], adset: ["ad set", "ad sets"], ad: ["ad", "ads"] };
const TITLE: Record<Lvl, string> = { campaign: "Campaigns", adset: "Ad sets", ad: "Ads" };

const csv = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

function hasCommand(name: string): boolean {
  try {
    return catalog().some((c) => c.kind === "command" && c.name === name);
  } catch {
    return false;
  }
}

export function ManageView({ level }: { level: Lvl }) {
  const accountId = useMetaAccountId();
  if (!accountId) return null;
  return <ManageInner key={accountId} level={level} accountId={accountId} />;
}

function ManageInner({ level, accountId }: { level: Lvl; accountId: string }) {
  const state = useSimState()!;
  const run = useMetaCommand();
  const router = useRouter();
  const params = useSearchParams();
  const setParams = useSetParams();
  const settings = state.meta.accounts[accountId];
  const prefs = settings?.tablePrefs;

  const selCampaigns = csv(params.get(PARAM.campaign));
  const selAdSets = csv(params.get(PARAM.adset));
  const selAds = csv(params.get(PARAM.ad));
  const selectedHere = level === "campaign" ? selCampaigns : level === "adset" ? selAdSets : selAds;

  // ---- table preferences (persisted like Ads Manager per account) -----------------------
  const savedSets: ColumnSet[] = useMemo(
    () => Object.values(state.meta.columnPresets).filter((p) => p.accountId === accountId).map((p) => ({ id: p.id, label: p.name, columns: p.columns, saved: true })),
    [state.meta.columnPresets, accountId],
  );
  const initialSet = BUILTIN_SETS.find((s) => s.id === prefs?.columnPresetId) ?? savedSets.find((s) => s.id === prefs?.columnPresetId) ?? BUILTIN_SETS[0]!;
  const [columnSet, setColumnSet] = useState<ColumnSet>(initialSet);
  const [dateSel, setDateSel] = useState<DateSelection>({ preset: prefs?.datePreset ?? metaSpec.DEFAULT_DATE_PRESET, custom: null, compare: false });
  const [breakdown, setBreakdown] = useState<string | null>(prefs?.breakdown ?? null);
  const [filters, setFilters] = useState<TableFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<SortState>({ col: "created", dir: "desc" });
  const [pinned, setPinned] = useState<string[]>([]);
  const [charts, setCharts] = useState<{ ids?: string[]; title: string } | null>(null);
  const openOnLoad = params.get("edit") === "1" && selectedHere.length > 0;
  const [edit, setEdit] = useState<EditSelection | null>(() => (openOnLoad ? { level, ids: selectedHere } : null));
  const [editMode, setEditMode] = useState<"create" | "edit">(() => (openOnLoad && params.get("new") === "1" ? "create" : "edit"));
  const [dup, setDup] = useState<{ level: Lvl; ids: string[] } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const canSavePrefs = useMemo(() => hasCommand("meta.adAccount.updateSettings"), []);

  const savePrefs = useCallback(
    (p: Partial<{ columnPresetId: string; datePreset: string; breakdown: string | null; attributionComparison: boolean }>) => {
      if (!canSavePrefs || !prefs) return;
      void run({ type: "meta.adAccount.updateSettings", payload: { accountId, tablePrefs: { ...prefs, ...p } } }, { silentError: true, surface: "meta.prefs.save" });
    },
    [canSavePrefs, prefs, run, accountId],
  );

  // Glitch: ui_columns_reset sets the preset back to Performance once per incident.
  useColumnsReset(`meta.${level}.columns`, () => setColumnSet(BUILTIN_SETS[0]!), accountId);
  const blank = useBlankTable(`meta.${level}.table`, accountId);

  // Arriving with ?edit=1 (e.g. after the create dialog) opens the edit panel; then drop the param.
  useEffect(() => {
    if (params.get("edit") === "1") setParams({ edit: null, new: null }, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- data -------------------------------------------------------------------------------
  const { range, prev } = resolveSelection(dateSel, state.now, state.startedAt);
  const selCKey = selCampaigns.join();
  const selSKey = selAdSets.join();
  const prevSince = prev?.since;
  const liveData = useMemo<TableData>(() => {
    const rowsAll = buildRows(state, {
      accountId,
      level,
      campaignIds: level !== "campaign" ? selCampaigns : undefined,
      adSetIds: level === "ad" ? selAdSets : undefined,
      includeDeleted: filters.includeDeleted || filters.delivery.includes("deleted"),
    });
    const aggList = aggregate(state, { accountId, level, range, includeDeleted: true });
    const aggs = byKey(aggList);
    const prevAggs = prev ? byKey(aggregate(state, { accountId, level, range: prev, includeDeleted: true })) : null;
    const search = filters.search.toLowerCase();
    const statusSet = new Set(filters.delivery.flatMap((d) => DELIVERY_FILTERS.find((f) => f.id === d)?.statuses ?? []));
    let rows = rowsAll.filter((r) => {
      if (search && !r.name.toLowerCase().includes(search) && !r.id.includes(search)) return false;
      if (statusSet.size && !statusSet.has(r.delivery.status)) return false;
      if (filters.objectives.length && !(r.campaign && filters.objectives.includes(r.campaign.objective))) return false;
      if (filters.hadDelivery && !((aggs.get(r.id)?.metrics.spend ?? 0) > 0)) return false;
      return true;
    });
    rows = rows.sort((a, b) => {
      const pa = pinned.includes(a.id) ? 0 : 1;
      const pb = pinned.includes(b.id) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const va = sortValue(a, sort.col, aggs.get(a.id));
      const vb = sortValue(b, sort.col, aggs.get(b.id));
      const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return sort.dir === "asc" ? c : -c;
    });
    let breakdownRows: Map<string, Agg[]> | null = null;
    if (breakdown) {
      breakdownRows = new Map();
      for (const a of aggregate(state, { accountId, level, range, breakdown, includeDeleted: true })) {
        const list = breakdownRows.get(a.id) ?? [];
        list.push(a);
        breakdownRows.set(a.id, list);
      }
      for (const list of breakdownRows.values()) list.sort((x, y) => (x.bucket ?? "").localeCompare(y.bucket ?? ""));
    }
    const visibleNonDeleted = rows.filter((r) => r.configuredStatus !== "DELETED");
    const totalAgg = total(visibleNonDeleted.map((r) => aggs.get(r.id)).filter((a): a is Agg => !!a));
    const prevTotal = prevAggs ? total(visibleNonDeleted.map((r) => prevAggs.get(r.id)).filter((a): a is Agg => !!a)) : null;
    return { rows, aggs, prev: prevAggs, breakdownRows, total: totalAgg, prevTotal };
  }, [state, accountId, level, selCKey, selSKey, filters, sort, pinned, breakdown, range.since, range.until, prevSince]); // eslint-disable-line react-hooks/exhaustive-deps

  const stale = useStaleValue(liveData, `meta.${level}.table`, accountId);
  const data: TableData = blank.blank ? { ...stale.value, rows: [], breakdownRows: null } : stale.value;
  const [refreshedAt, setRefreshedAt] = useState(state.now);
  if (!stale.stale && refreshedAt !== state.now) setRefreshedAt(state.now);

  const recCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of Object.values(state.meta.recommendations)) if (r.accountId === accountId && r.status === "active" && r.entityId) m.set(r.entityId, (m.get(r.entityId) ?? 0) + 1);
    return m;
  }, [state.meta.recommendations, accountId]);

  // Delayed results in range (reporting delay) or a reporting incident.
  const delayed = useMemo(() => {
    if (!state.settings.reportingDelay) return { pending: 0, incident: null as string | null };
    let pending = 0;
    for (const r of state.stats) if (r.platform === "meta" && r.accountId === accountId && r.availableAt && r.availableAt > state.now && r.date >= range.since && r.date <= range.until && !r.segment) pending++;
    let incident: string | null = null;
    try {
      incident = activeIncidents(state, "meta").find((i) => i.kind === "reporting_delay")?.banner ?? null;
    } catch {
      incident = null;
    }
    return { pending, incident };
  }, [state, accountId, range.since, range.until]);

  // ---- selection --------------------------------------------------------------------------
  const setSelected = (ids: string[]) => {
    const changes: Record<string, string | null> = { [PARAM[level]]: ids.length ? ids.join(",") : null };
    // Changing a parent selection clears child selections (Ads Manager resets them).
    if (level === "campaign") changes[PARAM.adset] = null;
    if (level !== "ad") changes[PARAM.ad] = null;
    setParams(changes, { replace: true });
  };
  const goTab = (l: Lvl) => {
    const qs = new URLSearchParams(params.toString());
    router.push(`${TAB_PATH[l]}?${qs.toString()}`, { scroll: false });
  };
  const drill = (row: TableRow) => {
    if (row.level === "ad") {
      setEditMode("edit");
      setEdit({ level: "ad", ids: [row.id] });
      return;
    }
    const qs = new URLSearchParams(params.toString());
    if (row.level === "campaign") {
      qs.set(PARAM.campaign, row.id);
      qs.delete(PARAM.adset);
      qs.delete(PARAM.ad);
      router.push(`${TAB_PATH.adset}?${qs.toString()}`, { scroll: false });
    } else {
      qs.set(PARAM.adset, row.id);
      qs.delete(PARAM.ad);
      router.push(`${TAB_PATH.ad}?${qs.toString()}`, { scroll: false });
    }
  };

  // ---- actions ----------------------------------------------------------------------------
  const toggle = async (row: TableRow, on: boolean) => {
    await run(
      { type: "meta.entities.setStatus", payload: { level: row.level, ids: [row.id], status: on ? "ACTIVE" : "PAUSED" } },
      { surface: "meta.toggle.action", success: { title: `${NOUN[row.level][0].replace(/^./, (c) => c.toUpperCase())} turned ${on ? "on" : "off"}`, description: row.name, variant: "success" } },
    );
  };
  const bulkStatus = async (on: boolean) => {
    if (!selectedHere.length) return;
    await run({ type: "meta.entities.setStatus", payload: { level, ids: selectedHere, status: on ? "ACTIVE" : "PAUSED" } }, { surface: "meta.toggle.action", success: { title: `${selectedHere.length} ${NOUN[level][selectedHere.length === 1 ? 0 : 1]} turned ${on ? "on" : "off"}`, variant: "success" } });
  };
  const archive = async () => {
    if (!selectedHere.length) return;
    const res = await run({ type: "meta.entities.archive", payload: { level, ids: selectedHere } }, { success: { title: `${selectedHere.length} ${NOUN[level][selectedHere.length === 1 ? 0 : 1]} archived`, variant: "success" } });
    if (res.ok) setSelected([]);
  };
  const doDelete = async (ids: string[]) => {
    const res = await run({ type: "meta.entities.delete", payload: { level, ids } }, { success: { title: `${ids.length} ${NOUN[level][ids.length === 1 ? 0 : 1]} deleted`, variant: "success" } });
    if (res.ok) setSelected([]);
  };
  const exportCsv = () => {
    const cols = columnSet.columns.filter((c) => c !== "actions");
    const label = (c: string) => metaSpec.COLUMNS.find((x) => x.id === c)?.label ?? c;
    const header = cols.map(label);
    const lines = data.rows.map((r) =>
      cols.map((c) => {
        if (c === "name") return r.name;
        if (c === "delivery") return r.delivery.label;
        if (c === "budget") return r.budget.amount !== null ? `${r.budget.amount} ${r.budget.type?.toLowerCase()}` : r.budget.kind === "using_campaign" ? "Using campaign budget" : r.budget.kind === "using_adset" ? "Using ad set budget" : "";
        if (c === "bid_strategy") return r.bidStrategy;
        if (c === "attribution_setting") return r.attribution;
        if (c === "end_time") return r.endTime ?? "Ongoing";
        const v = sortValue(r, c, data.aggs.get(r.id));
        return typeof v === "number" && v < 0 ? "" : String(v);
      }),
    );
    downloadCsv(`${TITLE[level].replace(" ", "-")}-${range.since}-${range.until}.csv`, [["Reporting starts", "Reporting ends", ...header], ...lines.map((l) => [range.since, range.until, ...l])]);
  };

  // "+ Create" opens the objective dialog (ui-create); after "Continue" the new campaign, ad set and
  // ad exist as drafts and Ads Manager opens the full-screen edit view on them.
  const [creating, setCreating] = useState(false);
  const createNew = () => setCreating(true);
  const onCreated = (ids: { campaignId: string; adSetId: string; adId: string }) => {
    setCreating(false);
    router.push(
      metaHref("/meta/adsmanager/manage/edit", accountId, { new: "1", selected_campaign_ids: ids.campaignId, selected_adset_ids: ids.adSetId, selected_ad_ids: ids.adId }),
    );
  };

  // ---- tabs -------------------------------------------------------------------------------
  const tabLabel = (l: Lvl) => {
    if (l === "adset" && selCampaigns.length) return `Ad sets for ${selCampaigns.length} Campaign${selCampaigns.length === 1 ? "" : "s"}`;
    if (l === "ad" && selAdSets.length) return `Ads for ${selAdSets.length} Ad set${selAdSets.length === 1 ? "" : "s"}`;
    if (l === "ad" && selCampaigns.length) return `Ads for ${selCampaigns.length} Campaign${selCampaigns.length === 1 ? "" : "s"}`;
    return TITLE[l];
  };
  const chip = (l: Lvl) => {
    const n = (l === "campaign" ? selCampaigns : l === "adset" ? selAdSets : selAds).length;
    if (!n) return null;
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-(--m-blue) py-px pr-0.5 pl-2 text-[11px] font-semibold text-(--m-on-blue)">
        {n} selected
        <span
          role="button"
          tabIndex={0}
          aria-label={`Clear ${TITLE[l].toLowerCase()} selection`}
          onClick={(e) => {
            e.stopPropagation();
            const ch: Record<string, null> = { [PARAM[l]]: null };
            if (l === "campaign") ch[PARAM.adset] = null;
            if (l !== "ad") ch[PARAM.ad] = null;
            setParams(ch, { replace: true });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.currentTarget as HTMLElement).click();
          }}
          className="rounded-full p-0.5 hover:bg-white/20"
        >
          <X className="size-3" />
        </span>
      </span>
    );
  };

  const [one, many] = NOUN[level];
  const totalInAccount = buildRows(state, { accountId, level }).length;
  const learningCount = Object.values(state.meta.adSets).filter((s) => s.accountId === accountId && s.learning?.phase === "learning" && s.publishedAt).length;
  const limitedCount = Object.values(state.meta.adSets).filter((s) => s.accountId === accountId && s.learning?.phase === "learning_limited" && s.publishedAt).length;
  const emptyState = (
    <div className="mx-auto max-w-md text-center">
      {totalInAccount === 0 && !blank.blank ? (
        <>
          <p className="text-[15px] font-bold">{level === "campaign" ? "You don't have any campaigns yet" : `No ${many} yet`}</p>
          <p className="mt-1 text-(--m-ink-2)">
            {level === "campaign" ? "Create a campaign to start reaching people on Facebook, Instagram, Messenger, Threads and more. You'll choose an objective first." : `${TITLE[level]} you create will appear here.`}
          </p>
          <MButton variant="create" className="mt-4" icon={<Plus className="size-4" />} onClick={createNew}>
            Create
          </MButton>
        </>
      ) : (
        <>
          <p className="text-[15px] font-bold">No {many} to show</p>
          <p className="mt-1 text-(--m-ink-2)">{blank.blank ? "Something may have gone wrong loading this table. Try refreshing." : "No results match your filters or selection. Try changing your filters or date range."}</p>
          {blank.blank && (
            <MButton className="mt-3" icon={<RefreshCw className="size-4" />} onClick={blank.reload}>
              Refresh
            </MButton>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-3 px-4 pt-3 pb-4">
        {/* Header row: title + date range */}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[20px] font-bold">Campaigns</h1>
          <span className="text-[12px] text-(--m-ink-3)">
            {stale.stale ? "Last updated: " : "Updated "}
            {fmtDateTime(refreshedAt)}
          </span>
          <button
            type="button"
            onClick={() => {
              stale.refresh();
              blank.reload();
            }}
            aria-label="Refresh"
            title="Refresh"
            className="m-focus rounded p-1 text-(--m-ink-3) hover:bg-(--m-hover)"
          >
            <RefreshCw className="size-3.5" />
          </button>
          <div className="ml-auto">
            <DatePicker
              value={dateSel}
              now={state.now}
              startedAt={state.startedAt}
              onChange={(v) => {
                setDateSel(v);
                if (v.preset !== "custom") savePrefs({ datePreset: v.preset });
              }}
            />
          </div>
        </div>

        <FilterBar value={filters} onChange={setFilters} placeholder={`Search and filter ${many}`} />

        {stale.stale && (
          <MNotice tone="warning" title="These results may be out of date" action={<MButton size="sm" onClick={stale.refresh}>Refresh</MButton>}>
            We&apos;re having trouble updating your table. Refresh to see the latest results.
          </MNotice>
        )}
        {(delayed.incident || delayed.pending > 0) && (
          <MNotice tone="info" title={delayed.incident ? "Results may be delayed" : "Some results are still processing"}>
            {delayed.incident ??
              "Results for recent activity can take a few hours to appear, and conversions keep arriving for days after someone sees your ad. Numbers for today and yesterday may change."}
          </MNotice>
        )}
        {level === "campaign" && totalInAccount === 0 && (
          <CoachTip id="structure" title="Campaign, ad set, ad">
            The campaign holds your objective. Each ad set holds budget, schedule, audience and placements. Ads hold the creative. Click <b>Create</b> to choose an objective.
          </CoachTip>
        )}
        {learningCount > 0 && (
          <CoachTip id="learning" title="Your ad sets are in the learning phase">
            An ad set leaves learning after about 50 optimization events in the 7 days after it&apos;s published or significantly edited, and results are less stable until then. Avoid big edits (budget changes of more than about 20%, new creative, targeting) until learning ends. Small budget tweaks don&apos;t reset it.
          </CoachTip>
        )}
        {limitedCount > 0 && (
          <CoachTip id="learning-limited" title="Learning limited is usually math">
            About 50 results a week takes a daily budget of roughly 7 times your cost per result: at $35 per purchase, about $250 a day. Raising the budget isn&apos;t free, because each extra dollar reaches people less likely to buy, so cost per result climbs as you scale. The other fixes are a broader audience, fewer ad sets competing for the same people, or optimizing for a more frequent event.
          </CoachTip>
        )}
        {dateSel.preset === "last_7d" && totalInAccount > 0 && (
          <CoachTip id="last7" title="Last 7 days doesn't include today">
            Ads Manager&apos;s default range is the 7 full days before today. Pick &ldquo;Today&rdquo; to see what&apos;s happening right now, and remember today&apos;s conversions are still coming in.
          </CoachTip>
        )}

        {/* Tabs */}
        <MTabs
          value={level}
          onChange={(l) => goTab(l)}
          tabs={(["campaign", "adset", "ad"] as const).map((l) => ({ id: l, label: tabLabel(l), badge: chip(l) }))}
        />

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <MButton variant="create" icon={<Plus className="size-4" />} onClick={createNew}>
            Create
          </MButton>
          <MIconButton label="Duplicate" disabled={!selectedHere.length} onClick={() => setDup({ level, ids: selectedHere })}>
            <Copy className="size-4" />
          </MIconButton>
          <MButton
            icon={<Pencil className="size-4" />}
            disabled={!selectedHere.length}
            onClick={() => {
              setEditMode("edit");
              setEdit({ level, ids: selectedHere });
            }}
          >
            Edit
          </MButton>
          <Link href={metaHref("/meta/experiments/new", accountId)} className="m-focus inline-flex h-8 items-center gap-1.5 rounded-md border border-(--m-rule) bg-(--m-card) px-3 text-[13px] font-semibold hover:bg-(--m-hover)">
            <FlaskConical className="size-4" aria-hidden="true" /> A/B test
          </Link>
          <MMenu
            label="More"
            trigger={(p) => (
              <MIconButton label="More" aria-expanded={p["aria-expanded"]} aria-haspopup="menu" onClick={p.toggle}>
                <MoreHorizontal className="size-4" />
              </MIconButton>
            )}
          >
            {(close) => (
              <>
                <MMenuItem disabled={!selectedHere.length} onSelect={() => { close(); void bulkStatus(true); }}>
                  Turn on
                </MMenuItem>
                <MMenuItem disabled={!selectedHere.length} onSelect={() => { close(); void bulkStatus(false); }}>
                  Turn off
                </MMenuItem>
                <MMenuSep />
                <MMenuItem disabled={!selectedHere.length} onSelect={() => { close(); void archive(); }} hint="Archived items stop delivering and can only be renamed or deleted.">
                  Archive
                </MMenuItem>
                <MMenuItem danger disabled={!selectedHere.length} onSelect={() => { close(); setConfirmDelete(selectedHere); }}>
                  Delete
                </MMenuItem>
                <MMenuSep />
                <MMenuItem onSelect={() => { close(); router.push(metaHref("/meta/adsmanager/rules", accountId)); }}>Create rule</MMenuItem>
                <MMenuItem onSelect={() => { close(); router.push(metaHref("/meta/adsmanager/history", accountId, selectedHere.length === 1 ? { object_id: selectedHere[0] } : {})); }}>View activity history</MMenuItem>
              </>
            )}
          </MMenu>
          {selectedHere.length > 0 && (
            <span className="text-[12px] text-(--m-ink-2)">
              {selectedHere.length} {selectedHere.length === 1 ? one : many} selected
            </span>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <ColumnsMenu
              current={columnSet}
              saved={savedSets}
              onSelect={(s) => {
                setColumnSet(s);
                if (s.id !== "custom") savePrefs({ columnPresetId: s.id });
              }}
              onSavePreset={async (name, columns) => {
                const res = await run<{ id?: string }>({ type: "meta.columns.savePreset", payload: { accountId, name, columns } }, { success: { title: "Column preset saved", description: name, variant: "success" } });
                const id = res.ok ? (res.data?.id ?? `custom:${name}`) : "custom";
                setColumnSet({ id, label: res.ok ? name : "Custom", columns, saved: res.ok });
                if (res.ok && res.data?.id) savePrefs({ columnPresetId: res.data.id });
              }}
              onDeletePreset={async (id) => {
                const res = await run({ type: "meta.columns.deletePreset", payload: { accountId, presetId: id, id } }, { success: { title: "Column preset deleted", variant: "default" } });
                if (res.ok && columnSet.id === id) setColumnSet(BUILTIN_SETS[0]!);
              }}
            />
            <BreakdownMenu
              value={breakdown}
              onChange={(b) => {
                setBreakdown(b);
                savePrefs({ breakdown: b });
              }}
            />
            <MMenu
              label="Reports"
              align="end"
              trigger={(p) => (
                <button type="button" aria-expanded={p["aria-expanded"]} aria-haspopup="menu" onClick={p.toggle} className="m-focus inline-flex h-8 items-center gap-1.5 rounded-md border border-(--m-rule) bg-(--m-card) px-2.5 text-[13px] font-semibold hover:bg-(--m-hover)">
                  Reports <ChevronDown className="size-4 text-(--m-ink-3)" />
                </button>
              )}
            >
              {(close) => (
                <>
                  <MMenuItem icon={<Download className="size-4" />} onSelect={() => { close(); exportCsv(); }} hint="Download the table as a .csv file">
                    Export table data
                  </MMenuItem>
                  <MMenuItem onSelect={() => { close(); router.push(metaHref("/meta/adsmanager/reporting", accountId, { new: "1", level, preset: columnSet.id })); }}>Create custom report</MMenuItem>
                  <MMenuItem onSelect={() => { close(); router.push(metaHref("/meta/adsmanager/reporting", accountId)); }}>Go to Ads Reporting</MMenuItem>
                </>
              )}
            </MMenu>
            <MIconButton
              label={charts ? "Hide charts" : "View charts"}
              active={!!charts}
              onClick={() => setCharts(charts ? null : selectedHere.length ? { ids: selectedHere, title: `${selectedHere.length} ${selectedHere.length === 1 ? one : many} selected` } : { title: "All results in this account" })}
            >
              <BarChart3 className="size-4" />
            </MIconButton>
          </div>
        </div>

        {/* Table + charts */}
        <div className={cn("flex min-h-0 flex-col gap-3", charts && "xl:flex-row")}>
          <div className="min-w-0 flex-1">
            <PerformanceTable
              state={state}
              accountId={accountId}
              level={level}
              columns={columnSet.columns}
              data={data}
              selected={selectedHere}
              pinned={pinned}
              sort={sort}
              onSort={(col) => setSort((s) => (s.col === col ? { col, dir: s.dir === "asc" ? "desc" : "asc" } : { col, dir: col === "name" ? "asc" : "desc" }))}
              onSelect={(id, on) => setSelected(on ? [...selectedHere, id] : selectedHere.filter((x) => x !== id))}
              onSelectAll={(on) => setSelected(on ? data.rows.map((r) => r.id) : [])}
              onToggle={(row, on) => void toggle(row, on)}
              onOpen={drill}
              onEdit={(row) => {
                setEditMode("edit");
                setEdit({ level: row.level, ids: selectedHere.includes(row.id) && selectedHere.length > 1 ? selectedHere : [row.id] });
              }}
              onDuplicate={(row) => setDup({ level: row.level, ids: [row.id] })}
              onCharts={(row) => setCharts({ ids: [row.id], title: row.name })}
              onPin={(row) => setPinned((p) => (p.includes(row.id) ? p.filter((x) => x !== row.id) : [...p, row.id]))}
              breakdownLabel={breakdownLabel(breakdown)}
              emptyState={emptyState}
              recCounts={recCounts}
            />
          </div>
          {charts && <ChartsPanel state={state} accountId={accountId} level={charts.ids ? level : "account"} ids={charts.ids} range={range} title={charts.title} onClose={() => setCharts(null)} />}
        </div>
      </div>

      <MetaPublishBar accountId={accountId} />
      <CreateCampaignDialog accountId={accountId} open={creating} onClose={() => setCreating(false)} onCreated={onCreated} />

      <EditDrawer accountId={accountId} selection={edit} mode={editMode} onChange={setEdit} onClose={() => setEdit(null)} />
      {dup && (
        <DuplicateDialog
          accountId={accountId}
          level={dup.level}
          ids={dup.ids}
          onClose={() => setDup(null)}
          onDone={(ids) => {
            setDup(null);
            if (ids.length) {
              setEditMode("edit");
              setEdit({ level: dup.level, ids: ids.slice(0, 1) });
            }
          }}
        />
      )}
      <MDialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title={`Delete ${confirmDelete?.length ?? 0} ${NOUN[level][(confirmDelete?.length ?? 0) === 1 ? 0 : 1]}?`}
        width={460}
        footer={
          <>
            <MButton onClick={() => setConfirmDelete(null)}>Cancel</MButton>
            <MButton
              variant="danger"
              onClick={() => {
                const ids = confirmDelete ?? [];
                setConfirmDelete(null);
                void doDelete(ids);
              }}
            >
              Delete
            </MButton>
          </>
        }
      >
        <p className="text-[13px] text-(--m-ink-2)">
          {level === "campaign" ? "Deleting a campaign also deletes its ad sets and ads. " : level === "adset" ? "Deleting an ad set also deletes its ads. " : ""}
          Deleted items stop running and can&apos;t be turned back on. Their results are still available in reporting. You can&apos;t undo this.
        </p>
      </MDialog>
    </div>
  );
}
