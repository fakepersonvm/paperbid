// OWNER: market team. Fill in every missing profile of a partial brand (brand.add / BYO) from
// vertical defaults, so delivery code can always rely on a FullBrand.

import { hash } from "../core/rng.ts";
import { VERTICALS, normalizeVertical, roundVolume } from "./benchmarks.ts";
import { deepMerge } from "./brand-schema.ts";
import { buildMetaProfile, image } from "./build.ts";
import { FICTIONAL_BRANDS } from "./brands/index.ts";
import { VERTICAL_ECONOMICS, VERTICAL_POLICY, funnelFor } from "./defaults.ts";
import { generateVariants, normalizeKeyword } from "./keywords.ts";
import type { Brand, Competitor, CreativeLibrary, FullBrand, KeywordData, KeywordIntent, VerticalId } from "./types.ts";

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

const PALETTES = [
  { primary: "#24476B", secondary: "#F4F1EA", accent: "#E4572E" },
  { primary: "#2D6A4F", secondary: "#F1FAEE", accent: "#F4A261" },
  { primary: "#5A189A", secondary: "#F8F4FF", accent: "#FFB703" },
  { primary: "#9B2226", secondary: "#FFF8F0", accent: "#0A9396" },
  { primary: "#1D3557", secondary: "#F1FAEE", accent: "#E63946" },
];

/** Place words in fictional templates that must not leak into a different business's keywords. */
const TEMPLATE_PLACES = ["the woodlands", "woodlands", "conroe", "tomball", "magnolia", "kingwood", "houston", "austin", "south congress", "78704", "phoenix", "arizona", "scottsdale", "mesa", "chandler", "charlotte", "south end", "ballantyne", "matthews", "huntersville"];

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "brand";
}

export function inferIntent(text: string): KeywordIntent {
  if (/\b(near me|nearby|open now|in my area)\b/.test(text)) return "local";
  if (/^(how|what|why|when|who|is|are|can|does)\b|\b(meaning|definition|ideas|examples|guide|tips)\b/.test(text)) return "informational";
  if (/\b(buy|order|price|prices|cost|deal|deals|sale|discount|coupon|quote|hire|book|subscription|delivery)\b/.test(text)) return "transactional";
  if (/\b(best|top|vs|review|reviews|compare|comparison|alternative)\b/.test(text)) return "commercial";
  return "commercial";
}

/** Fill derived fields of a keyword (BYO keywords from DataForSEO only carry volume/bids/competition). */
export function completeKeyword(
  k: Partial<KeywordData> & { text: string },
  brand: { name: string; vertical: VerticalId; local: boolean; wasteThemes: { modifier: string; reason: string; relevance: number }[]; phraseSuffixes: string[] },
): KeywordData {
  const v = VERTICALS[brand.vertical];
  const text = normalizeKeyword(k.text);
  const intent = k.intent ?? inferIntent(text);
  const ci = k.competitionIndex ?? (k.competition === "HIGH" ? 80 : k.competition === "MEDIUM" ? 50 : k.competition === "LOW" ? 18 : 40);
  const high = k.highTopBid ?? r2(v.google.cpc * 1.6);
  const low = k.lowTopBid ?? r2(high * 0.3);
  const branded = k.branded ?? normalizeKeyword(brand.name).split(" ").every((t) => text.includes(t));
  const lp = k.lpRelevance ?? (branded ? 0.97 : intent === "informational" ? 0.35 : 0.8);
  const ctrMult = intent === "transactional" ? 1.1 : intent === "local" ? 1.15 : intent === "commercial" ? 1 : intent === "informational" ? 0.55 : 0.8;
  return {
    text,
    monthlyVolume: roundVolume(k.monthlyVolume ?? 10),
    lowTopBid: r2(low),
    highTopBid: r2(Math.max(high, low * 1.3)),
    competition: k.competition ?? (ci >= 67 ? "HIGH" : ci >= 34 ? "MEDIUM" : "LOW"),
    competitionIndex: ci,
    intent,
    branded,
    ...(k.competitorBrand ? { competitorBrand: k.competitorBrand } : {}),
    theme: k.theme ?? (branded ? "Brand" : themeFor(text)),
    ...(k.seasonality ? { seasonality: k.seasonality } : {}),
    lpRelevance: r2(lp),
    expectedCtr: k.expectedCtr ?? (branded ? 0.3 : r4(v.google.ctr * ctrMult * (0.8 + lp * 0.2))),
    cvrMult: k.cvrMult ?? (branded ? 2.6 : intent === "informational" ? 0.3 : intent === "transactional" ? 1.15 : 1),
    variants: k.variants ?? generateVariants(text, lp, { brandName: brand.name, local: brand.local, phraseSuffixes: brand.phraseSuffixes, wasteThemes: brand.wasteThemes }),
  };
}

