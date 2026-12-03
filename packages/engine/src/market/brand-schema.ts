// OWNER: market team. Structural zod schemas for every FullBrand profile (types.ts).
//
// brand.add accepts each profile as a deep-partial (any subset of fields, at any depth); complete.ts
// deep-merges it onto the vertical defaults, then `validateFullBrand` checks the merged result against
// these strict schemas. A brand stored in SimState therefore always has the shape delivery code reads
// (e.g. `brand.funnel.steps.find(...)`, `brand.creatives.images.find(...)`), and one bad BYO payload
// can't brick a workspace's clock.
import { z } from "zod";
import { isIanaTimeZone } from "../core/time.ts";
import type {
  BrandEconomics,
  BrandIdentity,
  ConversionFunnel,
  ConversionLag,
  CreativeLibrary,
  LandingPage,
  MetaProfile,
  PolicyProfile,
  Seasonality,
} from "./types.ts";

const unit = z.number().min(0).max(1);
const positive = z.number().positive();
const nonneg = z.number().min(0);
const money = z.number().min(0).max(10_000_000);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex color like #1F3A34");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const IdentitySchema = z.strictObject({
  businessName: z.string().trim().min(1).max(25),
  tagline: z.string().max(120),
  colors: z.strictObject({ primary: hex, secondary: hex, accent: hex }),
  logo: z.string().min(1).max(500),
  pageName: z.string().trim().min(1).max(100),
  instagramHandle: z.string().max(60),
  domain: z.string().min(1).max(200),
  phone: z.string().max(40).optional(),
  address: z.strictObject({ city: z.string().max(80), region: z.string().max(80), postalCode: z.string().max(20), country: z.literal("US") }).optional(),
  timezone: z.string().max(64).refine(isIanaTimeZone, "Choose a valid time zone, e.g. America/Chicago").optional(),
});

export const EconomicsSchema = z.strictObject({
  aov: z.number().positive().max(10_000_000),
  grossMargin: unit,
  ltv: money,
  repeatRate: unit,
  leadToCustomerRate: unit.optional(),
  leadValue: money.optional(),
  breakEvenCpa: money,
  targetRoas: z.number().min(0).max(100).nullable(),
});

export const LandingPageSchema = z.strictObject({
  url: z.string().max(500),
  quality: z.number().min(1).max(10),
  loadTimeSec: z.number().min(0.2).max(30),
  mobileFriendly: z.boolean(),
  bounceRate: unit,
  hasPixel: z.boolean(),
  hasGoogleTag: z.boolean(),
});

const FunnelStepSchema = z.strictObject({
  event: z.string().trim().min(1).max(50),
  googleCategory: z.string().trim().min(1).max(50),
  /** Cumulative share of link clicks reaching this step (0-1). */
  rate: unit,
});

export const FunnelSchema = z.strictObject({
  steps: z
    .array(FunnelStepSchema)
    .min(1, "A funnel needs at least one step")
    .max(20)
    .refine((s) => new Set(s.map((x) => x.event)).size === s.length, "Each funnel event can appear only once"),
  /** Click-to-conversion rates. Above 60% isn't a real funnel. */
  metaCvr: z.number().min(0).max(0.6),
  searchCvr: z.number().min(0).max(0.6),
  brandSearchCvr: z.number().min(0).max(0.8),
  callShare: unit,
  downstream: z.strictObject({ name: z.string().min(1).max(80), rateOfPrimary: unit, lagDays: z.number().int().min(0).max(365) }).optional(),
});

export const ConversionLagSchema = z.strictObject({
  byDay: z
    .array(unit)
    .min(1)
    .max(90)
    .refine((a) => a.reduce((x, y) => x + y, 0) > 0, "byDay must have at least one non-zero share"),
  medianDays: z.number().int().min(0).max(90),
  sameSessionShare: unit,
});

const SeasonalEventSchema = z.strictObject({
  name: z.string().min(1).max(80),
  from: isoDate,
  to: isoDate,
  demandMult: z.number().min(0).max(20),
  costMult: z.number().min(0).max(20),
});

export const SeasonalitySchema = z.strictObject({
  monthly: z.array(z.number().min(0).max(20)).length(12, "monthly needs 12 values (Jan..Dec)"),
  weekday: z.array(z.number().min(0).max(20)).length(7, "weekday needs 7 values (Sun..Sat)"),
  hourly: z
    .array(unit)
    .length(24, "hourly needs 24 values")
    .refine((a) => a.reduce((x, y) => x + y, 0) > 0, "hourly must have at least one non-zero share"),
  q4Sensitivity: unit,
  events: z.array(SeasonalEventSchema).max(50),
});

