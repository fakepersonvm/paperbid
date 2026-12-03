// OWNER: policy-chaos team. reviewAd(): turns detector hits into a platform-shaped review outcome.
import type { Rng } from "../core/rng.ts";
import { addHours } from "../core/time.ts";
import { FALSE_POSITIVE_OVERTURN, policyDef } from "./catalog.ts";
import { buildCtx, type RawFinding, type RuleCtx } from "./rules-common.ts";
import { runGoogleRules } from "./rules-google.ts";
import { runMetaRules } from "./rules-meta.ts";
import { uniqTriggers } from "./text.ts";
import type {
  AdReviewInput,
  AssetReviewResult,
  FindingSeverity,
  PolicyFinding,
  ReviewDecision,
  ReviewOptions,
  ReviewOutcome,
} from "./types.ts";

const SEVERITY_RANK: Record<FindingSeverity, number> = { warning: 0, limited: 1, disapproved: 2 };
const DECISION_FOR: Record<FindingSeverity, ReviewDecision> = { warning: "approved", limited: "approved_limited", disapproved: "rejected" };

/** Default rate of simulated review mistakes on otherwise-clean ads (real platforms: roughly 1-3%). */
export const BASE_FALSE_POSITIVE_RATE = 0.015;

function merge(raw: RawFinding[]): PolicyFinding[] {
  const byId = new Map<string, { raw: RawFinding[] }>();
  for (const r of raw) {
    const e = byId.get(r.policyId) ?? { raw: [] };
    e.raw.push(r);
    byId.set(r.policyId, e);
  }
  const out: PolicyFinding[] = [];
  for (const [id, { raw: rs }] of byId) {
    const def = policyDef(id);
    let severity = def.severity;
    for (const r of rs) if (r.severity && SEVERITY_RANK[r.severity] > SEVERITY_RANK[severity]) severity = r.severity;
    // A detector may downgrade (e.g. FSV needed in only some countries) when it is the only hit.
    if (rs.every((r) => r.severity) && rs.every((r) => SEVERITY_RANK[r.severity!] < SEVERITY_RANK[def.severity])) {
      severity = rs.reduce<FindingSeverity>((s, r) => (SEVERITY_RANK[r.severity!] > SEVERITY_RANK[s] ? r.severity! : s), "warning");
    }
    const details = [...new Set(rs.map((r) => r.detail).filter((d): d is string => !!d))];
    const limitedIn = [...new Set(rs.flatMap((r) => r.limitedIn ?? []))];
    out.push({
      policyId: id,
      platform: def.platform,
      policyName: def.name,
      section: def.section,
      topic: def.topic,
      severity,
      explanation: details.length ? `${details.join(" ")} ${def.explanation}` : def.explanation,
      fix: def.fix,
      helpUrl: def.helpUrl,
      triggers: uniqTriggers(rs.flatMap((r) => r.triggers)),
      appealable: def.appealable,
      limitedIn: limitedIn.length ? limitedIn : undefined,
      enforcement: def.enforcement,
    });
  }
  out.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.policyId.localeCompare(b.policyId));
  return out;
}

const FP_POOL = {
  meta: ["meta.prohibited_commercial_practices", "meta.personal_attributes", "meta.landing_page", "meta.sensational"],
  metaHealth: ["meta.health_wellness", "meta.prohibited_commercial_practices"],
  metaImages: ["meta.adult_nudity"],
  google: ["google.destination.not_working", "google.misrepresentation.unreliable_claims", "google.editorial.style_spelling"],
  googleHealth: ["google.healthcare.prescription_drugs", "google.misrepresentation.unreliable_claims"],
  googleFinance: ["google.financial.verification"],
};

/** Coaching copy for review mistakes (shown only with settings.coaching). */
export const REVIEW_MISTAKE_HINT = {
  meta: "Coaching: nothing in this ad clearly matches the policy cited. This looks like a review mistake, so request another review (Request review) instead of rewriting the ad.",
  google: "Coaching: nothing in this ad clearly matches the policy cited. This looks like a review mistake, so appeal it from the Policy manager (Request a review) instead of rewriting the ad.",
} as const;

