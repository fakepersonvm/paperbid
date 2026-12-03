// OWNER: google-spec. Assets (formerly "extensions"): sitelinks, callouts, structured snippets, images, business name & logo,
// call, lead form, price, promotion, location, app.
// Sources: SOURCES.sitelinks, SOURCES.callouts, SOURCES.structuredSnippets, SOURCES.imageAssets, SOURCES.callAssets,
// SOURCES.leadForms, SOURCES.priceAssets, SOURCES.promotionAssets, SOURCES.accountLimits. Verified 2026-11.

import type { GoogleAssetType, GoogleCampaignType } from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

export interface AssetTypeSpec {
  type: GoogleAssetType;
  /** Name in Assets table "Asset type" column & "+ Add asset" menu. */
  label: string;
  /** Levels where it can be linked. */
  levels: Array<"CUSTOMER" | "CAMPAIGN" | "AD_GROUP">;
  campaignTypes: GoogleCampaignType[];
  /** Max linked per level (per campaign/ad group/account). */
  maxPerLevel: number | null;
  /** Minimum linked before it can serve (e.g. sitelinks need 2). */
  minToServe: number;
  cite: Cited;
}

const SEARCHY: GoogleCampaignType[] = ["SEARCH", "PERFORMANCE_MAX"];

export const ASSET_TYPES: Partial<Record<GoogleAssetType, AssetTypeSpec>> = {
  SITELINK: { type: "SITELINK", label: "Sitelink", levels: ["CUSTOMER", "CAMPAIGN", "AD_GROUP"], campaignTypes: [...SEARCHY, "DEMAND_GEN", "VIDEO"], maxPerLevel: 20, minToServe: 2, cite: { source: "sitelinks", verified: VERIFIED } },
  CALLOUT: { type: "CALLOUT", label: "Callout", levels: ["CUSTOMER", "CAMPAIGN", "AD_GROUP"], campaignTypes: SEARCHY, maxPerLevel: 20, minToServe: 2, cite: { source: "callouts", verified: VERIFIED } },
  STRUCTURED_SNIPPET: { type: "STRUCTURED_SNIPPET", label: "Structured snippet", levels: ["CUSTOMER", "CAMPAIGN", "AD_GROUP"], campaignTypes: SEARCHY, maxPerLevel: 20, minToServe: 1, cite: { source: "structuredSnippets", verified: VERIFIED } },
  IMAGE: { type: "IMAGE", label: "Image", levels: ["CUSTOMER", "CAMPAIGN", "AD_GROUP"], campaignTypes: SEARCHY, maxPerLevel: 20, minToServe: 1, cite: { source: "imageAssets", verified: VERIFIED } },
  CALL: { type: "CALL", label: "Call", levels: ["CUSTOMER", "CAMPAIGN", "AD_GROUP"], campaignTypes: [...SEARCHY, "DEMAND_GEN"], maxPerLevel: 1, minToServe: 1, cite: { source: "callAssets", verified: VERIFIED } },
  LEAD_FORM: { type: "LEAD_FORM", label: "Lead form", levels: ["CAMPAIGN"], campaignTypes: [...SEARCHY, "DEMAND_GEN", "VIDEO"], maxPerLevel: 1, minToServe: 1, cite: { source: "leadForms", verified: VERIFIED } },
  PRICE: { type: "PRICE", label: "Price", levels: ["CUSTOMER", "CAMPAIGN", "AD_GROUP"], campaignTypes: SEARCHY, maxPerLevel: 20, minToServe: 1, cite: { source: "priceAssets", verified: VERIFIED } },
  PROMOTION: { type: "PROMOTION", label: "Promotion", levels: ["CUSTOMER", "CAMPAIGN", "AD_GROUP"], campaignTypes: [...SEARCHY, "SHOPPING"], maxPerLevel: 20, minToServe: 1, cite: { source: "promotionAssets", verified: VERIFIED } },
  LOCATION: { type: "LOCATION", label: "Location", levels: ["CUSTOMER", "CAMPAIGN"], campaignTypes: [...SEARCHY, "DEMAND_GEN", "VIDEO", "DISPLAY"], maxPerLevel: 20, minToServe: 1, cite: { source: "accountLimits", verified: VERIFIED, note: "Location asset sets: 20 per campaign" } },
  MOBILE_APP: { type: "MOBILE_APP", label: "App", levels: ["CUSTOMER", "CAMPAIGN", "AD_GROUP"], campaignTypes: ["SEARCH"], maxPerLevel: 1, minToServe: 1, cite: { source: "accountLimits", verified: VERIFIED } },
};

/** Business name & business logo assets (Search, PMax, Demand Gen). */
export const BRAND_ASSETS = {
  businessNameMaxChars: 25,
  /** Business name must match the domain or the advertiser-verified legal name; no extra symbols/promo text. */
  businessNameRule: "Must match your domain name or your legally verified business name",
  logo: { ratio: [1, 1] as const, minimum: [128, 128] as const, recommended: [1200, 1200] as const },
  cite: { source: "pmaxText", verified: VERIFIED } satisfies Cited,
} as const;

