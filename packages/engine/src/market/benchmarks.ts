// OWNER: market team. Vertical benchmarks (US, 2025-2026) the fictional brands and BYO brands are built from.
//
// Values are rounded approximations of published benchmark reports. They are the *baseline* (non-Q4,
// cold prospecting) the delivery models start from; market conditions (seasonality, Q4 auction
// pressure, competitor events) are applied on top by market/conditions.ts.
//
// Sources (verified 2026-11):
//  - Google Search, all industries: avg CPC $5.26, CVR 7.52%, CPL $70.11 (LocaliQ/WordStream 2025 Search
//    Advertising Benchmarks, Apr 2024-Mar 2025); 2026 report: median CPC $5.42, CVR 8.18%, CPL $66.69.
//    https://www.wordstream.com/blog/2025-google-ads-benchmarks
//    https://www.wordstream.com/blog/2026-google-ads-benchmarks
//    https://www.wordstream.com/google-ads-industry-benchmarks-lookup
//    https://searchengineland.com/google-ads-costs-keep-rising-but-conversion-rates-improved-in-2025-451167
//    Lowest CPLs 2025: auto repair $28.50, restaurants & food $30.27; highest: legal $131.63,
//    furniture $121.51, business services $103.54. Legal highest CPC ($8.58 2025 / $9.87 2026).
//  - Meta, all industries (WordStream 2026 Facebook Ads Benchmarks, ~1,800 US campaigns): traffic
//    median CTR 1.93% / CPC $0.60; lead campaigns median CTR 2.70% / CPC $1.80 / CVR 8.54%.
//    2025 report: traffic CPC avg $0.70 (Finance & Insurance highest at $1.22).
//    https://www.wordstream.com/blog/facebook-ads-benchmarks-2026
//    https://wordstream.com/blog/facebook-ads-benchmarks-2025
//  - Meta CPM: Nov 2025 average ~$16.06 (Shopify, https://www.shopify.com/blog/facebook-ads-cost);
//    Black Friday week median CPM +59% vs September, Black Friday day +84%, Cyber week +31%
//    (Lebesgue 2025 panel, https://lebesgue.io/facebook-ads/are-meta-ads-worth-it-black-friday).
//  - Ecommerce Meta purchase CVR: apparel ~1.49%, beauty ~1.76%, home & garden ~1.22%
//    (Triple Whale, https://www.triplewhale.com/blog/facebook-ads-benchmarks).

import type { BusinessModel, MetaObjectiveId, MetaPlacementId, PrimaryConversion, VerticalId } from "./types.ts";

export const BENCHMARKS_VERIFIED = "2026-11";

export interface VerticalBenchmark {
  label: string;
  businessModel: BusinessModel;
  primaryConversion: PrimaryConversion;
  meta: {
    /** Blended baseline CPM USD (non-Q4). */
    cpm: number;
    /** Link CTR. */
    ctr: number;
    /** Click -> primary conversion. */
    cvr: number;
  };
  google: {
    /** Average non-brand search CPC USD. */
    cpc: number;
    ctr: number;
    cvr: number;
    /** Benchmark cost per lead/acquisition on search, for reference in docs/coaching. */
    cpa: number;
  };
  /** 0-1 exposure to retail Q4 auction pressure. */
  q4Sensitivity: number;
  monthly: number[];
  weekday: number[];
  hourly: number[];
  /** Conversion lag share by day (index = days after click). */
  lag: number[];
  callShare: number;
  ageSkew: "young" | "young_adult" | "middle" | "older" | "broad";
  femaleShare: number;
  /** Reference benchmark industry name used in the published reports. */
  reportIndustry: string;
}

