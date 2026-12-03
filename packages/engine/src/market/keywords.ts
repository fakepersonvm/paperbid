// OWNER: market team. Keyword universe helpers: lookup, estimation for unknown keywords,
// search-query variants per match type, and Keyword Planner style ideas.
// Pure and deterministic (hash-based, no rng state).

import { hash } from "../core/rng.ts";
import { roundVolume } from "./benchmarks.ts";
import type { Brand, Competition, KeywordData, KeywordIntent, MatchType, QueryVariant } from "./types.ts";

const STOPWORDS = new Set(["a", "an", "the", "for", "of", "in", "on", "to", "and", "or", "with", "my", "me", "near", "nearby", "best", "top", "vs", "at", "by", "is", "i", "your"]);

/** Generic waste modifiers every brand's broad match can drift into. */
export const GLOBAL_WASTE: { modifier: string; reason: string; relevance: number; /** Used to synthesize variants (else detection only). */ gen?: boolean }[] = [
  { modifier: "free", gen: true, reason: "Looking for something free", relevance: 0.12 },
  { modifier: "jobs", gen: true, reason: "Job seeker", relevance: 0.03 },
  { modifier: "salary", reason: "Job seeker", relevance: 0.02 },
  { modifier: "career", reason: "Job seeker", relevance: 0.04 },
  { modifier: "how to", gen: true, reason: "DIY / informational", relevance: 0.18 },
  { modifier: "diy", gen: true, reason: "DIY / informational", relevance: 0.12 },
  { modifier: "reddit", gen: true, reason: "Research, not ready to buy", relevance: 0.3 },
  { modifier: "meaning", reason: "Informational", relevance: 0.02 },
  { modifier: "definition", reason: "Informational", relevance: 0.02 },
  { modifier: "login", reason: "Existing customer of another product", relevance: 0.06 },
  { modifier: "pdf", reason: "Informational", relevance: 0.04 },
  { modifier: "wikipedia", reason: "Informational", relevance: 0.02 },
  { modifier: "youtube", reason: "Informational", relevance: 0.08 },
  { modifier: "used", gen: true, reason: "Secondhand intent", relevance: 0.15 },
  { modifier: "craigslist", reason: "Secondhand intent", relevance: 0.08 },
];

// ---------- Text utilities ----------

