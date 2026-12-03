// OWNER: scenarios team. Seed sweep: grading has to hold on any seed (`paperbid scenario start <id> --seed N`, the
// `seed` API parameter), not only on each scenario's own world. For every scenario and seed, the scripted good
// playthrough passes, and the bad playthrough and an idle run (doing nothing) fail, with good scoring above bad.
//
// Grading compares each run with the do-nothing counterfactual (baseline.ts), so an idle run is exactly its own
// baseline and earns no outcome credit, and goals with a `baseline` setting also count a clear improvement over that
// world. The fast path (5 seeds) runs in `npm test`; the full 30-seed sweep runs in `npm run test:sweep` (sharded
// across processes, a separate CI job).

import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAYTHROUGHS, finish, startScenario } from "../test-playthroughs.ts";
import { SCENARIOS } from "../index.ts";

/** Fast path, in `npm test`. */
export const SWEEP_SEEDS = [11, 22, 33, 44, 55] as const;
/** Full sweep, in `npm run test:sweep`: 30 seeds per scenario. */
export const FULL_SWEEP_SEEDS = Array.from({ length: 30 }, (_, i) => 101 + i);

/** Register one test per scenario and seed. `shard` = [index, count] splits the scenarios across processes. */
export function sweep(seeds: readonly number[], shard: [number, number] = [0, 1]): void {
  const [k, n] = shard;
  SCENARIOS.forEach((def, i) => {
    if (i % n !== k) return;
    for (const seed of seeds) {
      test(`seed sweep: ${def.id} on seed ${seed}`, () => {
        const good = startScenario(def.id, seed);
        PLAYTHROUGHS[def.id]!.good(good);
        const g = finish(good);
        const bad = startScenario(def.id, seed);
        PLAYTHROUGHS[def.id]!.bad(bad);
        const b = finish(bad);
        const idle = startScenario(def.id, seed);
        idle.days(def.timeLimitDays + 1);
        const i = finish(idle);
        const brief = (x: typeof g) => `${x.overall} (outcome ${x.outcomeScore}, process ${x.processScore})`;
        assert.ok(g.passed, `good run should pass: ${brief(g)}`);
        assert.ok(!b.passed, `bad run should fail: ${brief(b)}`);
        assert.ok(!i.passed, `idle run should fail: ${brief(i)}`);
        assert.ok(g.overall > b.overall, `good ${brief(g)} should beat bad ${brief(b)}`);
        // The idle run is the counterfactual itself.
        for (const goal of i.goals) assert.equal(goal.value, goal.baseline, `idle ${goal.id} should equal its baseline`);
      });
    }
  });
}
