// OWNER: policy-chaos team. Meta Advertising Standards detectors (verified 2026-11, see catalog.ts sources).
import type { FindingTrigger, SpecialAdCategory } from "./types.ts";
import * as L from "./lexicon.ts";
import { ALCOHOL_MIN_AGE, ALCOHOL_PROHIBITED_COUNTRIES, EU_COUNTRIES, excerpt, normalize, sentences } from "./text.ts";
import { alcoholTriggers, anyMatch, detect, isAlcoholAd, hasTag, isValidUrl, landingTrigger, riskyPhraseFinding, tagTriggers, type RawFinding, type RuleCtx } from "./rules-common.ts";

type Rule = (ctx: RuleCtx) => RawFinding | RawFinding[] | null;

const personalAttributes: Rule = (ctx) => {
  const triggers: FindingTrigger[] = [];
  for (const f of ctx.fields) {
    if (f.kind === "business_name") continue;
    const text = normalize(f.value);
    let hit: { index: number; length: number } | null = null;
    const m = L.PERSONAL_ATTRIBUTE_PROXIMITY.exec(text) ?? L.PERSONAL_ATTRIBUTE_IDENTITY.exec(text) ?? L.MEET_OTHER.exec(text);
    if (m) hit = { index: m.index, length: m[0].length };
    if (!hit) {
      // "Struggling with debt?" style questions imply the attribute without saying "you".
      for (const s of sentences(text)) {
        if (s.endsWith("?") && L.ATTRIBUTE_QUESTION_OPENERS.test(s) && L.PERSONAL_ATTRIBUTE_TERMS.test(s)) {
          hit = { index: Math.max(0, text.indexOf(s)), length: s.length };
          break;
        }
      }
    }
    if (hit) triggers.push({ field: f.field, assetId: f.assetId, excerpt: excerpt(f.value, hit.index, hit.length) });
  }
  return triggers.length ? { policyId: "meta.personal_attributes", triggers } : null;
};

const healthWellness: Rule = (ctx) => {
  const out: RawFinding[] = [];
  const weightLoss = ctx.flags.has("weightLoss") || anyMatch(ctx, L.WEIGHT_LOSS_TERMS);
  const cosmetic = anyMatch(ctx, L.COSMETIC_TERMS);
  const healthy = weightLoss || cosmetic || ctx.flags.has("health");
  if ((weightLoss || cosmetic) && ctx.ageMin < 18) {
    out.push({
      policyId: "meta.health_wellness_age",
      triggers: [{ field: "targeting.ageMin", excerpt: `Age ${ctx.ageMin}-${ctx.ageMax}` }],
    });
  }
  const nsp = detect(ctx, "meta.health_wellness", [L.NEGATIVE_SELF_PERCEPTION], {
    detail: "Your ad contains language that may make people feel bad about their appearance.",
  });
  if (nsp) out.push(nsp);
  if (healthy) {
    const tf = ctx.fields.filter((f) => L.TIMEFRAME_RESULT.test(normalize(f.value)));
    if (tf.length && !L.RESULTS_QUALIFIER.test(ctx.text)) {
      const d = detect(ctx, "meta.health_wellness", [L.TIMEFRAME_RESULT], {
        fields: tf,
        detail: "Your ad promises a specific result within a set timeframe without a disclaimer or qualifier.",
      });
      if (d) out.push(d);
    }
    const wear = detect(ctx, "meta.health_wellness", [L.WEARABLE_ONLY], { detail: "Your ad claims results can be achieved without diet or exercise or just by wearing a product." });
    if (wear) out.push(wear);
    const clickbait = detect(ctx, "meta.health_wellness", [L.CLICKBAIT], { detail: "Your ad uses clickbait tactics in a health or weight loss context." });
    if (clickbait) out.push(clickbait);
  }
  if (hasTag(ctx, "pinching_fat", "body_zoom")) {
    out.push({
      policyId: "meta.health_wellness",
      triggers: tagTriggers(ctx, "pinching_fat", "body_zoom"),
      detail: "Images must not zoom in on a specific body area or show pinching of fat.",
    });
  }
  if (hasTag(ctx, "before_after") && weightLoss && !cosmetic && !L.TIME_TAKEN.test(ctx.text)) {
    out.push({
      policyId: "meta.health_wellness",
      triggers: tagTriggers(ctx, "before_after"),
      detail: "Before-and-after images for weight loss products must clearly indicate the time taken to achieve noticeable results.",
    });
  }
  const cure = detect(ctx, "meta.health_wellness", [L.CURE_CLAIMS], { detail: "Ads must not claim to cure incurable or terminal diseases." });
  if (cure) out.push(cure);
  const whitening = detect(ctx, "meta.health_wellness", [L.SKIN_WHITENING], { detail: "Ads must not promote skin whitening or bleaching products." });
  if (whitening) out.push(whitening);
  return out;
};

