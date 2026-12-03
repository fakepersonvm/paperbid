// OWNER: google-spec. Targeting: locations, languages, devices, ad schedule, demographics, audience segments, content.
// Sources: SOURCES.locationOptions, SOURCES.adSchedule, SOURCES.audienceSegments, SOURCES.targetingObservation,
// SOURCES.customerMatch, SOURCES.bidAdjustments. Geo/language ids are real Google Ads geo/language constant ids
// (developers.google.com/google-ads/api/data/geotargets, /codes-formats#languages). Verified 2026-11.

import type { Device, GoogleAgeRange, GoogleGender, GoogleIncomeRange, GoogleParentalStatus } from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

export const LOCATION_OPTIONS = {
  positive: [
    { id: "PRESENCE_OR_INTEREST", label: "Presence or interest: People in, regularly in, or who've shown interest in your included locations (recommended)" },
    { id: "PRESENCE", label: "Presence: People in or regularly in your included locations" },
  ],
  negative: [{ id: "PRESENCE", label: "Presence: People in your excluded locations (recommended)" }],
  default: "PRESENCE_OR_INTEREST",
  /** PMax/Demand Gen/AI Max default to presence-or-interest too. */
  cite: { source: "locationOptions", verified: VERIFIED } satisfies Cited,
} as const;

export interface GeoTarget {
  id: number;
  name: string;
  canonicalName: string;
  type: "Country" | "State" | "City" | "DMA Region" | "Postal Code" | "County";
  countryCode: string;
  /** Rough share of US search demand (for delivery). */
  populationWeight: number;
}

/** Subset of real geo target constants (US-centric). Delivery/market can extend with more. */
export const GEO_TARGETS: readonly GeoTarget[] = [
  { id: 2840, name: "United States", canonicalName: "United States", type: "Country", countryCode: "US", populationWeight: 1 },
  { id: 2124, name: "Canada", canonicalName: "Canada", type: "Country", countryCode: "CA", populationWeight: 0.11 },
  { id: 2826, name: "United Kingdom", canonicalName: "United Kingdom", type: "Country", countryCode: "GB", populationWeight: 0.2 },
  { id: 2036, name: "Australia", canonicalName: "Australia", type: "Country", countryCode: "AU", populationWeight: 0.08 },
  { id: 2276, name: "Germany", canonicalName: "Germany", type: "Country", countryCode: "DE", populationWeight: 0.25 },
  { id: 2484, name: "Mexico", canonicalName: "Mexico", type: "Country", countryCode: "MX", populationWeight: 0.3 },
  { id: 21137, name: "California", canonicalName: "California,United States", type: "State", countryCode: "US", populationWeight: 0.118 },
  { id: 21176, name: "Texas", canonicalName: "Texas,United States", type: "State", countryCode: "US", populationWeight: 0.09 },
  { id: 21142, name: "Florida", canonicalName: "Florida,United States", type: "State", countryCode: "US", populationWeight: 0.067 },
  { id: 21167, name: "New York", canonicalName: "New York,United States", type: "State", countryCode: "US", populationWeight: 0.058 },
  { id: 21164, name: "Illinois", canonicalName: "Illinois,United States", type: "State", countryCode: "US", populationWeight: 0.038 },
  { id: 21171, name: "Pennsylvania", canonicalName: "Pennsylvania,United States", type: "State", countryCode: "US", populationWeight: 0.039 },
  { id: 21168, name: "Ohio", canonicalName: "Ohio,United States", type: "State", countryCode: "US", populationWeight: 0.035 },
  { id: 21143, name: "Georgia", canonicalName: "Georgia,United States", type: "State", countryCode: "US", populationWeight: 0.033 },
  { id: 21180, name: "Washington", canonicalName: "Washington,United States", type: "State", countryCode: "US", populationWeight: 0.023 },
  { id: 21136, name: "Arizona", canonicalName: "Arizona,United States", type: "State", countryCode: "US", populationWeight: 0.022 },
  { id: 21138, name: "Colorado", canonicalName: "Colorado,United States", type: "State", countryCode: "US", populationWeight: 0.017 },
  { id: 1014221, name: "Los Angeles", canonicalName: "Los Angeles,California,United States", type: "City", countryCode: "US", populationWeight: 0.012 },
  { id: 1023191, name: "New York", canonicalName: "New York,New York,United States", type: "City", countryCode: "US", populationWeight: 0.025 },
  { id: 1016367, name: "Chicago", canonicalName: "Chicago,Illinois,United States", type: "City", countryCode: "US", populationWeight: 0.008 },
  { id: 1026481, name: "Houston", canonicalName: "Houston,Texas,United States", type: "City", countryCode: "US", populationWeight: 0.007 },
  { id: 1026339, name: "Dallas", canonicalName: "Dallas,Texas,United States", type: "City", countryCode: "US", populationWeight: 0.004 },
  { id: 1026201, name: "Austin", canonicalName: "Austin,Texas,United States", type: "City", countryCode: "US", populationWeight: 0.003 },
  { id: 1015116, name: "Miami", canonicalName: "Miami,Florida,United States", type: "City", countryCode: "US", populationWeight: 0.0014 },
  { id: 1014044, name: "San Francisco", canonicalName: "San Francisco,California,United States", type: "City", countryCode: "US", populationWeight: 0.0026 },
  { id: 1027744, name: "Seattle", canonicalName: "Seattle,Washington,United States", type: "City", countryCode: "US", populationWeight: 0.0022 },
  { id: 1014895, name: "Denver", canonicalName: "Denver,Colorado,United States", type: "City", countryCode: "US", populationWeight: 0.0021 },
  { id: 1013962, name: "Phoenix", canonicalName: "Phoenix,Arizona,United States", type: "City", countryCode: "US", populationWeight: 0.0049 },
  { id: 1015254, name: "Atlanta", canonicalName: "Atlanta,Georgia,United States", type: "City", countryCode: "US", populationWeight: 0.0015 },
];