export const SITELINK_LIMITS = {
  linkTextMaxChars: 25,
  descriptionLineMaxChars: 35,
  /** Both description lines are required if either is filled. */
  descriptionsBothOrNone: true,
  /** Up to 8 (desktop) / 8 (mobile carousel) can show; need ≥2 to serve; recommend ≥4. */
  maxShown: 8,
  recommendedMin: 4,
  /** Sitelink final URLs must be unique among sitelinks in the same set. */
  uniqueUrls: true,
  cite: { source: "sitelinks", verified: VERIFIED } satisfies Cited,
} as const;

export const CALLOUT_LIMITS = { textMaxChars: 25, recommendedMin: 4, maxShown: 10, cite: { source: "callouts", verified: VERIFIED } satisfies Cited } as const;

export const STRUCTURED_SNIPPET_LIMITS = {
  valueMaxChars: 25,
  minValues: 3,
  maxValues: 10,
  /** Predefined headers (English). */
  headers: ["Amenities", "Brands", "Courses", "Degree programs", "Destinations", "Featured hotels", "Insurance coverage", "Models", "Neighborhoods", "Service catalog", "Shows", "Styles", "Types"] as const,
  cite: { source: "structuredSnippets", verified: VERIFIED } satisfies Cited,
} as const;

export const PRICE_LIMITS = {
  headerMaxChars: 25,
  descriptionMaxChars: 25,
  minItems: 3,
  maxItems: 8,
  types: ["BRANDS", "EVENTS", "LOCATIONS", "NEIGHBORHOODS", "PRODUCT_CATEGORIES", "PRODUCT_TIERS", "SERVICES", "SERVICE_CATEGORIES", "SERVICE_TIERS"] as const,
  qualifiers: ["FROM", "UP_TO", "AVERAGE"] as const,
  cite: { source: "priceAssets", verified: VERIFIED } satisfies Cited,
} as const;

export const PROMOTION_LIMITS = {
  itemMaxChars: 20,
  promoCodeMaxChars: 15,
  /** Either percent off or money off is required (not both). */
  discountRequired: true,
  occasions: [
    "NEW_YEARS", "VALENTINES_DAY", "EASTER", "MOTHERS_DAY", "FATHERS_DAY", "LABOR_DAY", "BACK_TO_SCHOOL", "HALLOWEEN",
    "BLACK_FRIDAY", "CYBER_MONDAY", "CHRISTMAS", "BOXING_DAY", "INDEPENDENCE_DAY", "NATIONAL_DAY", "END_OF_SEASON",
    "WINTER_SALE", "SUMMER_SALE", "FALL_SALE", "SPRING_SALE", "RAMADAN", "EID_AL_FITR", "EID_AL_ADHA", "SINGLES_DAY",
    "WOMENS_DAY", "HOLI", "PARENTS_DAY", "ST_NICHOLAS_DAY", "CARNIVAL", "EPIPHANY", "ROSH_HASHANAH", "PASSOVER",
    "HANUKKAH", "DIWALI", "NAVRATRI", "SONGKRAN", "YEAR_END_GIFT",
  ] as const,
  cite: { source: "promotionAssets", verified: VERIFIED } satisfies Cited,
} as const;

export const LEAD_FORM_LIMITS = {
  businessNameMaxChars: 30,
  headlineMaxChars: 30,
  descriptionMaxChars: 200,
  callToActionDescriptionMaxChars: 30,
  postSubmitHeadlineMaxChars: 30,
  postSubmitDescriptionMaxChars: 200,
  customQuestionsMax: 10,
  /** Requires a privacy policy URL and accepted lead form terms. */
  requiresPrivacyPolicy: true,
  /** Lead form data is kept for 30 days in Google Ads for download. */
  leadRetentionDays: 30,
  /** Lead forms are not available for some sensitive verticals or accounts without good policy history. */
  cite: { source: "leadForms", verified: VERIFIED } satisfies Cited,
} as const;

export const CALL_ASSET_LIMITS = {
  /** Calls longer than this count as conversions by default. */
  defaultCallLengthSeconds: 60,
  /** Phone number must be verified (simulated: always passes unless policy topic "UNVERIFIED_PHONE_NUMBER"). */
  verificationRequired: true,
  cite: { source: "callAssets", verified: VERIFIED } satisfies Cited,
} as const;

/** Search image assets. */
export const SEARCH_IMAGE_ASSET_LIMITS = {
  /** Square 1:1 required, landscape 1.91:1 optional; up to 20 per level. */
  requiredRatios: ["SQUARE"] as const,
  optionalRatios: ["LANDSCAPE"] as const,
  max: 20,
  /** Account must be in good standing and campaign must have served for 28 days (historic rule; sim: 0). */
  eligibilityRule: "Account must have a history of policy compliance",
  cite: { source: "imageAssets", verified: VERIFIED } satisfies Cited,
} as const;

/** Asset performance labels (asset reporting). */
export const ASSET_PERFORMANCE_LABELS = {
  PENDING: "Pending",
  LEARNING: "Learning",
  LOW: "Low",
  GOOD: "Good",
  BEST: "Best",
  UNRATED: "Unrated",
} as const;

/** Asset source labels shown in the Assets table ("Source"). */
export const ASSET_SOURCE_LABELS = {
  ADVERTISER: "Advertiser",
  AUTOMATICALLY_CREATED: "Automatically created",
  AI_GENERATED: "Created by Google AI",
} as const;
