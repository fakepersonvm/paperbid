"use client";
// Assets (Campaigns > Assets > Assets): every asset link at account, campaign, ad group and asset group level with
// asset type, level, source (Advertiser / Automatically created / Created by Google AI), review status, performance
// label and metrics (grain "asset"). Sources: https://support.google.com/google-ads/answer/7331111 (assets),
// SOURCES.sitelinks/callouts (verified 2026-11). OWNER: google ui-manage.

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { spec, type GoogleAssetLink } from "@/components/google/shell/engine";
import { CoachTip, GLinkButton, StatusLabel, UnderlineTabs, gFocus } from "@/components/google/shell/ui";
import { useGoogleCommand } from "@/components/google/shell/use-command";
import { ManageFrame, scopedCampaigns, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { ReportTable } from "../report-table";
import { BulkButton } from "../bulk";
import { PauseGlyph } from "../inline-edit";
import type { ColumnDef, FilterField } from "../data-table";
import { assetLinkStatusInfo, assetText, humanize } from "../lib/entities";
import { CAMPAIGN_METRICS } from "./campaigns";
import { StatusDot } from "@/components/google/shell/ui";

const LEVEL_LABEL: Record<GoogleAssetLink["level"], string> = { CUSTOMER: "Account", CAMPAIGN: "Campaign", AD_GROUP: "Ad group", ASSET_GROUP: "Asset group" };
const PERF_TONE: Record<string, string> = { BEST: "text-(--g-green)", GOOD: "text-(--g-green)", LOW: "text-(--g-red)" };

type Tab = "all" | "text" | "images" | "videos" | "sitelinks" | "callouts" | "other";
const TAB_TYPES: Record<Tab, string[] | null> = {
  all: null,
  text: ["TEXT"],
  images: ["IMAGE"],
  videos: ["YOUTUBE_VIDEO"],
  sitelinks: ["SITELINK"],
  callouts: ["CALLOUT"],
  other: ["STRUCTURED_SNIPPET", "CALL", "LEAD_FORM", "PRICE", "PROMOTION", "LOCATION", "MOBILE_APP", "CALL_TO_ACTION", "PAGE_FEED", "MEDIA_BUNDLE"],
};

export function AssetsPage() {
  return <ManageFrame>{(s) => <AssetsView s={s} />}</ManageFrame>;
}

function AssetsView({ s }: { s: ReadyScope }) {
  const g = s.state.google;
  const [tab, setTab] = useState<Tab>("all");
  const { run } = useGoogleCommand("google.asset.action");
  const links = useMemo(() => {
    const camps = new Set(scopedCampaigns(s).map((c) => c.id));
    const campaignOf = (l: GoogleAssetLink) => (l.level === "CAMPAIGN" ? l.ownerId : l.level === "AD_GROUP" ? g.adGroups[l.ownerId]?.campaignId : l.level === "ASSET_GROUP" ? g.assetGroups[l.ownerId]?.campaignId : null);
    return Object.values(g.assetLinks).filter((l) => {
      if (l.customerId !== s.customerId) return false;
      const a = g.assets[l.assetId];
      if (!a) return false;
      const types = TAB_TYPES[tab];
      if (types && !types.includes(a.type)) return false;
      if (l.level === "CUSTOMER") return !s.campaignId;
      const c = campaignOf(l);
      if (!c || !camps.has(c)) return false;
      if (s.adGroupId) return l.ownerId === s.adGroupId;
      return true;
    });
  }, [g, s, tab]);
  const campaignOf = (l: GoogleAssetLink) => (l.level === "CAMPAIGN" ? l.ownerId : l.level === "AD_GROUP" ? g.adGroups[l.ownerId]?.campaignId : l.level === "ASSET_GROUP" ? g.assetGroups[l.ownerId]?.campaignId : null);

  const attributes: ColumnDef<GoogleAssetLink>[] = [
    {
      id: "dot",
      header: "",
      width: "w-8",
      render: (l) => (l.status === "ENABLED" ? <StatusDot tone="green" /> : l.status === "PAUSED" ? <PauseGlyph /> : <StatusDot tone="red" />),
    },
    {
      id: "asset",
      header: "Asset",
      width: "min-w-64 max-w-[26rem]",
      sortValue: (l) => (g.assets[l.assetId] ? assetText(g.assets[l.assetId]!.data).toLowerCase() : ""),
      csv: (l) => (g.assets[l.assetId] ? assetText(g.assets[l.assetId]!.data) : ""),
      render: (l) => {
        const a = g.assets[l.assetId];
        if (!a) return null;
        if (a.data.type === "IMAGE") {
          const ph = a.data.image.placeholder;
          return (
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="flex h-10 items-center justify-center rounded text-lg" style={{ background: ph.background, color: ph.foreground, aspectRatio: `${a.data.image.width} / ${a.data.image.height}`, maxWidth: 76 }}>
                {ph.glyph}
              </span>
              <span className="min-w-0 text-xs">{assetText(a.data)}</span>
            </span>
          );
        }
        return <span className="line-clamp-2">{assetText(a.data)}</span>;
      },
    },
    { id: "assetType", header: "Asset type", sortValue: (l) => l.fieldType, csv: (l) => fieldLabel(l, g), render: (l) => fieldLabel(l, g) },
    { id: "level", header: "Level", sortValue: (l) => l.level, csv: (l) => LEVEL_LABEL[l.level], render: (l) => LEVEL_LABEL[l.level] },
    {
      id: "addedTo",
      header: "Added to",
      csv: (l) => ownerName(l, g),
      sortValue: (l) => ownerName(l, g),
      render: (l) => (
        <span className="block">
          {ownerName(l, g)}
          {l.level !== "CUSTOMER" && l.level !== "CAMPAIGN" && <span className="block text-xs text-(--g-text-2)">{g.campaigns[campaignOf(l) ?? ""]?.name}</span>}
        </span>
      ),
    },
    { id: "source", header: "Source", sortValue: (l) => l.source, csv: (l) => spec.ASSET_SOURCE_LABELS[l.source], render: (l) => spec.ASSET_SOURCE_LABELS[l.source] },
    {
      id: "status",
      header: "Status",
      width: "min-w-32",
      sortValue: (l) => assetLinkStatusInfo(s.state, l).label,
      csv: (l) => assetLinkStatusInfo(s.state, l).label,
      render: (l) => {
        const st = assetLinkStatusInfo(s.state, l);
        return <StatusLabel tone={st.tone} label={st.label} details={st.details} />;
      },
    },
    {
      id: "performance",
      header: "Performance",
      description: "How this asset performs compared with other assets of the same type (Best, Good, Low, Learning, Pending)",
      sortValue: (l) => l.performanceLabel,
      csv: (l) => spec.ASSET_PERFORMANCE_LABELS[l.performanceLabel],
      render: (l) => <span className={cn("text-xs font-medium", PERF_TONE[l.performanceLabel])}>{spec.ASSET_PERFORMANCE_LABELS[l.performanceLabel]}</span>,
    },
  ];
  const filterFields: FilterField<GoogleAssetLink>[] = [
    { id: "text", label: "Asset", kind: "text", get: (l) => (g.assets[l.assetId] ? assetText(g.assets[l.assetId]!.data) : "") },
    { id: "level", label: "Level", kind: "enum", options: Object.entries(LEVEL_LABEL).map(([id, label]) => ({ id, label })), get: (l) => l.level },
    { id: "source", label: "Source", kind: "enum", options: Object.entries(spec.ASSET_SOURCE_LABELS).map(([id, label]) => ({ id, label })), get: (l) => l.source },
    { id: "perf", label: "Performance", kind: "enum", options: Object.entries(spec.ASSET_PERFORMANCE_LABELS).map(([id, label]) => ({ id, label })), get: (l) => l.performanceLabel },
  ];
  const sitelinksByCampaign = new Map<string, number>();
  for (const l of Object.values(g.assetLinks)) if (l.level === "CAMPAIGN" && l.status === "ENABLED" && g.assets[l.assetId]?.type === "SITELINK") sitelinksByCampaign.set(l.ownerId, (sitelinksByCampaign.get(l.ownerId) ?? 0) + 1);
  const fewSitelinks = scopedCampaigns(s, (c) => c.status === "ENABLED" && c.type === "SEARCH" && (sitelinksByCampaign.get(c.id) ?? 0) < 4).length;

  const setLinkStatus = (ids: string[], status: "ENABLED" | "PAUSED" | "REMOVED") => {
    const sel = links.filter((l) => ids.includes(l.id));
    return run(
      sel.map((l) =>
        status === "REMOVED" ? { type: "google.asset.unlink", payload: { assetId: l.assetId, level: l.level, ownerId: l.ownerId, fieldType: l.fieldType } } : { type: "google.asset.setLinkStatus", payload: { assetId: l.assetId, level: l.level, ownerId: l.ownerId, fieldType: l.fieldType, status } },
      ),
      { success: `${status === "REMOVED" ? "Removed" : status === "PAUSED" ? "Paused" : "Enabled"} ${sel.length} asset${sel.length === 1 ? "" : "s"}` },
    );
  };

  return (
    <>
      <PageHeader
        scope={s}
        title="Assets"
        actions={
          <GLinkButton href={s.href("/google/aw/assets/new")} variant="primary">
            <Plus className="size-4" aria-hidden="true" /> Add asset
          </GLinkButton>
        }
      />
      <UnderlineTabs
        className="mx-4 mb-3 sm:mx-6"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "all", label: "All" },
          { id: "text", label: "Text" },
          { id: "images", label: "Images" },
          { id: "videos", label: "Videos" },
          { id: "sitelinks", label: "Sitelinks" },
          { id: "callouts", label: "Callouts" },
          { id: "other", label: "Other" },
        ]}
      />
      <div className="px-4 pb-3 sm:px-6">
        {fewSitelinks > 0 && (
          <CoachTip title="Assets" learnMore="https://support.google.com/google-ads/answer/2375416">
            {fewSitelinks} Search campaign{fewSitelinks === 1 ? " has" : "s have"} fewer than 4 sitelinks. Assets (formerly extensions) make ads bigger and more useful; sitelinks need at least 2 to show. Account-level assets apply to every eligible campaign.
          </CoachTip>
        )}
      </div>
      <ReportTable
        key={tab}
        scope={s}
        tableId="assets"
        title="Assets"
        rows={links}
        rowKey={(l) => l.id}
        statusOf={(l) => l.status}
        grain="asset"
        keyOf={(r) => {
          const id = r.keys?.assetId;
          if (!id) return null;
          const owner = r.groupId ?? r.campaignId;
          const l = links.find((x) => x.assetId === id && (x.ownerId === owner || x.ownerId === r.campaignId || x.level === "CUSTOMER") && (!r.keys?.fieldType || x.fieldType === r.keys.fieldType));
          return l?.id ?? null;
        }}
        campaignIds={s.campaignId ? new Set([s.campaignId]) : null}
        attributes={attributes}
        fixed={["dot", "asset"]}
        defaultColumns={["assetType", "level", "addedTo", "source", "status", "performance", "impressions", "clicks", "ctr", "cost", "conversions"]}
        available={["assetType", "level", "addedTo", "source", "status", "performance", ...CAMPAIGN_METRICS]}
        filterFields={filterFields}
        totalsLabel="Total: Assets"
        accountTotalsLabel={null}
        deps={[links]}
        empty="No assets. Add sitelinks, callouts, images and more to make your ads more useful."
        bulkActions={(ids, clear) => (
          <>
            <BulkButton onClick={() => void setLinkStatus(ids, "ENABLED").then((r) => r?.every((x) => x.ok) && clear())}>Enable</BulkButton>
            <BulkButton onClick={() => void setLinkStatus(ids, "PAUSED").then((r) => r?.every((x) => x.ok) && clear())}>Pause</BulkButton>
            <BulkButton onClick={() => void setLinkStatus(ids, "REMOVED").then((r) => r?.every((x) => x.ok) && clear())}>Remove</BulkButton>
          </>
        )}
      />
      <p className={cn("px-6 pb-6 text-xs text-(--g-text-2)")}>
        Manage reusable assets in{" "}
        <a href={s.href("/google/aw/assetlibrary")} className={cn("rounded text-(--g-primary) hover:underline", gFocus)}>
          Tools › Shared library › Asset library
        </a>
        .
      </p>
    </>
  );
}

function fieldLabel(l: GoogleAssetLink, g: ReadyScope["state"]["google"]): string {
  const a = g.assets[l.assetId];
  const typeLabel = a ? (spec.ASSET_TYPES[a.type]?.label ?? humanize(a.type)) : "";
  if (a?.type === "TEXT" || a?.type === "IMAGE" || a?.type === "YOUTUBE_VIDEO") return humanize(l.fieldType);
  return typeLabel;
}

function ownerName(l: GoogleAssetLink, g: ReadyScope["state"]["google"]): string {
  if (l.level === "CUSTOMER") return "Account";
  if (l.level === "CAMPAIGN") return g.campaigns[l.ownerId]?.name ?? l.ownerId;
  if (l.level === "AD_GROUP") return g.adGroups[l.ownerId]?.name ?? l.ownerId;
  return g.assetGroups[l.ownerId]?.name ?? l.ownerId;
}
