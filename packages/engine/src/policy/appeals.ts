// OWNER: policy-chaos team. "Request review" (Meta) / "Appeal" (Google) for rejected or limited ads.
import type { Rng } from "../core/rng.ts";
import { addHours } from "../core/time.ts";
import type { ISODateTime } from "../core/time.ts";
import { statusLabelFor } from "./review.ts";
import type { ReviewOutcome, ReviewResolution } from "./types.ts";

export interface RequestReviewOptions {
  now?: ISODateTime;
  /** Meta allows one review request per rejected ad version. Pass true when this version was already appealed. */
  alreadyRequested?: boolean;
  /** Review backlog multiplier (chaos `reviewDelayMultiplier`). */
  backlogMultiplier?: number;
}

/**
 * Decide an appeal of a review outcome. Pure and deterministic: consumes draws from `rng`.
 * Meta: "Request review" in Account Quality / Ads Manager, usually decided within 24 hours (sim: 2-48h).
 * Google: "Appeal" from the policy details, usually decided within 1-2 business days (sim: 4-72h).
 * Google editorial disapprovals can't be appealed: the advertiser must edit the ad.
 */
export function requestReview(outcome: ReviewOutcome, rng: Rng, opts: RequestReviewOptions = {}): ReviewResolution {
  const meta = outcome.platform === "meta";
  const r = rng.fork(`appeal:${outcome.reviewId}:${Math.floor(rng.next() * 2 ** 31)}`);
  const roll = r.next();
  const durationDraw = r.lognormal(0.6);
  const backlog = Math.max(1, opts.backlogMultiplier ?? 1);
  const at = (hours: number) => (opts.now ? addHours(opts.now, hours) : undefined);
  const remaining = outcome.findings.filter((f) => f.severity !== "warning");

  if (outcome.decision === "approved") {
    return {
      overturned: false,
      decision: "approved",
      statusLabel: outcome.statusLabel,
      resolvesInHours: 0,
      resolveAt: at(0),
      message: meta ? "This ad is already approved." : "This ad is already approved. There's nothing to appeal.",
      canRequestAgain: false,
      remainingFindings: [],
    };
  }
  if (meta && opts.alreadyRequested) {
    return {
      overturned: false,
      decision: outcome.decision,
      statusLabel: outcome.statusLabel,
      resolvesInHours: 0,
      resolveAt: at(0),
      message: "You've already requested a review of this ad. To run it, edit the ad to follow our Advertising Standards and publish it again.",
      canRequestAgain: false,
      remainingFindings: remaining,
    };
  }
  if (!outcome.appealable) {
    return {
      overturned: false,
      decision: outcome.decision,
      statusLabel: outcome.statusLabel,
      resolvesInHours: 0,
      resolveAt: at(0),
      message: meta
        ? "This decision can't be reviewed again. Edit your ad to follow our Advertising Standards."
        : "This policy issue can't be appealed. Edit the ad to fix the issue, then save it to send it for review again.",
      canRequestAgain: false,
      remainingFindings: remaining,
    };
  }

  const median = meta ? 14 : 26;
  const hours = Math.max(meta ? 2 : 4, Math.min((meta ? 48 : 72) * backlog, Math.round(median * durationDraw * backlog)));
  const overturned = roll < outcome.appealOverturnProbability;
  if (overturned) {
    // Overturning clears the disputed findings; genuine "limited" findings stay (e.g. alcohol).
    const stay = outcome.findings.filter((f) => f.severity === "limited" && !f.falsePositive && outcome.decision === "rejected");
    const decision = stay.length ? "approved_limited" : "approved";
    return {
      overturned: true,
      decision,
      statusLabel: statusLabelFor(outcome.platform, decision, /Approved/.test(outcome.statusLabel)),
      resolvesInHours: hours,
      resolveAt: at(hours),
      message: meta
        ? "Your ad was approved after review. We reviewed your ad again and it now follows our Advertising Standards. It can start running."
        : "Your appeal was approved. After reviewing your appeal, we determined that your ad complies with Google Ads policies.",
      canRequestAgain: false,
      remainingFindings: stay,
    };
  }
  return {
    overturned: false,
    decision: outcome.decision,
    statusLabel: outcome.statusLabel,
    resolvesInHours: hours,
    resolveAt: at(hours),
    message: meta
      ? `We reviewed your ad again and it still doesn't follow our Advertising Standards (${[...new Set(remaining.map((f) => f.policyName))].join(", ")}). You can edit the ad and publish it again.`
      : `Your appeal was not approved. After reviewing your appeal, we determined that the ad still doesn't comply with the ${[...new Set(remaining.map((f) => f.policyName))].join(", ")} policy. Edit the ad and appeal again if you've fixed the issue.`,
    canRequestAgain: !meta,
    remainingFindings: remaining,
  };
}
