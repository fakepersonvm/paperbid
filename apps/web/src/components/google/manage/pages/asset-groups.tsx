"use client";
// Asset groups table (Performance Max). Status, Ad Strength with action items, asset counts, search themes / audience
// signal summary, metrics. OWNER: google ui-manage.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { spec, type GoogleAssetGroup } from "@/components/google/shell/engine";
import { CoachTip, GLinkButton, StatusLabel, gFocus } from "@/components/google/shell/ui";
import { ManageFrame, scopedAssetGroups, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { ReportTable, type EditTarget } from "../report-table";
import { StatusMenu } from "../inline-edit";
import { BulkEditMenu } from "../bulk";
import type { ColumnDef } from "../data-table";
import { assetGroupStatusInfo } from "../lib/entities";
import { CAMPAIGN_METRICS } from "./campaigns";
import { AdStrengthCell } from "./ads";

export function AssetGroupsPage() {
  return <ManageFrame>{(s) => <AssetGroupsView s={s} />}</ManageFrame>;
}

function AssetGroupsView({ s }: { s: ReadyScope }) {
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const g = s.state.google;
  const groups = useMemo(() => scopedAssetGroups(s), [s]);
  const counts = (ag: GoogleAssetGroup) => {
    const links = Object.values(g.assetLinks).filter((l) => l.level === "ASSET_GROUP" && l.ownerId === ag.id && l.status !== "REMOVED");
    const n = (f: string[]) => links.filter((l) => f.includes(l.fieldType)).length;
    const sig = Object.values(g.assetGroupSignals).filter((x) => x.assetGroupId === ag.id);
    return {
      text: n(["HEADLINE", "LONG_HEADLINE", "DESCRIPTION"]),
      images: n(["MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "PORTRAIT_MARKETING_IMAGE", "LOGO", "LANDSCAPE_LOGO"]),
      videos: n(["YOUTUBE_VIDEO"]),
      themes: sig.filter((x) => x.signal.kind === "SEARCH_THEME").length,
      audience: sig.find((x) => x.signal.kind === "AUDIENCE"),
    };
  };
  const attributes: ColumnDef<GoogleAssetGroup>[] = [
    { id: "dot", header: "", width: "w-8", render: (a) => <StatusMenu entity="assetGroup" id={a.id} status={a.status} /> },
    {
      id: "name",
      header: "Asset group",
      width: "min-w-52",
      sortValue: (a) => a.name.toLowerCase(),
      csv: (a) => a.name,
      render: (a) => (
        <span className="block">
          <button type="button" onClick={() => setEdit({ entity: "assetGroup", id: a.id })} className={cn("rounded text-left font-medium text-(--g-primary) hover:underline", gFocus)}>
            {a.name}
          </button>
          <span className="mt-0.5 flex gap-3 text-xs">
            <Link href={s.href("/google/aw/assetgroups/edit", { assetGroupId: a.id, campaignId: a.campaignId })} className={cn("rounded text-(--g-primary) hover:underline", gFocus)}>
              Edit assets
            </Link>
            <Link href={s.href("/google/aw/assets", { campaignId: a.campaignId, adGroupId: a.id })} className={cn("rounded text-(--g-primary) hover:underline", gFocus)}>
              View asset details
            </Link>
          </span>
        </span>
      ),
    },
    { id: "campaign", header: "Campaign", sortValue: (a) => g.campaigns[a.campaignId]?.name ?? "", csv: (a) => g.campaigns[a.campaignId]?.name ?? "", render: (a) => g.campaigns[a.campaignId]?.name },
    {
      id: "status",
      header: "Status",
      width: "min-w-36",
      sortValue: (a) => assetGroupStatusInfo(s.state, a).label,
      csv: (a) => assetGroupStatusInfo(s.state, a).label,
      render: (a) => {
        const st = assetGroupStatusInfo(s.state, a);
        return <StatusLabel tone={st.tone} label={st.label} details={st.details} />;
      },
    },
    { id: "adStrength", header: "Ad strength", sortValue: (a) => spec.AD_STRENGTH_RANK[a.adStrength], csv: (a) => spec.AD_STRENGTH_LABEL[a.adStrength], render: (a) => <AdStrengthCell strength={a.adStrength} items={a.adStrengthActionItems} /> },
    {
      id: "assets",
      header: "Assets",
      csv: (a) => {
        const c = counts(a);
        return `${c.text} text, ${c.images} images, ${c.videos} videos`;
      },
      render: (a) => {
        const c = counts(a);
        return (
          <span className="text-xs text-(--g-text-2)">
            {c.text} text · {c.images} images · {c.videos ? `${c.videos} videos` : "Auto-generated videos"}
          </span>
        );
      },
    },
    {
      id: "signals",
      header: "Signals",
      csv: (a) => `${counts(a).themes} search themes`,
      render: (a) => {
        const c = counts(a);
        const aud = c.audience?.signal.kind === "AUDIENCE" ? g.audiences[c.audience.signal.audienceId]?.name : null;
        return (
          <span className="text-xs text-(--g-text-2)">
            {c.themes}/{50} search themes{aud ? ` · ${aud}` : " · No audience signal"}
          </span>
        );
      },
    },
  ];
  return (
    <>
      <PageHeader
        scope={s}
        title="Asset groups"
        actions={
          <GLinkButton href={s.href("/google/aw/assetgroups/new")} variant="primary">
            <Plus className="size-4" aria-hidden="true" /> New asset group
          </GLinkButton>
        }
      />
      <div className="px-4 pb-3 sm:px-6">
        <CoachTip title="Performance Max" learnMore="https://support.google.com/google-ads/answer/10724817">
          Each asset group is a set of creatives and signals for one theme. Aim for Excellent Ad Strength: plenty of headlines, images in all three ratios and at least one video (otherwise Google may auto-generate one). Search themes (up to 50) and an audience signal are hints, not targeting.
        </CoachTip>
      </div>
      <ReportTable
        scope={s}
        tableId="assetGroups"
        title="Asset groups"
        rows={groups}
        rowKey={(a) => a.id}
        statusOf={(a) => a.status}
        keyOf={(r) => (r.groupId && g.assetGroups[r.groupId] ? r.groupId : null)}
        campaignIds={s.campaignId ? new Set([s.campaignId]) : null}
        groupIds={s.adGroupId ? new Set([s.adGroupId]) : null}
        attributes={attributes}
        fixed={["dot", "name"]}
        defaultColumns={["campaign", ...spec.DEFAULT_COLUMNS.assetGroups.slice(0, 2), "assets", "signals", ...spec.DEFAULT_COLUMNS.assetGroups.slice(2)]}
        available={["campaign", "status", "adStrength", "assets", "signals", ...CAMPAIGN_METRICS]}
        totalsLabel="Total: Asset groups"
        empty="No asset groups. Asset groups belong to Performance Max campaigns."
        bulkActions={(ids, clear) => <BulkEditMenu entity="assetGroup" ids={ids} clear={clear} />}
        highlightKey={s.params.get("assetGroupId")}
        edit={edit}
        onCloseEdit={() => setEdit(null)}
      />
    </>
  );
}
