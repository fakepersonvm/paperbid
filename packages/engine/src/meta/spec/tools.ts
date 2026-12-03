// OWNER: meta-spec. Constants for Business portfolio, billing, catalogs, instant forms,
// experiments, automated rules, recommendations / opportunity score, Ad Library and object limits.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Business portfolio (formerly Business Manager): "About business portfolios"
//   https://www.facebook.com/business/help/486932075688253 (confirmed 2026-11-30; replaces 1710077379203657, which
//   did not surface: Pages, Instagram and Threads accounts, ad accounts, catalogs and datasets in one place;
//   needed for monthly invoicing, political ads, domain verification and block lists)
// - Billing: payment thresholds, automatic vs manual (prepaid) payments, billing date. Confirmed 2026-11-30:
//   "When Meta charges you for ads" https://www.facebook.com/business/help/105373712886516 (charged at the payment
//   threshold and again on the monthly bill date for leftover costs; no bill-date charge under $1.00 USD) and
//   "About automatic payment" https://www.facebook.com/business/help/2210505862314642 (cards and PayPal are
//   automatic; available funds are applied first). The threshold ladder amounts below stay a sim model.
// - Catalogs (Commerce Manager): required fields id, title, description, availability, condition,
//   price, link, image_link, brand https://www.facebook.com/business/help/120325381656392 did not surface; the same
//   columns are confirmed 2026-11-30 by "Create a data feed for your catalog using a template"
//   https://www.facebook.com/business/help/1898524300466211 (all required fields must be filled)
// - Instant forms: form types "More volume", "Higher intent", "Rich creative"; question types;
//   privacy policy required https://www.facebook.com/business/help/1441016272585779 did not surface; replaced by
//   "About privacy policies for lead ads" https://www.facebook.com/business/help/1247534515288168 (confirmed
//   2026-11-30: "A privacy policy is required to run a lead ad"; no direct PDF or download links) and "About lead ads
//   with instant form" https://www.facebook.com/business/help/761812391313386 (at least one question; up to 100
//   saved forms). Confirmed: "About instant form types" https://www.facebook.com/business/help/252352181957512
//   (More volume is the default; Higher intent adds a review screen and runs only in Facebook and
//   Instagram mobile feeds; Rich creative makes the intro mandatory) and "About lead ads with instant
//   form" https://www.facebook.com/business/help/761812391313386 (at least 1 question; only the latest
//   100 saved forms are kept). Meta's pages disagree on the privacy policy: "About privacy policies for
//   lead ads" https://www.facebook.com/business/help/1247534515288168 says it is required, while
//   https://www.facebook.com/business/help/1019886738092553 and 761812391313386 call it optional. We
//   keep it required, which matches the lead ads terms page.
// - A/B testing: variables creative/audience/placement/custom. Confirmed 2026-11-30: "About A/B testing for
//   Meta Ads" https://www.facebook.com/business/help/1738164643098669 (versions shown to separate audience
//   segments so nobody sees both, judged on cost per result or cost per conversion lift; same budget for a fair
//   test) and "Ways to create an A/B test" https://www.facebook.com/business/help/1159714227408868 (campaigns
//   or ad sets already in a test can't join another). Neither states the 2-5 versions or 1-30 day limits, which
//   come from the Experiments tool UI and stay a sim model (EXPERIMENT_LIMITS).
// - Conversion lift / brand lift (Experiments): 1693381447650068 did not surface; replaced by "About conversion
//   lift" https://www.facebook.com/business/help/221353413010930 (confirmed 2026-11-30: a campaign from the past year
//   with $5,000+ USD spend and 500+ conversions, prorated past 90 days; CAPI with EMQ above 5 or a supported
//   low-funnel source) and "About lift and holdouts" https://www.facebook.com/business/help/552097218528551
// - Automated rules. Confirmed 2026-11-30: "About automated rules" https://www.facebook.com/business/help/1694779440789213,
//   "Limits to automated rules" https://www.facebook.com/business/help/222640851458826 (up to 250 rules per ad
//   account, active and inactive; one of each condition per rule; one level per rule; no rules on ads about social
//   issues, elections or politics) and "Best practices" https://www.facebook.com/business/help/542231668359704
//   (rules are usually checked every 30 to 60 minutes).
// - Opportunity score (0-100, recommendations with point values; launched 2024)
//   https://www.facebook.com/business/help/804913634782260 (confirmed "About opportunity score": 0-100,
//   points per recommendation, dismissing doesn't change the score, not shown when the account has an
//   error; replaces 1176080130318380)
// - Ad Library https://www.facebook.com/ads/library (EU/UK ads and ads about social issues show
//   reach/spend data; others show active ads only)
// - Ad limits per Page (based on Page's highest monthly ad spend)
//   https://www.facebook.com/business/help/766697140509126 (confirmed; replaces 1384133445289848):
//   250 ads under $100K, 1,000 under $1M, 5,000 under $10M, 20,000 at $10M or more in the highest
//   spending calendar month; running and in-review ads count; tier upgrades 2-3 days after qualifying.

