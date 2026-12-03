"use client";
// Search terms report (Insights and reports > Search terms): what people actually searched, how it matched (search term
// match type incl. close variants, AI Max, Performance Max), Added/Excluded, triggering keyword, AI Max "Source", and
// the row actions "Add as keyword" / "Add as negative keyword". Low-volume terms are hidden for privacy.
// Sources: https://support.google.com/google-ads/answer/2472708, AI Max reporting https://support.google.com/google-ads/answer/15910187
// (verified 2026-11). OWNER: google ui-manage.

import { useMemo, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { model, spec, type KeywordMatchType } from "@/components/google/shell/engine";
import { CoachTip, GButton, GSelect, HoverCard } from "@/components/google/shell/ui";
import { useGoogleCommand } from "@/components/google/shell/use-command";
import { ManageFrame, scopedAdGroups, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { ReportTable } from "../report-table";
import { BulkButton } from "../bulk";
import type { ColumnDef, FilterField } from "../data-table";
import { selectStats } from "../lib/report";
import { OTHER_TERMS_KEY, addedExcludedLabel, buildSearchTerms, matchTypeLabel, norm, sourceLabel, type SearchTermRow } from "../lib/search-terms";
import { fmtInt, fmtMoney } from "../lib/format";
import { CAMPAIGN_METRICS } from "./campaigns";
import { AddNegativesDialog } from "./negative-keywords";

export function SearchTermsPage() {
  return <ManageFrame>{(s) => <SearchTermsView s={s} />}</ManageFrame>;
}

const keyOfStat = (r: { campaignId: string; groupId?: string; keys?: Record<string, string> }) => {
  const t = r.keys?.searchTerm ?? "";
  if (!t || t === OTHER_TERMS_KEY) return OTHER_TERMS_KEY;
  return `${r.campaignId}|${r.groupId ?? ""}|${norm(t)}|${r.keys?.criterionId ?? ""}|${r.keys?.matchType ?? "BROAD"}`;
};

function SearchTermsView({ s }: { s: ReadyScope }) {
  const g = s.state.google;
  const [addKw, setAddKw] = useState<SearchTermRow[] | null>(null);
  const [addNeg, setAddNeg] = useState<SearchTermRow[] | null>(null);
  const groupIds = useMemo(() => (s.adGroupId ? new Set([s.adGroupId]) : null), [s.adGroupId]);
  const campaignIds = useMemo(() => (s.campaignId ? new Set([s.campaignId]) : null), [s.campaignId]);
  const result = useMemo(
    () => buildSearchTerms(s.state, selectStats(s.state, { customerId: s.customerId, range: s.range, grain: "searchTerm", campaignIds, groupIds })),
    [s.state, s.customerId, s.range, campaignIds, groupIds],
  );
  const rows = result.rows;
  const hasAiMax = rows.some((r) => r.source.startsWith("AI_MAX"));

  const kwText = (r: SearchTermRow) => {
    const k = g.adGroupCriteria[r.criterionId];
    return k?.target.kind === "KEYWORD" ? model.formatKeyword(k.target.text, k.target.matchType) : r.source === "PMAX" ? "—" : r.source.startsWith("AI_MAX") ? "AI Max" : "—";
  };
  const attributes: ColumnDef<SearchTermRow>[] = [
    { id: "term", header: "Search term", width: "min-w-56", sortValue: (r) => r.searchTerm.toLowerCase(), csv: (r) => r.searchTerm, render: (r) => <span className="font-medium">{r.searchTerm}</span> },
    { id: "matchType", header: "Match type", description: "How the search term matched your keyword (search term match type), including close variants", sortValue: (r) => r.matchType, csv: (r) => matchTypeLabel(r.matchType), render: (r) => matchTypeLabel(r.matchType) },
    {
      id: "addedExcluded",
      header: "Added/Excluded",
      sortValue: (r) => addedExcludedLabel(r),
      csv: (r) => addedExcludedLabel(r),
      render: (r) => {
        const label = addedExcludedLabel(r);
        if (!r.excludedBy) return <span className={label === "None" ? "text-(--g-text-3)" : ""}>{label}</span>;
        return (
          <HoverCard content={<span className="block text-(--g-text-2)">Excluded by the {r.excludedBy.level === "AD_GROUP" ? "ad group" : r.excludedBy.level === "CAMPAIGN" ? "campaign" : r.excludedBy.level === "LIST" ? "negative keyword list" : "account-level"} negative keyword {model.formatKeyword(r.excludedBy.text, r.excludedBy.matchType)}. Ads no longer show for it, but past data stays in this report.</span>}>
            <span tabIndex={0} className="underline decoration-dotted underline-offset-4">
              {label}
            </span>
          </HoverCard>
        );
      },
    },
    { id: "campaign", header: "Campaign", sortValue: (r) => g.campaigns[r.campaignId]?.name ?? "", csv: (r) => g.campaigns[r.campaignId]?.name ?? "", render: (r) => g.campaigns[r.campaignId]?.name },
    { id: "adGroup", header: "Ad group", sortValue: (r) => g.adGroups[r.adGroupId]?.name ?? g.assetGroups[r.adGroupId]?.name ?? "", csv: (r) => g.adGroups[r.adGroupId]?.name ?? "", render: (r) => g.adGroups[r.adGroupId]?.name ?? g.assetGroups[r.adGroupId]?.name ?? "—" },
    { id: "keyword", header: "Keyword", sortValue: (r) => kwText(r), csv: (r) => kwText(r), render: (r) => kwText(r) },
    { id: "source", header: "Source", description: "AI Max: whether the term came from your keywords or from AI Max search term matching", sortValue: (r) => r.source, csv: (r) => sourceLabel(r.source), render: (r) => sourceLabel(r.source) },
  ];
  const filterFields: FilterField<SearchTermRow>[] = [
    { id: "term", label: "Search term", kind: "text", get: (r) => r.searchTerm },
    { id: "match", label: "Match type", kind: "enum", options: Object.entries(spec.SEARCH_TERMS_REPORT.matchTypeLabels).map(([id, label]) => ({ id, label })), get: (r) => r.matchType },
    { id: "added", label: "Added/Excluded", kind: "enum", options: Object.values(spec.SEARCH_TERMS_REPORT.statusLabels).map((l) => ({ id: l, label: l })), get: (r) => addedExcludedLabel(r) },
    { id: "source", label: "Source", kind: "enum", options: Object.entries(spec.SEARCH_TERMS_REPORT.sourceLabels).map(([id, label]) => ({ id, label })), get: (r) => r.source },
  ];
  const canAddKeyword = (r: SearchTermRow) => !!g.adGroups[r.adGroupId] && g.campaigns[r.campaignId]?.type === "SEARCH";

  return (
    <>
      <PageHeader scope={s} title="Search terms" />
      <div className="space-y-2 px-4 pb-3 sm:px-6">
        <CoachTip title="Search terms" learnMore="https://support.google.com/google-ads/answer/2472708">
          Keywords are what you bid on; search terms are what people actually typed. Review this report weekly: add converting terms as keywords and irrelevant ones as negative keywords. Terms searched by very few people are hidden for privacy and summed in &quot;Other search terms&quot;.
        </CoachTip>
        {hasAiMax && (
          <CoachTip title="AI Max">
            Rows with match type &quot;AI Max&quot; came from AI Max search term matching. Check the Source column to see whether they came from broad match expansion or keywordless matching from your landing pages and assets.
          </CoachTip>
        )}
      </div>
      <ReportTable
        scope={s}
        tableId="searchTerms"
        title="Search terms"
        rows={rows}
        rowKey={(r) => r.key}
        grain="searchTerm"
        keyOf={keyOfStat}
        campaignIds={campaignIds}
        groupIds={groupIds}
        attributes={attributes}
        fixed={["term"]}
        defaultColumns={["matchType", "addedExcluded", "campaign", "adGroup", "keyword", ...(hasAiMax ? ["source"] : []), ...spec.DEFAULT_COLUMNS.searchTerms]}
        available={["matchType", "addedExcluded", "campaign", "adGroup", "keyword", "source", ...CAMPAIGN_METRICS]}
        filterFields={filterFields}
        totalsLabel="Total: Search terms"
        accountTotalsLabel={null}
        empty="No search terms for this date range yet. Search terms appear after your Search or Performance Max ads get impressions."
        bulkActions={(keys, clear) => {
          const sel = rows.filter((r) => keys.includes(r.key));
          return (
            <>
              <BulkButton onClick={() => setAddKw(sel.filter(canAddKeyword))}>Add as keyword</BulkButton>
              <BulkButton
                onClick={() => {
                  setAddNeg(sel);
                  clear();
                }}
              >
                Add as negative keyword
              </BulkButton>
            </>
          );
        }}
        deps={[rows]}
      >
        {() =>
          (result.other.impressions ?? 0) > 0 ? (
            <p className="border-t border-(--g-border) px-4 py-2 text-xs text-(--g-text-2)">
              Other search terms: {fmtInt(result.other.impressions)} impr. · {fmtInt(result.other.clicks)} clicks · {fmtMoney(result.other.spend ?? 0)} cost. Searches made by too few people aren&apos;t shown individually.
            </p>
          ) : null
        }
      </ReportTable>
      {addKw && <AddAsKeywordDialog s={s} rows={addKw} onClose={() => setAddKw(null)} />}
      {addNeg && (
        <AddNegativesDialog
          s={s}
          onClose={() => setAddNeg(null)}
          initial={[...new Set(addNeg.map((r) => r.searchTerm))]}
          defaultLevel={new Set(addNeg.map((r) => r.adGroupId)).size === 1 && g.adGroups[addNeg[0]!.adGroupId] ? "AD_GROUP" : "CAMPAIGN"}
          defaultOwner={new Set(addNeg.map((r) => r.adGroupId)).size === 1 && g.adGroups[addNeg[0]!.adGroupId] ? addNeg[0]!.adGroupId : addNeg[0]?.campaignId}
        />
      )}
    </>
  );
}

function AddAsKeywordDialog({ s, rows, onClose }: { s: ReadyScope; rows: SearchTermRow[]; onClose: () => void }) {
  const g = s.state.google;
  const [matchType, setMatchType] = useState<KeywordMatchType>("EXACT");
  const groups = scopedAdGroups(s, (x, c) => x.status !== "REMOVED" && c.type === "SEARCH");
  const sameGroup = new Set(rows.map((r) => r.adGroupId)).size === 1;
  const [target, setTarget] = useState<string>(sameGroup ? (rows[0]?.adGroupId ?? "") : "ROW");
  const { run, hang } = useGoogleCommand("google.keyword.save");
  if (!rows.length)
    return (
      <Dialog open onClose={onClose} title="Add as keyword" footer={<GButton onClick={onClose}>Close</GButton>}>
        <p className="text-sm">Search terms from Performance Max or Shopping campaigns can&apos;t be added as keywords. Add them to a Search campaign&apos;s ad group from the Keywords page instead.</p>
      </Dialog>
    );
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Add ${rows.length} search term${rows.length === 1 ? "" : "s"} as keyword${rows.length === 1 ? "" : "s"}`}
      footer={
        <>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton
            variant="primary"
            disabled={hang.pending}
            onClick={async () => {
              const cmds = rows.map((r) => ({ type: "google.searchTerm.addAsKeyword", payload: { adGroupId: target === "ROW" ? r.adGroupId : target, searchTerm: r.searchTerm, matchType } }));
              const res = await run(cmds, { success: `Added ${cmds.length} keyword${cmds.length === 1 ? "" : "s"}` });
              if (res?.every((x) => x.ok)) onClose();
            }}
          >
            Save
          </GButton>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <ul className="max-h-32 overflow-y-auto rounded border border-(--g-border) p-2 font-mono text-[13px]">
          {rows.map((r) => (
            <li key={r.key}>{model.formatKeyword(r.searchTerm, matchType)}</li>
          ))}
        </ul>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Match type</span>
          <GSelect value={matchType} onChange={(e) => setMatchType(e.target.value as KeywordMatchType)} className="w-full">
            {Object.values(spec.MATCH_TYPES).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </GSelect>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Ad group</span>
          <GSelect value={target} onChange={(e) => setTarget(e.target.value)} className="w-full">
            {!sameGroup && <option value="ROW">The ad group each search term came from</option>}
            {groups.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({g.campaigns[x.campaignId]?.name})
              </option>
            ))}
          </GSelect>
        </label>
        <p className="text-xs text-(--g-text-2)">{spec.MATCH_TYPES[matchType].matches}</p>
      </div>
    </Dialog>
  );
}
