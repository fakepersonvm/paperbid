// OWNER: meta delivery team. Ad review resolution and appeals ("Request review").
//
// The commands team submits ads for review and pre-computes the outcome with the policy module
// (review.decision, review.completesAt). Delivery reveals the decision when completesAt passes.
// Meta: "Most ads are reviewed within 24 hours, although it may take longer."
// https://www.facebook.com/business/help/204798856225114 (verified 2026-11).
// review_backlog incidents that start while an ad is in review stretch the remaining time by the
// incident's multiplier (reviews submitted during a backlog already include it).

import type { Ctx, SimState } from "../../core/types.ts";
import { reviewDelayMultiplier, activeIncidents } from "../../chaos/index.ts";
import { recordReviewOutcome, takeResolvedAppeals } from "../../policy/enforcement.ts";
import { policyDef } from "../../policy/catalog.ts";
import type { ReviewOutcome, PolicyFinding } from "../../policy/types.ts";
import type { MetaAd } from "../types.ts";
import { setIssue, clearIssue } from "./issues.ts";

/** When a pending review actually completes, given review_backlog incidents that began after submission. */
export function effectiveReviewCompletion(state: SimState, ad: MetaAd): number | null {
  const r = ad.review;
  if (!r.completesAt) return null;
  const done = Date.parse(r.completesAt);
  if (!r.submittedAt) return done;
  const sub = Date.parse(r.submittedAt);
  const backlogStartedAfter = activeIncidents(state, "meta").some((i) => i.kind === "review_backlog" && Date.parse(i.startsAt) > sub);
  if (!backlogStartedAfter) return done;
  const mult = reviewDelayMultiplier(state, "meta");
  return sub + (done - sub) * mult;
}

function syntheticOutcome(ad: MetaAd): ReviewOutcome {
  const d = ad.review.decision!;
  const findings: PolicyFinding[] = d.reasons.map((r) => {
    let enforcement: PolicyFinding["enforcement"] = "standard";
    let section = "Advertising Standards";
    let helpUrl = "https://transparency.meta.com/policies/ad-standards/";
    try {
      const def = policyDef(r.policy);
      enforcement = def.enforcement;
      section = def.section;
      helpUrl = def.helpUrl;
    } catch {
      /* unknown policy id: standard enforcement */
    }
    return {
      policyId: r.policy,
      platform: "meta",
      policyName: r.title,
      section,
      topic: r.policy,
      severity: d.status === "REJECTED" ? "disapproved" : "limited",
      explanation: r.message,
      fix: "",
      helpUrl,
      triggers: [],
      appealable: true,
      enforcement,
    };
  });
  return {
    reviewId: `meta-ad-${ad.id}-r${ad.review.reviewCount}`,
    platform: "meta",
    decision: d.status === "REJECTED" ? "rejected" : d.status === "APPROVED_LIMITED" ? "approved_limited" : "approved",
    statusLabel: d.status === "REJECTED" ? "Rejected" : "Active",
    title: d.status === "REJECTED" ? "Ad rejected" : "Ad approved",
    message: d.reasons[0]?.message ?? "",
    findings,
    assetResults: [],
    reviewMinutes: 0,
    falsePositive: false,
    appealOverturnProbability: 0,
    appealable: true,
    delayedByBacklog: false,
  };
}

function rejectedIssue(ad: MetaAd, now: string) {
  const reason = ad.review.reasons[0];
  setIssue(ad, {
    code: "AD_REJECTED",
    severity: "error",
    title: "Ad rejected",
    message: reason ? `${reason.title}: ${reason.message}` : "Your ad doesn't follow our Advertising Standards.",
    source: "review",
    createdAt: now,
    fix: { label: "Request review", command: "meta.ad.requestReview", payload: { adId: ad.id } },
  });
}

