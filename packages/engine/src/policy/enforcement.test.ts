import { test } from "node:test";
import assert from "node:assert/strict";
import { createRng, hash } from "../core/rng.ts";
import { addHours } from "../core/time.ts";
import { createWorkspace, apply, advance, query } from "../core/engine.ts";
import type { Ctx, SimState } from "../core/types.ts";
import {
  accountPolicyHistory,
  acknowledgeStrike,
  policyDeliveryBlocked,
  policyTick,
  recordReviewOutcome,
  requestAccountReview,
  reviewAd,
  submitAppeal,
  takeResolvedAppeals,
  type AdReviewInput,
  type ReviewOutcome,
} from "./index.ts";

function world(): SimState {
  const s = createWorkspace({ seed: 42 });
  s.brands["b1"] = { id: "b1", name: "Northloop", source: "fictional", vertical: "dtc_apparel", description: "", website: "https://northloop.example", aov: 80 };
  for (const [id, platform] of [["act_1", "meta"], ["123-456-7890", "google"]] as const) {
    s.accounts[id] = { id, platform, name: id, currency: "USD", timezone: "America/Chicago", brandId: "b1", status: "active", balance: 1000, amountSpent: 0, spendCap: null, createdAt: s.now };
  }
  return s;
}

function ctxFor(s: SimState, key: string | number = 1): Ctx {
  return {
    now: s.now,
    rng: createRng(hash(s.seed, key)),
    actor: "system",
    nextId(k) {
      s.counters[k] = (s.counters[k] ?? 0) + 1;
      return s.counters[k]!;
    },
    notify(n) {
      s.notifications.unshift({ ...n, id: `ntf_${this.nextId("notification")}`, at: s.now, read: false });
    },
    ref() {},
  };
}

const rejected = (platform: "meta" | "google", text: string, seed: number): ReviewOutcome => {
  const input: AdReviewInput = platform === "meta" ? { platform, primaryTexts: [text] } : { platform, headlines: [text] };
  const o = reviewAd(input, createRng(seed), { noFalsePositives: true });
  assert.equal(o.decision, "rejected", text);
  return o;
};

const hoursLater = (s: SimState, h: number) => {
  s.now = addHours(s.now, h);
};

test("Meta: repeated rejections escalate warning -> at risk -> restricted, and block delivery", () => {
  const s = world();
  const ctx = ctxFor(s);
  const statuses: string[] = [];
  for (let i = 0; i < 6; i++) {
    statuses.push(recordReviewOutcome(s, { accountId: "act_1", outcome: rejected("meta", "Are you in debt?", i), ref: { kind: "ad", id: `ad${i}` } }, ctx).status);
    hoursLater(s, 1);
  }
  assert.deepEqual(statuses, ["good_standing", "warning", "warning", "at_risk", "at_risk", "restricted"]);
  assert.equal(s.accounts["act_1"]!.status, "disabled");
  assert.equal(policyDeliveryBlocked(s, "act_1")?.status, "restricted");
  assert.ok(s.notifications.some((n) => n.title === "Your ad account has been restricted from advertising"));
  assert.ok(s.notifications.some((n) => n.title === "Your ad account is at risk of being restricted"));
  assert.equal(accountPolicyHistory(s, "act_1").priorViolations, 6);
  // Recording the same review twice doesn't double count.
  const o = rejected("meta", "Are you bankrupt?", 99);
  recordReviewOutcome(s, { accountId: "act_1", outcome: o }, ctx);
  recordReviewOutcome(s, { accountId: "act_1", outcome: o }, ctx);
  assert.equal(accountPolicyHistory(s, "act_1").priorViolations, 7);
});

