// OWNER: meta commands team. Ad review submission ("In review"), request review (appeals) and
// helpers the delivery tick can call to reveal review / appeal outcomes.
//
// Determinism and reconstruction: each review uses its own rng stream seeded from
// (workspace seed, ad id, reviewCount), not ctx.rng. MetaAdReview stores only the decision and
// reasons (types.ts is frozen), so metaReviewOutcome() rebuilds the full policy ReviewOutcome
// (findings, falsePositive, appeal odds, reviewId) when it's needed later: for recordReviewOutcome
// when the review completes and for submitAppeal on "Request review".
import type { Ctx, SimState } from "../../core/types.ts";
import { createRng, hash } from "../../core/rng.ts";
import { addHours } from "../../core/time.ts";
import { reviewAd, accountPolicyHistory, submitAppeal, recordReviewOutcome, takeResolvedAppeals, policyDef, FALSE_POSITIVE_OVERTURN, REVIEW_MISTAKE_HINT } from "../../policy/index.ts";
import type { AdReviewInput, ReviewOutcome, PolicyFinding } from "../../policy/index.ts";
import { reviewDelayMultiplier } from "../../chaos/index.ts";
import type { MetaAd, MetaAdReview, MetaReviewReason } from "../types.ts";
import { customErr, raise, err } from "./shared.ts";

/** Build the policy reviewer input from an ad's PUBLISHED (top-level) content. */
export function buildReviewInput(state: SimState, ad: MetaAd): AdReviewInput {
  const adSet = state.meta.adSets[ad.adSetId];
  const campaign = state.meta.campaigns[ad.campaignId];
  const acct = state.accounts[ad.accountId];
  const brand = acct ? state.brands[acct.brandId] : undefined;
  const c = ad.creative;
  const page = ad.identity.pageId ? state.meta.pages[ad.identity.pageId] : undefined;
  const business = page ? state.meta.businesses[page.businessId] : undefined;
  const post = c.existingPost ? state.meta.posts[c.existingPost.postId] : undefined;
  const nonEmpty = (l: string[]) => l.map((t) => t.trim()).filter(Boolean);
  const fields: NonNullable<AdReviewInput["fields"]> = [];
  c.carousel?.cards.forEach((card, i) => {
    if (card.headline) fields.push({ field: `carousel.cards[${i}].headline`, value: card.headline, kind: "headline" });
    if (card.description) fields.push({ field: `carousel.cards[${i}].description`, value: card.description, kind: "description" });
  });
  for (const [lang, t] of Object.entries(c.translations)) {
    if (t.primaryText) fields.push({ field: `translations.${lang}.primaryText`, value: t.primaryText, kind: "primary_text" });
    if (t.headline) fields.push({ field: `translations.${lang}.headline`, value: t.headline, kind: "headline" });
  }
  const url = c.destination.url ?? c.carousel?.cards.find((x) => x.url)?.url ?? post?.link ?? null;
  const media = c.format === "CAROUSEL" ? (c.carousel?.cards.map((x) => x.media) ?? []) : c.format === "EXISTING_POST" ? (post?.media ?? []) : c.media;
  const a = adSet?.audience;
  return {
    platform: "meta",
    entity: "ad",
    adFormat: c.format.toLowerCase(),
    primaryTexts: post ? [post.message] : nonEmpty(c.primaryTexts),
    headlines: nonEmpty(c.headlines),
    descriptions: nonEmpty(c.descriptions),
    businessName: page?.name,
    cta: c.callToAction,
    fields,
    landingPage: url ? { finalUrl: url, displayUrl: c.destination.displayLink ?? undefined } : undefined,
    brand,
    specialAdCategories: campaign?.specialAdCategories ?? [],
    targeting: a
      ? {
          ageMin: a.advantageAudience ? a.minAgeControl : a.ageMin,
          ageMax: a.advantageAudience ? 65 : a.ageMax,
          locations: [...new Set(a.locations.include.map((l) => l.countryCode))],
          genders: [a.gender === "men" ? "male" : a.gender === "women" ? "female" : "all"],
          interests: a.detailedTargeting.flat().map((i) => i.name),
        }
      : undefined,
    creatives: media.map((m) => ({ id: m.id, type: m.kind === "video" ? "video" : "image" })),
    verification: { political: business?.politicalAuthorization.status === "authorized" },
    accountHistory: accountPolicyHistory(state, ad.accountId),
    subjectId: ad.id,
  };
}