const deceptive: Rule = (ctx) => {
  const out: RawFinding[] = [];
  const scam = detect(ctx, "meta.scams", [L.SCAM_TERMS], { deobfuscate: true });
  if (scam) out.push(scam);
  const exaggerated = detect(ctx, "meta.prohibited_commercial_practices", [L.EXAGGERATED_CLAIMS], { deobfuscate: true });
  if (exaggerated) out.push(exaggerated);
  if (hasTag(ctx, "celebrity") && (ctx.flags.has("financial") || ctx.flags.has("health") || ctx.flags.has("crypto") || anyMatch(ctx, L.FINANCIAL_TERMS, L.WEIGHT_LOSS_TERMS, L.CRYPTO_TERMS))) {
    out.push({
      policyId: "meta.prohibited_commercial_practices",
      triggers: tagTriggers(ctx, "celebrity"),
      detail: "Using a public figure's likeness to promote financial or health offers is treated as celeb-bait.",
    });
  }
  const bait = detect(ctx, "meta.engagement_bait", [L.ENGAGEMENT_BAIT, L.CLICKBAIT]);
  // Health clickbait is already reported under Health and Wellness.
  if (bait && !(ctx.flags.has("health") && L.CLICKBAIT.test(ctx.text) && !L.ENGAGEMENT_BAIT.test(ctx.text))) out.push(bait);
  // Sensational: shocking imagery, or shock words used as clickbait.
  if (hasTag(ctx, "shocking") || (anyMatch(ctx, L.SHOCKING_WORDS) && anyMatch(ctx, L.CLICKBAIT))) {
    const sensational = detect(ctx, "meta.sensational", [L.SHOCKING_WORDS], { tags: ["shocking"] });
    if (sensational) out.push(sensational);
  }
  const violent = detect(ctx, "meta.violent_graphic", [], { tags: ["violent"] });
  if (violent) out.push(violent);
  const fake = detect(ctx, "meta.fake_functionality", [], { tags: ["fake_ui"] });
  if (fake) out.push(fake);
  const misinfo = detect(ctx, "meta.misinformation", [L.MISINFORMATION]);
  if (misinfo) out.push(misinfo);
  const vax = detect(ctx, "meta.vaccine_discouragement", [L.VACCINE_DISCOURAGEMENT]);
  if (vax) out.push(vax);
  return out;
};

const declared = (ctx: RuleCtx): Set<SpecialAdCategory> => {
  const s = new Set<SpecialAdCategory>();
  for (const c of ctx.input.specialAdCategories ?? []) s.add(c === "CREDIT" ? "FINANCIAL_PRODUCTS_SERVICES" : c);
  s.delete("NONE");
  return s;
};

const CATEGORY_LABEL: Record<string, string> = {
  FINANCIAL_PRODUCTS_SERVICES: "Financial products and services",
  EMPLOYMENT: "Employment",
  HOUSING: "Housing",
  ISSUES_ELECTIONS_POLITICS: "Social issues, elections or politics",
};

