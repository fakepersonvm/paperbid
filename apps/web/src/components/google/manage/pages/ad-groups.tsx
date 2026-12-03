"use client";
// Ad groups table (Campaigns > Ad groups): status, Default max. CPC (Manual CPC), ad group target CPA/ROAS overrides,
// ad group type, metrics. OWNER: google ui-manage.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Pencil, Plus } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { spec, type GoogleAdGroup } from "@/components/google/shell/engine";
import { CoachTip, GLinkButton, StatusLabel, gFocus } from "@/components/google/shell/ui";
import { ManageFrame, scopedAdGroups, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { ReportTable, type EditTarget } from "../report-table";
import { MoneyEditor, StatusMenu } from "../inline-edit";
import { BulkEditMenu } from "../bulk";
import type { ColumnDef, FilterField } from "../data-table";
import { adGroupStatusInfo, humanize, supportsAdGroupTargetCpa, usesManualBids } from "../lib/entities";
import { DASH, fmtMoney } from "../lib/format";
import { CAMPAIGN_METRICS } from "./campaigns";

export function AdGroupsPage() {
  return <ManageFrame>{(s) => <AdGroupsView s={s} />}</ManageFrame>;
}

function AdGroupsView({ s }: { s: ReadyScope }) {
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const groups = useMemo(() => scopedAdGroups(s), [s]);
  const g = s.state.google;
  const campaign = s.campaignId ? g.campaigns[s.campaignId] : undefined;
  if (campaign?.type === "PERFORMANCE_MAX")
    return (
      <>
        <PageHeader scope={s} title="Ad groups" />
        <div className="px-6">
          <CoachTip>Performance Max campaigns don&apos;t have ad groups. They use asset groups instead.</CoachTip>
          <p className="mt-3 text-sm">
            <Link className="text-(--g-primary) hover:underline" href={s.href("/google/aw/assetgroups")}>
              Go to asset groups
            </Link>
          </p>
        </div>
      </>
    );

  const attributes: ColumnDef<GoogleAdGroup>[] = [
    { id: "dot", header: "", width: "w-8", render: (a) => <StatusMenu entity="adGroup" id={a.id} status={a.status} /> },
    {
      id: "name",
      header: "Ad group",
      width: "min-w-52",
      sortValue: (a) => a.name.toLowerCase(),
      csv: (a) => a.name,
      render: (a) => (
        <span className="group flex items-start gap-1">
          <Link href={s.href("/google/aw/ads", { campaignId: a.campaignId, adGroupId: a.id })} className={cn("font-medium text-(--g-primary) hover:underline", gFocus)}>
            {a.name}
          </Link>
          <button type="button" aria-label={`Edit ${a.name}`} onClick={() => setEdit({ entity: "adGroup", id: a.id })} className={cn("rounded p-0.5 text-(--g-text-3) opacity-0 hover:bg-(--g-hover) group-hover:opacity-100 focus-visible:opacity-100", gFocus)}>
            <Pencil className="size-3.5" aria-hidden="true" />
          </button>
        </span>
      ),
    },
    {
      id: "campaign",
      header: "Campaign",
      sortValue: (a) => g.campaigns[a.campaignId]?.name ?? "",
      csv: (a) => g.campaigns[a.campaignId]?.name ?? "",
      render: (a) => (
        <Link href={s.href("/google/aw/adgroups", { campaignId: a.campaignId, adGroupId: null })} className={cn("text-(--g-primary) hover:underline", gFocus)}>
          {g.campaigns[a.campaignId]?.name}
        </Link>
      ),
    },
    {
      id: "status",
      header: "Status",
      width: "min-w-40",
      sortValue: (a) => adGroupStatusInfo(s.state, a).label,
      csv: (a) => adGroupStatusInfo(s.state, a).label,
      render: (a) => {
        const st = adGroupStatusInfo(s.state, a);
        return <StatusLabel tone={st.tone} label={st.label} details={st.details} />;
      },
    },
    {
      id: "maxCpc",
      header: "Default max. CPC",
      description: "The bid used for keywords in this ad group that don't have their own max. CPC",
      align: "right",
      sortValue: (a) => a.cpcBid,
      csv: (a) => (a.cpcBid == null ? DASH : fmtMoney(a.cpcBid)),
      render: (a) => {
        const c = g.campaigns[a.campaignId];
        if (!usesManualBids(c)) return <span className="text-(--g-text-3)" title="Bids are set by your bid strategy">{DASH}</span>;
        if (a.status === "REMOVED") return <span className="tabular-nums">{fmtMoney(a.cpcBid)}</span>;
        return (
          <MoneyEditor
            label="Default max. CPC"
            surface="google.adGroup.save"
            value={a.cpcBid}
            display={fmtMoney(a.cpcBid)}
            help="Keywords without their own max. CPC bid use this bid."
            onSave={(v, run) => run({ type: "google.adGroup.update", payload: { adGroupId: a.id, cpcBid: v } }, { success: "Default max. CPC updated" })}
          />
        );
      },
    },
    {
      id: "targetCpa",
      header: "Target CPA",
      align: "right",
      sortValue: (a) => a.targetCpa,
      csv: (a) => (a.targetCpa == null ? DASH : fmtMoney(a.targetCpa)),
      render: (a) => {
        const c = g.campaigns[a.campaignId];
        if (!supportsAdGroupTargetCpa(c)) return <span className="text-(--g-text-3)">{DASH}</span>;
        return (
          <MoneyEditor
            label="Ad group target CPA"
            surface="google.adGroup.save"
            value={a.targetCpa}
            allowEmpty
            emptyLabel={`Leave empty to use the campaign target (${fmtMoney(c?.bidding.targetCpa ?? null)})`}
            display={a.targetCpa == null ? <span className="text-(--g-text-2)">{fmtMoney(c?.bidding.targetCpa ?? null)} (campaign)</span> : fmtMoney(a.targetCpa)}
            onSave={(v, run) => run({ type: "google.adGroup.update", payload: { adGroupId: a.id, targetCpa: v } }, { success: "Target CPA updated" })}
          />
        );
      },
    },
    { id: "adGroupType", header: "Ad group type", sortValue: (a) => a.type, csv: (a) => humanize(a.type), render: (a) => humanize(a.type).replace("Search standard", "Standard") },
  ];

  const filterFields: FilterField<GoogleAdGroup>[] = [
    { id: "name", label: "Ad group name", kind: "text", get: (a) => a.name },
    { id: "campaign", label: "Campaign name", kind: "text", get: (a) => g.campaigns[a.campaignId]?.name ?? "" },
    { id: "status", label: "Ad group status", kind: "enum", options: Object.entries(spec.AD_GROUP_STATUS).map(([, d]) => ({ id: d.label, label: d.label })).filter((o, i, arr) => arr.findIndex((x) => x.id === o.id) === i), get: (a) => adGroupStatusInfo(s.state, a).label },
  ];

  return (
    <>
      <PageHeader
        scope={s}
        title="Ad groups"
        actions={
          <GLinkButton href={s.href("/google/aw/adgroups/new")} variant="primary">
            <Plus className="size-4" aria-hidden="true" /> New ad group
          </GLinkButton>
        }
      />
      <div className="px-4 pb-3 sm:px-6">
        <CoachTip title="Ad groups">
          Group closely related keywords with ads written for them. Tight themes raise ad relevance, one of the three Quality Score components.
        </CoachTip>
      </div>
      <ReportTable
        scope={s}
        tableId="adGroups"
        title="Ad groups"
        rows={groups}
        rowKey={(a) => a.id}
        statusOf={(a) => a.status}
        keyOf={(r) => r.groupId}
        campaignIds={s.campaignId ? new Set([s.campaignId]) : null}
        groupIds={s.adGroupId ? new Set([s.adGroupId]) : null}
        statFilter={(r) => !!r.groupId && !!g.adGroups[r.groupId]}
        attributes={attributes}
        fixed={["dot", "name"]}
        defaultColumns={["campaign", ...spec.DEFAULT_COLUMNS.adGroups.slice(0, 1), "maxCpc", ...spec.DEFAULT_COLUMNS.adGroups.slice(1)]}
        available={["campaign", "status", "maxCpc", "targetCpa", "adGroupType", ...CAMPAIGN_METRICS]}
        filterFields={filterFields}
        totalsLabel="Total: Ad groups"
        empty={
          <span>
            No ad groups.{" "}
            <Link className="text-(--g-primary) hover:underline" href={s.href("/google/aw/adgroups/new")}>
              Create an ad group
            </Link>
          </span>
        }
        bulkActions={(ids, clear) => <BulkEditMenu entity="adGroup" ids={ids} clear={clear} />}
        edit={edit}
        onCloseEdit={() => setEdit(null)}
      />
    </>
  );
}
