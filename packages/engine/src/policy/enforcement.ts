// OWNER: policy-chaos team. Account-level enforcement: violation ledger, Meta account restrictions,
// Google warnings -> strikes -> holds -> suspension, ad appeals queue and account reviews.
//
// Sources (verified 2026-11):
//   Google "About enforcement procedures for repeat violations": per strike-eligible policy, one warning, then
//   strike 1 = 3-day account hold, strike 2 (same policy within 90 days) = 7-day hold, strike 3 = suspension.
//   Holds stay in place until the advertiser acknowledges the strike (after fixing violations) or appeals.
//   Strike-eligible policies include Enabling dishonest behavior, Unapproved substances, Guns/Explosives/Other
//   weapons, Tobacco and Clickbait.
//     https://support.google.com/adspolicy/answer/10922738
//   Google egregious violations (e.g. Circumventing systems, Unacceptable business practices, Counterfeit,
//   Malicious software) suspend the account on detection, without prior warning.
//     https://support.google.com/adspolicy/answer/6020955
//   Meta: repeated Advertising Standards violations can restrict an ad account; request review in Account Quality.
//     https://www.facebook.com/accountquality
//
// Ledger lives at `state.chaos.policy` (created lazily by ensureLedger). Platform command handlers call
// recordReviewOutcome() after each review and submitAppeal() for "Request review"; the chaos tick resolves
// appeals, account reviews and holds (see chaos/index.ts `policyTick`).

import type { Ctx, Platform, SimState } from "../core/types.ts";
import { addHours, type ISODateTime } from "../core/time.ts";
import { requestReview, type RequestReviewOptions } from "./appeals.ts";
import type { AccountPolicyRecord, AccountEnforcementStatus, AppealRecord, PolicyLedger, PolicyViolationRecord } from "./enforcement-types.ts";
import type { AccountHistory, ReviewOutcome } from "./types.ts";

export type * from "./enforcement-types.ts";

const WINDOW_DAYS = 90;
const KEEP_DAYS = 180;
const MAX_APPEALS = 400;
const RANK: Record<string, number> = { none: 0, standard: 1, strike: 2, egregious: 3 };

export function ensureLedger(draft: SimState): PolicyLedger {
  draft.chaos ??= { incidents: [] };
  draft.chaos.policy ??= { accounts: {}, appeals: [] };
  return draft.chaos.policy;
}

function ensureRecord(draft: SimState, accountId: string, platform: Platform): AccountPolicyRecord {
  const ledger = ensureLedger(draft);
  return (ledger.accounts[accountId] ??= {
    accountId,
    platform,
    status: "good_standing",
    violations: [],
    strikes: 0,
    warnedPolicies: [],
    reviewsDenied: 0,
    updatedAt: draft.now,
  });
}

const hoursBetween = (a: ISODateTime, b: ISODateTime) => (new Date(b).getTime() - new Date(a).getTime()) / 3_600_000;
const active = (rec: AccountPolicyRecord, now: ISODateTime) =>
  rec.violations.filter((v) => !v.overturned && hoursBetween(v.at, now) < WINDOW_DAYS * 24);

/** Prior history to pass into reviewAd's `accountHistory`. */
export function accountPolicyHistory(state: SimState, accountId: string): AccountHistory {
  const rec = state.chaos?.policy?.accounts[accountId];
  const acct = state.accounts[accountId];
  const accountAgeDays = acct ? Math.floor(hoursBetween(acct.createdAt, state.now) / 24) : undefined;
  if (!rec) return { priorViolations: 0, severeViolations: 0, accountAgeDays };
  const a = active(rec, state.now);
  return { priorViolations: a.length, severeViolations: a.filter((v) => v.enforcement === "egregious").length, accountAgeDays };
}

export function accountPolicyRecord(state: SimState, accountId: string): AccountPolicyRecord | null {
  return state.chaos?.policy?.accounts[accountId] ?? null;
}

/** Why delivery is blocked by policy enforcement right now, or null. Platform delivery MUST check this. */
export function policyDeliveryBlocked(state: SimState, accountId: string): { status: AccountEnforcementStatus; message: string } | null {
  const rec = state.chaos?.policy?.accounts[accountId];
  if (!rec) return null;
  if (rec.status === "restricted")
    return { status: rec.status, message: "Your ad account is restricted from advertising because of activity that doesn't follow our Advertising Standards." };
  if (rec.status === "suspended") return { status: rec.status, message: "Your Google Ads account is suspended. Ads in this account can't run." };
  if (rec.status === "on_hold")
    return {
      status: "on_hold",
      message:
        rec.holdUntil && rec.holdUntil > state.now
          ? `Your account is on hold until ${rec.holdUntil.slice(0, 10)} because of a policy strike. Your ads can't run during this time.`
          : "Your account is on hold because of a policy strike. Acknowledge the strike to resume your ads.",
    };
  return null;
}

