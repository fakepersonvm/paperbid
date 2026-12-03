// OWNER: google-features. Smart Bidding advanced controls: seasonality adjustments and data exclusions
// (Tools > Bid strategies > Advanced controls; API BiddingSeasonalityAdjustment / BiddingDataExclusion).
// Sources: SOURCES.seasonalityAdjustments, SOURCES.seasonalityAdjustmentsApi, SOURCES.dataExclusions,
// SOURCES.dataExclusionsApi (spec/sources.ts). Verified 2026-11-30.

import type { Device, GoogleCampaignType } from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

export const BIDDING_ADJUSTMENTS = {
  seasonality: {
    /**
     * "Available for Search, Shopping, Demand Gen and Display campaigns using Target ROAS or Target CPA, and Performance
     * Max and App (beta) campaigns with all bid strategies. Travel campaigns are not supported."
     */
    campaignTypes: ["SEARCH", "SHOPPING", "DEMAND_GEN", "DISPLAY", "PERFORMANCE_MAX", "APP"] as GoogleCampaignType[],
    /** Types where only target-based Smart Bidding (tCPA / tROAS, incl. Maximize* with a target) uses the adjustment. */
    targetOnlyTypes: ["SEARCH", "SHOPPING", "DEMAND_GEN", "DISPLAY"] as GoogleCampaignType[],
    /** API conversion_rate_modifier range (multiplier). The UI shows it as a percent change (-90% to +900%). */
    minModifier: 0.1,
    maxModifier: 10,
    /** Guidance, not a hard limit: "ideal for short events of 1-7 days"; "may not work as well ... more than 14 days". */
    bestMaxDays: 7,
    warnDays: 14,
    longWarning: "Seasonality adjustments work best for short events of 1 to 7 days. They may not work as well for periods longer than 14 days.",
    cite: { source: "seasonalityAdjustments", verified: VERIFIED } satisfies Cited,
  },
  exclusions: {
    /** "Available for Search, Display, Shopping and Performance Max campaigns. Not supported in Hotel and Travel campaigns." */
    campaignTypes: ["SEARCH", "DISPLAY", "SHOPPING", "PERFORMANCE_MAX"] as GoogleCampaignType[],
    /** "Each account can have at most 500 active exclusions" (RESOURCE_LIMIT). */
    maxActivePerAccount: 500,
    warnDays: 14,
    longWarning: "Data exclusions are meant for short conversion tracking problems. Using them often or for long periods can hurt Smart Bidding performance.",
    cite: { source: "dataExclusionsApi", verified: VERIFIED } satisfies Cited,
  },
  /** CAMPAIGN scope: "a maximum of 2,000 campaigns" per adjustment or exclusion. */
  maxCampaignsPerItem: 2000,
  /** Device values the API accepts for the `devices` field (empty = all devices). */
  devices: ["MOBILE", "DESKTOP", "TABLET"] as Device[],
  /** Name limit (sim: same as other shared-library names). */
  maxNameLength: 255,
  maxDescriptionLength: 2048,
} as const;

/** UI status derived from dates (Tools > Bid strategies > Advanced controls table). */
export type BiddingAdjustmentUiStatus = "Upcoming" | "Active" | "Ended" | "Removed";
