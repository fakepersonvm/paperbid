// Workspace dashboard totals that match what each platform's own reports show.
// - Meta: totals rows only; "Results" resolved per ad set (optimized event + attribution setting),
//   the same way Ads Manager's Results column works.
// - Google: only base-grain, unsegmented rows (other grains are overlapping views of the same
//   spend), read through visibleMetrics so conversion lag and reporting delay apply.
import { filterStats, google, type Metrics, type SimState, type StatRow } from "@paperbid/engine";
import { rowResults, rowResultValue } from "@/lib/meta/manage/insights";

export function reportableRows(state: SimState, platform: "meta" | "google", from: string, to: string): StatRow[] {
  const rows = filterStats(state, { platform, from, to });
  if (platform === "google") return rows.filter((r) => (r.keys?.grain ?? "base") === "base");
  return rows;
}

/** Summed metrics with `conversions` / `conversion_value` meaning each platform's results. */
export function platformTotals(state: SimState, platform: "meta" | "google", from: string, to: string): Metrics {
  const m: Metrics = {};
  const add = (k: string, v: number | undefined) => {
    if (v) m[k] = (m[k] ?? 0) + v;
  };
  for (const r of reportableRows(state, platform, from, to)) {
    const v = platform === "google" ? google.visibleMetrics(state, r) : r.metrics;
    for (const k of ["spend", "impressions", "clicks", "link_clicks", "reach"]) add(k, v[k]);
    if (platform === "google") {
      add("conversions", v.conversions);
      add("conversion_value", v.conversion_value);
    } else {
      const adSet = r.groupId ? state.meta.adSets[r.groupId] : undefined;
      if (adSet) {
        add("conversions", rowResults(v, adSet));
        add("conversion_value", rowResultValue(v, adSet));
      }
    }
  }
  return m;
}