interface Evaluation {
  status: AccountEnforcementStatus;
  strikes: number;
  acknowledged?: boolean;
  holdUntil?: ISODateTime;
  reason?: string;
  newWarnings: string[];
}

function evaluate(rec: AccountPolicyRecord, now: ISODateTime): Evaluation {
  const a = active(rec, now);
  // Restrictions/suspensions persist until an account review reinstates the account.
  if (rec.status === "restricted" || rec.status === "suspended")
    return { status: rec.status, strikes: rec.strikes, holdUntil: rec.holdUntil, reason: rec.reason, newWarnings: [] };
  const egregious = a.find((v) => v.enforcement === "egregious");
  if (rec.platform === "meta") {
    if (egregious) return { status: "restricted", strikes: 0, reason: egregious.policyName, newWarnings: [] };
    const n = a.filter((v) => v.enforcement !== "none").length;
    if (n >= 6) return { status: "restricted", strikes: 0, reason: a.at(-1)?.policyName, newWarnings: [] };
    return { status: n >= 4 ? "at_risk" : n >= 2 ? "warning" : "good_standing", strikes: 0, newWarnings: [] };
  }
  if (egregious) return { status: "suspended", strikes: rec.strikes, reason: egregious.policyName, newWarnings: [] };
  // Strike-eligible (per policy): the first violation of a policy is a warning (flagged when recorded), each
  // later violation of the SAME policy within 90 days is a strike. The account's count is the max for any policy.
  const strikeV = a.filter((v) => v.enforcement === "strike").sort((x, y) => x.at.localeCompare(y.at));
  const newWarnings: string[] = [];
  const perPolicy = new Map<string, number>();
  let strikes = 0;
  let lastStrikeAt: ISODateTime | undefined;
  let reason: string | undefined;
  for (const v of strikeV) {
    if (v.warning) continue;
    const n = (perPolicy.get(v.policyId) ?? 0) + 1;
    perPolicy.set(v.policyId, n);
    if (n >= strikes) {
      strikes = n;
      lastStrikeAt = v.at;
      reason = v.policyName;
    }
  }
  strikes = Math.min(3, strikes);
  if (strikes >= 3) return { status: "suspended", strikes, reason, newWarnings };
  let holdUntil = rec.holdUntil;
  let acknowledged = rec.strikeAcknowledged ?? true;
  if (strikes > rec.strikes && lastStrikeAt) {
    holdUntil = addHours(lastStrikeAt, strikes === 1 ? 72 : 168);
    acknowledged = false;
  }
  if (holdUntil && (holdUntil > now || !acknowledged)) return { status: "on_hold", strikes, holdUntil, reason, newWarnings, acknowledged };
  const standard = a.filter((v) => v.enforcement !== "none").length;
  return { status: strikes > 0 || strikeV.length > 0 || standard >= 10 ? "warning" : "good_standing", strikes, holdUntil, reason, newWarnings, acknowledged };
}

const POLICY_NAME = (rec: AccountPolicyRecord, id: string) => rec.violations.find((v) => v.policyId === id)?.policyName ?? id;

