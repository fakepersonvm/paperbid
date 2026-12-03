// RSA helpers: editorial pre-checks (the inline policy warnings Google shows while typing),
// live preview combinations and pin validation. OWNER: google ui-create.
import { EDITORIAL_RULES, RSA_LIMITS, displayTextLength, type RsaDescriptionPin, type RsaHeadlinePin } from "./engine.ts";

export interface TextAssetDraft<P extends string> {
  text: string;
  pinnedField: P | null;
}

export interface EditorialIssue {
  topic: "CAPITALIZATION" | "PUNCTUATION" | "PHONE_NUMBER_IN_TEXT" | "SPACING" | "SYMBOLS";
  message: string;
}

/**
 * Valid ad customizer syntax, the same pattern the engine's policy review uses (policy/rules-google.ts
 * CUSTOMIZER_SYNTAX): keyword insertion {KeyWord:default} (https://support.google.com/google-ads/answer/2454041),
 * location insertion {LOCATION(City):default}, countdowns {COUNTDOWN(...)} and customizer attributes
 * {CUSTOMIZER.name:default} (https://support.google.com/google-ads/answer/10995125).
 */
const CUSTOMIZER_SYNTAX = /\{(?:KeyWord|Keyword|keyword|KEYWord|KEYWORD):[^{}]*\}|\{LOCATION\((?:City|State|Country)\)(?::[^{}]*)?\}|\{(?:GLOBAL_)?COUNTDOWN\([^{}]*\)\}|\{CUSTOMIZER\.[A-Za-z0-9_ ]+(?::[^{}]*)?\}/g;

/**
 * Text as Google's reviewers read it: each valid token replaced by its default text, matching the engine's
 * renderCustomizers. Google reviews the default text, so "{KeyWord:FREE!!!}" still gets a warning, while the token
 * syntax itself ("KEYWORD", "COUNTDOWN", braces) doesn't. Malformed tokens are left as typed.
 */
