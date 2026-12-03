// OWNER: scenarios team. Grader regressions: learning-phase partial credit and what counts as the learner acting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply } from "../core/engine.ts";
import { finish, startScenario } from "./test-playthroughs.ts";
import { gradeRun, learnerActed, learningPhaseScore } from "./grade.ts";
import { getScenario } from "./index.ts";

test("learningPhase: ad sets still learning never add up to a real exit", () => {
  // min 1, partial 0.5: two ad sets in learning and no exits is half credit, not full.
  assert.equal(learningPhaseScore(0, 2, 1, 0.5), 0.5);
  assert.equal(learningPhaseScore(0, 5, 1, 0.5), 0.5);
  assert.equal(learningPhaseScore(1, 3, 1, 0.5), 1, "a real exit is full credit");
  // min 2: one exit is half, and learning ad sets only fill the missing slot.
  assert.equal(learningPhaseScore(1, 4, 2, 0.5), 0.75);
  assert.equal(learningPhaseScore(0, 4, 2, 0.5), 0.5);
  assert.ok(learningPhaseScore(0, 9, 1, 1) < 1, "even partial credit of 1 needs a real exit for full marks");
  assert.equal(learningPhaseScore(2, 0, 2, 0.5), 1);

  // In the grader: every ad set in learning, none exited.
  const def = getScenario("meta-learning-limited")!;
  const p = startScenario(def.id);
  p.days(2);
  const run = p.s.scenario!;
  const ids = Object.values(p.s.meta.adSets).filter((a) => a.status === "ACTIVE").map((a) => a.id);
  assert.ok(ids.length >= 2);
  for (const id of Object.keys(p.s.meta.adSets)) p.s.meta.adSets[id]!.learning.phase = ids.includes(id) ? "learning" : "not_started";
  const check = gradeRun(p.s, run, def, false).checks.find((c) => c.id === "phase")!;
  assert.equal(check.score, 0.5, check.detail);
  assert.equal(check.status, "partial");
});

test("downloading leads is bookkeeping: an idle run plus a lead download is still idle", () => {
  const def = getScenario("meta-cpa-spike-after-edits")!;
  const idle = startScenario(def.id, 124);
  idle.days(def.timeLimitDays + 1);
  const i = finish(idle);

  const p = startScenario(def.id, 124);
  // The form comes from outside the learner's log (a teammate built it); the learner only downloads its leads.
  const pageId = Object.keys(p.s.meta.pages)[0]!;
  const made = apply<{ id: string }>(p.s, { type: "meta.leadForm.create", payload: { pageId, name: "Waitlist" }, actor: "system" });
  assert.ok(made.ok, JSON.stringify(made.error));
  p.s = made.state;
  p.days(3);
  p.ok("meta.leadForm.recordDownload", { formId: made.data!.id });
  assert.equal(learnerActed(p.s, p.s.scenario!), false);
  p.days(def.timeLimitDays - 2);
  const g = finish(p);
  assert.equal(g.overall, i.overall);
  assert.equal(g.outcomeScore, 0);
  assert.equal(g.passed, false);
  for (const goal of g.goals) assert.equal(goal.score, 0, goal.id);
});
