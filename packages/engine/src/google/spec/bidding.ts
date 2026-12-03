// OWNER: google-spec. Bid strategies, bid limits, bid adjustments, learning thresholds.
// Sources: SOURCES.smartBidding, SOURCES.bidStrategyStatuses, SOURCES.ecpc, SOURCES.targetImpressionShare,
// SOURCES.portfolio, SOURCES.bidAdjustments, SOURCES.biddingGml2026. Verified 2026-11.

import type { GoogleBidStrategyType, TargetImpressionShareLocation } from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

export interface BidStrategySpec {
  type: GoogleBidStrategyType;
  /** "Bid strategy type" column label. */
  label: string;
  description: string;
  /** Smart Bidding = auction-time conversion bidding. */
  smartBidding: boolean;
  /** Fully automated (Google sets bids). */
  automated: boolean;
  /** Needs conversion tracking with a primary action to work (else Misconfigured). */
  needsConversions: boolean;
  /** Can be used as a portfolio strategy (Shared library > Bid strategies). */
  portfolio: boolean;
  /** Fields the creation/edit forms expose. */
  fields: Array<"targetCpa" | "targetRoas" | "maxCpcBidLimit" | "minCpcBidLimit" | "targetImpressionShare" | "targetCpm" | "targetCpv" | "targetCpc" | "adGroupCpc">;
  /** Bid strategy column label when an optional target is set (e.g. "Maximize conversions (Target CPA)"). */
  labelWithTarget?: string;
  cite: Cited;
}