const specialAdCategories: Rule = (ctx) => {
  const out: RawFinding[] = [];
  const dec = declared(ctx);
  const detected: Array<{ cat: SpecialAdCategory; triggers: FindingTrigger[] }> = [];
  const check = (cat: SpecialAdCategory, re: RegExp, flag?: boolean) => {
    const d = detect(ctx, "x", [re]);
    if (d) detected.push({ cat, triggers: d.triggers });
    else if (flag) detected.push({ cat, triggers: [{ field: "brand.vertical", excerpt: ctx.input.brand?.vertical ?? "" }] });
  };
  check("FINANCIAL_PRODUCTS_SERVICES", L.FINANCIAL_TERMS, ctx.flags.has("financial"));
  check("EMPLOYMENT", L.EMPLOYMENT_TERMS, ctx.flags.has("employment"));
  check("HOUSING", L.HOUSING_TERMS, ctx.flags.has("housing"));
  for (const c of ctx.input.brand?.policy?.metaSpecialAdCategories ?? []) {
    if (c !== "NONE" && !detected.some((d) => d.cat === c))
      detected.push({ cat: c, triggers: [{ field: "brand.policy", excerpt: `${ctx.input.brand?.name ?? "This business"} advertises in a Special Ad Category` }] });
  }
  const economic = detected.filter((d) => d.cat !== "ISSUES_ELECTIONS_POLITICS");
  if (economic.length && !economic.some((d) => dec.has(d.cat))) {
    const first = economic[0]!;
    out.push({
      policyId: "meta.special_ad_category",
      triggers: first.triggers,
      detail: `This ad appears to be about ${CATEGORY_LABEL[first.cat]?.toLowerCase()}. Declare the "${CATEGORY_LABEL[first.cat]}" Special Ad Category.`,
    });
  }
  // Social issues, elections or politics.
  const pol = detect(ctx, "meta.social_issues", [L.SOCIAL_ISSUE_TERMS]) ?? (ctx.flags.has("political") ? { policyId: "meta.social_issues", triggers: [{ field: "brand.vertical", excerpt: ctx.input.brand?.vertical ?? "" }] } : null);
  const brandPol = ctx.input.brand?.policy?.metaSpecialAdCategories?.includes("ISSUES_ELECTIONS_POLITICS");
  if (pol || brandPol || dec.has("ISSUES_ELECTIONS_POLITICS")) {
    const triggers = pol?.triggers ?? [{ field: "specialAdCategories", excerpt: "ISSUES_ELECTIONS_POLITICS" }];
    const eu = ctx.locations.filter((l) => EU_COUNTRIES.includes(l));
    if (eu.length) {
      out.push({
        policyId: "meta.social_issues",
        triggers,
        detail: `Ads about social issues, elections or politics can't run in the European Union (${eu.join(", ")}).`,
      });
    } else if (!dec.has("ISSUES_ELECTIONS_POLITICS")) {
      out.push({ policyId: "meta.social_issues", triggers, detail: 'Declare the "Social issues, elections or politics" Special Ad Category.' });
    } else if (!ctx.input.verification?.political) {
      out.push({ policyId: "meta.social_issues", triggers, detail: "Your ad account isn't authorized to run ads about social issues, elections or politics." });
    }
  }
  if (dec.size) {
    const t = ctx.input.targeting;
    const restricted = (t?.ageMin ?? 18) > 18 || (t?.ageMax ?? 65) < 65 || (t?.genders?.length && !t.genders.includes("all") && t.genders.length < 2);
    if (restricted) out.push({ policyId: "meta.special_ad_targeting", triggers: [{ field: "targeting", excerpt: `Age ${t?.ageMin ?? 18}-${t?.ageMax ?? 65}${t?.genders ? `, ${t.genders.join("/")}` : ""}` }] });
  }
  return out;
};

const landingPage: Rule = (ctx) => {
  const lp = ctx.input.landingPage;
  if (!lp) return null;
  const status = lp.status ?? "ok";
  if (!isValidUrl(lp.finalUrl)) return { policyId: "meta.landing_page", triggers: [landingTrigger(ctx, "invalid URL")], detail: "The website URL isn't valid." };
  switch (status) {
    case "not_found":
      return { policyId: "meta.landing_page", triggers: [landingTrigger(ctx, `HTTP ${lp.httpStatus ?? 404}`)], detail: "The landing page returned a \"page not found\" error." };
    case "server_error":
    case "timeout":
    case "dns_error":
      return { policyId: "meta.landing_page", triggers: [landingTrigger(ctx, status === "server_error" ? `HTTP ${lp.httpStatus ?? 500}` : status.replace("_", " "))], detail: "The landing page didn't load when we reviewed your ad." };
    case "under_construction":
      return { policyId: "meta.landing_page", triggers: [landingTrigger(ctx, "under construction")], detail: "The landing page is under construction or has no content." };
    case "geo_blocked":
      return { policyId: "meta.landing_page", triggers: [landingTrigger(ctx, "not accessible")], detail: "The landing page isn't accessible in the locations you're targeting." };
    case "popups_block_exit":
      return { policyId: "meta.landing_page", triggers: [landingTrigger(ctx, "blocks navigation")], detail: "The landing page prevents people from navigating away." };
    case "redirect_offdomain":
      return lp.mismatch ? { policyId: "meta.landing_page", triggers: [landingTrigger(ctx, "redirects")], detail: "The landing page redirects to unrelated content." } : null;
    case "malware":
    case "cloaking":
      return { policyId: "meta.circumventing_systems", triggers: [landingTrigger(ctx, status)], detail: status === "malware" ? "The destination hosts malicious software." : "The destination shows different content to reviewers than to people." };
    case "login_wall": // Meta allows sign-in / subscription landing pages.
    case "ok":
      break;
  }
  if (lp.mismatch) return { policyId: "meta.landing_page", triggers: [landingTrigger(ctx, "doesn't match the ad")], detail: "The landing page doesn't reflect the product or service in your ad." };
  return null;
};

