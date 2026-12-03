// OWNER: google-delivery. A simulated "Destination not working" reviewer mistake is an AdsBot crawl hiccup: with
// chaos Off a fictional brand's working landing page gets approved; at higher chaos levels the hiccup can happen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance } from "../../core/engine.ts";
import { createRng } from "../../core/rng.ts";
import { reviewAd } from "../../policy/index.ts";
import { policyFromOutcome } from "../commands/shared.ts";
import { addSearchCampaign, workspaceWithGoogle } from "./fixtures.ts";

function crawlHiccupOutcome(url: string) {
  for (let i = 0; i < 500; i++) {
    const o = reviewAd({ platform: "google", headlines: ["Recycled Rain Jackets"], descriptions: ["Free returns on every order."], landingPage: { finalUrl: url }, subjectId: `ad${i}` }, createRng(i), { falsePositiveRate: 1 });
    if (o.falsePositive && o.findings.some((f) => f.policyId === "google.destination.not_working")) return o;
  }
  throw new Error("no crawl hiccup outcome");
}

for (const chaosLevel of [0, 2] as const) {
  test(`"Destination not working" reviewer mistake on a working page at chaos ${chaosLevel}`, () => {
    const { state, customerId } = workspaceWithGoogle({ seed: 61 });
    state.settings.chaosLevel = chaosLevel;
    const r = addSearchCampaign(state, customerId, { budget: 40, bidding: "MAXIMIZE_CLICKS" });
    const ad = state.google.ads[r.adId]!;
    const outcome = crawlHiccupOutcome(ad.finalUrls[0]!);
    assert.equal(outcome.decision, "rejected");
    ad.policy = policyFromOutcome(outcome, state.now);
    const s = advance(state, 30);
    const p = s.google.ads[r.adId]!.policy;
    assert.equal(p.reviewStatus, "REVIEWED");
    if (chaosLevel === 0) {
      assert.equal(p.approvalStatus, "APPROVED");
      assert.equal(p.review?.falsePositive, false);
      assert.ok(!p.topics.some((t) => t.type === "PROHIBITED"));
      assert.ok(s.stats.some((x) => x.platform === "google" && (x.metrics.impressions ?? 0) > 0), "the campaign delivers");
    } else {
      assert.equal(p.approvalStatus, "DISAPPROVED");
    }
  });
}