// Hour-of-day demand curves (24 values, normalized at use).
const HOURLY_ECOM = [2.2, 1.6, 1.2, 1, 1, 1.3, 2.2, 3.3, 4.2, 4.8, 5, 5.1, 5.3, 5.1, 5, 5, 5.1, 5.3, 5.6, 6.1, 6.6, 6.5, 5.4, 3.6];
const HOURLY_B2B = [0.6, 0.4, 0.3, 0.3, 0.4, 0.9, 2.2, 4.4, 6.8, 7.8, 7.9, 7.4, 6.6, 7.1, 7.3, 7, 6.2, 4.7, 3.1, 2.4, 2, 1.7, 1.3, 0.9];
const HOURLY_LOCAL_SERVICE = [1.4, 1, 0.8, 0.7, 0.8, 1.5, 3.4, 5.6, 6.6, 6.7, 6.4, 6, 5.7, 5.8, 5.9, 5.8, 5.5, 5, 4.6, 4.2, 3.7, 3.1, 2.4, 1.8];
const HOURLY_RESTAURANT = [1.2, 0.8, 0.5, 0.3, 0.3, 0.5, 1.2, 2.1, 2.6, 3, 4.5, 7.6, 7.8, 4.6, 3.3, 3.6, 5.4, 8.6, 9.2, 7.6, 5.2, 3.6, 2.4, 1.8];
const HOURLY_APP = [3, 2.2, 1.5, 1.1, 1, 1.4, 2.6, 3.8, 4.2, 4.3, 4.3, 4.5, 4.7, 4.5, 4.3, 4.3, 4.5, 4.9, 5.4, 6, 6.5, 6.6, 6, 4.5];

// Monthly demand indices Jan..Dec (mean ~1).
const M_APPAREL = [0.82, 0.8, 0.9, 0.95, 1, 0.92, 0.9, 0.98, 0.96, 1.02, 1.35, 1.4];
const M_SUPPLEMENT = [1.3, 1.08, 1.02, 0.98, 0.98, 0.94, 0.92, 0.94, 0.98, 0.96, 0.96, 0.94];
const M_PLUMBING = [1.18, 1.06, 1.02, 0.98, 0.96, 0.98, 1.02, 1, 0.94, 0.92, 0.96, 1.08];
const M_SAAS = [1.08, 1.06, 1.08, 1.04, 1.02, 0.94, 0.9, 0.92, 1.04, 1.06, 0.98, 0.78];
const M_FITNESS_APP = [1.45, 1.15, 1.06, 1.02, 1.02, 0.94, 0.9, 0.88, 0.94, 0.92, 0.86, 0.86];
const M_RESTAURANT = [0.9, 0.96, 1.02, 1.02, 1.06, 1.02, 1, 0.98, 0.98, 1, 1.02, 1.04];
const M_MORTGAGE = [0.86, 0.94, 1.08, 1.12, 1.12, 1.1, 1.06, 1.02, 0.98, 0.96, 0.9, 0.86];
const M_COURSE = [1.32, 1.1, 1.04, 0.98, 0.94, 0.88, 0.86, 0.94, 1.02, 1, 0.98, 0.94];
const M_PET = [0.98, 0.96, 0.98, 1, 1, 0.98, 0.98, 0.98, 0.98, 1, 1.06, 1.1];
const M_CLEANING = [1.02, 0.94, 1.12, 1.16, 1.06, 0.98, 0.92, 0.94, 0.96, 0.98, 1.04, 1.08];
const M_FLAT = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];

// Weekday demand Sun..Sat.
const W_ECOM = [1.06, 1.04, 1, 0.98, 0.97, 0.96, 0.99];
const W_B2B = [0.42, 1.22, 1.24, 1.22, 1.18, 1.02, 0.4];
const W_LOCAL = [0.78, 1.14, 1.1, 1.06, 1.04, 0.98, 0.9];
const W_RESTAURANT = [1.08, 0.82, 0.84, 0.9, 0.98, 1.22, 1.24];
const W_APP = [1.08, 1.06, 0.98, 0.96, 0.95, 0.94, 1.03];

// Lag curves: share of eventual conversions by days after click.
const LAG_IMPULSE = [0.64, 0.12, 0.06, 0.04, 0.03, 0.025, 0.02, 0.015, 0.012, 0.01, 0.008, 0.007, 0.006, 0.005];
const LAG_CONSIDERED = [0.46, 0.14, 0.08, 0.06, 0.05, 0.04, 0.03, 0.025, 0.02, 0.018, 0.016, 0.014, 0.012, 0.01, 0.009, 0.008, 0.007, 0.006, 0.005, 0.005, 0.005];
const LAG_URGENT = [0.86, 0.08, 0.03, 0.015, 0.01, 0.005];
const LAG_B2B = [0.38, 0.12, 0.08, 0.06, 0.05, 0.04, 0.035, 0.03, 0.026, 0.022, 0.02, 0.018, 0.016, 0.015, 0.014, 0.013, 0.012, 0.011, 0.01, 0.01, 0.009, 0.009, 0.008, 0.008, 0.007, 0.007, 0.007, 0.006, 0.006, 0.006];
const LAG_APP = [0.82, 0.09, 0.04, 0.02, 0.015, 0.01, 0.005];

