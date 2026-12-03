// OWNER: meta-spec. Bid strategies, budgets and budget scheduling.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Meta Business Help Center, "About bid strategies" (Highest volume / Cost per result goal /
//   ROAS goal / Bid cap; "Highest value" for value optimization)
//   https://www.facebook.com/business/help/1619591734742116 (confirmed 2026-11-30: spend-based Highest volume /
//   Highest value, goal-based Cost per result goal / ROAS goal, manual Bid cap; 50-100+ weekly conversions
//   recommended; one bid strategy per Advantage+ campaign budget campaign). The renames are confirmed by "Changes to bid strategy options"
//   https://www.facebook.com/business/help/559588428575663 (Lowest cost -> Highest volume, Cost cap ->
//   Cost per result goal, Minimum ROAS -> ROAS goal; Highest value and Bid cap unchanged) and
//   "About cost per result goal" https://www.facebook.com/business/help/272336376749096 (works best
//   with 50-100 weekly conversions; may underspend in competitive auctions; judge on weekly averages).
// - Marketing API, Bid strategies: LOWEST_COST_WITHOUT_CAP, COST_CAP, LOWEST_COST_WITH_BID_CAP,
//   LOWEST_COST_WITH_MIN_ROAS  https://developers.facebook.com/docs/marketing-api/bidding/overview/bid-strategy
// - Marketing API, Advantage campaign budget
//   https://developers.facebook.com/docs/marketing-api/bidding/guides/advantage-campaign-budget
// - Meta Business Help Center, "About daily and lifetime budgets" (daily budgets may spend up to 75%
//   over on a day, never more than 7x the daily budget in a calendar week)
//   https://www.facebook.com/business/help/190490051321426 (confirmed: 175% daily cap, 7x per Sunday to
//   Saturday week; with ad set budget sharing up to 20% more, so 210% / 8.4x; mid-week starts and
//   changes prorate the rest of the week plus up to 25% of the daily budget)
// - Minimum budgets. Meta publishes no fixed amounts. "Best practices for minimum budgets"
//   https://www.facebook.com/business/help/203183363050448 (confirmed 2026-11-30: minimums vary by country, objective,
//   bid strategy and currency; a Cost per result goal ad set should have a daily budget of at least 5x the goal).
//   "Budget is too low" https://www.facebook.com/business/help/1870791083202806 (minimums are daily amounts and also
//   apply to lifetime budgets, per day of the schedule). The Marketing API "Ad Account Minimum Budgets" reference
//   https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/minimum_budgets
//   (read 2026-11-30): GET /act_<id>/minimum_budgets returns one row per currency with min_daily_budget_imp (billed on
//   impressions), min_daily_budget_video_views, min_daily_budget_high_freq (clicks, likes, engagement) and
//   min_daily_budget_low_freq (low-frequency events such as app installs), in the currency's minor units, and the
//   amounts are per account. The sim models that endpoint with MINIMUM_BUDGETS below: the table's shape is Meta's, the
//   amounts are SIM VALUES (not Meta's numbers), and validation reads the account currency's row.
// - Meta Business Help Center, "About budget scheduling" (daily budgets only, up to 50 high demand
//   periods per campaign or ad set, each at least 3 hours, scheduled budget at most 8x the daily budget)
//   https://www.facebook.com/business/help/633318028866693 (confirmed; replaces 1047638462626015)

import type { MetaBillingEvent } from "./objectives.ts";

export const META_BID_STRATEGIES = ["LOWEST_COST_WITHOUT_CAP", "COST_CAP", "LOWEST_COST_WITH_BID_CAP", "LOWEST_COST_WITH_MIN_ROAS"] as const;
export type MetaBidStrategy = (typeof META_BID_STRATEGIES)[number];

export interface MetaBidStrategyInfo {
  id: MetaBidStrategy;
  /** Ads Manager label. For VALUE goals, LOWEST_COST_WITHOUT_CAP is labeled "Highest value". */
  label: string;
  valueLabel?: string;
  description: string;
  /** Which amount input the UI shows. */
  amountField: null | "bidAmount" | "roasGoal";
  amountLabel?: string;
  /** Group in the "Bid strategy" dropdown. */
  group: "spend_based" | "goal_based" | "manual";
}

