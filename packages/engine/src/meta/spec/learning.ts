// OWNER: meta-spec. Learning phase thresholds and significant edit rules.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Meta Business Help Center, "About the learning phase": ad sets exit learning after about 50
//   optimization events in the 7 days after the last significant edit.
//   https://www.facebook.com/business/help/112167992830700 (confirmed: "about 50 results in the week
//   after the ad set's last significant edit"; Shops ads need 17 website + 5 Meta purchases)
// - Meta Business Help Center, "Significant edits and the learning phase": any targeting change,
//   any creative change, adding a new ad to the ad set, changing the optimization event, changing
//   the bid strategy, significant budget/bid changes, pausing for 7 days or longer.
//   https://www.facebook.com/business/help/316478108955072 (confirmed; replaces 1667115376933604, which
//   no longer surfaces). Budget, bid/goal amount and ad set spend limit changes are significant only by
//   magnitude (Meta's example: $100 to $101 is not, $100 to $1,000 may be). Changing a political ad's
//   disclaimer is significant. Advantage+ campaign budget redistribution does not reset learning.
// - Meta Business Help Center, "About learning limited" (an ad set is unlikely to get about 50
//   optimization events in the week after its last significant edit; causes: small audience size, low
//   budget, low bid or cost control, high auction overlap, an infrequent optimization event, or too many
//   ads running at once).
//   https://www.facebook.com/business/help/269269737396981 (confirmed; replaces 1632113240324155)
// - Jon Loomer, "Is the Learning Phase 10 or 50 Events?" (2025-26): some advertisers see lower
//   thresholds; Meta's help center still says ~50. PPC Land: Meta says ad sets under 50 weekly
//   conversions cost ~28% more per purchase. We keep 50 as the documented default.
// Budget/bid change thresholds (20%) are widely-observed practitioner rules, not a Meta number.

export const LEARNING_PHASE = {
  exitEvents: 50,
  windowDays: 7,
  /** Pausing an ad set this long (or longer) then restarting it re-enters learning. */
  pauseResetDays: 7,
  /** Simulated: CPA multiplier while learning (Meta: under-50/week ad sets cost ~28% more). */
  learningCostPenalty: 1.28,
  /** Simulated: performance volatility multiplier (lognormal sigma) while learning vs stable. */
  learningVolatility: 0.45,
  stableVolatility: 0.18,
} as const;

export const LEARNING_STATUS_LABELS = {
  learning: "Learning",
  success: "Active",
  learning_limited: "Learning limited",
  not_applicable: "Active",
} as const;

export const LEARNING_LIMITED_REASONS = {
  small_audience: { label: "Small audience", body: "Your audience may be too small to get enough optimization events. Try expanding your audience." },
  low_budget: { label: "Low budget", body: "Your budget may be too low to get enough optimization events. Try increasing your budget." },
  low_bid: { label: "Low bid or cost control", body: "Your bid control or cost per result goal may be too low to get enough optimization events. Try raising it." },
  high_auction_overlap: { label: "High auction overlap", body: "Your ad sets have similar audiences and optimization events, so they're entering the same auctions. Try combining similar ad sets or campaigns." },
  many_ad_sets: { label: "Many ad sets", body: "Ad sets with similar audiences are competing. Try combining similar ad sets." },
  low_event_volume: { label: "Infrequent optimization event", body: "Your optimization event doesn't happen often. Try optimizing for an event higher in the funnel." },
} as const;
export type MetaLearningLimitedReason = keyof typeof LEARNING_LIMITED_REASONS;

export const LEARNING_MESSAGES = {
  learning: "The delivery system is still learning the best way to deliver your ad set. Performance is usually less stable during this time. Avoid editing your ad set during the learning phase.",
  learningProgress: (events: number, needed = LEARNING_PHASE.exitEvents) => `${events} of ${needed} optimization events since last significant edit`,
  limited: "This ad set isn't likely to get enough results to exit the learning phase.",
  willReenter: "This edit will cause your ad set to re-enter the learning phase.",
} as const;

/** Fields and the rule for whether a change to them is a significant edit. */
export type SignificantEditRule =
  | { kind: "any" } // any change
  | { kind: "relative"; threshold: number } // |new-old|/old > threshold
  | { kind: "never" };

/** Ad set level fields (paths into MetaAdSetEditable). */
export const ADSET_SIGNIFICANT_EDITS: Record<string, SignificantEditRule> = {
  audience: { kind: "any" },
  placements: { kind: "any" },
  performanceGoal: { kind: "any" },
  conversionEvent: { kind: "any" },
  conversionLocation: { kind: "any" },
  bidStrategy: { kind: "any" },
  bidAmount: { kind: "relative", threshold: 0.2 },
  roasGoal: { kind: "relative", threshold: 0.2 },
  "budget.amount": { kind: "relative", threshold: 0.2 },
  "budget.type": { kind: "any" },
  attribution: { kind: "any" },
  name: { kind: "never" },
  schedule: { kind: "never" },
  spendLimits: { kind: "never" },
};

/** Campaign level fields (apply to all ad sets in an Advantage+ campaign budget campaign). */
export const CAMPAIGN_SIGNIFICANT_EDITS: Record<string, SignificantEditRule> = {
  "budget.amount": { kind: "relative", threshold: 0.2 },
  "budget.type": { kind: "any" },
  bidStrategy: { kind: "any" },
  advantageCampaignBudget: { kind: "any" },
  name: { kind: "never" },
  spendCap: { kind: "never" },
};

/** Ad level: any creative change or adding a new ad is significant for the parent ad set. */
export const AD_SIGNIFICANT_EDITS: Record<string, SignificantEditRule> = {
  creative: { kind: "any" },
  identity: { kind: "any" },
  name: { kind: "never" },
  tracking: { kind: "never" },
};

/** Adding an ad to an ad set (or un-pausing one after 7+ days) is significant for the ad set. */
export const ADDING_AD_IS_SIGNIFICANT = true;
