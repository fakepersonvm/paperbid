import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, catalog, createWorkspace, query } from "../core/engine.ts";
import { PLAYTHROUGHS, finish, startScenario } from "./test-playthroughs.ts";
import { SCENARIOS, getScenario, gradeRun, thresholdScore } from "./index.ts";
import { substitute } from "./build.ts";
import { runWindow } from "./metrics.ts";
import type { ScenarioGrade } from "./types.ts";

// ---------------------------------------------------------------------------------------------
// Catalog shape
// ---------------------------------------------------------------------------------------------

test("library: 16+ scenarios across Meta and Google, beginner to advanced, well-formed", () => {
  assert.ok(SCENARIOS.length >= 16);
  assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, SCENARIOS.length, "unique ids");
  for (const p of ["meta", "google"] as const) assert.ok(SCENARIOS.filter((s) => s.platforms.includes(p)).length >= 6, p);
  for (const d of ["beginner", "intermediate", "advanced"] as const) assert.ok(SCENARIOS.some((s) => s.difficulty === d), d);
  for (const s of SCENARIOS) {
    assert.ok(s.title && s.brief.summary && s.brief.problem && s.brief.context && s.brief.constraints.length, `${s.id} brief`);
    assert.ok(s.goals.length >= 1 && s.rubric.length >= 3 && s.hints.length >= 2, `${s.id} goals/rubric/hints`);
    assert.ok(s.rubric.some((r) => r.category === "outcome") && s.rubric.some((r) => r.category === "process"), `${s.id} has outcome and process checks`);
    assert.ok(s.debrief.steps.length >= 3 && s.debrief.pitfalls.length >= 2 && s.debrief.diagnosis, `${s.id} debrief`);
    assert.ok((s.debrief.sources ?? []).every((x) => x.url.startsWith("https://")), `${s.id} sources`);
    const goalIds = new Set(s.goals.map((g) => g.id));
    for (const r of s.rubric) if (r.check.type === "goal") assert.ok(goalIds.has(r.check.goalId), `${s.id}: rubric ${r.id} refers to goal ${r.check.goalId}`);
    assert.ok(s.timeLimitDays >= 5 && s.timeLimitDays <= 30, `${s.id} time limit`);
    assert.equal(getScenario(s.id), s);
    assert.ok(PLAYTHROUGHS[s.id], `${s.id} has scripted playthroughs`);
  }
  const names = catalog().map((c) => c.name);
  for (const n of ["scenario.start", "scenario.hint", "scenario.submit", "scenario.abandon", "scenario.continueAsSandbox", "scenario.catalog", "scenario.get", "scenario.status", "scenario.grade"]) assert.ok(names.includes(n), n);
});

test("scenario.catalog filters and scenario.get hides hints/debrief", () => {
  const s = createWorkspace();
  const all = query<Array<{ id: string; platforms: string[]; difficulty: string }>>(s, "scenario.catalog", {});
  assert.equal(all.length, SCENARIOS.length);
  assert.ok(query<Array<{ platforms: string[] }>>(s, "scenario.catalog", { platform: "google" }).every((x) => x.platforms.includes("google")));
  assert.ok(query<Array<{ difficulty: string }>>(s, "scenario.catalog", { difficulty: "advanced" }).every((x) => x.difficulty === "advanced"));
  assert.ok(query<unknown[]>(s, "scenario.catalog", { q: "quality score" }).length >= 1);
  const d = query<Record<string, unknown>>(s, "scenario.get", { scenarioId: "meta-first-sales-campaign" });
  assert.ok(d.brief && d.goals && d.rubric);
  assert.equal(d.hints, undefined);
  assert.equal(d.debrief, undefined);
  assert.equal(query(s, "scenario.get", { scenarioId: "nope" }), null);
});

test("substitute replaces $refs and ${refs}", () => {
  assert.deepEqual(substitute({ a: "$x", b: ["pre-${x}-post", 3], c: { d: "$y" } }, { x: "1", y: "2" }), { a: "1", b: ["pre-1-post", 3], c: { d: "2" } });
  assert.throws(() => substitute("$missing", {}));
});

test("thresholdScore gives linear partial credit", () => {
  assert.equal(thresholdScore(50, "<=", 50), 1);
  assert.equal(thresholdScore(62.5, "<=", 50, 75), 0.5);
  assert.equal(thresholdScore(80, "<=", 50, 75), 0);
  assert.equal(thresholdScore(30, ">=", 30), 1);
  assert.equal(thresholdScore(20, ">=", 30, 10), 0.5);
  assert.equal(thresholdScore(null, ">=", 30), 0);
});

