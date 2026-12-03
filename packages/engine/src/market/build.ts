// OWNER: market team. Builds FullBrand records from compact specs (fictional brands) or partial
// input (brand.add / bring-your-own). Pure and deterministic.

import { hash } from "../core/rng.ts";
import { OBJECTIVE_FACTORS, PLACEMENT_FACTORS, VERTICALS, normalizeVertical, roundVolume, META_US_ADULTS } from "./benchmarks.ts";
import { AGE_SKEW, VERTICAL_ECONOMICS, VERTICAL_INTERESTS, VERTICAL_POLICY, funnelFor } from "./defaults.ts";
import { generateVariants, normalizeKeyword, type VariantContext } from "./keywords.ts";
import { META_COUNTRIES, META_US_METROS, META_US_REGIONS, findTargeting } from "./meta-taxonomy.ts";
import type {
  AdCopyExample,
  AgeGenderCell,
  Brand,
  Competitor,
  CreativeLibrary,
  FullBrand,
  ImageAsset,
  KeywordData,
  KeywordIntent,
  MetaObjectiveId,
  MetaPlacementId,
  MetaProfile,
  PolicyProfile,
  Product,
  SeasonalEvent,
  TargetingAffinity,
  VerticalId,
} from "./types.ts";

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
/** Deterministic jitter in [1-amp, 1+amp]. */
const jitter = (amp: number, ...parts: (string | number)[]) => 1 - amp + ((hash(...parts) % 10_000) / 10_000) * 2 * amp;

// ---------- GTIN ----------

/** GTIN-12 (UPC-A) style id with a valid check digit. Prefix 0-8 keeps them clearly fictional-looking. */
export function makeGtin(brandId: string, n: number): string {
  const body = ("08" + String(hash(brandId) % 100_000).padStart(5, "0") + String(n).padStart(4, "0")).slice(0, 11);
  let sum = 0;
  for (let i = 0; i < 11; i++) sum += Number(body[i]) * (i % 2 === 0 ? 3 : 1);
  return body + String((10 - (sum % 10)) % 10);
}

export function validGtin(gtin: string): boolean {
  if (!/^\d{8,14}$/.test(gtin)) return false;
  const digits = gtin.split("").map(Number);
  const check = digits.pop()!;
  let sum = 0;
  digits.reverse().forEach((d, i) => (sum += d * (i % 2 === 0 ? 3 : 1)));
  return (10 - (sum % 10)) % 10 === check;
}

// ---------- Keyword universe ----------

/** [text, avg monthly searches, low top-of-page bid, high top-of-page bid] */
export type KwTuple = [string, number, number, number];

export interface KeywordGroupSpec {
  theme: string;
  intent: KeywordIntent;
  /** Landing page relevance 0-1 (default 0.85). */
  lp?: number;
  /** CVR multiplier vs brand search CVR (default 1). */
  cvr?: number;
  seasonality?: number[];
  /** When false, only modifiers that name this theme explicitly are applied (default true). */
  expand?: boolean;
  kws: KwTuple[];
}

export interface ModifierSpec {
  /** Pattern with {kw}, e.g. "best {kw}", "{kw} near me", "{kw} for women". */
  pattern: string;
  volume: number;
  bid: number;
  intent?: KeywordIntent;
  lp?: number;
  cvr?: number;
  /** Only apply to these themes (default all). */
  themes?: string[];
}

export interface KeywordPlan {
  groups: KeywordGroupSpec[];
  modifiers: ModifierSpec[];
  /** Total keywords to aim for (150-300). */
  target: number;
  /** Monthly searches for the brand name itself. */
  brandVolume: number;
  /** Multiplier on the head terms' top-of-page bids (and so their long tail), used to keep a brand's average CPC
   * within about 1.6x of its vertical benchmark (market/benchmarks.ts) when its seed bids were taken from the
   * priciest keywords in the niche. Default 1. Checked by google/delivery/calibration.test.ts. */
  bidCalibration?: number;
  phraseSuffixes: string[];
  wasteThemes: { modifier: string; reason: string; relevance: number }[];
  suggestedNegatives: string[];
}

