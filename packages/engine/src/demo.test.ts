import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "./demo.ts";

const base = { platform: "meta" as const, dailyBudget: 100, days: 14, baseCpm: 12, ctr: 0.012, cvr: 0.04, seed: 42 };

test("deterministic for the same seed", () => {
  assert.deepEqual(simulate(base), simulate(base));
});

test("never overspends daily budget", () => {
  for (const d of simulate(base)) assert.ok(d.spend <= base.dailyBudget);
});
