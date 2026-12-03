// OWNER: meta-spec. Special ad categories and their targeting restrictions.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Marketing API, "Special Ad Category" https://developers.facebook.com/docs/marketing-api/audiences/special-ad-category
//   Enum: HOUSING, FINANCIAL_PRODUCTS_SERVICES (replaced CREDIT on 2025-01-14), EMPLOYMENT,
//   ISSUES_ELECTIONS_POLITICS, NONE. special_ad_category_country required when a category is set.
//   Housing/employment/financial: age fixed 18-65+, no gender, location radius >= 15 mi / 25 km
//   (US/CA) or 15 km (Europe), no ZIP/postal targeting, no lookalikes, no saved audiences, no
//   behaviors/demographics, interests only from an approved list, no location/interest/detailed
//   targeting exclusions. Advantage+ audience and custom audience inclusion remain.
// - Meta Business Help Center, "How to choose a special ad category" https://www.facebook.com/business/help/298000447747885
//   (confirmed 2026-11-30: categories, country selection, "exclusion targeting, lookalike audiences and saved
//   audiences" limited or unavailable; authorization and "Paid for by" for politics). Also confirmed: "About ads for housing, employment or financial
//   products and services" https://www.facebook.com/business/help/399587795372584 (Financial products
//   and services required for US advertisers or US audiences from 2025-01-21; credit rules also cover
//   Canada and listed European countries) and "About audiences for housing, employment and financial
//   ads" https://www.facebook.com/business/help/2220749868045706 (ages fixed 18-65+ except credit ads
//   in Europe; all genders; no ZIP/postal codes; no location exclusions; 15-mile radius around cities;
//   audience exclusion targeting, lookalikes and saved audiences limited or unavailable; no detailed
//   targeting exclusions; Advantage+ lookalike unavailable). The sim follows the Help Center: custom
//   audience exclusions ("audience exclusion targeting") are not available in these ad sets.
//   Open conflict (2026-11-30): "About audience controls and audience suggestions in Advantage+ audience"
//   (938372127764391) says housing, employment, financial and political campaigns "will not have access to
//   Advantage+ audience", while the Marketing API special ad category guide lists Advantage+ audience as a
//   supported feature with tune_for_category. The sim keeps Advantage+ audience available (allowAdvantageAudience).
// - Meta Business Help Center, ads about social issues, elections or politics require authorization
//   ("Paid for by" disclaimer) https://www.facebook.com/business/help/208949576550051 (confirmed 2026-11-30:
//   "Get authorized to run ads about social issues, elections or politics"; roles in 241608613261133: identity
//   confirmation, linked ad accounts and approved disclaimers; "Your name" disclaimers are being retired,
//   6086681594752062)
// - Meta stopped delivering social issue, electoral and political ads in the EU from 2025-10-06
//   18:00 CET (TTPA regulation)
//   https://about.fb.com/news/2025/07/ending-political-electoral-and-social-issue-advertising-in-the-eu/
//   https://developers.facebook.com/blog/post/2025/10/06/prohibiting-ads-about-social-issues-elections-or-politics-from-running-in-the-eu-due-to-regulation/
// - Special Ad Audiences were removed (creation ended 2022-08-25, Marketing API v15).

export const META_SPECIAL_AD_CATEGORIES = ["FINANCIAL_PRODUCTS_SERVICES", "EMPLOYMENT", "HOUSING", "ISSUES_ELECTIONS_POLITICS"] as const;
export type MetaSpecialAdCategory = (typeof META_SPECIAL_AD_CATEGORIES)[number];

export interface SpecialAdCategoryInfo {
  id: MetaSpecialAdCategory;
  label: string;
  description: string;
  restrictsTargeting: boolean;
  requiresAuthorization: boolean;
  /** Countries where ads in this category can't run at all (sim). */
  blockedCountries: string[];
}

