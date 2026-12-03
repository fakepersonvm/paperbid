"use client";
// CONTRACT (fixed): the google ui-create team implements this; the google ui-manage team renders it
// when the user edits an entity from a table (Google Ads uses inline edits + full-page/side editors).
// Implementation: entity-specific editors (campaign settings, ad group, ad, keyword, PMax asset group) that
// dispatch the same commands as the full-page editors and call onClose() after a successful save.
// OWNER: google ui-create.

import Link from "next/link";
import { ExternalLink, X } from "lucide-react";
import { GBanner, GSpinner, StatusDot } from "./ui";
import { useGHref, useGoogle } from "./hooks";
import { CAMPAIGN_TYPES, adStatus, campaignPrimaryStatus, keywordStatus, KEYWORD_STATUS, AD_APPROVAL_STATUS, adApprovalKey } from "./lib/engine";
import { CampaignSettingsForm } from "./entity/campaign-settings";
import { AdForm, AdGroupEditForm, AssetGroupForm, KeywordEditForm } from "./entity/forms";

export interface GoogleEditPanelProps {
  entity: "campaign" | "adGroup" | "ad" | "keyword" | "assetGroup";
  id: string;
  onClose(): void;
}

const TITLES: Record<GoogleEditPanelProps["entity"], string> = {
  campaign: "Edit campaign",
  adGroup: "Edit ad group",
  ad: "Edit ad",
  keyword: "Edit keyword",
  assetGroup: "Edit asset group",
};

export function GoogleEditPanel({ entity, id, onClose }: GoogleEditPanelProps) {
  const ctx = useGoogle();
  const href = useGHref();
  if (!ctx.ready) return <GSpinner />;
  const g = ctx.g;
  const record = entity === "campaign" ? g.campaigns[id] : entity === "adGroup" ? g.adGroups[id] : entity === "ad" ? g.ads[id] : entity === "keyword" ? g.adGroupCriteria[id] : g.assetGroups[id];
  const fullPage =
    entity === "campaign"
      ? href("/google/aw/settings", { campaignId: id })
      : entity === "ad"
        ? href("/google/aw/ads/edit", { adId: id })
        : entity === "assetGroup"
          ? href("/google/aw/assetgroups/edit", { assetGroupId: id })
          : null;
  let status: { tone: "green" | "yellow" | "red" | "grey"; label: string } | null = null;
  let subtitle = "";
  if (ctx.state && record) {
    if (entity === "campaign") {
      const s = campaignPrimaryStatus(ctx.state, id);
      status = { tone: s.tone, label: s.label };
      subtitle = CAMPAIGN_TYPES[g.campaigns[id]!.type].label;
    } else if (entity === "ad") {
      const s = adStatus(ctx.state, id);
      const a = g.ads[id]!;
      const tone = s.key === "REMOVED" || s.key === "PAUSED" ? "grey" : (AD_APPROVAL_STATUS[adApprovalKey(a.policy.reviewStatus, a.policy.approvalStatus)]?.tone ?? "grey");
      status = { tone, label: s.label };
      subtitle = `${g.adGroups[a.adGroupId]?.name ?? ""} · ${g.campaigns[a.campaignId]?.name ?? ""}`;
    } else if (entity === "keyword") {
      const s = KEYWORD_STATUS[keywordStatus(ctx.state, id)];
      status = { tone: s.tone, label: s.label };
      const k = g.adGroupCriteria[id]!;
      subtitle = `${g.adGroups[k.adGroupId]?.name ?? ""} · ${g.campaigns[k.campaignId]?.name ?? ""}`;
    } else if (entity === "adGroup") {
      subtitle = g.campaigns[g.adGroups[id]!.campaignId]?.name ?? "";
    } else subtitle = g.campaigns[g.assetGroups[id]!.campaignId]?.name ?? "";
  }
  return (
    <div className="flex h-full min-h-0 flex-col bg-(--g-bg) text-(--g-text)" style={{ fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif' }}>
      <div className="flex items-start gap-3 border-b border-(--g-border) bg-(--g-surface) px-5 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg">{TITLES[entity]}</h2>
          <p className="flex flex-wrap items-center gap-3 truncate text-xs text-(--g-text-2)">
            {subtitle}
            {status && <StatusDot tone={status.tone} label={status.label} />}
          </p>
        </div>
        {fullPage && (
          <Link href={fullPage} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium text-(--g-primary) hover:bg-(--g-hover)">
            Open full editor <ExternalLink className="size-3.5" />
          </Link>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-(--g-text-2) hover:bg-(--g-hover)">
          <X className="size-5" />
        </button>
      </div>
      {/* No bottom padding: forms end in a sticky bottom-0 footer, which would otherwise float above the edge. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4">
        {!record ? (
          <GBanner tone="error">This {entity === "adGroup" ? "ad group" : entity === "assetGroup" ? "asset group" : entity} couldn&apos;t be found. It may have been removed.</GBanner>
        ) : entity === "campaign" ? (
          <CampaignSettingsForm key={id} ctx={ctx} campaignId={id} onDone={onClose} compact />
        ) : entity === "adGroup" ? (
          <AdGroupEditForm key={id} ctx={ctx} adGroupId={id} onDone={onClose} />
        ) : entity === "ad" ? (
          <AdForm key={id} ctx={ctx} adId={id} initialAdGroupId={g.ads[id]!.adGroupId} onDone={onClose} />
        ) : entity === "keyword" ? (
          g.adGroupCriteria[id]!.target.kind === "KEYWORD" ? <KeywordEditForm key={id} ctx={ctx} criterionId={id} onDone={onClose} /> : <GBanner tone="info">Only keywords can be edited here.</GBanner>
        ) : (
          <AssetGroupForm key={id} ctx={ctx} assetGroupId={id} initialCampaignId={g.assetGroups[id]!.campaignId} onDone={onClose} />
        )}
      </div>
    </div>
  );
}