export const VERTICALS: Record<VerticalId, VerticalBenchmark> = {
  dtc_apparel: {
    label: "DTC apparel",
    businessModel: "ecommerce",
    primaryConversion: "purchase",
    meta: { cpm: 11.8, ctr: 0.0122, cvr: 0.0152 },
    google: { cpc: 1.45, ctr: 0.068, cvr: 0.031, cpa: 46 },
    q4Sensitivity: 1,
    monthly: M_APPAREL,
    weekday: W_ECOM,
    hourly: HOURLY_ECOM,
    lag: LAG_IMPULSE,
    callShare: 0,
    ageSkew: "young_adult",
    femaleShare: 0.62,
    reportIndustry: "Apparel / Fashion & Jewelry",
  },
  supplements: {
    label: "Supplements & wellness",
    businessModel: "subscription_ecommerce",
    primaryConversion: "purchase",
    meta: { cpm: 13.2, ctr: 0.0108, cvr: 0.0185 },
    google: { cpc: 2.1, ctr: 0.062, cvr: 0.034, cpa: 62 },
    q4Sensitivity: 0.8,
    monthly: M_SUPPLEMENT,
    weekday: W_ECOM,
    hourly: HOURLY_ECOM,
    lag: LAG_CONSIDERED,
    callShare: 0,
    ageSkew: "middle",
    femaleShare: 0.6,
    reportIndustry: "Health & Fitness / Beauty & Personal Care",
  },
  home_services: {
    label: "Home services (local)",
    businessModel: "local_service",
    primaryConversion: "call",
    meta: { cpm: 9.6, ctr: 0.0092, cvr: 0.068 },
    google: { cpc: 7.85, ctr: 0.053, cvr: 0.102, cpa: 90 },
    q4Sensitivity: 0.35,
    monthly: M_PLUMBING,
    weekday: W_LOCAL,
    hourly: HOURLY_LOCAL_SERVICE,
    lag: LAG_URGENT,
    callShare: 0.58,
    ageSkew: "older",
    femaleShare: 0.55,
    reportIndustry: "Home & Home Improvement",
  },
  b2b_saas: {
    label: "B2B SaaS",
    businessModel: "saas",
    primaryConversion: "lead",
    meta: { cpm: 18.5, ctr: 0.0068, cvr: 0.026 },
    google: { cpc: 6.9, ctr: 0.052, cvr: 0.044, cpa: 155 },
    q4Sensitivity: 0.3,
    monthly: M_SAAS,
    weekday: W_B2B,
    hourly: HOURLY_B2B,
    lag: LAG_B2B,
    callShare: 0.04,
    ageSkew: "middle",
    femaleShare: 0.44,
    reportIndustry: "Business Services / B2B",
  },
  mobile_app: {
    label: "Mobile app (fitness)",
    businessModel: "app",
    primaryConversion: "install",
    meta: { cpm: 9.2, ctr: 0.0118, cvr: 0.27 },
    google: { cpc: 1.15, ctr: 0.05, cvr: 0.16, cpa: 4.2 },
    q4Sensitivity: 0.6,
    monthly: M_FITNESS_APP,
    weekday: W_APP,
    hourly: HOURLY_APP,
    lag: LAG_APP,
    callShare: 0,
    ageSkew: "young",
    femaleShare: 0.52,
    reportIndustry: "Health & Fitness (apps)",
  },
  restaurant: {
    label: "Local restaurant",
    businessModel: "local_venue",
    primaryConversion: "order",
    meta: { cpm: 7.6, ctr: 0.0142, cvr: 0.046 },
    google: { cpc: 2.06, ctr: 0.074, cvr: 0.072, cpa: 30.27 },
    q4Sensitivity: 0.4,
    monthly: M_RESTAURANT,
    weekday: W_RESTAURANT,
    hourly: HOURLY_RESTAURANT,
    lag: LAG_URGENT,
    callShare: 0.22,
    ageSkew: "young_adult",
    femaleShare: 0.55,
    reportIndustry: "Restaurants & Food",
  },
  mortgage: {
    label: "Mortgage broker",
    businessModel: "lead_gen",
    primaryConversion: "lead",
    meta: { cpm: 16.2, ctr: 0.0084, cvr: 0.058 },
    google: { cpc: 11.8, ctr: 0.061, cvr: 0.045, cpa: 145 },
    q4Sensitivity: 0.3,
    monthly: M_MORTGAGE,
    weekday: W_LOCAL,
    hourly: HOURLY_B2B,
    lag: LAG_CONSIDERED,
    callShare: 0.3,
    ageSkew: "middle",
    femaleShare: 0.5,
    reportIndustry: "Finance & Insurance / Real Estate",
  },
  online_course: {
    label: "Online course creator",
    businessModel: "info_product",
    primaryConversion: "lead",
    meta: { cpm: 12.4, ctr: 0.0112, cvr: 0.092 },
    google: { cpc: 3.2, ctr: 0.064, cvr: 0.062, cpa: 52 },
    q4Sensitivity: 0.55,
    monthly: M_COURSE,
    weekday: W_APP,
    hourly: HOURLY_APP,
    lag: LAG_CONSIDERED,
    callShare: 0,
    ageSkew: "young_adult",
    femaleShare: 0.58,
    reportIndustry: "Education & Instruction",
  },
  pet_subscription: {
    label: "Pet food subscription",
    businessModel: "subscription_ecommerce",
    primaryConversion: "subscription",
    meta: { cpm: 12.6, ctr: 0.0121, cvr: 0.021 },
    google: { cpc: 1.95, ctr: 0.071, cvr: 0.048, cpa: 41 },
    q4Sensitivity: 0.75,
    monthly: M_PET,
    weekday: W_ECOM,
    hourly: HOURLY_ECOM,
    lag: LAG_CONSIDERED,
    callShare: 0,
    ageSkew: "middle",
    femaleShare: 0.64,
    reportIndustry: "Animals & Pets",
  },
  cleaning_service: {
    label: "Home cleaning service",
    businessModel: "local_service",
    primaryConversion: "booking",
    meta: { cpm: 9.1, ctr: 0.0101, cvr: 0.064 },
    google: { cpc: 5.6, ctr: 0.06, cvr: 0.094, cpa: 62 },
    q4Sensitivity: 0.35,
    monthly: M_CLEANING,
    weekday: W_LOCAL,
    hourly: HOURLY_LOCAL_SERVICE,
    lag: LAG_IMPULSE,
    callShare: 0.34,
    ageSkew: "middle",
    femaleShare: 0.68,
    reportIndustry: "Personal Services / Home & Home Improvement",
  },
  ecommerce_general: {
    label: "Ecommerce (general)",
    businessModel: "ecommerce",
    primaryConversion: "purchase",
    meta: { cpm: 12.2, ctr: 0.0115, cvr: 0.016 },
    google: { cpc: 1.9, ctr: 0.065, cvr: 0.03, cpa: 58 },
    q4Sensitivity: 0.9,
    monthly: M_APPAREL,
    weekday: W_ECOM,
    hourly: HOURLY_ECOM,
    lag: LAG_IMPULSE,
    callShare: 0,
    ageSkew: "broad",
    femaleShare: 0.55,
    reportIndustry: "Shopping, Collectibles & Gifts",
  },
  local_general: {
    label: "Local business (general)",
    businessModel: "local_service",
    primaryConversion: "lead",
    meta: { cpm: 9.4, ctr: 0.0098, cvr: 0.06 },
    google: { cpc: 4.6, ctr: 0.062, cvr: 0.085, cpa: 66.69 },
    q4Sensitivity: 0.4,
    monthly: M_FLAT,
    weekday: W_LOCAL,
    hourly: HOURLY_LOCAL_SERVICE,
    lag: LAG_IMPULSE,
    callShare: 0.35,
    ageSkew: "broad",
    femaleShare: 0.52,
    reportIndustry: "All industries (median)",
  },
};

