// OWNER: market team. Brands (fictional or bring-your-own) and their market profiles.
//
// A Brand is everything both simulated platforms need to know about the business being
// advertised: unit economics, landing page, funnel, conversion lag, seasonality, catalog,
// creatives, competitors, a Meta audience profile and a Google keyword universe.
// Brands live in `SimState.brands` (one JSON-serializable record per brand). The evolving
// market conditions for a brand (CPM/CPC indices, competitor events) live in `brand.market`.
// See docs/market.md for field semantics and benchmark sources.

import type { ISODate } from "../core/time.ts";

/** Known verticals. BYO brands are normalized to one of these (see normalizeVertical). */
export type VerticalId =
  | "dtc_apparel"
  | "supplements"
  | "home_services"
  | "b2b_saas"
  | "mobile_app"
  | "restaurant"
  | "mortgage"
  | "online_course"
  | "pet_subscription"
  | "cleaning_service"
  | "ecommerce_general"
  | "local_general";

export type BusinessModel =
  | "ecommerce" // sells products online, Purchase is the goal
  | "subscription_ecommerce" // recurring product subscription
  | "lead_gen" // form fills, qualified offline later
  | "local_service" // calls + form leads within a service area
  | "local_venue" // foot traffic, orders, reservations
  | "saas" // demo requests / trials, long sales cycle
  | "app" // installs + in-app events
  | "info_product"; // courses, webinars

/** The business outcome a campaign is ultimately judged on. */
export type PrimaryConversion = "purchase" | "lead" | "call" | "install" | "subscription" | "booking" | "trial" | "order";

export interface BrandIdentity {
  /** Display name for the Facebook Page / Google Ads business name (max 25 chars on Google). */
  businessName: string;
  tagline: string;
  /** Hex colors used by generated creatives and UI previews. */
  colors: { primary: string; secondary: string; accent: string };
  /** Bundled logo, e.g. "/brands/northloop/logo.svg". */
  logo: string;
  /** Facebook Page / Instagram handle style name (fictional). */
  pageName: string;
  instagramHandle: string;
  /** Google Ads display path / domain. */
  domain: string;
  /** Contact phone for call ads (fictional 555 numbers). */
  phone?: string;
  /** City/state for local businesses. */
  address?: { city: string; region: string; postalCode: string; country: "US" };
  /** IANA time zone of the business (where it's based). New ad accounts for the brand default to it. */
  timezone?: string;
}

export interface BrandEconomics {
  /** Average order value / average first-transaction value in USD. Mirrors Brand.aov. */
  aov: number;
  /** Gross margin as a share of revenue (0-1). */
  grossMargin: number;
  /** 12-month customer lifetime value in USD (revenue). */
  ltv: number;
  /** Share of customers who buy again within 12 months. */
  repeatRate: number;
  /** For lead businesses: share of leads that become customers. */
  leadToCustomerRate?: number;
  /** Value the business assigns to one lead / call / install, in USD. */
  leadValue?: number;
  /** Max CPA at break-even on first purchase: aov * grossMargin (or leadValue). */
  breakEvenCpa: number;
  /** A sensible target ROAS (revenue / spend) for ecommerce, or null for lead gen. */
  targetRoas: number | null;
}

export interface LandingPage {
  url: string;
  /** 1-10 like Google's landing page experience component. */
  quality: number;
  /** Mobile Largest Contentful Paint in seconds (2.5s is "good"). */
  loadTimeSec: number;
  mobileFriendly: boolean;
  /** Share of landing page visitors that bounce. */
  bounceRate: number;
  /** Whether the site has a Meta Pixel + Conversions API / Google tag installed in the sim's backstory. */
  hasPixel: boolean;
  hasGoogleTag: boolean;
}

/** Funnel step, rate is cumulative relative to link clicks (e.g. Purchase 0.021 = 2.1% of link clicks). */
export interface FunnelStep {
  /** Meta standard event name, e.g. "LandingPageView", "ViewContent", "AddToCart", "Purchase", "Lead". */
  event: string;
  /** Google Ads conversion action category, e.g. "PAGE_VIEW", "ADD_TO_CART", "PURCHASE", "SUBMIT_LEAD_FORM". */
  googleCategory: string;
  rate: number;
}