function applyEvaluation(draft: SimState, rec: AccountPolicyRecord, ev: Evaluation, ctx: Ctx) {
  const before = rec.status;
  const strikesBefore = rec.strikes;
  rec.status = ev.status;
  rec.strikes = ev.strikes;
  rec.holdUntil = ev.holdUntil;
  if (ev.acknowledged !== undefined) rec.strikeAcknowledged = ev.acknowledged;
  rec.reason = ev.reason ?? rec.reason;
  rec.updatedAt = draft.now;
  const fresh = rec.violations.filter((v) => v.warning && !rec.warnedPolicies.includes(v.policyId)).map((v) => v.policyId);
  for (const w of [...new Set([...ev.newWarnings, ...fresh])]) {
    rec.warnedPolicies.push(w);
    ctx.notify({
      platform: "google",
      accountId: rec.accountId,
      severity: "warning",
      title: `Warning: ${POLICY_NAME(rec, w)} policy violation`,
      body: `We found ads in your account that violate the ${POLICY_NAME(rec, w)} policy. This is a warning: if we find violations of this policy again within 90 days, your account will receive a strike and be put on hold.`,
      ref: { kind: "account", id: rec.accountId },
    });
  }
  const acct = draft.accounts[rec.accountId];
  if ((ev.status === "restricted" || ev.status === "suspended") && before !== ev.status) {
    if (acct && acct.status !== "closed") {
      acct.status = "disabled";
      rec.disabledByPolicy = true;
    }
    ctx.notify(
      rec.platform === "meta"
        ? {
            platform: "meta",
            accountId: rec.accountId,
            severity: "error",
            title: "Your ad account has been restricted from advertising",
            body: `Your ad account doesn't follow our Advertising Standards${ev.reason ? ` (${ev.reason})` : ""}, so it can no longer run ads. If you think this is a mistake, you can request a review in Account Quality.`,
            ref: { kind: "account", id: rec.accountId },
          }
        : {
            platform: "google",
            accountId: rec.accountId,
            severity: "error",
            title: "Your Google Ads account has been suspended",
            body: `Your account has been suspended${ev.reason ? ` due to a violation of the ${ev.reason} policy` : ""}. Ads in this account can't run. If you believe this is a mistake, you can submit an appeal.`,
            ref: { kind: "account", id: rec.accountId },
          },
    );
    return;
  }
  if (rec.platform === "google" && ev.strikes > strikesBefore && ev.status === "on_hold") {
    ctx.notify({
      platform: "google",
      accountId: rec.accountId,
      severity: "error",
      title: `Strike ${ev.strikes}: your account is on hold`,
      body: `Your account received strike ${ev.strikes} for violating the ${ev.reason} policy. Your ads can't run for at least ${ev.strikes === 1 ? "3" : "7"} days. To lift the hold, fix or remove the violating ads and acknowledge the strike, or appeal if you think it's a mistake. A third strike for this policy will suspend your account.`,
      ref: { kind: "account", id: rec.accountId },
    });
    return;
  }
  if (rec.platform === "meta" && before !== ev.status && (ev.status === "warning" || ev.status === "at_risk")) {
    ctx.notify({
      platform: "meta",
      accountId: rec.accountId,
      severity: "warning",
      title: ev.status === "at_risk" ? "Your ad account is at risk of being restricted" : "Some of your ads were rejected",
      body:
        ev.status === "at_risk"
          ? "Several ads in your account were rejected for not following our Advertising Standards. If more ads are rejected, your ad account may be restricted from advertising. Review the issues in Account Quality."
          : "Ads in your account were rejected for not following our Advertising Standards. Repeated violations can lead to restrictions on your ad account.",
      ref: { kind: "account", id: rec.accountId },
    });
  }
}

/**
 * Record a finished review in the account's policy ledger and escalate enforcement if needed.
 * Call it when the review completes (or immediately at publish time if you don't model the delay).
 * Only rejections count as violations. False positives count too, until overturned by an appeal.
 */
export function recordReviewOutcome(
  draft: SimState,
  p: { accountId: string; outcome: ReviewOutcome; ref?: { kind: string; id: string } },
  ctx: Ctx,
): { recorded: boolean; status: AccountEnforcementStatus } {
  const rec = ensureRecord(draft, p.accountId, p.outcome.platform);
  if (p.outcome.decision === "rejected" && !rec.violations.some((v) => v.reviewId === p.outcome.reviewId)) {
    const worst = p.outcome.findings
      .filter((f) => f.severity === "disapproved")
      .sort((a, b) => RANK[b.enforcement]! - RANK[a.enforcement]!)[0];
    if (worst) {
      const v: PolicyViolationRecord = {
        reviewId: p.outcome.reviewId,
        platform: p.outcome.platform,
        policyId: worst.policyId,
        policyName: worst.policyName,
        at: draft.now,
        enforcement: worst.enforcement === "none" ? "standard" : worst.enforcement,
        falsePositive: p.outcome.falsePositive,
        overturned: false,
        ref: p.ref,
      };
      if (rec.platform === "google" && v.enforcement === "strike" && !rec.warnedPolicies.includes(v.policyId)) v.warning = true;
      rec.violations.push(v);
      pruneViolations(rec, draft.now);
      applyEvaluation(draft, rec, evaluate(rec, draft.now), ctx);
      return { recorded: true, status: rec.status };
    }
  }
  return { recorded: false, status: rec.status };
}

function pruneViolations(rec: AccountPolicyRecord, now: ISODateTime) {
  rec.violations = rec.violations.filter((v) => hoursBetween(v.at, now) < KEEP_DAYS * 24).slice(-200);
}