export const SPECIAL_AD_CATEGORIES: Record<MetaSpecialAdCategory, SpecialAdCategoryInfo> = {
  FINANCIAL_PRODUCTS_SERVICES: {
    id: "FINANCIAL_PRODUCTS_SERVICES",
    label: "Financial products and services",
    description: "Ads for credit cards, long-term financing, checking and savings accounts, investment services, insurance services or other related financial opportunities.",
    restrictsTargeting: true,
    requiresAuthorization: false,
    blockedCountries: [],
  },
  EMPLOYMENT: {
    id: "EMPLOYMENT",
    label: "Employment",
    description: "Ads for job offers, internships, professional certification programs or other related opportunities.",
    restrictsTargeting: true,
    requiresAuthorization: false,
    blockedCountries: [],
  },
  HOUSING: {
    id: "HOUSING",
    label: "Housing",
    description: "Ads for real estate listings, homeowners insurance, mortgage loans or other related opportunities.",
    restrictsTargeting: true,
    requiresAuthorization: false,
    blockedCountries: [],
  },
  ISSUES_ELECTIONS_POLITICS: {
    id: "ISSUES_ELECTIONS_POLITICS",
    label: "Social issues, elections or politics",
    description: "Ads about social issues (such as the economy, or civil and social rights), elections, or political figures or campaigns.",
    restrictsTargeting: false,
    requiresAuthorization: true,
    blockedCountries: ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"],
  },
};

/** Restrictions for HOUSING, EMPLOYMENT and FINANCIAL_PRODUCTS_SERVICES. */
export const RESTRICTED_CATEGORY_RULES = {
  ageMin: 18,
  ageMax: 65, // 65 = "65+"
  ageEditable: false,
  genderEditable: false,
  minRadiusMiles: 15,
  minRadiusKm: 25,
  minRadiusKmEurope: 15,
  disallowedLocationTypes: ["zip", "subcity", "neighborhood", "metro_area", "small_geo_area", "subneighborhood", "electoral_district"],
  allowLocationExclusions: false,
  allowLookalikes: false,
  allowSavedAudiences: false,
  allowDetailedTargetingExclusions: false,
  /** Only interests flagged `allowedInSpecialAdCategories` in spec/targeting.ts. */
  detailedTargetingTypesAllowed: ["interests"],
  allowAdvantageAudience: true,
  allowCustomAudienceInclusion: true,
  /** "Audience exclusion targeting" is limited or unavailable (Help Center 2220749868045706, re-read 2026-11-30):
   * excluding custom or lookalike audiences is blocked in these ad sets (validate.ts). */
  allowCustomAudienceExclusion: false,
} as const;

export const SPECIAL_AD_CATEGORY_MESSAGES = {
  ageLocked: "Age can't be changed for ads about financial products and services, employment or housing. Your ad will be shown to people ages 18 to 65+.",
  genderLocked: "Gender can't be changed for ads about financial products and services, employment or housing.",
  radiusTooSmall: "Your location must include a radius of at least 15 miles (25 kilometers) for ads in a special ad category.",
  zipNotAllowed: "ZIP codes can't be targeted for ads in a special ad category.",
  lookalikeNotAllowed: "Lookalike audiences aren't available for ads in a special ad category.",
  savedAudienceNotAllowed: "Saved audiences aren't available for ads in a special ad category.",
  exclusionsNotAllowed: "Location and detailed targeting exclusions aren't available for ads in a special ad category.",
  audienceExclusionsNotAllowed: "Excluding custom audiences isn't available for ads in a special ad category. Remove the excluded audiences to continue.",
  interestNotAllowed: "This detailed targeting option isn't available for ads in a special ad category.",
  authorizationRequired: "You need to complete the ad authorization process before you can run ads about social issues, elections or politics.",
  disclaimerRequired: 'Add a "Paid for by" disclaimer to run ads about social issues, elections or politics.',
  countryBlocked: "Ads about social issues, elections or politics can't run in the European Union.",
  countryRequired: "Select the country where your ads will run for this special ad category.",
} as const;
