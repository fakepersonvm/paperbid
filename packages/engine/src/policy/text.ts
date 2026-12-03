// OWNER: policy-chaos team. Text helpers shared by the Meta and Google rule sets.
import type { AdReviewInput, FindingTrigger, TextField, TextFieldKind } from "./types.ts";

/** Flatten every reviewable text in the input into labeled fields. */
export function collectFields(input: AdReviewInput): TextField[] {
  const out: TextField[] = [];
  const add = (prefix: string, kind: TextFieldKind, values?: string[]) =>
    values?.forEach((value, i) => {
      if (typeof value === "string" && value.trim()) out.push({ field: `${prefix}[${i}]`, value, kind });
    });
  add("primaryTexts", "primary_text", input.primaryTexts);
  add("headlines", "headline", input.headlines);
  add("longHeadlines", "long_headline", input.longHeadlines);
  add("descriptions", "description", input.descriptions);
  input.displayPaths?.forEach((value, i) => {
    if (value?.trim()) out.push({ field: `path${i + 1}`, value, kind: "path" });
  });
  input.sitelinks?.forEach((s, i) => {
    const assetId = s.assetId;
    if (s.text?.trim()) out.push({ field: `sitelinks[${i}].text`, value: s.text, kind: "sitelink_text", assetId });
    if (s.description1?.trim()) out.push({ field: `sitelinks[${i}].description1`, value: s.description1, kind: "description", assetId });
    if (s.description2?.trim()) out.push({ field: `sitelinks[${i}].description2`, value: s.description2, kind: "description", assetId });
  });
  add("callouts", "callout", input.callouts);
  add("structuredSnippets", "structured_snippet", input.structuredSnippets);
  if (input.businessName?.trim()) out.push({ field: "businessName", value: input.businessName, kind: "business_name" });
  for (const c of input.creatives ?? []) {
    if (c.overlayText?.trim()) out.push({ field: `creatives.${c.id}.overlayText`, value: c.overlayText, assetId: c.id, kind: "overlay" });
    if (c.transcript?.trim()) out.push({ field: `creatives.${c.id}.transcript`, value: c.transcript, assetId: c.id, kind: "transcript" });
  }
  for (const f of input.fields ?? []) if (f.value?.trim()) out.push({ ...f, kind: f.kind ?? "other" });
  return out;
}

/** Lowercase, fold accents/curly quotes, undo simple obfuscation ("fr€e", "l0an", "d3bt"). */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase();
}

/** Like normalize() but also undoes leetspeak, for prohibited-term matching. */
export function deobfuscate(text: string): string {
  return normalize(text)
    .replace(/(?<=[a-z])0|0(?=[a-z])/g, "o")
    .replace(/(?<=[a-z])3|3(?=[a-z])/g, "e")
    .replace(/(?<=[a-z])1|1(?=[a-z])/g, "i")
    .replace(/(?<=[a-z])\$|\$(?=[a-z])/g, "s")
    .replace(/(?<=[a-z])@|@(?=[a-z])/g, "a")
    .replace(/(?<=[a-z])\*|\*(?=[a-z])/g, "u");
}

/** Split into sentence-ish chunks (questions keep their "?"). */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** First match of any pattern in the field, as a trigger (excerpt trimmed to ~80 chars). */
export function matchField(f: TextField, patterns: RegExp[], useDeobfuscated = false): FindingTrigger | null {
  const hay = useDeobfuscated ? deobfuscate(f.value) : normalize(f.value);
  for (const re of patterns) {
    const m = re.exec(hay);
    if (m) return { field: f.field, assetId: f.assetId, excerpt: excerpt(f.value, m.index, m[0].length) };
  }
  return null;
}

/** All fields that match any pattern. */
export function matchFields(fields: TextField[], patterns: RegExp[], useDeobfuscated = false): FindingTrigger[] {
  const out: FindingTrigger[] = [];
  for (const f of fields) {
    const t = matchField(f, patterns, useDeobfuscated);
    if (t) out.push(t);
  }
  return out;
}

export function excerpt(original: string, index: number, length: number): string {
  // normalize() can change string length slightly (NFKD); clamp to be safe.
  const start = Math.max(0, Math.min(original.length, index) - 20);
  const end = Math.min(original.length, index + length + 20);
  const s = original.slice(start, end).trim();
  return (start > 0 ? "…" : "") + s + (end < original.length ? "…" : "");
}

/** Builds a word-boundary regex from a list of terms (terms are regex fragments). */
export function terms(list: string[], flags = ""): RegExp {
  return new RegExp(`(?<![a-z0-9])(?:${list.join("|")})(?![a-z0-9])`, flags);
}

export function joinedText(fields: TextField[]): string {
  return normalize(fields.map((f) => f.value).join(" \n "));
}

