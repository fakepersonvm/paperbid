// OWNER: scenarios team.
// The scenarios system: guided, graded lessons on top of the sandbox.
//   commands  scenario.start, scenario.hint, scenario.submit, scenario.abandon, scenario.continueAsSandbox
//   queries   scenario.catalog, scenario.get, scenario.status, scenario.grade
//   tick      tracks budget/target edits, learning resets and pauses; snapshots goals daily; ends the run at the deadline
//   injectFailure  enforces each scenario's allowed/forbidden actions while a run is active
// Scenario content lives in ./catalog/*.ts (see docs/scenarios.md).

import { z } from "zod";
import { addHours, dateOf } from "../core/time.ts";
import { defineCommand, defineQuery, fail, type Command, type SimError, type SimState, type SimSystem } from "../core/types.ts";
import { buildScenarioWorld, SetupError } from "./build.ts";
import { SCENARIOS, getScenario } from "./catalog/index.ts";
import { goalProgress, gradeRun, matchesAny } from "./grade.ts";
import { computeBaseline, simSettingsOf } from "./baseline.ts";
import { initialTracking, observe } from "./observe.ts";
import type { ScenarioDef, ScenarioDetail, ScenarioRun, ScenarioStatus, ScenarioSummary } from "./types.ts";

export type * from "./types.ts";
export { SCENARIOS, getScenario } from "./catalog/index.ts";
export { gradeRun, goalProgress, formatValue, thresholdScore } from "./grade.ts";
export { buildScenarioWorld } from "./build.ts";
export { computeBaseline } from "./baseline.ts";

/** Commands that are always allowed during a run. */
const ALWAYS_ALLOWED = ["scenario.*", "notifications.*", "settings.update", "workspace.rename"];

const MAX_DAILY = 60;

function activeRun(state: SimState): ScenarioRun | null {
  const r = state.scenario;
  return r && r.status === "active" && !r.sandbox ? r : null;
}

function requireRun(state: SimState): ScenarioRun {
  return state.scenario ?? fail({ code: "no_scenario", title: "No scenario", message: "There's no scenario in this workspace. Start one from the Learn page (scenario.start)." });
}

function requireActive(state: SimState): { run: ScenarioRun; def: ScenarioDef } {
  const run = requireRun(state);
  if (run.status !== "active") fail({ code: "scenario_ended", title: "Scenario ended", message: `This scenario has already ended (${run.status}).` });
  const def = getScenario(run.scenarioId) ?? fail({ code: "not_found", message: `Scenario ${run.scenarioId} isn't installed.` });
  return { run, def };
}

const nextSeq = (state: SimState) => (state.log.at(-1)?.seq ?? 0) + 1;

/** End a run: freeze the window, grade it (unless abandoned). */
function endRun(draft: SimState, run: ScenarioRun, def: ScenarioDef, status: ScenarioRun["status"], at: string): void {
  observe(draft, run, false);
  run.status = status;
  run.endedAt = at;
  run.endSeq = draft.log.at(-1)?.seq ?? run.startSeq;
  if (status === "abandoned") {
    run.grade = null;
    return;
  }
  // The do-nothing counterfactual over the same window, computed once and kept on the run (see baseline.ts).
  run.baseline = computeBaseline(def, run, draft.settings, at);
  run.grade = gradeRun(draft, run, def, true, run.baseline);
}

function summary(def: ScenarioDef): ScenarioSummary {
  return {
    id: def.id,
    version: def.version,
    title: def.title,
    summary: def.brief.summary,
    platforms: def.platforms,
    difficulty: def.difficulty,
    estMinutes: def.estMinutes,
    skills: def.skills,
    brandTemplateId: def.brandTemplateId,
    timeLimitDays: def.timeLimitDays,
    historyDays: def.setup.historyDays,
    goals: def.goals.map((g) => ({ id: g.id, label: g.label, op: g.op, target: g.target, format: g.format, unit: g.unit ?? null })),
    hintCount: def.hints.length,
  };
}