export interface ConversionFunnel {
  steps: FunnelStep[];
  /** Click -> primary conversion rate for Meta traffic (cold prospecting, non-Q4). */
  metaCvr: number;
  /** Click -> primary conversion rate for Google Search non-brand traffic. */
  searchCvr: number;
  /** Click -> primary conversion rate for brand search traffic. */
  brandSearchCvr: number;
  /** Share of conversions that are phone calls (local services). */
  callShare: number;
  /** Optional downstream offline stage (e.g. qualified lead, closed deal). */
  downstream?: { name: string; rateOfPrimary: number; lagDays: number };
}

export interface ConversionLag {
  /** Share of eventual conversions occurring N days after the click (index = days). Sums to 1. */
  byDay: number[];
  /** Median days from click to conversion. */
  medianDays: number;
  /** Share of conversions that happen on the same hour-block as the click session. */
  sameSessionShare: number;
}

export interface SeasonalEvent {
  name: string;
  /** Inclusive ISO dates. */
  from: ISODate;
  to: ISODate;
  /** Multiplier on demand (search volume, purchase intent) for this brand. */
  demandMult: number;
  /** Multiplier on auction pressure (CPM/CPC). */
  costMult: number;
}

export interface Seasonality {
  /** Jan..Dec demand index, mean ~1. */
  monthly: number[];
  /** Sun..Sat demand index, mean ~1. */
  weekday: number[];
  /** Hour-of-day share of daily demand (24 values, sums to 1). */
  hourly: number[];
  /** How strongly this brand feels retail Q4 auction pressure (0 none, 1 full DTC ecommerce). */
  q4Sensitivity: number;
  /** Brand-specific events in addition to the shared retail calendar. */
  events: SeasonalEvent[];
}

export interface Product {
  /** Merchant Center offer id / Meta catalog retailer_id. */
  sku: string;
  title: string;
  description: string;
  price: number;
  /** Sale price when on promo, else undefined. */
  salePrice?: number;
  availability: "in_stock" | "out_of_stock" | "preorder" | "backorder";
  /** 12-14 digit GTIN-like id with valid check digit (fictional). Services have none. */
  gtin?: string;
  brand: string;
  /** Google product category path. */
  googleProductCategory: string;
  /** Free-form product_type used in feeds. */
  productType: string;
  condition: "new" | "refurbished" | "used";
  image: string;
  /** Extra attributes such as color, size, flavor. */
  attributes?: Record<string, string>;
  /** Relative popularity weight within the catalog. */
  popularity: number;
  /** Product-level margin (0-1). */
  margin: number;
}

export type AssetKind = "logo" | "product" | "lifestyle" | "promo";

export interface ImageAsset {
  id: string;
  path: string;
  kind: AssetKind;
  /** "1:1" (1080x1080), "4:5" (1080x1350), "9:16" (1080x1920), "1.91:1" (1200x628). */
  aspect: "1:1" | "4:5" | "9:16" | "1.91:1";
  width: number;
  height: number;
  alt: string;
  /** Intrinsic creative strength 0-1 (thumb-stop / relevance), used by delivery. */
  strength: number;
}

export interface AdCopyExample {
  text: string;
  /** Angle tag, e.g. "benefit", "offer", "social_proof", "urgency". */
  angle: string;
  /** True if the copy likely violates a policy (teaching example). */
  policyRisk?: boolean;
  note?: string;
}

export interface CreativeLibrary {
  images: ImageAsset[];
  /** Meta primary text examples (125 chars shows before "See more"). */
  primaryTexts: AdCopyExample[];
  /** Meta headlines (40 chars recommended) / Google RSA headlines (30 chars max). */
  headlines: AdCopyExample[];
  /** Google RSA descriptions (90 chars max) / Meta descriptions. */
  descriptions: AdCopyExample[];
  /** Google long headlines for PMax/Demand Gen (90 chars max). */
  longHeadlines: string[];
  /** Meta call-to-action button values, e.g. "SHOP_NOW", "LEARN_MORE", "CALL_NOW". */
  ctas: string[];
  sitelinks: { text: string; description1: string; description2: string; path: string }[];
  callouts: string[];
  structuredSnippets: { header: string; values: string[] }[];
}

