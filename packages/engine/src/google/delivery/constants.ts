// OWNER: google-delivery. Delivery model constants. Facts cite Google sources (verified 2026-11); numbers that Google
// doesn't publish are marked "sim model" so the community can tune them.

/**
 * Reporting freshness. Source: "About data freshness" https://support.google.com/google-ads/answer/2544985
 * (verified 2026-11): clicks/impressions/cost refresh about hourly; last-click conversions ~3h, other attribution
 * models (data-driven) ~15h; search terms, placements and geographic data daily (next morning); Search auction
 * insights and impression share once a day with a ~3 day delay for click share. Performance rows are written every
 * hour and become visible CONVERSION_LAG.statsDelayHours (1) after the hour ends, so clicks, impressions and cost show
 * up 1-2 hours after they happen. Conversions keep their own delay on top (lastClickConversionHours /
 * dataDrivenConversionHours plus the click-to-conversion lag curve, reporting/metrics.ts reportedConversionShare).
 */
export const FRESHNESS = {
  /** Batch size for intraday performance rows (rows become visible statsDelayHours after the batch ends). One hour
   * matches Google's hourly refresh of clicks, impressions and cost; batch rows are compacted at the next midnight. */
  batchHours: 1,
  /** Last-click conversion data delay. */
  lastClickConversionHours: 3,
  /** Data-driven attribution conversion data delay. */
  dataDrivenConversionHours: 15,
  /** Daily reports (search terms, placements, landing pages, assets) become visible next morning at this hour. */
  dailyReportReadyHour: 9,
  /** Search impression share & auction insights: ready this many days after the day (afternoon). */
  impressionShareReadyDays: 2,
  impressionShareReadyHour: 15,
  cite: { url: "https://support.google.com/google-ads/answer/2544985", verified: "2026-11" },
} as const;

/**
 * State-size bounds. Google keeps report data for years, so nothing a learner can query is deleted: daily detail
 * rows older than these windows are ROLLED UP into one row per entity per week (keys.rollup = "week", or "month" for
 * hour-of-day rows; keys.through = the last day the bucket covers, never past the daily window). Readers (reporting/metrics.ts selectRows, or expandRollups) spread a rollup evenly over
 * its days, so any date range sums correctly; only the day-by-day shape inside an old week is smoothed.
 * Auction insights are the exception (Google computes them per range; we keep 32 days of daily rows).
 */
export const RETENTION = {
  /** Hour-of-day segment rows: daily for this many days, then one row per hour per month. */
  hourSegmentDays: 8,
  /** Device segment rows: daily for this many days, then weekly. */
  deviceSegmentDays: 14,
  /** Search terms, keywords, placements, landing pages, assets and product rows (the biggest grains in a large
   * account): daily for this many days, then weekly. Reports by week or longer stay exact; day-by-day reports older
   * than this spread each week evenly. */
  detailGrainDays: 31,
  /** Weekly keyword and detail-grain rollups older than this become one row per month. */
  weeklyRollupDays: 49,
  auctionInsightDays: 32,
  campaignHistoryDays: 35,
} as const;

/** Device mix of Google Search demand (sim model; "about 65% mobile" per spec §5). */
export const DEVICE_MIX = {
  search: { MOBILE: 0.63, DESKTOP: 0.33, TABLET: 0.04 },
  local: { MOBILE: 0.74, DESKTOP: 0.22, TABLET: 0.04 },
  b2b: { MOBILE: 0.4, DESKTOP: 0.56, TABLET: 0.04 },
  media: { MOBILE: 0.7, DESKTOP: 0.2, TABLET: 0.06, CONNECTED_TV: 0.04 },
  ctr: { MOBILE: 1, DESKTOP: 0.92, TABLET: 0.88, CONNECTED_TV: 0.2 },
  cvr: { MOBILE: 0.85, DESKTOP: 1.3, TABLET: 0.95, CONNECTED_TV: 0.3 },
} as const;

/**
 * Auction model (sim model of "About Ad Rank" https://support.google.com/google-ads/answer/1722122): Ad Rank = bid x
 * auction-time quality x asset impact x context noise, vs reserve thresholds that are higher for top positions;
 * actual CPC = what you need to beat the next Ad Rank (or the threshold) + $0.01, capped at the max CPC.
 */
export const AUCTION = {
  /** Monte Carlo auctions per competition tier per day. */
  samples: 24,
  /** My relative Ad Rank grid (my bid x quality / reference bid). */
  levels: [0.08, 0.15, 0.25, 0.4, 0.6, 0.8, 1, 1.25, 1.6, 2.1, 2.8, 4, 6, 10] as const,
  /** Reserve (bottom-of-page) threshold as a fraction of the median competitor rank. */
  reserve: 0.32,
  /** Absolute top requires this multiple of the reserve. */
  absTopMultiplier: 2.4,
  /** Context noise per auction (lognormal sigma). */
  myNoise: 0.22,
  rivalNoise: 0.28,
  /** CTR multipliers by slot relative to the keyword's top-position expected CTR. */
  slotCtr: [1.35, 0.85, 0.66, 0.54, 0.26, 0.21, 0.17] as const,
  /** Generic (unnamed) rivals per competition tier. */
  genericRivals: [2, 3, 5, 7, 9, 11] as const,
  /** Search partners: extra eligible searches and their CTR / CPC factors (sim model). */
  partners: { volume: 0.09, ctr: 0.55, cpc: 0.72, cvr: 0.8 },
  /** Share of result pages that show bottom-of-page ads at all (sim model). Ads below the top-of-page threshold or
   * beyond the top slots only serve on these pages, so cheap low-rank bids buy limited inventory; Google reports most
   * Search ad impressions as top of page ("Impr. (Top) %", https://support.google.com/google-ads/answer/7501826). */
  bottomShare: 0.4,
  /** Share of charged clicks Google filters as invalid (not charged). */
  invalidClickRate: 0.025,
} as const;

