// OWNER: meta-spec. Audiences: Advantage+ audience, custom audiences (all sources), lookalikes,
// saved audiences, detailed targeting and age/gender/location controls.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Meta Business Help Center, "About Advantage+ audience" (audience suggestions; audience controls:
//   locations, minimum age up to 25, excluded custom audiences, languages)
//   https://www.facebook.com/business/help/273363992030035 (confirmed 2026-11-30; the old id ...744 was a typo)
//   and "About audience controls and audience suggestions" https://www.facebook.com/business/help/938372127764391
//   (controls: locations, minimum age, excluded custom audiences, languages). The controls are also confirmed by "How to create a campaign using Advantage+ audience"
//   https://www.facebook.com/business/help/793748385630490: locations, minimum age (no ages under 18),
//   exclude custom audiences, languages; lookalikes can't be excluded. The "up to 25" cap is not stated.
// - Meta Business Help Center, "About Custom Audiences" and source pages
//   https://www.facebook.com/business/help/744354708981227 (confirmed 2026-11-30: source list, up to 500 custom
//   audiences per ad account, exclusion-only customer lists). Customer
//   lists confirmed by https://www.facebook.com/business/help/341425252616329 and
//   https://www.facebook.com/business/help/170456843145568 (match score 0-10 in 0.5 steps; a list is
//   "Outdated" after 30 days without an update; "only exclusions" lists can't seed lookalikes).
//   Website retention up to 180 days; engagement sources up to 365 days; customer lists need
//   matching; at least 100 matched people to deliver; up to 500 custom audiences per ad account.
// - Meta Business Help Center, "About lookalike audiences" (1-10% of a country's population,
//   source >= 100 people from one country, ready in 6-24 hours, up to 500 per source)
//   https://www.facebook.com/business/help/164749007013531 (confirmed) and "Create a lookalike audience"
//   https://www.facebook.com/business/help/465262276878947 (confirmed: source of at least 100 people,
//   1,000-5,000 recommended, up to 500 lookalikes per source, source members excluded). Changed on
//   Meta's side: new lookalikes no longer pick a country; they use the ad set's locations. Populating
//   can take up to 3 days (the article no longer says 6-24 hours).
// - Detailed targeting exclusions removed for new ad sets in 2025 (Meta announcement, Jan 2025;
//   existing ad sets had to be edited by 2025-03-31) and some detailed targeting options consolidated
//   in 2025-2026 (MediaPost, "Meta further consolidates ad targeting options").
// - Advantage detailed targeting / Advantage lookalike / Advantage custom audience: relaxation toggles
//   (targeting_relaxation_types) https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns.md

export const CUSTOM_AUDIENCE_SOURCES = [
  "WEBSITE",
  "CUSTOMER_LIST",
  "APP_ACTIVITY",
  "OFFLINE_ACTIVITY",
  "CATALOG",
  "VIDEO",
  "LEAD_FORM",
  "INSTANT_EXPERIENCE",
  "SHOPPING",
  "INSTAGRAM_ACCOUNT",
  "FACEBOOK_PAGE",
  "EVENTS",
  "FACEBOOK_LISTINGS",
  "MESSAGING",
] as const;
export type MetaCustomAudienceSource = (typeof CUSTOM_AUDIENCE_SOURCES)[number];

export interface CustomAudienceSourceInfo {
  label: string;
  group: "your_sources" | "meta_sources";
  description: string;
  maxRetentionDays: number | null;
  defaultRetentionDays: number | null;
  /** Rule options offered in the create dialog. */
  ruleOptions: string[];
}

