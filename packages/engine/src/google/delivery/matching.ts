// OWNER: google-delivery. Query-to-keyword matching: match types with close variants, broad match / AI Max expansion,
// negative keyword blocking (negatives never match close variants), and cached market keyword lookups.
// Sources: About keyword matching options https://support.google.com/google-ads/answer/7478529 and About negative
// keywords https://support.google.com/google-ads/answer/2453972 (verified 2026-11).

import type { Brand } from "../../market/types.ts";
import { getKeywordData, normalizeKeyword, queryVariantsFor, type EstimatedKeywordData, type QueryVariantSet } from "../../market/keywords.ts";
import type { KeywordMatchType } from "../types.ts";

const MT: Record<KeywordMatchType, "exact" | "phrase" | "broad"> = { EXACT: "exact", PHRASE: "phrase", BROAD: "broad" };

// Pure, deterministic caches (market helpers are pure functions of the brand's keyword universe).
const variantCache = new Map<string, QueryVariantSet>();
const kdCache = new Map<string, EstimatedKeywordData>();
const CACHE_MAX = 20_000;

function brandKey(brand: Brand): string {
  const kws = brand.google?.keywords ?? [];
  return `${brand.id}|${kws.length}|${kws[0]?.text ?? ""}|${kws.at(-1)?.text ?? ""}|${brand.name}`;
}

const stmCache = new Map<string, SearchTermMatchType>();
export function cachedMatchType(query: string, keywordText: string, matchType: KeywordMatchType): SearchTermMatchType {
  const k = `${query}|${keywordText}|${matchType}`;
  let v = stmCache.get(k);
  if (v === undefined) {
    if (stmCache.size > CACHE_MAX) stmCache.clear();
    v = searchTermMatchType(query, keywordText, matchType);
    stmCache.set(k, v);
  }
  return v;
}

export function cachedVariants(brand: Brand, text: string, matchType: KeywordMatchType): QueryVariantSet {
  const key = `${brandKey(brand)}|${normQuery(text)}|${matchType}`;
  let v = variantCache.get(key);
  if (!v) {
    if (variantCache.size > CACHE_MAX) variantCache.clear();
    v = queryVariantsFor(brand, text, MT[matchType]);
    variantCache.set(key, v);
  }
  return v;
}

export function cachedKeywordData(brand: Brand, text: string): EstimatedKeywordData {
  const key = `${brandKey(brand)}|${normQuery(text)}`;
  let v = kdCache.get(key);
  if (!v) {
    if (kdCache.size > CACHE_MAX) kdCache.clear();
    v = getKeywordData(brand, text);
    kdCache.set(key, v);
  }
  return v;
}

const normCache = new Map<string, string>();
const tokCache = new Map<string, string[]>();
export function normQuery(q: string): string {
  let v = normCache.get(q);
  if (v === undefined) {
    if (normCache.size > CACHE_MAX * 2) normCache.clear();
    v = normalizeKeyword(q);
    normCache.set(q, v);
  }
  return v;
}
export function toks(q: string): string[] {
  let v = tokCache.get(q);
  if (v === undefined) {
    if (tokCache.size > CACHE_MAX * 2) tokCache.clear();
    v = normQuery(q).split(" ").filter(Boolean);
    tokCache.set(q, v);
  }
  return v;
}

/** Search term match type as the Search terms report labels it (spec SEARCH_TERMS_REPORT.matchTypeLabels keys). */
export type SearchTermMatchType = "EXACT" | "EXACT_CLOSE_VARIANT" | "PHRASE" | "PHRASE_CLOSE_VARIANT" | "BROAD" | "AI_MAX" | "PERFORMANCE_MAX" | "DSA";

function containsSeq(hay: string[], needle: string[]): boolean {
  if (!needle.length || needle.length > hay.length) return false;
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

/** How a positive keyword matched a query it is allowed to match (labels only; eligibility comes from the variant set). */
export function searchTermMatchType(query: string, keywordText: string, matchType: KeywordMatchType): SearchTermMatchType {
  const q = toks(query);
  const k = toks(keywordText);
  if (matchType === "EXACT") return q.join(" ") === k.join(" ") ? "EXACT" : "EXACT_CLOSE_VARIANT";
  if (matchType === "PHRASE") return containsSeq(q, k) ? "PHRASE" : "PHRASE_CLOSE_VARIANT";
  return "BROAD";
}

/**
 * Does a positive keyword match the query? Uses the market's variant set for the match type (close variants,
 * phrase extensions, broad related queries) — the same set the Search terms report is built from.
 */
export function keywordMatches(brand: Brand, query: string, keywordText: string, matchType: KeywordMatchType): boolean {
  const q = normQuery(query);
  if (q === normQuery(keywordText)) return true;
  if (cachedVariants(brand, keywordText, matchType).variants.some((v) => v.query === q)) return true;
  // Rule-based fallback for queries outside the market's variant list (close variants via light stemming).
  const stem = (t: string) => (t.length > 4 && t.endsWith("es") ? t.slice(0, -2) : t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t);
  const qt = toks(q).filter((t) => !FUNCTION_WORDS.has(t)).map(stem);
  const kt = toks(keywordText).filter((t) => !FUNCTION_WORDS.has(t)).map(stem);
  if (!kt.length) return false;
  if (matchType === "EXACT") return qt.length === kt.length && [...qt].sort().join(" ") === [...kt].sort().join(" ");
  if (matchType === "PHRASE") return containsSeq(qt, kt);
  const set = new Set(qt);
  return kt.every((t) => set.has(t));
}

const FUNCTION_WORDS = new Set(["a", "an", "the", "for", "of", "in", "on", "to", "and", "or", "with", "near", "me", "by", "at"]);

/**
 * Negative keyword blocking. Negatives don't match close variants, plurals or synonyms:
 *  broad  -> query contains all negative terms, any order
 *  phrase -> query contains the exact terms in the same order
 *  exact  -> query is exactly the negative terms
 */
export function negativeBlocks(query: string, negText: string, matchType: KeywordMatchType): boolean {
  const q = toks(query);
  const n = toks(negText);
  if (!n.length) return false;
  if (matchType === "EXACT") return q.length === n.length && q.every((t, i) => t === n[i]);
  if (matchType === "PHRASE") return containsSeq(q, n);
  const set = new Set(q);
  return n.every((t) => set.has(t));
}

export interface NegativeRule {
  text: string;
  matchType: KeywordMatchType;
  level: "AD_GROUP" | "CAMPAIGN" | "SHARED_LIST" | "ACCOUNT";
  id: string;
}

export function blockedBy(query: string, rules: readonly NegativeRule[]): NegativeRule | null {
  for (const r of rules) if (negativeBlocks(query, r.text, r.matchType)) return r;
  return null;
}

/** Token coverage of a keyword's content words in a text (ad relevance input), 0..1. */
export function tokenCoverage(keywordText: string, text: string): number {
  const stop = new Set(["a", "an", "the", "for", "of", "in", "on", "to", "and", "or", "with", "near", "me", "best", "my"]);
  const k = toks(keywordText).filter((t) => !stop.has(t));
  if (!k.length) return 1;
  const hay = " " + normQuery(text) + " ";
  let hit = 0;
  for (const t of k) {
    const stem = t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t;
    if (hay.includes(" " + t + " ") || hay.includes(" " + stem)) hit++;
  }
  return hit / k.length;
}