// ---------------------------------------------------------------------------------------------
// Setup determinism
// ---------------------------------------------------------------------------------------------

for (const def of SCENARIOS) {
  test(`setup is deterministic: ${def.id}`, () => {
    const a = startScenario(def.id);
    const b = startScenario(def.id);
    assert.equal(JSON.stringify(a.s), JSON.stringify(b.s));
    assert.equal(a.s.now, def.setup.startAt, "learner starts at startAt");
    assert.equal(a.s.scenario?.status, "active");
    assert.ok(Object.values(a.s.accounts).some((x) => def.platforms.includes(x.platform)), "has an account on the scenario platform");
    // History sits before scenario.start in the log, with unique increasing seqs.
    const seqs = a.s.log.map((l) => l.seq);
    assert.deepEqual(seqs, [...seqs].sort((x, y) => x - y));
    assert.equal(new Set(seqs).size, seqs.length);
    assert.equal(a.s.log.at(-1)!.type, "scenario.start");
    assert.ok(a.s.log.slice(0, -1).every((l) => l.actor === "scenario"));
    assert.ok(JSON.stringify(a.s).length < 3_000_000, "state stays small");
  });
}

test("a different seed builds a different world", () => {
  const a = startScenario("meta-cpa-spike-after-edits");
  const b = startScenario("meta-cpa-spike-after-edits", 99);
  assert.notEqual(JSON.stringify(a.s.stats), JSON.stringify(b.s.stats));
  assert.equal(b.s.scenario!.seed, 99);
});

// ---------------------------------------------------------------------------------------------
// Good playthroughs beat bad ones
// ---------------------------------------------------------------------------------------------

const results = new Map<string, { good: ScenarioGrade; bad: ScenarioGrade }>();
function play(id: string) {
  let r = results.get(id);
  if (!r) {
    const g = startScenario(id);
    PLAYTHROUGHS[id]!.good(g);
    const b = startScenario(id);
    PLAYTHROUGHS[id]!.bad(b);
    r = { good: finish(g), bad: finish(b) };
    results.set(id, r);
  }
  return r;
}

for (const def of SCENARIOS) {
  test(`scripted good playthrough beats the bad one: ${def.id}`, () => {
    const { good, bad } = play(def.id);
    assert.ok(good.final && bad.final);
    assert.ok(good.overall > bad.overall + 10, `good ${good.overall} vs bad ${bad.overall}`);
    assert.ok(good.passed, `good run should pass (${good.overall})`);
    assert.ok(!bad.passed, `bad run should fail (${bad.overall})`);
    assert.ok(good.processScore > bad.processScore, "process score separates them");
    assert.equal(good.checks.length, def.rubric.length);
    for (const c of good.checks) assert.ok(c.feedback.length > 0 && c.detail.length > 0, `${c.id} feedback`);
  });
}

test("doing nothing never passes a scenario (process checks need the task attempted)", () => {
  const passed: string[] = [];
  for (const def of SCENARIOS) {
    const p = startScenario(def.id);
    p.days(def.timeLimitDays + 1);
    const g = finish(p);
    if (g.passed) passed.push(`${def.id} (${g.overall})`);
  }
  assert.deepEqual(passed, [], `idle runs that passed: ${passed.join(", ")}`);
});

test("creditIf: an avoid-the-mistake check scores 0 until its gate check is achieved", () => {
  const p = startScenario("meta-scaling-without-reset");
  p.days(15);
  const g = finish(p);
  const jumps = g.checks.find((c) => c.id === "jumps")!;
  assert.equal(jumps.score, 0);
  assert.match(jumps.detail, /No credit until "Reached \$400\/day"/);
  assert.equal(g.processScore, 0);
});

// ---------------------------------------------------------------------------------------------
// Lifecycle: start rules, hints, forbidden actions, submit, abandon, sandbox, deadline
// ---------------------------------------------------------------------------------------------

