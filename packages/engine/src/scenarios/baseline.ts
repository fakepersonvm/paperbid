// OWNER: scenarios team.
// Counterfactual baseline: the scenario world re-simulated from the learner's start with no learner commands (the
// previous manager's account left alone). The engine is deterministic, so for a given scenario, version, seed and
// settings this world is a pure function of time, and grading can compare the learner's results with what the
// account would have done anyway on the same seed. That makes grades hold on any seed: an idle run is exactly the
// baseline (no improvement), and a lucky or unlucky world moves the baseline with it.
//
// Worlds are memoized (a few per process) and advanced forward on demand, so grading good, bad and idle runs on the
// same seed builds the world once, and a provisional grade followed by the final one doesn't rebuild it.

import type { ISODateTime } from "../core/time.ts";
import type { SimState } from "../core/types.ts";
import { buildScenarioWorld } from "./build.ts";
import { evalMetric } from "./metrics.ts";
import { initialTracking } from "./observe.ts";
import { worldAdvance } from "./runtime.ts";
import type { ScenarioBaseline, ScenarioDef, ScenarioRun, ScenarioStartSettings } from "./types.ts";

interface CachedWorld {
  state: SimState;
  run: ScenarioRun;
}

const MAX_CACHED = 6;
const cache = new Map<string, CachedWorld>();

/** The settings that shape the simulation, as they were when the scenario started. */
export function simSettingsOf(settings: Pick<SimState["settings"], "chaosLevel" | "reportingDelay">): ScenarioStartSettings {
  return { chaosLevel: settings.chaosLevel, reportingDelay: settings.reportingDelay };
}

const keyOf = (def: ScenarioDef, seed: number, s: ScenarioStartSettings) => `${def.id}@${def.version}#${seed}|delay:${s.reportingDelay ? 1 : 0}|chaos:${s.chaosLevel}`;

function freshWorld(def: ScenarioDef, seed: number, start: ScenarioStartSettings): CachedWorld {
  // coaching only changes what queries show, never the world, so it takes the default.
  const built = buildScenarioWorld(def, { id: "baseline", name: "Baseline", settings: { coaching: true, ...start }, seed });
  const state = built.state;
  state.settings.chaosLevel = start.chaosLevel;
  state.settings.reportingDelay = start.reportingDelay;
  const run: ScenarioRun = {
    scenarioId: def.id,
    version: def.version,
    title: def.title,
    status: "active",
    sandbox: false,
    seed,
    startedAt: state.now,
    deadline: state.now,
    endedAt: null,
    startSeq: state.log.at(-1)?.seq ?? 0,
    endSeq: null,
    refs: built.refs,
    hintsRevealed: [],
    tracking: initialTracking(state),
    grade: null,
  };
  return { state, run };
}

/** The do-nothing world at `at` (on the hour, at or after the scenario's start). Deterministic; memoized. */
export function baselineWorld(def: ScenarioDef, seed: number, settings: ScenarioStartSettings, at: ISODateTime): CachedWorld {
  const start = simSettingsOf(settings);
  const key = keyOf(def, seed, start);
  let w = cache.get(key);
  if (!w || w.state.now > at) w = freshWorld(def, seed, start);
  const hours = Math.floor((Date.parse(at) - Date.parse(w.state.now)) / 3_600_000);
  if (hours > 0) {
    // Advance a copy so callers holding an earlier world never see it change.
    const state = structuredClone(w.state);
    worldAdvance(state, hours);
    w = { state, run: w.run };
  }
  cache.delete(key);
  cache.set(key, w);
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  return w;
}

/** The settings the do-nothing world runs with: the run's start settings, or for runs saved before those were
 * recorded, the workspace's reportingDelay and the scenario's own chaos level (scenario.start always set that one). */
export function baselineSettings(def: ScenarioDef, run: ScenarioRun, settings: SimState["settings"]): ScenarioStartSettings {
  return run.startSettings ? simSettingsOf(run.startSettings) : { chaosLevel: def.setup.chaosLevel ?? 0, reportingDelay: settings.reportingDelay };
}

/**
 * Goal values (truth view) in the do-nothing world over the same window as `run`, ending at `at`. The world is built
 * with the settings in effect when the run started (`run.startSettings`); for runs saved before startSettings existed
 * it falls back to the workspace's current reportingDelay (`settings`) and the scenario's chaos level. Null when the run was played on another version of
 * the scenario: today's definition would rebuild a different world, so grading falls back to the absolute targets.
 */
export function computeBaseline(def: ScenarioDef, run: ScenarioRun, settings: SimState["settings"], at: ISODateTime): ScenarioBaseline | null {
  if (run.version !== def.version || run.scenarioId !== def.id) return null;
  const w = baselineWorld(def, run.seed, baselineSettings(def, run, settings), at);
  const bRun: ScenarioRun = { ...w.run, startedAt: run.startedAt, endedAt: at };
  const goals: Record<string, number | null> = {};
  for (const g of def.goals) goals[g.id] = evalMetric(w.state, bRun, g.metric, true);
  return { at, goals };
}

/** Test hook: drop memoized worlds. */
export function clearBaselineCache(): void {
  cache.clear();
}
