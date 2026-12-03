// OWNER: google-spec. Keywords: match types and notation, close variants, negatives, text rules, Quality Score, Ad Rank.
// Sources: SOURCES.matchTypes, SOURCES.negativeKeywords, SOURCES.qualityScore, SOURCES.adRank, SOURCES.keywordStatus,
// SOURCES.apiSystemLimits. Verified 2026-11.

import type { KeywordMatchType, QualityComponentRating } from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

export interface MatchTypeSpec {
  id: KeywordMatchType;
  label: string;
  /** Notation used in the keyword editor & reports: broad = bare, phrase = "quotes", exact = [brackets]. */
  format(text: string): string;
  /** What positive keywords of this type match (beginner explanation). */
  matches: string;
  /** How a NEGATIVE keyword of this type excludes (negatives don't match close variants or synonyms). */
  negativeBehavior: string;
  example: { keyword: string; matches: string[]; doesNotMatch: string[] };
}

export const MATCH_TYPES: Record<KeywordMatchType, MatchTypeSpec> = {
  BROAD: {
    id: "BROAD",
    label: "Broad match",
    format: (t) => t,
    matches: "Ads may show on searches that are related to your keyword, which can include searches that don't contain the keyword terms.",
    negativeBehavior: "Excludes searches that contain all the negative keyword terms, in any order. Doesn't exclude close variants or synonyms.",
    example: { keyword: "low carb diet plan", matches: ["carb free foods", "low carb diets", "low calorie recipes", "mediterranean diet books"], doesNotMatch: [] },
  },
  PHRASE: {
    id: "PHRASE",
    label: "Phrase match",
    format: (t) => `"${t}"`,
    matches: "Ads may show on searches that include the meaning of your keyword. The meaning of the keyword can be implied, and user searches can be a more specific form of the meaning.",
    negativeBehavior: "Excludes searches that contain the exact negative keyword terms in the same order. The search can contain additional words.",
    example: { keyword: "tennis shoes", matches: ["red tennis shoes", "buy tennis shoes", "shoes for tennis"], doesNotMatch: ["tennis court", "running shoes"] },
  },
  EXACT: {
    id: "EXACT",
    label: "Exact match",
    format: (t) => `[${t}]`,
    matches: "Ads may show on searches that are the same meaning or same intent as the keyword.",
    negativeBehavior: "Excludes searches that contain exactly the negative keyword terms, in the same order, without extra words.",
    example: { keyword: "red shoe", matches: ["red shoe", "red shoes", "shoe red"], doesNotMatch: ["buy red shoes online", "red sneakers sale"] },
  },
};

/** Parse "[exact]", "\"phrase\"" or broad from editor text. "+modifier" (BMM) is no longer supported and is treated as broad. */
export function parseKeywordNotation(raw: string): { text: string; matchType: KeywordMatchType } {
  const t = raw.trim();
  if (t.startsWith("[") && t.endsWith("]") && t.length > 2) return { text: t.slice(1, -1).trim(), matchType: "EXACT" };
  if (t.startsWith('"') && t.endsWith('"') && t.length > 2) return { text: t.slice(1, -1).trim(), matchType: "PHRASE" };
  return { text: t.replace(/(^|\s)\+/g, "$1").trim(), matchType: "BROAD" };
}

/** Close variants the delivery team should treat as the same for exact/phrase positive matching. */
export const CLOSE_VARIANTS = {
  kinds: ["misspellings", "singular_or_plural", "stemming", "abbreviations", "accents", "reordered_words_same_meaning", "function_words", "implied_words", "synonyms_paraphrases", "same_search_intent"] as const,
  /** Negatives never match close variants. */
  appliesToNegatives: false,
  cite: { source: "matchTypes", verified: VERIFIED } satisfies Cited,
} as const;

export const KEYWORD_TEXT_RULES = {
  maxChars: 80,
  maxWords: 10,
  /** Characters Google rejects in keywords (KEYWORD_HAS_INVALID_CHARS). */
  invalidChars: ["!", "@", "%", "^", "*", "(", ")", "=", "{", "}", ";", "~", "`", "<", ">", "?", "\\", "|", ","],
  /** Duplicate keywords (same text + match type) in an ad group are rejected; "red car" vs "car red" broad are treated as duplicates in auction. */
  duplicatesRejected: true,
  /** Keywords are case-insensitive and stored lowercased-as-entered for display. */
  caseInsensitive: true,
  /** Keyword auto-pauses with zero impressions for 13 months. */
  lowActivityPauseMonths: 13,
  cite: { source: "apiSystemLimits", verified: VERIFIED } satisfies Cited,
} as const;