test("Meta: an egregious violation restricts immediately; account review resolves deterministically", () => {
  const s = world();
  const ctx = ctxFor(s);
  recordReviewOutcome(s, { accountId: "act_1", outcome: rejected("meta", "Congrats, you've won! Claim your prize now.", 1) }, ctx);
  assert.equal(policyDeliveryBlocked(s, "act_1")?.status, "restricted");
  const r = requestAccountReview(s, "act_1", ctx);
  assert.ok(r.ok);
  assert.equal(requestAccountReview(s, "act_1", ctx).ok, false, "only one pending review");
  const rec = s.chaos.policy!.accounts["act_1"]!;
  const willReinstate = rec.review!.willReinstate;
  s.now = r.ok ? r.resolveAt : s.now;
  policyTick(s, ctx);
  if (willReinstate) {
    assert.equal(rec.status, "good_standing");
    assert.equal(s.accounts["act_1"]!.status, "active");
  } else {
    assert.equal(rec.status, "restricted");
    assert.equal(rec.review!.status, "upheld");
    const again = requestAccountReview(s, "act_1", ctx);
    assert.equal(again.ok, false);
    assert.equal(!again.ok && again.code, "review_final");
  }
});

test("Google: per-policy warning, then strikes with 3/7-day holds that need acknowledgement, then suspension", () => {
  const s = world();
  const ctx = ctxFor(s);
  const acct = "123-456-7890";
  const rec = () => s.chaos.policy!.accounts[acct]!;
  recordReviewOutcome(s, { accountId: acct, outcome: rejected("google", "Buy Ammo In Bulk", 1) }, ctx);
  assert.equal(rec().status, "warning");
  assert.equal(rec().strikes, 0);
  assert.ok(s.notifications[0]!.title.startsWith("Warning: Dangerous products or services"));
  // A different strike policy gets its own warning, not a strike.
  recordReviewOutcome(s, { accountId: acct, outcome: rejected("google", "Fake IDs Shipped Fast", 2) }, ctx);
  assert.equal(rec().strikes, 0);

  hoursLater(s, 24);
  recordReviewOutcome(s, { accountId: acct, outcome: rejected("google", "Buy Ammo Online", 3) }, ctx);
  assert.equal(rec().status, "on_hold");
  assert.equal(rec().strikes, 1);
  assert.equal(rec().holdUntil, addHours(s.now, 72));
  assert.match(s.notifications[0]!.title, /Strike 1/);
  assert.equal(policyDeliveryBlocked(s, acct)?.status, "on_hold");

  hoursLater(s, 80);
  policyTick(s, ctx);
  assert.equal(rec().status, "on_hold", "still on hold until acknowledged");
  assert.ok(acknowledgeStrike(s, acct, ctx).ok);
  assert.equal(rec().status, "warning");
  assert.equal(policyDeliveryBlocked(s, acct), null);

  recordReviewOutcome(s, { accountId: acct, outcome: rejected("google", "Bulk Ammo Deals", 4) }, ctx);
  assert.equal(rec().strikes, 2);
  assert.equal(rec().holdUntil, addHours(s.now, 168));
  // Acknowledge early: the hold still lasts the 7-day minimum.
  acknowledgeStrike(s, acct, ctx);
  assert.equal(rec().status, "on_hold");
  hoursLater(s, 169);
  policyTick(s, ctx);
  assert.equal(rec().status, "warning");

  recordReviewOutcome(s, { accountId: acct, outcome: rejected("google", "Ammo Sale Today", 5) }, ctx);
  assert.equal(rec().status, "suspended");
  assert.equal(s.accounts[acct]!.status, "disabled");
  assert.equal(s.notifications[0]!.title, "Your Google Ads account has been suspended");
});

test("Google: egregious policies suspend on detection", () => {
  const s = world();
  const ctx = ctxFor(s);
  recordReviewOutcome(s, { accountId: "123-456-7890", outcome: rejected("google", "Replica Rolex Watches", 1) }, ctx);
  assert.equal(s.chaos.policy!.accounts["123-456-7890"]!.status, "suspended");
  assert.match(s.chaos.policy!.accounts["123-456-7890"]!.reason!, /Counterfeit/);
});

