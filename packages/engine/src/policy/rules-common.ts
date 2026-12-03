// OWNER: policy-chaos team. Shared rule context and helpers for rules-meta.ts / rules-google.ts.
import type { AdReviewInput, CreativeTag, FindingSeverity, FindingTrigger, TextField } from "./types.ts";
import { ALCOHOL_HINT_TERMS, ALCOHOL_TERMS } from "./lexicon.ts";
import { collectFields, joinedText, locationsOf, matchFields, normalize, verticalFlags, type VerticalFlag } from "./text.ts";

/** A detector hit before it is expanded into a full PolicyFinding. */
export interface RawFinding {
  policyId: string;
  triggers: FindingTrigger[];
  severity?: FindingSeverity;
  limitedIn?: string[];
  /** Extra sentence appended to the policy's explanation (context-specific detail). */
  detail?: string;
}

export interface RuleCtx {
  input: AdReviewInput;
  fields: TextField[];
  /** All text joined and normalized. */
  text: string;
  flags: Set<VerticalFlag>;
  locations: string[];
  ageMin: number;
  ageMax: number;
  /** tag -> creative ids carrying it. */
  tags: Map<CreativeTag, string[]>;
  /** Brand's own name tokens (lowercase) for trademark/capitalization exemptions. */
  brandNames: string[];
  /** Brand policy notes and risky phrases (lowercase). */
  riskyPhrases: string[];
  /** Weak priors from the brand's policy notes (e.g. a restaurant that also serves alcohol). They never
   * restrict an ad on their own: rules use them to widen the term list an ad must actually match. */
  hints: Set<VerticalFlag>;
}

export function buildCtx(input: AdReviewInput): RuleCtx {
  const fields = collectFields(input);
  const tags = new Map<CreativeTag, string[]>();
  for (const c of input.creatives ?? []) for (const t of c.tags ?? []) tags.set(t, [...(tags.get(t) ?? []), c.id]);
  const brandNames = [input.brand?.name, input.businessName]
    .filter((s): s is string => !!s)
    .map((s) => normalize(s).trim())
    .filter(Boolean);
  const flags = verticalFlags(input.brand?.vertical, input.brand?.description);
  const hints = new Set<VerticalFlag>();
  for (const area of [...(input.brand?.policy?.googlePolicies ?? []), ...(input.brand?.policy?.metaPolicies ?? [])]) {
    const a = normalize(area);
    if (/financ/.test(a)) flags.add("financial");
    if (/health|medicine|pharma|wellness/.test(a)) flags.add("health");
    // Alcohol policy applies to ads that promote or reference alcohol, not to every ad of a business
    // that happens to serve it (a restaurant's taco ad isn't restricted). Keep it as a hint only.
    if (/alcohol/.test(a)) hints.add("alcohol");
    if (/gambl/.test(a)) flags.add("gambling");
    if (/crypto/.test(a)) flags.add("crypto");
  }
  return {
    input,
    fields,
    text: joinedText(fields),
    flags,
    locations: locationsOf(input),
    ageMin: input.targeting?.ageMin ?? 18,
    ageMax: input.targeting?.ageMax ?? 65,
    tags,
    brandNames,
    hints,
    riskyPhrases: (input.brand?.policy?.riskyPhrases ?? []).map((p) => normalize(p).trim()).filter((p) => p.length >= 3),
  };
}

export function tagTriggers(ctx: RuleCtx, ...tags: CreativeTag[]): FindingTrigger[] {
  const out: FindingTrigger[] = [];
  for (const t of tags) for (const id of ctx.tags.get(t) ?? []) out.push({ field: `creatives.${id}`, assetId: id, excerpt: `[image/video: ${t.replace(/_/g, " ")}]` });
  return out;
}

export const hasTag = (ctx: RuleCtx, ...tags: CreativeTag[]) => tags.some((t) => ctx.tags.has(t));

/** Text triggers + tag triggers; returns a RawFinding if any. */
export function detect(
  ctx: RuleCtx,
  policyId: string,
  patterns: RegExp[],
  opts: { tags?: CreativeTag[]; deobfuscate?: boolean; fields?: TextField[]; severity?: FindingSeverity; detail?: string; limitedIn?: string[] } = {},
): RawFinding | null {
  const triggers = [...matchFields(opts.fields ?? ctx.fields, patterns, opts.deobfuscate), ...tagTriggers(ctx, ...(opts.tags ?? []))];
  if (!triggers.length) return null;
  return { policyId, triggers, severity: opts.severity, detail: opts.detail, limitedIn: opts.limitedIn };
}

/** True when the ad itself is about alcohol: an alcohol vertical (beer/wine/spirits brand), an
 * "alcohol" creative tag, alcohol terms in the text or on the landing page, or, for brands whose policy
 * notes mention alcohol, the softer hint terms ("drinks", "pitcher", "bottomless"). */
export function isAlcoholAd(ctx: RuleCtx): boolean {
  if (ctx.flags.has("alcohol") || hasTag(ctx, "alcohol") || ALCOHOL_TERMS.test(ctx.text)) return true;
  const lp = ctx.input.landingPage?.content;
  if (lp && ALCOHOL_TERMS.test(normalize(lp))) return true;
  return ctx.hints.has("alcohol") && ALCOHOL_HINT_TERMS.test(ctx.text);
}

/** Alcohol triggers for findings: text, then hint terms, then tags, then landing page. */
export function alcoholTriggers(ctx: RuleCtx): FindingTrigger[] {
  const t = detect(ctx, "x", [ALCOHOL_TERMS])?.triggers ?? (ctx.hints.has("alcohol") ? detect(ctx, "x", [ALCOHOL_HINT_TERMS])?.triggers : undefined) ?? tagTriggers(ctx, "alcohol");
  if (t.length) return t;
  const lp = ctx.input.landingPage?.content;
  if (lp && ALCOHOL_TERMS.test(normalize(lp))) return [landingTrigger(ctx, "alcohol on landing page")];
  return [];
}

export const anyMatch = (ctx: RuleCtx, ...patterns: RegExp[]) => patterns.some((p) => p.test(ctx.text));

export function riskyPhraseFinding(ctx: RuleCtx, policyId: string): RawFinding | null {
  if (!ctx.riskyPhrases.length) return null;
  // Whole words/phrases only: "cure" must not match "secure", "broke" must not match "broken".
  const pats = ctx.riskyPhrases.map((p) => new RegExp(`(?<![a-z0-9])${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`));
  return detect(ctx, policyId, pats);
}

export function landingTrigger(ctx: RuleCtx, excerpt: string): FindingTrigger {
  return { field: "landingPage.finalUrl", excerpt: `${ctx.input.landingPage?.finalUrl ?? ""} (${excerpt})` };
}

export const isValidUrl = (url: string): boolean => {
  if (!/^https?:\/\/[^\s/?#]+\.[^\s/?#]{2,}/i.test(url.trim())) return false;
  const host = /^https?:\/\/([^/?#:]+)/i.exec(url.trim())?.[1] ?? "";
  return !/^\d{1,3}(\.\d{1,3}){3}$/.test(host);
};
