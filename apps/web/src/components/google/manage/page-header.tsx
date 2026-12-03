"use client";
// Page header used by every Google Ads (simulated) management page: scope picker (All campaigns › campaign › ad group),
// page title, date range picker, and the data-freshness note. OWNER: google ui-manage.

import type { ReactNode } from "react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import { cn } from "@/components/ui/cn";
import type { GoogleScope } from "@/components/google/shell/scope";
import { spec } from "@/components/google/shell/engine";
import { HoverCard, Menu, StatusDot, gFocus } from "@/components/google/shell/ui";
import { campaignStatusInfo } from "./lib/entities";
import { DateRangePicker } from "./date-range";

export function PageHeader({
  scope,
  title,
  actions,
  showScope = true,
  showDate = true,
  subtitle,
}: {
  scope: GoogleScope;
  title: string;
  actions?: ReactNode;
  showScope?: boolean;
  showDate?: boolean;
  subtitle?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-4 pb-2 pt-4 sm:px-6">
      <div className="min-w-0">
        {showScope && <ScopePicker scope={scope} />}
        <h1 className="mt-1 text-[22px] font-normal leading-8 text-(--g-text)">{title}</h1>
        {subtitle && <div className="mt-0.5 text-[13px] text-(--g-text-2)">{subtitle}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {actions}
        {showDate && <DateRangePicker scope={scope} />}
      </div>
    </div>
  );
}

export function ScopePicker({ scope }: { scope: GoogleScope }) {
  const s = scope.state;
  if (!s || !scope.customerId) return null;
  const campaigns = Object.values(s.google.campaigns)
    .filter((c) => c.customerId === scope.customerId && c.status !== "REMOVED" && !c.isDraft)
    .sort((a, b) => a.name.localeCompare(b.name));
  const campaign = scope.campaignId ? s.google.campaigns[scope.campaignId] : undefined;
  const groups = campaign
    ? [...Object.values(s.google.adGroups).filter((g) => g.campaignId === campaign.id && g.status !== "REMOVED"), ...Object.values(s.google.assetGroups).filter((g) => g.campaignId === campaign.id && g.status !== "REMOVED")]
    : [];
  const group = scope.adGroupId ? (s.google.adGroups[scope.adGroupId] ?? s.google.assetGroups[scope.adGroupId]) : undefined;
  const isPmax = campaign?.type === "PERFORMANCE_MAX";
  const crumb = "inline-flex max-w-[16rem] items-center gap-1 rounded px-1 py-0.5 text-[13px] text-(--g-text-2) hover:bg-(--g-hover)";
  return (
    <nav aria-label="Scope" className="flex flex-wrap items-center gap-0.5">
      <Menu
        label="Campaigns"
        width="w-80"
        items={[
          { label: "All campaigns", checked: !campaign, onSelect: () => scope.setParams({ campaignId: null, adGroupId: null }) },
          "divider",
          ...campaigns.map((c) => {
            const st = campaignStatusInfo(s, c);
            return {
              label: (
                <span className="flex items-center gap-2">
                  <StatusDot tone={c.status === "ENABLED" ? st.tone : "grey"} hollow={c.status !== "ENABLED"} />
                  <span className="truncate">{c.name}</span>
                </span>
              ),
              hint: spec.CAMPAIGN_TYPE_LABEL[c.type],
              checked: campaign?.id === c.id,
              onSelect: () => scope.setParams({ campaignId: c.id, adGroupId: null }),
            };
          }),
        ]}
        trigger={(p) => (
          <button type="button" {...p} className={cn(crumb, gFocus, !campaign && "font-medium text-(--g-text)")}>
            <span className="truncate">{campaign ? "Campaigns" : "All campaigns"}</span>
            <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
          </button>
        )}
      />
      {campaign && (
        <>
          <ChevronRight className="size-3.5 text-(--g-text-3)" aria-hidden="true" />
          <Menu
            label={isPmax ? "Asset groups" : "Ad groups"}
            width="w-80"
            items={[
              { label: `All ${isPmax ? "asset" : "ad"} groups`, checked: !group, onSelect: () => scope.setParams({ adGroupId: null }) },
              "divider",
              ...groups.map((g) => ({ label: g.name, checked: group?.id === g.id, onSelect: () => scope.setParams({ adGroupId: g.id }) })),
            ]}
            trigger={(p) => (
              <button type="button" {...p} className={cn(crumb, gFocus, !group && "font-medium text-(--g-text)")}>
                <span className="truncate">{campaign.name}</span>
                <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}
          />
        </>
      )}
      {group && (
        <>
          <ChevronRight className="size-3.5 text-(--g-text-3)" aria-hidden="true" />
          <span className={cn(crumb, "font-medium text-(--g-text)")}>{group.name}</span>
        </>
      )}
    </nav>
  );
}

/** Small "Data may be delayed" note shown above tables (Google: core stats refresh hourly, conversions later). */
export function DataFreshness({ delayed, range, today, stale, onRefresh }: { delayed: number; range: { to: string }; today: string; stale?: boolean; onRefresh?: () => void }) {
  if (stale)
    return (
      <p role="status" className="flex items-center gap-1.5 text-xs text-(--g-yellow)">
        <Info className="size-3.5" aria-hidden="true" />
        Data may be out of date.
        {onRefresh && (
          <button type="button" onClick={onRefresh} className={cn("rounded font-medium text-(--g-primary) hover:underline", gFocus)}>
            Refresh
          </button>
        )}
      </p>
    );
  if (!delayed && range.to < today) return null;
  return (
    <HoverCard
      content={
        <span className="block">
          <span className="block font-medium">Data may be delayed</span>
          <span className="block text-(--g-text-2)">
            Performance data isn&apos;t available instantly. Clicks, impressions and cost are refreshed about every hour; conversions can take longer to report and are counted on the date of the ad interaction, so recent days keep rising.
          </span>
        </span>
      }
    >
      <span tabIndex={0} className={cn("inline-flex items-center gap-1.5 rounded text-xs text-(--g-text-2)", gFocus)}>
        <Info className="size-3.5" aria-hidden="true" />
        Data may be delayed
      </span>
    </HoverCard>
  );
}