test("ad appeals: queued, resolved by the tick with a notification, consumed once; violations overturned", () => {
  const s = world();
  const ctx = ctxFor(s);
  // Find a false-positive rejection (the reviewer's mistake) so the appeal is very likely to win.
  let fp: ReviewOutcome | null = null;
  for (let i = 0; i < 5000 && !fp; i++) {
    const o = reviewAd({ platform: "meta", primaryTexts: ["Shop the spring collection."] }, createRng(i));
    if (o.falsePositive) fp = o;
  }
  assert.ok(fp);
  recordReviewOutcome(s, { accountId: "act_1", outcome: fp, ref: { kind: "ad", id: "ad1" } }, ctx);
  assert.equal(accountPolicyHistory(s, "act_1").priorViolations, 1);
  const sub = submitAppeal(s, { accountId: "act_1", outcome: fp, ref: { kind: "ad", id: "ad1" } }, ctx);
  assert.ok(sub.ok);
  const dup = submitAppeal(s, { accountId: "act_1", outcome: fp }, ctx);
  assert.equal(!dup.ok && dup.code, "appeal_pending");
  assert.deepEqual(takeResolvedAppeals(s, "meta"), []);
  s.now = sub.ok ? sub.appeal.resolveAt : s.now;
  policyTick(s, ctx);
  const done = takeResolvedAppeals(s, "meta");
  assert.equal(done.length, 1);
  assert.deepEqual(takeResolvedAppeals(s, "meta"), []);
  const res = done[0]!.resolution;
  assert.equal(s.notifications[0]!.title, res.overturned ? "Your ad was approved after review" : "Your ad is still rejected");
  assert.deepEqual(s.notifications[0]!.ref, { kind: "ad", id: "ad1" });
  if (res.overturned) assert.equal(accountPolicyHistory(s, "act_1").priorViolations, 0);
  // Meta allows one review request per rejected version.
  const again = submitAppeal(s, { accountId: "act_1", outcome: fp }, ctx);
  assert.equal(again.ok, false);
  // Google editorial disapprovals can't be appealed.
  const ed = rejected("google", "FREE SHIPPING", 1);
  const g = submitAppeal(s, { accountId: "123-456-7890", outcome: ed }, ctx);
  assert.equal(!g.ok && g.code, "appeal_not_allowed");
});

test("engine integration: policy commands/queries and the chaos tick resolve account reviews", () => {
  let s = world();
  s.settings.chaosLevel = 0;
  const ctx = ctxFor(s);
  recordReviewOutcome(s, { accountId: "act_1", outcome: rejected("meta", "Congrats, you've won! Claim your prize now.", 3) }, ctx);
  const q = query<{ status: string; canRequestReview: boolean; violations: Array<Record<string, unknown>> }>(s, "policy.account", { accountId: "act_1" });
  assert.equal(q.status, "restricted");
  assert.equal(q.canRequestReview, true);
  assert.ok(!("falsePositive" in q.violations[0]!), "false positive flag stays hidden");
  assert.equal(apply(s, { type: "policy.account.requestReview", payload: { accountId: "nope" } }).ok, false);
  const r = apply<{ resolveAt: string }>(s, { type: "policy.account.requestReview", payload: { accountId: "act_1" } });
  assert.ok(r.ok, JSON.stringify(r.error));
  s = advance(r.state, 130);
  const after = query<{ review: { status: string } }>(s, "policy.account", { accountId: "act_1" });
  assert.notEqual(after.review.status, "pending");
  assert.equal(apply(s, { type: "policy.account.acknowledgeStrike", payload: { accountId: "act_1" } }).ok, false);
  const cat = query<unknown[]>(s, "policy.catalog", { platform: "google" });
  assert.ok(cat.length > 20);
  const prev = query<ReviewOutcome>(s, "policy.preview", { ad: { platform: "google", headlines: ["FREE STUFF!!"] } });
  assert.equal(prev.decision, "rejected");
  assert.deepEqual(prev, query(s, "policy.preview", { ad: { platform: "google", headlines: ["FREE STUFF!!"] } }));
  assert.deepEqual(query(s, "policy.appeals", { accountId: "act_1" }), []);
});