/** A simple Keyword Planner-ish grouping: the most "head" content words (first 2 tokens without modifiers). */
function themeFor(text: string): string {
  const drop = new Set(["best", "top", "cheap", "affordable", "near", "me", "for", "the", "a", "in", "online", "buy", "sale", "reviews", "review", "cost", "price", "prices", "how", "to", "what", "is", "vs"]);
  const words = text.split(" ").filter((w) => !drop.has(w) && !/^\d+$/.test(w));
  const t = words.slice(-2).join(" ") || text;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function genericCreatives(name: string, description: string, vertical: VerticalId): CreativeLibrary {
  const v = VERTICALS[vertical];
  const lead = !["ecommerce", "subscription_ecommerce", "local_venue"].includes(v.businessModel);
  const cta = v.businessModel === "app" ? "INSTALL_MOBILE_APP" : v.businessModel === "local_service" ? "CALL_NOW" : lead ? "LEARN_MORE" : "SHOP_NOW";
  const short = description.length > 110 ? description.slice(0, 107).replace(/\s+\S*$/, "") + "..." : description;
  const g = "_generic";
  return {
    images: [
      image(g, "logo.svg", "logo", "1:1", `${name} logo`, 0.35),
      image(g, "hero.svg", "lifestyle", "1:1", `${name} hero image`, 0.6),
      image(g, "lifestyle.svg", "lifestyle", "4:5", `${name} lifestyle image`, 0.62),
      image(g, "story.svg", "lifestyle", "9:16", `${name} vertical story image`, 0.6),
      image(g, "banner.svg", "lifestyle", "1.91:1", `${name} banner`, 0.55),
      image(g, "promo.svg", "promo", "1:1", `${name} offer`, 0.58),
      image(g, "product.svg", "product", "1:1", `${name} product`, 0.55),
    ],
    primaryTexts: [{ text: short || `Discover ${name}.`, angle: "benefit" }],
    headlines: [
      { text: name.slice(0, 30), angle: "brand" },
      { text: lead ? "Get a Free Quote Today" : "Shop the Collection", angle: "cta" },
    ],
    descriptions: [{ text: (short || name).slice(0, 90), angle: "benefit" }],
    longHeadlines: [(short || name).slice(0, 90)],
    ctas: [cta, "LEARN_MORE"],
    sitelinks: [],
    callouts: [],
    structuredSnippets: [],
  };
}

/** Default funnels scale step rates off the click-to-purchase rate; keep each cumulative rate <= 0.95. */
function clampFunnel(f: FullBrand["funnel"]): FullBrand["funnel"] {
  return { ...f, steps: f.steps.map((s) => ({ ...s, rate: r4(Math.min(0.95, Math.max(0, s.rate))) })) };
}

/** Lag shares are probabilities: rescale a user-supplied curve so it sums to 1. */
function normalizeLag(l: FullBrand["conversionLag"]): FullBrand["conversionLag"] {
  if (!Array.isArray(l.byDay)) return l;
  const sum = l.byDay.reduce((a, b) => a + (typeof b === "number" && b > 0 ? b : 0), 0);
  return sum > 0 && Math.abs(sum - 1) > 1e-6 ? { ...l, byDay: l.byDay.map((x) => r4(Math.max(0, x) / sum)) } : l;
}

function normalizeHourly(s: FullBrand["seasonality"]): FullBrand["seasonality"] {
  if (!Array.isArray(s.hourly)) return s;
  const sum = s.hourly.reduce((a, b) => a + (typeof b === "number" && b > 0 ? b : 0), 0);
  return sum > 0 && Math.abs(sum - 1) > 1e-6 ? { ...s, hourly: s.hourly.map((x) => r4(Math.max(0, x) / sum)) } : s;
}

/**
 * Complete a partial brand into a FullBrand. Provided fields always win, merged field by field onto the
 * defaults (objects merge at any depth, arrays replace); anything missing comes from the vertical's benchmarks (and, for keywords, from the matching fictional template with place
 * names removed). `id` is required on the input.
 */
export function completeBrand(input: Brand): FullBrand {
  const vertical = normalizeVertical(input.vertical);
  const v = VERTICALS[vertical];
  const econ = VERTICAL_ECONOMICS[vertical];
  const local = v.businessModel === "local_service" || v.businessModel === "local_venue";
  const businessModel = input.businessModel ?? v.businessModel;
  const isLead = !["ecommerce", "subscription_ecommerce", "local_venue"].includes(businessModel);
  const domain = input.website.replace(/^https?:\/\//, "").replace(/\/.*$/, "") || `${slugify(input.name)}.example`;
  const palette = PALETTES[hash(input.id) % PALETTES.length]!;
  const grossMargin = input.economics?.grossMargin ?? econ.grossMargin;
  const leadValue = input.economics?.leadValue ?? (isLead ? r2(input.aov * grossMargin * (econ.leadToCustomerRate ?? 0.2)) : undefined);
  const wasteThemes = input.google?.wasteThemes ?? [];
  const phraseSuffixes = input.google?.phraseSuffixes ?? (local ? ["near me", "cost", "open now"] : ["online", "reviews", "sale"]);
  const competitors: Competitor[] = input.competitors ?? [];

  let keywords: KeywordData[];
  if (input.google?.keywords?.length) {
    keywords = input.google.keywords.map((k) => completeKeyword(k, { name: input.name, vertical, local, wasteThemes, phraseSuffixes }));
  } else {
    const tpl = FICTIONAL_BRANDS.find((b) => b.vertical === vertical);
    keywords = (tpl?.google.keywords ?? [])
      .filter((k) => !k.branded && !k.competitorBrand && !TEMPLATE_PLACES.some((p) => (" " + k.text + " ").includes(" " + p + " ")))
      .map((k) => ({ ...k, variants: generateVariants(k.text, k.lpRelevance, { brandName: input.name, local, phraseSuffixes, wasteThemes }) }));
  }
  const seen = new Set<string>();
  keywords = keywords.filter((k) => (seen.has(k.text) ? false : (seen.add(k.text), true))).sort((a, b) => b.monthlyVolume - a.monthlyVolume);

  const metaCvr = input.funnel?.metaCvr ?? v.meta.cvr;
  const searchCvr = input.funnel?.searchCvr ?? v.google.cvr;
  const lagTotal = v.lag.reduce((a, b) => a + b, 0);
  const hourlyTotal = v.hourly.reduce((a, b) => a + b, 0);
  let acc = 0;
  let median = 0;
  for (let i = 0; i < v.lag.length; i++) {
    acc += v.lag[i]! / lagTotal;
    if (acc >= 0.5) {
      median = i;
      break;
    }
  }
  const baseMeta = buildMetaProfile({ vertical, countries: ["US", "CA", "GB", "AU"] });

  const full: FullBrand = {
    ...input,
    vertical,
    businessModel,
    primaryConversion: input.primaryConversion ?? v.primaryConversion,
    identity: deepMerge<FullBrand["identity"]>({
      businessName: input.name.slice(0, 25),
      tagline: input.description.split(/[.!?]/)[0]!.slice(0, 60),
      colors: palette,
      logo: "/brands/_generic/logo.svg",
      pageName: input.name,
      instagramHandle: "@" + slugify(input.name).replace(/-/g, ""),
      domain,
    }, input.identity),
    economics: deepMerge<FullBrand["economics"]>({
      aov: input.aov,
      grossMargin,
      ltv: r2(input.aov * econ.ltvMult),
      repeatRate: econ.repeatRate,
      ...(econ.leadToCustomerRate ? { leadToCustomerRate: econ.leadToCustomerRate } : {}),
      ...(leadValue ? { leadValue } : {}),
      breakEvenCpa: r2(isLead && leadValue ? leadValue : input.aov * grossMargin),
      targetRoas: isLead ? null : r2(1 / grossMargin + 0.6),
    }, input.economics),
    landingPage: deepMerge<FullBrand["landingPage"]>({ url: input.website, quality: 6, loadTimeSec: 3.2, mobileFriendly: true, bounceRate: 0.5, hasPixel: true, hasGoogleTag: true }, input.landingPage),
    funnel: deepMerge(clampFunnel(funnelFor(businessModel, vertical, metaCvr, searchCvr)), input.funnel),
    conversionLag: normalizeLag(deepMerge<FullBrand["conversionLag"]>({ byDay: v.lag.map((x) => r4(x / lagTotal)), medianDays: median, sameSessionShare: r2(Math.min(0.9, (v.lag[0]! / lagTotal) * 0.7)) }, input.conversionLag)),
    seasonality: normalizeHourly(deepMerge<FullBrand["seasonality"]>({ monthly: v.monthly, weekday: v.weekday, hourly: v.hourly.map((x) => r4(x / hourlyTotal)), q4Sensitivity: v.q4Sensitivity, events: [] }, input.seasonality)),
    catalog: input.catalog ?? [
      {
        sku: `${input.id}-main`.toUpperCase().slice(0, 50),
        title: `${input.name} - main offer`,
        description: input.description.slice(0, 500),
        price: input.aov,
        availability: "in_stock",
        brand: input.name,
        googleProductCategory: "",
        productType: "Main offer",
        condition: "new",
        image: "/brands/_generic/product.svg",
        popularity: 1,
        margin: grossMargin,
      },
    ],
    creatives: deepMerge(genericCreatives(input.name, input.description, vertical), input.creatives),
    competitors,
    meta: deepMerge(baseMeta, input.meta),
    google: {
      locationCode: input.google?.locationCode ?? 2840,
      locationName: input.google?.locationName ?? "United States",
      languageCode: input.google?.languageCode ?? "en",
      phraseSuffixes,
      keywords,
      wasteThemes,
      suggestedNegatives: input.google?.suggestedNegatives ?? ["jobs", "salary", "free", "diy", "how to"],
      display: input.google?.display ?? { cpm: r2(v.meta.cpm * 0.32), ctr: 0.0046, cvr: r4(metaCvr * 0.45) },
      youtube: input.google?.youtube ?? { cpv: 0.028, viewRate: 0.31, cpm: r2(v.meta.cpm * 0.85), ctr: 0.0035 },
      shopping: input.google?.shopping !== undefined ? input.google.shopping : businessModel === "ecommerce" || businessModel === "subscription_ecommerce" ? { ctr: 0.0086, cpc: r2(v.google.cpc * 0.55), cvr: r4(searchCvr * 0.8) } : null,
      demandGen: input.google?.demandGen ?? { cpm: r2(v.meta.cpm * 0.7), ctr: 0.0068, cvr: r4(metaCvr * 0.8) },
      typicalImpressionShare: input.google?.typicalImpressionShare ?? (local ? 0.55 : 0.35),
    },
    policy: deepMerge(structuredClone(VERTICAL_POLICY[vertical]), input.policy),
  };
  return full;
}