const AdCopySchema = z.strictObject({
  text: z.string().trim().min(1).max(2200),
  angle: z.string().max(40),
  policyRisk: z.boolean().optional(),
  note: z.string().max(300).optional(),
});

const ImageAssetSchema = z.strictObject({
  id: z.string().min(1).max(120),
  path: z.string().min(1).max(500),
  kind: z.enum(["logo", "product", "lifestyle", "promo"]),
  aspect: z.enum(["1:1", "4:5", "9:16", "1.91:1"]),
  width: z.number().int().positive().max(10_000),
  height: z.number().int().positive().max(10_000),
  alt: z.string().max(300),
  strength: unit,
});

export const CreativesSchema = z.strictObject({
  images: z.array(ImageAssetSchema).min(1).max(100),
  primaryTexts: z.array(AdCopySchema).min(1).max(100),
  headlines: z.array(AdCopySchema).min(1).max(100),
  descriptions: z.array(AdCopySchema).min(1).max(100),
  longHeadlines: z.array(z.string().max(200)).max(50),
  ctas: z.array(z.string().min(1).max(40)).min(1).max(30),
  sitelinks: z.array(z.strictObject({ text: z.string().max(60), description1: z.string().max(60), description2: z.string().max(60), path: z.string().max(300) })).max(30),
  callouts: z.array(z.string().max(60)).max(30),
  structuredSnippets: z.array(z.strictObject({ header: z.string().max(40), values: z.array(z.string().max(60)).max(20) })).max(10),
});

const PLACEMENTS = [
  "facebook_feed", "facebook_profile_feed", "facebook_marketplace", "facebook_video_feeds", "facebook_right_column", "facebook_stories",
  "facebook_reels", "facebook_search", "instagram_feed", "instagram_profile_feed", "instagram_explore", "instagram_stories",
  "instagram_reels", "threads_feed", "messenger_inbox", "messenger_stories", "audience_network",
] as const;
const OBJECTIVES = ["OUTCOME_AWARENESS", "OUTCOME_TRAFFIC", "OUTCOME_ENGAGEMENT", "OUTCOME_LEADS", "OUTCOME_APP_PROMOTION", "OUTCOME_SALES"] as const;

const AffinitySchema = z.strictObject({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(120),
  kind: z.enum(["interest", "behavior", "demographic"]),
  path: z.string().max(300),
  sizeLower: nonneg,
  sizeUpper: nonneg,
  affinity: z.number().min(0).max(10),
});

export const MetaProfileSchema = z.strictObject({
  homeCountryAdults: positive,
  countries: z.array(z.strictObject({ code: z.string().length(2), name: z.string().max(80), adults: nonneg, cpmMult: z.number().min(0).max(20) })).min(1).max(250),
  regions: z.array(z.strictObject({ country: z.string().length(2), key: z.string().max(20), name: z.string().max(80), adults: nonneg })).max(500),
  localRadius: z.strictObject({ miles: z.number().positive().max(500), adults: nonneg }).optional(),
  ageGender: z
    .array(z.strictObject({ age: z.enum(["18-24", "25-34", "35-44", "45-54", "55-64", "65+"]), female: unit, male: unit }))
    .min(1)
    .max(6),
  interests: z.array(AffinitySchema).max(200),
  behaviors: z.array(AffinitySchema).max(200),
  byPlacement: z.record(z.enum(PLACEMENTS), z.strictObject({ cpm: z.number().min(0).max(1000), ctr: unit, deliveryShare: unit })),
  byObjective: z.record(z.enum(OBJECTIVES), z.strictObject({ cpmMult: z.number().min(0).max(20), ctrMult: z.number().min(0).max(20), cvrMult: z.number().min(0).max(20), result: z.string().max(80) })),
  baseCpm: z.number().positive().max(1000),
  baseCtr: unit,
  creativeFatigue: z.strictObject({
    frequencyThreshold: z.number().min(0).max(100),
    ctrDecayPerFrequency: unit,
    minMultiplier: unit,
    recoveryHalfLifeDays: z.number().min(0).max(365),
  }),
  app: z.strictObject({ storeUrlIos: z.string().max(500), storeUrlAndroid: z.string().max(500), clickToInstallRate: unit, cpiBaseline: money }).optional(),
});

