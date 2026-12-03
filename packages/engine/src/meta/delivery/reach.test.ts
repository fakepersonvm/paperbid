import { test } from "node:test";
import assert from "node:assert/strict";
import { effectivePool, windowReach } from "./reach.ts";

const freq = (dailyImp: number, pool: number, days: number) => (dailyImp * days) / windowReach(dailyImp * days, pool, days);

test("broad prospecting frequency rises with the window (not pinned at ~1.08)", () => {
  const pool = 200_000_000; // Advantage+ audience, US adults
  const daily = 7_500; // ~$100/day at a ~$13 CPM
  const f1 = freq(daily, pool, 1);
  const f7 = freq(daily, pool, 7);
  const f30 = freq(daily, pool, 30);
  const f90 = freq(daily, pool, 90);
  assert.ok(f1 > 1.05 && f1 < 1.2, `1d ${f1}`);
  assert.ok(f7 > 1.2 && f7 < 1.6, `7d ${f7}`);
  assert.ok(f30 > 1.5 && f30 < 2.5, `30d ${f30}`);
  assert.ok(f90 > f30 && f90 < 4, `90d ${f90}`);
  // Scale-free for broad audiences: 10x the budget, about the same frequency.
  assert.ok(Math.abs(freq(daily * 10, pool, 30) - f30) < 0.05);
});

test("small and retargeting audiences saturate much faster", () => {
  const f30broad = freq(7_500, 200_000_000, 30);
  const f30small = freq(7_500, 60_000, 30);
  assert.ok(f30small > f30broad * 2, `small ${f30small} vs broad ${f30broad}`);
  assert.ok(effectivePool(60_000, 30, 225_000) <= 60_000);
  assert.equal(windowReach(0, 1000, 7), 0);
});
