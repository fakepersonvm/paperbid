// OWNER: meta delivery team. Overlapping ad sets share one diminishing-returns curve (scale.ts), and a creative's
// hidden resonance follows what people see, not the ad object's id (profile.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SimState } from "../../core/types.ts";
import { kitAccount, kitAdvance, kitDataset, kitTree } from "./testkit.ts";
import { overlappingDailySpend } from "./deliver.ts";
import { adQuality, creativeContentKey } from "./profile.ts";
import { asFullBrand } from "../../market/index.ts";

const totals = (s: SimState) => {
  let spend = 0;
  let purchases = 0;
  for (const r of s.stats) {
    if (r.platform !== "meta" || !r.adId || r.segment || r.keys) continue;
    spend += r.metrics.spend ?? 0;
    purchases += (r.metrics["purchases@7d_click"] ?? 0) + (r.metrics["purchases@1d_view"] ?? 0);
  }
  return { spend, purchases };
};

test("overlapping ad sets: the account's other live ad sets on the same places count toward each one's diminishing returns", () => {
  const k = kitAccount({ seed: 7 });
  kitDataset(k);
  const { adSets } = kitTree(k, { adSets: 5, budget: { type: "DAILY", amount: 50 }, advantageAudience: true });
  const shared = overlappingDailySpend(k.state, adSets[0]!, k.state.now);
  // Four other broad Purchase ad sets at $50/day, each overlapping 60% (pairOverlap for identical broad targeting).
  assert.ok(Math.abs(shared - 4 * 50 * 0.6) < 1e-6, `shared spend ${shared}`);
  // A paused ad set doesn't compete.
  adSets[1]!.status = "PAUSED";
  assert.ok(Math.abs(overlappingDailySpend(k.state, adSets[0]!, "2099-01-01T00:00:00.000Z") - 3 * 50 * 0.6) < 1e-6);
});

test("splitting a budget into five similar ad sets no longer buys five cheap 'first $50s' (across seeds)", () => {
  let one = { spend: 0, purchases: 0 };
  let five = { spend: 0, purchases: 0 };
  for (const seed of [3, 17, 29, 41, 53, 67]) {
    const a = kitAccount({ seed });
    kitDataset(a);
    kitTree(a, { adSets: 1, budget: { type: "DAILY", amount: 250 }, advantageAudience: true });
    const ra = totals(kitAdvance(a.state, 24 * 14));
    const b = kitAccount({ seed });
    kitDataset(b);
    kitTree(b, { adSets: 5, budget: { type: "DAILY", amount: 50 }, advantageAudience: true });
    const rb = totals(kitAdvance(b.state, 24 * 14));
    one = { spend: one.spend + ra.spend, purchases: one.purchases + ra.purchases };
    five = { spend: five.spend + rb.spend, purchases: five.purchases + rb.purchases };
  }
  const cpaOne = one.spend / Math.max(1, one.purchases);
  const cpaFive = five.spend / Math.max(1, five.purchases);
  // Same total budget, same audience: the split shares the curve, so it is at most a little cheaper (pairOverlap is
  // 0.6, not 1). Before overlap was modeled, each $50 ad set sat below its own anchor and the split ran ~20% cheaper.
  assert.ok(cpaFive >= cpaOne * 0.9, `5 x $50 CPA ${cpaFive.toFixed(2)} vs 1 x $250 CPA ${cpaOne.toFixed(2)}`);
});

test("creative resonance follows the creative's content: a duplicate with the same image and copy scores the same", () => {
  const k = kitAccount({ seed: 11 });
  kitDataset(k);
  const { ads } = kitTree(k, { adSets: 1, adsPerSet: 1 });
  const ad = ads[0]!;
  const brand = asFullBrand(k.state.brands[k.state.accounts[ad.accountId]!.brandId]!);
  const copy = { ...structuredClone(ad), id: "120299999999999999", creativeId: "120299999999999998" };
  assert.equal(creativeContentKey(copy), creativeContentKey(ad));
  assert.equal(adQuality(k.state, copy, brand), adQuality(k.state, ad, brand));
  const other = structuredClone(copy);
  other.creative.primaryTexts = ["A different opening line for the same image."];
  assert.notEqual(creativeContentKey(other), creativeContentKey(ad));
});