export const VERTICAL_IDS = Object.keys(VERTICALS) as VerticalId[];

/** Map free-form vertical text (BYO) to a known vertical. */
export function normalizeVertical(v: string): VerticalId {
  const s = v.toLowerCase();
  if ((VERTICAL_IDS as string[]).includes(s)) return s as VerticalId;
  const rules: [RegExp, VerticalId][] = [
    [/mortgage|loan|lend|credit|insur|bank|financ|real estate|realtor|housing/, "mortgage"],
    [/saas|software|b2b|platform|crm|erp|api|cloud|devtool/, "b2b_saas"],
    [/app\b|mobile|ios|android|game/, "mobile_app"],
    [/supplement|vitamin|nutrition|protein|wellness|cbd|greens|collagen/, "supplements"],
    [/plumb|hvac|electric|roof|landscap|pest|contractor|repair|handyman|garage door|locksmith/, "home_services"],
    [/clean|maid|janitor/, "cleaning_service"],
    [/restaurant|cafe|coffee|bar\b|pizza|taco|food truck|bakery|catering|diner/, "restaurant"],
    [/course|coach|educat|tutor|school|training|academy|webinar/, "online_course"],
    [/pet|dog|cat\b|vet/, "pet_subscription"],
    [/apparel|clothing|fashion|shoe|jewel|wear|boutique/, "dtc_apparel"],
    [/shop|store|ecom|retail|brand|product|goods|beauty|cosmetic|home decor|furniture/, "ecommerce_general"],
    [/local|service|salon|spa|dental|dentist|clinic|gym|studio|law|attorney/, "local_general"],
  ];
  for (const [re, id] of rules) if (re.test(s)) return id;
  return "ecommerce_general";
}