export const BID_STRATEGIES: Record<GoogleBidStrategyType, BidStrategySpec> = {
  MAXIMIZE_CONVERSIONS: {
    type: "MAXIMIZE_CONVERSIONS",
    label: "Maximize conversions",
    labelWithTarget: "Maximize conversions (Target CPA)",
    description: "Get the most conversions for your budget. Optionally set a target cost per action.",
    smartBidding: true,
    automated: true,
    needsConversions: true,
    portfolio: true,
    fields: ["targetCpa"],
    cite: { source: "smartBidding", verified: VERIFIED },
  },
  MAXIMIZE_CONVERSION_VALUE: {
    type: "MAXIMIZE_CONVERSION_VALUE",
    label: "Maximize conversion value",
    labelWithTarget: "Maximize conversion value (Target ROAS)",
    description: "Get the most conversion value for your budget. Optionally set a target return on ad spend.",
    smartBidding: true,
    automated: true,
    needsConversions: true,
    portfolio: true,
    fields: ["targetRoas"],
    cite: { source: "smartBidding", verified: VERIFIED },
  },
  TARGET_CPA: {
    type: "TARGET_CPA",
    label: "Target CPA",
    description: "Get as many conversions as possible at the target cost per action you set.",
    smartBidding: true,
    automated: true,
    needsConversions: true,
    portfolio: true,
    fields: ["targetCpa", "maxCpcBidLimit", "minCpcBidLimit"],
    cite: { source: "smartBidding", verified: VERIFIED, note: "In Search the UI expresses this as Maximize conversions + target; standalone label remains for portfolios, Display, App" },
  },
  TARGET_ROAS: {
    type: "TARGET_ROAS",
    label: "Target ROAS",
    description: "Get as much conversion value as possible at the target return on ad spend you set.",
    smartBidding: true,
    automated: true,
    needsConversions: true,
    portfolio: true,
    fields: ["targetRoas", "maxCpcBidLimit", "minCpcBidLimit"],
    cite: { source: "smartBidding", verified: VERIFIED },
  },
  TARGET_IMPRESSION_SHARE: {
    type: "TARGET_IMPRESSION_SHARE",
    label: "Target impression share",
    description: "Automatically set bids to show your ad at the top of the page, absolute top, or anywhere on the page.",
    smartBidding: false,
    automated: true,
    needsConversions: false,
    portfolio: true,
    fields: ["targetImpressionShare"],
    cite: { source: "targetImpressionShare", verified: VERIFIED },
  },
  MAXIMIZE_CLICKS: {
    type: "MAXIMIZE_CLICKS",
    label: "Maximize clicks",
    description: "Get as many clicks as possible within your budget.",
    smartBidding: false,
    automated: true,
    needsConversions: false,
    portfolio: true,
    fields: ["maxCpcBidLimit"],
    cite: { source: "portfolio", verified: VERIFIED },
  },
  MANUAL_CPC: {
    type: "MANUAL_CPC",
    label: "Manual CPC",
    description: "Set your own maximum cost per click for ad groups and keywords.",
    smartBidding: false,
    automated: false,
    needsConversions: false,
    portfolio: false,
    fields: ["adGroupCpc"],
    cite: { source: "ecpc", verified: VERIFIED, note: "Enhanced CPC removed for Search & Display the week of March 31, 2025" },
  },
  MANUAL_CPM: {
    type: "MANUAL_CPM",
    label: "Manual CPM",
    description: "Set what you pay per 1,000 impressions.",
    smartBidding: false,
    automated: false,
    needsConversions: false,
    portfolio: false,
    fields: [],
    cite: { source: "portfolio", verified: VERIFIED },
  },
  MANUAL_CPV: {
    type: "MANUAL_CPV",
    label: "Maximum CPV",
    description: "Legacy video bidding: the most you'll pay per view.",
    smartBidding: false,
    automated: false,
    needsConversions: false,
    portfolio: false,
    fields: [],
    cite: { source: "videoViews", verified: VERIFIED, note: "Video views campaigns move to Target CPV only" },
  },
  TARGET_CPM: {
    type: "TARGET_CPM",
    label: "Target CPM",
    description: "Set the average amount you want to pay per 1,000 impressions.",
    smartBidding: false,
    automated: true,
    needsConversions: false,
    portfolio: false,
    fields: ["targetCpm"],
    cite: { source: "videoReach", verified: VERIFIED },
  },
  TARGET_CPV: {
    type: "TARGET_CPV",
    label: "Target CPV",
    description: "Set the average amount you want to pay per view.",
    smartBidding: false,
    automated: true,
    needsConversions: false,
    portfolio: false,
    fields: ["targetCpv"],
    cite: { source: "videoViews", verified: VERIFIED },
  },
  TARGET_CPC: {
    type: "TARGET_CPC",
    label: "Target CPC",
    description: "Set the average amount you want to pay per click (Demand Gen).",
    smartBidding: false,
    automated: true,
    needsConversions: false,
    portfolio: false,
    fields: ["targetCpc"],
    cite: { source: "demandGen", verified: VERIFIED, note: "2025 launch; not re-verified in the Help Center summary" },
  },
  COMMISSION: {
    type: "COMMISSION",
    label: "Commission",
    description: "Hotel campaigns only (not simulated).",
    smartBidding: false,
    automated: true,
    needsConversions: true,
    portfolio: false,
    fields: [],
    cite: { source: "portfolio", verified: VERIFIED },
  },
};

export const TARGET_IMPRESSION_SHARE_LOCATIONS: ReadonlyArray<{ id: TargetImpressionShareLocation; label: string }> = [
  { id: "ANYWHERE_ON_PAGE", label: "Anywhere on results page" },
  { id: "TOP_OF_PAGE", label: "Top of results page" },
  { id: "ABSOLUTE_TOP_OF_PAGE", label: "Absolute top of results page" },
];

/** Numeric limits for bids and targets. Values are in account currency (USD). */
export const BID_LIMITS = {
  /** Minimum CPC bid (currency minimum unit). */
  minCpc: 0.01,
  /** Max CPC bid accepted ($ amount; API rejects absurd bids with RANGE_ERROR). */
  maxCpc: 1_000,
  minTargetCpa: 0.01,
  maxTargetCpa: 100_000,
  /** Target ROAS ratio range: 1% .. 100,000% (0.01 .. 1000). */
  minTargetRoas: 0.01,
  maxTargetRoas: 1000,
  /** Target impression share fraction 1%..100%. */
  minImpressionShare: 0.01,
  maxImpressionShare: 1,
  minTargetCpm: 0.01,
  minTargetCpv: 0.01,
  cite: { source: "apiErrors", verified: VERIFIED, note: "Exact UI ceilings are not documented; sim values chosen to match API RANGE_ERROR behaviour" } satisfies Cited,
} as const;