/**
 * Queue a "Request review" / appeal for a rejected or limited ad. The result is pre-rolled
 * deterministically with ctx.rng and revealed by the chaos tick at `resolveAt`; poll
 * takeResolvedAppeals() from your platform tick to apply it to the ad.
 * Returns the record, or a platform-shaped error message when the appeal isn't allowed.
 */
export function submitAppeal(
  draft: SimState,
  p: { accountId: string; outcome: ReviewOutcome; ref?: { kind: string; id: string }; backlogMultiplier?: number },
  ctx: Ctx,
): { ok: true; appeal: AppealRecord } | { ok: false; message: string; code: string } {
  const ledger = ensureLedger(draft);
  const prior = ledger.appeals.filter((a) => a.reviewId === p.outcome.reviewId);
  if (prior.some((a) => a.status === "pending"))
    return { ok: false, code: "appeal_pending", message: p.outcome.platform === "meta" ? "This ad is already being reviewed again. We'll let you know when we've made a decision." : "An appeal for this ad is already in progress." };
  const opts: RequestReviewOptions = { now: draft.now, alreadyRequested: prior.length > 0, backlogMultiplier: p.backlogMultiplier };
  const resolution = requestReview(p.outcome, ctx.rng, opts);
  if (resolution.resolvesInHours === 0) return { ok: false, code: "appeal_not_allowed", message: resolution.message };
  const appeal: AppealRecord = {
    id: `apl_${ctx.nextId("policy_appeal")}`,
    platform: p.outcome.platform,
    accountId: p.accountId,
    reviewId: p.outcome.reviewId,
    ref: p.ref,
    submittedAt: draft.now,
    resolveAt: resolution.resolveAt ?? addHours(draft.now, resolution.resolvesInHours),
    status: "pending",
    resolution,
    consumed: false,
  };
  ledger.appeals.push(appeal);
  if (ledger.appeals.length > MAX_APPEALS) {
    const drop = ledger.appeals.findIndex((a) => a.consumed);
    ledger.appeals.splice(drop >= 0 ? drop : 0, 1);
  }
  return { ok: true, appeal };
}

/** Appeals for `platform` that resolved but haven't been applied yet. Marks them consumed. */
export function takeResolvedAppeals(draft: SimState, platform: Platform): AppealRecord[] {
  const ledger = draft.chaos?.policy;
  if (!ledger) return [];
  const out = ledger.appeals.filter((a) => a.platform === platform && a.status === "resolved" && !a.consumed);
  for (const a of out) a.consumed = true;
  return out;
}

/** Pending/resolved appeals (read-only). */
export function listAppeals(state: SimState, filter: { accountId?: string; platform?: Platform } = {}): AppealRecord[] {
  return (state.chaos?.policy?.appeals ?? []).filter((a) => (!filter.accountId || a.accountId === filter.accountId) && (!filter.platform || a.platform === filter.platform));
}

/** Request review of a restricted (Meta) or suspended / on-hold (Google) account. */
export function requestAccountReview(draft: SimState, accountId: string, ctx: Ctx): { ok: true; resolveAt: ISODateTime } | { ok: false; code: string; message: string } {
  const rec = draft.chaos?.policy?.accounts[accountId];
  const meta = rec?.platform === "meta";
  if (!rec || (rec.status !== "restricted" && rec.status !== "suspended" && rec.status !== "on_hold"))
    return { ok: false, code: "not_restricted", message: "This account doesn't have any restrictions to review." };
  if (rec.review?.status === "pending") return { ok: false, code: "review_pending", message: meta ? "Your request is being reviewed. We'll notify you when we've made a decision." : "Your appeal is in progress." };
  if (rec.reviewsDenied >= (meta ? 1 : 3))
    return { ok: false, code: "review_final", message: meta ? "We already reviewed your ad account and this decision can't be changed." : "You've reached the maximum number of appeals for this account." };
  const a = active(rec, draft.now);
  const fpShare = a.length ? a.filter((v) => v.falsePositive).length / a.length : 1;
  const egregiousGenuine = a.some((v) => v.enforcement === "egregious" && !v.falsePositive);
  const p = egregiousGenuine ? 0.05 : fpShare >= 0.5 ? 0.85 : 0.2 + 0.4 * fpShare;
  const willReinstate = ctx.rng.chance(p);
  const hours = Math.round((meta ? 24 : 48) * ctx.rng.lognormal(0.5));
  const resolveAt = addHours(draft.now, Math.max(6, Math.min(meta ? 96 : 120, hours)));
  rec.review = { requestedAt: draft.now, resolveAt, willReinstate, status: "pending" };
  return { ok: true, resolveAt };
}

