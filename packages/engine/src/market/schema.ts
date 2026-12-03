// OWNER: market team. Validation for brand.add (bring-your-own or hand-written brands).
// Every object is strict: an unknown key ("fnnel", "purchaseRate") is rejected instead of silently
// dropped. Profiles (funnel, creatives, meta, ...) are deep partials of the full shapes in
// brand-schema.ts; complete.ts merges them onto vertical defaults and re-validates the result.
import { z } from "zod";
import { PROFILE_INPUT_SCHEMAS } from "./brand-schema.ts";

const intent = z.enum(["transactional", "commercial", "informational", "navigational", "local"]);
const matchType = z.enum(["exact", "phrase", "broad"]);
const unit = z.number().min(0).max(1);
const money = z.number().min(0).max(10_000_000);

export const KeywordInputSchema = z.strictObject({
  text: z.string().trim().min(1).max(80),
  monthlyVolume: z.number().min(0).max(100_000_000).optional(),
  lowTopBid: z.number().min(0).max(5000).optional(),
  highTopBid: z.number().min(0).max(5000).optional(),
  competition: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  competitionIndex: z.number().min(0).max(100).optional(),
  intent: intent.optional(),
  branded: z.boolean().optional(),
  competitorBrand: z.string().max(60).optional(),
  theme: z.string().max(80).optional(),
  seasonality: z.array(z.number().min(0).max(50)).length(12).optional(),
  lpRelevance: unit.optional(),
  expectedCtr: unit.optional(),
  cvrMult: z.number().min(0).max(20).optional(),
  variants: z
    .array(z.strictObject({ query: z.string().min(1).max(120), relevance: unit, share: z.number().min(0).max(1), minMatch: matchType, waste: z.string().max(80).optional() }))
    .max(50)
    .optional(),
});

export const CompetitorInputSchema = z.strictObject({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(100),
  domain: z.string().min(1).max(200),
  aggressiveness: unit,
  monthlyBudget: z.strictObject({ meta: money, google: money }),
  positioning: z.enum(["price", "premium", "convenience", "brand", "local"]),
  bidsOnYourBrand: z.boolean(),
  overlap: unit,
});

const ProductInputSchema = z.strictObject({
  sku: z.string().min(1).max(50),
  title: z.string().min(1).max(150),
  description: z.string().max(5000).default(""),
  price: money,
  salePrice: money.optional(),
  availability: z.enum(["in_stock", "out_of_stock", "preorder", "backorder"]).default("in_stock"),
  gtin: z.string().regex(/^\d{8,14}$/, "GTIN must be 8-14 digits").optional(),
  brand: z.string().max(70).default(""),
  googleProductCategory: z.string().max(300).default(""),
  productType: z.string().max(750).default(""),
  condition: z.enum(["new", "refurbished", "used"]).default("new"),
  image: z.string().max(500).default("/brands/_generic/product.svg"),
  popularity: z.number().min(0).max(100).default(1),
  margin: unit.default(0.5),
  attributes: z.record(z.string().max(50), z.string().max(200)).optional(),
});

export const BrandInputSchema = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{1,59}$/, "Use 2-60 lowercase letters, numbers, - or _")
    .optional(),
  name: z.string().trim().min(1).max(100),
  source: z.enum(["fictional", "byo"]).default("byo"),
  vertical: z.string().trim().min(1).max(60),
  description: z.string().max(2000).default(""),
  website: z
    .string()
    .trim()
    .max(300)
    .refine((s) => s === "" || /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(s), "Enter a valid URL, starting with http:// or https://")
    .default(""),
  aov: z.number().positive().max(10_000_000),
  templateId: z.string().max(60).optional(),
  businessModel: z.enum(["ecommerce", "subscription_ecommerce", "lead_gen", "local_service", "local_venue", "saas", "app", "info_product"]).optional(),
  primaryConversion: z.enum(["purchase", "lead", "call", "install", "subscription", "booking", "trial", "order"]).optional(),
  economics: PROFILE_INPUT_SCHEMAS.economics,
  catalog: z.array(ProductInputSchema).max(500).optional(),
  competitors: z.array(CompetitorInputSchema).max(20).optional(),
  google: z
    .strictObject({
      locationCode: z.number().int().positive().optional(),
      locationName: z.string().max(120).optional(),
      languageCode: z.string().max(10).optional(),
      keywords: z.array(KeywordInputSchema).max(1000).optional(),
      wasteThemes: z.array(z.object({ modifier: z.string().min(1).max(40), reason: z.string().max(80), relevance: unit })).max(30).optional(),
      suggestedNegatives: z.array(z.string().max(80)).max(200).optional(),
      phraseSuffixes: z.array(z.string().max(40)).max(20).optional(),
      display: z.strictObject({ cpm: z.number().positive().max(1000), ctr: unit, cvr: unit }).optional(),
      youtube: z.strictObject({ cpv: z.number().positive().max(100), viewRate: unit, cpm: z.number().positive().max(1000), ctr: unit }).optional(),
      shopping: z.strictObject({ ctr: unit, cpc: z.number().positive().max(1000), cvr: unit }).nullable().optional(),
      demandGen: z.strictObject({ cpm: z.number().positive().max(1000), ctr: unit, cvr: unit }).optional(),
      typicalImpressionShare: unit.optional(),
    })
    .optional(),
  meta: PROFILE_INPUT_SCHEMAS.meta,
  identity: PROFILE_INPUT_SCHEMAS.identity,
  landingPage: PROFILE_INPUT_SCHEMAS.landingPage,
  funnel: PROFILE_INPUT_SCHEMAS.funnel,
  conversionLag: PROFILE_INPUT_SCHEMAS.conversionLag,
  seasonality: PROFILE_INPUT_SCHEMAS.seasonality,
  creatives: PROFILE_INPUT_SCHEMAS.creatives,
  policy: PROFILE_INPUT_SCHEMAS.policy,
  /** Market conditions are always re-initialized by brand.add; accepted (and ignored) so a full brand can round-trip. */
  market: z.unknown().optional(),
  dataSource: z
    .strictObject({
      provider: z.enum(["dataforseo", "manual"]),
      fetchedAt: z.string().max(40).default(""),
      locationCode: z.number().int().positive().optional(),
      endpoints: z.array(z.string().max(200)).max(50).optional(),
      costUsd: z.number().min(0).max(10_000).optional(),
    })
    .optional(),
});

export type BrandInput = z.infer<typeof BrandInputSchema>;
