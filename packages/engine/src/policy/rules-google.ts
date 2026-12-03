// OWNER: policy-chaos team. Google Ads policy detectors (verified 2026-11, see catalog.ts sources).
import type { FindingTrigger, TextField } from "./types.ts";
import * as L from "./lexicon.ts";
import { ALCOHOL_PROHIBITED_COUNTRIES, EU_COUNTRIES, GOOGLE_FSV_COUNTRIES, domainOf, excerpt, joinedText, normalize, rootDomain } from "./text.ts";
import { alcoholTriggers, detect, isAlcoholAd, isValidUrl, landingTrigger, riskyPhraseFinding, tagTriggers, type RawFinding, type RuleCtx } from "./rules-common.ts";

type Rule = (ctx: RuleCtx) => RawFinding | RawFinding[] | null;

const trig = (f: TextField, index: number, length: number): FindingTrigger => ({
  field: f.field,
  assetId: f.assetId,
  excerpt: excerpt(f.value, index, length),
});

// ----------------------------------------------------------- Editorial

const EMOJI = /\p{Extended_Pictographic}/u;
const DECORATIVE = /[★☆✓✔✗✘→←↑↓►▶◄◀•●◆◇■□▪♥❤✨⚡☛☞➜➤✅❌]|>{2,}|<{2,}|\${2,}|(?:^|\s)@(?:\s|$)|#[a-z]{2,}|~{1,}|\^/iu;
// Control characters, zero-width characters (U+200B-U+200D, U+2060, U+FEFF) and markup characters.
// eslint-disable-next-line no-control-regex
const UNSUPPORTED = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200d\u2060\ufeff<>{}\\[\]]/;
/** Valid Google Ads customizer syntax ({KeyWord:default}, {LOCATION(City):default}, {COUNTDOWN(...)},
 * {CUSTOMIZER.name:default}): its braces are not "unsupported characters". Stray or malformed braces still are.
 * https://support.google.com/google-ads/answer/6371157 (ad customizers), verified 2026-11. */
export const CUSTOMIZER_SYNTAX = /\{(?:KeyWord|Keyword|keyword|KEYWord|KEYWORD):[^{}]*\}|\{LOCATION\((?:City|State|Country)\)(?::[^{}]*)?\}|\{(?:GLOBAL_)?COUNTDOWN\([^{}]*\)\}|\{CUSTOMIZER\.[A-Za-z0-9_ ]+(?::[^{}]*)?\}/g;
const HAS_CUSTOMIZER = new RegExp(CUSTOMIZER_SYNTAX.source);
/**
 * Text as Google's reviewers read it: each valid customizer token replaced by the text it shows by default
 * ({KeyWord:Rain Jackets} -> "Rain Jackets", {LOCATION(City):Your Area} -> "Your Area", {COUNTDOWN(...)} -> "5 days").
 * Google reviews the default text, so "{KeyWord:FREE!!!}" is still an editorial issue, while the braces of a well-formed
 * token are not. Stray or malformed braces are left in place and stay "unsupported characters".
 */
