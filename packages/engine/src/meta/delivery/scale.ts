// OWNER: meta delivery team (engine-meta). Diminishing returns to spend (budget scaling).
//
// Meta's delivery system spends on the highest-propensity people first. A bigger budget has to win
// auctions for people who are less likely to act, and pay more for marginal inventory, so the
// marginal cost per result rises with spend. Media-mix models (including Meta's own open-source
// Robyn) describe this with concave response curves; practitioners see doubling a budget raise CPA
// by roughly 10-30% once learning settles. On top of this, a large budget change is a significant
// edit that restarts learning (spec/learning.ts), which makes the first days after a jump worse.
//
// Sources (checked 2026-11-30):
// - Meta Robyn (open-source MMM by Meta Marketing Science): saturation via Hill curves, i.e.
//   diminishing returns to spend per channel. https://facebookexperimental.github.io/Robyn/docs/features
// - Jon Loomer, "How to Think About Your Meta Advertising Budget" and "How Much Should You Increase
//   Budget": costs usually rise as budgets grow; scale gradually.
//   https://www.jonloomer.com/meta-advertising-budget/ , https://www.jonloomer.com/qvt/how-much-should-you-increase-budget/
// - Meta Business Help Center, "About the learning phase" (large budget changes can restart
//   learning). https://www.facebook.com/business/help/112167992830700
//
// Model (simulated, a teaching approximation, not a Meta number):
//   anchor impressions/day A0 = SCALE.anchorK * pool^SCALE.anchorExp  (about 14k a day for a broad
//     US audience, ~6.3k for 2M people, ~5k for a 500k-person metro radius; only weakly tied to
//     audience size because small audiences already pay through higher CPMs and frequency saturation)
//   ratio = planned daily impressions / A0
//   cost-per-result multiplier m = clamp(ratio ^ SCALE.elasticity, floor, ceiling)
//   CPM x m^cpmShare, conversion rate / m^(1 - cpmShare)
// So doubling a budget raises steady-state CPA by ~2^0.2 = +15%, tripling by ~+25%, and very small
// budgets are a little cheaper per result (but too small to exit learning).
//
// Overlapping ad sets share the curve. Ad sets in one account that target the same places with the same
// optimization event enter the same auctions and chase the same high-propensity people; Meta enters only the
// ad set with the highest total value in each auction ("About auction overlap",
// https://www.facebook.com/business/help/1679591828938781). So splitting a budget into five similar ad sets
// doesn't buy five cheap "first $50s": each ad set's spend counts toward the others' diminishing returns,
// weighted by pairOverlap (the same model that reports "High auction overlap" for Learning limited).

import type { MetaAdSet } from "../types.ts";
import { clamp } from "./util.ts";

export const SCALE = {
  /** Anchor impressions per day = anchorK * pool^anchorExp. */
  anchorK: 560,
  anchorExp: 1 / 6,
  /** CPA elasticity to spend (CPA ~ spend^elasticity). */
  elasticity: 0.2,
  /** Share of the multiplier taken by CPM (the rest lowers the conversion rate). */
  cpmShare: 0.4,
  floor: 0.82,
  ceiling: 3,
} as const;

export interface ScaleEffect {
  /** Overall cost-per-result multiplier. */
  m: number;
  /** CPM multiplier. */
  cpm: number;
  /** Multiplier on click-through conversion rates (<= 1 above the anchor). */
  cvr: number;
  ratio: number;
}

export const NO_SCALE: ScaleEffect = { m: 1, cpm: 1, cvr: 1, ratio: 1 };

/** Daily impressions at which an audience of `pool` people is at its efficient scale. */
export function scaleAnchorImpressions(pool: number): number {
  return Math.max(200, SCALE.anchorK * Math.pow(Math.max(1, pool), SCALE.anchorExp));
}

/** Diminishing-returns effect for planned daily spend `dailySpend` at base CPM `cpm`. */
export function scaleEffect(dailySpend: number, cpm: number, pool: number): ScaleEffect {
  if (!(dailySpend > 0) || !(cpm > 0)) return NO_SCALE;
  const imps = (dailySpend / cpm) * 1000;
  const ratio = imps / scaleAnchorImpressions(pool);
  const m = clamp(Math.pow(ratio, SCALE.elasticity), SCALE.floor, SCALE.ceiling);
  return { m, cpm: Math.pow(m, SCALE.cpmShare), cvr: Math.pow(m, -(1 - SCALE.cpmShare)), ratio };
}

/** How much of ad set `a`'s auctions ad set `b` also enters (sim model): both on the same locations; the same
 * optimization event and broad or identical targeting overlap most. */
export function pairOverlap(a: MetaAdSet, b: MetaAdSet): number {
  const sameGoal = a.performanceGoal === b.performanceGoal && (a.conversionEvent?.eventName ?? null) === (b.conversionEvent?.eventName ?? null);
  const broad = (x: MetaAdSet) => x.audience.advantageAudience || (!x.audience.detailedTargeting.length && !x.audience.customAudienceIds.length);
  const sameTargeting = (broad(a) && broad(b)) || (JSON.stringify(a.audience.detailedTargeting) === JSON.stringify(b.audience.detailedTargeting) && JSON.stringify([...a.audience.customAudienceIds].sort()) === JSON.stringify([...b.audience.customAudienceIds].sort()));
  return (sameGoal ? 0.6 : 0.25) * (sameTargeting ? 1 : 0.4);
}