/** Quality model (sim; Google doesn't publish weights). */
export const QUALITY = {
  adStrength: { EXCELLENT: 1.1, GOOD: 1.03, AVERAGE: 0.95, POOR: 0.86, INCOMPLETE: 0.82, PENDING: 0.92, NO_ADS: 0.8, UNSPECIFIED: 0.92 } as Record<string, number>,
  /** Prior impressions for CTR history smoothing. */
  ctrPriorImpressions: 400,
  /** Exponential decay per day for the quality memory (~90-day window). */
  dailyDecay: 0.978,
  assets: { sitelinks2: 1.04, sitelinks4: 1.065, callouts: 1.02, snippets: 1.01, images: 1.03, call: 1.01, businessName: 1.01 },
  assetsCtr: { sitelinks2: 1.1, sitelinks4: 1.15, callouts: 1.04, snippets: 1.02, images: 1.06, call: 1.02 },
} as const;

/** Smart Bidding model (sim): prediction error by phase. Learning lasts at most 7 days (spec LEARNING). */
export const SMART_BIDDING = {
  sigma: { learning: 0.38, limited: 0.24, normal: 0.11, untracked: 0.5 },
  lambda: { min: 0.15, max: 4.5, up: 1.07, down: 0.9 },
  /** Max conversions without a target pushes spend to the budget: initial bid multiplier for a new strategy. */
  initialLambda: 1.25,
  /** Lowest bid multiplier conversion-based strategies shade down to when budget-limited (sim model; 1 = the
   * keyword's average top-of-page bid). Budget-limited Maximize conversions keeps bidding for the auctions it values
   * rather than drifting to bottom-of-page slots: practitioners widely see CPCs rise, not fall, after switching to it.
   * Measured 2026-11-30 (google/delivery/calibration.test.ts, budget ~60 benchmark clicks/day): at 1.0 CTR is
   * 0.5-1.3x the vertical benchmark with Impr. (Top) % 53-95%; the old 0.4 gave top 10-30% and CTR ~1.5-2%. */
  convLambdaFloor: 1.0,
  /** Target CPA / ROAS controller (serve.ts updateTargetController): daily step = (target/actual CPA)^gain within
   * [down, up] over the last windowDays, with the ratio shrunk toward 1 by priorConversions; with < minConversions it
   * probes up while it has spent less than
   * probeSpendTargets x the target in the window. A target change of more than resetChange restarts at tk = 1.
   * Sim model. */
  targetController: { windowDays: 14, minConversions: 1, priorConversions: 5, resetChange: 0.2, gain: 0.5, up: 1.2, down: 0.88, probe: 1.04, probeSpendTargets: 2, min: 0.5, max: 3 },
} as const;

/** Pacing model (sim) for demand-led pacing within Google's 2x daily / 30.4x monthly limits. */
export const PACING = {
  demandFactor: { min: 0.55, max: 1.8, exponent: 0.75 },
  /** Hourly allowance slack over the even pace. */
  hourlySlack: 1.5,
  /** A day counts as limited by budget when this share of eligible impressions was lost to budget. */
  limitedLostShare: 0.08,
  /** Demand-led underpacing (demand factor < 1) is skipped when yesterday lost at least this share of eligible
   * impressions to budget: traffic still exceeds the budget. */
  budgetBoundLostShare: 0.2,
  /** Daily cap = monthly allowance left x today's share of the month's remaining demand x this slack (sim model of
   * Google pacing within the monthly charging limit, https://support.google.com/google-ads/answer/16913225). */
  monthSlack: 1,
} as const;

/** Media inventory baselines (sim). Market brand profiles provide CPM/CTR/CVR; these shape the rest. */
export const MEDIA = {
  displayVtcRate: 0.00002,
  videoVtcRate: 0.000015,
  engagedViewConvShare: 0.3,
  quartiles: [0.72, 0.48, 0.34, 0.25] as const,
  /** Avg daily impressions available per targeted person per channel (before frequency caps). */
  imprPerPersonDay: { DISPLAY: 0.12, YOUTUBE: 0.06, DISCOVER: 0.03, GMAIL: 0.015, MAPS: 0.01 } as Record<string, number>,
  /** PMax channel shares of non-search inventory by asset coverage. */
  pmaxShares: { YOUTUBE: 0.32, DISPLAY: 0.38, DISCOVER: 0.16, GMAIL: 0.09, MAPS: 0.05 } as Record<string, number>,
} as const;
