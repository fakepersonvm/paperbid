// OWNER: scenarios team. Counterfactual grading (baseline.ts): the do-nothing world is the same world an idle run
// produces, is computed once per run and kept on it, and goals with a `baseline` setting credit a clear improvement.
import { test } from "node:test";
import assert from "node:assert/strict";
import { query } from "../core/engine.ts";
import { PLAYTHROUGHS, finish, startScenario } from "./test-playthroughs.ts";
import { baselineSettings, baselineWorld, computeBaseline, clearBaselineCache } from "./baseline.ts";
import { goalProgress, improvementOver } from "./grade.ts";
import { getScenario } from "./index.ts";
import type { ScenarioGoal, ScenarioGrade } from "./types.ts";

test("baseline: an idle run is exactly the do-nothing world and earns no outcome credit", () => {
  const def = getScenario("meta-cpa-spike-after-edits")!;
  const p = startScenario(def.id, 124);
  p.days(def.timeLimitDays + 1);
  const g = finish(p);
  assert.ok(p.s.scenario!.baseline, "the baseline is stored on the run");
  for (const goal of g.goals) {
    assert.equal(goal.value, goal.baseline, goal.id);
    assert.equal(goal.score, 0, goal.id);
  }
  assert.equal(g.outcomeScore, 0);
  assert.equal(g.passed, false);
});

test("baseline: deterministic, and the provisional and final grades see the same do-nothing world", () => {
  const def = getScenario("google-tcpa-too-aggressive")!;
  const p = startScenario(def.id, 128);
  PLAYTHROUGHS[def.id]!.good(p);
  const end = p.s.scenario!;
  clearBaselineCache();
  const fresh = computeBaseline(def, end, p.s.settings, end.endedAt!);
  assert.deepEqual(fresh, end.baseline);
  // A provisional grade mid-run carries baselines too.
  const q = startScenario(def.id, 128);
  q.days(3);
  const prov = query<ScenarioGrade>(q.s, "scenario.grade", {});
  assert.equal(prov.final, false);
  assert.ok(prov.goals.every((x) => "baseline" in x));
});

test("baseline: the good tCPA fix passes on a seed where the absolute targets are out of reach, by beating doing nothing", () => {
  const def = getScenario("google-tcpa-too-aggressive")!;
  const p = startScenario(def.id, 103); // a seed where 6 conversions is out of reach (re-picked after the 2026-12 brand id rename)
  PLAYTHROUGHS[def.id]!.good(p);
  const g = finish(p);
  const conv = g.goals.find((x) => x.id === "conversions")!;
  assert.ok(conv.value! < 6, `absolute target missed: ${conv.value}`);
  assert.ok(conv.value! > (conv.baseline ?? 0) * 1.5);
  assert.equal(conv.met, true);
  assert.match(conv.note ?? "", /better than doing nothing/);
  assert.ok(g.passed, `${g.overall}`);
});

test("baseline: relative credit needs the improvement margin and stays inside the absolute floor", () => {
  assert.equal(improvementOver(80, 100, "<="), 0.2);
  assert.equal(improvementOver(120, 100, ">="), 0.2);
  assert.equal(improvementOver(50, null, "<="), Infinity, "no do-nothing CPA: any real CPA is an improvement");
  assert.equal(improvementOver(4, 0, ">="), Infinity);
  assert.equal(improvementOver(0, 0, ">="), 0);
  const p = startScenario("meta-cpa-spike-after-edits", 124);
  p.days(2);
  const run = p.s.scenario!;
  const goal: ScenarioGoal = { id: "spend", label: "Spend", metric: { metric: "spend", scope: { platform: "meta" } }, op: ">=", target: 1e9, format: "money", baseline: { improve: 0.25, floor: 10 } };
  const spend = goalProgress(p.s, run, { ...goal, baseline: undefined }, true).value!;
  assert.ok(spend > 10);
  assert.equal(goalProgress(p.s, run, goal, true, spend / 1.3).score, 1, "30% better than doing nothing");
  assert.ok(Math.abs(goalProgress(p.s, run, goal, true, spend / 1.125).score - 0.5) < 0.01, "half the margin, half the credit");
  assert.equal(goalProgress(p.s, run, { ...goal, baseline: { improve: 0.25, floor: spend + 1 } }, true, spend / 2).score, 0, "outside the floor");
  assert.equal(goalProgress(p.s, run, goal, true, spend / 2, false).score, 0, "nothing changed: no credit");
  assert.equal(goalProgress(p.s, run, goal, true).baseline, undefined, "the live HUD has no baseline");
});

test("baseline: a run played on another scenario version has no baseline, and grading falls back to the absolute targets", () => {
  const def = getScenario("meta-cpa-spike-after-edits")!;
  const p = startScenario(def.id, 124);
  p.days(2);
  p.s.scenario!.version = def.version - 1;
  const run = p.s.scenario!;
  assert.equal(computeBaseline(def, run, p.s.settings, p.s.now), null);
  // Provisional grade (scenario.grade) and the final one both grade without a baseline.
  const prov = query<ScenarioGrade>(p.s, "scenario.grade", {});
  for (const goal of prov.goals) assert.ok(!("baseline" in goal), goal.id);
  assert.deepEqual(prov.goals.map((x) => x.score), def.goals.map((goal) => goalProgress(p.s, run, goal, true, undefined, false).score));
  p.days(def.timeLimitDays);
  const g = finish(p);
  assert.equal(p.s.scenario!.baseline, null);
  for (const goal of g.goals) assert.ok(!("baseline" in goal), goal.id);
});

test("baseline: built from the settings in effect at scenario.start, so changing reportingDelay mid-run doesn't change it", () => {
  const def = getScenario("google-tcpa-too-aggressive")!;
  const p = startScenario(def.id, 128);
  assert.equal(p.s.settings.reportingDelay, true);
  assert.deepEqual(p.s.scenario!.startSettings, { chaosLevel: def.setup.chaosLevel ?? 0, reportingDelay: true });
  p.days(3);
  clearBaselineCache();
  const before = computeBaseline(def, p.s.scenario!, p.s.settings, p.s.now);
  assert.equal(baselineWorld(def, p.s.scenario!.seed, p.s.scenario!.startSettings!, p.s.now).state.settings.reportingDelay, true);
  p.ok("settings.update", { reportingDelay: false, chaosLevel: 3 });
  assert.equal(p.s.settings.reportingDelay, false);
  clearBaselineCache();
  const after = computeBaseline(def, p.s.scenario!, p.s.settings, p.s.now);
  assert.deepEqual(after, before);
  // The world is built with the start settings, not the current ones.
  const used = baselineSettings(def, p.s.scenario!, p.s.settings);
  assert.deepEqual(used, { chaosLevel: def.setup.chaosLevel ?? 0, reportingDelay: true });
  assert.equal(baselineWorld(def, p.s.scenario!.seed, used, p.s.now).state.settings.reportingDelay, true);
  // Runs saved before startSettings existed use the workspace's reportingDelay and the scenario's own chaos level.
  const legacy = { ...p.s.scenario!, startSettings: undefined };
  assert.deepEqual(baselineSettings(def, legacy, p.s.settings), { chaosLevel: def.setup.chaosLevel ?? 0, reportingDelay: false });
  assert.equal(baselineWorld(def, legacy.seed, baselineSettings(def, legacy, p.s.settings), p.s.now).state.settings.reportingDelay, false);
  assert.ok(computeBaseline(def, legacy, p.s.settings, p.s.now));
});
