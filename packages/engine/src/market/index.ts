// OWNER: market team. The market model both simulated platforms deliver against.
//
// ============================== HELPERS FOR PLATFORM TEAMS ==============================
// Import from "../market/index.ts" inside the engine. All helpers are pure and deterministic.
//
//   marketConditions(state, platform, date, brandId?) -> PlatformConditions
//       Daily indices (1 = baseline): costIndex (Meta CPM / Google CPC), ctrIndex, cvrIndex,
//       volumeIndex (Google search volume), demandIndex, competitionIndex, active events.
//       Multiply your baseline CPM/CPC/CTR/CVR by these. Realized days come from the market tick
//       (which runs before meta/google each day); other dates are projected from the calendar.
//
//   getKeywordData(brand, keywordText) -> EstimatedKeywordData
//       Keyword Planner data (avg monthly searches, top-of-page bid low/high, competition,
//       intent, landing page relevance, expected CTR, CVR multiplier, query variants). Works for
//       any text: unknown keywords are estimated from similar known ones; accepts [exact]/"phrase".
//
//   queryVariantsFor(brand, keywordText, matchType) -> {keyword, matchType, monthlyReach, variants}
//       Search terms the keyword matches with relevance (0-1, < 0.3 = waste) and traffic share
//       (sums to 1). Use to generate the Search terms report; broad match includes waste.
//
//   keywordIdeas(brand, seeds, {limit}) -> KeywordIdea[]   (Keyword Planner "Discover new keywords")
//
//   estimateMetaAudience(brand, targeting) -> {lower, upper, estimate, status, label, warnings, affinity}
//       Estimated audience size range for locations/age/gender/detailed targeting/custom/lookalike,
//       Advantage+ audience, placements and special ad category restrictions.
//
//   competitorsFor(brand, platform, date?) -> CompetitorView[]
//       Fictional competitors active on the platform with current pressure, active events and an
//       impression-share hint (for Auction insights).
//
//   dailySearchVolume(state, brand, keyword, date) -> expected searches that day (KP monthly avg x
//       keyword seasonality x day-of-week/events/walk). Don't multiply monthlyVolume by volumeIndex
//       yourself: volumeIndex already contains the brand's monthly seasonality.
//
//   hourlyDemandShare(brand, hour), upcomingEvents(brand, from, days), completeBrand(partial),
//   asFullBrand(brand), META_TARGETING_CATALOG / searchTargeting(q) for detailed targeting UIs,
//   VERTICALS (benchmarks), FICTIONAL_BRANDS (templates).
// ========================================================================================

import { z } from "zod";
import { dateOf, type ISODate } from "../core/time.ts";
import { defineCommand, defineQuery, fail, type Platform, type SimState, type SimSystem } from "../core/types.ts";
import { estimateMetaAudience, type MetaAudienceInput } from "./audience.ts";
import { VERTICALS, normalizeVertical } from "./benchmarks.ts";
import { asFullBrand } from "./build.ts";
import { FICTIONAL_BRANDS, findFictionalTemplate } from "./brands/index.ts";
import { completeBrand, slugify } from "./complete.ts";
import { emptyMarketState, marketConditions, stepBrandMarket, upcomingEvents } from "./conditions.ts";
import { getKeywordData, keywordIdeas, queryVariantsFor } from "./keywords.ts";
import { searchTargeting } from "./meta-taxonomy.ts";
import { BrandInputSchema } from "./schema.ts";
import { validateProfiles } from "./brand-schema.ts";
import type { Brand, Competitor, CompetitorEvent, FullBrand } from "./types.ts";

export * from "./types.ts";
export { FICTIONAL_BRANDS, LEGACY_TEMPLATE_IDS } from "./brands/index.ts";
export { VERTICALS, VERTICAL_IDS, BENCHMARKS_VERIFIED, retailCalendar, thanksgiving, roundVolume, normalizeVertical } from "./benchmarks.ts";
export { marketConditions, dailySearchVolume, hourlyDemandShare, upcomingEvents, seasonalComponents, computeConditions, MAX_HISTORY, type PlatformConditions } from "./conditions.ts";
export { getKeywordData, queryVariantsFor, keywordIdeas, normalizeKeyword, parseMatchType, keywordSimilarity, GLOBAL_WASTE, type EstimatedKeywordData, type QueryVariantSet, type KeywordIdea } from "./keywords.ts";
export { estimateMetaAudience, type MetaAudienceInput, type MetaAudienceEstimate } from "./audience.ts";
export { META_TARGETING_CATALOG, META_COUNTRIES, META_US_REGIONS, META_US_METROS, findTargeting, searchTargeting } from "./meta-taxonomy.ts";
export { completeBrand, completeKeyword, inferIntent, slugify } from "./complete.ts";
export { asFullBrand, makeGtin, validGtin } from "./build.ts";
export { BrandInputSchema, KeywordInputSchema, CompetitorInputSchema, type BrandInput } from "./schema.ts";
export { PROFILE_SCHEMAS, validateProfiles, deepMerge } from "./brand-schema.ts";