/** Strip Google Ads match-type syntax and normalize spacing/case: `[Plumber  Near Me]` -> `plumber near me`. */
export function normalizeKeyword(text: string): string {
  return text
    .toLowerCase()
    .replace(/^[\s"[+]+|[\s"\]]+$/g, "")
    .replace(/\s\+/g, " ")
    .replace(/[^\p{L}\p{N}\s'&.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Detect match type from Google Ads syntax: [exact], "phrase", otherwise broad. */
export function parseMatchType(text: string): MatchType {
  const t = text.trim();
  if (t.startsWith("[") && t.endsWith("]")) return "exact";
  if (t.startsWith('"') && t.endsWith('"')) return "phrase";
  return "broad";
}

export function stem(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith("ies") && token.length > 4) return token.slice(0, -3) + "y";
  if (token.endsWith("ses") || token.endsWith("xes") || token.endsWith("ches") || token.endsWith("shes")) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss") && !token.endsWith("us")) return token.slice(0, -1);
  if (token.endsWith("ing") && token.length > 5) return token.slice(0, -3);
  return token;
}

export function tokens(text: string): string[] {
  return normalizeKeyword(text).split(" ").filter(Boolean);
}

function contentStems(text: string): string[] {
  return tokens(text)
    .filter((t) => !STOPWORDS.has(t))
    .map(stem);
}

function stemKey(text: string): string {
  return [...new Set(contentStems(text))].sort().join(" ");
}

function containsPhrase(haystack: string, needle: string): boolean {
  return (" " + haystack + " ").includes(" " + needle + " ");
}

function containsInOrder(hay: string[], needle: string[]): boolean {
  if (!needle.length) return false;
  let i = 0;
  for (const t of hay) if (stem(t) === stem(needle[i]!) && ++i === needle.length) return true;
  return false;
}

/** Token-overlap similarity (Jaccard on content stems), 0-1. */
export function keywordSimilarity(a: string, b: string): number {
  const A = new Set(contentStems(a));
  const B = new Set(contentStems(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

function pluralToggle(text: string): string {
  const parts = text.split(" ");
  // Toggle the last content word that is not "me" / a location stopword.
  for (let i = parts.length - 1; i >= 0; i--) {
    const w = parts[i]!;
    if (STOPWORDS.has(w) || w.length < 3 || /\d/.test(w)) continue;
    parts[i] = w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w.endsWith("y") && !/[aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : /(s|x|ch|sh)$/.test(w) ? w + "es" : w + "s";
    return parts.join(" ");
  }
  return text;
}

function misspell(text: string): string | null {
  const parts = text.split(" ");
  let idx = -1;
  for (let i = 0; i < parts.length; i++) if (parts[i]!.length >= 6 && (idx < 0 || parts[i]!.length > parts[idx]!.length)) idx = i;
  if (idx < 0) return null;
  const w = parts[idx]!;
  const p = 2 + (hash(w) % (w.length - 4));
  parts[idx] = w.slice(0, p) + w[p + 1] + w[p] + w.slice(p + 2);
  return parts[idx] === w ? null : parts.join(" ");
}

function competitionFrom(index: number): Competition {
  return index >= 67 ? "HIGH" : index >= 34 ? "MEDIUM" : "LOW";
}

// ---------- Variant generation ----------

export interface VariantContext {
  brandName: string;
  local: boolean;
  phraseSuffixes: string[];
  wasteThemes: { modifier: string; reason: string; relevance: number }[];
}

/** Deterministic query variants derived from the keyword text (close variants, phrase extensions, waste). */
export function generateVariants(text: string, relevance: number, ctx: VariantContext): QueryVariant[] {
  const out: QueryVariant[] = [];
  const add = (v: QueryVariant) => {
    if (v.query !== text && !out.some((o) => o.query === v.query)) out.push(v);
  };
  const h = hash(text);
  const pl = pluralToggle(text);
  if (pl !== text) add({ query: pl, relevance: round2(relevance * 0.98), share: 0.12, minMatch: "exact" });
  const ms = misspell(text);
  if (ms) add({ query: ms, relevance: round2(relevance * 0.95), share: 0.03, minMatch: "exact" });
  const parts = text.split(" ");
  if (parts.length === 2 && !text.includes("near me")) add({ query: `${parts[1]} ${parts[0]}`, relevance: round2(relevance * 0.9), share: 0.03, minMatch: "exact" });
  if (ctx.local && !text.includes("near me")) add({ query: `${text} near me`, relevance: round2(Math.min(1, relevance * 1.02)), share: 0.12, minMatch: "phrase" });
  if (ctx.phraseSuffixes.length) {
    const s = ctx.phraseSuffixes[h % ctx.phraseSuffixes.length]!;
    if (!text.includes(s)) add({ query: `${text} ${s}`, relevance: round2(relevance * 0.88), share: 0.07, minMatch: "phrase" });
  }
  const globalGen = GLOBAL_WASTE.filter((w) => w.gen);
  const own = ctx.wasteThemes.length ? ctx.wasteThemes : globalGen;
  const waste = [...ctx.wasteThemes, ...globalGen];
  if (!text.includes(ctx.brandName.toLowerCase())) {
    const w1 = own[h % own.length]!;
    if (!containsPhrase(text, w1.modifier))
      add({ query: wasteQuery(text, w1.modifier), relevance: w1.relevance, share: 0.05, minMatch: "phrase", waste: w1.reason });
    const w2 = waste[(h >>> 8) % waste.length]!;
    if (w2 !== w1 && !containsPhrase(text, w2.modifier))
      add({ query: wasteQuery(coreOf(text), w2.modifier), relevance: w2.relevance, share: 0.04, minMatch: "broad", waste: w2.reason });
  }
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const PREFIX_MODIFIERS = /^(how to|diy|free|cheap|used|best|what is|homemade)\b/;

/** Combine a core phrase with a waste modifier the way people type it ("how to X", "X jobs"). */
function wasteQuery(core: string, modifier: string): string {
  return PREFIX_MODIFIERS.test(modifier) ? `${modifier} ${core}` : `${core} ${modifier}`;
}

/** The last two content words of a keyword ("emergency water heater repair" -> "heater repair"). */
function coreOf(text: string): string {
  const content = text.split(" ").filter((t) => !STOPWORDS.has(t));
  return content.slice(-2).join(" ") || text;
}

// ---------- Lookup and estimation ----------

export interface EstimatedKeywordData extends KeywordData {
  /** False when the keyword is in the brand's universe verbatim. */
  estimated: boolean;
  /** 0-1 confidence of the estimate. */
  confidence: number;
  /** Known keyword the estimate is based on. */
  basedOn?: string;
  /** Waste reason when the keyword itself carries a waste modifier. */
  waste?: string;
}

interface Index {
  byText: Map<string, KeywordData>;
  byStem: Map<string, KeywordData>;
}

const indexCache = new WeakMap<object, Index>();

function indexFor(keywords: KeywordData[]): Index {
  let idx = indexCache.get(keywords);
  if (!idx) {
    idx = { byText: new Map(), byStem: new Map() };
    for (const k of keywords) {
      idx.byText.set(normalizeKeyword(k.text), k);
      const sk = stemKey(k.text);
      const prev = idx.byStem.get(sk);
      if (!prev || prev.monthlyVolume < k.monthlyVolume) idx.byStem.set(sk, k);
    }
    indexCache.set(keywords, idx);
  }
  return idx;
}

function brandKeywords(brand: Brand): KeywordData[] {
  return brand.google?.keywords ?? [];
}

function variantCtx(brand: Brand): VariantContext {
  const local = brand.businessModel === "local_service" || brand.businessModel === "local_venue";
  const suffixes = brand.google?.phraseSuffixes;
  return { brandName: brand.name, local, phraseSuffixes: suffixes ?? (local ? ["near me", "cost", "open now"] : ["online", "reviews", "sale"]), wasteThemes: brand.google?.wasteThemes ?? [] };
}

function detectWaste(brand: Brand, text: string) {
  for (const w of [...(brand.google?.wasteThemes ?? []), ...GLOBAL_WASTE]) if (containsPhrase(text, w.modifier)) return w;
  return undefined;
}

function brandTokens(brand: Brand): string[] {
  return tokens(brand.name).filter((t) => !STOPWORDS.has(t) && t.length > 2 && !["co", "inc", "llc", "company", "the"].includes(t));
}

function isBranded(brand: Brand, text: string): boolean {
  const bt = brandTokens(brand);
  if (!bt.length) return false;
  const t = text.replace(/[^a-z0-9 ]/g, "");
  const squashed = t.replace(/ /g, "");
  const name = bt.join("");
  return squashed.includes(name) || containsPhrase(t, bt[0]!) && bt[0]!.length >= 5;
}

function competitorIn(brand: Brand, text: string): string | undefined {
  for (const c of brand.competitors ?? []) {
    const ct = tokens(c.name).filter((t) => !STOPWORDS.has(t) && t.length > 2);
    if (ct.length && containsPhrase(text, ct[0]!) && (ct[0]!.length >= 5 || ct.every((t) => containsPhrase(text, t)))) return c.id;
  }
  return undefined;
}

/**
 * Keyword data for any keyword text. Known keywords come straight from the brand's universe;
 * unknown ones are estimated from the most similar known keywords (long-tail volume decay, waste
 * modifiers, branded / competitor detection). Accepts match-type syntax ([kw], "kw").
 */
export function getKeywordData(brand: Brand, keywordText: string): EstimatedKeywordData {
  const text = normalizeKeyword(keywordText);
  const kws = brandKeywords(brand);
  const idx = indexFor(kws);
  const exact = idx.byText.get(text);
  if (exact) return { ...exact, estimated: false, confidence: 1, basedOn: exact.text };

  const ctx = variantCtx(brand);
  const waste = detectWaste(brand, text);
  const close = idx.byStem.get(stemKey(text));
  if (close && !waste) {
    return {
      ...close,
      text,
      monthlyVolume: roundVolume(close.monthlyVolume * 0.28),
      variants: generateVariants(text, close.lpRelevance, ctx),
      estimated: true,
      confidence: 0.9,
      basedOn: close.text,
    };
  }

  const qStems = new Set(contentStems(text));
  const scored = kws
    .map((k) => ({ k, s: keywordSimilarity(text, k.text) }))
    .filter((x) => x.s >= 0.15)
    .sort((a, b) => b.s - a.s || b.k.monthlyVolume - a.k.monthlyVolume)
    .slice(0, 5);

  const h = hash(brand.id, text);
  const branded = isBranded(brand, text);
  const competitorBrand = competitorIn(brand, text);

  if (!scored.length) {
    // Off-topic keyword: tiny volume, cheap, irrelevant to the business.
    const vol = branded ? 90 : roundVolume(10 + (h % 120));
    const low = branded ? 0.35 : round2(0.15 + (h % 60) / 100);
    const rel = branded ? 0.95 : waste ? waste.relevance : 0.05;
    return {
      text,
      monthlyVolume: vol,
      lowTopBid: low,
      highTopBid: round2(low * 3.1),
      competition: "LOW",
      competitionIndex: 8 + (h % 20),
      intent: branded ? "navigational" : "informational",
      branded,
      competitorBrand,
      theme: branded ? "Brand" : "Other",
      lpRelevance: rel,
      expectedCtr: branded ? 0.3 : 0.012,
      cvrMult: branded ? 2.5 : 0.1,
      variants: generateVariants(text, rel, ctx),
      estimated: true,
      confidence: 0.1,
      waste: waste?.reason,
    };
  }

  const best = scored[0]!.k;
  const bestStems = new Set(contentStems(best.text));
  let extra = 0;
  for (const t of qStems) if (!bestStems.has(t)) extra++;
  let missing = 0;
  for (const t of bestStems) if (!qStems.has(t)) missing++;

  const wsum = scored.reduce((a, x) => a + x.s * x.s, 0);
  const wavg = (f: (k: KeywordData) => number) => scored.reduce((a, x) => a + f(x.k) * x.s * x.s, 0) / wsum;
  const logVol = wavg((k) => Math.log(Math.max(10, k.monthlyVolume)));
  let volume = Math.exp(logVol) * Math.pow(0.3, extra) * Math.pow(1.7, extra === 0 ? missing : 0);
  let low = wavg((k) => k.lowTopBid) * (1 + 0.04 * extra);
  let high = wavg((k) => k.highTopBid) * (1 + 0.05 * extra);
  let lpRelevance = wavg((k) => k.lpRelevance) * (extra === 0 && missing > 0 ? 0.78 : 1) * Math.min(1, 0.7 + scored[0]!.s * 0.4);
  let cvrMult = wavg((k) => k.cvrMult) * (extra === 0 && missing > 0 ? 0.8 : 1 + 0.04 * Math.min(extra, 3));
  let intent: KeywordIntent = best.intent;
  if (/\bnear me\b|\bnearby\b|\bopen now\b/.test(text)) intent = "local";
  if (waste) {
    volume *= 0.5;
    low *= 0.55;
    high *= 0.55;
    lpRelevance = Math.min(lpRelevance, waste.relevance);
    cvrMult = Math.max(0.02, waste.relevance * 0.6);
    intent = "informational";
  }
  if (branded) {
    lpRelevance = 0.97;
    cvrMult = Math.max(cvrMult, 2.4);
    low = Math.min(low, 0.9);
    high = Math.min(high, 2.6);
    intent = "navigational";
  } else if (competitorBrand) {
    lpRelevance = Math.min(lpRelevance, 0.5);
    cvrMult *= 0.5;
    intent = "navigational";
  }
  const compIndex = Math.round(Math.min(100, wavg((k) => k.competitionIndex) * (waste ? 0.6 : 1)));
  lpRelevance = round2(Math.max(0.02, Math.min(1, lpRelevance)));
  return {
    text,
    monthlyVolume: roundVolume(volume),
    lowTopBid: round2(low),
    highTopBid: round2(Math.max(high, low * 1.4)),
    competition: competitionFrom(compIndex),
    competitionIndex: compIndex,
    intent,
    branded,
    competitorBrand,
    theme: branded ? "Brand" : best.theme,
    seasonality: best.seasonality,
    lpRelevance,
    expectedCtr: round2(wavg((k) => k.expectedCtr) * (0.85 + lpRelevance * 0.15) * 1000) / 1000,
    cvrMult: round2(cvrMult),
    variants: generateVariants(text, lpRelevance, ctx),
    estimated: true,
    confidence: round2(Math.min(0.85, scored[0]!.s * 0.9 + 0.1)),
    basedOn: best.text,
    waste: waste?.reason,
  };
}

export interface QueryVariantSet {
  keyword: string;
  matchType: MatchType;
  /** Estimated monthly searches this keyword can match at this match type. */
  monthlyReach: number;
  /** Queries with normalized `share` (sums to 1). The keyword's own text is always included. */
  variants: QueryVariant[];
}

/**
 * Search queries a keyword can match for a match type, with relevance and traffic share.
 * Exact = the keyword + close variants (plurals, misspellings, same-meaning reorders).
 * Phrase = adds queries that include the keyword's meaning (longer queries in the universe).
 * Broad = adds related queries (same theme / shared terms), competitor names and waste
 * (jobs, DIY, free...) that a pro would block with negatives.
 */
export function queryVariantsFor(brand: Brand, keywordText: string, matchType: MatchType): QueryVariantSet {
  const kd = getKeywordData(brand, keywordText);
  const allowed = (m: MatchType) => (matchType === "broad" ? true : matchType === "phrase" ? m !== "broad" : m === "exact");
  const weights = new Map<string, QueryVariant>();
  const put = (v: QueryVariant) => {
    const prev = weights.get(v.query);
    if (prev) prev.share += v.share;
    else weights.set(v.query, { ...v });
  };
  const selfRel = kd.lpRelevance;
  for (const v of kd.variants) if (allowed(v.minMatch)) put({ ...v });

  const kTokens = tokens(kd.text);
  const kStems = new Set(contentStems(kd.text));
  const kvol = Math.max(10, kd.monthlyVolume);
  let reach = kvol * (matchType === "exact" ? 1.15 : 1);
  const universe = brandKeywords(brand);

  if (matchType !== "exact") {
    for (const other of universe) {
      if (normalizeKeyword(other.text) === kd.text) continue;
      const ot = tokens(other.text);
      const kContent = kTokens.filter((t) => !STOPWORDS.has(t));
      if (ot.length > kTokens.length && containsInOrder(ot.filter((t) => !STOPWORDS.has(t)), kContent.length ? kContent : kTokens)) {
        const share = Math.min(0.25, (other.monthlyVolume / kvol) * 0.6);
        put({ query: normalizeKeyword(other.text), relevance: other.lpRelevance, share, minMatch: "phrase" });
        reach += other.monthlyVolume * 0.85;
      }
    }
  }
  if (matchType === "broad") {
    let related = 0;
    for (const other of universe) {
      const ot = normalizeKeyword(other.text);
      if (ot === kd.text || weights.has(ot)) continue;
      const os = contentStems(other.text);
      const shared = os.filter((t) => kStems.has(t)).length;
      const sameTheme = other.theme === kd.theme && !other.branded;
      if ((shared > 0 && shared / Math.max(os.length, kStems.size) >= 0.5) || (sameTheme && related < 12)) {
        related++;
        put({ query: ot, relevance: round2(other.lpRelevance * 0.92), share: Math.min(0.12, (other.monthlyVolume / kvol) * 0.22), minMatch: "broad" });
        reach += other.monthlyVolume * 0.35;
      }
    }
    // Competitor brand names leak into broad match (Google maps broad to "similar" brands).
    const comps = (brand.competitors ?? []).filter((c) => c.overlap >= 0.4).slice(0, 2);
    for (const c of comps) put({ query: c.name.toLowerCase(), relevance: 0.32, share: 0.035, minMatch: "broad", waste: "Competitor brand search" });
    const core = coreOf(kd.text);
    for (const w of (brand.google?.wasteThemes ?? []).slice(0, 4)) {
      if (containsPhrase(kd.text, w.modifier)) continue;
      put({ query: wasteQuery(core, w.modifier), relevance: w.relevance, share: 0.03, minMatch: "broad", waste: w.reason });
    }
    reach *= 1.35;
  }

  const selfShare = matchType === "exact" ? 0.78 : matchType === "phrase" ? 0.52 : 0.34;
  const others = [...weights.values()].filter((v) => v.query !== kd.text);
  const otherSum = others.reduce((a, v) => a + v.share, 0);
  const variants: QueryVariant[] = [{ query: kd.text, relevance: round2(selfRel), share: otherSum ? selfShare : 1, minMatch: "exact", ...(kd.waste ? { waste: kd.waste } : {}) }];
  for (const v of others.sort((a, b) => b.share - a.share).slice(0, 29)) variants.push({ ...v, share: otherSum ? (v.share / otherSum) * (1 - selfShare) : 0 });
  const total = variants.reduce((a, v) => a + v.share, 0);
  for (const v of variants) v.share = Math.round((v.share / total) * 10000) / 10000;
  return { keyword: kd.text, matchType, monthlyReach: roundVolume(reach), variants };
}

export interface KeywordIdea extends EstimatedKeywordData {
  /** 0-1 relevance of the idea to the seeds. */
  ideaScore: number;
}

/**
 * Keyword Planner "Discover new keywords": ideas from seed keywords and/or a URL, ranked by
 * relevance to the seeds then volume. Includes known keywords and synthesized long-tail ideas.
 */
export function keywordIdeas(brand: Brand, seeds: string[], opts: { limit?: number; includeBrand?: boolean } = {}): KeywordIdea[] {
  const limit = opts.limit ?? 100;
  const universe = brandKeywords(brand);
  const cleanSeeds = seeds.map(normalizeKeyword).filter(Boolean);
  const ideas = new Map<string, KeywordIdea>();
  for (const k of universe) {
    if (k.branded && !opts.includeBrand) continue;
    const score = cleanSeeds.length ? Math.max(...cleanSeeds.map((s) => Math.max(keywordSimilarity(s, k.text), containsPhrase(normalizeKeyword(k.text), s) ? 0.8 : 0))) : 0.5 + k.lpRelevance * 0.3;
    if (score < 0.12) continue;
    ideas.set(normalizeKeyword(k.text), { ...k, estimated: false, confidence: 1, basedOn: k.text, ideaScore: round2(score) });
  }
  for (const s of cleanSeeds) {
    if (!ideas.has(s)) ideas.set(s, { ...getKeywordData(brand, s), ideaScore: 1 });
  }
  return [...ideas.values()].sort((a, b) => b.ideaScore - a.ideaScore || b.monthlyVolume - a.monthlyVolume).slice(0, limit);
}