const adult: Rule = (ctx) => {
  const out: RawFinding[] = [];
  const nudity = detect(ctx, "meta.adult_nudity", [L.ADULT_EXPLICIT], { tags: ["nudity", "suggestive"], deobfuscate: true });
  if (nudity) out.push(nudity);
  const sol = detect(ctx, "meta.adult_solicitation", [L.ADULT_SOLICITATION], { deobfuscate: true });
  if (sol) out.push(sol);
  return out;
};

const alcohol: Rule = (ctx) => {
  if (!isAlcoholAd(ctx)) return null;
  const out: RawFinding[] = [];
  const required = Math.max(18, ...ctx.locations.map((l) => ALCOHOL_MIN_AGE[l] ?? 18));
  const textTrig = alcoholTriggers(ctx);
  if (ctx.ageMin < required) {
    const strict = ctx.locations.filter((l) => (ALCOHOL_MIN_AGE[l] ?? 18) > ctx.ageMin);
    out.push({
      policyId: "meta.alcohol",
      triggers: [{ field: "targeting.ageMin", excerpt: `Age ${ctx.ageMin}+` }, ...textTrig.slice(0, 1)],
      detail: `The minimum age for alcohol ads in ${strict.join(", ") || "your targeted countries"} is ${required}.`,
    });
  }
  const banned = ctx.locations.filter((l) => ALCOHOL_PROHIBITED_COUNTRIES.includes(l));
  if (banned.length) out.push({ policyId: "meta.alcohol_country", triggers: textTrig.slice(0, 1), limitedIn: banned });
  return out;
};

const restrictedGoods: Rule = (ctx) => {
  const v = ctx.input.verification ?? {};
  const out: RawFinding[] = [];
  const push = (r: RawFinding | null) => r && out.push(r);
  push(detect(ctx, "meta.profanity", [L.PROFANITY]));
  push(detect(ctx, "meta.drugs", [L.RECREATIONAL_DRUGS], { tags: ["drugs"], deobfuscate: true }));
  if (!v.healthcare) push(detect(ctx, "meta.drugs", [L.PRESCRIPTION_TERMS], { detail: "Ads for prescription drugs require prior written permission from Meta." }));
  push(detect(ctx, "meta.drugs", [L.NO_PRESCRIPTION], { detail: "Ads must not offer prescription drugs without a prescription." }));
  push(detect(ctx, "meta.weapons", [L.WEAPONS_TERMS], { tags: ["weapon"] }));
  push(detect(ctx, "meta.tobacco", [L.TOBACCO_TERMS], { tags: ["tobacco"] }));
  if (!v.gambling || ctx.ageMin < 18) push(detect(ctx, "meta.gambling", [L.GAMBLING_TERMS], { detail: !v.gambling ? "Your account doesn't have permission to run online gambling ads." : "Online gambling ads must target people 18 or older." }) ?? (ctx.flags.has("gambling") && !v.gambling ? { policyId: "meta.gambling", triggers: [{ field: "brand.vertical", excerpt: ctx.input.brand?.vertical ?? "" }] } : null));
  if (!v.crypto) push(detect(ctx, "meta.crypto", [L.CRYPTO_TERMS]));
  push(detect(ctx, "meta.prohibited_financial", [L.PROHIBITED_FINANCIAL]));
  push(detect(ctx, "meta.financial_services", [L.FINANCIAL_CLAIMS]));
  const dating = detect(ctx, "meta.dating", [L.DATING_TERMS]) ?? (ctx.flags.has("dating") ? { policyId: "meta.dating", triggers: [{ field: "brand.vertical", excerpt: ctx.input.brand?.vertical ?? "" }] } : null);
  if (dating && (!v.dating || ctx.ageMin < 18)) out.push(dating);
  return out;
};

const advisories: Rule = (ctx) => {
  const out: RawFinding[] = [];
  if (hasTag(ctx, "text_heavy")) out.push({ policyId: "meta.image_text", triggers: tagTriggers(ctx, "text_heavy") });
  const risky = riskyPhraseFinding(ctx, "meta.brand_risk_phrase");
  if (risky) out.push(risky);
  return out;
};

export const META_RULES: Rule[] = [personalAttributes, healthWellness, deceptive, specialAdCategories, landingPage, adult, alcohol, restrictedGoods, advisories];

export function runMetaRules(ctx: RuleCtx): RawFinding[] {
  const out: RawFinding[] = [];
  for (const rule of META_RULES) {
    const r = rule(ctx);
    if (!r) continue;
    if (Array.isArray(r)) out.push(...r);
    else out.push(r);
  }
  return out;
}