/** Chaos-tick hook: resolve due appeals and account reviews, lift expired holds. */
export function policyTick(draft: SimState, ctx: Ctx) {
  const ledger = draft.chaos?.policy;
  if (!ledger) return;
  const now = draft.now;
  for (const ap of ledger.appeals) {
    if (ap.status !== "pending" || ap.resolveAt > now) continue;
    ap.status = "resolved";
    const rec = ledger.accounts[ap.accountId];
    const res = ap.resolution;
    if (res.overturned && rec) {
      for (const v of rec.violations) if (v.reviewId === ap.reviewId) v.overturned = true;
      applyEvaluation(draft, rec, evaluate(rec, now), ctx);
    }
    ctx.notify({
      platform: ap.platform,
      accountId: ap.accountId,
      severity: res.overturned ? "success" : "warning",
      title: ap.platform === "meta" ? (res.overturned ? "Your ad was approved after review" : "Your ad is still rejected") : res.overturned ? "Appeal approved" : "Appeal not approved",
      body: res.message,
      ref: ap.ref,
    });
  }
  for (const rec of Object.values(ledger.accounts)) {
    const rv = rec.review;
    if (rv?.status === "pending" && rv.resolveAt <= now) {
      if (rv.willReinstate) {
        rv.status = "reinstated";
        for (const v of active(rec, now)) v.overturned = true;
        rec.status = "good_standing";
        rec.strikes = 0;
        rec.holdUntil = undefined;
        rec.reason = undefined;
        const acct = draft.accounts[rec.accountId];
        if (acct && rec.disabledByPolicy && acct.status === "disabled") acct.status = acct.balance > 0 ? "active" : "unsettled";
        rec.disabledByPolicy = false;
        ctx.notify({
          platform: rec.platform,
          accountId: rec.accountId,
          severity: "success",
          title: rec.platform === "meta" ? "Your ad account has been restored" : "Your account has been reinstated",
          body: rec.platform === "meta" ? "We reviewed your ad account and restored your ability to advertise. Thanks for your patience." : "After reviewing your appeal, we've reinstated your account. Your eligible ads can run again.",
          ref: { kind: "account", id: rec.accountId },
        });
      } else {
        rv.status = "upheld";
        rec.reviewsDenied++;
        ctx.notify({
          platform: rec.platform,
          accountId: rec.accountId,
          severity: "error",
          title: rec.platform === "meta" ? "Your ad account will stay restricted" : "Appeal not approved",
          body:
            rec.platform === "meta"
              ? "We reviewed your ad account and found that it still doesn't follow our Advertising Standards. This decision is final."
              : "After reviewing your appeal, we've determined that your account will remain suspended.",
          ref: { kind: "account", id: rec.accountId },
        });
      }
      rec.updatedAt = now;
    }
    if (rec.status === "on_hold" && rec.holdUntil && rec.holdUntil <= now && rec.strikeAcknowledged) releaseHold(rec, now, ctx);
  }
}

function releaseHold(rec: AccountPolicyRecord, now: ISODateTime, ctx: Ctx) {
  const ev = evaluate({ ...rec, status: "warning" }, now);
  rec.status = ev.status === "on_hold" ? "warning" : ev.status;
  rec.updatedAt = now;
  ctx.notify({
    platform: "google",
    accountId: rec.accountId,
    severity: "info",
    title: "Your account hold has ended",
    body: `The hold on your account has ended and your eligible ads can run again. Strikes expire 90 days after they're issued.`,
    ref: { kind: "account", id: rec.accountId },
  });
}

/** Google: acknowledge a strike (after fixing violations). The hold lifts once the 3/7-day minimum has passed. */
export function acknowledgeStrike(draft: SimState, accountId: string, ctx: Ctx): { ok: true; holdUntil?: ISODateTime } | { ok: false; code: string; message: string } {
  const rec = draft.chaos?.policy?.accounts[accountId];
  if (!rec || rec.platform !== "google" || rec.status !== "on_hold") return { ok: false, code: "no_strike", message: "This account doesn't have a strike to acknowledge." };
  rec.strikeAcknowledged = true;
  rec.updatedAt = draft.now;
  if (rec.holdUntil && rec.holdUntil <= draft.now) releaseHold(rec, draft.now, ctx);
  return { ok: true, holdUntil: rec.holdUntil };
}