export const CUSTOM_AUDIENCE_SOURCE_INFO: Record<MetaCustomAudienceSource, CustomAudienceSourceInfo> = {
  WEBSITE: { label: "Website", group: "your_sources", description: "Create a list of people who visited your website or took specific actions using Meta Pixel.", maxRetentionDays: 180, defaultRetentionDays: 30, ruleOptions: ["all_website_visitors", "people_who_visited_specific_pages", "visitors_by_time_spent", "from_your_events"] },
  CUSTOMER_LIST: { label: "Customer list", group: "your_sources", description: "Use your customer list to match your customers with people on Meta technologies.", maxRetentionDays: null, defaultRetentionDays: null, ruleOptions: ["upload_file", "include_customer_value"] },
  APP_ACTIVITY: { label: "App activity", group: "your_sources", description: "Create a list of people who launched your app or game, or took specific actions.", maxRetentionDays: 180, defaultRetentionDays: 30, ruleOptions: ["all_app_users", "from_your_events", "most_active_users", "by_purchase_amount"] },
  OFFLINE_ACTIVITY: { label: "Offline activity", group: "your_sources", description: "Create a list of people who interacted with your business in-store, by phone, or through other offline channels.", maxRetentionDays: 180, defaultRetentionDays: 90, ruleOptions: ["all_offline_events", "from_your_events"] },
  CATALOG: { label: "Catalog", group: "your_sources", description: "Create a list of people who interacted with items in your catalog.", maxRetentionDays: 180, defaultRetentionDays: 30, ruleOptions: ["viewed_or_added_to_cart_but_not_purchased", "added_to_cart_but_not_purchased", "purchased"] },
  VIDEO: { label: "Video", group: "meta_sources", description: "Create a list of people who have spent time watching your videos on Facebook or Instagram.", maxRetentionDays: 365, defaultRetentionDays: 365, ruleOptions: ["watched_3s", "watched_thruplay", "watched_25pct", "watched_50pct", "watched_75pct", "watched_95pct"] },
  LEAD_FORM: { label: "Lead form", group: "meta_sources", description: "Create a list of people who have opened or completed a form in your lead ads.", maxRetentionDays: 90, defaultRetentionDays: 90, ruleOptions: ["opened", "opened_not_submitted", "submitted"] },
  INSTANT_EXPERIENCE: { label: "Instant Experience", group: "meta_sources", description: "Create a list of people who have opened your Instant Experience.", maxRetentionDays: 365, defaultRetentionDays: 365, ruleOptions: ["opened", "clicked_link"] },
  SHOPPING: { label: "Shopping", group: "meta_sources", description: "Create a list of people who interacted with your products on Facebook or Instagram.", maxRetentionDays: 365, defaultRetentionDays: 365, ruleOptions: ["viewed_product", "saved_product", "added_to_cart"] },
  INSTAGRAM_ACCOUNT: { label: "Instagram account", group: "meta_sources", description: "Create a list of people who interacted with your Instagram professional account.", maxRetentionDays: 365, defaultRetentionDays: 365, ruleOptions: ["everyone_who_engaged", "visited_profile", "engaged_with_post_or_ad", "sent_message", "saved_post_or_ad", "followed"] },
  FACEBOOK_PAGE: { label: "Facebook Page", group: "meta_sources", description: "Create a list of people who interacted with your Facebook Page.", maxRetentionDays: 365, defaultRetentionDays: 365, ruleOptions: ["everyone_who_engaged", "visited_page", "engaged_with_post_or_ad", "clicked_cta", "sent_message", "saved_page_or_post", "liked_or_followed"] },
  EVENTS: { label: "Events", group: "meta_sources", description: "Create a list of people who interacted with your Facebook events.", maxRetentionDays: 365, defaultRetentionDays: 365, ruleOptions: ["responded_going", "responded_interested", "visited_event"] },
  FACEBOOK_LISTINGS: { label: "Facebook listings", group: "meta_sources", description: "Create a list of people who interacted with your Marketplace listings.", maxRetentionDays: 365, defaultRetentionDays: 365, ruleOptions: ["viewed_listing", "saved_listing", "messaged"] },
  MESSAGING: { label: "Messaging", group: "meta_sources", description: "Create a list of people who messaged your business on Messenger, Instagram or WhatsApp.", maxRetentionDays: 365, defaultRetentionDays: 365, ruleOptions: ["messaged", "replied"] },
};

export const AUDIENCE_LIMITS = {
  customAudiencesPerAccount: 500,
  /** Minimum people for a custom audience to deliver. */
  minDeliverableSize: 100,
  /** Size display rounds; below this shows "Below 1,000". */
  sizeDisplayFloor: 1000,
  lookalike: {
    minPercent: 1,
    maxPercent: 10,
    maxAudiencesPerCreate: 6,
    sourceMinPeopleInOneCountry: 100,
    /** "Can take up to 3 days" (Help Center 164749007013531, re-read 2026-11-30); the sim draws 6-72 hours. */
    populateHoursMin: 6,
    populateHoursMax: 72,
    /** New lookalikes don't pick a country: they use the locations of the ad set they're used in. */
    usesAdSetLocations: true,
    maxPerSource: 500,
  },
  customerListPopulateHours: { min: 1, max: 6 },
  websitePopulateHours: { min: 0.5, max: 2 },
  /** Audiences unused in ad sets for 2 years expire (shown as "Expiring soon"). */
  inactiveExpiryDays: 730,
  savedAudiencesPerAccount: 500,
} as const;

/** Customer list identifiers accepted (hashed in reality; plain counts in the sim). */
export const CUSTOMER_LIST_IDENTIFIERS = ["email", "phone", "first_name", "last_name", "country", "city", "state", "zip", "date_of_birth", "gender", "mobile_advertiser_id", "external_id"] as const;

/** Advantage+ audience. */
export const ADVANTAGE_AUDIENCE = {
  label: "Advantage+ audience",
  description: "Our ad technology automatically finds your audience. If you share an audience suggestion, we'll prioritize audiences matching this profile before searching more widely.",
  defaultOn: true,
  /** Audience controls (hard limits) stay enforced with Advantage+ audience. */
  controls: ["locations", "minimumAge", "excludedCustomAudiences", "languages"] as const,
  /** Audience suggestions (soft signals). */
  suggestions: ["customAudiences", "ageRange", "gender", "detailedTargeting"] as const,
  maxMinimumAgeControl: 25,
  switchToOriginalLabel: "Switch to original audience options",
} as const;

export const AGE_LIMITS = { min: 18, max: 65 } as const; // 65 = "65+"
export const GENDERS = ["all", "men", "women"] as const;
export type MetaGender = (typeof GENDERS)[number];

/** Location "people in this location" types. Since 2025 Ads Manager shows only "People living in or
 * recently in this location" for most advertisers; the others remain in the API. */
export const LOCATION_TYPES = ["home_and_recent", "home", "recent", "travel_in"] as const;
export type MetaLocationType = (typeof LOCATION_TYPES)[number];

export const RADIUS_LIMITS = { minMiles: 1, maxMiles: 50, minKm: 1, maxKm: 80 } as const;
export const LOCATIONS_PER_AD_SET = 250;

/** Detailed targeting exclusions were removed (2025). Narrowing ("Define further") remains. */
export const DETAILED_TARGETING = {
  exclusionsAvailable: false,
  narrowingAvailable: true,
  advantageDetailedTargetingLabel: "Advantage detailed targeting",
  /** Advantage detailed targeting is forced on for Sales/App/Leads conversion goals (2023+). */
  forcedOnForConversionGoals: true,
} as const;