const reviewRng = (state: SimState, adId: string, reviewCount: number) => createRng(hash(state.seed, "meta:review", adId, reviewCount));
export const metaReviewId = (adId: string, reviewCount: number) => `rev_meta_${adId}_${reviewCount}`;

const DECISION_MAP = { approved: "APPROVED", approved_limited: "APPROVED_LIMITED", rejected: "REJECTED" } as const;

function reasonsFrom(outcome: ReviewOutcome): MetaReviewReason[] {
  const sev = outcome.decision === "rejected" ? "disapproved" : outcome.decision === "approved_limited" ? "limited" : null;
  if (!sev) return [];
  return outcome.findings
    .filter((f) => f.severity === sev)
    .map((f) => ({ policy: f.policyId, title: f.policyName, message: f.limitedIn?.length ? `${f.explanation} Restricted in: ${f.limitedIn.join(", ")}.` : f.explanation }));
}

/**
 * Submit an ad (top-level content) for review: sets review.status PENDING_REVIEW with a hidden,
 * pre-computed decision and completesAt. Delivery reveals it when completesAt passes.
 * MUTATES the ad.
 */
export function submitForReview(draft: SimState, ad: MetaAd, mode: "create" | "edit"): MetaAdReview {
  const reviewCount = ad.review.reviewCount + 1;
  const outcome = reviewAd(buildReviewInput(draft, ad), reviewRng(draft, ad.id, reviewCount), {
    now: draft.now,
    backlogMultiplier: reviewDelayMultiplier(draft, "meta"),
    mode,
  });
  ad.review = {
    status: "PENDING_REVIEW",
    submittedAt: draft.now,
    completesAt: outcome.reviewCompleteAt ?? addHours(draft.now, outcome.reviewMinutes / 60),
    decision: { status: DECISION_MAP[outcome.decision], reasons: reasonsFrom(outcome) },
    reviewedAt: null,
    reasons: [],
    appeal: null,
    reviewCount,
  };
  return ad.review;
}

/** Rebuild the full policy ReviewOutcome for an ad's latest review (null if never reviewed). Pure. */
export function metaReviewOutcome(state: SimState, adId: string): ReviewOutcome | null {
  const ad = state.meta.ads[adId];
  if (!ad || !ad.review.decision || ad.review.reviewCount === 0) return null;
  const input = buildReviewInput(state, ad);
  const rerun = reviewAd(input, reviewRng(state, ad.id, ad.review.reviewCount), { now: ad.review.submittedAt ?? state.now, noFalsePositives: true });
  const stored = ad.review.decision.status;
  const reviewId = metaReviewId(ad.id, ad.review.reviewCount);
  const decision = stored === "APPROVED" ? "approved" : stored === "APPROVED_LIMITED" ? "approved_limited" : "rejected";
  if (rerun.decision === decision) return { ...rerun, reviewId };
  // Stored decision is stricter than the content warrants: the reviewer made a mistake.
  const rank = { approved: 0, approved_limited: 1, rejected: 2 } as const;
  const falsePositive = rank[decision] > rank[rerun.decision];
  const findings: PolicyFinding[] = ad.review.decision.reasons.map((r) => {
    const def = policyDef(r.policy);
    return {
      policyId: r.policy,
      platform: "meta",
      policyName: r.title,
      section: def.section,
      topic: def.topic,
      severity: decision === "rejected" ? "disapproved" : "limited",
      explanation: r.message,
      fix: def.fix,
      helpUrl: def.helpUrl,
      triggers: [],
      appealable: falsePositive ? true : def.appealable,
      enforcement: def.enforcement,
      falsePositive: falsePositive || undefined,
      ...(falsePositive && state.settings.coaching ? { coachingHint: REVIEW_MISTAKE_HINT.meta } : {}),
    };
  });
  return {
    ...rerun,
    reviewId,
    decision,
    statusLabel: decision === "rejected" ? "Rejected" : "Active",
    findings,
    falsePositive,
    appealOverturnProbability: falsePositive ? FALSE_POSITIVE_OVERTURN : findings.reduce((p, f) => p * policyDef(f.policyId).overturnRate, 1),
    appealable: findings.some((f) => f.appealable),
  };
}

