import { test } from "node:test";
import assert from "node:assert/strict";
import type { SimState } from "../../core/types.ts";
import { kitAccount, kitAdvance, kitDataset, kitTree } from "./testkit.ts";
import { scaleEffect, scaleAnchorImpressions } from "./scale.ts";
import { fatigueTarget, lifetimeFrequency } from "./daily.ts";

const totals = (s: SimState) => {
  let spend = 0, imps = 0, purchases = 0;
  for (const r of s.stats) {
    if (r.platform !== "meta") continue;
    spend += r.metrics.spend ?? 0;
    imps += r.metrics.impressions ?? 0;
    purchases += (r.metrics["purchases@7d_click"] ?? 0) + (r.metrics["purchases@1d_view"] ?? 0);
  }
  return { spend, imps, purchases };
};

test("scaleEffect: CPA rises with spend (doubling ~+15%), small budgets slightly cheaper", () => {
  const pool = 200_000_000;
  const anchorSpend = (scaleAnchorImpressions(pool) * 12) / 1000;
  const at = (x: number) => scaleEffect(anchorSpend * x, 12, pool);
  assert.ok(Math.abs(at(1).m - 1) < 1e-9);
  assert.ok(Math.abs(at(2).m / at(1).m - 1.149) < 0.01);
  assert.ok(at(3).m > at(2).m && at(2).cvr < 1 && at(2).cpm > 1);
  assert.ok(at(0.2).m < 1 && at(0.01).m >= 0.82);
  // Narrow audiences hit diminishing returns at lower spend.
  assert.ok(scaleEffect(100, 12, 500_000).m > scaleEffect(100, 12, pool).m);
});

test("tripling a budget raises cost per purchase and CPM (diminishing returns), across seeds", () => {
  const run = (seed: number, amount: number) => {
    const k = kitAccount({ seed });
    kitDataset(k);
    kitTree(k, { budget: { type: "DAILY", amount } });
    return totals(kitAdvance(k.state, 24 * 14));
  };
  let lo = { spend: 0, imps: 0, purchases: 0 };
  let hi = { spend: 0, imps: 0, purchases: 0 };
  for (const seed of [3, 17, 29, 41]) {
    const a = run(seed, 150);
    const b = run(seed, 450);
    lo = { spend: lo.spend + a.spend, imps: lo.imps + a.imps, purchases: lo.purchases + a.purchases };
    hi = { spend: hi.spend + b.spend, imps: hi.imps + b.imps, purchases: hi.purchases + b.purchases };
  }
  const cpaLo = lo.spend / lo.purchases;
  const cpaHi = hi.spend / hi.purchases;
  assert.ok(cpaHi > cpaLo * 1.1, `CPA $150/day ${cpaLo.toFixed(2)} vs $450/day ${cpaHi.toFixed(2)}`);
  assert.ok(hi.spend / hi.imps > lo.spend / lo.imps, "CPM rises with scale");
  assert.ok(hi.purchases > lo.purchases * 1.8, "still more purchases in total");
});

test("creative fatigue builds on a broad audience from days running (single-ad ad set), not only on small audiences", () => {
  const cf = { frequencyThreshold: 3.2, ctrDecayPerFrequency: 0.09, minMultiplier: 0.42 };
  assert.equal(fatigueTarget(cf, 1.3, 1.1), 0);
  assert.ok(fatigueTarget(cf, 1.3, 1.95) > 0.35);
  assert.ok(fatigueTarget(cf, 5, 1) > 0.25, "short-term frequency pressure still counts");

  const k = kitAccount({ brand: "brindlebowl" });
  kitDataset(k);
  const t = kitTree(k, { adsPerSet: 1, budget: { type: "DAILY", amount: 150 } });
  const s2 = kitAdvance(k.state, 24 * 10);
  assert.ok(s2.meta.ads[t.ads[0]!.id]!.creativeHealth.fatigue < 0.2, "fresh ads aren't fatigued");
  const s = kitAdvance(s2, 24 * 30);
  const ad = s.meta.ads[t.ads[0]!.id]!;
  const set = s.meta.adSets[t.adSets[0]!.id]!;
  assert.ok(ad.creativeHealth.fatigue >= 0.35, `fatigue ${ad.creativeHealth.fatigue} lifetime freq ${lifetimeFrequency(ad, set, 200_000_000, s.now).toFixed(2)}`);
  assert.ok(ad.issues.some((i) => i.code === "CREATIVE_FATIGUE"));
});