export interface LanguageSpec {
  id: number;
  code: string;
  name: string;
}

/** Real language constant ids. "All languages" = no language criteria. */
export const LANGUAGES: readonly LanguageSpec[] = [
  { id: 1000, code: "en", name: "English" },
  { id: 1003, code: "es", name: "Spanish" },
  { id: 1002, code: "fr", name: "French" },
  { id: 1001, code: "de", name: "German" },
  { id: 1004, code: "it", name: "Italian" },
  { id: 1014, code: "pt", name: "Portuguese" },
  { id: 1017, code: "zh_CN", name: "Chinese (simplified)" },
  { id: 1005, code: "ja", name: "Japanese" },
  { id: 1012, code: "ko", name: "Korean" },
  { id: 1040, code: "vi", name: "Vietnamese" },
  { id: 1019, code: "ar", name: "Arabic" },
  { id: 1023, code: "hi", name: "Hindi" },
];

export const DEVICES: ReadonlyArray<{ id: Device; label: string }> = [
  { id: "MOBILE", label: "Mobile phones" },
  { id: "DESKTOP", label: "Computers" },
  { id: "TABLET", label: "Tablets" },
  { id: "CONNECTED_TV", label: "TV screens" },
];

export const AD_SCHEDULE_RULES = {
  /** Up to 6 time periods per day. */
  maxPeriodsPerDay: 6,
  minuteIncrements: [0, 15, 30, 45] as const,
  /** Ad schedule runs in the account time zone. */
  timeZone: "ACCOUNT",
  /** App campaigns don't support ad scheduling. */
  unsupportedCampaignTypes: ["APP"] as const,
  cite: { source: "adSchedule", verified: VERIFIED } satisfies Cited,
} as const;

export const AGE_RANGES: ReadonlyArray<{ id: GoogleAgeRange; label: string }> = [
  { id: "AGE_RANGE_18_24", label: "18 - 24" },
  { id: "AGE_RANGE_25_34", label: "25 - 34" },
  { id: "AGE_RANGE_35_44", label: "35 - 44" },
  { id: "AGE_RANGE_45_54", label: "45 - 54" },
  { id: "AGE_RANGE_55_64", label: "55 - 64" },
  { id: "AGE_RANGE_65_UP", label: "65+" },
  { id: "AGE_RANGE_UNDETERMINED", label: "Unknown" },
];

export const GENDERS: ReadonlyArray<{ id: GoogleGender; label: string }> = [
  { id: "FEMALE", label: "Female" },
  { id: "MALE", label: "Male" },
  { id: "UNDETERMINED", label: "Unknown" },
];

export const PARENTAL_STATUSES: ReadonlyArray<{ id: GoogleParentalStatus; label: string }> = [
  { id: "PARENT", label: "Parent" },
  { id: "NOT_A_PARENT", label: "Not a parent" },
  { id: "UNDETERMINED", label: "Unknown" },
];