test("scenario.start needs an empty workspace unless forced, and rejects unknown ids", () => {
  let s = createWorkspace({ seed: 3 });
  s = apply(s, { type: "brand.addFictional", payload: { templateId: "northloop" } }).state;
  s = apply(s, { type: "account.create", payload: { platform: "meta", name: "Mine", brandId: "northloop" } }).state;
  const r = apply(s, { type: "scenario.start", payload: { scenarioId: "meta-first-sales-campaign" } });
  assert.equal(r.ok, false);
  assert.equal(r.error?.code, "workspace_not_empty");
  assert.equal(apply(s, { type: "scenario.start", payload: { scenarioId: "nope", force: true } }).error?.code, "not_found");
  const forced = apply(s, { type: "scenario.start", payload: { scenarioId: "meta-first-sales-campaign", force: true } });
  assert.ok(forced.ok);
  assert.equal(forced.state.id, s.id, "workspace id kept");
  assert.equal(Object.values(forced.state.accounts).some((a) => a.name === "Mine"), false, "replaced");
  assert.equal(apply(forced.state, { type: "scenario.start", payload: { scenarioId: "google-bfcm-pacing" } }).error?.code, "scenario_in_progress");
});

test("forbidden actions are blocked with a scenario error and logged", () => {
  const p = startScenario("meta-first-sales-campaign");
  const r = p.run("account.addFunds", { accountId: p.refs.meta, amount: 1000 });
  assert.equal(r.ok, false);
  assert.equal(r.error?.code, "scenario_forbidden");
  assert.match(r.error!.message, /budget is fixed/);
  assert.equal(p.run("google.customer.setup", { customerId: "x" }).error?.code, "scenario_forbidden");
  // Always-allowed commands still work.
  assert.ok(p.run("notifications.markRead", {}).ok);
  assert.ok(p.run("settings.update", { coaching: false }).ok);
  // Then the learner does the work: the blocked attempts still cost half the rules check.
  PLAYTHROUGHS["meta-first-sales-campaign"]!.good(p);
  const g = finish(p);
  assert.equal(g.checks.find((c) => c.id === "rules")!.score, 0.5);
});