export const BID_STRATEGIES: Record<MetaBidStrategy, MetaBidStrategyInfo> = {
  LOWEST_COST_WITHOUT_CAP: {
    id: "LOWEST_COST_WITHOUT_CAP",
    label: "Highest volume",
    valueLabel: "Highest value",
    description: "Get the most results for your budget.",
    amountField: null,
    group: "spend_based",
  },
  COST_CAP: {
    id: "COST_CAP",
    label: "Cost per result goal",
    description: "Aim for a certain cost per result while maximizing the volume of results.",
    amountField: "bidAmount",
    amountLabel: "Cost per result goal",
    group: "goal_based",
  },
  LOWEST_COST_WITH_MIN_ROAS: {
    id: "LOWEST_COST_WITH_MIN_ROAS",
    label: "ROAS goal",
    description: "Aim for a certain return on ad spend while maximizing the value of results.",
    amountField: "roasGoal",
    amountLabel: "ROAS goal",
    group: "goal_based",
  },
  LOWEST_COST_WITH_BID_CAP: {
    id: "LOWEST_COST_WITH_BID_CAP",
    label: "Bid cap",
    description: "Set the highest that you want to bid in any auction.",
    amountField: "bidAmount",
    amountLabel: "Bid control",
    group: "manual",
  },
};

/** ROAS goal input bounds (UI takes 0.01..1000, stored as a multiplier e.g. 2.5 = 250%). */
export const ROAS_GOAL_LIMITS = { min: 0.01, max: 1000 } as const;
/** Bid / cost per result goal bounds in USD. */
export const BID_AMOUNT_LIMITS = { min: 0.01, max: 1_000_000 } as const;

export const META_BUDGET_TYPES = ["DAILY", "LIFETIME"] as const;
export type MetaBudgetType = (typeof META_BUDGET_TYPES)[number];

/** Minimum daily budget tiers, named after the Marketing API minimum_budgets fields. */
export const MINIMUM_BUDGET_TIERS = ["min_daily_budget_imp", "min_daily_budget_video_views", "min_daily_budget_high_freq", "min_daily_budget_low_freq"] as const;
export type MinimumBudgetTier = (typeof MINIMUM_BUDGET_TIERS)[number];

/** One row of GET /act_<id>/minimum_budgets: amounts in the currency's minor units (cents; yen for JPY). */
export interface MinimumBudgetRow {
  currency: string;
  /** Minor units per unit (100 for USD, 1 for JPY), to turn the amounts into the currency's major unit. */
  offset: number;
  min_daily_budget_imp: number;
  min_daily_budget_video_views: number;
  min_daily_budget_high_freq: number;
  min_daily_budget_low_freq: number;
}

/**
 * SIM VALUES. Meta returns these per ad account from GET /act_<id>/minimum_budgets and publishes no fixed table, so
 * every amount here is a simulator choice of a plausible size, labelled as such wherever it is shown. Only the shape
 * (one row per currency, four tiers by billing frequency, minor units) follows the Marketing API. Ad accounts in the
 * sim are USD; the other rows show that minimums are set per currency and are returned by the minimum_budgets query.
 */
export const MINIMUM_BUDGETS: readonly MinimumBudgetRow[] = [
  { currency: "USD", offset: 100, min_daily_budget_imp: 100, min_daily_budget_video_views: 500, min_daily_budget_high_freq: 500, min_daily_budget_low_freq: 4000 },
  { currency: "EUR", offset: 100, min_daily_budget_imp: 100, min_daily_budget_video_views: 500, min_daily_budget_high_freq: 500, min_daily_budget_low_freq: 4000 },
  { currency: "GBP", offset: 100, min_daily_budget_imp: 100, min_daily_budget_video_views: 400, min_daily_budget_high_freq: 400, min_daily_budget_low_freq: 3000 },
  { currency: "CAD", offset: 100, min_daily_budget_imp: 150, min_daily_budget_video_views: 700, min_daily_budget_high_freq: 700, min_daily_budget_low_freq: 5500 },
  { currency: "AUD", offset: 100, min_daily_budget_imp: 150, min_daily_budget_video_views: 800, min_daily_budget_high_freq: 800, min_daily_budget_low_freq: 6000 },
  { currency: "MXN", offset: 100, min_daily_budget_imp: 1800, min_daily_budget_video_views: 9000, min_daily_budget_high_freq: 9000, min_daily_budget_low_freq: 72000 },
  { currency: "BRL", offset: 100, min_daily_budget_imp: 500, min_daily_budget_video_views: 2500, min_daily_budget_high_freq: 2500, min_daily_budget_low_freq: 20000 },
  { currency: "INR", offset: 100, min_daily_budget_imp: 8000, min_daily_budget_video_views: 40000, min_daily_budget_high_freq: 40000, min_daily_budget_low_freq: 320000 },
  { currency: "JPY", offset: 1, min_daily_budget_imp: 150, min_daily_budget_video_views: 750, min_daily_budget_high_freq: 750, min_daily_budget_low_freq: 6000 },
];

