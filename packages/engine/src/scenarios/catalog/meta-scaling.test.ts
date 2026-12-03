import { test } from "node:test";
import assert from "node:assert/strict";
import type { SimState } from "../../core/types.ts";
import { advance } from "../../core/engine.ts";
import { buildScenarioWorld } from "../build.ts";
import { metaScaling } from "./meta-scaling.ts";

/** Spend / purchases (7-day click + 1-day view, final counts) on Meta rows dated in [from, to). */
function cpa(s: SimState, from: string, to: string): { cpa: number; spend: number; purchases: number } {
  let spend = 0;
  let purchases = 0;
  for (const r of s.stats) {
    if (r.platform !== "meta" || r.date < from || r.date >= to) continue;
    spend += r.metrics.spend ?? 0;
    purchases += (r.metrics["purchases@7d_click"] ?? 0) + (r.metrics["purchases@1d_view"] ?? 0);
  }
  return { cpa: spend / Math.max(1, purchases), spend, purchases };
}

const SEEDS = [metaScaling.setup.seed, 1, 2, 3, 4, 5, 11, 12, 13, 14];

test("Scale the budget: with no edits, cost per purchase stays near the brief's $40-45 across seeds", () => {
  const history: number[] = [];
  const run: number[] = [];
  for (const seed of SEEDS) {
    const { state } = buildScenarioWorld(metaScaling, { id: "t", name: "t", settings: { chaosLevel: 0, reportingDelay: true, coaching: false }, seed });
    const start = state.now.slice(0, 10);
    const histStart = new Date(Date.parse(state.now) - 14 * 86_400_000).toISOString().slice(0, 10);
    history.push(cpa(state, histStart, start).cpa);
    const after = advance(state, 24 * 14);
    const r = cpa(after, start, after.now.slice(0, 10));
    assert.ok(r.purchases >= 25, `seed ${seed}: ${r.purchases} purchases in 14 days`);
    run.push(r.cpa);
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const fmt = (a: number[]) => a.map((x) => x.toFixed(1)).join(", ");
  assert.ok(mean(history) >= 35 && mean(history) <= 50, `history CPA ${fmt(history)}`);
  assert.ok(mean(run) >= 35 && mean(run) <= 55, `no-edit 14-day CPA ${fmt(run)}`);
  assert.ok(Math.abs(mean(run) / mean(history) - 1) < 0.25, `no systematic drift without edits: history ${mean(history).toFixed(1)} vs run ${mean(run).toFixed(1)}`);
  for (const x of run) assert.ok(x < 75, `no seed's CPA blows up without edits: ${fmt(run)}`);
});