export const NEGATIVE_KEYWORDS = {
  levels: ["AD_GROUP", "CAMPAIGN", "SHARED_LIST", "ACCOUNT"] as const,
  /** Negative keyword lists apply only at campaign level. */
  listLevel: "CAMPAIGN" as const,
  /** Account-level negatives apply to Search, Shopping and PMax (Search & Shopping inventory). */
  accountLevelCampaignTypes: ["SEARCH", "SHOPPING", "PERFORMANCE_MAX"] as const,
  /** PMax campaign-level negatives apply to Search & Shopping inventory only. */
  pmaxInventory: ["SEARCH", "SHOPPING"] as const,
  /** Conflict: a negative that blocks a positive keyword -> "Conflicting negative keywords" notification. */
  conflictNotification: "Some of your keywords aren't showing ads because they're blocked by negative keywords",
  cite: { source: "negativeKeywords", verified: VERIFIED } satisfies Cited,
} as const;

/** Quality Score (1–10, per keyword) and its three components. */
export const QUALITY_SCORE = {
  min: 1,
  max: 10,
  components: ["expectedCtr", "adRelevance", "landingPageExperience"] as const,
  componentLabels: { expectedCtr: "Exp. CTR", adRelevance: "Ad relevance", landingPageExperience: "Landing page exp." } as const,
  ratingLabels: { BELOW_AVERAGE: "Below average", AVERAGE: "Average", ABOVE_AVERAGE: "Above average" } satisfies Record<QualityComponentRating, string>,
  /** Comparison window vs. other advertisers on the same queries. */
  comparisonWindowDays: 90,
  /** "—" when there aren't enough exact-match impressions. Sim threshold: */
  minImpressionsForScore: 100,
  /**
   * Sim composition model (Google doesn't publish weights; widely observed points model):
   * base 1 + expectedCtr {0, 1.75, 3.5} + adRelevance {0, 1, 2} + landingPage {0, 1.75, 3.5}, rounded, clamped 1..10.
   */
  points: {
    expectedCtr: { BELOW_AVERAGE: 0, AVERAGE: 1.75, ABOVE_AVERAGE: 3.5 },
    adRelevance: { BELOW_AVERAGE: 0, AVERAGE: 1, ABOVE_AVERAGE: 2 },
    landingPageExperience: { BELOW_AVERAGE: 0, AVERAGE: 1.75, ABOVE_AVERAGE: 3.5 },
    base: 1,
  },
  /** Historical columns use suffix "(hist.)". */
  historicalSuffix: " (hist.)",
  /** Display Quality Score buckets for filters/charts. */
  buckets: [
    { id: "LOW", label: "1–3", min: 1, max: 3 },
    { id: "MEDIUM", label: "4–6", min: 4, max: 6 },
    { id: "HIGH", label: "7–10", min: 7, max: 10 },
  ] as const,
  /** Quality Score is a diagnostic only: it is NOT used in the auction directly (Ad Rank uses real-time quality). */
  diagnosticOnly: true,
  cite: { source: "qualityScore", verified: VERIFIED, note: "Points model is a sim approximation" } satisfies Cited,
} as const;

export function qualityScoreFromComponents(c: { expectedCtr: QualityComponentRating; adRelevance: QualityComponentRating; landingPageExperience: QualityComponentRating }): number {
  const p = QUALITY_SCORE.points;
  const raw = p.base + p.expectedCtr[c.expectedCtr] + p.adRelevance[c.adRelevance] + p.landingPageExperience[c.landingPageExperience];
  return Math.max(1, Math.min(10, Math.round(raw)));
}

/**
 * Ad Rank & auction (for the delivery team). Ad Rank = f(bid, auction-time ad quality [expected CTR, ad relevance,
 * landing page experience], Ad Rank thresholds, competitiveness, search context, expected impact of assets).
 * Actual CPC is the minimum needed to beat the Ad Rank below you (or meet the threshold), ≤ max CPC.
 */
export const AD_RANK = {
  factors: ["bid", "adQuality", "adRankThresholds", "auctionCompetitiveness", "searchContext", "assetsAndFormats"] as const,
  /** Search top-of-page slots (above organic) and bottom slots. */
  topSlots: 4,
  bottomSlots: 3,
  /** Secondary-price rule: CPC = (AdRank of next / your quality) + $0.01. */
  priceIncrement: 0.01,
  /** Ad rank thresholds are higher for top positions and for sensitive queries. */
  thresholdTopMultiplier: 1.6,
  cite: { source: "adRank", verified: VERIFIED } satisfies Cited,
} as const;