export const INCOME_RANGES: ReadonlyArray<{ id: GoogleIncomeRange; label: string }> = [
  { id: "INCOME_RANGE_90_UP", label: "Top 10%" },
  { id: "INCOME_RANGE_80_90", label: "11 - 20%" },
  { id: "INCOME_RANGE_70_80", label: "21 - 30%" },
  { id: "INCOME_RANGE_60_70", label: "31 - 40%" },
  { id: "INCOME_RANGE_50_60", label: "41 - 50%" },
  { id: "INCOME_RANGE_0_50", label: "Lower 50%" },
  { id: "INCOME_RANGE_UNDETERMINED", label: "Unknown" },
];

export interface AudienceSegmentSpec {
  /** Stable sim id like "affinity:80101". Numbers mirror Google's user interest ids where known. */
  id: string;
  type: "AFFINITY" | "IN_MARKET" | "LIFE_EVENT" | "DETAILED_DEMOGRAPHIC";
  path: string[];
  /** US reach estimate (people) for audience size estimates. */
  sizeUs: number;
}

/** Representative subset of Google's audience segment taxonomy ("Browse" tree in the audience picker). */
export const AUDIENCE_SEGMENTS: readonly AudienceSegmentSpec[] = [
  // Affinity — "What their interests and habits are"
  { id: "affinity:80101", type: "AFFINITY", path: ["Sports & Fitness", "Health & Fitness Buffs"], sizeUs: 52_000_000 },
  { id: "affinity:80102", type: "AFFINITY", path: ["Sports & Fitness", "Outdoor Enthusiasts"], sizeUs: 38_000_000 },
  { id: "affinity:80103", type: "AFFINITY", path: ["Food & Dining", "Cooking Enthusiasts"], sizeUs: 61_000_000 },
  { id: "affinity:80104", type: "AFFINITY", path: ["Food & Dining", "Foodies"], sizeUs: 47_000_000 },
  { id: "affinity:80105", type: "AFFINITY", path: ["Beauty & Wellness", "Beauty Mavens"], sizeUs: 29_000_000 },
  { id: "affinity:80106", type: "AFFINITY", path: ["Home & Garden", "Home Decor Enthusiasts"], sizeUs: 33_000_000 },
  { id: "affinity:80107", type: "AFFINITY", path: ["Home & Garden", "Do-It-Yourselfers"], sizeUs: 36_000_000 },
  { id: "affinity:80108", type: "AFFINITY", path: ["Lifestyles & Hobbies", "Pet Lovers"], sizeUs: 44_000_000 },
  { id: "affinity:80109", type: "AFFINITY", path: ["Technology", "Technophiles"], sizeUs: 50_000_000 },
  { id: "affinity:80110", type: "AFFINITY", path: ["Shoppers", "Value Shoppers"], sizeUs: 70_000_000 },
  { id: "affinity:80111", type: "AFFINITY", path: ["Shoppers", "Luxury Shoppers"], sizeUs: 18_000_000 },
  { id: "affinity:80112", type: "AFFINITY", path: ["Travel", "Travel Buffs"], sizeUs: 41_000_000 },
  { id: "affinity:80113", type: "AFFINITY", path: ["Banking & Finance", "Avid Investors"], sizeUs: 16_000_000 },
  { id: "affinity:80114", type: "AFFINITY", path: ["Lifestyles & Hobbies", "Green Living Enthusiasts"], sizeUs: 14_000_000 },
  // In-market — "What they are actively researching or planning"
  { id: "inmarket:80401", type: "IN_MARKET", path: ["Apparel & Accessories", "Activewear"], sizeUs: 9_000_000 },
  { id: "inmarket:80402", type: "IN_MARKET", path: ["Apparel & Accessories", "Shoes", "Athletic Shoes"], sizeUs: 7_500_000 },
  { id: "inmarket:80403", type: "IN_MARKET", path: ["Home & Garden", "Home Furnishings", "Mattresses"], sizeUs: 3_200_000 },
  { id: "inmarket:80404", type: "IN_MARKET", path: ["Home & Garden", "Kitchen & Dining", "Cookware"], sizeUs: 4_100_000 },
  { id: "inmarket:80405", type: "IN_MARKET", path: ["Business Services", "Cleaning Services"], sizeUs: 2_400_000 },
  { id: "inmarket:80406", type: "IN_MARKET", path: ["Beauty & Personal Care", "Skin Care Products"], sizeUs: 6_800_000 },
  { id: "inmarket:80407", type: "IN_MARKET", path: ["Software", "Business & Productivity Software"], sizeUs: 5_300_000 },
  { id: "inmarket:80408", type: "IN_MARKET", path: ["Financial Services", "Investment Services"], sizeUs: 4_700_000 },
  { id: "inmarket:80409", type: "IN_MARKET", path: ["Pets & Animals", "Pet Food & Supplies"], sizeUs: 5_900_000 },
  { id: "inmarket:80410", type: "IN_MARKET", path: ["Sports & Fitness", "Fitness Products & Services", "Exercise Equipment"], sizeUs: 3_600_000 },
  { id: "inmarket:80411", type: "IN_MARKET", path: ["Food", "Gourmet Food & Beverages", "Tea"], sizeUs: 1_800_000 },
  { id: "inmarket:80412", type: "IN_MARKET", path: ["Real Estate", "Residential Properties"], sizeUs: 4_000_000 },
  { id: "inmarket:80413", type: "IN_MARKET", path: ["Education", "Post-Secondary Education"], sizeUs: 3_900_000 },
  // Life events
  { id: "lifeevent:80501", type: "LIFE_EVENT", path: ["Moving Recently"], sizeUs: 6_000_000 },
  { id: "lifeevent:80502", type: "LIFE_EVENT", path: ["Getting Married Soon"], sizeUs: 2_100_000 },
  { id: "lifeevent:80503", type: "LIFE_EVENT", path: ["Starting a New Job"], sizeUs: 4_500_000 },
  { id: "lifeevent:80504", type: "LIFE_EVENT", path: ["Purchasing a Home Soon"], sizeUs: 2_700_000 },
  { id: "lifeevent:80505", type: "LIFE_EVENT", path: ["Graduating from College"], sizeUs: 1_900_000 },
  // Detailed demographics — "Who they are"
  { id: "detaileddemo:80601", type: "DETAILED_DEMOGRAPHIC", path: ["Parents", "Parents of Infants (0-1 years)"], sizeUs: 5_000_000 },
  { id: "detaileddemo:80602", type: "DETAILED_DEMOGRAPHIC", path: ["Homeownership Status", "Homeowners"], sizeUs: 90_000_000 },
  { id: "detaileddemo:80603", type: "DETAILED_DEMOGRAPHIC", path: ["Homeownership Status", "Renters"], sizeUs: 60_000_000 },
  { id: "detaileddemo:80604", type: "DETAILED_DEMOGRAPHIC", path: ["Education", "Bachelor's Degree"], sizeUs: 45_000_000 },
  { id: "detaileddemo:80605", type: "DETAILED_DEMOGRAPHIC", path: ["Employment", "Industry", "Technology Industry"], sizeUs: 9_000_000 },
];

