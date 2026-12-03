// OWNER: meta ui-create. Maps engine SimError.field paths to form inputs.
// Commands report fields as dot paths into their payload, e.g. "changes.budget.amount",
// "adSet.audience.locations", "creative.destination.url" or "primaryTexts[0]" (policy triggers). The
// editor stores errors per entity keyed by the normalized path ("budget.amount") and inputs look up
// errors for their own path or any child path.

import type { SimError } from "@paperbid/engine";

const PREFIXES = ["changes.", "payload.", "campaign.", "adSet.", "adset.", "ad."];

export function normalizeField(field: string | undefined | null): string {
  if (!field) return "";
  let f = field.replace(/\[(\d+)\]/g, ".$1");
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of PREFIXES) {
      if (f.startsWith(p)) {
        f = f.slice(p.length);
        changed = true;
      }
    }
  }
  return f;
}

export type FieldErrorMap = Record<string, string>;

export function addError(map: FieldErrorMap, e: SimError | { field?: string; message: string }): FieldErrorMap {
  const key = normalizeField(e.field) || "_";
  return { ...map, [key]: e.message.replace(/^\(#\d+\)\s*/, "") };
}

/** First error for a path: exact match, then any child path ("audience" matches "audience.locations"). */
export function errorFor(map: FieldErrorMap | undefined, path: string): string | null {
  if (!map) return null;
  if (map[path]) return map[path]!;
  const child = Object.keys(map).find((k) => k.startsWith(path + "."));
  return child ? map[child]! : null;
}

/** Remove errors for the given top-level keys (after the user edits them). */
export function clearErrors(map: FieldErrorMap, keys: string[]): FieldErrorMap {
  const out: FieldErrorMap = {};
  for (const [k, v] of Object.entries(map)) if (!keys.some((t) => k === t || k.startsWith(t + "."))) out[k] = v;
  return out;
}

/** Which editor section a field path belongs to (to scroll to it from the publish dialog). */
export function sectionForField(level: "campaign" | "adset" | "ad", path: string): string {
  const top = normalizeField(path).split(".")[0] ?? "";
  if (level === "campaign") {
    if (top === "specialAdCategories" || top === "specialAdCategoryCountries") return "special";
    if (["budget", "bidStrategy", "bidAmount", "roasGoal", "advantageCampaignBudget", "budgetSchedules", "spendCap", "schedule"].includes(top)) return "budget";
    return "setup";
  }
  if (level === "adset") {
    if (["conversionLocation", "performanceGoal", "conversionEvent", "pageId", "appId", "messagingApps"].includes(top)) return "conversion";
    if (["budget", "bidStrategy", "bidAmount", "roasGoal", "spendLimits", "schedule", "dayparting", "budgetSchedules", "billingEvent", "frequencyCap"].includes(top)) return "budget";
    if (top === "audience" || top === "dsaBeneficiary" || top === "dsaPayor") return "audience";
    if (top === "placements") return "placements";
    if (top === "attribution") return "conversion";
    return "setup";
  }
  if (top === "identity") return "identity";
  if (top === "tracking") return "tracking";
  if (top === "creative") {
    const second = normalizeField(path).split(".")[1] ?? "";
    if (second === "destination") return "destination";
    if (["primaryTexts", "headlines", "descriptions", "callToAction"].includes(second)) return "creative";
    return "creative";
  }
  return "setup";
}