export function renderCustomizers(v: string): string {
  return v.replace(CUSTOMIZER_SYNTAX, (m) => {
    if (/^\{(?:GLOBAL_)?COUNTDOWN\(/.test(m)) return "5 days";
    const colon = m.indexOf(":", m.startsWith("{LOCATION(") ? m.indexOf(")") : 0);
    const def = colon >= 0 ? m.slice(colon + 1, -1) : "";
    if (m.startsWith("{LOCATION(")) return def || "Your City";
    return def;
  });
}
const REPEATED_PUNCT = /([!?,;:])\1+|[!?][!?]+|\.{4,}/;
const LEADING_PUNCT = /^\s*[!?.,;:]/;
const DOUBLE_SPACE = / {2,}/;
const SPACED_LETTERS = /(?:^|\s)(?:[A-Za-z] ){3,}[A-Za-z](?:\s|$)/;
const MISSING_SPACE = /[a-z][.!?,][A-Z][a-z]/;
const SPACE_BEFORE_PUNCT = /\s[!?,;:](?:\s|$)/;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b|\b1-8(?:00|33|44|55|66|77|88)-[A-Z0-9]{3}-?[A-Z0-9]{4}\b/i;

function capitalizationIssue(value: string, brandNames: string[]): { index: number; length: number } | null {
  const brandTokens = new Set(brandNames.flatMap((b) => b.split(/\s+/)).map((t) => t.toUpperCase()));
  const re = /[A-Za-z][A-Za-z'&]*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    const w = m[0];
    const letters = w.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 3 && letters === letters.toUpperCase()) {
      if (!L.ALLOWED_ACRONYMS.has(letters) && !brandTokens.has(w.toUpperCase()) && !/^[IVXLCDM]+$/.test(letters)) return { index: m.index, length: w.length };
    }
    // Gimmicky mixed case ("FLoWeRs", "sAlE"): two or more lower->upper switches.
    let switches = 0;
    for (let i = 1; i < w.length; i++) if (/[a-z]/.test(w[i - 1]!) && /[A-Z]/.test(w[i]!)) switches++;
    if (switches >= 2 && !brandTokens.has(w.toUpperCase())) return { index: m.index, length: w.length };
    if (/^[a-z]+[A-Z]+$/.test(w) && w.length > 3 && !brandTokens.has(w.toUpperCase()) && !/^(?:i|e|my|go)[A-Z]/.test(w)) return { index: m.index, length: w.length };
  }
  return null;
}

const editorial: Rule = (ctx) => {
  const out = new Map<string, FindingTrigger[]>();
  const add = (id: string, t: FindingTrigger) => out.set(id, [...(out.get(id) ?? []), t]);
  const seen = new Map<string, TextField>();
  for (const f of ctx.fields) {
    if (f.kind === "transcript") continue;
    const v = f.value;
    const textual = f.kind !== "path";
    if (textual && f.kind !== "overlay") {
      const cap = capitalizationIssue(v, ctx.brandNames);
      if (cap) add("google.editorial.capitalization", trig(f, cap.index, cap.length));
    }
    let m: RegExpExecArray | null;
    if ((m = REPEATED_PUNCT.exec(v))) add("google.editorial.punctuation", trig(f, m.index, m[0].length));
    else if ((f.kind === "headline" || f.kind === "long_headline" || f.kind === "sitelink_text" || f.kind === "callout" || f.kind === "business_name") && (m = /!/.exec(v)))
      add("google.editorial.punctuation", trig(f, m.index, 1));
    else if (f.kind === "description" && (v.match(/!/g)?.length ?? 0) > 1) add("google.editorial.punctuation", trig(f, v.lastIndexOf("!"), 1));
    else if ((m = LEADING_PUNCT.exec(v))) add("google.editorial.punctuation", trig(f, m.index, m[0].length));
    if ((m = EMOJI.exec(v) ?? DECORATIVE.exec(v))) add("google.editorial.symbols", trig(f, m.index, m[0].length));
    if ((m = UNSUPPORTED.exec(v))) add("google.editorial.unsupported_characters", trig(f, m.index, m[0].length));
    if ((m = DOUBLE_SPACE.exec(v) ?? SPACED_LETTERS.exec(v) ?? MISSING_SPACE.exec(v) ?? SPACE_BEFORE_PUNCT.exec(v))) add("google.editorial.spacing", trig(f, m.index, m[0].length));
    if (textual && (m = PHONE.exec(v))) add("google.editorial.phone_number", trig(f, m.index, m[0].length));
    const n = normalize(v);
    if (textual && (m = L.CLICK_HERE.exec(n) ?? L.NONSTANDARD_SPELLING.exec(n))) {
      add(f.kind === "sitelink_text" ? "google.editorial.misuse_of_features" : "google.editorial.style_spelling", trig(f, m.index, m[0].length));
    }
    // Repetition inside one asset: the same word 3+ times, or twice in a row ("Buy buy").
    const words = n.match(/[a-z0-9']{3,}/g) ?? [];
    const counts = new Map<string, number>();
    for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
    const tripled = [...counts.entries()].find(([w, c]) => c >= 3 && !["and", "the", "for", "with", "your", "you", "our", "are", "all", "get"].includes(w));
    const doubled = /\b([a-z]{3,})[\s,!.-]+\1\b/.exec(n);
    if (tripled || doubled) {
      const word = tripled?.[0] ?? doubled![1]!;
      const idx = n.indexOf(word);
      add("google.editorial.repetition", trig(f, idx, word.length));
    }
    // Repetition across assets of the same kind (duplicate headlines/descriptions).
    if (f.kind === "headline" || f.kind === "description" || f.kind === "callout" || f.kind === "sitelink_text") {
      const key = `${f.kind}|${n.replace(/[^a-z0-9]/g, "")}`;
      const prev = seen.get(key);
      if (prev) add("google.editorial.repetition", { field: f.field, assetId: f.assetId, excerpt: `Same text as ${prev.field}: "${v}"` });
      else seen.set(key, f);
    }
    if (f.kind === "business_name" && (m = L.BUSINESS_NAME_PROMO.exec(n))) add("google.editorial.business_name", trig(f, m.index, m[0].length));
  }
  const img = tagTriggers(ctx, "low_quality", "flashing");
  if (img.length) out.set("google.editorial.image_quality", img);
  return [...out.entries()].map(([policyId, triggers]) => ({ policyId, triggers }));
};

// ----------------------------------------------------------- Destination

const destination: Rule = (ctx) => {
  const lp = ctx.input.landingPage;
  if (!lp) return null;
  const out: RawFinding[] = [];
  if (!isValidUrl(lp.finalUrl)) return { policyId: "google.destination.unacceptable_url", triggers: [landingTrigger(ctx, "invalid URL")] };
  const status = lp.status ?? "ok";
  switch (status) {
    case "not_found":
      out.push({ policyId: "google.destination.not_working", triggers: [landingTrigger(ctx, `HTTP ${lp.httpStatus ?? 404}`)], detail: "Your final URL returned HTTP 404 (Not found) to AdsBot." });
      break;
    case "server_error":
      out.push({ policyId: "google.destination.not_working", triggers: [landingTrigger(ctx, `HTTP ${lp.httpStatus ?? 500}`)], detail: `Your final URL returned HTTP ${lp.httpStatus ?? 500} (Server error).` });
      break;
    case "timeout":
    case "dns_error":
      out.push({ policyId: "google.destination.not_working", triggers: [landingTrigger(ctx, status === "timeout" ? "timed out" : "DNS error")], detail: status === "timeout" ? "Your final URL timed out." : "Your domain couldn't be resolved (DNS error)." });
      break;
    case "redirect_offdomain":
      out.push({ policyId: "google.destination.mismatch", triggers: [landingTrigger(ctx, "redirects to another domain")] });
      break;
    case "geo_blocked":
      out.push({ policyId: "google.destination.not_accessible", triggers: [landingTrigger(ctx, "blocked in targeted location")], limitedIn: ctx.locations });
      break;
    case "under_construction":
      out.push({ policyId: "google.destination.insufficient_content", triggers: [landingTrigger(ctx, "under construction")] });
      break;
    case "popups_block_exit":
    case "login_wall":
      out.push({ policyId: "google.destination.experience", triggers: [landingTrigger(ctx, status === "login_wall" ? "requires sign-in" : "blocks navigation")] });
      break;
    case "malware":
      out.push({ policyId: "google.abusing_network.malware", triggers: [landingTrigger(ctx, "malware detected")] });
      break;
    case "cloaking":
      out.push({ policyId: "google.abusing_network.circumventing", triggers: [landingTrigger(ctx, "cloaking")] });
      break;
    case "ok":
      break;
  }
  const finalRoot = rootDomain(domainOf(lp.finalUrl));
  const displayRoot = rootDomain(domainOf(lp.displayUrl));
  if (displayRoot && finalRoot && displayRoot !== finalRoot && status !== "redirect_offdomain") {
    out.push({ policyId: "google.destination.mismatch", triggers: [{ field: "landingPage.displayUrl", excerpt: `${lp.displayUrl} vs ${lp.finalUrl}` }] });
  } else if (lp.mismatch && !out.length) {
    out.push({ policyId: "google.destination.mismatch", triggers: [landingTrigger(ctx, "content doesn't match the ad")], detail: "The landing page content doesn't match what the ad promotes." });
  }
  return out;
};

// ----------------------------------------------------------- Restricted / prohibited

const trademarks: Rule = (ctx) => {
  const authorized = new Set((ctx.input.verification?.trademarks ?? []).map((t) => normalize(t)));
  const own = ctx.brandNames.join(" ");
  const names = [...L.KNOWN_TRADEMARKS, ...(ctx.input.brand?.competitors ?? []).map((c) => normalize(c.name))].filter(
    (t) => t.length >= 3 && !authorized.has(t) && !own.includes(t),
  );
  const triggers: FindingTrigger[] = [];
  for (const f of ctx.fields) {
    if (f.kind === "business_name" || f.kind === "path") continue;
    const n = normalize(f.value);
    for (const t of names) {
      const re = new RegExp(`(?<![a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`);
      const m = re.exec(n);
      if (!m) continue;
      if (L.AMBIGUOUS_TRADEMARKS.has(t) && !/^[A-Z]/.test(f.value.slice(m.index, m.index + 1))) continue;
      triggers.push(trig(f, m.index, m[0].length));
      break;
    }
  }
  return triggers.length ? { policyId: "google.trademarks", triggers, limitedIn: ["Locations where the trademark owner has restricted use"] } : null;
};

const healthcare: Rule = (ctx) => {
  const v = ctx.input.verification ?? {};
  const out: RawFinding[] = [];
  const push = (r: RawFinding | null) => r && out.push(r);
  push(detect(ctx, "google.healthcare.unapproved_substances", [L.UNAPPROVED_SUBSTANCES]));
  if (!v.healthcare) push(detect(ctx, "google.healthcare.prescription_drugs", [L.PRESCRIPTION_TERMS], { detail: "Your account isn't certified to advertise prescription drugs or online pharmacy services." }));
  push(detect(ctx, "google.healthcare.prescription_drugs", [L.NO_PRESCRIPTION], { detail: "Offering prescription drugs without a prescription isn't allowed, even for certified advertisers." }));
  if ((ctx.input.targeting?.interests?.length ?? 0) > 0) push(detect(ctx, "google.healthcare.personalized", [L.SENSITIVE_HEALTH], { limitedIn: ["Personalized ads (audience segments, remarketing)"] }));
  return out;
};

const financial: Rule = (ctx) => {
  const v = ctx.input.verification ?? {};
  const out: RawFinding[] = [];
  // brand.policy.requiresVerification alone isn't financial: home services (plumbers, cleaners) need
  // advertiser verification, which is account-level (handled by Google delivery), not FSV.
  const financialBrand = !!ctx.input.brand?.policy?.requiresVerification && (ctx.input.brand?.policy?.googlePolicies ?? []).some((p) => /financial/i.test(p));
  const fin = detect(ctx, "google.financial.verification", [L.FINANCIAL_TERMS]) ?? (ctx.flags.has("financial") || financialBrand ? { policyId: "google.financial.verification", triggers: [{ field: "brand.vertical", excerpt: ctx.input.brand?.vertical ?? "financial services" }] } : null);
  if (fin && !v.financialServices) {
    const need = ctx.locations.filter((l) => GOOGLE_FSV_COUNTRIES.includes(l));
    if (need.length === ctx.locations.length) out.push({ ...fin, detail: `Financial Services Verification is required in ${need.join(", ")}.` });
    else if (need.length) out.push({ ...fin, severity: "limited", limitedIn: need, detail: `Your ad can't show in ${need.join(", ")} until you complete Financial Services Verification.` });
  }
  const personalLoan = /personal loans?|installment loans?/.test(ctx.text);
  const content = ctx.input.landingPage?.content;
  if (personalLoan && content !== undefined && !/\bapr\b|annual percentage rate/i.test(content)) {
    out.push({ policyId: "google.financial.disclosure", triggers: [landingTrigger(ctx, "no APR disclosure")] });
  }
  if (ctx.locations.includes("US")) {
    const p = detect(ctx, "google.financial.predatory", [/payday loans?|paycheck advances?|cash advance loans?|loans? due in (?:[1-5]?\d|60) days/]);
    if (p) out.push(p);
  }
  if (!v.crypto) {
    const c = detect(ctx, "google.crypto", [L.CRYPTO_TERMS]) ?? (ctx.flags.has("crypto") ? { policyId: "google.crypto", triggers: [{ field: "brand.vertical", excerpt: ctx.input.brand?.vertical ?? "" }] } : null);
    if (c) out.push(c);
  }
  if (!v.gambling) {
    const gmb = detect(ctx, "google.gambling", [L.GAMBLING_TERMS]) ?? (ctx.flags.has("gambling") ? { policyId: "google.gambling", triggers: [{ field: "brand.vertical", excerpt: ctx.input.brand?.vertical ?? "" }] } : null);
    if (gmb) out.push(gmb);
  }
  return out;
};

const restricted: Rule = (ctx) => {
  const v = ctx.input.verification ?? {};
  const out: RawFinding[] = [];
  const push = (r: RawFinding | null) => r && out.push(r);
  // Alcohol: always "limited" (not shown to minors or in countries that ban it).
  if (isAlcoholAd(ctx)) {
    const banned = ctx.locations.filter((l) => ALCOHOL_PROHIBITED_COUNTRIES.includes(l));
    const triggers = alcoholTriggers(ctx);
    out.push({
      policyId: "google.alcohol",
      triggers: triggers.length ? triggers.slice(0, 2) : [{ field: "brand.vertical", excerpt: ctx.input.brand?.vertical ?? "alcohol" }],
      limitedIn: ["Users under the legal drinking age", ...banned],
      severity: banned.length && banned.length === ctx.locations.length ? "disapproved" : "limited",
    });
  }
  const explicit = detect(ctx, "google.sexual_content", [L.ADULT_EXPLICIT, L.ADULT_SOLICITATION], { tags: ["nudity"], deobfuscate: true, severity: "disapproved", detail: "Sexually explicit content isn't allowed." });
  if (explicit) out.push(explicit);
  else push(detect(ctx, "google.sexual_content", [L.SUGGESTIVE], { tags: ["suggestive"], limitedIn: ["Some locations, age groups and placements"] }));
  const pol = detect(ctx, "google.political", [L.POLITICAL_ELECTION_TERMS]) ?? (ctx.flags.has("political") ? { policyId: "google.political", triggers: [{ field: "brand.vertical", excerpt: ctx.input.brand?.vertical ?? "" }] } : null);
  if (pol) {
    const eu = ctx.locations.filter((l) => EU_COUNTRIES.includes(l));
    if (eu.length) out.push({ ...pol, detail: `Google doesn't serve political ads in the European Union (${eu.join(", ")}).` });
    else if (!v.political) out.push({ ...pol, detail: "Your account hasn't completed election ads verification." });
  }
  push(detect(ctx, "google.dating", [L.DATING_TERMS], { limitedIn: ["Users under 18", "Some placements"] }));
  push(detect(ctx, "google.dangerous_products", [L.RECREATIONAL_DRUGS, L.WEAPONS_TERMS, L.TOBACCO_TERMS], { tags: ["weapon", "drugs", "tobacco"], deobfuscate: true }));
  push(detect(ctx, "google.dishonest_behavior", [L.DISHONEST_BEHAVIOR, L.PROHIBITED_FINANCIAL]));
  push(detect(ctx, "google.counterfeit", [L.COUNTERFEIT], { deobfuscate: true }));
  push(detect(ctx, "google.misrepresentation.government_documents", [L.GOVERNMENT_DOCS]));
  push(detect(ctx, "google.inappropriate_content", [L.PROFANITY], { tags: ["shocking", "violent"] }));
  return out;
};

const misrepresentation: Rule = (ctx) => {
  const out: RawFinding[] = [];
  const push = (r: RawFinding | null) => r && out.push(r);
  push(detect(ctx, "google.misrepresentation.unacceptable_business", [L.SCAM_TERMS], { deobfuscate: true }));
  const unreliable = detect(ctx, "google.misrepresentation.unreliable_claims", [L.EXAGGERATED_CLAIMS, L.CURE_CLAIMS, L.WEARABLE_ONLY], { deobfuscate: true });
  const timeframe = !L.RESULTS_QUALIFIER.test(ctx.text) ? detect(ctx, "google.misrepresentation.unreliable_claims", [L.TIMEFRAME_RESULT]) : null;
  if (unreliable || timeframe) out.push({ policyId: "google.misrepresentation.unreliable_claims", triggers: [...(unreliable?.triggers ?? []), ...(timeframe?.triggers ?? [])] });
  push(detect(ctx, "google.misrepresentation.clickbait", [L.CLICKBAIT]));
  push(detect(ctx, "google.misrepresentation.misleading_design", [], { tags: ["fake_ui"] }));
  const content = ctx.input.landingPage?.content;
  if (content && L.RECURRING_CHARGE.test(normalize(content))) push(detect(ctx, "google.misrepresentation.dishonest_pricing", [L.FREE_CLAIMS]));
  if (!unreliable) push(detect(ctx, "google.superlatives", [L.SUPERLATIVES]));
  push(riskyPhraseFinding(ctx, "google.brand_risk_phrase"));
  return out;
};

export const GOOGLE_RULES: Rule[] = [editorial, destination, trademarks, healthcare, financial, restricted, misrepresentation];

/** Rule context with ad customizer tokens rendered to their default text in every reviewed text field. */
function withRenderedCustomizers(ctx: RuleCtx): RuleCtx {
  if (!ctx.fields.some((f) => f.kind !== "transcript" && HAS_CUSTOMIZER.test(f.value))) return ctx;
  const fields = ctx.fields.map((f) => (f.kind === "transcript" ? f : { ...f, value: renderCustomizers(f.value) }));
  return { ...ctx, fields, text: joinedText(fields) };
}

export function runGoogleRules(input: RuleCtx): RawFinding[] {
  const ctx = withRenderedCustomizers(input);
  const out: RawFinding[] = [];
  for (const rule of GOOGLE_RULES) {
    const r = rule(ctx);
    if (!r) continue;
    if (Array.isArray(r)) out.push(...r);
    else out.push(r);
  }
  return out;
}