export const BUSINESS_ROLES = ["full_control", "partial_access"] as const;
export const AD_ACCOUNT_TASKS = ["manage_campaigns", "view_performance", "manage_creative_hub", "manage_ad_account"] as const;

export const PAYMENT_METHOD_TYPES = ["credit_card", "debit_card", "paypal", "bank_account", "prepaid_funds", "ad_credit"] as const;
export type MetaPaymentMethodType = (typeof PAYMENT_METHOD_TYPES)[number];
export const PAYMENT_METHOD_LABELS: Record<MetaPaymentMethodType, string> = {
  credit_card: "Credit card",
  debit_card: "Debit card",
  paypal: "PayPal",
  bank_account: "Bank account (direct debit)",
  prepaid_funds: "Prepaid funds",
  ad_credit: "Ad credit",
};

/** Simulated billing thresholds (USD). Meta starts new accounts low and raises the threshold
 * after successful payments; exact amounts vary by account and aren't published. */
export const BILLING = {
  paymentModels: ["automatic", "manual"] as const,
  thresholdLadderUSD: [25, 50, 100, 250, 500, 750],
  /** Successful threshold charges before stepping up the ladder (simulated). */
  chargesPerStep: 2,
  /** Monthly billing date: day of month (simulated: account creation day). */
  failedPaymentRetryHours: 24,
  /** Delivery stops when a payment fails until resolved ("Account unsettled"). */
  failedPaymentStopsDelivery: true,
  taxRate: 0,
} as const;

export const CATALOG_VERTICALS = ["commerce", "hotels", "flights", "destinations", "home_listings", "vehicles", "media_titles"] as const;
export type MetaCatalogVertical = (typeof CATALOG_VERTICALS)[number];
export const CATALOG_VERTICAL_LABELS: Record<MetaCatalogVertical, string> = {
  commerce: "Online products",
  hotels: "Travel: hotels",
  flights: "Travel: flights",
  destinations: "Travel: destinations",
  home_listings: "Real estate: home listings",
  vehicles: "Automotive: vehicles",
  media_titles: "Entertainment and media",
};
export const PRODUCT_REQUIRED_FIELDS = ["id", "title", "description", "availability", "condition", "price", "link", "image_link", "brand"] as const;
export const PRODUCT_AVAILABILITY = ["in stock", "out of stock", "preorder", "available for order", "discontinued"] as const;
export const PRODUCT_CONDITION = ["new", "refurbished", "used"] as const;
export const PRODUCT_SET_FILTER_FIELDS = ["brand", "product_type", "google_product_category", "price", "sale_price", "availability", "condition", "custom_label_0", "custom_label_1", "custom_label_2", "custom_label_3", "custom_label_4", "retailer_id", "title"] as const;
export const PRODUCT_SET_FILTER_OPERATORS = ["is", "is_not", "contains", "does_not_contain", "is_any_of", "is_greater_than", "is_less_than"] as const;
export const CATALOG_LIMITS = { productsPerCatalogSim: 500, productSetsPerCatalog: 1000, feedsPerCatalog: 100 } as const;

export const LEAD_FORM_TYPES = [
  { id: "MORE_VOLUME", label: "More volume", description: "Make your form quick to fill out and easy to submit on a mobile device." },
  { id: "HIGHER_INTENT", label: "Higher intent", description: "Add a step that gives people a chance to review and confirm their info." },
  { id: "RICH_CREATIVE", label: "Rich creative", description: "Add images and text to tell people more about your business." },
] as const;
export type MetaLeadFormType = (typeof LEAD_FORM_TYPES)[number]["id"];

