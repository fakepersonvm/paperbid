// OWNER: scenarios team. The grade report's "If nothing changed" column (the do-nothing baseline, engine
// scenarios/baseline.ts). A grade has no baseline when the run was played on another version of the scenario, or was
// graded before baselines existed: then the column is hidden and results are graded on the targets only.
import type { GoalProgress, ScenarioGrade } from "@paperbid/engine";

/** True when any goal carries a do-nothing value (null counts: the metric had no value in that world). */
export function hasBaseline(goals: ReadonlyArray<Pick<GoalProgress, "baseline">>): boolean {
  return goals.some((g) => g.baseline !== undefined);
}

/** A line under the goals table when there is no baseline column, saying why; null when the column shows. */
export function baselineNote(g: Pick<ScenarioGrade, "version" | "goals">, scenarioVersion: number): string | null {
  if (hasBaseline(g.goals)) return null;
  return g.version !== scenarioVersion
    ? "This scenario has been updated since this run, so results are graded on the targets only (no comparison with doing nothing)."
    : "Results are graded on the targets only (no comparison with doing nothing).";
}