export interface CompetitorView extends Competitor {
  /** Monthly budget on this platform. */
  platformBudget: number;
  /** 0-1 auction pressure from this competitor today (aggressiveness x overlap x events). */
  pressure: number;
  /** Rough search impression share they win in this brand's auctions (Google Auction insights). */
  impressionShareHint: number;
  activeEvents: CompetitorEvent[];
}

/** Competitors advertising on a platform, with today's pressure and active events. */
export function competitorsFor(brand: Brand, platform: Platform, date?: ISODate): CompetitorView[] {
  const d = date ?? brand.market?.history.at(-1)?.date;
  const events = (brand.market?.events ?? []).filter((e) => (!d || (e.from <= d && e.to >= d)) && (e.platform === "both" || e.platform === platform));
  return (brand.competitors ?? [])
    .filter((c) => c.monthlyBudget[platform] > 0)
    .map((c) => {
      const mine = events.filter((e) => e.competitorId === c.id);
      const mult = mine.reduce((a, e) => a * e.costMult, 1);
      const pressure = Math.min(1, c.aggressiveness * c.overlap * mult);
      const budgetFactor = Math.min(1, Math.log10(Math.max(10, c.monthlyBudget[platform])) / 6);
      return {
        ...c,
        platformBudget: c.monthlyBudget[platform],
        pressure: Math.round(pressure * 1000) / 1000,
        impressionShareHint: Math.round(Math.min(0.9, 0.08 + 0.7 * pressure * budgetFactor) * 1000) / 1000,
        activeEvents: mine,
      };
    })
    .sort((a, b) => b.pressure - a.pressure);
}

function summary(b: Brand) {
  const v = VERTICALS[normalizeVertical(b.vertical)];
  return {
    id: b.id,
    name: b.name,
    source: b.source,
    templateId: b.templateId,
    vertical: b.vertical,
    verticalLabel: v.label,
    description: b.description,
    website: b.website,
    aov: b.aov,
    businessModel: b.businessModel ?? v.businessModel,
    primaryConversion: b.primaryConversion ?? v.primaryConversion,
    logo: b.identity?.logo,
    colors: b.identity?.colors,
    location: b.google?.locationName,
    policyRisk: b.policy?.risk,
    specialAdCategories: b.policy?.metaSpecialAdCategories ?? [],
    keywordCount: b.google?.keywords.length ?? 0,
    productCount: b.catalog?.length ?? 0,
  };
}

function initMarket(brand: Brand, date: ISODate, rng: Parameters<typeof stepBrandMarket>[2]) {
  brand.market = emptyMarketState();
  stepBrandMarket(brand, date, rng);
}

function getBrand(state: SimState, id: string): Brand {
  return state.brands[id] ?? fail({ code: "not_found", field: "brandId", message: `Brand ${id} does not exist.` });
}

const brandId = z.string().min(1).describe("Brand id, e.g. \"northloop\".");
const platform = z.enum(["meta", "google"]);

