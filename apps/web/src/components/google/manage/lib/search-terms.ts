// Search terms report rows (grain "searchTerm"). OWNER: google ui-manage.
// "Added/Excluded" mirrors Google: Added = the term exists as a keyword in that ad group; Excluded = a negative keyword
// (ad group, campaign, attached list or account level) blocks it. Negatives never match close variants
// (SOURCES.negativeKeywords, https://support.google.com/google-ads/answer/2453972, verified 2026-11).
// Low-volume terms are hidden behind the privacy threshold and summarised as "Other search terms"
// (https://support.google.com/google-ads/answer/2472708, verified 2026-11).

import { google, type Metrics, type SimState, type StatRow } from "@paperbid/engine";

type KeywordMatchType = google.KeywordMatchType;
const { SEARCH_TERMS_REPORT } = google.googleSpec;

export const OTHER_TERMS_KEY = "(other search terms)";

export interface NegativeRef {
  text: string;
  matchType: KeywordMatchType;
  level: "AD_GROUP" | "CAMPAIGN" | "LIST" | "ACCOUNT";
}

export interface SearchTermRow {
  key: string;
  searchTerm: string;
  campaignId: string;
  adGroupId: string;
  criterionId: string;
  /** Search term match type key from SEARCH_TERMS_REPORT.matchTypeLabels (EXACT, PHRASE_CLOSE_VARIANT, AI_MAX, ...). */
  matchType: string;
  source: string;
  added: boolean;
  excludedBy: NegativeRef | null;
  metrics: Metrics;
}

export const norm = (t: string): string => t.trim().toLowerCase().replace(/\s+/g, " ");
const words = (t: string): string[] => norm(t).split(" ").filter(Boolean);

/** Does a negative keyword block this search term? (no close variants) */
export function negativeBlocks(term: string, neg: { text: string; matchType: KeywordMatchType }): boolean {
  const t = words(term);
  const n = words(neg.text);
  if (!n.length) return false;
  if (neg.matchType === "EXACT") return t.join(" ") === n.join(" ");
  if (neg.matchType === "PHRASE") {
    for (let i = 0; i + n.length <= t.length; i++) if (n.every((w, j) => t[i + j] === w)) return true;
    return false;
  }
  return n.every((w) => t.includes(w));
}

/** All negatives that apply to an ad group (ad group, campaign, attached lists, account-level list). */
export function negativesFor(state: SimState, campaignId: string, adGroupId: string): NegativeRef[] {
  const g = state.google;
  const out: NegativeRef[] = [];
  for (const k of Object.values(g.adGroupCriteria))
    if (k.negative && k.status !== "REMOVED" && k.adGroupId === adGroupId && k.target.kind === "KEYWORD") out.push({ text: k.target.text, matchType: k.target.matchType, level: "AD_GROUP" });
  for (const k of Object.values(g.campaignCriteria))
    if (k.negative && k.status !== "REMOVED" && k.campaignId === campaignId && k.target.kind === "KEYWORD") out.push({ text: k.target.text, matchType: k.target.matchType, level: "CAMPAIGN" });
  const c = g.campaigns[campaignId];
  const listIds = new Set(c?.sharedSetIds ?? []);
  const acctSet = c ? g.customers[c.customerId]?.accountNegativeKeywordSetId : null;
  for (const sc of Object.values(g.sharedCriteria)) {
    if (sc.target.kind !== "KEYWORD") continue;
    const set = g.sharedSets[sc.sharedSetId];
    if (!set || set.status === "REMOVED") continue;
    if (listIds.has(sc.sharedSetId) && set.type === "NEGATIVE_KEYWORDS") out.push({ text: sc.target.text, matchType: sc.target.matchType, level: "LIST" });
    else if (sc.sharedSetId === acctSet || (set.type === "ACCOUNT_LEVEL_NEGATIVE_KEYWORDS" && c && set.customerId === c.customerId)) out.push({ text: sc.target.text, matchType: sc.target.matchType, level: "ACCOUNT" });
  }
  return out;
}

export interface SearchTermsResult {
  rows: SearchTermRow[];
  /** Metrics of terms below the privacy threshold + pre-rolled "(other search terms)" rows. */
  other: Metrics;
  total: Metrics;
}

/** Build Search terms report rows from searchTerm-grain StatRows. */
export function buildSearchTerms(state: SimState, statRows: readonly StatRow[], minImpressions: number = SEARCH_TERMS_REPORT.minImpressionsToShow): SearchTermsResult {
  const acc = new Map<string, SearchTermRow>();
  const other: Metrics = {};
  const total: Metrics = {};
  const add = (into: Metrics, m: Metrics) => {
    for (const [k, v] of Object.entries(m)) into[k] = (into[k] ?? 0) + v;
  };
  for (const r of statRows) {
    add(total, r.metrics);
    const term = r.keys?.searchTerm ?? "";
    if (!term || term === OTHER_TERMS_KEY) {
      add(other, r.metrics);
      continue;
    }
    const adGroupId = r.groupId ?? "";
    const criterionId = r.keys?.criterionId ?? "";
    const matchType = r.keys?.matchType ?? "BROAD";
    const key = `${r.campaignId}|${adGroupId}|${norm(term)}|${criterionId}|${matchType}`;
    let row = acc.get(key);
    if (!row) {
      row = { key, searchTerm: term, campaignId: r.campaignId, adGroupId, criterionId, matchType, source: r.keys?.source ?? "KEYWORD", added: false, excludedBy: null, metrics: {} };
      acc.set(key, row);
    }
    add(row.metrics, r.metrics);
  }
  const negCache = new Map<string, NegativeRef[]>();
  const kwCache = new Map<string, Set<string>>();
  const rows: SearchTermRow[] = [];
  for (const row of acc.values()) {
    if ((row.metrics.impressions ?? 0) < minImpressions) {
      add(other, row.metrics);
      continue;
    }
    const gk = `${row.campaignId}|${row.adGroupId}`;
    let negs = negCache.get(gk);
    if (!negs) negCache.set(gk, (negs = negativesFor(state, row.campaignId, row.adGroupId)));
    let kws = kwCache.get(row.adGroupId);
    if (!kws) {
      kws = new Set();
      for (const k of Object.values(state.google.adGroupCriteria))
        if (!k.negative && k.status !== "REMOVED" && k.adGroupId === row.adGroupId && k.target.kind === "KEYWORD") kws.add(norm(k.target.text));
      kwCache.set(row.adGroupId, kws);
    }
    row.added = kws.has(norm(row.searchTerm));
    row.excludedBy = negs.find((n) => negativeBlocks(row.searchTerm, n)) ?? null;
    rows.push(row);
  }
  rows.sort((a, b) => (b.metrics.impressions ?? 0) - (a.metrics.impressions ?? 0));
  return { rows, other, total };
}

/** "Added/Excluded" column label. */
export function addedExcludedLabel(row: Pick<SearchTermRow, "added" | "excludedBy">): string {
  const L = SEARCH_TERMS_REPORT.statusLabels;
  if (row.added && row.excludedBy) return L.ADDED_EXCLUDED;
  if (row.added) return L.ADDED;
  if (row.excludedBy) return L.EXCLUDED;
  return L.NONE;
}

export function matchTypeLabel(key: string): string {
  return (SEARCH_TERMS_REPORT.matchTypeLabels as Record<string, string>)[key] ?? key;
}

export function sourceLabel(key: string): string {
  return (SEARCH_TERMS_REPORT.sourceLabels as Record<string, string>)[key] ?? key;
}
