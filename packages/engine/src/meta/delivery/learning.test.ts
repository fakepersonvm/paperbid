import { test } from "node:test";
import assert from "node:assert/strict";
import { kitAccount, kitAdvance, kitDataset, kitTree } from "./testkit.ts";
import { HIGH_AUCTION_OVERLAP, limitedReason, type LimitedContext } from "./learning.ts";
import { pairOverlap } from "./daily.ts";
import type { AdSetProfile } from "./profile.ts";

function salesKit(opts: Parameters<typeof kitTree>[1] = {}) {
  const k = kitAccount();
  kitDataset(k);
  return { ...k, ...kitTree(k, opts) };
}

const profile = (over: Partial<AdSetProfile> & { estimate?: number }): AdSetProfile =>
  ({
    trackingOk: true,
    resultsPerMille: 0.3,
    expectedCpr: 60,
    pool: 200_000_000,
    audience: { estimate: over.estimate ?? 200_000_000 },
    ...over,
  }) as unknown as AdSetProfile;

const ctx = (over: Partial<LimitedContext>, p: Partial<AdSetProfile> & { estimate?: number } = {}): LimitedContext => ({ profile: profile(p), dailyBudget: 20, bidFraction: 1, overlappingAdSets: 1, ...over });

test("limitedReason picks the most binding limit", () => {
  assert.equal(limitedReason(ctx({ dailyBudget: 20 })), "low_budget");
  assert.equal(limitedReason(ctx({ dailyBudget: 2000 }, { pool: 50_000, estimate: 50_000 })), "small_audience");
  // Budget and audience both bind: the tighter one wins.
  assert.equal(limitedReason(ctx({ dailyBudget: 5 }, { pool: 150_000, estimate: 150_000 })), "low_budget");
  assert.equal(limitedReason(ctx({ dailyBudget: 2000, bidFraction: 0.2 })), "low_bid");
  assert.equal(limitedReason(ctx({ dailyBudget: 2000, overlappingAdSets: 6 })), "many_ad_sets");
  // Two or three ad sets entering most of the same auctions (same locations, event and broad targeting).
  assert.equal(limitedReason(ctx({ dailyBudget: 2000, overlappingAdSets: 3, auctionOverlap: 0.84 })), "high_auction_overlap");
  assert.equal(limitedReason(ctx({ dailyBudget: 2000, overlappingAdSets: 3, auctionOverlap: 0.2 })), "low_event_volume", "different events / targeting don't overlap much");
  // Untracked or vanishing optimization event: infrequent event, never "small audience" on a broad audience.
  assert.equal(limitedReason(ctx({ dailyBudget: 20 }, { trackingOk: false, resultsPerMille: 1e-6, expectedCpr: 1e7 })), "low_event_volume");
  assert.equal(limitedReason(ctx({ dailyBudget: 2000 })), "low_event_volume");
});

test("US Advantage+ audience at $20/day is Learning limited for low budget", () => {
  const k = salesKit({ advantageAudience: true, budget: { type: "DAILY", amount: 20 } });
  const s = kitAdvance(k.state, 24 * 8);
  const set = s.meta.adSets[k.adSets[0]!.id]!;
  assert.equal(set.learning.phase, "learning_limited");
  assert.equal(set.learning.limitedReason, "low_budget");
  assert.ok(set.issues.some((i) => i.code === "LEARNING_LIMITED" && /Increase budget/.test(i.fix?.label ?? "")));
});

test("a 50k-person custom audience is Learning limited for small audience", () => {
  const k = salesKit({ advantageAudience: false, budget: { type: "DAILY", amount: 600 } });
  const now = k.state.now;
  const caId = "23800000000000077";
  k.state.meta.customAudiences[caId] = {
    id: caId, accountId: k.accountId, name: "Customer list 50k", description: "", type: "custom", source: "CUSTOMER_LIST",
    rule: null, lookalike: null, status: "ready", populateCompletesAt: now, size: { lower: 45_000, upper: 55_000 }, matchRate: 0.6,
    createdAt: now, updatedAt: now, termsAcceptedAt: now, lastUsedAt: null,
  } as never;
  const set0 = k.state.meta.adSets[k.adSets[0]!.id]!;
  set0.audience = { ...set0.audience, advantageAudience: false, customAudienceIds: [caId], advantageCustomAudience: false };
  const s = kitAdvance(k.state, 24 * 8);
  const set = s.meta.adSets[set0.id]!;
  assert.equal(set.learning.phase, "learning_limited", JSON.stringify(set.learning));
  assert.equal(set.learning.limitedReason, "small_audience");
});

test("auction overlap between ad sets: same event and broad targeting overlap most", () => {
  const k = salesKit({ advantageAudience: true, budget: { type: "DAILY", amount: 20 } });
  const a = k.state.meta.adSets[k.adSets[0]!.id]!;
  const twin = structuredClone(a);
  twin.id = "twin";
  const traffic = { ...structuredClone(a), id: "traffic", performanceGoal: "LINK_CLICKS" as typeof a.performanceGoal, conversionEvent: null };
  const narrow = structuredClone(a);
  narrow.id = "narrow";
  narrow.audience = { ...narrow.audience, advantageAudience: false, detailedTargeting: [[{ id: "6003139266461", name: "Hiking", type: "interests" }]] as typeof narrow.audience.detailedTargeting };
  assert.equal(pairOverlap(a, twin), 0.6);
  assert.ok(pairOverlap(a, traffic) < pairOverlap(a, twin));
  assert.ok(pairOverlap(a, narrow) < pairOverlap(a, twin));
  // Two identical twins: 1 - 0.4^2 = 0.84, above the "High auction overlap" line.
  assert.ok(1 - (1 - pairOverlap(a, twin)) ** 2 >= HIGH_AUCTION_OVERLAP);
});
