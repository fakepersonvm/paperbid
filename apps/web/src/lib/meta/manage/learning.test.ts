// OWNER: meta ui-manage. Learning limited guidance in the Delivery hover card and Opportunity score.
// Run: node --test apps/web/src/lib/meta/manage/learning.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { meta } from "@paperbid/engine";
import { COMBINE_AD_SETS_REASONS, learningLimitedGuidance, recommendationReviewLink } from "./learning.ts";

const ids = { accountId: "act_42", campaignId: "c_1" };

test("Learning limited: high auction overlap shows Meta's reason copy and links to combine ad sets", () => {
  const g = learningLimitedGuidance("high_auction_overlap", ids);
  assert.equal(g.label, "High auction overlap");
  assert.equal(g.body, meta.metaSpec.LEARNING_LIMITED_REASONS.high_auction_overlap.body);
  assert.match(g.body, /combining similar ad sets or campaigns/);
  assert.deepEqual(g.links.map((l) => l.label), ["Review ad sets in this campaign", "See recommendations"]);
  assert.match(g.links[0]!.href, /^\/meta\/adsmanager\/manage\/adsets\?/);
  assert.match(g.links[0]!.href, /selected_campaign_ids=c_1/);
  assert.match(g.links[1]!.href, /^\/meta\/adsmanager\/opportunities\?/);
  assert.deepEqual([...COMBINE_AD_SETS_REASONS].sort(), ["high_auction_overlap", "many_ad_sets"]);
  // Reasons with a one-click fix (budget, audience, bid) get no extra links.
  for (const r of ["low_budget", "small_audience", "low_bid", "low_event_volume"] as const) assert.deepEqual(learningLimitedGuidance(r, ids).links, [], r);
  // Every reason the engine can give has copy, and none uses em dashes.
  for (const [k, v] of Object.entries(meta.metaSpec.LEARNING_LIMITED_REASONS)) assert.doesNotMatch(`${v.label} ${v.body}`, /—/, k);
});

test("Opportunity score: combine-style recommendations without Apply link to the campaign's ad sets", () => {
  const campaignOf = (id: string) => (id === "as_1" ? "c_9" : null);
  const fix = recommendationReviewLink({ type: "FIX_LEARNING_LIMITED", level: "adset", entityId: "as_1", apply: null }, "act_42", campaignOf);
  assert.equal(fix?.label, "Review ad sets");
  assert.match(fix!.href, /selected_campaign_ids=c_9/);
  const cons = recommendationReviewLink({ type: "CONSOLIDATE_AD_SETS", level: "campaign", entityId: "c_3", apply: null }, "act_42", campaignOf);
  assert.match(cons!.href, /selected_campaign_ids=c_3/);
  assert.equal(recommendationReviewLink({ type: "FIX_LEARNING_LIMITED", level: "adset", entityId: "as_1", apply: { command: "x", payload: {} } }, "act_42", campaignOf), null);
  assert.equal(recommendationReviewLink({ type: "ADD_REELS_ASSETS", level: "ad", entityId: "ad_1", apply: null }, "act_42", campaignOf), null);
});
