"use client";
// Ads table (Campaigns > Ads): ad preview text, approval status with policy details, Ad Strength with action items,
// ad type, metrics. Editing an ad creates a new ad in Google Ads (stats reset), so Edit opens the editor panel.
// OWNER: google ui-manage.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { spec, type GoogleAd } from "@/components/google/shell/engine";
import { CoachTip, GLinkButton, HoverCard, StatusLabel, gFocus } from "@/components/google/shell/ui";
import { ManageFrame, scopedAdGroups, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { ReportTable, type EditTarget } from "../report-table";
import { StatusMenu } from "../inline-edit";
import { BulkEditMenu } from "../bulk";
import type { ColumnDef, FilterField } from "../data-table";
import { adStatusInfo, adSummary, policyTopicLines } from "../lib/entities";
import { CAMPAIGN_METRICS } from "./campaigns";

export function AdsPage() {
  return <ManageFrame>{(s) => <AdsView s={s} />}</ManageFrame>;
}

const STRENGTH_TONE: Record<string, string> = { EXCELLENT: "bg-(--g-green)", GOOD: "bg-(--g-green)", AVERAGE: "bg-(--g-yellow)", POOR: "bg-(--g-red)", INCOMPLETE: "bg-(--g-red)" };

export function AdStrengthCell({ strength, items }: { strength: string; items: string[] }) {
  const label = spec.AD_STRENGTH_LABEL[strength as keyof typeof spec.AD_STRENGTH_LABEL] ?? strength;
  const rank = spec.AD_STRENGTH_RANK[strength as keyof typeof spec.AD_STRENGTH_RANK] ?? 0;
  const body = (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className="flex gap-0.5">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("h-1.5 w-3 rounded-full", i <= rank ? (STRENGTH_TONE[strength] ?? "bg-(--g-grey)") : "bg-(--g-surface-3)")} />
        ))}
      </span>
      <span>{label}</span>
    </span>
  );
  if (!items.length) return body;
  return (
    <HoverCard
      content={
        <span className="block">
          <span className="block font-medium">Ad strength: {label}</span>
          <span className="mt-1 block text-(--g-text-2)">Ways to improve:</span>
          <ul className="mt-1 list-disc pl-5 text-(--g-text-2)">
            {items.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </span>
      }
    >
      <span tabIndex={0} className={cn("rounded underline decoration-dotted decoration-(--g-text-3) underline-offset-4", gFocus)}>
        {body}
      </span>
    </HoverCard>
  );
}