/** Pre-fill question types (Meta autofills from profile) and custom question types. */
export const LEAD_FORM_PREFILL_QUESTIONS = ["EMAIL", "FULL_NAME", "FIRST_NAME", "LAST_NAME", "PHONE", "STREET_ADDRESS", "CITY", "STATE", "ZIP", "COUNTRY", "DATE_OF_BIRTH", "GENDER", "JOB_TITLE", "COMPANY_NAME", "WORK_EMAIL", "WORK_PHONE_NUMBER"] as const;
export type MetaLeadPrefillQuestion = (typeof LEAD_FORM_PREFILL_QUESTIONS)[number];
export const LEAD_FORM_CUSTOM_QUESTION_TYPES = ["MULTIPLE_CHOICE", "SHORT_ANSWER", "CONDITIONAL", "APPOINTMENT_REQUEST", "STORE_LOCATOR"] as const;
export type MetaLeadCustomQuestionType = (typeof LEAD_FORM_CUSTOM_QUESTION_TYPES)[number];
export const LEAD_FORM_LIMITS = { maxQuestions: 15, maxChoices: 20, headlineMax: 60, descriptionMax: 1000, minQuestions: 1 } as const;
export const LEAD_STAGES = ["new", "contacted", "qualified", "converted", "unqualified", "lost"] as const;
export type MetaLeadStage = (typeof LEAD_STAGES)[number];
/** Bounded storage: leads kept per form. */
export const LEADS_KEPT_PER_FORM = 2000;

export const EXPERIMENT_TYPES = ["AB_TEST", "CONVERSION_LIFT", "BRAND_LIFT"] as const;
export type MetaExperimentType = (typeof EXPERIMENT_TYPES)[number];
export const AB_TEST_VARIABLES = ["CREATIVE", "AUDIENCE", "PLACEMENT", "CUSTOM", "CAMPAIGN_COMPARISON"] as const;
export type MetaAbTestVariable = (typeof AB_TEST_VARIABLES)[number];
export const EXPERIMENT_LIMITS = { minCells: 2, maxCells: 5, minDays: 1, maxDays: 30, recommendedMinDays: 7, winnerConfidence: 0.8, liftHoldoutPctDefault: 10 } as const;
export const AB_TEST_KEY_METRICS = ["cost_per_result", "cost_per_purchase", "cost_per_lead", "cost_per_landing_page_view", "cost_per_link_click", "cost_per_app_install", "cost_per_thruplay", "cpm", "purchase_roas"] as const;

export const RULE_ACTIONS = [
  { id: "TURN_OFF", label: "Turn off campaigns / ad sets / ads" },
  { id: "TURN_ON", label: "Turn on campaigns / ad sets / ads" },
  { id: "NOTIFY", label: "Send notification only" },
  { id: "INCREASE_DAILY_BUDGET", label: "Increase daily budget by" },
  { id: "DECREASE_DAILY_BUDGET", label: "Decrease daily budget by" },
  { id: "INCREASE_LIFETIME_BUDGET", label: "Increase lifetime budget by" },
  { id: "DECREASE_LIFETIME_BUDGET", label: "Decrease lifetime budget by" },
  { id: "INCREASE_BID", label: "Increase manual bid by" },
  { id: "DECREASE_BID", label: "Decrease manual bid by" },
] as const;
export type MetaRuleAction = (typeof RULE_ACTIONS)[number]["id"];
export const RULE_METRICS = ["spend", "results", "cost_per_result", "impressions", "reach", "frequency", "cpm", "link_clicks", "cpc_link", "ctr_link", "purchases", "cost_per_purchase", "purchase_roas", "leads", "cost_per_lead", "lifetime_spend", "hours_since_creation", "daily_budget"] as const;
export type MetaRuleMetric = (typeof RULE_METRICS)[number];
export const RULE_OPERATORS = ["GREATER_THAN", "LESS_THAN", "EQUAL", "IN_RANGE", "NOT_IN_RANGE"] as const;
export type MetaRuleOperator = (typeof RULE_OPERATORS)[number];
export const RULE_TIME_RANGES = ["TODAY", "YESTERDAY", "LAST_2_DAYS", "LAST_3_DAYS", "LAST_7_DAYS", "LAST_14_DAYS", "LAST_30_DAYS", "LIFETIME"] as const;
export type MetaRuleTimeRange = (typeof RULE_TIME_RANGES)[number];
export const RULE_SCHEDULES = [
  { id: "CONTINUOUSLY", label: "Continuously", description: "Rule runs as often as possible (usually every 30-60 minutes)." },
  { id: "DAILY", label: "Daily", description: "At 12:00 AM in your ad account time zone." },
  { id: "CUSTOM", label: "Custom", description: "Choose days and times." },
] as const;
export const RULE_LIMITS = { maxRulesPerAccount: 250, historyKept: 100, minBudgetChangeFrequencyHours: 12 } as const;

