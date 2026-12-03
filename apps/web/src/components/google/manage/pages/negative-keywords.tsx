"use client";
// Negative search keywords: ad group, campaign, negative keyword list and account-level negatives in one table,
// plus the "Add negative keywords" dialog (also used from Search terms). Negatives don't match close variants.
// Sources: https://support.google.com/google-ads/answer/2453972 (verified 2026-11). OWNER: google ui-manage.

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { model, spec, type KeywordMatchType } from "@/components/google/shell/engine";
import { CoachTip, GButton, GSelect, Notice } from "@/components/google/shell/ui";
import { useGoogleCommand } from "@/components/google/shell/use-command";
import { ManageFrame, scopedAdGroups, scopedCampaigns, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { ReportTable } from "../report-table";
import { BulkEditMenu } from "../bulk";
import type { ColumnDef, FilterField } from "../data-table";
import { KeywordTabs } from "./keywords";

interface NegRow {
  key: string;
  text: string;
  matchType: KeywordMatchType;
  level: "AD_GROUP" | "CAMPAIGN" | "LIST" | "ACCOUNT";
  campaignId: string | null;
  adGroupId: string | null;
  listId: string | null;
  /** criterion id (ad group / campaign criteria) or shared criterion id. */
  id: string;
}

const LEVEL_LABEL: Record<NegRow["level"], string> = { AD_GROUP: "Ad group", CAMPAIGN: "Campaign", LIST: "Negative keyword list", ACCOUNT: "Account" };

export function NegativeKeywordsPage() {
  return <ManageFrame>{(s) => <NegativesView s={s} />}</ManageFrame>;
}

function NegativesView({ s }: { s: ReadyScope }) {
  const [adding, setAdding] = useState(false);
  const g = s.state.google;
  const rows = useMemo<NegRow[]>(() => {
    const camps = scopedCampaigns(s);
    const campIds = new Set(camps.map((c) => c.id));
    const groupIds = new Set(scopedAdGroups(s).map((x) => x.id));
    const out: NegRow[] = [];
    for (const k of Object.values(g.adGroupCriteria))
      if (k.negative && k.target.kind === "KEYWORD" && k.status !== "REMOVED" && groupIds.has(k.adGroupId))
        out.push({ key: `ag:${k.id}`, id: k.id, text: k.target.text, matchType: k.target.matchType, level: "AD_GROUP", campaignId: k.campaignId, adGroupId: k.adGroupId, listId: null });
    if (!s.adGroupId) {
      for (const k of Object.values(g.campaignCriteria))
        if (k.negative && k.target.kind === "KEYWORD" && k.status !== "REMOVED" && campIds.has(k.campaignId))
          out.push({ key: `c:${k.id}`, id: k.id, text: k.target.text, matchType: k.target.matchType, level: "CAMPAIGN", campaignId: k.campaignId, adGroupId: null, listId: null });
      const listIds = new Set(camps.flatMap((c) => c.sharedSetIds));
      const acct = g.customers[s.customerId]?.accountNegativeKeywordSetId;
      for (const sc of Object.values(g.sharedCriteria)) {
        if (sc.target.kind !== "KEYWORD") continue;
        const set = g.sharedSets[sc.sharedSetId];
        if (!set || set.status === "REMOVED" || set.customerId !== s.customerId) continue;
        const isAcct = sc.sharedSetId === acct || set.type === "ACCOUNT_LEVEL_NEGATIVE_KEYWORDS";
        if (isAcct && !s.campaignId) out.push({ key: `s:${sc.id}`, id: sc.id, text: sc.target.text, matchType: sc.target.matchType, level: "ACCOUNT", campaignId: null, adGroupId: null, listId: sc.sharedSetId });
        else if (set.type === "NEGATIVE_KEYWORDS" && listIds.has(sc.sharedSetId))
          out.push({ key: `s:${sc.id}`, id: sc.id, text: sc.target.text, matchType: sc.target.matchType, level: "LIST", campaignId: null, adGroupId: null, listId: sc.sharedSetId });
      }
    }
    return out.sort((a, b) => a.text.localeCompare(b.text));
  }, [g, s]);

  const where = (r: NegRow) =>
    r.level === "AD_GROUP" ? g.adGroups[r.adGroupId!]?.name : r.level === "CAMPAIGN" ? g.campaigns[r.campaignId!]?.name : r.level === "LIST" ? g.sharedSets[r.listId!]?.name : "All campaigns (account level)";

  const attributes: ColumnDef<NegRow>[] = [
    { id: "keyword", header: "Negative keyword", width: "min-w-52", sortValue: (r) => r.text.toLowerCase(), csv: (r) => model.formatKeyword(r.text, r.matchType), render: (r) => <span className="font-medium">{model.formatKeyword(r.text, r.matchType)}</span> },
    { id: "matchType", header: "Match type", sortValue: (r) => r.matchType, csv: (r) => spec.MATCH_TYPES[r.matchType].label, render: (r) => spec.MATCH_TYPES[r.matchType].label },
    { id: "level", header: "Level", sortValue: (r) => r.level, csv: (r) => LEVEL_LABEL[r.level], render: (r) => LEVEL_LABEL[r.level] },
    { id: "addedTo", header: "Added to", sortValue: (r) => where(r) ?? "", csv: (r) => where(r) ?? "", render: (r) => where(r) },
    {
      id: "campaign",
      header: "Campaign",
      csv: (r) => (r.campaignId ? (g.campaigns[r.campaignId]?.name ?? "") : ""),
      render: (r) =>
        r.campaignId ? g.campaigns[r.campaignId]?.name : r.level === "LIST" ? <span className="text-xs text-(--g-text-2)">{scopedCampaigns(s).filter((c) => c.sharedSetIds.includes(r.listId!)).map((c) => c.name).join(", ")}</span> : "—",
    },
  ];

  const filterFields: FilterField<NegRow>[] = [
    { id: "text", label: "Negative keyword", kind: "text", get: (r) => r.text },
    { id: "level", label: "Level", kind: "enum", options: Object.entries(LEVEL_LABEL).map(([id, label]) => ({ id, label })), get: (r) => r.level },
    { id: "match", label: "Match type", kind: "enum", options: Object.values(spec.MATCH_TYPES).map((m) => ({ id: m.id, label: m.label })), get: (r) => r.matchType },
  ];
  const { run } = useGoogleCommand("google.negativeKeyword.action");

  return (
    <>
      <PageHeader
        scope={s}
        title="Negative search keywords"
        showDate={false}
        actions={
          <GButton variant="primary" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden="true" /> Add negative keywords
          </GButton>
        }
      />
      <KeywordTabs s={s} active="negative" />
      <div className="px-4 pb-3 sm:px-6">
        <CoachTip title="Negative keywords" learnMore="https://support.google.com/google-ads/answer/2453972">
          Negatives stop your ads from showing on searches you don&apos;t want. Unlike positive keywords, negative keywords don&apos;t match close variants, misspellings or synonyms: add &quot;free&quot; and &quot;freebies&quot; separately if you need both.
        </CoachTip>
      </div>
      <ReportTable
        scope={s}
        tableId="negativeKeywords"
        title="Negative search keywords"
        rows={rows}
        rowKey={(r) => r.key}
        keyOf={() => null}
        attributes={attributes}
        fixed={["keyword"]}
        defaultColumns={["matchType", "level", "addedTo", "campaign"]}
        available={["matchType", "level", "addedTo", "campaign"]}
        filterFields={filterFields}
        chart={false}
        segments={false}
        accountTotalsLabel={null}
        totalsLabel={`Total: ${rows.length} negative keyword${rows.length === 1 ? "" : "s"}`}
        empty="No negative keywords"
        bulkActions={(keys, clear) => (
          <BulkEditMenu
            entity="negativeKeyword"
            ids={keys}
            clear={clear}
            allowStatus={false}
            extra={[
              {
                label: "Remove",
                danger: true,
                onSelect: async () => {
                  const sel = rows.filter((r) => keys.includes(r.key));
                  const crit = sel.filter((r) => r.level === "AD_GROUP" || r.level === "CAMPAIGN").map((r) => r.id);
                  const byList = new Map<string, string[]>();
                  for (const r of sel.filter((x) => x.listId)) byList.set(r.listId!, [...(byList.get(r.listId!) ?? []), r.id]);
                  const cmds = [
                    ...(crit.length ? [{ type: "google.negativeKeyword.remove", payload: { ids: crit } }] : []),
                    ...[...byList].map(([listId, ids]) => ({ type: "google.negativeKeywordList.update", payload: { listId, remove: ids } })),
                  ];
                  const res = await run(cmds, { success: `Removed ${sel.length} negative keyword${sel.length === 1 ? "" : "s"}` });
                  if (res?.every((x) => x.ok)) clear();
                },
              },
            ]}
          />
        )}
      />
      {adding && <AddNegativesDialog s={s} onClose={() => setAdding(false)} />}
    </>
  );
}

/** "Add negative keywords" dialog. `initial` pre-fills terms (from the search terms report). */
export function AddNegativesDialog({ s, onClose, initial = [], defaultLevel, defaultOwner }: { s: ReadyScope; onClose: () => void; initial?: string[]; defaultLevel?: "AD_GROUP" | "CAMPAIGN" | "LIST" | "ACCOUNT"; defaultOwner?: string }) {
  const g = s.state.google;
  const camps = scopedCampaigns(s, (c) => c.status !== "REMOVED");
  const groups = scopedAdGroups(s, (x) => x.status !== "REMOVED");
  const lists = Object.values(g.sharedSets).filter((x) => x.customerId === s.customerId && x.type === "NEGATIVE_KEYWORDS" && x.status !== "REMOVED");
  const [level, setLevel] = useState<"AD_GROUP" | "CAMPAIGN" | "LIST" | "ACCOUNT">(defaultLevel ?? (s.adGroupId ? "AD_GROUP" : "CAMPAIGN"));
  const ownerOptions = level === "AD_GROUP" ? groups.map((x) => ({ id: x.id, label: `${x.name} (${g.campaigns[x.campaignId]?.name})` })) : level === "CAMPAIGN" ? camps.map((c) => ({ id: c.id, label: c.name })) : level === "LIST" ? lists.map((l) => ({ id: l.id, label: l.name })) : [{ id: s.customerId, label: "Account level (all Search, Shopping and Performance Max campaigns)" }];
  const [owner, setOwner] = useState<string>(defaultOwner ?? (level === "AD_GROUP" ? (s.adGroupId ?? "") : (s.campaignId ?? "")));
  const ownerId = ownerOptions.some((o) => o.id === owner) ? owner : (ownerOptions[0]?.id ?? "");
  const [text, setText] = useState(initial.map((t) => `[${t}]`).join("\n"));
  const [error, setError] = useState<string | null>(null);
  const { run, hang } = useGoogleCommand("google.negativeKeyword.save");
  const parsed = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => spec.parseKeywordNotation(l));
  const save = async () => {
    for (const p of parsed) {
      const v = model.validateKeywordText(p.text);
      if (v) return setError(`"${p.text}": ${spec.GOOGLE_ERRORS[v.key].message.replace("{chars}", v.params?.chars ?? "")}`);
    }
    setError(null);
    const keywords = parsed.map((p) => ({ text: p.text, matchType: p.matchType }));
    const cmd = level === "LIST" ? { type: "google.negativeKeywordList.update", payload: { listId: ownerId, add: keywords } } : { type: "google.negativeKeyword.add", payload: { level, ownerId, keywords } };
    const r = await run(cmd, { success: `Added ${keywords.length} negative keyword${keywords.length === 1 ? "" : "s"}` });
    if (r?.every((x) => x.ok)) onClose();
    else if (r?.[0]?.error) setError(r[0].error.message);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Add negative keywords"
      footer={
        <>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton variant="primary" disabled={!parsed.length || !ownerId || hang.pending} onClick={() => void save()}>
            Save
          </GButton>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Add negative keywords to</span>
            <GSelect value={level} onChange={(e) => setLevel(e.target.value as typeof level)} className="w-full">
              <option value="AD_GROUP">Ad group</option>
              <option value="CAMPAIGN">Campaign</option>
              <option value="LIST">Negative keyword list</option>
              <option value="ACCOUNT">Account</option>
            </GSelect>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-(--g-text-2)">{LEVEL_LABEL[level]}</span>
            <GSelect value={ownerId} onChange={(e) => setOwner(e.target.value)} className="w-full" disabled={level === "ACCOUNT"}>
              {ownerOptions.length === 0 && <option value="">None available</option>}
              {ownerOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </GSelect>
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Enter one negative keyword per line</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className="w-full rounded border border-(--g-border-strong) bg-(--g-surface) p-2 font-mono text-[13px] text-(--g-text) focus:border-(--g-primary) focus:outline-none" placeholder={'free\n"used shoes"\n[cheap running shoes]'} />
        </label>
        <p className="text-xs text-(--g-text-2)">Use match type notation: broad (no symbols), &quot;phrase&quot;, [exact]. {parsed.length} keyword{parsed.length === 1 ? "" : "s"}.</p>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Dialog>
  );
}