function AdsView({ s }: { s: ReadyScope }) {
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const g = s.state.google;
  const groupIds = useMemo(() => new Set(scopedAdGroups(s).map((x) => x.id)), [s]);
  const ads = useMemo(() => Object.values(g.ads).filter((a) => groupIds.has(a.adGroupId)), [g.ads, groupIds]);

  const attributes: ColumnDef<GoogleAd>[] = [
    { id: "dot", header: "", width: "w-8", render: (a) => <StatusMenu entity="ad" id={a.id} status={a.status} /> },
    {
      id: "ad",
      header: "Ad",
      width: "min-w-80 max-w-[28rem]",
      sortValue: (a) => adSummary(a).headline.toLowerCase(),
      csv: (a) => `${adSummary(a).headline} ${adSummary(a).url} ${adSummary(a).description}`,
      render: (a) => {
        const x = adSummary(a);
        return (
          <span className="block">
            <span className="block text-[11px] text-(--g-text-2)">{x.kind}</span>
            <span className="block font-medium leading-5 text-(--g-primary)">{x.headline}</span>
            {x.url && <span className="block text-xs text-(--g-green)">{x.url}</span>}
            <span className="line-clamp-2 block text-xs text-(--g-text-2)">{x.description}</span>
            {a.status !== "REMOVED" && (
              <span className="mt-1 flex gap-3 text-xs">
                <button type="button" onClick={() => setEdit({ entity: "ad", id: a.id })} className={cn("rounded font-medium text-(--g-primary) hover:underline", gFocus)}>
                  Edit
                </button>
                {a.type === "RESPONSIVE_SEARCH_AD" && (
                  <Link href={s.href("/google/aw/ads/edit", { adId: a.id })} className={cn("rounded font-medium text-(--g-primary) hover:underline", gFocus)}>
                    View assets
                  </Link>
                )}
              </span>
            )}
          </span>
        );
      },
    },
    { id: "campaign", header: "Campaign", sortValue: (a) => g.campaigns[a.campaignId]?.name ?? "", csv: (a) => g.campaigns[a.campaignId]?.name ?? "", render: (a) => g.campaigns[a.campaignId]?.name },
    {
      id: "adGroup",
      header: "Ad group",
      sortValue: (a) => g.adGroups[a.adGroupId]?.name ?? "",
      csv: (a) => g.adGroups[a.adGroupId]?.name ?? "",
      render: (a) => (
        <Link href={s.href("/google/aw/ads", { campaignId: a.campaignId, adGroupId: a.adGroupId })} className={cn("text-(--g-primary) hover:underline", gFocus)}>
          {g.adGroups[a.adGroupId]?.name}
        </Link>
      ),
    },
    {
      id: "status",
      header: "Status",
      width: "min-w-36",
      sortValue: (a) => adStatusInfo(s.state, a).label,
      csv: (a) => adStatusInfo(s.state, a).label,
      render: (a) => {
        const st = adStatusInfo(s.state, a);
        return (
          <StatusLabel
            tone={st.tone}
            label={st.label}
            details={st.details}
            footer={
              st.action?.kind === "VIEW_POLICY" ? (
                <GLinkButton href={s.href("/google/aw/policymanager")} variant="text">
                  Go to Policy manager
                </GLinkButton>
              ) : undefined
            }
          />
        );
      },
    },
    { id: "adStrength", header: "Ad strength", description: "How well your ad follows best practices (relevance, quantity and diversity of assets)", sortValue: (a) => spec.AD_STRENGTH_RANK[a.adStrength], csv: (a) => spec.AD_STRENGTH_LABEL[a.adStrength], render: (a) => <AdStrengthCell strength={a.adStrength} items={a.adStrengthActionItems} /> },
    {
      id: "policyDetails",
      header: "Policy details",
      csv: (a) => policyTopicLines(a.policy.topics).map((x) => x.title).join("; "),
      render: (a) => {
        const lines = policyTopicLines(a.policy.topics);
        return lines.length ? <span className="text-xs">{lines.map((l) => l.title).join(", ")}</span> : <span className="text-(--g-text-3)">—</span>;
      },
    },
  ];

  const filterFields: FilterField<GoogleAd>[] = [
    { id: "text", label: "Ad text", kind: "text", get: (a) => `${adSummary(a).headline} ${adSummary(a).description}` },
    { id: "type", label: "Ad type", kind: "enum", options: [...new Set(ads.map((a) => a.type))].map((t) => ({ id: t, label: adSummary(ads.find((a) => a.type === t)!).kind })), get: (a) => a.type },
    { id: "status", label: "Approval status", kind: "enum", options: Object.values(spec.AD_APPROVAL_STATUS).map((d) => ({ id: d.label, label: d.label })), get: (a) => adStatusInfo(s.state, a).label },
    { id: "strength", label: "Ad strength", kind: "enum", options: Object.entries(spec.AD_STRENGTH_LABEL).map(([id, label]) => ({ id, label })), get: (a) => a.adStrength },
  ];

  const weakGroups = new Set(
    [...groupIds].filter((id) => {
      const ag = g.adGroups[id];
      if (!ag || ag.status !== "ENABLED" || g.campaigns[ag.campaignId]?.type !== "SEARCH") return false;
      const good = Object.values(g.ads).filter((a) => a.adGroupId === id && a.status === "ENABLED" && a.type === "RESPONSIVE_SEARCH_AD" && (a.adStrength === "GOOD" || a.adStrength === "EXCELLENT"));
      return good.length < 2;
    }),
  );

  return (
    <>
      <PageHeader
        scope={s}
        title="Ads"
        actions={
          <GLinkButton href={s.href("/google/aw/ads/new")} variant="primary">
            <Plus className="size-4" aria-hidden="true" /> New ad
          </GLinkButton>
        }
      />
      <div className="space-y-2 px-4 pb-3 sm:px-6">
        {weakGroups.size > 0 && (
          <CoachTip title="Ad Strength" learnMore="https://support.google.com/google-ads/answer/9921843">
            Google recommends at least one responsive search ad with Good or Excellent Ad Strength per ad group (up to 3 enabled RSAs per ad group). {weakGroups.size} ad group{weakGroups.size === 1 ? " doesn't" : "s don't"} have one yet. Editing an ad creates a new ad and resets its statistics.
          </CoachTip>
        )}
      </div>
      <ReportTable
        scope={s}
        tableId="ads"
        title="Ads"
        rows={ads}
        rowKey={(a) => a.id}
        statusOf={(a) => a.status}
        keyOf={(r) => r.adId}
        campaignIds={s.campaignId ? new Set([s.campaignId]) : null}
        groupIds={s.adGroupId ? new Set([s.adGroupId]) : null}
        attributes={attributes}
        fixed={["dot", "ad"]}
        defaultColumns={["campaign", "adGroup", ...spec.DEFAULT_COLUMNS.ads]}
        available={["campaign", "adGroup", "status", "adStrength", "policyDetails", ...CAMPAIGN_METRICS]}
        filterFields={filterFields}
        totalsLabel="Total: Ads"
        bulkActions={(ids, clear) => <BulkEditMenu entity="ad" ids={ids} clear={clear} />}
        highlightKey={s.params.get("adId")}
        edit={edit}
        onCloseEdit={() => setEdit(null)}
      />
    </>
  );
}