// ---------- Meta placement & objective baselines ----------

/** Placement CPM / CTR multipliers vs the brand's blended baseline, plus Advantage+ delivery share.
 * Reels/Stories inventory is cheaper but clicks less; Audience Network is cheap and low quality. */
export const PLACEMENT_FACTORS: Record<MetaPlacementId, { cpm: number; ctr: number; share: number }> = {
  facebook_feed: { cpm: 1.18, ctr: 1.15, share: 0.27 },
  facebook_profile_feed: { cpm: 0.9, ctr: 0.7, share: 0.01 },
  facebook_marketplace: { cpm: 0.85, ctr: 1.05, share: 0.05 },
  facebook_video_feeds: { cpm: 0.75, ctr: 0.6, share: 0.03 },
  facebook_right_column: { cpm: 0.35, ctr: 0.35, share: 0.02 },
  facebook_stories: { cpm: 0.65, ctr: 0.6, share: 0.04 },
  facebook_reels: { cpm: 0.62, ctr: 0.7, share: 0.06 },
  facebook_search: { cpm: 1.0, ctr: 1.2, share: 0.005 },
  instagram_feed: { cpm: 1.12, ctr: 0.92, share: 0.17 },
  instagram_profile_feed: { cpm: 0.95, ctr: 0.7, share: 0.01 },
  instagram_explore: { cpm: 0.9, ctr: 0.75, share: 0.03 },
  instagram_stories: { cpm: 0.78, ctr: 0.62, share: 0.1 },
  instagram_reels: { cpm: 0.82, ctr: 0.72, share: 0.12 },
  threads_feed: { cpm: 0.55, ctr: 0.55, share: 0.02 },
  messenger_inbox: { cpm: 0.6, ctr: 0.35, share: 0.005 },
  messenger_stories: { cpm: 0.5, ctr: 0.4, share: 0.005 },
  audience_network: { cpm: 0.3, ctr: 0.55, share: 0.04 },
};

export const OBJECTIVE_FACTORS: Record<MetaObjectiveId, { cpmMult: number; ctrMult: number; cvrMult: number; result: string }> = {
  OUTCOME_AWARENESS: { cpmMult: 0.55, ctrMult: 0.45, cvrMult: 0.4, result: "Reach" },
  OUTCOME_TRAFFIC: { cpmMult: 0.78, ctrMult: 1.35, cvrMult: 0.55, result: "Link clicks" },
  OUTCOME_ENGAGEMENT: { cpmMult: 0.7, ctrMult: 0.8, cvrMult: 0.5, result: "Post engagements" },
  OUTCOME_LEADS: { cpmMult: 1.08, ctrMult: 1.0, cvrMult: 1.0, result: "Leads" },
  OUTCOME_APP_PROMOTION: { cpmMult: 0.95, ctrMult: 1.05, cvrMult: 1.0, result: "App installs" },
  OUTCOME_SALES: { cpmMult: 1.15, ctrMult: 0.95, cvrMult: 1.0, result: "Purchases" },
};

