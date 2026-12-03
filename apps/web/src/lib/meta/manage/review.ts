// Ad review coaching for Ads Manager. OWNER: meta ui-manage.
//
// The engine stores only the visible review reasons on an ad; meta.metaReviewOutcome() rebuilds the
// full policy outcome, whose findings carry a coachingHint when the reviewer made a mistake (nothing
// in the ad clearly matches the cited policy) and Settings > coaching is on. The real Ads Manager
// has no such hint: it's a Paperbid coaching tip, so it renders as one and only with coaching on.

import { meta, type SimState } from "@paperbid/engine";

export interface ReviewCoaching {
  /** Stable id for dismissing the tip (changes with each new review of the ad). */
  id: string;
  hint: string;
}

/**
 * The coaching hint for a rejected ad's latest review, or null. Pure. Only rejections: the hint says
 * to use Request review, which (like Ads Manager) is offered for rejected ads.
 */
export function reviewCoachingFor(state: SimState, adId: string): ReviewCoaching | null {
  if (!state.settings.coaching) return null;
  const ad = state.meta.ads[adId];
  if (!ad || ad.review.status !== "REJECTED") return null;
  // An appeal already in progress or decided: the hint ("request another review") no longer applies.
  if (ad.review.appeal && ad.review.appeal.status !== "none") return null;
  let outcome: ReturnType<typeof meta.metaReviewOutcome>;
  try {
    outcome = meta.metaReviewOutcome(state, adId);
  } catch {
    return null; // e.g. an imported workspace citing a policy this version doesn't know
  }
  const hint = outcome?.findings.find((f) => f.coachingHint)?.coachingHint;
  if (!hint) return null;
  return { id: `review-mistake:${adId}:${ad.review.reviewCount}`, hint: hint.replace(/^Coaching:\s*/, "") };
}