/** Recommendation types (Opportunity score). Points are what the recommendation adds to the score. */
export const RECOMMENDATION_TYPES = {
  ADVANTAGE_PLUS_CAMPAIGN_BUDGET: { title: "Use Advantage+ campaign budget", points: 6, level: "campaign" },
  ADVANTAGE_PLUS_AUDIENCE: { title: "Use Advantage+ audience", points: 8, level: "adset" },
  ADVANTAGE_PLUS_PLACEMENTS: { title: "Use Advantage+ placements", points: 6, level: "adset" },
  ADVANTAGE_PLUS_CREATIVE: { title: "Turn on Advantage+ creative enhancements", points: 4, level: "ad" },
  CONSOLIDATE_AD_SETS: { title: "Combine similar ad sets", points: 9, level: "campaign" },
  FIX_LEARNING_LIMITED: { title: "Fix ad sets with Learning limited", points: 8, level: "adset" },
  RAISE_BUDGET: { title: "Increase your budget", points: 5, level: "adset" },
  ADD_REELS_ASSETS: { title: "Add 9:16 media for Reels and Stories", points: 5, level: "ad" },
  CONVERSIONS_API: { title: "Set up the Conversions API", points: 10, level: "account" },
  IMPROVE_EMQ: { title: "Improve event match quality", points: 4, level: "account" },
  FLEXIBLE_FORMAT: { title: "Use flexible format", points: 4, level: "ad" },
  REMOVE_COST_CAP: { title: "Raise or remove your cost per result goal", points: 5, level: "adset" },
  DUPLICATE_AUDIENCE_OVERLAP: { title: "Reduce audience overlap", points: 3, level: "adset" },
  MIGRATE_TO_ADVANTAGE_PLUS: { title: "Turn on Advantage+ for your campaign", points: 10, level: "campaign" },
} as const;
export type MetaRecommendationType = keyof typeof RECOMMENDATION_TYPES;
export const OPPORTUNITY_SCORE = { min: 0, max: 100, refreshHours: 24 } as const;

/** Ad limits per Page (running + in review), by highest monthly ad spend of the Page's accounts.
 * Tiers 250 / 1,000 / 5,000 / 20,000 by highest-spend calendar month. Source:
 * https://www.facebook.com/business/help/766697140509126 (checked 2026-11-30). */
export const AD_LIMITS_PER_PAGE = [
  { maxMonthlySpendUSD: 100_000, limit: 250 },
  { maxMonthlySpendUSD: 1_000_000, limit: 1_000 },
  { maxMonthlySpendUSD: 10_000_000, limit: 5_000 },
  { maxMonthlySpendUSD: Infinity, limit: 20_000 },
] as const;

/** Object limits (simulated where Meta doesn't publish a figure). */
export const OBJECT_LIMITS = {
  campaignsPerAccount: 5000,
  adSetsPerCampaign: 5000,
  adsPerAdSet: 50,
  draftsPerAccount: 1000,
  mediaPerAccountSim: 300,
  savedReportsPerAccount: 100,
  columnPresetsPerAccount: 50,
  duplicateCopiesMax: 50,
} as const;

export const AD_LIBRARY = {
  categories: ["all", "issues_elections_politics", "housing", "employment", "financial_products_services"] as const,
  /** Ads with full transparency (reach, spend ranges, demographics): political ads, EU/UK-delivered ads. */
  transparencyCountries: ["GB", "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"],
  spendRangesUSD: ["<100", "100-499", "500-999", "1K-5K", "5K-10K", "10K-50K", "50K-100K", "100K-200K", "200K-500K", ">1M"],
  impressionRanges: ["<1K", "1K-5K", "5K-10K", "10K-50K", "50K-100K", "100K-200K", "200K-500K", "500K-1M", ">1M"],
} as const;

/** Simulated apps (App promotion) offered per brand: store + id format. */
export const APP_STORES = ["google_play", "itunes", "itunes_ipad"] as const;
export type MetaAppStore = (typeof APP_STORES)[number];
