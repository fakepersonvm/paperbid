"use client";
// "Where/when/who" report pages built from segmented or dimension-grain StatRows:
// Devices, Locations, Ad schedule, Demographics, Audiences, Content (placements), Landing pages, Products,
// Product groups and Channel performance (PMax). Each lists rows per campaign × dimension value like Google Ads.
// Grains/segments per docs/platforms/google.md "StatRow conventions". OWNER: google ui-manage.

import { accountZoneLabel } from "@/lib/sim/display-zone.ts";
import { useMemo, useState, type ReactNode } from "react";
import type { StatRow } from "@paperbid/engine";
import { spec, model } from "@/components/google/shell/engine";
import type { GoogleStatGrain } from "@/components/google/shell/engine";
import { CoachTip, UnderlineTabs, Notice } from "@/components/google/shell/ui";
import { ManageFrame, scopedAdGroups, scopedCampaigns, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { ReportTable } from "../report-table";
import type { ColumnDef, FilterField } from "../data-table";
import { selectStats } from "../lib/report";
import { DASH } from "../lib/format";
import { CAMPAIGN_METRICS } from "./campaigns";

interface DimRow {
  key: string;
  campaignId: string | null;
  adGroupId?: string | null;
  value: string;
  label: ReactNode;
  text: string;
  sub?: ReactNode;
  extra?: Record<string, ReactNode>;
  csvExtra?: Record<string, string>;
}

interface DimConfig {
  tableId: string;
  title: string;
  grain?: GoogleStatGrain;
  /** Read rows segmented by this key (base grain). */
  selectSegment?: string;
  /** Dimension value of a stat row. */
  valueOf: (r: StatRow) => string | null | undefined;
  /** Group rows per campaign (default true) or per ad group. */
  per?: "campaign" | "adGroup" | "none";
  label: (value: string, r: { campaignId: string | null }) => { label: ReactNode; text: string; sub?: ReactNode };
  dimensionHeader: string;
  /** Extra rows that exist without stats (targeted locations, audience criteria...). */
  seed?: (s: ReadyScope) => Array<{ campaignId: string | null; adGroupId?: string | null; value: string; extra?: Record<string, ReactNode>; csvExtra?: Record<string, string> }>;
  extraColumns?: Array<{ id: string; header: string; description?: string; align?: "left" | "right" }>;
  defaults?: readonly string[];
  coach?: ReactNode;
  campaignFilter?: (type: string) => boolean;
  emptyText?: string;
}

function rowKey(per: DimConfig["per"], campaignId: string | null, adGroupId: string | null | undefined, value: string) {
  return per === "none" ? value : per === "adGroup" ? `${adGroupId ?? ""}|${value}` : `${campaignId ?? ""}|${value}`;
}

function DimensionView({ s, c, header }: { s: ReadyScope; c: DimConfig; header?: ReactNode }) {
  const g = s.state.google;
  const per = c.per ?? "campaign";
  const campaignIds = useMemo(() => new Set(scopedCampaigns(s, (x) => !c.campaignFilter || c.campaignFilter(x.type)).map((x) => x.id)), [s, c]);
  const groupIds = useMemo(() => (s.adGroupId ? new Set([s.adGroupId]) : null), [s.adGroupId]);
  const rows = useMemo<DimRow[]>(() => {
    const map = new Map<string, DimRow>();
    const add = (campaignId: string | null, adGroupId: string | null | undefined, value: string, extra?: Record<string, ReactNode>, csvExtra?: Record<string, string>) => {
      const k = rowKey(per, campaignId, adGroupId, value);
      if (map.has(k)) {
        if (extra) Object.assign(map.get(k)!.extra ?? (map.get(k)!.extra = {}), extra);
        if (csvExtra) Object.assign(map.get(k)!.csvExtra ?? (map.get(k)!.csvExtra = {}), csvExtra);
        return;
      }
      const l = c.label(value, { campaignId });
      map.set(k, { key: k, campaignId, adGroupId, value, label: l.label, text: l.text, sub: l.sub, extra, csvExtra });
    };
    for (const x of c.seed?.(s) ?? []) if (!x.campaignId || campaignIds.has(x.campaignId)) add(per === "none" ? null : x.campaignId, x.adGroupId, x.value, x.extra, x.csvExtra);
    // Observed values over a long window so rows don't flicker when the date range changes.
    const seen = selectStats(s.state, { customerId: s.customerId, range: { from: "0000-01-01", to: s.today }, grain: c.grain ?? "base", segmentKey: c.selectSegment ?? null, campaignIds, groupIds });
    for (const r of seen) {
      const v = c.valueOf(r);
      if (v == null || v === "") continue;
      add(per === "none" ? null : r.campaignId, per === "adGroup" ? r.groupId : null, v);
    }
    return [...map.values()].sort((a, b) => a.text.localeCompare(b.text));
  }, [s, c, per, campaignIds, groupIds]);

  const attributes: ColumnDef<DimRow>[] = [
    {
      id: "dimension",
      header: c.dimensionHeader,
      width: "min-w-56",
      sortValue: (r) => r.text.toLowerCase(),
      csv: (r) => r.text,
      render: (r) => (
        <span className="block">
          <span className="font-medium">{r.label}</span>
          {r.sub && <span className="block text-xs text-(--g-text-2)">{r.sub}</span>}
        </span>
      ),
    },
    { id: "campaign", header: "Campaign", sortValue: (r) => (r.campaignId ? (g.campaigns[r.campaignId]?.name ?? "") : ""), csv: (r) => (r.campaignId ? (g.campaigns[r.campaignId]?.name ?? "") : ""), render: (r) => (r.campaignId ? g.campaigns[r.campaignId]?.name : DASH) },
    { id: "adGroup", header: "Ad group", sortValue: (r) => (r.adGroupId ? (g.adGroups[r.adGroupId]?.name ?? "") : ""), csv: (r) => (r.adGroupId ? (g.adGroups[r.adGroupId]?.name ?? g.assetGroups[r.adGroupId]?.name ?? "") : ""), render: (r) => (r.adGroupId ? (g.adGroups[r.adGroupId]?.name ?? g.assetGroups[r.adGroupId]?.name) : DASH) },
    ...(c.extraColumns ?? []).map((x) => ({ id: x.id, header: x.header, description: x.description, align: x.align, csv: (r: DimRow) => r.csvExtra?.[x.id] ?? "", render: (r: DimRow) => r.extra?.[x.id] ?? <span className="text-(--g-text-3)">{DASH}</span> })),
  ];
  const filterFields: FilterField<DimRow>[] = [
    { id: "dim", label: c.dimensionHeader, kind: "text", get: (r) => r.text },
    { id: "campaign", label: "Campaign name", kind: "text", get: (r) => (r.campaignId ? (g.campaigns[r.campaignId]?.name ?? "") : "") },
  ];
  const metricDefaults = c.defaults ?? ["impressions", "clicks", "ctr", "avgCpc", "cost", "conversions", "costPerConv", "convRate"];
  return (
    <>
      <PageHeader scope={s} title={c.title} />
      {header}
      {c.coach && <div className="px-4 pb-3 sm:px-6">{c.coach}</div>}
      <ReportTable
        scope={s}
        tableId={c.tableId}
        title={c.title}
        rows={rows}
        rowKey={(r) => r.key}
        grain={c.grain}
        selectSegment={c.selectSegment}
        keyOf={(r) => {
          const v = c.valueOf(r);
          return v == null || v === "" ? null : rowKey(per, r.campaignId, r.groupId, v);
        }}
        campaignIds={campaignIds}
        groupIds={groupIds}
        attributes={attributes}
        fixed={["dimension"]}
        defaultColumns={[...(per === "none" ? [] : per === "adGroup" ? ["campaign", "adGroup"] : ["campaign"]), ...(c.extraColumns ?? []).map((x) => x.id), ...metricDefaults]}
        available={["campaign", "adGroup", ...(c.extraColumns ?? []).map((x) => x.id), ...CAMPAIGN_METRICS]}
        filterFields={filterFields}
        segments={c.selectSegment || c.grain === "demographic" || c.grain === "channel" ? ["date:day", "date:week", "date:month", "date:quarter", "date:year", "date:dayOfWeek"] : undefined}
        empty={c.emptyText ?? "No data for this date range"}
        accountTotalsLabel={null}
        deps={[rows]}
      />
    </>
  );
}

const pct = (m: number | null) => (m == null ? DASH : m === 0 ? "−100%" : `${m >= 1 ? "+" : ""}${Math.round((m - 1) * 100)}%`);
const geoName = (id: string) => spec.GEO_TARGETS.find((x) => String(x.id) === id);

// ---------------------------------------------------------------------------------------------
// Devices
// ---------------------------------------------------------------------------------------------

const DEVICES_CFG: DimConfig = {
  tableId: "devices",
  title: "Devices",
  selectSegment: "device",
  valueOf: (r) => r.segment?.device,
  dimensionHeader: "Device",
  label: (v) => {
    const d = spec.DEVICES.find((x) => x.id === v);
    return { label: d?.label ?? v, text: d?.label ?? v };
  },
  seed: (s) =>
    scopedCampaigns(s, (c) => c.status !== "REMOVED").flatMap((c) =>
      spec.DEVICES.filter((d) => d.id !== "CONNECTED_TV" || c.type === "VIDEO" || c.type === "DEMAND_GEN" || c.type === "PERFORMANCE_MAX").map((d) => {
        const crit = model.campaignCriteriaOf(s.state, c.id, "DEVICE").find((x) => x.target.kind === "DEVICE" && x.target.device === d.id);
        const smart = spec.BID_STRATEGIES[c.bidding.type]?.smartBidding;
        const m = crit?.bidModifier ?? null;
        return { campaignId: c.id, value: d.id, extra: { bidAdj: <span title={smart ? "Smart Bidding ignores device bid adjustments except −100%" : undefined}>{pct(m)}</span> }, csvExtra: { bidAdj: pct(m) } };
      }),
    ),
  extraColumns: [{ id: "bidAdj", header: "Bid adj.", description: "Device bid adjustment (−100% excludes the device). Smart Bidding ignores adjustments other than −100%.", align: "right" }],
  coach: (
    <CoachTip title="Devices">
      Most Search traffic is on mobile phones. Use bid adjustments (−100% to +900%) with Manual CPC; Smart Bidding already adjusts for device at auction time and ignores device adjustments except −100%.
    </CoachTip>
  ),
};

// ---------------------------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------------------------

const LOCATIONS_CFG: DimConfig = {
  tableId: "locations",
  title: "Locations",
  selectSegment: "location",
  valueOf: (r) => r.segment?.location,
  dimensionHeader: "Location",
  label: (v) => {
    const geo = geoName(v);
    return { label: geo?.canonicalName.replace(/,/g, ", ") ?? (v.startsWith("radius:") ? v.slice(7) : `Location ${v}`), text: geo?.canonicalName ?? v, sub: geo?.type };
  },
  seed: (s) =>
    scopedCampaigns(s, (c) => c.status !== "REMOVED").flatMap((c) =>
      model.campaignCriteriaOf(s.state, c.id).flatMap((x) => {
        if (x.target.kind === "LOCATION")
          return [{ campaignId: c.id, value: String(x.target.geoTargetConstantId), extra: { targeting: x.negative ? "Excluded" : "Targeted", bidAdj: pct(x.bidModifier) }, csvExtra: { targeting: x.negative ? "Excluded" : "Targeted", bidAdj: pct(x.bidModifier) } }];
        if (x.target.kind === "PROXIMITY") {
          const label = `radius:${x.target.radius} ${x.target.radiusUnits === "MILES" ? "mi" : "km"} around ${x.target.address ?? `${x.target.lat.toFixed(3)}, ${x.target.lng.toFixed(3)}`}`;
          return [{ campaignId: c.id, value: label, extra: { targeting: "Targeted (radius)", bidAdj: pct(x.bidModifier) }, csvExtra: { targeting: "Targeted (radius)", bidAdj: pct(x.bidModifier) } }];
        }
        return [];
      }),
    ),
  extraColumns: [
    { id: "targeting", header: "Targeting" },
    { id: "bidAdj", header: "Bid adj.", align: "right" },
  ],
  coach: (
    <CoachTip title="Location options" learnMore="https://support.google.com/google-ads/answer/1722038">
      &quot;Presence or interest&quot; (the default) also reaches people who showed interest in your locations without being there. Switch to &quot;Presence&quot; in campaign settings if you only serve people physically in the area. Rows without a Targeting value are where people actually were (user locations).
    </CoachTip>
  ),
};

// ---------------------------------------------------------------------------------------------
// Ad schedule
// ---------------------------------------------------------------------------------------------

const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;
const DOW_FROM_DATE = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const titleCase = (d: string) => d.charAt(0) + d.slice(1).toLowerCase();
const hhmm = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

const SCHEDULE_DAY_CFG: DimConfig = {
  tableId: "adScheduleDay",
  title: "Ad schedule",
  valueOf: (r) => String((DAYS as readonly string[]).indexOf(DOW_FROM_DATE[new Date(r.date + "T00:00:00Z").getUTCDay()]!)),
  dimensionHeader: "Day",
  label: (v) => ({ label: titleCase(DAYS[Number(v)] ?? v), text: v }),
  seed: (s) =>
    scopedCampaigns(s, (c) => c.status !== "REMOVED").flatMap((c) => {
      const sched = model.campaignCriteriaOf(s.state, c.id, "AD_SCHEDULE");
      return DAYS.map((d, i) => {
        const periods = sched.filter((x) => x.target.kind === "AD_SCHEDULE" && x.target.dayOfWeek === d);
        const text = !sched.length ? "All day" : periods.length ? periods.map((x) => (x.target.kind === "AD_SCHEDULE" ? `${hhmm(x.target.startHour, x.target.startMinute)} – ${hhmm(x.target.endHour, x.target.endMinute)}` : "")).join(", ") : "Not running";
        const adj = periods.map((x) => pct(x.bidModifier)).join(", ") || DASH;
        return { campaignId: c.id, value: String(i), extra: { schedule: text, bidAdj: adj }, csvExtra: { schedule: text, bidAdj: adj } };
      });
    }),
  extraColumns: [
    { id: "schedule", header: "Scheduled hours" },
    { id: "bidAdj", header: "Bid adj.", align: "right" },
  ],
};

const SCHEDULE_HOUR_CFG: DimConfig = {
  tableId: "adScheduleHour",
  title: "Ad schedule",
  selectSegment: "hour",
  valueOf: (r) => r.segment?.hour,
  dimensionHeader: "Hour of day",
  per: "none",
  label: (v) => ({ label: `${hhmm(Number(v), 0)} – ${hhmm((Number(v) + 1) % 24, 0)}`, text: v.padStart(2, "0") }),
};

// ---------------------------------------------------------------------------------------------
// Demographics
// ---------------------------------------------------------------------------------------------

function demoCfg(kind: "age" | "gender"): DimConfig {
  const list = kind === "age" ? spec.AGE_RANGES : spec.GENDERS;
  return {
    tableId: `demographics_${kind}`,
    title: "Demographics",
    grain: "demographic",
    valueOf: (r) => r.segment?.[kind],
    per: "adGroup",
    dimensionHeader: kind === "age" ? "Age" : "Gender",
    label: (v) => {
      const l = (list as ReadonlyArray<{ id: string; label: string }>).find((x) => x.id === v)?.label ?? v;
      return { label: l, text: l };
    },
    seed: (s) =>
      scopedAdGroups(s, (x) => x.status !== "REMOVED").flatMap((ag) => {
        const crits = Object.values(s.state.google.adGroupCriteria).filter((x) => x.adGroupId === ag.id && x.status !== "REMOVED" && x.target.kind === (kind === "age" ? "AGE_RANGE" : "GENDER"));
        return (list as ReadonlyArray<{ id: string }>).map((d) => {
          const c = crits.find((x) => (x.target.kind === "AGE_RANGE" ? x.target.ageRange : x.target.kind === "GENDER" ? x.target.gender : null) === d.id);
          const st = c?.negative ? "Excluded" : "Enabled";
          return { campaignId: ag.campaignId, adGroupId: ag.id, value: d.id, extra: { demoStatus: st, bidAdj: pct(c?.bidModifier ?? null) }, csvExtra: { demoStatus: st, bidAdj: pct(c?.bidModifier ?? null) } };
        });
      }),
    extraColumns: [
      { id: "demoStatus", header: "Status" },
      { id: "bidAdj", header: "Bid adj.", align: "right" },
    ],
    defaults: ["impressions", "interactions", "cost", "conversions"],
  };
}

// ---------------------------------------------------------------------------------------------
// Audiences
// ---------------------------------------------------------------------------------------------

function audienceName(s: ReadyScope, id: string): { name: string; type: string } {
  const g = s.state.google;
  const seg = spec.AUDIENCE_SEGMENTS.find((x) => x.id === id);
  if (seg) return { name: seg.path.at(-1) ?? id, type: { AFFINITY: "Affinity", IN_MARKET: "In-market", LIFE_EVENT: "Life events", DETAILED_DEMOGRAPHIC: "Detailed demographics" }[seg.type] };
  if (g.userLists[id]) return { name: g.userLists[id].name, type: "Your data" };
  if (g.customSegments[id]) return { name: g.customSegments[id].name, type: "Custom segment" };
  if (g.audiences[id]) return { name: g.audiences[id].name, type: "Audience" };
  const crit = g.adGroupCriteria[id];
  if (crit?.target.kind === "AUDIENCE_SEGMENT") return audienceName(s, crit.target.segmentId);
  return { name: id, type: "Audience segment" };
}

const AUDIENCES_CFG = (s: ReadyScope): DimConfig => ({
  tableId: "audiences",
  title: "Audiences",
  grain: "audience",
  per: "adGroup",
  valueOf: (r) => r.keys?.segmentId ?? (r.keys?.criterionId ? (s.state.google.adGroupCriteria[r.keys.criterionId]?.target as { segmentId?: string } | undefined)?.segmentId ?? r.keys.criterionId : null),
  dimensionHeader: "Audience segment",
  label: (v) => {
    const a = audienceName(s, v);
    return { label: a.name, text: a.name, sub: a.type };
  },
  seed: (sc) =>
    Object.values(sc.state.google.adGroupCriteria)
      .filter((x) => x.customerId === sc.customerId && x.status !== "REMOVED" && x.target.kind === "AUDIENCE_SEGMENT" && (!sc.adGroupId || x.adGroupId === sc.adGroupId))
      .map((x) => {
        const mode = sc.state.google.adGroups[x.adGroupId]?.audienceTargetingMode === "TARGETING" ? "Targeting" : "Observation";
        const v = x.target.kind === "AUDIENCE_SEGMENT" ? x.target.segmentId : x.id;
        return { campaignId: x.campaignId, adGroupId: x.adGroupId, value: v, extra: { setting: x.negative ? "Excluded" : mode, bidAdj: pct(x.bidModifier) }, csvExtra: { setting: x.negative ? "Excluded" : mode, bidAdj: pct(x.bidModifier) } };
      }),
  extraColumns: [
    { id: "setting", header: "Targeting setting", description: "Observation only adjusts bids and reports; Targeting restricts reach to the segment" },
    { id: "bidAdj", header: "Bid adj.", align: "right" },
  ],
  defaults: spec.DEFAULT_COLUMNS.audiences,
  coach: (
    <CoachTip title="Observation vs Targeting" learnMore="https://support.google.com/google-ads/answer/7365594">
      On Search, add audience segments with &quot;Observation&quot; to see how they perform without limiting reach. &quot;Targeting&quot; only shows ads to people in the segment.
    </CoachTip>
  ),
});

// ---------------------------------------------------------------------------------------------
// Placements, landing pages, products, channels
// ---------------------------------------------------------------------------------------------

const PLACEMENTS_CFG: DimConfig = {
  tableId: "placements",
  title: "Content",
  grain: "placement",
  valueOf: (r) => r.keys?.placement,
  dimensionHeader: "Placement",
  label: (v) => ({ label: v, text: v, sub: v.includes("youtube.com") ? "YouTube" : /^mobileapp::/.test(v) ? "App" : "Website" }),
  defaults: spec.DEFAULT_COLUMNS.placements,
  campaignFilter: (t) => t !== "SEARCH" && t !== "SHOPPING",
  emptyText: "No placements yet. This report shows where your Display, Video, Demand Gen and Performance Max ads appeared.",
};

const LANDING_CFG: DimConfig = {
  tableId: "landingPages",
  title: "Landing pages",
  grain: "landingPage",
  valueOf: (r) => r.keys?.url,
  dimensionHeader: "Landing page",
  label: (v) => ({ label: <span className="break-all">{v}</span>, text: v }),
  defaults: spec.DEFAULT_COLUMNS.landingPages,
};

const CHANNELS_CFG: DimConfig = {
  tableId: "channels",
  title: "Channel performance",
  grain: "channel",
  valueOf: (r) => r.segment?.network,
  dimensionHeader: "Channel",
  label: (v) => {
    const c = spec.PMAX_CHANNELS.find((x) => x.id === v);
    return { label: c?.label ?? (spec.NETWORK_SEGMENT_LABELS as Record<string, string>)[v] ?? v, text: c?.label ?? v, sub: c?.description };
  },
  campaignFilter: (t) => t === "PERFORMANCE_MAX",
  defaults: ["impressions", "interactions", "cost", "conversions", "costPerConv", "convValue", "convValuePerCost"],
  coach: (
    <CoachTip title="Channel performance (beta)">
      See how Performance Max spends across Search, Shopping, YouTube, Display, Discover, Gmail and Maps. You can&apos;t turn channels off; change assets (videos drive YouTube, a product feed drives Shopping) and signals instead.
    </CoachTip>
  ),
  emptyText: "Channel performance is available for Performance Max campaigns once they've served.",
};

// ---------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------

export function DevicesPage() {
  return <ManageFrame>{(s) => <DimensionView s={s} c={DEVICES_CFG} />}</ManageFrame>;
}

export function LocationsPage() {
  return <ManageFrame>{(s) => <DimensionView s={s} c={LOCATIONS_CFG} />}</ManageFrame>;
}

export function AdSchedulePage() {
  return <ManageFrame>{(s) => <AdScheduleView s={s} />}</ManageFrame>;
}

function AdScheduleView({ s }: { s: ReadyScope }) {
  const [tab, setTab] = useState<"day" | "hour">("day");
  const tabs = <UnderlineTabs className="mx-4 mb-3 sm:mx-6" value={tab} onChange={setTab} tabs={[{ id: "day", label: "Day" }, { id: "hour", label: "Hour" }]} />;
  return (
    <>
      <DimensionView
        key={tab}
        s={s}
        c={tab === "day" ? SCHEDULE_DAY_CFG : SCHEDULE_HOUR_CFG}
        header={
          <>
            {tabs}
            <div className="px-4 pb-3 sm:px-6">
              <CoachTip title="Ad schedule" learnMore="https://support.google.com/google-ads/answer/16913225">
                Schedules run in the account time zone ({accountZoneLabel(s.account?.timezone, s.state?.now)}), with up to 6 periods per day in 15-minute steps. Since June 2026, pacing still targets 30.4x your daily budget per month even if you only run some days.
              </CoachTip>
            </div>
          </>
        }
      />
    </>
  );
}

export function DemographicsPage() {
  return <ManageFrame>{(s) => <DemographicsView s={s} />}</ManageFrame>;
}

function DemographicsView({ s }: { s: ReadyScope }) {
  const [tab, setTab] = useState<"age" | "gender">("age");
  const cfg = useMemo(() => demoCfg(tab), [tab]);
  return (
    <DimensionView
      key={tab}
      s={s}
      c={cfg}
      header={<UnderlineTabs className="mx-4 mb-3 sm:mx-6" value={tab} onChange={setTab} tabs={[{ id: "age", label: "Age" }, { id: "gender", label: "Gender" }]} />}
    />
  );
}

export function AudiencesPage() {
  return <ManageFrame>{(s) => <AudiencesView s={s} />}</ManageFrame>;
}

function AudiencesView({ s }: { s: ReadyScope }) {
  const cfg = useMemo(() => AUDIENCES_CFG(s), [s]);
  return <DimensionView s={s} c={cfg} />;
}

export function PlacementsPage() {
  return <ManageFrame>{(s) => <DimensionView s={s} c={PLACEMENTS_CFG} />}</ManageFrame>;
}

export function LandingPagesPage() {
  return <ManageFrame>{(s) => <LandingPagesView s={s} />}</ManageFrame>;
}

function LandingPagesView({ s }: { s: ReadyScope }) {
  const cfg = useMemo<DimConfig>(
    () => ({
      ...LANDING_CFG,
      seed: (sc) => {
        const out: NonNullable<ReturnType<NonNullable<DimConfig["seed"]>>> = [];
        for (const r of selectStats(sc.state, { customerId: sc.customerId, range: { from: "0000-01-01", to: sc.today }, grain: "landingPage" })) {
          const by = r.keys?.selectedBy === "AI_MAX" ? "AI Max (Final URL expansion)" : r.keys?.selectedBy === "PMAX" ? "Performance Max (Final URL expansion)" : "Advertiser";
          if (r.keys?.url) out.push({ campaignId: r.campaignId, value: r.keys.url, extra: { selectedBy: by }, csvExtra: { selectedBy: by } });
        }
        return out;
      },
      extraColumns: [{ id: "selectedBy", header: "Selected by", description: "Whether you chose this URL or Google picked it with Final URL expansion" }],
    }),
    [],
  );
  return <DimensionView s={s} c={cfg} />;
}

export function ProductsPage() {
  return <ManageFrame>{(s) => <ProductsView s={s} />}</ManageFrame>;
}

function ProductsView({ s }: { s: ReadyScope }) {
  const cfg = useMemo<DimConfig>(() => {
    const products = Object.values(s.state.google.merchant.products);
    const find = (offerId: string) => products.find((p) => p.offerId === offerId);
    return {
      tableId: "products",
      title: "Products",
      grain: "product",
      valueOf: (r) => r.keys?.offerId,
      dimensionHeader: "Product",
      campaignFilter: (t) => t === "SHOPPING" || t === "PERFORMANCE_MAX" || t === "DEMAND_GEN",
      label: (v) => {
        const p = find(v);
        return { label: p?.title ?? v, text: p?.title ?? v, sub: `Item ID: ${v}${p?.brand ? ` · ${p.brand}` : ""}` };
      },
      seed: () => [],
      defaults: spec.DEFAULT_COLUMNS.products,
      emptyText: "No product data yet. Products appear here once Shopping or Performance Max campaigns with a Merchant Center feed serve.",
    };
  }, [s.state.google.merchant.products]);
  return <DimensionView s={s} c={cfg} />;
}

export function ChannelsPage() {
  return <ManageFrame>{(s) => <DimensionView s={s} c={CHANNELS_CFG} />}</ManageFrame>;
}

// ---------------------------------------------------------------------------------------------
// Product groups (Shopping): listing group tree with bids; metrics at ad group level.
// ---------------------------------------------------------------------------------------------

export function ProductGroupsPage() {
  return <ManageFrame>{(s) => <ProductGroupsView s={s} />}</ManageFrame>;
}

function ProductGroupsView({ s }: { s: ReadyScope }) {
  const g = s.state.google;
  const groups = scopedAdGroups(s, (x, c) => c.type === "SHOPPING" && x.status !== "REMOVED");
  const dimLabel = (k: string) => spec.LISTING_DIMENSIONS.find((d) => d.kind === k)?.label ?? k;
  return (
    <>
      <PageHeader scope={s} title="Product groups" showDate={false} />
      <div className="space-y-3 px-4 pb-6 sm:px-6">
        <CoachTip title="Product groups">Standard Shopping bids are set per product group. Every subdivision has an &quot;Everything else&quot; group so no product is left out. Performance Max uses listing group filters on asset groups instead.</CoachTip>
        {groups.length === 0 && <Notice>No Shopping ad groups. Product groups belong to Standard Shopping campaigns.</Notice>}
        {groups.map((ag) => {
          const nodes = model.listingGroupsOf(s.state, "AD_GROUP", ag.id);
          const root = nodes.find((n) => n.parentId === null);
          const render = (id: string, depth: number): ReactNode => {
            const n = nodes.find((x) => x.id === id)!;
            const kids = nodes.filter((x) => x.parentId === id);
            const label = !n.dimension ? "All products" : n.dimension.value === null ? `Everything else in "${nodes.find((x) => x.id === n.parentId)?.dimension?.value ?? "All products"}"` : `${dimLabel(n.dimension.kind)} = ${n.dimension.value}`;
            return (
              <li key={id}>
                <div className="flex items-center justify-between gap-3 border-b border-(--g-border) py-1.5 text-[13px]" style={{ paddingLeft: depth * 20 }}>
                  <span className={n.type === "UNIT_EXCLUDED" ? "text-(--g-text-3) line-through" : ""}>{label}</span>
                  <span className="tabular-nums text-(--g-text-2)">{n.type === "UNIT_EXCLUDED" ? "Excluded" : n.type === "UNIT_INCLUDED" ? (n.cpcBid != null ? `$${n.cpcBid.toFixed(2)}` : `$${(ag.cpcBid ?? 0).toFixed(2)} (ad group)`) : "Subdivided"}</span>
                </div>
                {kids.length > 0 && <ul>{kids.map((k) => render(k.id, depth + 1))}</ul>}
              </li>
            );
          };
          return (
            <section key={ag.id} className="rounded-lg border border-(--g-border) bg-(--g-surface) p-4">
              <h2 className="text-[15px] font-medium">
                {ag.name} <span className="text-[13px] font-normal text-(--g-text-2)">· {g.campaigns[ag.campaignId]?.name}</span>
              </h2>
              <div className="mt-2 flex justify-between border-b border-(--g-border) pb-1 text-xs font-medium text-(--g-text-2)">
                <span>Product group</span>
                <span>Max. CPC</span>
              </div>
              {root ? <ul>{render(root.id, 0)}</ul> : <p className="py-3 text-[13px] text-(--g-text-2)">All products ({ag.cpcBid != null ? `$${ag.cpcBid.toFixed(2)}` : "no bid"}). Subdivide in the product groups editor to bid by brand, category or item ID.</p>}
            </section>
          );
        })}
      </div>
    </>
  );
}