export const marketSystem: SimSystem = {
  id: "market",
  commands: [
    defineCommand({
      type: "brand.addFictional",
      description:
        "Add a fictional brand from a template (see the brand.templates query): northloop (DTC apparel), greenquell-labs (supplements), brazoswick-plumbing (local plumber), remitrove (B2B SaaS), tempowyn (fitness app), cocina-zarzalito (restaurant), mesavane-home-lending (mortgage broker), scrivlane-academy (online course), brindlebowl (pet food subscription), dustwren-cleaning (home cleaning). Retired ids (verdant-labs, bayou-city-plumbing, ledgerly, pacepal, lucias-cocina, keystone-lending, inkwell-academy, hearth-hound, tidy-nest) are still accepted as aliases.",
      schema: z.object({
        templateId: z.string().min(1),
        id: z
          .string()
          .regex(/^[a-z0-9][a-z0-9_-]{1,59}$/)
          .optional()
          .describe("Optional id for the new brand (defaults to the template id)."),
        name: z.string().min(1).max(100).optional().describe("Optional display name override."),
      }),
      handler(draft, p, ctx) {
        const tpl = findFictionalTemplate(p.templateId) ?? fail({ code: "not_found", field: "templateId", message: `Unknown brand template "${p.templateId}". Available: ${FICTIONAL_BRANDS.map((b) => b.id).join(", ")}.` });
        // A retired alias keeps its old id as the default brand id, so replaying an old command log builds the same world.
        const id = p.id ?? p.templateId;
        if (draft.brands[id]) fail({ code: "already_exists", field: "id", message: `A brand with the id "${id}" already exists in this workspace.` });
        const brand: FullBrand = structuredClone(tpl) as FullBrand;
        brand.id = id;
        brand.templateId = tpl.id;
        if (p.name) {
          brand.name = p.name;
          brand.identity.businessName = p.name.slice(0, 25);
          brand.identity.pageName = p.name;
        }
        initMarket(brand, dateOf(draft.now), ctx.rng.fork(id));
        draft.brands[id] = brand;
        ctx.ref(id);
        return { id };
      },
    }),
    defineCommand({
      type: "brand.add",
      description:
        "Add your own brand (bring-your-own business). Only name, vertical, website, description and aov are required; missing profiles (Meta audience, funnel, seasonality, creatives, policy) are filled from vertical benchmarks. Pass google.keywords (e.g. from DataForSEO) for a real keyword universe.",
      schema: z.object({ brand: BrandInputSchema }),
      handler(draft, p, ctx) {
        const input = p.brand;
        let id = input.id ?? slugify(input.name);
        if (input.id && draft.brands[id]) fail({ code: "already_exists", field: "brand.id", message: `A brand with the id "${id}" already exists in this workspace.` });
        if (!input.id) {
          const base = id;
          for (let n = 2; draft.brands[id]; n++) id = `${base}-${n}`;
        }
        const kws = input.google?.keywords ?? [];
        for (const k of kws)
          if (k.lowTopBid !== undefined && k.highTopBid !== undefined && k.lowTopBid > k.highTopBid)
            fail({ code: "invalid_parameter", field: "brand.google.keywords", message: `Invalid parameter: top of page bid (low range) is higher than the high range for "${k.text}".` });
        const { market: _ignored, ...rest } = input as unknown as Brand;
        void _ignored;
        const brand = completeBrand({ ...rest, id, source: input.source });
        asFullBrand(brand);
        // The merged profiles must have the full shape delivery reads every hour.
        const issue = validateProfiles(brand);
        if (issue) fail({ code: "invalid_parameter", field: `brand.${issue.path}`, message: `Invalid parameter: brand.${issue.path}: ${issue.message}` });
        initMarket(brand, dateOf(draft.now), ctx.rng.fork(id));
        draft.brands[id] = brand;
        ctx.ref(id);
        return { id, keywords: brand.google.keywords.length, vertical: brand.vertical };
      },
    }),
    defineCommand({
      type: "brand.update",
      description: "Update a brand's basic details (name, description, website, average order value, landing page quality/speed).",
      schema: z.object({
        brandId,
        name: z.string().trim().min(1).max(100).optional(),
        description: z.string().max(2000).optional(),
        website: z.string().url().max(300).optional(),
        aov: z.number().positive().max(10_000_000).optional(),
        landingPage: z.object({ quality: z.number().min(1).max(10).optional(), loadTimeSec: z.number().min(0.2).max(30).optional(), bounceRate: z.number().min(0).max(1).optional() }).optional(),
      }),
      handler(draft, p, ctx) {
        const b = getBrand(draft, p.brandId);
        if (p.name !== undefined) {
          b.name = p.name;
          if (b.identity) b.identity.businessName = p.name.slice(0, 25);
        }
        if (p.description !== undefined) b.description = p.description;
        if (p.website !== undefined) {
          b.website = p.website;
          if (b.landingPage) b.landingPage.url = p.website;
        }
        if (p.aov !== undefined) {
          b.aov = p.aov;
          if (b.economics) {
            b.economics.aov = p.aov;
            if (!b.economics.leadValue) b.economics.breakEvenCpa = Math.round(p.aov * b.economics.grossMargin * 100) / 100;
          }
        }
        if (p.landingPage && b.landingPage) Object.assign(b.landingPage, Object.fromEntries(Object.entries(p.landingPage).filter(([, v]) => v !== undefined)));
        ctx.ref(b.id);
        return { id: b.id };
      },
    }),
    defineCommand({
      type: "brand.remove",
      description: "Remove a brand from the workspace. Fails while any ad account still uses it.",
      schema: z.object({ brandId }),
      handler(draft, p) {
        getBrand(draft, p.brandId);
        const used = Object.values(draft.accounts).filter((a) => a.brandId === p.brandId);
        if (used.length) fail({ code: "in_use", field: "brandId", message: `This brand is used by ad account ${used.map((a) => a.id).join(", ")}. Close or reassign those accounts first.` });
        delete draft.brands[p.brandId];
        return { id: p.brandId };
      },
    }),
  ],
  queries: [
    defineQuery({
      name: "brand.templates",
      description: "Fictional brand templates available for brand.addFictional, with vertical, business model, policy risk and keyword counts.",
      schema: z.object({}),
      handler() {
        return FICTIONAL_BRANDS.map(summary);
      },
    }),
    defineQuery({
      name: "brand.list",
      description: "Brands in this workspace (summaries).",
      schema: z.object({}),
      handler(state) {
        return Object.values(state.brands).map(summary);
      },
    }),
    defineQuery({
      name: "brand.get",
      description: "Full brand record: economics, funnel, catalog, creatives, competitors, Meta audience profile, Google keyword universe, policy notes and market state.",
      schema: z.object({ brandId, omit: z.array(z.enum(["keywords", "catalog", "creatives", "meta", "market"])).optional().describe("Sections to leave out to keep the response small.") }),
      handler(state, p) {
        const b = structuredClone(getBrand(state, p.brandId));
        for (const o of p.omit ?? []) {
          if (o === "keywords" && b.google) (b.google as { keywords: unknown[] }).keywords = [];
          else if (o !== "keywords") delete b[o];
        }
        return b;
      },
    }),
    defineQuery({
      name: "market.conditions",
      description: "Market conditions for a brand: today's Meta CPM / Google CPC / CTR / CVR / search volume indices (1 = baseline), recent history, active competitor events and upcoming calendar events (Cyber Monday, holiday shipping cutoffs, New Year).",
      schema: z.object({
        brandId: brandId.optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Defaults to today in the sim."),
        historyDays: z.number().int().min(0).max(120).default(30),
        upcomingDays: z.number().int().min(0).max(60).default(21),
      }),
      handler(state, p) {
        const date = p.date ?? dateOf(state.now);
        const b = p.brandId ? getBrand(state, p.brandId) : undefined;
        return {
          date,
          meta: marketConditions(state, "meta", date, p.brandId),
          google: marketConditions(state, "google", date, p.brandId),
          history: b?.market?.history.slice(-p.historyDays) ?? [],
          competitorEvents: (b?.market?.events ?? []).filter((e) => e.from <= date && e.to >= date),
          upcoming: b ? upcomingEvents(b, date, p.upcomingDays) : [],
        };
      },
    }),
    defineQuery({
      name: "market.keywordData",
      description: "Keyword Planner metrics for keywords (avg monthly searches, top of page bid low/high range, competition, intent). Unknown keywords are estimated.",
      schema: z.object({ brandId, keywords: z.array(z.string().min(1).max(80)).min(1).max(500) }),
      handler(state, p) {
        const b = getBrand(state, p.brandId);
        return p.keywords.map((k) => getKeywordData(b, k));
      },
    }),
    defineQuery({
      name: "market.keywordIdeas",
      description: "Keyword Planner 'Discover new keywords': ideas related to seed keywords, ranked by relevance then volume.",
      schema: z.object({ brandId, seeds: z.array(z.string().min(1).max(80)).max(20).default([]), limit: z.number().int().min(1).max(500).default(100), includeBrand: z.boolean().default(false) }),
      handler(state, p) {
        return keywordIdeas(getBrand(state, p.brandId), p.seeds, { limit: p.limit, includeBrand: p.includeBrand });
      },
    }),
    defineQuery({
      name: "market.queryVariants",
      description: "Search terms a keyword can match for a match type (exact, phrase, broad), with relevance and traffic share. Broad match includes wasteful queries.",
      schema: z.object({ brandId, keyword: z.string().min(1).max(80), matchType: z.enum(["exact", "phrase", "broad"]) }),
      handler(state, p) {
        return queryVariantsFor(getBrand(state, p.brandId), p.keyword, p.matchType);
      },
    }),
    defineQuery({
      name: "market.audienceEstimate",
      description: "Meta estimated audience size range for a targeting spec (locations, age, gender, detailed targeting, custom/lookalike audiences, Advantage+ audience, placements, special ad categories).",
      schema: z.object({ brandId, targeting: z.looseObject({}).default({}) }),
      handler(state, p) {
        return estimateMetaAudience(getBrand(state, p.brandId), p.targeting as MetaAudienceInput);
      },
    }),
    defineQuery({
      name: "market.competitors",
      description: "Fictional competitors in a brand's auctions on a platform, with today's pressure and active events.",
      schema: z.object({ brandId, platform }),
      handler(state, p) {
        return competitorsFor(getBrand(state, p.brandId), p.platform, dateOf(state.now));
      },
    }),
    defineQuery({
      name: "market.targetingSearch",
      description: "Search Meta detailed targeting options (interests, behaviors, demographics) with estimated US audience size ranges.",
      schema: z.object({ q: z.string().max(100).default(""), limit: z.number().int().min(1).max(100).default(25) }),
      handler(_state, p) {
        return searchTargeting(p.q, p.limit);
      },
    }),
  ],
  tick(draft, ctx, w) {
    if (!w.dayStart) return;
    const date = dateOf(w.from);
    for (const id of Object.keys(draft.brands).sort()) {
      const b = draft.brands[id]!;
      stepBrandMarket(b, date, ctx.rng.fork(id));
    }
  },
};
