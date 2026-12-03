// OWNER: google-delivery. Policy review completion for ads, assets, keywords and PMax search themes, and appeal
// resolution. Commands pre-decide outcomes (policy.pendingOutcome + reviewCompletesAt via the shared src/policy
// library); delivery applies them when the time comes, records them in the account's policy ledger and notifies.
// Most reviews finish within one business day; edits restart the review; review_backlog incidents slow them
// (https://support.google.com/google-ads/answer/1722120, verified 2026-11).

import { addHours, type ISODateTime } from "../../core/time.ts";
import type { Ctx, SimState } from "../../core/types.ts";
import { reviewDelayMultiplier } from "../../chaos/index.ts";
import { recordReviewOutcome, statusLabelFor, takeResolvedAppeals } from "../../policy/index.ts";
import { POLICY_TOPICS } from "../spec/policy.ts";
import { REVIEW_TIMING } from "../spec/statuses.ts";
import { rsaAdStrength } from "../model.ts";
import type { GoogleAccountAlert, GooglePolicySummary, GoogleResponsiveSearchAd } from "../types.ts";
import { customerRt, lastLogSeq, unit } from "./util.ts";
import { pushAlert } from "./alerts.ts";

type Reviewable = { kind: "ad" | "asset" | "keyword"; id: string; customerId: string; policy: GooglePolicySummary; label: string };

function* reviewables(state: SimState): Generator<Reviewable> {
  const g = state.google;
  for (const a of Object.values(g.ads)) if (a.status !== "REMOVED") yield { kind: "ad", id: a.id, customerId: a.customerId, policy: a.policy, label: "ad" };
  for (const a of Object.values(g.assets)) yield { kind: "asset", id: a.id, customerId: a.customerId, policy: a.policy, label: "asset" };
  for (const k of Object.values(g.adGroupCriteria)) if (k.policy && k.status !== "REMOVED") yield { kind: "keyword", id: k.id, customerId: k.customerId, policy: k.policy, label: "keyword" };
}

/** Fallback review completion when commands didn't pre-decide one (deterministic from the entity id). */
function fallbackCompletesAt(state: SimState, r: Reviewable): ISODateTime {
  const [lo, hi] = REVIEW_TIMING.typicalHours;
  const base = r.policy.reviewStartedAt ?? state.now;
  const hours = Math.round(lo + (hi - lo) * unit("review", r.id, base)) * reviewDelayMultiplier(state, "google");
  return addHours(base, Math.max(1, hours));
}

export function processReviews(draft: SimState, ctx: Ctx): void {
  const now = draft.now;
  const seq = lastLogSeq(draft);
  // Cheap skip: nothing due and no new commands since the last scan.
  const scanKey = "__all__";
  const crt = customerRt(draft, scanKey);
  if (crt.reviewScanSeq === seq && crt.nextReviewAt && now < crt.nextReviewAt) return;
  let next: ISODateTime | null = null;
  for (const r of reviewables(draft)) {
    const p = r.policy;
    if (p.reviewStatus === "UNDER_APPEAL" || p.appeal?.status === "IN_PROGRESS") {
      const ap = p.appeal;
      if (ap && ap.status === "IN_PROGRESS") {
        if (now >= ap.resolvesAt) resolveAppeal(draft, ctx, r);
        else if (!next || ap.resolvesAt < next) next = ap.resolvesAt;
      }
      continue;
    }
    if (p.reviewStatus !== "REVIEW_IN_PROGRESS" && p.reviewStatus !== "ELIGIBLE_MAY_SERVE") continue;
    if (p.approvalStatus !== "UNKNOWN" && !p.pendingOutcome) continue;
    if (!p.reviewCompletesAt) p.reviewCompletesAt = p.review?.reviewCompleteAt ?? fallbackCompletesAt(draft, r);
    if (now >= p.reviewCompletesAt) completeReview(draft, ctx, r);
    else if (!next || p.reviewCompletesAt < next) next = p.reviewCompletesAt;
  }
  // Appeals filed through the shared policy ledger.
  for (const ap of takeResolvedAppeals(draft, "google")) {
    if (!ap.ref) continue;
    const ent = findPolicy(draft, ap.ref.kind, ap.ref.id);
    if (!ent) continue;
    const d = ap.resolution.decision;
    ent.policy.approvalStatus = d === "approved" ? "APPROVED" : d === "approved_limited" ? "APPROVED_LIMITED" : "DISAPPROVED";
    ent.policy.reviewStatus = "REVIEWED";
    if (d !== "rejected") ent.policy.topics = ent.policy.topics.filter((t) => t.type !== "PROHIBITED");
    if (ent.policy.appeal) ent.policy.appeal.status = ap.resolution.overturned ? "OVERTURNED" : "UPHELD";
    customerRt(draft, ent.customerId).epoch++;
  }
  crt.reviewScanSeq = seq;
  crt.nextReviewAt = next;
}