function competitionIndexFor(high: number, verticalCpc: number, intent: KeywordIntent, seed: string): number {
  const base = 58 + 24 * Math.log2(Math.max(0.05, high) / Math.max(0.1, verticalCpc * 1.6));
  const intentAdj = intent === "transactional" ? 14 : intent === "local" ? 10 : intent === "commercial" ? 6 : intent === "informational" ? -26 : -8;
  return Math.max(1, Math.min(100, Math.round(base + intentAdj + (hash(seed) % 15) - 7)));
}

const competitionLabel = (i: number) => (i >= 67 ? "HIGH" : i >= 34 ? "MEDIUM" : "LOW") as KeywordData["competition"];

function ctrFor(intent: KeywordIntent, verticalCtr: number, lp: number): number {
  const m = intent === "transactional" ? 1.1 : intent === "local" ? 1.15 : intent === "commercial" ? 1.0 : intent === "informational" ? 0.55 : 0.8;
  return r4(verticalCtr * m * (0.8 + lp * 0.2));
}

export function buildKeywordUniverse(
  brand: { id: string; name: string; vertical: VerticalId; local: boolean; competitors: Competitor[]; businessModel: string },
  plan: KeywordPlan,
): KeywordData[] {
  const v = VERTICALS[brand.vertical];
  const ctx: VariantContext = { brandName: brand.name, local: brand.local, phraseSuffixes: plan.phraseSuffixes, wasteThemes: plan.wasteThemes };
  const out = new Map<string, KeywordData>();
  const add = (k: Omit<KeywordData, "variants" | "competition" | "competitionIndex" | "expectedCtr"> & { competitionIndex?: number; expectedCtr?: number }) => {
    const text = normalizeKeyword(k.text);
    if (!text || out.has(text)) return;
    const ci = k.competitionIndex ?? competitionIndexFor(k.highTopBid, v.google.cpc, k.intent, brand.id + text);
    out.set(text, {
      ...k,
      text,
      monthlyVolume: roundVolume(k.monthlyVolume),
      lowTopBid: r2(k.lowTopBid),
      highTopBid: r2(Math.max(k.highTopBid, k.lowTopBid * 1.3)),
      competitionIndex: ci,
      competition: competitionLabel(ci),
      expectedCtr: k.expectedCtr ?? ctrFor(k.intent, v.google.ctr, k.lpRelevance),
      lpRelevance: r2(k.lpRelevance),
      cvrMult: r2(k.cvrMult),
      variants: generateVariants(text, k.lpRelevance, ctx),
    });
  };

  // Head terms.
  const bc = plan.bidCalibration ?? 1;
  for (const g of plan.groups)
    for (const [text, vol, low, high] of g.kws)
      add({ text, monthlyVolume: vol, lowTopBid: low * bc, highTopBid: high * bc, intent: g.intent, branded: false, theme: g.theme, lpRelevance: g.lp ?? 0.85, cvrMult: g.cvr ?? 1, seasonality: g.seasonality });

  // Brand terms.
  const bn = brand.name.toLowerCase();
  const brandTerms: [string, number, number][] = [
    [bn, 1, 0.98],
    [`${bn} reviews`, 0.12, 0.9],
    [brand.local ? `${bn} phone number` : `${bn} promo code`, 0.09, brand.local ? 0.95 : 0.7],
  ];
  if (brand.businessModel === "saas" || brand.businessModel === "app") brandTerms.push([`${bn} login`, 0.35, 0.15], [`${bn} pricing`, 0.08, 0.95]);
  else if (brand.local) brandTerms.push([`${bn} near me`, 0.06, 0.96], [`${bn} hours`, 0.05, 0.9]);
  else brandTerms.push([`${bn} sale`, 0.05, 0.92]);
  for (const [text, share, lp] of brandTerms)
    add({
      text,
      monthlyVolume: Math.max(10, plan.brandVolume * share),
      lowTopBid: 0.18 + (hash(text) % 30) / 100,
      highTopBid: 0.9 + (hash(text, "h") % 90) / 100,
      intent: "navigational",
      branded: true,
      theme: "Brand",
      lpRelevance: lp,
      cvrMult: lp < 0.3 ? 0.1 : 2.6,
      competitionIndex: 12 + (hash(text) % 18),
      expectedCtr: lp < 0.3 ? 0.08 : 0.32,
    });

  // Competitor terms.
  for (const c of brand.competitors) {
    const cn = c.name.toLowerCase();
    const base = Math.max(90, Math.sqrt(c.monthlyBudget.google + c.monthlyBudget.meta) * 9);
    const terms: [string, number, number][] = [
      [cn, 1, 0.45],
      [`${cn} reviews`, 0.1, 0.5],
      [brand.businessModel === "saas" ? `${cn} alternative` : brand.local ? `${cn} near me` : `${cn} discount code`, 0.07, brand.businessModel === "saas" ? 0.8 : 0.4],
    ];
    if (c.overlap >= 0.6 && `${cn} vs ${bn}`.split(" ").length <= 6) terms.push([`${cn} vs ${bn}`, 0.02, 0.85]);
    for (const [text, share, lp] of terms)
      add({
        text,
        monthlyVolume: base * share,
        lowTopBid: v.google.cpc * 0.35 * jitter(0.3, text),
        highTopBid: v.google.cpc * 1.4 * jitter(0.3, text, "h"),
        intent: "navigational",
        branded: false,
        competitorBrand: c.id,
        theme: "Competitors",
        lpRelevance: lp,
        cvrMult: 0.45,
        expectedCtr: 0.035,
      });
  }

  // Long-tail expansion via modifiers until the target size.
  const candidates: (Parameters<typeof add>[0] & { score: number })[] = [];
  for (const g of plan.groups) {
    for (const [text, vol, low, high] of g.kws) {
      for (const m of plan.modifiers) {
        if (m.themes ? !m.themes.includes(g.theme) : g.expand === false) continue;
        const word = m.pattern.replace("{kw}", "").trim();
        if (word && (" " + text + " ").includes(" " + word + " ")) continue;
        if (/near me/.test(text) && (m.intent === "local" || /near me|open now/.test(m.pattern))) continue;
        const kw = m.pattern.replace("{kw}", text).replace(/\s+/g, " ").trim();
        if (kw.split(" ").length > 7) continue;
        const volume = vol * m.volume * jitter(0.35, brand.id, kw);
        candidates.push({
          text: kw,
          monthlyVolume: volume,
          lowTopBid: low * bc * m.bid * jitter(0.12, kw, "l"),
          highTopBid: high * bc * m.bid * jitter(0.12, kw, "h"),
          intent: m.intent ?? g.intent,
          branded: false,
          theme: g.theme,
          lpRelevance: Math.min(1, (g.lp ?? 0.85) * (m.lp ?? 1)),
          cvrMult: (g.cvr ?? 1) * (m.cvr ?? 1),
          seasonality: g.seasonality,
          score: volume,
        });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score || (a.text < b.text ? -1 : 1));
  // Round-robin by theme so long tail covers every ad group theme.
  const byTheme = new Map<string, typeof candidates>();
  for (const c of candidates) {
    const list = byTheme.get(c.theme) ?? [];
    list.push(c);
    byTheme.set(c.theme, list);
  }
  const queues = [...byTheme.values()];
  let i = 0;
  while (out.size < plan.target && queues.some((q) => q.length)) {
    const q = queues[i++ % queues.length]!;
    const c = q.shift();
    if (c && c.monthlyVolume >= 8) {
      const { score: _score, ...kw } = c; // sort key only, not keyword data
      void _score;
      add(kw);
    }
  }
  return [...out.values()].sort((a, b) => b.monthlyVolume - a.monthlyVolume || (a.text < b.text ? -1 : 1));
}

// ---------- Meta profile ----------

export function buildMetaProfile(opts: {
  vertical: VerticalId;
  cpmMult?: number;
  ctrMult?: number;
  interests?: [string, number][];
  behaviors?: [string, number][];
  custom?: TargetingAffinity[];
  ageSkew?: keyof typeof AGE_SKEW | number[];
  femaleShare?: number;
  metroKey?: string;
  radiusMiles?: number;
  countries?: string[];
  fatigueThreshold?: number;
  app?: MetaProfile["app"];
}): MetaProfile {
  const v = VERTICALS[opts.vertical];
  const baseCpm = r2(v.meta.cpm * (opts.cpmMult ?? 1));
  const baseCtr = r4(v.meta.ctr * (opts.ctrMult ?? 1));
  const byPlacement = {} as MetaProfile["byPlacement"];
  for (const [id, f] of Object.entries(PLACEMENT_FACTORS) as [MetaPlacementId, (typeof PLACEMENT_FACTORS)[MetaPlacementId]][])
    byPlacement[id] = { cpm: r2(baseCpm * f.cpm), ctr: r4(baseCtr * f.ctr), deliveryShare: f.share };
  const byObjective = {} as MetaProfile["byObjective"];
  const resultFor: Partial<Record<MetaObjectiveId, string>> = {
    OUTCOME_SALES: v.businessModel === "app" ? "App events" : "Purchases",
    OUTCOME_LEADS: v.businessModel === "local_service" ? "Leads" : "Leads",
  };
  for (const [id, f] of Object.entries(OBJECTIVE_FACTORS) as [MetaObjectiveId, (typeof OBJECTIVE_FACTORS)[MetaObjectiveId]][])
    byObjective[id] = { cpmMult: f.cpmMult, ctrMult: f.ctrMult, cvrMult: f.cvrMult, result: resultFor[id] ?? f.result };

  const skew = Array.isArray(opts.ageSkew) ? opts.ageSkew : AGE_SKEW[opts.ageSkew ?? v.ageSkew];
  const f = opts.femaleShare ?? v.femaleShare;
  const ages: AgeGenderCell["age"][] = ["18-24", "25-34", "35-44", "45-54", "55-64", "65+"];
  const total = skew.reduce((a, b) => a + b, 0);
  const ageGender = ages.map((age, i) => ({ age, female: r4((skew[i]! / total) * f), male: r4((skew[i]! / total) * (1 - f)) }));

  const resolve = (list: [string, number][] | undefined, kind: TargetingAffinity["kind"][]): TargetingAffinity[] =>
    (list ?? [])
      .map(([id, affinity]) => {
        const c = findTargeting(id);
        return c && kind.includes(c.kind) ? { ...c, affinity } : null;
      })
      .filter((x): x is TargetingAffinity => !!x);

  const interests = [...resolve(opts.interests ?? VERTICAL_INTERESTS[opts.vertical], ["interest", "demographic"]), ...(opts.custom ?? []).filter((c) => c.kind !== "behavior")];
  const behaviors = [...resolve(opts.behaviors, ["behavior"]), ...(opts.custom ?? []).filter((c) => c.kind === "behavior")];

  const metro = opts.metroKey ? META_US_METROS.find((m) => m.key === opts.metroKey) : undefined;
  const miles = opts.radiusMiles ?? 25;
  const countries = META_COUNTRIES.filter((c) => (opts.countries ?? ["US", "CA", "GB", "AU"]).includes(c.code));
  return {
    homeCountryAdults: META_US_ADULTS,
    countries,
    regions: META_US_REGIONS,
    localRadius: metro ? { miles, adults: Math.round(metro.adults25mi * Math.pow(miles / 25, 1.5)) } : undefined,
    ageGender,
    interests,
    behaviors,
    byPlacement,
    byObjective,
    baseCpm,
    baseCtr,
    creativeFatigue: { frequencyThreshold: opts.fatigueThreshold ?? 3.2, ctrDecayPerFrequency: 0.09, minMultiplier: 0.42, recoveryHalfLifeDays: 6 },
    app: opts.app,
  };
}

// ---------- Creatives ----------

const SIZE: Record<ImageAsset["aspect"], [number, number]> = { "1:1": [1080, 1080], "4:5": [1080, 1350], "9:16": [1080, 1920], "1.91:1": [1200, 628] };

export function image(brandId: string, file: string, kind: ImageAsset["kind"], aspect: ImageAsset["aspect"], alt: string, strength: number): ImageAsset {
  const [width, height] = SIZE[aspect];
  return { id: `${brandId}:${file.replace(/\.svg$/, "")}`, path: `/brands/${brandId}/${file}`, kind, aspect, width, height, alt, strength };
}

export const copy = (text: string, angle: string, policyRisk?: boolean, note?: string): AdCopyExample => ({ text, angle, ...(policyRisk ? { policyRisk } : {}), ...(note ? { note } : {}) });

// ---------- Fictional brand spec ----------

export interface ProductSpec {
  sku: string;
  title: string;
  description: string;
  price: number;
  salePrice?: number;
  availability?: Product["availability"];
  category: string;
  productType: string;
  image: string;
  attributes?: Record<string, string>;
  popularity: number;
  margin?: number;
  /** Physical products get a GTIN; services don't. */
  gtin?: boolean;
}

export interface BrandSpec {
  id: string;
  /**
   * Seed for hash-derived values (GTINs, keyword volumes, competition index). Defaults to `id`. A renamed template keeps
   * its old id here so its catalog and keyword universe (and saved worlds built on them) stay byte-identical.
   */
  hashKey?: string;
  name: string;
  vertical: VerticalId;
  description: string;
  website: string;
  tagline: string;
  colors: { primary: string; secondary: string; accent: string };
  pageName: string;
  instagramHandle: string;
  phone?: string;
  address?: { city: string; region: string; postalCode: string; country: "US" };
  /** IANA zone the business runs in (default ad account time zone). */
  timezone?: string;
  aov: number;
  economics?: { grossMargin?: number; ltv?: number; repeatRate?: number; leadToCustomerRate?: number; leadValue?: number };
  landingPage: { quality: number; loadTimeSec: number; bounceRate: number; mobileFriendly?: boolean };
  /** Overrides on vertical CVRs. */
  cvr?: { meta?: number; search?: number };
  seasonality?: { monthly?: number[]; weekday?: number[]; events?: SeasonalEvent[]; q4Sensitivity?: number };
  products: ProductSpec[];
  images: ImageAsset[];
  copy: Omit<CreativeLibrary, "images">;
  competitors: Competitor[];
  meta: Omit<Parameters<typeof buildMetaProfile>[0], "vertical">;
  google: KeywordPlan & { locationCode: number; locationName: string; typicalImpressionShare?: number; shopping?: boolean };
  policy?: Partial<PolicyProfile>;
}

export function defineBrand(spec: BrandSpec): FullBrand {
  const v = VERTICALS[spec.vertical];
  const econDefaults = VERTICAL_ECONOMICS[spec.vertical];
  const local = v.businessModel === "local_service" || v.businessModel === "local_venue";
  const grossMargin = spec.economics?.grossMargin ?? econDefaults.grossMargin;
  const leadValue = spec.economics?.leadValue;
  const isLead = !["ecommerce", "subscription_ecommerce", "local_venue"].includes(v.businessModel);
  const metaCvr = spec.cvr?.meta ?? v.meta.cvr;
  const searchCvr = spec.cvr?.search ?? v.google.cvr;
  const domain = spec.website.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const hashKey = spec.hashKey ?? spec.id;

  const catalog: Product[] = spec.products.map((p, i) => ({
    sku: p.sku,
    title: p.title,
    description: p.description,
    price: p.price,
    ...(p.salePrice ? { salePrice: p.salePrice } : {}),
    availability: p.availability ?? "in_stock",
    ...(p.gtin === false ? {} : { gtin: makeGtin(hashKey, i + 1) }),
    brand: spec.name,
    googleProductCategory: p.category,
    productType: p.productType,
    condition: "new",
    image: `/brands/${spec.id}/${p.image}`,
    ...(p.attributes ? { attributes: p.attributes } : {}),
    popularity: p.popularity,
    margin: p.margin ?? grossMargin,
  }));

  const keywords = buildKeywordUniverse({ id: hashKey, name: spec.name, vertical: spec.vertical, local, competitors: spec.competitors, businessModel: v.businessModel }, spec.google);
  const funnel = funnelFor(v.businessModel, spec.vertical, metaCvr, searchCvr);
  const lag = v.lag;
  const lagTotal = lag.reduce((a, b) => a + b, 0);
  let acc = 0;
  let median = 0;
  for (let i = 0; i < lag.length; i++) {
    acc += lag[i]! / lagTotal;
    if (acc >= 0.5) {
      median = i;
      break;
    }
  }
  const basePolicy = VERTICAL_POLICY[spec.vertical];
  const hourlyTotal = v.hourly.reduce((a, b) => a + b, 0);
  const breakEvenCpa = r2(isLead && leadValue ? leadValue : spec.aov * grossMargin);

  return {
    id: spec.id,
    name: spec.name,
    source: "fictional",
    templateId: spec.id,
    vertical: spec.vertical,
    description: spec.description,
    website: spec.website,
    aov: spec.aov,
    businessModel: v.businessModel,
    primaryConversion: v.primaryConversion,
    identity: {
      businessName: spec.name.slice(0, 25),
      tagline: spec.tagline,
      colors: spec.colors,
      logo: `/brands/${spec.id}/logo.svg`,
      pageName: spec.pageName,
      instagramHandle: spec.instagramHandle,
      domain,
      ...(spec.phone ? { phone: spec.phone } : {}),
      ...(spec.address ? { address: spec.address } : {}),
      ...(spec.timezone ? { timezone: spec.timezone } : {}),
    },
    economics: {
      aov: spec.aov,
      grossMargin,
      ltv: spec.economics?.ltv ?? r2(spec.aov * econDefaults.ltvMult),
      repeatRate: spec.economics?.repeatRate ?? econDefaults.repeatRate,
      ...(spec.economics?.leadToCustomerRate ?? econDefaults.leadToCustomerRate ? { leadToCustomerRate: spec.economics?.leadToCustomerRate ?? econDefaults.leadToCustomerRate } : {}),
      ...(leadValue ? { leadValue } : {}),
      breakEvenCpa,
      targetRoas: isLead ? null : r2(1 / grossMargin + 0.6),
    },
    landingPage: {
      url: spec.website,
      quality: spec.landingPage.quality,
      loadTimeSec: spec.landingPage.loadTimeSec,
      mobileFriendly: spec.landingPage.mobileFriendly ?? true,
      bounceRate: spec.landingPage.bounceRate,
      hasPixel: true,
      hasGoogleTag: true,
    },
    funnel,
    conversionLag: { byDay: lag.map((x) => r4(x / lagTotal)), medianDays: median, sameSessionShare: r2(Math.min(0.9, (lag[0]! / lagTotal) * 0.7)) },
    seasonality: {
      monthly: spec.seasonality?.monthly ?? v.monthly,
      weekday: spec.seasonality?.weekday ?? v.weekday,
      hourly: v.hourly.map((x) => r4(x / hourlyTotal)),
      q4Sensitivity: spec.seasonality?.q4Sensitivity ?? v.q4Sensitivity,
      events: spec.seasonality?.events ?? [],
    },
    catalog,
    creatives: { images: creativeImages(spec, catalog), ...spec.copy },
    competitors: spec.competitors,
    meta: buildMetaProfile({ vertical: spec.vertical, ...spec.meta }),
    google: {
      locationCode: spec.google.locationCode,
      locationName: spec.google.locationName,
      languageCode: "en",
      phraseSuffixes: spec.google.phraseSuffixes,
      keywords,
      wasteThemes: spec.google.wasteThemes,
      suggestedNegatives: spec.google.suggestedNegatives,
      display: { cpm: r2(v.meta.cpm * 0.32), ctr: 0.0046, cvr: r4(metaCvr * 0.45) },
      youtube: { cpv: 0.028, viewRate: 0.31, cpm: r2(v.meta.cpm * 0.85), ctr: 0.0035 },
      shopping: spec.google.shopping ? { ctr: 0.0086, cpc: r2(v.google.cpc * 0.55), cvr: r4(searchCvr * 0.8) } : null,
      demandGen: { cpm: r2(v.meta.cpm * 0.7), ctr: 0.0068, cvr: r4(metaCvr * 0.8) },
      typicalImpressionShare: spec.google.typicalImpressionShare ?? (local ? 0.55 : 0.35),
    },
    policy: { ...basePolicy, ...spec.policy },
  };
}

function creativeImages(spec: BrandSpec, catalog: Product[]): ImageAsset[] {
  const out: ImageAsset[] = [image(spec.id, "logo.svg", "logo", "1:1", `${spec.name} logo`, 0.35), ...spec.images];
  for (const p of catalog) {
    const file = p.image.split("/").pop()!;
    if (!out.some((i) => i.path === p.image)) out.push(image(spec.id, file, "product", "1:1", p.title, 0.55 + (hash(p.sku) % 20) / 100));
  }
  return out;
}

/** Normalize a vertical string; re-exported for BYO. */
export { normalizeVertical };

/** Narrow a Brand to FullBrand (throws if a profile is missing). */
export function asFullBrand(b: Brand): FullBrand {
  for (const k of ["identity", "economics", "landingPage", "funnel", "conversionLag", "seasonality", "catalog", "creatives", "competitors", "meta", "google", "policy"])
    if (b[k] === undefined) throw new Error(`Brand ${b.id} is missing ${k}`);
  return b as FullBrand;
}