export function domainOf(url: string | undefined): string | null {
  if (!url) return null;
  const s = url.trim().toLowerCase();
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#:]+)/.exec(s);
  if (!m || !m[1]) return null;
  return m[1].replace(/^www\./, "");
}

/** Registrable domain approximation: last two labels (three for common 2-level TLDs like co.uk). */
export function rootDomain(host: string | null): string | null {
  if (!host) return null;
  const parts = host.split(".");
  if (parts.length <= 2) return host;
  const twoLevel = /^(co|com|org|net|gov|ac)\.[a-z]{2}$/.test(parts.slice(-2).join("."));
  return parts.slice(twoLevel ? -3 : -2).join(".");
}

export const VERTICAL_PATTERNS = {
  financial: /financ|loan|lend|credit|mortgage|bank|insur|invest|fintech|wealth|brokerage|debt|tax prep|refinanc/,
  health: /health|supplement|weight|wellness|pharma|clinic|dental|medical|telehealth|diet|fitness|nutrition|skin|cosmetic|med ?spa|aesthetic|glp/,
  weightLoss: /weight|diet|glp|slim|keto/,
  alcohol: /alcohol|beer|wine|spirit|brewer|distill|liquor|winery|cocktail|hard seltzer/,
  housing: /real estate|housing|apartment|property|realtor|rental|homes? for sale|home builder/,
  employment: /recruit|staffing|jobs?\b|hiring|career|employment/,
  gambling: /gambl|casino|betting|sportsbook|poker|lottery|igaming/,
  crypto: /crypto|bitcoin|blockchain|web3|defi|nft/,
  dating: /dating|matchmak/,
  cannabis: /cannabis|cbd|hemp|marijuana|dispensar/,
  political: /politic|campaign for|advocacy|election|pac\b/,
  firearms: /firearm|gun|ammo|tactical/,
};

export type VerticalFlag = keyof typeof VERTICAL_PATTERNS;

export function verticalFlags(vertical: string | undefined, description?: string): Set<VerticalFlag> {
  const v = normalize(`${vertical ?? ""}`.replace(/_/g, " "));
  const d = normalize(description ?? "");
  const out = new Set<VerticalFlag>();
  for (const [k, re] of Object.entries(VERTICAL_PATTERNS) as Array<[VerticalFlag, RegExp]>) {
    if (re.test(v)) out.add(k);
  }
  // Description only adds strong, unambiguous signals.
  if (/\b(personal loans?|mortgage|credit cards?|life insurance)\b/.test(d)) out.add("financial");
  if (/\b(weight loss|glp-1|semaglutide)\b/.test(d)) {
    out.add("health");
    out.add("weightLoss");
  }
  if (/\b(winery|brewery|distillery|craft beer|wine club)\b/.test(d)) out.add("alcohol");
  return out;
}

/** Countries where alcohol ads are prohibited or effectively banned (sim list; see docs/policy-and-chaos.md). */
export const ALCOHOL_PROHIBITED_COUNTRIES = ["NO", "SA", "AE", "KW", "QA", "IR", "PK", "AF", "LY", "BN", "MV", "IS", "LT"];
/** Legal drinking-age minimums used for Meta alcohol targeting. Default 18. */
export const ALCOHOL_MIN_AGE: Record<string, number> = { US: 21, JP: 20, KR: 19, CA: 19, TH: 20, IS: 20, LK: 21, IN: 25 };
/** EU + EEA member states (political ads not allowed on Meta/Google since Oct 2025). */
export const EU_COUNTRIES = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL",
  "PL", "PT", "RO", "SK", "SI", "ES", "SE",
];
/** Locations where Google requires Financial services verification. Mirrors the country selector on
 * https://support.google.com/adspolicy/answer/10770884 (verified 2026-11-30). The United States and
 * Canada are NOT on that list: US financial ads follow the US-specific rules instead (advertiser
 * verification, personal-loan disclosures, predatory-lending bans), modeled elsewhere. */
export const GOOGLE_FSV_COUNTRIES = [
  "AU", "AT", "BE", "BR", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IS", "IN", "ID", "IE", "IT",
  "LV", "LI", "LT", "LU", "MY", "MT", "NL", "NZ", "NO", "PL", "PT", "RO", "SG", "SK", "SI", "KR", "ES", "SE", "TW", "TH",
  "TR", "GB",
];

export const locationsOf = (input: AdReviewInput): string[] => {
  const l = input.targeting?.locations?.map((c) => c.toUpperCase()).filter(Boolean);
  return l && l.length ? l : ["US"];
};

/** Unique triggers (by field + excerpt). */
export function uniqTriggers(ts: FindingTrigger[]): FindingTrigger[] {
  const seen = new Set<string>();
  return ts.filter((t) => {
    const k = `${t.field}|${t.excerpt ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