/** Which minimum_budgets tier applies to an ad set billed on `billingEvent`. */
export function minimumBudgetTier(billingEvent: MetaBillingEvent): MinimumBudgetTier {
  if (billingEvent === "IMPRESSIONS") return "min_daily_budget_imp";
  if (billingEvent === "THRUPLAY") return "min_daily_budget_video_views";
  if (billingEvent === "APP_INSTALLS") return "min_daily_budget_low_freq";
  return "min_daily_budget_high_freq";
}

/** The minimum_budgets row for a currency (null when the sim has none). */
export function minimumBudgetRow(currency: string): MinimumBudgetRow | null {
  return MINIMUM_BUDGETS.find((r) => r.currency === currency.toUpperCase()) ?? null;
}

/** Daily budgets can overspend on a given day by this share (Meta: "up to 75%"), capped weekly. */
export const DAILY_BUDGET_OVERDELIVERY = { maxDailyMultiplier: 1.75, maxWeeklyMultipleOfDaily: 7, weekStartsOn: 0 /* Sunday */ } as const;

/** Lifetime budgets: Meta paces across the schedule and may spend up to 75% more than the even
 * share on a day; it never exceeds the lifetime budget. Same multiplier used by the sim. */
export const LIFETIME_BUDGET_PACING = { maxDailyMultiplierOfEvenShare: 1.75 } as const;

/** Budget scheduling ("Schedule budget increases") on daily-budget campaigns/ad sets.
 * Limits marked "simulated" are sim choices where Meta does not publish a number. */
export const BUDGET_SCHEDULING = {
  /** Increase types offered in the UI. */
  increaseTypes: ["PERCENT", "AMOUNT"] as const,
  /** Simulated: max scheduled periods per campaign/ad set. */
  maxPeriods: 50,
  /** Simulated: min period length in hours. */
  minPeriodHours: 3,
  /** Scheduled periods can't overlap. */
  allowOverlap: false,
} as const;

/** Advantage+ campaign budget (formerly campaign budget optimization). */
export const ADVANTAGE_CAMPAIGN_BUDGET = {
  label: "Advantage+ campaign budget",
  formerName: "Campaign budget optimization",
  /** Ad set spend limits (min/max) can be set per ad set when the campaign budget is on. */
  adSetSpendLimits: true,
  /** Simulated: sum of ad set minimum spend limits can't exceed this share of the campaign budget. */
  maxShareOfMinimums: 1,
  /** Turning it off after publish is allowed only for campaigns with daily budgets (simulated rule). */
} as const;

/** Account spending limit. Changes take ~15 minutes to apply in reality; the sim applies immediately. */
export const ACCOUNT_SPENDING_LIMIT = {
  label: "Account spending limit",
  actions: ["change", "reset", "remove"] as const,
  /** Graph error reference: "We limit you to changing your account spending limits 10 times per day"; the Help
   * Center (764293677236889) says to wait about an hour after a "too many changes" error. */
  maxChangesPerDay: 10,
  // Confirmed 2026-11-30: "How to set an ad account spending limit" (203321833042958): changes take about
  // 15 minutes, the limit can't be below the amount already spent, not available for prepaid (available
  // funds) accounts, and the amount spent never resets on its own. Change: 764293677236889, remove:
  // 2135167003399680. Re-checked 2026-11-30 (Help Center search and the Marketing API Ad Account reference,
  // https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account): neither states a
  // minimum amount (spend_cap only needs to be above 0, and 0 means no cap), so the sim no longer enforces the
  // earlier assumed $100 floor; the only floor is the amount already spent since the last reset.
  source: "https://www.facebook.com/business/help/203321833042958",
} as const;

/** Campaign spending limit floor. Confirmed 2026-11-30 in the Marketing API Campaign reference
 * (https://developers.facebook.com/docs/marketing-api/reference/ad-campaign-group): spend_cap has "a minimum value
 * of $100 USD (or approximate local equivalent)". The Help Center example in "About campaign spending limits"
 * (481733105308636) uses $35; the sim follows the API reference, which states an actual rule. */
export const CAMPAIGN_SPENDING_LIMIT_MIN_USD = 100;