/** Meta's US adult (18+) audience share by age band (users skew slightly younger than census). */
export const META_US_AGE_SHARE: Record<"18-24" | "25-34" | "35-44" | "45-54" | "55-64" | "65+", number> = {
  "18-24": 0.13,
  "25-34": 0.21,
  "35-44": 0.19,
  "45-54": 0.16,
  "55-64": 0.15,
  "65+": 0.16,
};
export const META_US_FEMALE_SHARE = 0.53;

/** Approx Meta (Facebook + Instagram) reachable adults 18+ in the US. Approximation from Meta ad
 * reach figures reported by DataReportal 2025 (Facebook ~194M, Instagram ~171M, deduplicated ~238M). */
export const META_US_ADULTS = 238_000_000;

// ---------- Shared retail calendar ----------

/** Fourth Thursday of November. */
export function thanksgiving(year: number): string {
  const nov1 = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstThu = 1 + ((4 - nov1 + 7) % 7);
  return iso(year, 11, firstThu + 21);
}

function iso(y: number, m: number, d: number): string {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}

function addDaysIso(date: string, n: number): string {
  return new Date(new Date(date + "T00:00:00Z").getTime() + n * 86_400_000).toISOString().slice(0, 10);
}

/** Nth weekday (0=Sun) of a month. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return iso(year, month, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}

export interface CalendarDay {
  /** Auction cost pressure at full retail sensitivity (1 = annual average). */
  cost: number;
  /** Ecommerce purchase demand at full retail sensitivity. */
  demand: number;
  events: string[];
}

/** Retail auction pressure and demand for a date (any year). At q4Sensitivity 1 the Black Friday CPM
 * lands ~+84% over the annual baseline, Cyber Monday ~+70%, January ~-20%, matching 2024-2025 data. */