/** Reveal completed reviews and appeals (hourly). */
export function resolveReviews(draft: SimState, ctx: Ctx, to: string) {
  const toMs = Date.parse(to);
  // Appeals resolved through the policy ledger (submitAppeal path): chaos already notified.
  for (const a of takeResolvedAppeals(draft, "meta")) {
    if (a.ref?.kind !== "ad") continue;
    const ad = draft.meta.ads[a.ref.id];
    if (!ad) continue;
    const approved = a.resolution.decision !== "rejected";
    ad.review.status = approved ? (a.resolution.decision === "approved_limited" ? "APPROVED_LIMITED" : "APPROVED") : "REJECTED";
    ad.review.appeal = { status: approved ? "approved" : "denied", requestedAt: ad.review.appeal?.requestedAt ?? a.submittedAt, completesAt: a.resolveAt, decision: approved ? "approved" : "denied" };
    if (approved) {
      ad.review.reasons = [];
      clearIssue(ad, "AD_REJECTED", "review");
    }
  }
  for (const ad of Object.values(draft.meta.ads)) {
    const r = ad.review;
    if (r.status === "PENDING_REVIEW" && r.decision) {
      const done = effectiveReviewCompletion(draft, ad);
      if (done === null || done > toMs) continue;
      const first = r.reviewedAt === null;
      r.status = r.decision.status;
      r.reasons = r.decision.reasons;
      r.reviewedAt = ctx.now;
      if (r.status === "REJECTED") {
        rejectedIssue(ad, ctx.now);
        const reason = r.reasons[0];
        ctx.notify({
          platform: "meta",
          accountId: ad.accountId,
          severity: "error",
          title: "Your ad was rejected",
          body: `Your ad "${ad.name}" wasn't approved because it doesn't follow our Advertising Standards${reason ? ` (${reason.title})` : ""}. You can edit your ad or request another review.`,
          ref: { kind: "ad", id: ad.id },
        });
      } else {
        clearIssue(ad, "AD_REJECTED", "review");
        if (r.status === "APPROVED_LIMITED") {
          ctx.notify({ platform: "meta", accountId: ad.accountId, severity: "warning", title: "Your ad was approved with limited delivery", body: `Your ad "${ad.name}" can run, but not on some placements: ${r.reasons[0]?.title ?? "policy restrictions"}.`, ref: { kind: "ad", id: ad.id } });
        } else if (first) {
          ctx.notify({ platform: "meta", accountId: ad.accountId, severity: "success", title: "Your ad is now active", body: `Your ad "${ad.name}" was approved and can start running.`, ref: { kind: "ad", id: ad.id } });
        }
      }
      try {
        recordReviewOutcome(draft, { accountId: ad.accountId, outcome: syntheticOutcome(ad), ref: { kind: "ad", id: ad.id } }, ctx);
      } catch {
        /* policy ledger unavailable: review outcome still applies */
      }
      continue;
    }
    // "Request review" stored on the ad (meta.ad.requestReview): reveal the pre-rolled decision.
    const ap = r.appeal;
    if (r.status === "APPEAL_IN_REVIEW" && ap && (ap.status === "in_review" || ap.status === "requested") && ap.completesAt && Date.parse(ap.completesAt) <= toMs) {
      const approved = ap.decision === "approved";
      ap.status = approved ? "approved" : "denied";
      r.status = approved ? "APPROVED" : "REJECTED";
      r.reviewedAt = ctx.now;
      if (approved) {
        r.reasons = [];
        clearIssue(ad, "AD_REJECTED", "review");
        ctx.notify({ platform: "meta", accountId: ad.accountId, severity: "success", title: "Your ad was approved after review", body: `We reviewed your ad "${ad.name}" again and approved it. It can now run.`, ref: { kind: "ad", id: ad.id } });
      } else {
        rejectedIssue(ad, ctx.now);
        ctx.notify({ platform: "meta", accountId: ad.accountId, severity: "error", title: "Your ad is still rejected", body: `We reviewed your ad "${ad.name}" again and it still doesn't follow our Advertising Standards. Edit the ad to fix the issue.`, ref: { kind: "ad", id: ad.id } });
      }
    }
  }
}
