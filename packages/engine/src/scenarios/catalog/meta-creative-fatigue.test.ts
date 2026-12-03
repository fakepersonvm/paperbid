import { test } from "node:test";
import assert from "node:assert/strict";
import { metaCreativeFatigue, WIDEN_MIN_MILES } from "./meta-creative-fatigue.ts";
import type { CheckContext } from "../types.ts";

/** Runs the "widen" check against a minimal state with one live ad set. */
function widenScore(include: Array<{ type: string; radius?: number; radiusUnit?: string }>): number {
  const check = metaCreativeFatigue.rubric.find((r) => r.id === "widen")!.check;
  assert.equal(check.type, "custom");
  const state = {
    accounts: { a1: {} },
    meta: { adSets: { s1: { name: "S", accountId: "a1", publishedAt: "2027-03-22T09:00:00.000Z", status: "ACTIVE", audience: { locations: { include } } } } },
  };
  return (check as { evaluate: (c: CheckContext) => { score: number } }).evaluate({ state } as unknown as CheckContext).score;
}

test("Creative fatigue: the widen check, hint and debrief all use the same 10-mile threshold", () => {
  assert.equal(WIDEN_MIN_MILES, 10);
  const hint = metaCreativeFatigue.hints.find((h) => /Reach/.test(h.title))!;
  assert.match(hint.body, /10-15 miles/);
  assert.ok(metaCreativeFatigue.debrief.steps.some((s) => /10-15 miles/.test(s)), "debrief names the same range");
  assert.ok(!metaCreativeFatigue.debrief.steps.some((s) => /8-15 miles/.test(s)), "no stale 8-mile range");
  const rubric = metaCreativeFatigue.rubric.find((r) => r.id === "widen")!;
  assert.match(rubric.label, /10\+ mile/);
  // 8 miles used to pass while the hint asked for 10-15: it no longer does.
  assert.equal(widenScore([{ type: "city", radius: 8, radiusUnit: "mile" }]), 0);
  assert.equal(widenScore([{ type: "city", radius: 3, radiusUnit: "mile" }]), 0);
  assert.equal(widenScore([{ type: "city", radius: 10, radiusUnit: "mile" }]), 1);
  assert.equal(widenScore([{ type: "city", radius: 17, radiusUnit: "kilometer" }]), 1, "17 km is about 10.6 miles");
  assert.equal(widenScore([{ type: "city", radius: 3, radiusUnit: "mile" }, { type: "city", radius: 3, radiusUnit: "mile" }]), 1, "adding locations counts too");
});
