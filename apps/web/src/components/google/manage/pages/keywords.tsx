"use client";
// Search keywords (Audiences, keywords, and content > Search keywords): keyword notation, match type, status bubbles
// (Eligible (limited): Below first page bid estimate, Low search volume...), Max. CPC inline edit, Quality Score and its
// components, bid estimates, and AI Max summary rows. Match type can't be edited in place (Google removes + re-adds).
// Sources: https://support.google.com/google-ads/answer/2453978, https://support.google.com/google-ads/answer/6167118
// (verified 2026-11). OWNER: google ui-manage.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { model, spec, type GoogleAdGroupCriterion, type KeywordMatchType } from "@/components/google/shell/engine";
import { CoachTip, GButton, GLinkButton, GSelect, StatusLabel, UnderlineTabs, gFocus } from "@/components/google/shell/ui";
import { useGoogleCommand } from "@/components/google/shell/use-command";
import { ManageFrame, scopedAdGroups, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { ReportTable, type EditTarget } from "../report-table";
import { MoneyEditor, StatusMenu } from "../inline-edit";
import { BulkEditMenu } from "../bulk";
import type { ColumnDef, FilterField } from "../data-table";
import { keywordStatusInfo, keywordText, policyTopicLines, ratingLabel, usesManualBids } from "../lib/entities";
import { DASH, fmtMoney } from "../lib/format";
import { CAMPAIGN_METRICS } from "./campaigns";

interface KwRow {
  key: string;
  k: GoogleAdGroupCriterion | null;
  campaignId: string;
  adGroupId: string;
}

export function KeywordsPage() {
  return <ManageFrame>{(s) => <KeywordsView s={s} />}</ManageFrame>;
}

export function KeywordTabs({ s, active }: { s: ReadyScope; active: "positive" | "negative" }) {
  const router = useRouter();
  return (
    <UnderlineTabs
      className="mx-4 mb-3 sm:mx-6"
      value={active}
      onChange={(id) => router.push(s.href(id === "positive" ? "/google/aw/keywords" : "/google/aw/keywords/negative"))}
      tabs={[
        { id: "positive", label: "Search keywords" },
        { id: "negative", label: "Negative search keywords" },
      ]}
    />
  );
}

function KeywordsView({ s }: { s: ReadyScope }) {
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [matchDialog, setMatchDialog] = useState<string[] | null>(null);
  const g = s.state.google;
  const highlight = s.params.get("keywordId");
  const groupIds = useMemo(() => new Set(scopedAdGroups(s).map((x) => x.id)), [s]);
  const rows = useMemo<KwRow[]>(() => {
    const out: KwRow[] = Object.values(g.adGroupCriteria)
      .filter((k) => !k.negative && k.target.kind === "KEYWORD" && groupIds.has(k.adGroupId))
      .map((k) => ({ key: k.id, k, campaignId: k.campaignId, adGroupId: k.adGroupId }));
    // AI Max summary rows (keys.criterionId = "AI_MAX") for ad groups using AI Max search term matching.
    const seen = new Set<string>();
    for (const r of s.state.stats)
      if (r.platform === "google" && r.accountId === s.customerId && r.keys?.grain === "keyword" && r.keys.criterionId === "AI_MAX" && r.groupId && groupIds.has(r.groupId) && !seen.has(r.groupId)) {
        seen.add(r.groupId);
        out.push({ key: `AI_MAX:${r.groupId}`, k: null, campaignId: r.campaignId, adGroupId: r.groupId });
      }
    return out.sort((a, b) => (a.k ? (a.k.target.kind === "KEYWORD" ? a.k.target.text : "") : "~").localeCompare(b.k ? (b.k.target.kind === "KEYWORD" ? b.k.target.text : "") : "~"));
  }, [g.adGroupCriteria, groupIds, s.state.stats, s.customerId]);

  const mt = (r: KwRow) => (r.k?.target.kind === "KEYWORD" ? r.k.target.matchType : null);
  const attributes: ColumnDef<KwRow>[] = [
    { id: "dot", header: "", width: "w-8", render: (r) => (r.k ? <StatusMenu entity="keyword" id={r.k.id} status={r.k.status} /> : null) },
    {
      id: "keyword",
      header: "Keyword",
      width: "min-w-52",
      sortValue: (r) => (r.k ? keywordText(r.k).toLowerCase() : "~"),
      csv: (r) => (r.k ? keywordText(r.k) : "AI Max"),
      render: (r) =>
        r.k ? (
          <button type="button" onClick={() => setEdit({ entity: "keyword", id: r.k!.id })} className={cn("rounded text-left font-medium text-(--g-primary) hover:underline", gFocus)}>
            {keywordText(r.k)}
          </button>
        ) : (
          <span className="block">
            <span className="font-medium">AI Max</span>
            <span className="block text-xs text-(--g-text-2)">Search term matching (broad match and keywordless)</span>
          </span>
        ),
    },
    { id: "matchType", header: "Match type", sortValue: (r) => mt(r), csv: (r) => (mt(r) ? spec.MATCH_TYPES[mt(r)!].label : "AI Max"), render: (r) => (mt(r) ? spec.MATCH_TYPES[mt(r)!].label : "AI Max") },
    { id: "campaign", header: "Campaign", sortValue: (r) => g.campaigns[r.campaignId]?.name ?? "", csv: (r) => g.campaigns[r.campaignId]?.name ?? "", render: (r) => g.campaigns[r.campaignId]?.name },
    {
      id: "adGroup",
      header: "Ad group",
      sortValue: (r) => g.adGroups[r.adGroupId]?.name ?? "",
      csv: (r) => g.adGroups[r.adGroupId]?.name ?? "",
      render: (r) => (
        <Link href={s.href("/google/aw/keywords", { campaignId: r.campaignId, adGroupId: r.adGroupId })} className={cn("text-(--g-primary) hover:underline", gFocus)}>
          {g.adGroups[r.adGroupId]?.name}
        </Link>
      ),
    },
    {
      id: "status",
      header: "Status",
      width: "min-w-44",
      sortValue: (r) => (r.k ? keywordStatusInfo(s.state, r.k).label : ""),
      csv: (r) => (r.k ? keywordStatusInfo(s.state, r.k).label : "Eligible"),
      render: (r) => {
        if (!r.k) return <span className="text-(--g-text-2)">Eligible</span>;
        const st = keywordStatusInfo(s.state, r.k);
        return <StatusLabel tone={st.tone} label={st.label} details={st.details} />;
      },
    },
    {
      id: "maxCpc",
      header: "Max. CPC",
      align: "right",
      sortValue: (r) => r.k?.cpcBid ?? g.adGroups[r.adGroupId]?.cpcBid ?? null,
      csv: (r) => (r.k?.cpcBid != null ? fmtMoney(r.k.cpcBid) : DASH),
      render: (r) => {
        const c = g.campaigns[r.campaignId];
        if (!r.k || !usesManualBids(c)) return <span className="text-(--g-text-3)" title={r.k ? "Bids are set by your bid strategy" : undefined}>{DASH}</span>;
        const ag = g.adGroups[r.adGroupId];
        const k = r.k;
        return (
          <MoneyEditor
            label="Max. CPC"
            surface="google.keyword.save"
            value={k.cpcBid}
            allowEmpty
            emptyLabel={`Leave empty to use the ad group default (${fmtMoney(ag?.cpcBid ?? null)})`}
            display={k.cpcBid != null ? fmtMoney(k.cpcBid) : <span className="text-(--g-text-2)">{fmtMoney(ag?.cpcBid ?? null)} (ad group)</span>}
            help={k.quality?.firstPageCpc != null ? `First page bid (est.): ${fmtMoney(k.quality.firstPageCpc)} · Top of page bid (est.): ${fmtMoney(k.quality.topOfPageCpc)}` : undefined}
            onSave={(v, run) => run({ type: "google.keyword.update", payload: { criterionId: k.id, cpcBid: v } }, { success: "Max. CPC updated" })}
          />
        );
      },
    },
    { id: "finalUrl", header: "Final URL", csv: (r) => r.k?.finalUrls[0] ?? "", render: (r) => <span className="block max-w-56 truncate text-xs">{r.k?.finalUrls[0] ?? <span className="text-(--g-text-3)">{DASH}</span>}</span> },
    { id: "qualityScore", header: "Quality Score", description: "Diagnostic 1–10 score comparing your ads with other advertisers' on the same searches", align: "right", sortValue: (r) => r.k?.quality?.qualityScore ?? null, csv: (r) => String(r.k?.quality?.qualityScore ?? DASH), render: (r) => <QsCell v={r.k?.quality?.qualityScore ?? null} /> },
    { id: "expectedCtr", header: "Exp. CTR", csv: (r) => ratingLabel(r.k?.quality?.expectedCtr), render: (r) => <RatingCell v={r.k?.quality?.expectedCtr} /> },
    { id: "adRelevance", header: "Ad relevance", csv: (r) => ratingLabel(r.k?.quality?.adRelevance), render: (r) => <RatingCell v={r.k?.quality?.adRelevance} /> },
    { id: "landingPageExp", header: "Landing page exp.", csv: (r) => ratingLabel(r.k?.quality?.landingPageExperience), render: (r) => <RatingCell v={r.k?.quality?.landingPageExperience} /> },
    { id: "firstPageBid", header: "First page bid (est.)", align: "right", sortValue: (r) => r.k?.quality?.firstPageCpc ?? null, csv: (r) => fmtMoney(r.k?.quality?.firstPageCpc), render: (r) => <span className="tabular-nums">{fmtMoney(r.k?.quality?.firstPageCpc)}</span> },
    { id: "topOfPageBid", header: "Top of page bid (est.)", align: "right", sortValue: (r) => r.k?.quality?.topOfPageCpc ?? null, csv: (r) => fmtMoney(r.k?.quality?.topOfPageCpc), render: (r) => <span className="tabular-nums">{fmtMoney(r.k?.quality?.topOfPageCpc)}</span> },
    { id: "firstPositionBid", header: "First position bid (est.)", align: "right", sortValue: (r) => r.k?.quality?.firstPositionCpc ?? null, csv: (r) => fmtMoney(r.k?.quality?.firstPositionCpc), render: (r) => <span className="tabular-nums">{fmtMoney(r.k?.quality?.firstPositionCpc)}</span> },
    { id: "policyDetails", header: "Policy details", csv: (r) => (r.k?.policy ? policyTopicLines(r.k.policy.topics).map((x) => x.title).join("; ") : ""), render: (r) => <span className="text-xs">{r.k?.policy ? policyTopicLines(r.k.policy.topics).map((x) => x.title).join(", ") || DASH : DASH}</span> },
  ];

  const filterFields: FilterField<KwRow>[] = [
    { id: "text", label: "Keyword text", kind: "text", get: (r) => (r.k?.target.kind === "KEYWORD" ? r.k.target.text : "AI Max") },
    { id: "match", label: "Match type", kind: "enum", options: Object.values(spec.MATCH_TYPES).map((m) => ({ id: m.id, label: m.label })), get: (r) => mt(r) },
    { id: "status", label: "Keyword status", kind: "enum", options: [...new Set(Object.values(spec.KEYWORD_STATUS).map((d) => d.group))].map((x) => ({ id: x, label: x })), get: (r) => (r.k ? spec.KEYWORD_STATUS[model.keywordStatus(s.state, r.k.id)].group : "Eligible") },
    { id: "qs", label: "Quality Score", kind: "number", get: (r) => r.k?.quality?.qualityScore ?? null },
  ];

  const lowQs = rows.filter((r) => r.k && r.k.status === "ENABLED" && (r.k.quality?.qualityScore ?? 10) <= 4).length;

  return (
    <>
      <PageHeader
        scope={s}
        title="Search keywords"
        actions={
          <GLinkButton href={s.href("/google/aw/keywords/new")} variant="primary">
            <Plus className="size-4" aria-hidden="true" /> Add keywords
          </GLinkButton>
        }
      />
      <KeywordTabs s={s} active="positive" />
      <div className="space-y-2 px-4 pb-3 sm:px-6">
        <CoachTip title="Match types" learnMore="https://support.google.com/google-ads/answer/7478529">
          broad match (no symbols), &quot;phrase match&quot; and [exact match]. Exact and phrase still match close variants with the same meaning. Quality Score shows &quot;—&quot; until a keyword has enough exact-match impressions.
        </CoachTip>
        {lowQs > 0 && (
          <CoachTip title="Quality Score">
            {lowQs} enabled keyword{lowQs === 1 ? " has" : "s have"} a Quality Score of 4 or less. Add the Quality Score columns to see which component (expected CTR, ad relevance, landing page experience) is Below average.
          </CoachTip>
        )}
      </div>
      <ReportTable
        scope={s}
        tableId="keywords"
        title="Search keywords"
        rows={rows}
        rowKey={(r) => r.key}
        statusOf={(r) => r.k?.status ?? "ENABLED"}
        grain="keyword"
        keyOf={(r) => (r.keys?.criterionId === "AI_MAX" ? `AI_MAX:${r.groupId}` : r.keys?.criterionId)}
        campaignIds={s.campaignId ? new Set([s.campaignId]) : null}
        groupIds={s.adGroupId ? new Set([s.adGroupId]) : null}
        attributes={attributes}
        fixed={["dot", "keyword"]}
        defaultColumns={["matchType", "campaign", "adGroup", ...spec.DEFAULT_COLUMNS.keywords]}
        available={["matchType", "campaign", "adGroup", "status", "maxCpc", "finalUrl", "qualityScore", "expectedCtr", "adRelevance", "landingPageExp", "firstPageBid", "topOfPageBid", "firstPositionBid", "policyDetails", ...CAMPAIGN_METRICS]}
        filterFields={filterFields}
        totalsLabel="Total: Keywords"
        empty={
          <span>
            No keywords.{" "}
            <Link className="text-(--g-primary) hover:underline" href={s.href("/google/aw/keywords/new")}>
              Add keywords
            </Link>
          </span>
        }
        bulkActions={(ids, clear) => (
          <BulkEditMenu entity="keyword" ids={ids.filter((x) => !x.startsWith("AI_MAX"))} clear={clear} extra={[{ label: "Change match type", onSelect: () => setMatchDialog(ids.filter((x) => !x.startsWith("AI_MAX"))) }]} />
        )}
        highlightKey={highlight}
        edit={edit}
        onCloseEdit={() => setEdit(null)}
      />
      {matchDialog && <MatchTypeDialog s={s} ids={matchDialog} onClose={() => setMatchDialog(null)} />}
    </>
  );
}

function QsCell({ v }: { v: number | null }) {
  if (v == null) return <span className="text-(--g-text-3)">{DASH}</span>;
  return <span className={cn("tabular-nums font-medium", v >= 7 ? "text-(--g-green)" : v >= 5 ? "text-(--g-text)" : "text-(--g-red)")}>{v}/10</span>;
}

function RatingCell({ v }: { v: string | null | undefined }) {
  const label = ratingLabel(v);
  return <span className={cn("text-xs", v === "BELOW_AVERAGE" ? "text-(--g-red)" : v === "ABOVE_AVERAGE" ? "text-(--g-green)" : "")}>{label}</span>;
}

function MatchTypeDialog({ s, ids, onClose }: { s: ReadyScope; ids: string[]; onClose: () => void }) {
  const [to, setTo] = useState<KeywordMatchType>("PHRASE");
  const { run, hang } = useGoogleCommand("google.keyword.save");
  const ks = ids.map((id) => s.state.google.adGroupCriteria[id]).filter((k): k is GoogleAdGroupCriterion => !!k && k.target.kind === "KEYWORD");
  return (
    <Dialog
      open
      onClose={onClose}
      title="Change match type"
      description="Google Ads doesn't edit a keyword's match type in place: each keyword is removed and added again with the new match type. Statistics stay with the removed keyword."
      footer={
        <>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton
            variant="primary"
            disabled={hang.pending}
            onClick={async () => {
              const cmds = ks
                .filter((k) => k.target.kind === "KEYWORD" && k.target.matchType !== to)
                .flatMap((k) => [
                  { type: "google.keyword.add", payload: { adGroupId: k.adGroupId, keywords: [{ text: k.target.kind === "KEYWORD" ? k.target.text : "", matchType: to, cpcBid: k.cpcBid ?? undefined, finalUrl: k.finalUrls[0] }] } },
                  { type: "google.keyword.remove", payload: { ids: [k.id] } },
                ]);
              const r = await run(cmds, { success: `Changed match type for ${cmds.length / 2} keyword${cmds.length === 2 ? "" : "s"}` });
              if (r?.every((x) => x.ok)) onClose();
            }}
          >
            Change
          </GButton>
        </>
      }
    >
      <label className="block text-sm">
        <span className="mb-1 block text-xs font-medium text-(--g-text-2)">New match type</span>
        <GSelect value={to} onChange={(e) => setTo(e.target.value as KeywordMatchType)} className="w-full">
          {Object.values(spec.MATCH_TYPES).map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </GSelect>
      </label>
      <p className="mt-2 text-xs text-(--g-text-2)">{spec.MATCH_TYPES[to].matches}</p>
    </Dialog>
  );
}