function detail(def: ScenarioDef): ScenarioDetail {
  return {
    ...summary(def),
    brief: def.brief,
    startAt: def.setup.startAt,
    goals: def.goals.map((g) => ({ id: g.id, label: g.label, description: g.description ?? null, op: g.op, target: g.target, format: g.format, minSpend: g.minSpend ?? null, minConversions: g.minConversions ?? null, unit: g.unit ?? null })),
    rules: { forbid: (def.rules.forbid ?? []).map((f) => ({ pattern: f.pattern, reason: f.reason })), allow: def.rules.allow ?? null },
    rubric: def.rubric.map((r) => ({ id: r.id, category: r.category, label: r.label, weight: r.weight, ...(r.required ? { required: true } : {}) })),
    outcomeWeight: def.outcomeWeight ?? 0.6,
    passScore: def.passScore ?? 70,
  };
}

function statusOf(state: SimState): ScenarioStatus | null {
  const run = state.scenario;
  if (!run) return null;
  const def = getScenario(run.scenarioId);
  const now = run.endedAt ?? state.now;
  const hoursLeft = Math.max(0, Math.round((Date.parse(run.deadline) - Date.parse(now)) / 3_600_000));
  const dayNumber = Math.min(def?.timeLimitDays ?? 0, Math.floor((Date.parse(now) - Date.parse(run.startedAt)) / 86_400_000) + 1);
  return {
    scenarioId: run.scenarioId,
    title: run.title,
    status: run.status,
    sandbox: run.sandbox,
    platforms: def?.platforms ?? [],
    difficulty: def?.difficulty ?? null,
    startedAt: run.startedAt,
    deadline: run.deadline,
    endedAt: run.endedAt,
    timeLimitDays: def?.timeLimitDays ?? null,
    dayNumber,
    hoursLeft,
    daysLeft: Math.round((hoursLeft / 24) * 10) / 10,
    goals: def && run.status === "active" ? def.goals.map((g) => goalProgress(state, run, g, false)) : (run.grade?.goals ?? []),
    goalHistory: run.tracking.daily,
    hints: run.hintsRevealed.map((h) => ({ index: h.index, at: h.at, title: def?.hints[h.index]?.title ?? "", body: def?.hints[h.index]?.body ?? "", cost: def?.hints[h.index]?.cost ?? 3 })),
    hintsTotal: def?.hints.length ?? 0,
    nextHintCost: def && run.hintsRevealed.length < def.hints.length ? (def.hints[run.hintsRevealed.length]?.cost ?? 3) : null,
    refs: run.refs,
    rules: def ? { forbid: (def.rules.forbid ?? []).map((f) => ({ pattern: f.pattern, reason: f.reason })) } : { forbid: [] },
    grade: run.grade,
    startHere: def?.brief.startHere ?? null,
  };
}