export function reviewText(v: string): string {
  return v.replace(CUSTOMIZER_SYNTAX, (m) => {
    if (/^\{(?:GLOBAL_)?COUNTDOWN\(/.test(m)) return "5 days";
    const colon = m.indexOf(":", m.startsWith("{LOCATION(") ? m.indexOf(")") : 0);
    const def = colon >= 0 ? m.slice(colon + 1, -1) : "";
    if (m.startsWith("{LOCATION(")) return def || "Your City";
    return def;
  });
}

/** Editorial checks Google runs at submit time (sim approximations from spec/policy.ts EDITORIAL_RULES). */
export function editorialIssues(raw: string, field: "headline" | "description" | "path" | "other"): EditorialIssue[] {
  const text = reviewText(raw);
  const t = text.trim();
  if (!t) return [];
  const out: EditorialIssue[] = [];
  const words = t.split(/\s+/);
  const caps = words.filter((w) => {
    const letters = w.replace(/[^A-Za-z]/g, "");
    return letters.length >= EDITORIAL_RULES.allCapsMinLength && letters === letters.toUpperCase() && !(EDITORIAL_RULES.acronymAllowlist as readonly string[]).includes(letters);
  });
  if (caps.length) out.push({ topic: "CAPITALIZATION", message: `Capitalization: avoid all-caps words (${caps.slice(0, 2).join(", ")})` });
  if (EDITORIAL_RULES.repeatedPunctuation.test(t)) out.push({ topic: "PUNCTUATION", message: "Punctuation: avoid repeated punctuation like !! or ??" });
  if (field === "headline" && EDITORIAL_RULES.noExclamationInHeadlines && t.includes("!")) out.push({ topic: "PUNCTUATION", message: "Punctuation: exclamation marks aren't allowed in headlines" });
  if (field === "description" && (t.match(/!/g)?.length ?? 0) > EDITORIAL_RULES.maxExclamationsPerDescription) out.push({ topic: "PUNCTUATION", message: "Punctuation: use at most one exclamation mark in a description" });
  if (EDITORIAL_RULES.phoneNumber.test(t)) out.push({ topic: "PHONE_NUMBER_IN_TEXT", message: "Phone numbers aren't allowed in ad text. Use a call asset instead." });
  if (EDITORIAL_RULES.doubleSpace.test(text.replace(/^\s+|\s+$/g, ""))) out.push({ topic: "SPACING", message: "Spacing: remove extra spaces" });
  const sym = (EDITORIAL_RULES.disallowedSymbols as readonly string[]).filter((s) => t.includes(s));
  if (sym.length) out.push({ topic: "SYMBOLS", message: `Symbols: ${sym.join(" ")} can't be used this way` });
  return out;
}

/** Field-level length/count errors for an RSA draft. Keys are payload paths (headlines.3.text). */
export function rsaFieldErrors(ad: { headlines: TextAssetDraft<RsaHeadlinePin>[]; descriptions: TextAssetDraft<RsaDescriptionPin>[]; path1: string; path2: string; finalUrl: string }): Record<string, string> {
  const e: Record<string, string> = {};
  const seen = new Map<string, number>();
  ad.headlines.forEach((h, i) => {
    if (displayTextLength(h.text) > RSA_LIMITS.headlines.maxChars) e[`headlines.${i}.text`] = "Headline is too long. Use 30 characters or fewer.";
    const k = h.text.trim().toLowerCase();
    if (k) {
      if (seen.has(k)) e[`headlines.${i}.text`] = "Headlines must be unique";
      seen.set(k, i);
    }
  });
  ad.descriptions.forEach((d, i) => {
    if (displayTextLength(d.text) > RSA_LIMITS.descriptions.maxChars) e[`descriptions.${i}.text`] = "Description is too long. Use 90 characters or fewer.";
  });
  if (ad.path1.length > RSA_LIMITS.pathMaxChars) e.path1 = "Path is too long. Use 15 characters or fewer.";
  if (ad.path2.length > RSA_LIMITS.pathMaxChars) e.path2 = "Path is too long. Use 15 characters or fewer.";
  if (ad.path2.trim() && !ad.path1.trim()) e.path2 = "Add text to the first path field before the second";
  if (!ad.finalUrl.trim()) e.finalUrl = "Required field";
  else if (!/^https?:\/\//i.test(ad.finalUrl.trim())) e.finalUrl = "URL must start with http:// or https://";
  const filledH = ad.headlines.filter((h) => h.text.trim()).length;
  const filledD = ad.descriptions.filter((d) => d.text.trim()).length;
  if (filledH < RSA_LIMITS.headlines.min) e.headlines = `Add at least ${RSA_LIMITS.headlines.min} headlines`;
  if (filledD < RSA_LIMITS.descriptions.min) e.descriptions = `Add at least ${RSA_LIMITS.descriptions.min} descriptions`;
  // Pins: if every headline is pinned to one of the 3 positions, unpinned can't show; position 3 may be empty.
  const pinnedH1 = ad.headlines.filter((h) => h.text.trim() && h.pinnedField === "HEADLINE_1").length;
  const pinnedH2 = ad.headlines.filter((h) => h.text.trim() && h.pinnedField === "HEADLINE_2").length;
  const unpinned = ad.headlines.filter((h) => h.text.trim() && !h.pinnedField).length;
  if (filledH >= 3 && unpinned === 0 && (pinnedH1 === 0 || pinnedH2 === 0)) e.headlines = "Headline positions 1 and 2 must have a headline. Pin a headline to each or leave some unpinned.";
  return e;
}

/** Pick preview headlines/descriptions honoring pins (H1, H2 always shown; H3 & D2 may show). `seed` rotates combinations. */
export function previewCombination<H extends TextAssetDraft<RsaHeadlinePin>, D extends TextAssetDraft<RsaDescriptionPin>>(
  headlines: H[],
  descriptions: D[],
  seed: number,
): { headlines: string[]; descriptions: string[] } {
  const hs = headlines.filter((h) => h.text.trim());
  const ds = descriptions.filter((d) => d.text.trim());
  const pick = <T extends { text: string; pinnedField: string | null }>(list: T[], pin: string, used: Set<T>, offset: number): T | undefined => {
    const pinned = list.filter((x) => x.pinnedField === pin && !used.has(x));
    const pool = pinned.length ? pinned : list.filter((x) => !x.pinnedField && !used.has(x));
    if (!pool.length) return undefined;
    const v = pool[(seed + offset) % pool.length]!;
    used.add(v);
    return v;
  };
  const usedH = new Set<H>();
  const h = (["HEADLINE_1", "HEADLINE_2", "HEADLINE_3"] as const).map((p, i) => pick(hs, p, usedH, i * 3)?.text).filter((x): x is string => !!x);
  const usedD = new Set<D>();
  const d = (["DESCRIPTION_1", "DESCRIPTION_2"] as const).map((p, i) => pick(ds, p, usedD, i * 5)?.text).filter((x): x is string => !!x);
  return { headlines: h, descriptions: d };
}

/** Replace keyword insertion, location, countdown and customizer tokens for previews. */
export function renderDynamic(text: string, keyword?: string): string {
  return text
    .replace(/\{(KeyWord|Keyword|keyword|KEYWord|KEYWORD):([^}]*)\}/g, (_m, form: string, def: string) => {
      const kw = keyword && keyword.length <= 30 ? keyword : def;
      if (form === "KeyWord") return kw.replace(/\b\w/g, (c) => c.toUpperCase());
      if (form === "Keyword") return kw.charAt(0).toUpperCase() + kw.slice(1);
      if (form === "KEYWORD") return kw.toUpperCase();
      return kw;
    })
    .replace(/\{LOCATION\(([^)]*)\):?([^}]*)\}/g, (_m, _lvl: string, def: string) => def || "Charlotte")
    .replace(/\{(GLOBAL_)?COUNTDOWN\([^)]*\)\}/g, "3 days")
    .replace(/\{CUSTOMIZER\.[A-Za-z0-9_ ]+(?::([^{}]*))?\}/g, (_m, def?: string) => def ?? "");
}