export interface Competitor {
  id: string;
  name: string;
  domain: string;
  /** 0-1: how hard they bid / how often they promo. */
  aggressiveness: number;
  /** Approx monthly ad spend (USD) per platform. */
  monthlyBudget: { meta: number; google: number };
  positioning: "price" | "premium" | "convenience" | "brand" | "local";
  /** Bids on this brand's trademark terms. */
  bidsOnYourBrand: boolean;
  /** Overlap with this brand's audience/keywords (0-1). */
  overlap: number;
}

// ---------- Meta audience profile ----------

export type MetaPlacementId =
  | "facebook_feed"
  | "facebook_profile_feed"
  | "facebook_marketplace"
  | "facebook_video_feeds"
  | "facebook_right_column"
  | "facebook_stories"
  | "facebook_reels"
  | "facebook_search"
  | "instagram_feed"
  | "instagram_profile_feed"
  | "instagram_explore"
  | "instagram_stories"
  | "instagram_reels"
  | "threads_feed"
  | "messenger_inbox"
  | "messenger_stories"
  | "audience_network";

export type MetaObjectiveId =
  | "OUTCOME_AWARENESS"
  | "OUTCOME_TRAFFIC"
  | "OUTCOME_ENGAGEMENT"
  | "OUTCOME_LEADS"
  | "OUTCOME_APP_PROMOTION"
  | "OUTCOME_SALES";

export interface RegionAudience {
  /** ISO country code. */
  country: string;
  /** Region key, e.g. "US-TX". */
  key: string;
  name: string;
  /** Adults 18+ reachable on Meta in this region. */
  adults: number;
}

export interface AgeGenderCell {
  age: "18-24" | "25-34" | "35-44" | "45-54" | "55-64" | "65+";
  /** Share of this brand's best customers (sums to 1 across all cells and genders). */
  female: number;
  male: number;
}

export interface TargetingAffinity {
  /** Stable id from META_TARGETING_CATALOG (market/meta-taxonomy.ts) or custom ("byo:..."). */
  id: string;
  name: string;
  kind: "interest" | "behavior" | "demographic";
  /** Taxonomy path as Meta shows it, e.g. "Interests > Shopping and fashion > Clothing". */
  path: string;
  /** US audience size range as Meta shows it. */
  sizeLower: number;
  sizeUpper: number;
  /** Multiplier on CTR/CVR for people in this segment vs broad (1 = no lift). */
  affinity: number;
}

export interface PlacementBaseline {
  /** Baseline CPM in USD (non-Q4) for this brand's vertical at this placement. */
  cpm: number;
  /** Baseline link CTR. */
  ctr: number;
  /** Share of delivery Advantage+ placements tends to give this placement. */
  deliveryShare: number;
}

export interface ObjectiveBaseline {
  cpmMult: number;
  ctrMult: number;
  /** Multiplier on funnel CVR when optimizing for this objective's default event. */
  cvrMult: number;
  /** Default optimization event / result name as Ads Manager shows it. */
  result: string;
}

