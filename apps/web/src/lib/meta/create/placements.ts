// OWNER: meta ui-create. Pure helpers for the placement controls UI: the ad account's placement
// exclusions (account-wide and by objective) and how they apply to an ad set's objective.
// Source: Meta Business Help Center "What's new in placement settings in Meta Ads Manager"
// https://www.facebook.com/business/help/1546753450586085 (read 2026-11-30): Sales, Leads and App
// promotion ad sets no longer choose placements manually; placement exclusions "by objective" live in
// the ad account's placement controls and apply to every campaign with that objective. Awareness,
// Traffic and Engagement keep manual placements. The engine command is meta.adAccount.updateSettings
// (`placementExclusions`, `placementExclusionsByObjective`).

import { MANUAL_PLACEMENTS_REMOVED_OBJECTIVES, META_OBJECTIVES, OBJECTIVES, type MetaAdAccountSettings, type MetaObjective, type MetaPlacementPosition } from "./engine.ts";

type ExclusionSettings = Pick<MetaAdAccountSettings, "placementExclusions" | "placementExclusionsByObjective"> | null | undefined;
export type ObjectiveExclusions = Partial<Record<MetaObjective, MetaPlacementPosition[]>>;

/** Objectives in the order Ads Manager lists them; the ones without manual placements come first in the editor. */
export const EXCLUSION_OBJECTIVES: readonly MetaObjective[] = [
  ...META_OBJECTIVES.filter((o) => MANUAL_PLACEMENTS_REMOVED_OBJECTIVES.includes(o)),
  ...META_OBJECTIVES.filter((o) => !MANUAL_PLACEMENTS_REMOVED_OBJECTIVES.includes(o)),
];

/** True when ad sets with this objective can only exclude placements (never pick them manually). */
export const manualPlacementsRemoved = (objective: MetaObjective) => MANUAL_PLACEMENTS_REMOVED_OBJECTIVES.includes(objective);

/** The placements an ad set with this objective can't use because of the ad account's placement controls. */
export function accountExclusionsFor(settings: ExclusionSettings, objective: MetaObjective): { accountWide: MetaPlacementPosition[]; byObjective: MetaPlacementPosition[]; all: MetaPlacementPosition[] } {
  const accountWide = settings?.placementExclusions ?? [];
  const byObjective = (settings?.placementExclusionsByObjective?.[objective] ?? []) as MetaPlacementPosition[];
  return { accountWide, byObjective, all: [...new Set([...accountWide, ...byObjective])] };
}

/** The current per-objective lists as a typed map (empty lists dropped). */
export function objectiveExclusions(settings: ExclusionSettings): ObjectiveExclusions {
  const out: ObjectiveExclusions = {};
  for (const o of META_OBJECTIVES) {
    const list = settings?.placementExclusionsByObjective?.[o] as MetaPlacementPosition[] | undefined;
    if (list?.length) out[o] = [...list];
  }
  return out;
}

/** Turn one placement on or off in one objective's exclusion list. */
export function toggleObjectiveExclusion(map: ObjectiveExclusions, objective: MetaObjective, position: MetaPlacementPosition, excluded: boolean): ObjectiveExclusions {
  const cur = map[objective] ?? [];
  const next = excluded ? [...new Set([...cur, position])] : cur.filter((p) => p !== position);
  return { ...map, [objective]: next };
}

/** Meta's rule: Facebook Feed and Instagram feed can't both be excluded. Mirrors the engine's error copy. */
export function exclusionError(list: readonly MetaPlacementPosition[], objective?: MetaObjective): string | null {
  if (!(list.includes("facebook:feed") && list.includes("instagram:stream"))) return null;
  return objective ? `You can't exclude both Facebook Feed and Instagram feed for ${OBJECTIVES[objective].label} campaigns.` : "You can't exclude both Facebook Feed and Instagram feed at the account level.";
}

/** The payload for meta.adAccount.updateSettings: every objective whose list changed, [] to clear one. */
export function objectiveExclusionsPayload(before: ObjectiveExclusions, after: ObjectiveExclusions): ObjectiveExclusions {
  const out: ObjectiveExclusions = {};
  for (const o of META_OBJECTIVES) {
    const a = [...(before[o] ?? [])].sort().join(",");
    const b = [...(after[o] ?? [])].sort().join(",");
    if (a !== b) out[o] = [...(after[o] ?? [])];
  }
  return out;
}

/** Copy for the ad set placements section when manual placements aren't available for the objective. */
export function manualRemovedCopy(objective: MetaObjective): string {
  return `Manual placements aren't available for the ${OBJECTIVES[objective].label} objective. To keep ads out of a placement, add a placement exclusion for the ${OBJECTIVES[objective].label} objective in your ad account's placement controls.`;
}