/** "Request review" for a rejected ad. MUTATES the ad and the policy appeal queue. */
export function requestAdReview(draft: SimState, ctx: Ctx, ad: MetaAd): MetaAdReview {
  if (ad.review.status !== "REJECTED") raise(err(ctx, "appealNotAllowed", {}, "adId"));
  if (ad.draft && ad.draft.changes.creative)
    raise(customErr(ctx, { title: "Publish or discard your edits", message: "This ad has unpublished edits. Publish them to send the ad for review again, or discard them to request a review of the rejected version.", field: "adId" }));
  const outcome = metaReviewOutcome(draft, ad.id);
  if (!outcome) raise(err(ctx, "appealNotAllowed", {}, "adId"));
  const res = submitAppeal(draft, { accountId: ad.accountId, outcome, ref: { kind: "ad", id: ad.id }, backlogMultiplier: reviewDelayMultiplier(draft, "meta") }, ctx);
  if (!res.ok) raise(customErr(ctx, { code: res.code, title: "Can't request review", message: res.message, field: "adId" }));
  ad.review.status = "APPEAL_IN_REVIEW";
  ad.review.appeal = {
    status: "in_review",
    requestedAt: draft.now,
    completesAt: res.appeal.resolveAt,
    decision: res.appeal.resolution.overturned ? "approved" : "denied",
  };
  return ad.review;
}

/**
 * OPTIONAL helper for the delivery tick: reveal reviews and appeals that are due by `until`
 * (copy decision -> status/reasons, set reviewedAt, notify on rejection and on an ad's first
 * approval, record the outcome in the policy ledger, and apply resolved appeals). Idempotent.
 * MUTATES draft. Returns the ad ids that changed.
 */
export function revealDueMetaReviews(draft: SimState, ctx: Ctx, until: string): string[] {
  const changed: string[] = [];
  const resolved = new Map(takeResolvedAppeals(draft, "meta").filter((a) => a.ref?.kind === "ad").map((a) => [a.ref!.id, a]));
  for (const ad of Object.values(draft.meta.ads)) {
    const r = ad.review;
    if (r.status === "PENDING_REVIEW" && r.completesAt && r.completesAt <= until && r.decision) {
      r.status = r.decision.status;
      r.reasons = r.decision.reasons;
      r.reviewedAt = r.completesAt;
      changed.push(ad.id);
      const outcome = metaReviewOutcome(draft, ad.id);
      if (outcome) recordReviewOutcome(draft, { accountId: ad.accountId, outcome, ref: { kind: "ad", id: ad.id } }, ctx);
      if (r.status === "REJECTED")
        ctx.notify({ platform: "meta", accountId: ad.accountId, severity: "error", title: "Your ad was rejected", body: `"${ad.name}" doesn't follow our Advertising Standards: ${r.reasons.map((x) => x.title).join(", ")}. Edit your ad or request another review.`, ref: { kind: "ad", id: ad.id } });
      else if (r.reviewCount === 1)
        ctx.notify({ platform: "meta", accountId: ad.accountId, severity: "success", title: "Your ad is now active", body: `"${ad.name}" was approved and will start running based on its schedule.`, ref: { kind: "ad", id: ad.id } });
    }
    if (r.status === "APPEAL_IN_REVIEW" && r.appeal) {
      const a = resolved.get(ad.id);
      if ((r.appeal.completesAt && r.appeal.completesAt <= until) || a) {
        const approved = a ? a.resolution.overturned : r.appeal.decision === "approved";
        r.appeal.status = approved ? "approved" : "denied";
        r.status = approved ? (a?.resolution.decision === "approved_limited" ? "APPROVED_LIMITED" : "APPROVED") : "REJECTED";
        if (approved) r.reasons = a?.resolution.decision === "approved_limited" ? r.reasons : [];
        r.reviewedAt = r.appeal.completesAt ?? until;
        changed.push(ad.id);
      }
    }
  }
  return changed;
}