/** Generic CTAs a reviewer wouldn't cite as a "claim" (evidence picks claim-like text first). */
const GENERIC_CTA = /^(?:get started|shop now|learn more|order now|sign up|contact us|book now|call now|buy now|get a quote|apply now|start now|see more|discover more)(?: today| now| online)?[.!]?$/i;
const CLAIM_LIKE = /\d|%|\b(?:best|#1|top|fastest|guarantee\w*|proven|lowest|cheapest|leading|only|ever|instant|free)\b/i;

function falsePositiveFinding(ctx: RuleCtx, r: Rng): PolicyFinding {
  const p = ctx.input.platform;
  let pool = p === "meta" ? [...FP_POOL.meta] : [...FP_POOL.google];
  if (ctx.flags.has("health")) pool = pool.concat(p === "meta" ? FP_POOL.metaHealth : FP_POOL.googleHealth);
  if (p === "meta" && (ctx.input.creatives?.length ?? 0) > 0) pool = pool.concat(FP_POOL.metaImages);
  if (p === "google" && ctx.flags.has("financial") && !ctx.input.verification?.financialServices) pool = pool.concat(FP_POOL.googleFinance);
  const id = r.pick(pool);
  const def = policyDef(id);
  // Evidence: a claim-like text if there is one, else anything but a generic CTA, else any field. Exactly one draw
  // either way, so the review stream shape doesn't change.
  const claims = ctx.fields.filter((f) => CLAIM_LIKE.test(f.value) && !GENERIC_CTA.test(f.value.trim()));
  const nonCta = ctx.fields.filter((f) => !GENERIC_CTA.test(f.value.trim()));
  const candidates = id.includes("claims") || id.includes("sensational") ? (claims.length ? claims : nonCta.length ? nonCta : ctx.fields) : nonCta.length ? nonCta : ctx.fields;
  const pick = r.int(0, Math.max(0, candidates.length - 1));
  const fieldIdx = Math.max(0, ctx.fields.indexOf(candidates[pick]!));
  let trigger;
  if (id.includes("landing") || id.includes("destination")) trigger = { field: "landingPage.finalUrl", excerpt: ctx.input.landingPage?.finalUrl ?? "" };
  else if (id === "meta.adult_nudity") {
    const c = ctx.input.creatives![0]!;
    trigger = { field: `creatives.${c.id}`, assetId: c.id, excerpt: "[image/video]" };
  } else if (ctx.fields[fieldIdx]) {
    const f = ctx.fields[fieldIdx]!;
    trigger = { field: f.field, assetId: f.assetId, excerpt: f.value.length > 80 ? f.value.slice(0, 79) + "…" : f.value };
  } else trigger = { field: "ad", excerpt: "" };
  const detail =
    id === "google.destination.not_working" ? "AdsBot couldn't load your final URL when it reviewed the ad." : undefined;
  return {
    policyId: id,
    platform: p,
    policyName: def.name,
    section: def.section,
    topic: def.topic,
    severity: "disapproved",
    explanation: detail ? `${detail} ${def.explanation}` : def.explanation,
    fix: def.fix,
    helpUrl: def.helpUrl,
    triggers: [trigger],
    // Mistaken editorial calls can still be appealed in real life when the text is compliant.
    appealable: true,
    enforcement: def.enforcement === "egregious" ? "standard" : def.enforcement,
    falsePositive: true,
    coachingHint: REVIEW_MISTAKE_HINT[p],
  };
}

function isAssetEntity(input: AdReviewInput): boolean {
  return /asset|sitelink|callout|snippet|image|logo|business_name/.test(input.entity ?? "");
}

export function statusLabelFor(platform: AdReviewInput["platform"], decision: ReviewDecision, asset = false): string {
  if (platform === "meta") return decision === "rejected" ? "Rejected" : "Active";
  if (decision === "rejected") return "Disapproved";
  if (asset) return decision === "approved_limited" ? "Approved (limited)" : "Approved";
  return decision === "approved_limited" ? "Eligible (limited)" : "Eligible";
}

/** Label to show while the review is pending. */
export const PENDING_LABEL = { meta: "In review", google: "Under review" } as const;

function reviewMinutes(ctx: RuleCtx, findings: PolicyFinding[], decision: ReviewDecision, r: Rng, opts: ReviewOptions): number {
  const meta = ctx.input.platform === "meta";
  // Medians: Meta says most ads are reviewed within 24 hours (typically minutes); Google within one business day.
  let median = meta ? 18 : 35;
  const sensitive =
    findings.some((f) => f.severity !== "warning" && !f.policyId.includes("editorial")) ||
    ctx.flags.has("health") ||
    ctx.flags.has("financial") ||
    (ctx.input.specialAdCategories ?? []).some((c) => c !== "NONE");
  if (sensitive) median *= 2.5;
  if (decision === "rejected" && findings.some((f) => f.severity === "disapproved" && f.appealable)) median *= 1.4;
  if (opts.mode === "edit") median *= 0.7;
  const h = ctx.input.accountHistory;
  if (h) median *= 1 + 0.15 * Math.min(10, h.priorViolations) + (h.accountAgeDays !== undefined && h.accountAgeDays < 7 ? 0.5 : 0);
  const backlog = Math.max(1, opts.backlogMultiplier ?? 1);
  median *= backlog;
  const editorialOnly = !meta && decision === "rejected" && findings.filter((f) => f.severity === "disapproved").every((f) => f.policyId.startsWith("google.editorial"));
  const draw = r.lognormal(1.05);
  if (editorialOnly) return Math.max(1, Math.min(15 * backlog, Math.round(3 * draw)));
  const max = backlog > 1 ? 72 * 60 : 24 * 60;
  return Math.max(meta ? 1 : 2, Math.min(max, Math.round(median * draw)));
}

function overturnProbability(findings: PolicyFinding[], decision: ReviewDecision, falsePositive: boolean, input: AdReviewInput): number {
  if (decision === "approved") return 0;
  if (falsePositive) return FALSE_POSITIVE_OVERTURN;
  const relevant = findings.filter((f) => f.severity === (decision === "rejected" ? "disapproved" : "limited"));
  if (!relevant.length || relevant.some((f) => !f.appealable)) return 0;
  let p = 1;
  for (const f of relevant) p *= policyDef(f.policyId).overturnRate;
  const prior = input.accountHistory?.priorViolations ?? 0;
  p *= 1 - 0.08 * Math.min(5, prior);
  return Math.round(Math.max(0, Math.min(0.95, p)) * 1000) / 1000;
}

function messageFor(platform: AdReviewInput["platform"], decision: ReviewDecision, findings: PolicyFinding[]): { title: string; message: string } {
  const main = findings.filter((f) => f.severity === (decision === "rejected" ? "disapproved" : "limited"));
  const names = [...new Set(main.map((f) => f.policyName))];
  if (platform === "meta") {
    if (decision === "approved") return { title: "Ad approved", message: "Your ad has been reviewed and approved. It will start running based on your schedule." };
    if (decision === "approved_limited")
      return {
        title: "Ad approved with restrictions",
        message: `Your ad was approved, but delivery is restricted: ${main.map((f) => `${f.policyName}${f.limitedIn ? ` (${f.limitedIn.join(", ")})` : ""}`).join("; ")}.`,
      };
    return {
      title: "Ad rejected",
      message: `Your ad wasn't approved because it doesn't follow our Advertising Standards: ${names.join(", ")}. ${main[0]?.explanation.split(/(?<=\.)\s/)[0] ?? ""} You can edit your ad and resubmit it, or request another review if you think we made a mistake.`,
    };
  }
  if (decision === "approved") return { title: "Approved", message: "Your ad was reviewed and approved. It's eligible to show." };
  if (decision === "approved_limited")
    return {
      title: `Eligible (limited): ${names.join(", ")}`,
      message: `Your ad can run, but not in all situations because of the ${names.join(" and ")} ${names.length > 1 ? "policies" : "policy"}.`,
    };
  const fixable = main.every((f) => !f.appealable);
  return {
    title: `Disapproved: ${names.join(", ")}`,
    message: `Your ad was disapproved because it doesn't comply with Google Ads policy (${names.join(", ")}). ${fixable ? "Edit the ad to fix the issue and it will be reviewed again." : "Fix the issue and edit the ad, or appeal if you think the decision is incorrect."}`,
  };
}

/** Review an ad, asset or creative. Deterministic for the same input and rng state. See policy/index.ts. */
export function reviewAd(input: AdReviewInput, rng: Rng, opts: ReviewOptions = {}): ReviewOutcome {
  // Consume exactly one draw from the caller's stream; everything else comes from a forked stream.
  const r = rng.fork(`policy:${input.subjectId ?? ""}:${Math.floor(rng.next() * 2 ** 31)}`);
  const reviewId = `rev_${r.int(0, 2 ** 31 - 1).toString(36)}${r.int(0, 2 ** 20).toString(36)}`;
  const ctx = buildCtx(input);
  const raw = input.platform === "meta" ? runMetaRules(ctx) : runGoogleRules(ctx);
  const findings = merge(raw);

  // Simulated review-system mistakes (always draw, so the stream shape doesn't depend on findings).
  const fpRoll = r.next();
  const h = input.accountHistory;
  const rate =
    opts.falsePositiveRate ??
    Math.min(
      0.03,
      BASE_FALSE_POSITIVE_RATE +
        (ctx.flags.has("health") || ctx.flags.has("financial") ? 0.007 : 0) +
        (h ? 0.002 * Math.min(5, h.priorViolations) : 0) +
        (h?.accountAgeDays !== undefined && h.accountAgeDays < 7 ? 0.004 : 0),
    );
  const fpRng = r.fork("fp");
  let falsePositive = false;
  if (!opts.noFalsePositives && fpRoll < rate && !findings.some((f) => f.severity === "disapproved")) {
    findings.unshift(falsePositiveFinding(ctx, fpRng));
    falsePositive = true;
  }

  let worst: FindingSeverity = "warning";
  for (const f of findings) if (SEVERITY_RANK[f.severity] > SEVERITY_RANK[worst]) worst = f.severity;
  const decision = DECISION_FOR[worst];

  // Per-field / per-asset verdicts.
  const asset = isAssetEntity(input);
  const assetResults: AssetReviewResult[] = [];
  const index = new Map<string, AssetReviewResult>();
  const keyOf = (field: string, assetId?: string) => assetId ?? field;
  for (const f of ctx.fields) {
    const k = keyOf(f.field, f.assetId);
    if (!index.has(k)) {
      const a: AssetReviewResult = { field: f.field, assetId: f.assetId, decision: "approved", policyIds: [] };
      index.set(k, a);
      assetResults.push(a);
    }
  }
  for (const c of input.creatives ?? []) {
    if (!index.has(c.id)) {
      const a: AssetReviewResult = { field: `creatives.${c.id}`, assetId: c.id, decision: "approved", policyIds: [] };
      index.set(c.id, a);
      assetResults.push(a);
    }
  }
  for (const f of findings) {
    if (f.severity === "warning") continue;
    for (const t of f.triggers) {
      const a = index.get(keyOf(t.field, t.assetId));
      if (!a) continue;
      if (!a.policyIds.includes(f.policyId)) a.policyIds.push(f.policyId);
      const d = DECISION_FOR[f.severity];
      if (d === "rejected" || (d === "approved_limited" && a.decision === "approved")) a.decision = d;
    }
  }

  const minutes = reviewMinutes(ctx, findings, decision, r, opts);
  const appealOverturnProbability = overturnProbability(findings, decision, falsePositive, input);
  const { title, message } = messageFor(input.platform, decision, findings);
  return {
    reviewId,
    platform: input.platform,
    decision,
    statusLabel: statusLabelFor(input.platform, decision, asset),
    title,
    message,
    findings,
    assetResults,
    reviewMinutes: minutes,
    reviewCompleteAt: opts.now ? addHours(opts.now, minutes / 60) : undefined,
    falsePositive,
    appealOverturnProbability,
    appealable: findings.some((f) => f.severity !== "warning" && f.appealable),
    delayedByBacklog: (opts.backlogMultiplier ?? 1) > 1,
  };
}