export interface MetaProfile {
  /** Total Meta adults 18+ reachable in the brand's home country. */
  homeCountryAdults: number;
  /** Country-level reachable adults for countries the brand could target. */
  countries: { code: string; name: string; adults: number; cpmMult: number }[];
  /** Regions (US states) with reachable adults, for location targeting estimates. */
  regions: RegionAudience[];
  /** For local brands: adults within the default service radius. */
  localRadius?: { miles: number; adults: number };
  ageGender: AgeGenderCell[];
  interests: TargetingAffinity[];
  behaviors: TargetingAffinity[];
  byPlacement: Record<MetaPlacementId, PlacementBaseline>;
  byObjective: Record<MetaObjectiveId, ObjectiveBaseline>;
  /** Blended baseline CPM (USD, non-Q4) across Advantage+ placements. */
  baseCpm: number;
  /** Blended link CTR. */
  baseCtr: number;
  creativeFatigue: {
    /** 7-day frequency at which CTR starts decaying. */
    frequencyThreshold: number;
    /** CTR multiplier lost per +1 frequency above threshold. */
    ctrDecayPerFrequency: number;
    /** Floor multiplier. */
    minMultiplier: number;
    /** Days without delivery for an ad to recover half its fatigue. */
    recoveryHalfLifeDays: number;
  };
  /** Optional app store data for app brands. */
  app?: { storeUrlIos: string; storeUrlAndroid: string; clickToInstallRate: number; cpiBaseline: number };
}

// ---------- Google profile ----------

export type KeywordIntent = "transactional" | "commercial" | "informational" | "navigational" | "local";
export type Competition = "LOW" | "MEDIUM" | "HIGH";
export type MatchType = "exact" | "phrase" | "broad";

/** A search query that a keyword can match, with how relevant it is to the brand. */
export interface QueryVariant {
  query: string;
  /** 0-1: 1 = exactly what the brand sells; < 0.3 = wasted spend (irrelevant intent). */
  relevance: number;
  /** Relative share of the keyword's matched traffic. */
  share: number;
  /** Loosest match type needed to match it ("exact" = close variant, matches all types). */
  minMatch: MatchType;
  /** Why the query is wasteful, for coaching ("job seeker", "DIY", "free"). */
  waste?: string;
}

export interface KeywordData {
  text: string;
  /** Average monthly searches (US unless noted), Keyword Planner style. */
  monthlyVolume: number;
  /** Top of page bid (low range) USD. */
  lowTopBid: number;
  /** Top of page bid (high range) USD. */
  highTopBid: number;
  competition: Competition;
  /** 0-100. */
  competitionIndex: number;
  intent: KeywordIntent;
  /** Contains this brand's own name. */
  branded: boolean;
  /** Contains a competitor brand name (competitor id). */
  competitorBrand?: string;
  /** Keyword Planner style grouping / suggested ad group theme. */
  theme: string;
  /** Jan..Dec index; falls back to brand seasonality when absent. */
  seasonality?: number[];
  /** 0-1: how well the brand's landing page matches this keyword. */
  lpRelevance: number;
  /** Expected CTR at top position (search). */
  expectedCtr: number;
  /** Click -> conversion multiplier vs brand baseline search CVR. */
  cvrMult: number;
  variants: QueryVariant[];
}

export interface GoogleProfile {
  /** DataForSEO/Google geo target constant, 2840 = United States. */
  locationCode: number;
  /** Human-readable targeted location the volumes refer to, e.g. "United States" or "Houston TX (metro)". */
  locationName: string;
  languageCode: string;
  /** Suffixes phrase match commonly extends this brand's keywords with ("near me", "for women"). */
  phraseSuffixes: string[];
  keywords: KeywordData[];
  /** Waste themes broad match drifts into, used to synthesize irrelevant search terms. */
  wasteThemes: { modifier: string; reason: string; relevance: number }[];
  /** Suggested negative keywords a pro would add. */
  suggestedNegatives: string[];
  /** Blended baselines for non-search networks. */
  display: { cpm: number; ctr: number; cvr: number };
  youtube: { cpv: number; viewRate: number; cpm: number; ctr: number };
  shopping: { ctr: number; cpc: number; cvr: number } | null;
  /** Demand Gen / Discover-style feeds. */
  demandGen: { cpm: number; ctr: number; cvr: number };
  /** Search impression share the brand could reach at typical bids (0-1). */
  typicalImpressionShare: number;
}

// ---------- Policy ----------

export type SpecialAdCategory = "NONE" | "HOUSING" | "EMPLOYMENT" | "FINANCIAL_PRODUCTS_SERVICES" | "ISSUES_ELECTIONS_POLITICS";