/** "Your data" thresholds (Customer Match & remarketing). */
export const USER_LIST_RULES = {
  minActiveUsersSearch: 1_000,
  minActiveUsersYouTube: 1_000,
  minActiveUsersDisplay: 100,
  maxMembershipDays: 540,
  defaultMembershipDays: 30,
  /** Customer Match: typical match rates 29–62%; sim draws within. */
  matchRateRange: [0.29, 0.62] as const,
  /** Customer Match lists not refreshed in 90+ days -> REFRESH_CUSTOMER_MATCH_LIST recommendation. */
  refreshRecommendationDays: 90,
  /** Size column shows "<1K" below 1,000; otherwise rounded to 2 significant digits ("4.2K", "1.3M"). */
  smallSizeLabel: "<1K",
  cite: { source: "customerMatch", verified: VERIFIED } satisfies Cited,
} as const;

/** Targeting vs Observation for audience segments. */
export const AUDIENCE_SETTING = {
  OBSERVATION: { label: "Observation (recommended)", description: "Don't narrow the reach of your campaign, and get the option to adjust bids on the items you've selected" },
  TARGETING: { label: "Targeting", description: "Narrow the reach of your campaign to the selected items, and get the option to adjust the bids" },
  /** Defaults: Search & Shopping -> Observation; Display -> Targeting (with optimized targeting). */
  defaults: { SEARCH: "OBSERVATION", SHOPPING: "OBSERVATION", DISPLAY: "TARGETING", VIDEO: "TARGETING", DEMAND_GEN: "TARGETING" },
  cite: { source: "targetingObservation", verified: VERIFIED } satisfies Cited,
} as const;

export const CONTENT_SUITABILITY = {
  inventoryTypes: [
    { id: "EXPANDED", label: "Expanded inventory", description: "Show ads on all content that meets our monetization guidelines" },
    { id: "STANDARD", label: "Standard inventory (recommended)", description: "Show ads on content that's appropriate for most brands" },
    { id: "LIMITED", label: "Limited inventory", description: "Show ads on content that limits sensitive content" },
  ],
  default: "STANDARD",
  cite: { source: "videoCampaigns", verified: VERIFIED } satisfies Cited,
} as const;
