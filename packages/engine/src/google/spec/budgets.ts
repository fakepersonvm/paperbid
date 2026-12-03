// OWNER: google-spec. Budget rules: average daily budget, overdelivery, monthly charging limit, total budgets, shared budgets.
// Sources: SOURCES.budgetPacingSchedule, SOURCES.totalBudgets, SOURCES.totalBudgetsFaq, SOURCES.sharedBudgets,
// SOURCES.biddingGml2026, SOURCES.accountLimits. Verified 2026-11.

import type { GoogleBidStrategyType, GoogleCampaignType } from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

export const DAILY_BUDGET = {
  /**
   * "You won't be charged more than twice your average daily budget on any day."
   * Delivery may spend up to 2x on high-demand days.
   */
  maxDailyOverdeliveryMultiplier: 2,
  /** "You won't be charged more than 30.4 times your average daily budget in a month." */
  monthlyChargeLimitMultiplier: 30.4,
  /** Average days per month used for pacing targets. */
  averageDaysPerMonth: 30.4,
  /**
   * From June 1, 2026: pacing aims for up to 30.4x the daily budget per month regardless of day-of-week ad schedules.
   * Max monthly spend: ≤15 scheduled days -> (daily budget x 2) x active days; ≥16 days -> daily budget x 30.4.
   */
  scheduledDaysThreshold: 15,
  /** Mid-month budget change: monthly limit = spent so far + new daily budget x remaining calendar days. */
  midMonthRecalc: true,
  /** "Demand-led pacing" (GML 2026, Search & Shopping, rolling out): spends more on peak days within the limits above. */
  demandLedPacing: true,
  /** Smallest allowed amount (one cent). No platform-wide minimum beyond the currency unit. */
  minAmount: 0.01,
  /** Very large budgets are rejected by the API with BUDGET_ERROR.MONEY_AMOUNT_TOO_LARGE. */
  maxAmount: 1_000_000,
  /** UI shows a soft warning below this daily amount for automated strategies ("Your budget may be too low"). Sim heuristic. */
  lowBudgetWarningMultipleOfTargetCpa: 1,
  cite: { source: "budgetPacingSchedule", verified: VERIFIED } satisfies Cited,
} as const;

/** Campaign total budgets ("Set a campaign total budget"). */
export const TOTAL_BUDGET = {
  campaignTypes: ["SEARCH", "SHOPPING", "PERFORMANCE_MAX", "DEMAND_GEN", "VIDEO"] as readonly GoogleCampaignType[],
  /** Recommended minimum duration (days) for Search, Standard Shopping, PMax. */
  minRecommendedDays: 3,
  /** Maximum duration for Search, Standard Shopping, PMax. */
  maxDays: 90,
  /** Only for new campaigns; can't switch an existing campaign from daily to total, and type can't change after creation. */
  newCampaignsOnly: true,
  budgetTypeImmutable: true,
  /** End date required. */
  requiresEndDate: true,
  /** Eligible bid strategies per campaign type when using a total budget. */
  bidStrategies: {
    PERFORMANCE_MAX: ["TARGET_ROAS", "MAXIMIZE_CONVERSION_VALUE", "TARGET_CPA", "MAXIMIZE_CONVERSIONS"],
    SHOPPING: ["TARGET_ROAS", "MAXIMIZE_CONVERSION_VALUE", "MAXIMIZE_CLICKS", "MANUAL_CPC"],
    SEARCH: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "MAXIMIZE_CLICKS", "TARGET_IMPRESSION_SHARE", "MANUAL_CPC"],
    DEMAND_GEN: ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "MAXIMIZE_CLICKS", "TARGET_CPC"],
    VIDEO: ["TARGET_CPM", "TARGET_CPV"],
  } as Partial<Record<GoogleCampaignType, GoogleBidStrategyType[]>>,
  /** Pacing: spends the total evenly-ish over the flight, may front/back-load with demand; never exceeds total. */
  neverExceedsTotal: true,
  cite: { source: "totalBudgetsFaq", verified: VERIFIED, note: "Search bid strategy list for total budgets is a sim assumption (FAQ lists PMax and Shopping explicitly)" } satisfies Cited,
} as const;

export const SHARED_BUDGETS = {
  maxPerAccount: 11_000,
  maxUnsharedPerAccount: 20_000,
  /** Shared budgets can't be used by PMax, Demand Gen, Video, App or experiments' trial campaigns. */
  campaignTypes: ["SEARCH", "SHOPPING", "DISPLAY"] as readonly GoogleCampaignType[],
  /** Can't use total budgets. */
  dailyOnly: true,
  cite: { source: "accountLimits", verified: VERIFIED } satisfies Cited,
} as const;

/** Budget guidance copy shown in creation (non-binding). */
export const BUDGET_GUIDANCE = {
  /** Demand Gen with Target CPA: Help Center says ≥10x tCPA; API docs (Aug 2026) say ≥15x. Sim shows 15x. */
  demandGenDailyBudgetMultipleOfTargetCpa: 15,
  /** Demand Gen low-budget diagnosis: the troubleshooter "Fix Demand Gen campaigns not running or low traffic: Low
   * budget" (https://support.google.com/google-ads/answer/14718973, read 2026-11) says at least 20x the average
   * target CPA. Below it, the campaign reports "Limited by budget". Creation keeps the 15x recommendation. */
  demandGenLowBudgetMultipleOfTargetCpa: 20,
  /** App campaigns: daily budget at least 50x target CPI (installs) / 10x target CPA (in-app actions). */
  appInstallsMultipleOfTargetCpi: 50,
  appActionsMultipleOfTargetCpa: 10,
  /** PMax: at least 3x target CPA or the CPA of your conversion actions. */
  pmaxMultipleOfTargetCpa: 3,
  cite: { source: "demandGen", verified: VERIFIED, note: "Google sources disagree (10x vs 15x) for Demand Gen" } satisfies Cited,
} as const;
