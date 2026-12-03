// Run: node --test apps/web/src/lib/meta/manage/review.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace, type SimState } from "@paperbid/engine";
import { reviewCoachingFor } from "./review.ts";

/** A published-looking ad with clean creative, so any rejection of it is a review mistake. */
function setup(coaching: boolean): { s: SimState; adId: string } {
  let s = createWorkspace({ seed: 7 });
  const run = (type: string, payload: unknown) => {
    const r = apply<Record<string, unknown>>(s, { type, payload, actor: "user" });
    assert.ok(r.ok, `${type}: ${r.error?.message}`);
    s = r.state;
    return r.data!;
  };
  const brand = run("brand.addFictional", { templateId: "northloop" });
  const acct = run("account.create", { platform: "meta", name: "Northloop US", brandId: brand.id });
  s = advance(s, 1);
  const r = run("meta.campaign.createWithChildren", {
    accountId: acct.id,
    asDraft: true,
    campaign: { name: "Traffic", objective: "OUTCOME_TRAFFIC", buyingType: "AUCTION", specialAdCategories: [], status: "ACTIVE" },
    adSet: { name: "Ad set", budget: { type: "DAILY", amount: 20 } },
    ad: { name: "Ad" },
  }) as { adId: string };
  s = structuredClone(s);
  s.settings.coaching = coaching;
  const ad = s.meta.ads[r.adId]!;
  ad.creative.primaryTexts = ["Warm jackets for cold mornings."];
  ad.creative.headlines = ["Shop outerwear"];
  const reasons = [{ policy: "meta.personal_attributes", title: "Personal attributes", message: "Ads must not assert or imply personal attributes." }];
  ad.review = { status: "REJECTED", submittedAt: s.now, completesAt: s.now, decision: { status: "REJECTED", reasons }, reviewedAt: s.now, reasons, appeal: null, reviewCount: 1 };
  return { s, adId: r.adId };
}

test("a mistaken Meta rejection shows the engine's coachingHint as a Paperbid tip when coaching is on", () => {
  const { s, adId } = setup(true);
  const c = reviewCoachingFor(s, adId);
  assert.ok(c, "expected a coaching hint");
  assert.match(c.hint, /review mistake/i);
  assert.match(c.hint, /Request review/);
  assert.doesNotMatch(c.hint, /^Coaching:/);
  assert.equal(c.id, `review-mistake:${adId}:1`);
});

test("no review coaching with coaching off, after an appeal, or for an approved ad", () => {
  assert.equal(reviewCoachingFor(setup(false).s, setup(false).adId), null);
  const appealed = setup(true);
  appealed.s.meta.ads[appealed.adId]!.review.appeal = { status: "in_review", requestedAt: appealed.s.now, completesAt: null, decision: null };
  assert.equal(reviewCoachingFor(appealed.s, appealed.adId), null);
  const approved = setup(true);
  approved.s.meta.ads[approved.adId]!.review.status = "APPROVED";
  assert.equal(reviewCoachingFor(approved.s, approved.adId), null);
  assert.equal(reviewCoachingFor(approved.s, "missing"), null);
});