export const scenariosSystem: SimSystem = {
  id: "scenarios",
  commands: [
    defineCommand({
      type: "scenario.start",
      description:
        "Start a guided scenario: builds the scenario's pre-made world (brand, ad accounts, campaigns and days of simulated history) in this workspace, then starts the clock. Use an empty workspace; force: true replaces everything in the current one. Returns the scenario id, deadline and named entity refs.",
      schema: z.object({
        scenarioId: z.string().describe("Scenario id from scenario.catalog."),
        seed: z.number().int().optional().describe("Override the scenario's world seed (default: the scenario's own seed, so every learner gets the same world)."),
        force: z.boolean().default(false).describe("Replace a non-empty workspace or a running scenario."),
      }),
      handler(draft, p, ctx) {
        const def = getScenario(p.scenarioId) ?? fail({ code: "not_found", field: "scenarioId", title: "Scenario not found", message: `There's no scenario with id "${p.scenarioId}".` });
        if (!p.force && draft.scenario?.status === "active") fail({ code: "scenario_in_progress", title: "Scenario in progress", message: `"${draft.scenario.title}" is still running in this workspace. Submit or abandon it first, or start the new one in a new workspace.` });
        if (!p.force && Object.keys(draft.accounts).length > 0) fail({ code: "workspace_not_empty", title: "Use a new workspace", message: "Scenarios build their own ad accounts and history, so they start in an empty workspace. Create a new workspace for this scenario, or pass force: true to replace everything in this one." });
        let built;
        try {
          built = buildScenarioWorld(def, { id: draft.id, name: draft.name === "My workspace" || draft.name.startsWith("Scenario: ") ? `Scenario: ${def.title}` : draft.name, settings: draft.settings, seed: p.seed });
        } catch (e) {
          fail({ code: "scenario_setup_failed", title: "Couldn't build the scenario", message: e instanceof SetupError ? e.message : `Scenario setup failed: ${(e as Error).message}` });
        }
        const seq = nextSeq(draft);
        // Setup history sits just before the scenario.start entry so seqs stay unique and increasing.
        const k = built.state.log.length;
        built.state.log.forEach((l, i) => (l.seq = seq - k + i));
        const keepId = draft.id;
        Object.assign(draft, built.state);
        draft.id = keepId;
        const run: ScenarioRun = {
          scenarioId: def.id,
          version: def.version,
          title: def.title,
          status: "active",
          sandbox: false,
          seed: built.state.seed,
          startedAt: draft.now,
          deadline: addHours(draft.now, def.timeLimitDays * 24),
          endedAt: null,
          startSeq: seq,
          endSeq: null,
          refs: built.refs,
          hintsRevealed: [],
          tracking: initialTracking(draft),
          grade: null,
          startSettings: simSettingsOf(draft.settings),
        };
        draft.scenario = run;
        ctx.notify({ platform: "system", severity: "info", title: `Scenario started: ${def.title}`, body: `You have ${def.timeLimitDays} sim days. Read the brief, then open ${def.platforms.map((x) => (x === "meta" ? "Meta Ads" : "Google Ads")).join(" and ")} to get to work.`, ref: { kind: "scenario", id: def.id } });
        return { scenarioId: def.id, title: def.title, startedAt: run.startedAt, deadline: run.deadline, refs: run.refs, accounts: Object.values(draft.accounts).map((a) => ({ id: a.id, platform: a.platform, name: a.name })) };
      },
    }),
    defineCommand({
      type: "scenario.hint",
      description: "Reveal the next hint for the running scenario. Each hint costs a few points on the final grade (see nextHintCost in scenario.status).",
      schema: z.object({}),
      handler(draft) {
        const { run, def } = requireActive(draft);
        const index = run.hintsRevealed.length;
        const hint = def.hints[index] ?? fail({ code: "no_more_hints", title: "No more hints", message: "You've seen every hint for this scenario. Check the brief and your account's diagnostics." });
        run.hintsRevealed.push({ index, at: draft.now });
        return { index, title: hint.title, body: hint.body, cost: hint.cost ?? 3, remaining: def.hints.length - index - 1 };
      },
    }),
    defineCommand({
      type: "scenario.submit",
      description: "Submit the running scenario for grading now (before the deadline). Returns the grade report: outcome and process scores, every rubric check with feedback, and the debrief.",
      schema: z.object({}),
      handler(draft, _p, ctx) {
        const { run, def } = requireActive(draft);
        endRun(draft, run, def, "submitted", draft.now);
        const g = run.grade!;
        ctx.notify({ platform: "system", severity: g.passed ? "success" : "warning", title: `Scenario graded: ${g.overall}/100 (${g.letter})`, body: g.verdict, ref: { kind: "scenario", id: def.id } });
        return g;
      },
    }),
    defineCommand({
      type: "scenario.abandon",
      description: "Abandon the running scenario without a grade. The world stays as it is; use scenario.continueAsSandbox to keep playing.",
      schema: z.object({}),
      handler(draft) {
        const { run, def } = requireActive(draft);
        endRun(draft, run, def, "abandoned", draft.now);
        return { status: run.status };
      },
    }),
    defineCommand({
      type: "scenario.continueAsSandbox",
      description: "Keep playing in this world as a normal sandbox: hides the scenario HUD and lifts the scenario's restrictions. A running scenario is abandoned first; a graded one keeps its grade report.",
      schema: z.object({}),
      handler(draft) {
        const run = requireRun(draft);
        if (run.status === "active") {
          const def = getScenario(run.scenarioId);
          if (def) endRun(draft, run, def, "abandoned", draft.now);
          else run.status = "abandoned";
        }
        run.sandbox = true;
        return { status: run.status, sandbox: true };
      },
    }),
  ],
  queries: [
    defineQuery({
      name: "scenario.catalog",
      description: "Scenario library: every guided scenario with platforms, difficulty, skills, time limit and goals. Filter by platform, difficulty, skill or text.",
      schema: z.object({
        platform: z.enum(["meta", "google"]).optional(),
        difficulty: z.enum(["beginner", "intermediate", "advanced"]).optional(),
        skill: z.string().optional(),
        q: z.string().optional(),
      }),
      handler(_state, p) {
        const q = p.q?.toLowerCase();
        return SCENARIOS.filter(
          (d) =>
            (!p.platform || d.platforms.includes(p.platform)) &&
            (!p.difficulty || d.difficulty === p.difficulty) &&
            (!p.skill || d.skills.some((s) => s.toLowerCase() === p.skill!.toLowerCase())) &&
            (!q || `${d.title} ${d.brief.summary} ${d.skills.join(" ")}`.toLowerCase().includes(q)),
        ).map(summary);
      },
    }),
    defineQuery({
      name: "scenario.get",
      description: "One scenario's brief (business context, problem, constraints, facts), goals, rules and rubric outline. Hints and the debrief are revealed during and after the run.",
      schema: z.object({ scenarioId: z.string() }),
      handler(_state, p) {
        const def = getScenario(p.scenarioId);
        return def ? detail(def) : null;
      },
    }),
    defineQuery({
      name: "scenario.status",
      description: "The running (or last) scenario in this workspace: status, sim days left, live goal progress (as reported, with reporting delay), revealed hints, rules, named refs and the grade once it has ended. Null when no scenario.",
      schema: z.object({}),
      handler(state) {
        return statusOf(state);
      },
    }),
    defineQuery({
      name: "scenario.grade",
      description: "Grade report for the scenario: the final grade once submitted or expired, otherwise a provisional grade as if submitted now (all conversions counted).",
      schema: z.object({}),
      handler(state) {
        const run = state.scenario;
        if (!run) return null;
        if (run.grade) return run.grade;
        const def = getScenario(run.scenarioId);
        if (!def || run.status === "abandoned") return null;
        return gradeRun(state, run, def, false, computeBaseline(def, run, state.settings, state.now));
      },
    }),
  ],
  tick(draft, ctx, w) {
    const run = draft.scenario;
    if (!run || run.status !== "active") return;
    const def = getScenario(run.scenarioId);
    if (!def) return;
    observe(draft, run, true);
    if (w.dayStart) {
      const values: Record<string, number | null> = {};
      for (const g of def.goals) values[g.id] = goalProgress(draft, run, g, false).value;
      run.tracking.daily.push({ date: dateOf(w.from), values });
      if (run.tracking.daily.length > MAX_DAILY) run.tracking.daily.splice(0, run.tracking.daily.length - MAX_DAILY);
    }
    if (w.to >= run.deadline) {
      endRun(draft, run, def, "expired", run.deadline);
      const g = run.grade!;
      ctx.notify({ platform: "system", severity: g.passed ? "success" : "warning", title: `Time's up: ${def.title}`, body: `Final grade ${g.overall}/100 (${g.letter}). Open the grade report on the Learn page.`, ref: { kind: "scenario", id: def.id } });
    }
  },
  injectFailure(state: SimState, cmd: Command): SimError | null {
    const run = activeRun(state);
    if (!run || matchesAny(cmd.type, ALWAYS_ALLOWED)) return null;
    const def = getScenario(run.scenarioId);
    if (!def) return null;
    const forbid = def.rules.forbid?.find((f) => matchesAny(cmd.type, [f.pattern]));
    if (forbid) return { code: "scenario_forbidden", title: "Not available in this scenario", message: forbid.reason, transient: false };
    if (def.rules.allow && !matchesAny(cmd.type, def.rules.allow)) return { code: "scenario_forbidden", title: "Not available in this scenario", message: "That action is outside this scenario's scope.", transient: false };
    return null;
  },
};