export const PolicySchema = z.strictObject({
  risk: z.enum(["low", "medium", "high"]),
  metaSpecialAdCategories: z.array(z.enum(["NONE", "HOUSING", "EMPLOYMENT", "FINANCIAL_PRODUCTS_SERVICES", "ISSUES_ELECTIONS_POLITICS"])).max(5),
  notes: z.array(z.string().max(500)).max(50),
  riskyPhrases: z.array(z.string().min(1).max(80)).max(100),
  googlePolicies: z.array(z.string().max(120)).max(50),
  metaPolicies: z.array(z.string().max(120)).max(50),
  requiresVerification: z.boolean(),
});

/** Profiles brand.add accepts as deep partials and merges onto vertical defaults. */
export const PROFILE_SCHEMAS = {
  identity: IdentitySchema,
  economics: EconomicsSchema,
  landingPage: LandingPageSchema,
  funnel: FunnelSchema,
  conversionLag: ConversionLagSchema,
  seasonality: SeasonalitySchema,
  creatives: CreativesSchema,
  meta: MetaProfileSchema,
  policy: PolicySchema,
} as const;
export type ProfileKey = keyof typeof PROFILE_SCHEMAS;

// Compile-time drift guard: each schema's output must be assignable to the profile type it validates.
type Assignable<A, B> = [A] extends [B] ? true : false;
const drift: {
  identity: Assignable<z.infer<typeof IdentitySchema>, BrandIdentity>;
  economics: Assignable<z.infer<typeof EconomicsSchema>, BrandEconomics>;
  landingPage: Assignable<z.infer<typeof LandingPageSchema>, LandingPage>;
  funnel: Assignable<z.infer<typeof FunnelSchema>, ConversionFunnel>;
  conversionLag: Assignable<z.infer<typeof ConversionLagSchema>, ConversionLag>;
  seasonality: Assignable<z.infer<typeof SeasonalitySchema>, Seasonality>;
  creatives: Assignable<z.infer<typeof CreativesSchema>, CreativeLibrary>;
  meta: Assignable<z.infer<typeof MetaProfileSchema>, MetaProfile>;
  policy: Assignable<z.infer<typeof PolicySchema>, PolicyProfile>;
} = { identity: true, economics: true, landingPage: true, funnel: true, conversionLag: true, seasonality: true, creatives: true, meta: true, policy: true };
void drift;

/** Recursively make every object field optional (arrays and records keep their full element shape:
 * a provided array replaces the default wholesale). Strict objects stay strict, so typos are rejected. */
export function deepPartial(schema: z.ZodType): z.ZodType {
  if (schema instanceof z.ZodObject) {
    const shape: Record<string, z.ZodType> = {};
    for (const [k, v] of Object.entries(schema.shape as Record<string, z.ZodType>)) shape[k] = deepPartial(unwrapOptional(v)).optional();
    return schema.def.catchall instanceof z.ZodNever ? z.strictObject(shape) : z.looseObject(shape);
  }
  if (schema instanceof z.ZodRecord) {
    return z.partialRecord(schema.def.keyType as z.ZodEnum, deepPartial(schema.def.valueType as z.ZodType));
  }
  if (schema instanceof z.ZodNullable) return deepPartial(schema.def.innerType as z.ZodType).nullable();
  return schema;
}

function unwrapOptional(s: z.ZodType): z.ZodType {
  return s instanceof z.ZodOptional ? (s.def.innerType as z.ZodType) : s;
}

/** Deep-partial input schemas for brand.add. */
export const PROFILE_INPUT_SCHEMAS = Object.fromEntries(Object.entries(PROFILE_SCHEMAS).map(([k, v]) => [k, deepPartial(v).optional()])) as unknown as Record<ProfileKey, z.ZodType>;

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Merge `patch` onto `base`: objects merge key by key, arrays and scalars replace, undefined keeps base. */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (patch === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(patch)) return structuredClone(patch) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : structuredClone(v);
  }
  return out as T;
}

export interface ProfileIssue {
  /** e.g. "funnel.steps.0.rate" */
  path: string;
  message: string;
}

/** Validate every merged profile of a brand. Returns the first issue, or null when the brand is sound. */
export function validateProfiles(brand: Record<string, unknown>): ProfileIssue | null {
  for (const [key, schema] of Object.entries(PROFILE_SCHEMAS)) {
    const r = schema.safeParse(brand[key]);
    if (!r.success) {
      const issue = r.error.issues[0]!;
      return { path: [key, ...issue.path.map(String)].join("."), message: issue.message };
    }
  }
  return null;
}