export interface PolicyProfile {
  risk: "low" | "medium" | "high";
  /** Meta special ad categories this brand's campaigns must declare. */
  metaSpecialAdCategories: SpecialAdCategory[];
  /** Short notes on what gets ads rejected or restricted for this brand. */
  notes: string[];
  /** Phrases that commonly trigger disapproval (used by the policy library as hints). */
  riskyPhrases: string[];
  /** Google Ads policy areas relevant to the brand, e.g. "Healthcare and medicines", "Financial services". */
  googlePolicies: string[];
  /** Meta Advertising Standards relevant to the brand. */
  metaPolicies: string[];
  /** Whether Google requires extra certification/verification (e.g. financial services verification). */
  requiresVerification: boolean;
}

// ---------- Market state (evolves daily) ----------

export interface CompetitorEvent {
  id: string;
  competitorId: string;
  competitorName: string;
  kind: "promo_push" | "budget_surge" | "new_entrant" | "pullback" | "brand_bidding" | "price_cut";
  platform: "meta" | "google" | "both";
  from: ISODate;
  to: ISODate;
  /** Multiplier on auction cost while active (>1 more expensive). */
  costMult: number;
  /** Multiplier on this brand's achievable CVR while active (competitor promo steals conversions). */
  cvrMult: number;
  description: string;
}

/** One day of realized market conditions for a brand. Indices are relative to baseline (1 = normal). */
export interface DailyConditions {
  date: ISODate;
  meta: { cpmIndex: number; ctrIndex: number; cvrIndex: number };
  google: { cpcIndex: number; volumeIndex: number; ctrIndex: number; cvrIndex: number; competitionIndex: number };
  /** Demand for the brand's category (seasonality x day-of-week x events). */
  demandIndex: number;
  /** Names of active calendar and competitor events. */
  events: string[];
}

export interface BrandMarketState {
  /** Mean-reverting random walk components (log scale). */
  walk: { metaCpm: number; googleCpc: number; demand: number };
  events: CompetitorEvent[];
  /** No random competitor events or new entrants (scenario worlds whose brief says the market didn't change). The
   * calendar (holidays, seasonality) and the daily cost / demand walk still apply. */
  quiet?: boolean;
  /** Realized conditions, oldest first, bounded (see MAX_HISTORY in market/conditions.ts). */
  history: DailyConditions[];
}

export interface BrandDataSource {
  provider: "dataforseo" | "manual";
  fetchedAt: string;
  locationCode?: number;
  endpoints?: string[];
  /** Estimated DataForSEO cost of the build in USD. */
  costUsd?: number;
}

export interface Brand {
  id: string;
  name: string;
  source: "fictional" | "byo";
  vertical: string;
  description: string;
  website: string;
  /** Average order value / lead value in USD. */
  aov: number;
  /** Fictional template id this brand was created from. */
  templateId?: string;
  businessModel?: BusinessModel;
  primaryConversion?: PrimaryConversion;
  identity?: BrandIdentity;
  economics?: BrandEconomics;
  landingPage?: LandingPage;
  funnel?: ConversionFunnel;
  conversionLag?: ConversionLag;
  seasonality?: Seasonality;
  catalog?: Product[];
  creatives?: CreativeLibrary;
  competitors?: Competitor[];
  meta?: MetaProfile;
  google?: GoogleProfile;
  policy?: PolicyProfile;
  /** Market conditions slice evolved by the market system's daily tick. */
  market?: BrandMarketState;
  dataSource?: BrandDataSource;
  [key: string]: unknown;
}

/** A Brand with every profile filled in. Everything in FICTIONAL_BRANDS and every brand stored by
 * brand.add / brand.addFictional is a FullBrand; use `asFullBrand()` to narrow. */
export type FullBrand = Brand & Required<
  Pick<
    Brand,
    | "businessModel"
    | "primaryConversion"
    | "identity"
    | "economics"
    | "landingPage"
    | "funnel"
    | "conversionLag"
    | "seasonality"
    | "catalog"
    | "creatives"
    | "competitors"
    | "meta"
    | "google"
    | "policy"
  >
>;