test("required checks: a run that misses the lesson's core decision can't pass on a lucky world", () => {
  // Seed 33 is a world where a Traffic campaign happens to buy purchases cheaply enough to pass on results.
  // The catalog marks the objective check required; compare with the same rubric minus the flag.
  const def = getScenario("meta-first-sales-campaign")!;
  assert.equal(def.rubric.find((r) => r.id === "objective")!.required, true);
  const lenient = { ...def, rubric: def.rubric.map((r) => (r.id === "objective" ? { ...r, required: false } : r)) };
  const p = startScenario(def.id, 33);
  PLAYTHROUGHS[def.id]!.bad(p);
  finish(p);
  const run = p.s.scenario!;
  const plain = gradeRun(p.s, run, lenient, true);
  const g = gradeRun(p.s, run, def, true);
  assert.equal(g.checks.find((c) => c.id === "objective")!.score, 0);
  assert.equal(g.outcomeScore, plain.outcomeScore, "results are still reported as they are");
  assert.ok(!g.passed && g.overall === Math.min(plain.overall, 69), `capped under the pass mark (${plain.overall} -> ${g.overall})`);
  assert.match(g.verdict, /can't pass without: Sales objective optimizing for Purchase/);
  // A run that made the decision isn't affected.
  const q = startScenario(def.id, 33);
  PLAYTHROUGHS[def.id]!.good(q);
  finish(q);
  assert.equal(gradeRun(q.s, q.s.scenario!, def, true).overall, gradeRun(q.s, q.s.scenario!, lenient, true).overall);
});

test("an idle run earns no credit for avoiding mistakes, whatever the seed", () => {
  // Rules, pauses, budget jumps and learning resets pass by default when nothing happens; with no account
  // changes (notifications and settings don't count) they score 0 instead.
  const p = startScenario("google-wasted-search-terms", 22);
  assert.ok(p.run("notifications.markRead", {}).ok);
  assert.ok(p.run("settings.update", { coaching: false }).ok);
  p.days(15);
  const g = finish(p);
  for (const id of ["kept", "rules"]) {
    const c = g.checks.find((x) => x.id === id)!;
    assert.equal(c.score, 0, id);
    assert.match(c.detail, /no changes were made/);
  }
  assert.equal(g.processScore, 0);
  assert.ok(!g.passed, `idle run scored ${g.overall}`);
  // One real change lifts the gate: the same checks are scored on their own terms.
  const q = startScenario("google-wasted-search-terms", 22);
  PLAYTHROUGHS["google-wasted-search-terms"]!.good(q);
  const gq = finish(q);
  assert.equal(gq.checks.find((x) => x.id === "kept")!.score, 1);
  assert.equal(gq.checks.find((x) => x.id === "rules")!.score, 1);
});

test("hints reveal in order and cost points; status reports progress", () => {
  const p = startScenario("google-wasted-search-terms");
  const before = p.q<{ hints: unknown[]; nextHintCost: number; daysLeft: number; goals: Array<{ id: string }> }>("scenario.status");
  assert.equal(before.hints.length, 0);
  assert.equal(before.daysLeft, 14);
  assert.deepEqual(before.goals.map((g) => g.id), ["waste", "cpa"]);
  const h = p.ok<{ index: number; title: string; remaining: number }>("scenario.hint", {});
  assert.equal(h.index, 0);
  p.ok("scenario.hint", {});
  p.ok("scenario.hint", {});
  assert.equal(p.run("scenario.hint", {}).error?.code, "no_more_hints");
  const st = p.q<{ hints: Array<{ title: string; body: string }> }>("scenario.status");
  assert.equal(st.hints.length, 3);
  assert.ok(st.hints[0]!.body.length > 10);
  const provisional = p.q<ScenarioGrade>("scenario.grade");
  assert.equal(provisional.final, false);
  assert.equal(provisional.hintPenalty, 3 + 3 + 4);
});

test("abandon ends without a grade; continueAsSandbox lifts restrictions", () => {
  const p = startScenario("meta-first-sales-campaign");
  p.ok("scenario.abandon", {});
  assert.equal(p.s.scenario!.status, "abandoned");
  assert.equal(p.s.scenario!.grade, null);
  assert.equal(p.run("scenario.submit", {}).error?.code, "scenario_ended");
  p.ok("scenario.continueAsSandbox", {});
  assert.equal(p.s.scenario!.sandbox, true);
  assert.ok(p.run("account.addFunds", { accountId: p.refs.meta, amount: 500 }).ok, "sandbox allows everything");
  const q = startScenario("meta-first-sales-campaign");
  q.ok("scenario.continueAsSandbox", {});
  assert.equal(q.s.scenario!.status, "abandoned", "active run is abandoned first");
});

test("the run expires at the deadline and grades itself; time keeps running after", () => {
  const p = startScenario("meta-rejected-ad-appeal");
  p.hours(24 * 7 - 1);
  assert.equal(p.s.scenario!.status, "active");
  p.hours(1);
  assert.equal(p.s.scenario!.status, "expired");
  assert.equal(p.s.scenario!.endedAt, p.s.scenario!.deadline);
  const g = p.s.scenario!.grade!;
  assert.ok(g.final);
  assert.ok(p.s.notifications.some((n) => n.title.startsWith("Time's up")));
  const frozen = JSON.stringify(g);
  p.s = advance(p.s, 48);
  assert.equal(JSON.stringify(p.s.scenario!.grade), frozen, "grade is frozen");
  assert.equal(p.q<{ status: string }>("scenario.status").status, "expired");
});

test("the tracker records budget jumps and learning resets caused by the learner", () => {
  const p = startScenario("meta-scaling-without-reset");
  p.ok("meta.adset.update", { adSetId: p.refs.adSet, changes: { budget: { type: "DAILY", amount: 450 } } });
  p.hours(2);
  const ev = p.s.scenario!.tracking.events;
  assert.equal(ev.length, 1);
  assert.equal(ev[0]!.from, 150);
  assert.equal(ev[0]!.to, 450);
  assert.equal(ev[0]!.pct, 2);
  const g = p.q<ScenarioGrade>("scenario.grade");
  assert.equal(g.stats.budgetJumps, 1);
  assert.ok(g.stats.learningResets >= 1);
});

test("goal progress snapshots daily for the HUD", () => {
  const p = startScenario("google-bfcm-pacing");
  p.days(3);
  const st = p.q<{ goalHistory: Array<{ date: string; values: Record<string, number | null> }> }>("scenario.status");
  assert.equal(st.goalHistory.length, 3);
  assert.ok("spend" in st.goalHistory[0]!.values);
});

test("metric windows: skipLastDays grades on matured days (conversion lag)", () => {
  const p = startScenario("google-pmax-feed-disapprovals");
  p.days(10);
  const run = p.s.scenario!;
  const acct = Object.values(p.s.accounts).find((a) => a.platform === "google")!.id;
  const plain = runWindow(p.s, run, { kind: "last", days: 7 }, acct);
  const matured = runWindow(p.s, run, { kind: "last", days: 7, skipLastDays: 2 }, acct);
  assert.equal(matured.days, 7);
  assert.equal(matured.complete, true);
  assert.equal(Date.parse(plain.to) - Date.parse(matured.to), 2 * 86_400_000, "ends 2 days earlier");
  assert.equal(Date.parse(plain.from) - Date.parse(matured.from), 2 * 86_400_000);
});
