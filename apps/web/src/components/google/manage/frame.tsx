"use client";
// Loading frame + scope helpers shared by the management pages. OWNER: google ui-manage.

import type { ReactNode } from "react";
import type { SimState } from "@paperbid/engine";
import { useGoogleScope, type GoogleScope } from "@/components/google/shell/scope";
import { Skeleton } from "@/components/google/shell/ui";
import type { GoogleAdGroup, GoogleAssetGroup, GoogleCampaign } from "@/components/google/shell/engine";

export interface ReadyScope extends GoogleScope {
  state: SimState;
  customerId: string;
}

/** Renders `children(scope)` once the workspace is loaded and a Google account is selected. */
export function ManageFrame({ children }: { children: (scope: ReadyScope) => ReactNode }) {
  const scope = useGoogleScope();
  if (!scope.state || !scope.customerId) return scope.state && !scope.accounts.length ? null : <PageSkeleton />;
  return <>{children(scope as ReadyScope)}</>;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4 px-6 py-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-7 w-64" />
      <Skeleton className="h-64 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

/** Campaigns of the account in scope (drafts excluded; removed kept for "All" filters). */
export function scopedCampaigns(s: ReadyScope, filter?: (c: GoogleCampaign) => boolean): GoogleCampaign[] {
  return Object.values(s.state.google.campaigns)
    .filter((c) => c.customerId === s.customerId && !c.isDraft && (!s.campaignId || c.id === s.campaignId) && (!filter || filter(c)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function scopedAdGroups(s: ReadyScope, filter?: (g: GoogleAdGroup, c: GoogleCampaign) => boolean): GoogleAdGroup[] {
  const camps = new Map(scopedCampaigns(s).map((c) => [c.id, c]));
  return Object.values(s.state.google.adGroups)
    .filter((g) => camps.has(g.campaignId) && (!s.adGroupId || g.id === s.adGroupId) && (!filter || filter(g, camps.get(g.campaignId)!)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function scopedAssetGroups(s: ReadyScope): GoogleAssetGroup[] {
  const camps = new Set(scopedCampaigns(s).map((c) => c.id));
  return Object.values(s.state.google.assetGroups)
    .filter((g) => camps.has(g.campaignId) && (!s.adGroupId || g.id === s.adGroupId))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function idSet(xs: Array<{ id: string }>): Set<string> {
  return new Set(xs.map((x) => x.id));
}

/** Stat-row filters matching the scope (campaign / ad group). */
export function scopeSets(s: ReadyScope): { campaignIds: Set<string> | null; groupIds: Set<string> | null } {
  return { campaignIds: s.campaignId ? new Set([s.campaignId]) : null, groupIds: s.adGroupId ? new Set([s.adGroupId]) : null };
}
