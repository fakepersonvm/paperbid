"use client";
// Change history (Insights and reports > Change history): who changed what and when, old → new values, client type
// (Google Ads web interface, API, recommendations auto-apply...), filters by resource type / client / user, a daily
// bar chart of changes, and Undo for simple field updates (google.changeHistory.undo, optional engine command).
// Source: https://support.google.com/google-ads/answer/19888 (change history, up to 2 years; verified 2026-11).
// OWNER: google ui-manage.

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { addDays } from "@paperbid/engine";
import type { GoogleChangeEvent } from "@/components/google/shell/engine";
import { spec } from "@/components/google/shell/engine";
import { CoachTip, GButton, gFocus } from "@/components/google/shell/ui";
import { useGoogleCommand } from "@/components/google/shell/use-command";
import { ManageFrame, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { DataTable, FilterBar, DownloadButton, applyFilters, type ActiveFilter, type ColumnDef, type FilterField } from "../data-table";
import { fmtDateTime, fmtShortDate } from "../lib/format";
import { humanize } from "../lib/entities";
import { toZonedDate } from "@/lib/sim/display-zone.ts";

const CLIENT_LABEL: Record<GoogleChangeEvent["clientType"], string> = {
  GOOGLE_ADS_WEB_CLIENT: "Google Ads web interface",
  GOOGLE_ADS_API: "Google Ads API",
  GOOGLE_ADS_EDITOR: "Google Ads Editor",
  GOOGLE_ADS_RECOMMENDATIONS: "Recommendations",
  GOOGLE_ADS_RECOMMENDATIONS_SUBSCRIPTION: "Recommendations auto-apply",
  GOOGLE_ADS_AUTOMATED_RULE: "Automated rule",
  GOOGLE_ADS_SCRIPTS: "Google Ads scripts",
  INTERNAL_TOOL: "Google Ads (system)",
  OTHER: "Other",
};

const RESOURCE_LABEL: Partial<Record<GoogleChangeEvent["resourceType"], string>> = {
  CUSTOMER: "Account",
  CAMPAIGN: "Campaign",
  CAMPAIGN_BUDGET: "Budget",
  BIDDING_STRATEGY: "Bid strategy",
  AD_GROUP: "Ad group",
  AD: "Ad",
  AD_GROUP_CRITERION: "Keywords and targeting (ad group)",
  CAMPAIGN_CRITERION: "Targeting (campaign)",
  SHARED_SET: "Shared library",
  SHARED_CRITERION: "Shared library item",
  ASSET: "Asset",
  ASSET_LINK: "Asset association",
  ASSET_GROUP: "Asset group",
  LISTING_GROUP: "Listing group",
  ASSET_GROUP_SIGNAL: "Asset group signal",
  AUDIENCE: "Audience",
  USER_LIST: "Audience list",
  CONVERSION_ACTION: "Conversion action",
  EXPERIMENT: "Experiment",
  RECOMMENDATION: "Recommendation",
  LABEL: "Label",
  BILLING: "Billing",
  ACCESS: "Access",
};

export function ChangeHistoryPage() {
  return <ManageFrame>{(s) => <ChangeHistoryView s={s} />}</ManageFrame>;
}

function ChangeHistoryView({ s }: { s: ReadyScope }) {
  const g = s.state.google;
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" } | null>({ id: "at", dir: "desc" });
  const { run } = useGoogleCommand("google.changeHistory.action");
  const lookbackStart = addDays(s.today, -spec.SIM_LIMITS.changeHistoryLookbackDays);
  const events = useMemo(
    () =>
      g.changeHistory.filter((e) => {
        if (e.customerId !== s.customerId) return false;
        const d = toZonedDate(e.at);
        if (d < s.range.from || d > s.range.to || d < lookbackStart) return false;
        if (s.campaignId && e.campaignId !== s.campaignId) return false;
        if (s.adGroupId && e.adGroupId !== s.adGroupId) return false;
        return true;
      }),
    [g.changeHistory, s.customerId, s.range, s.campaignId, s.adGroupId, lookbackStart],
  );
  const fields: FilterField<GoogleChangeEvent>[] = [
    { id: "resource", label: "Change type", kind: "enum", options: Object.entries(RESOURCE_LABEL).map(([id, label]) => ({ id, label: label! })), get: (e) => e.resourceType },
    { id: "client", label: "Client type", kind: "enum", options: Object.entries(CLIENT_LABEL).map(([id, label]) => ({ id, label })), get: (e) => e.clientType },
    { id: "op", label: "Operation", kind: "enum", options: [{ id: "CREATE", label: "Added" }, { id: "UPDATE", label: "Changed" }, { id: "REMOVE", label: "Removed" }], get: (e) => e.operation },
    { id: "user", label: "User", kind: "text", get: (e) => e.userEmail },
    { id: "summary", label: "Change", kind: "text", get: (e) => e.summary },
  ];
  const rows = applyFilters(events, fields, filters);
  const chart = useMemo(() => {
    const by = new Map<string, number>();
    for (const e of rows) by.set(toZonedDate(e.at), (by.get(toZonedDate(e.at)) ?? 0) + 1);
    const out: Array<{ date: string; changes: number }> = [];
    for (let d = s.range.from; d <= s.range.to; d = addDays(d, 1)) out.push({ date: d, changes: by.get(d) ?? 0 });
    return out;
  }, [rows, s.range]);

  const cols: ColumnDef<GoogleChangeEvent>[] = [
    { id: "at", header: "Date & time", width: "min-w-40", sortValue: (e) => e.at, csv: (e) => fmtDateTime(e.at), render: (e) => <span className="whitespace-nowrap tabular-nums">{fmtDateTime(e.at)}</span> },
    {
      id: "user",
      header: "User",
      width: "min-w-44",
      sortValue: (e) => e.userEmail,
      csv: (e) => e.userEmail,
      render: (e) => (
        <span className="block">
          {e.userEmail}
          <span className="block text-xs text-(--g-text-2)">{CLIENT_LABEL[e.clientType]}</span>
        </span>
      ),
    },
    { id: "campaign", header: "Campaign", sortValue: (e) => (e.campaignId ? (g.campaigns[e.campaignId]?.name ?? "") : ""), csv: (e) => (e.campaignId ? (g.campaigns[e.campaignId]?.name ?? "") : ""), render: (e) => (e.campaignId ? g.campaigns[e.campaignId]?.name : "—") },
    { id: "adGroup", header: "Ad group", sortValue: (e) => (e.adGroupId ? (g.adGroups[e.adGroupId]?.name ?? "") : ""), csv: (e) => (e.adGroupId ? (g.adGroups[e.adGroupId]?.name ?? g.assetGroups[e.adGroupId]?.name ?? "") : ""), render: (e) => (e.adGroupId ? (g.adGroups[e.adGroupId]?.name ?? g.assetGroups[e.adGroupId]?.name) : "—") },
    {
      id: "changes",
      header: "Changes",
      width: "min-w-80",
      wrap: true,
      csv: (e) => e.summary,
      render: (e) => {
        const expanded = open.has(e.id);
        const hasDetail = e.changedFields.length > 0 && (e.oldValue || e.newValue);
        return (
          <span className="block">
            <span className="text-xs text-(--g-text-2)">
              {RESOURCE_LABEL[e.resourceType] ?? humanize(e.resourceType)} {e.operation === "CREATE" ? "added" : e.operation === "REMOVE" ? "removed" : "changed"}
            </span>
            <span className="block">{e.summary}</span>
            {hasDetail && (
              <button
                type="button"
                onClick={() => {
                  const n = new Set(open);
                  if (expanded) n.delete(e.id);
                  else n.add(e.id);
                  setOpen(n);
                }}
                className={cn("mt-0.5 inline-flex items-center gap-0.5 rounded text-xs text-(--g-primary) hover:underline", gFocus)}
              >
                {expanded ? <ChevronDown className="size-3.5" aria-hidden="true" /> : <ChevronRight className="size-3.5" aria-hidden="true" />}
                {expanded ? "Hide details" : "Show details"}
              </button>
            )}
            {expanded && (
              <dl className="mt-1 space-y-0.5 rounded bg-(--g-surface-2) p-2 text-xs">
                {e.changedFields.map((f) => (
                  <div key={f} className="grid grid-cols-[8rem_1fr] gap-2">
                    <dt className="text-(--g-text-2)">{humanize(f.replace(/([A-Z])/g, "_$1"))}</dt>
                    <dd className="break-all">
                      {e.oldValue && f in e.oldValue && <span className="text-(--g-red) line-through">{show(e.oldValue[f])}</span>}
                      {e.oldValue && f in e.oldValue && " → "}
                      <span className="text-(--g-green)">{show(e.newValue?.[f])}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </span>
        );
      },
    },
    {
      id: "undo",
      header: "",
      render: (e) =>
        e.operation === "UPDATE" && e.oldValue && e.clientType !== "INTERNAL_TOOL" ? (
          <GButton size="sm" variant="text" onClick={() => void run({ type: "google.changeHistory.undo", payload: { changeEventId: e.id } }, { success: "Change undone" })}>
            Undo
          </GButton>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader scope={s} title="Change history" />
      <div className="px-4 pb-3 sm:px-6">
        <CoachTip title="Change history">
          Use change history to connect performance shifts to edits. Smart Bidding re-enters learning after big changes (new strategy, goal or composition changes), so look here first when results move.
        </CoachTip>
      </div>
      <div className="mx-4 mb-6 rounded-lg border border-(--g-border) bg-(--g-surface) sm:mx-6">
        <div className="h-44 border-b border-(--g-border) p-4" role="img" aria-label="Changes per day">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart}>
              <CartesianGrid vertical={false} stroke="var(--g-border)" />
              <XAxis dataKey="date" tickFormatter={fmtShortDate} tick={{ fill: "var(--g-text-2)", fontSize: 11 }} tickLine={false} minTickGap={24} />
              <YAxis allowDecimals={false} tick={{ fill: "var(--g-text-2)", fontSize: 11 }} axisLine={false} tickLine={false} width={32} />
              <Tooltip labelFormatter={(d) => fmtShortDate(String(d))} formatter={(v) => [v, "Changes"]} contentStyle={{ background: "var(--g-surface)", border: "1px solid var(--g-border)", borderRadius: 8, fontSize: 12 }} />
              <Bar dataKey="changes" fill="var(--g-chart-1)" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--g-border) px-3 py-1.5">
          <FilterBar fields={fields} filters={filters} onFilters={setFilters} showStatus={false} />
          <DownloadButton title="Change history" range={s.range} columns={cols.filter((c) => c.id !== "undo")} rows={rows} />
        </div>
        <DataTable rows={rows} columns={cols} rowKey={(e) => e.id} sort={sort} onSort={setSort} empty="No changes in this date range" />
      </div>
    </>
  );
}

function show(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}