export function retailCalendar(date: string): CalendarDay {
  const y = Number(date.slice(0, 4));
  const md = date.slice(5);
  const tg = thanksgiving(y);
  const bf = addDaysIso(tg, 1);
  const cm = addDaysIso(tg, 4);
  const greenMonday = nthWeekday(y, 12, 1, 2);
  const events: string[] = [];
  let cost = 1;
  let demand = 1;
  const between = (a: string, b: string) => date >= a && date <= b;

  if (md <= "01-15") [cost, demand] = [0.8, 0.82];
  else if (md <= "01-31") [cost, demand] = [0.85, 0.86];
  else if (md <= "02-29") [cost, demand] = [0.9, 0.9];
  else if (md <= "03-31") [cost, demand] = [0.95, 0.96];
  else if (md <= "04-30") [cost, demand] = [0.97, 0.97];
  else if (md <= "05-31") [cost, demand] = [1.0, 1.0];
  else if (md <= "06-30") [cost, demand] = [0.98, 0.97];
  else if (md <= "08-31") [cost, demand] = [1.0, 0.98];
  else if (md <= "09-30") [cost, demand] = [1.0, 0.98];
  else if (md <= "10-15") [cost, demand] = [1.05, 1.0];
  else if (md <= "10-31") [cost, demand] = [1.12, 1.02];
  else if (md <= "11-14") [cost, demand] = [1.22, 1.1];
  else if (date < addDaysIso(tg, -3)) [cost, demand] = [1.35, 1.2];

  // Valentine's and Mother's Day bumps.
  if (between(iso(y, 2, 7), iso(y, 2, 13))) {
    cost += 0.06;
    demand += 0.08;
    events.push("Valentine's Day shopping");
  }
  const mothers = nthWeekday(y, 5, 0, 2);
  if (between(addDaysIso(mothers, -7), addDaysIso(mothers, -1))) {
    cost += 0.05;
    demand += 0.08;
    events.push("Mother's Day shopping");
  }
  // Mid-July marketplace sales event (second Tuesday-Wednesday of July).
  const julySale = nthWeekday(y, 7, 2, 2);
  if (between(julySale, addDaysIso(julySale, 1))) {
    cost += 0.08;
    demand += 0.1;
    events.push("Mid-July marketplace sales event");
  }
  // US election years: political spend crowds auctions Oct 1 - Election Day (first Tue after first Mon of Nov).
  if (y % 2 === 0) {
    const firstMon = nthWeekday(y, 11, 1, 1);
    const election = addDaysIso(firstMon, 1);
    if (between(iso(y, 10, 1), election)) {
      cost += 0.06;
      events.push(y % 4 === 0 ? "Presidential election ad spend" : "Midterm election ad spend");
    }
  }

  // BFCM window.
  if (between(addDaysIso(tg, -3), addDaysIso(tg, -1))) {
    [cost, demand] = [1.5, 1.55];
    events.push("Black Friday week");
  } else if (date === tg) {
    [cost, demand] = [1.58, 1.65];
    events.push("Thanksgiving");
  } else if (date === bf) {
    [cost, demand] = [1.84, 2.6];
    events.push("Black Friday");
  } else if (between(addDaysIso(bf, 1), addDaysIso(bf, 2))) {
    [cost, demand] = [1.62, 1.95];
    events.push("Cyber Weekend");
  } else if (date === cm) {
    [cost, demand] = [1.7, 2.3];
    events.push("Cyber Monday");
  } else if (between(addDaysIso(cm, 1), iso(y, 12, 7))) {
    [cost, demand] = [1.4, 1.45];
    events.push("Cyber Week extensions");
  } else if (md >= "12-08" && md <= "12-15") {
    [cost, demand] = [1.32, 1.42];
    if (date === greenMonday) {
      cost += 0.06;
      demand += 0.15;
      events.push("Green Monday");
    }
    events.push("Holiday shopping");
  } else if (md >= "12-16" && md <= "12-21") {
    [cost, demand] = [1.25, 1.3];
    events.push("Holiday shipping cutoff");
  } else if (md >= "12-22" && md <= "12-24") {
    [cost, demand] = [1.08, 0.95];
    events.push("Christmas Eve week");
  } else if (md === "12-25") {
    [cost, demand] = [0.95, 0.75];
    events.push("Christmas Day");
  } else if (md >= "12-26") {
    [cost, demand] = [0.82, 1.08];
    events.push("Post-holiday sales");
  } else if (md === "01-01") {
    events.push("New Year's Day");
  }
  if (md >= "01-01" && md <= "01-21") events.push("New Year resolutions season");
  return { cost, demand, events };
}

/** Day-of-week auction cost factor (Sun..Sat): weekend inventory is a bit cheaper. */
export const COST_DOW = [0.96, 1.02, 1.03, 1.02, 1.0, 0.98, 0.95];

/** Google Search CPCs feel retail pressure about half as much as Meta CPMs. */
export const GOOGLE_PRESSURE_SHARE = 0.45;

// ---------- Search volume buckets ----------

/** Keyword Planner reports average monthly searches rounded to these values. */
export const VOLUME_BUCKETS = [
  0, 10, 20, 30, 40, 50, 70, 90, 110, 140, 170, 210, 260, 320, 390, 480, 590, 720, 880, 1000, 1300, 1600, 1900, 2400, 2900,
  3600, 4400, 5400, 6600, 8100, 9900, 12100, 14800, 18100, 22200, 27100, 33100, 40500, 49500, 60500, 74000, 90500, 110000,
  135000, 165000, 201000, 246000, 301000, 368000, 450000, 550000, 673000, 823000, 1000000, 1220000, 1500000, 1830000, 2240000,
  2740000, 3350000, 4090000, 5000000,
];

export function roundVolume(v: number): number {
  if (v <= 5) return v <= 0 ? 0 : 10;
  let best = VOLUME_BUCKETS[0]!;
  for (const b of VOLUME_BUCKETS) if (Math.abs(Math.log(b || 1) - Math.log(v)) < Math.abs(Math.log(best || 1) - Math.log(v))) best = b;
  return best;
}