function findPolicy(state: SimState, kind: string, id: string): { policy: GooglePolicySummary; customerId: string } | null {
  const g = state.google;
  if (kind === "ad" && g.ads[id]) return g.ads[id]!;
  if (kind === "asset" && g.assets[id]) return g.assets[id]!;
  if ((kind === "keyword" || kind === "criterion") && g.adGroupCriteria[id]?.policy) return { policy: g.adGroupCriteria[id]!.policy!, customerId: g.adGroupCriteria[id]!.customerId };
  return null;
}

/**
 * "Destination not working" as a reviewer mistake is AdsBot failing to load a page that works (a crawl hiccup). That
 * is a transient platform glitch, so it belongs to the chaos levels: with chaos Off, AdsBot loads the advertiser's
 * working landing page and the mistaken finding is dropped before the review completes (genuine findings from a
 * broken page, which aren't marked falsePositive, still disapprove). Other simulated reviewer mistakes stay.
 */
function dropCrawlHiccup(draft: SimState, r: Reviewable): void {
  if (draft.settings.chaosLevel !== 0) return;
  const p = r.policy;
  const rv = p.review;
  if (!rv?.falsePositive) return;
  const mistaken = rv.findings.filter((f) => f.falsePositive);
  if (!mistaken.length || !mistaken.every((f) => f.policyId === "google.destination.not_working")) return;
  const findings = rv.findings.filter((f) => !f.falsePositive);
  if (findings.some((f) => f.severity === "disapproved")) return;
  const decision = findings.some((f) => f.severity === "limited") ? ("approved_limited" as const) : ("approved" as const);
  const topics = new Set(mistaken.map((f) => f.topic));
  const names = [...new Set(findings.filter((f) => f.severity === "limited").map((f) => f.policyName))];
  p.review = {
    ...rv,
    decision,
    findings,
    falsePositive: false,
    statusLabel: statusLabelFor("google", decision, r.kind === "asset"),
    title: decision === "approved" ? "Approved" : `Eligible (limited): ${names.join(", ")}`,
    message: decision === "approved" ? "Your ad was reviewed and approved. It's eligible to show." : `Your ad can run, but not in all situations because of the ${names.join(" and ")} ${names.length > 1 ? "policies" : "policy"}.`,
    appealable: findings.some((f) => f.appealable),
  };
  p.pendingOutcome = { approvalStatus: decision === "approved" ? "APPROVED" : "APPROVED_LIMITED", topics: (p.pendingOutcome?.topics ?? []).filter((t) => !(t.type === "PROHIBITED" && topics.has(t.topic))) };
}