/** Bid adjustments (bid modifiers). 1.0 = no change. */
export const BID_ADJUSTMENTS = {
  /** -90% .. +900% for locations, ad schedule, audiences, demographics. */
  min: 0.1,
  max: 10,
  /** Devices allow -100% (exclude) .. +900%. */
  deviceMin: 0,
  deviceMax: 10,
  /** Smart Bidding ignores all bid adjustments except device -100%. */
  smartBiddingIgnoresExceptDeviceExclusion: true,
  cite: { source: "bidAdjustments", verified: VERIFIED } satisfies Cited,
} as const;

/**
 * Bid strategy learning model (delivery team). Google: "Learning" status never lasts more than 7 days; triggered by a
 * new/reactivated strategy, composition change (campaigns/ad groups/keywords added or removed) or significant goal change.
 * Changes to budgets, targets, creatives or targeting do NOT trigger the Learning status (they still adapt).
 * Conversion-volume guidance (sim heuristics; Google's docs give "50 conversions / 3 conversion cycles" guidance for tCPA/tROAS).
 */
export const LEARNING = {
  maxDays: 7,
  triggers: ["NEW", "REACTIVATED", "COMPOSITION_CHANGE", "CONVERSION_GOAL_CHANGE", "CONVERSION_SETTING_CHANGE"] as const,
  nonTriggers: ["BUDGET_CHANGE", "TARGET_CHANGE", "CREATIVE_CHANGE", "TARGETING_CHANGE"] as const,
  /** Sim heuristic: learning ends early once this many conversions have been observed since the trigger. */
  conversionsToExitEarly: 50,
  /** Sim heuristic: Smart Bidding performs with "Limited by data" ("LIMITED_BY_DATA") below this many conversions in 30 days. */
  minConversions30dForSmartBidding: 15,
  /** Sim heuristic: target changes > 20% cause a performance wobble (not a status). */
  bigTargetChangeFraction: 0.2,
  /** Demand Gen: guidance is daily budget ≥ 15x target CPA and 50 conversions before evaluating. */
  demandGenMinConversionsBeforeJudging: 50,
  /** PMax: Google recommends 6 weeks before judging. */
  pmaxEvaluationWeeks: 6,
  cite: { source: "bidStrategyStatuses", verified: VERIFIED, note: "7-day cap and triggers verified; numeric conversion thresholds are sim heuristics" } satisfies Cited,
} as const;

/** Which strategies may share a budget (shared budget + non-portfolio Maximize* = Misconfigured). */
export const SHARED_BUDGET_COMPATIBLE: readonly GoogleBidStrategyType[] = ["MANUAL_CPC", "MANUAL_CPM", "TARGET_CPA", "TARGET_ROAS", "TARGET_IMPRESSION_SHARE"];

/** Bidding focus -> strategy used by the Search creation flow. */
export const FOCUS_TO_STRATEGY = {
  CONVERSIONS: "MAXIMIZE_CONVERSIONS",
  CONVERSION_VALUE: "MAXIMIZE_CONVERSION_VALUE",
  CLICKS: "MAXIMIZE_CLICKS",
  IMPRESSION_SHARE: "TARGET_IMPRESSION_SHARE",
  VIEWS: "TARGET_CPV",
  REACH: "TARGET_CPM",
  INSTALLS: "TARGET_CPA",
  IN_APP_ACTIONS: "TARGET_CPA",
} as const satisfies Record<string, GoogleBidStrategyType>;

/** Label for the "Bid strategy type" column given a campaign's bidding. */
export function bidStrategyLabel(b: { type: GoogleBidStrategyType; targetCpa: number | null; targetRoas: number | null; portfolioId: string | null }): string {
  const spec = BID_STRATEGIES[b.type];
  const hasTarget = (b.type === "MAXIMIZE_CONVERSIONS" && b.targetCpa !== null) || (b.type === "MAXIMIZE_CONVERSION_VALUE" && b.targetRoas !== null);
  const label = hasTarget && spec.labelWithTarget ? spec.labelWithTarget : spec.label;
  return b.portfolioId ? `${label} (portfolio)` : label;
}
