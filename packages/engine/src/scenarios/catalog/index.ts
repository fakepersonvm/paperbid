// OWNER: scenarios team.
// The scenario library. Add a scenario: create a file next to this one exporting a ScenarioDef, then add it
// to SCENARIOS (see docs/scenarios.md). Order here is the default library order.
import type { ScenarioDef } from "../types.ts";
import { metaFirstSales } from "./meta-first-sales.ts";
import { metaLearningLimited } from "./meta-learning-limited.ts";
import { metaCpaSpike } from "./meta-cpa-spike.ts";
import { metaCreativeFatigue } from "./meta-creative-fatigue.ts";
import { metaRejectedAd } from "./meta-rejected-ad.ts";
import { metaSpecialAdCategory } from "./meta-special-ad-category.ts";
import { metaAdvantageVsManual } from "./meta-advantage-vs-manual.ts";
import { metaScaling } from "./meta-scaling.ts";
import { googleFirstSearch } from "./google-first-search.ts";
import { googleWastedSpend } from "./google-wasted-spend.ts";
import { googleQualityScore } from "./google-quality-score.ts";
import { googleBudgetVsBids } from "./google-budget-vs-bids.ts";
import { googlePmaxFeed } from "./google-pmax-feed.ts";
import { googleTcpa } from "./google-tcpa.ts";
import { googleBfcm } from "./google-bfcm.ts";
import { googleTrackingBroken } from "./google-tracking-broken.ts";

export const SCENARIOS: ScenarioDef[] = [
  metaFirstSales,
  metaRejectedAd,
  metaSpecialAdCategory,
  metaLearningLimited,
  metaCpaSpike,
  metaCreativeFatigue,
  metaScaling,
  metaAdvantageVsManual,
  googleFirstSearch,
  googleWastedSpend,
  googleTrackingBroken,
  googleBudgetVsBids,
  googleQualityScore,
  googleTcpa,
  googlePmaxFeed,
  googleBfcm,
];

const byId = new Map(SCENARIOS.map((s) => [s.id, s]));

export function getScenario(id: string): ScenarioDef | undefined {
  return byId.get(id);
}