function completeReview(draft: SimState, ctx: Ctx, r: Reviewable) {
  const p = r.policy;
  dropCrawlHiccup(draft, r);
  const outcome = p.pendingOutcome ?? { approvalStatus: "APPROVED" as const, topics: [] };
  p.approvalStatus = outcome.approvalStatus;
  p.topics = outcome.topics;
  p.reviewStatus = "REVIEWED";
  p.pendingOutcome = null;
  customerRt(draft, r.customerId).epoch++;
  if (p.review) recordReviewOutcome(draft, { accountId: r.customerId, outcome: p.review, ref: { kind: r.kind, id: r.id } }, ctx);
  if (r.kind === "ad") {
    const ad = draft.google.ads[r.id];
    if (ad && ad.type === "RESPONSIVE_SEARCH_AD" && ad.adStrength === "PENDING") {
      const kws = Object.values(draft.google.adGroupCriteria).filter((k) => k.adGroupId === ad.adGroupId && !k.negative && k.target.kind === "KEYWORD").map((k) => (k.target as { text: string }).text);
      const s = rsaAdStrength(ad as GoogleResponsiveSearchAd, kws);
      ad.adStrength = s.strength;
      ad.adStrengthActionItems = s.actionItems;
    }
  }
  if (outcome.approvalStatus === "DISAPPROVED") {
    const topic = outcome.topics[0]?.topic;
    const name = (topic && POLICY_TOPICS[topic]?.label) || p.review?.findings[0]?.policyName || "Policy violation";
    const noun = r.kind === "ad" ? "ad" : r.kind === "asset" ? "asset" : "keyword";
    const title = `Your ${noun} was disapproved: ${name}`;
    const body = p.review?.message ?? `Your ${noun} doesn't comply with Google Ads policies (${name}). Edit it to fix the issue or appeal the decision in Policy manager.`;
    ctx.notify({ platform: "google", accountId: r.customerId, severity: "error", title, body, ref: { kind: r.kind, id: r.id } });
    pushAlert(draft, r.customerId, { severity: "CRITICAL", kind: "AD_DISAPPROVED", title, body, ref: { kind: r.kind, id: r.id } } as Omit<GoogleAccountAlert, "id" | "at" | "dismissed">);
  } else if (outcome.approvalStatus === "APPROVED_LIMITED" && r.kind === "ad") {
    const topic = outcome.topics[0]?.topic;
    const name = (topic && POLICY_TOPICS[topic]?.label) || "restricted content";
    ctx.notify({ platform: "google", accountId: r.customerId, severity: "warning", title: `Your ad is eligible (limited): ${name}`, body: "Your ad can run, but it may not show in all locations or to all users.", ref: { kind: r.kind, id: r.id } });
  }
}

function resolveAppeal(draft: SimState, ctx: Ctx, r: Reviewable) {
  const p = r.policy;
  const ap = p.appeal!;
  ap.status = ap.outcome;
  p.reviewStatus = "REVIEWED";
  if (ap.outcome === "OVERTURNED") {
    p.approvalStatus = "APPROVED";
    p.topics = [];
    ctx.notify({ platform: "google", accountId: r.customerId, severity: "success", title: "Appeal approved", body: `After review, your ${r.label} is now eligible to serve.`, ref: { kind: r.kind, id: r.id } });
  } else {
    ctx.notify({ platform: "google", accountId: r.customerId, severity: "warning", title: "Appeal denied", body: `Your ${r.label} still doesn't comply with Google Ads policies. Edit it to fix the issue.`, ref: { kind: r.kind, id: r.id } });
  }
  customerRt(draft, r.customerId).epoch++;
}

/** Approve PMax search theme signals that are under review (no outcome is pre-decided for signals). */
export function processSignals(draft: SimState): void {
  for (const s of Object.values(draft.google.assetGroupSignals)) {
    if (s.approvalStatus !== "UNDER_REVIEW") continue;
    const ready = addHours(s.createdAt, 2 + Math.round(unit("signal", s.id) * 10));
    if (draft.now >= ready) {
      s.approvalStatus = "APPROVED";
      customerRt(draft, s.customerId).epoch++;
    }
  }
}
