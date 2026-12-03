// OWNER: meta delivery team. "Allow limited spending to excluded placements" (spec/placements.ts LIMITED_SPEND):
// excluded positions may get up to 5% of delivery in total, only where they'd beat the ad set's own placements.
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, query } from "../../core/engine.ts";
import { kitAccount, kitAdvance, kitDataset, kitTree } from "./testkit.ts";
import { placementMix } from "./profile.ts";
import { asFullBrand } from "../../market/index.ts";
import { LIMITED_SPEND, type MetaPlacementPosition } from "../spec/placements.ts";
import { softOptOutFrom, softOptOutObject } from "../../compat/meta/objects.ts";

const EXCLUDED: MetaPlacementPosition[] = ["facebook:marketplace", "facebook:right_hand_column", "audience_network:classic", "facebook:search"];

function world(limited: MetaPlacementPosition[] | undefined, objective: "OUTCOME_SALES" | "OUTCOME_AWARENESS" = "OUTCOME_SALES") {
  const k = kitAccount({ seed: 5 });
  kitDataset(k);
  const settings = k.state.meta.accounts[k.accountId]!;
  settings.placementExclusionsByObjective = { ...(settings.placementExclusionsByObjective ?? {}), [objective]: EXCLUDED };
  const t = kitTree(k, objective === "OUTCOME_SALES" ? {} : { objective, goal: "REACH", location: "NONE" as never });
  const adSet = t.adSets[0]!;
  if (limited) adSet.placements = { ...adSet.placements, limitedSpend: limited };
  return { k, campaign: t.campaign, adSet };
}

test("limited spending: excluded placements get at most 5% of delivery, only where they beat the blended rate", () => {
  const off = world(undefined);
  const brand = asFullBrand(off.k.state.brands[off.k.state.accounts[off.k.accountId]!.brandId]!);
  const opts = { hasVideo: false, has916: false };
  const base = placementMix(off.k.state, brand, off.campaign, off.adSet, opts);
  assert.ok(base.every((r) => !EXCLUDED.includes(r.position)), "fully excluded without limited spending");

  const on = world(EXCLUDED);
  const mix = placementMix(on.k.state, brand, on.campaign, on.adSet, opts);
  const soft = mix.filter((r) => EXCLUDED.includes(r.position));
  const softShare = soft.reduce((a, r) => a + r.share, 0);
  assert.ok(Math.abs(mix.reduce((a, r) => a + r.share, 0) - 1) < 1e-9, "shares still add up to 1");
  assert.ok(softShare <= LIMITED_SPEND.maxShare + 1e-9, `excluded share ${softShare}`);
  const eff = (r: { ctr: number; cpm: number }) => r.ctr / r.cpm;
  const blended = base.reduce((a, r) => a + eff(r) * r.share, 0);
  for (const r of soft) assert.ok(eff(r) > blended, `${r.position} only gets spend when it's likely to improve performance`);
  assert.ok(soft.length > 0, "at least one cheap excluded placement (Audience Network / Marketplace) qualifies");
});

test("limited spending: excluded placements show up in the placement breakdown, under 5% of impressions", () => {
  const { k } = world(EXCLUDED);
  const s = kitAdvance(k.state, 24 * 5);
  const r = query<{ rows: { breakdown: Record<string, string>; values: Record<string, number | string | null> }[] }>(s, "meta.insights", { accountId: k.accountId, level: "account", datePreset: "maximum", breakdowns: ["placement"], fields: ["impressions"] });
  const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
  const total = r.rows.reduce((a, x) => a + num(x.values.impressions), 0);
  const key = (x: { breakdown: Record<string, string> }) => `${x.breakdown.publisher_platform}:${x.breakdown.platform_position}`;
  const names = new Set(r.rows.map(key));
  const excludedRows = r.rows.filter((x) => EXCLUDED.some((p) => key(x).toLowerCase().includes(p.split(":")[1]!.split("_")[0]!)));
  const excluded = excludedRows.reduce((a, x) => a + num(x.values.impressions), 0);
  assert.ok(total > 0, "delivered");
  assert.ok(excluded > 0, `an excluded placement appears in the breakdown: ${[...names].join(", ")}`);
  assert.ok(excluded / total <= 0.06, `excluded impressions ${excluded} of ${total}`);
});

test("limited spending: Awareness can't use it; the Graph field placement_soft_opt_out round-trips", () => {
  const { k, adSet } = world(undefined, "OUTCOME_AWARENESS");
  const r = apply(k.state, { type: "meta.adset.update", payload: { adSetId: adSet.id, changes: { placements: { limitedSpend: ["facebook:marketplace"] } } }, actor: "api" });
  assert.equal(r.ok, false);
  assert.equal(r.error!.field, "placements.limitedSpend");
  const sales = world(undefined);
  const ok = apply(sales.k.state, { type: "meta.adset.update", payload: { adSetId: sales.adSet.id, changes: { placements: { limitedSpend: ["facebook:marketplace", "audience_network:classic"] } } }, actor: "api" });
  assert.equal(ok.ok, true, JSON.stringify(ok.error));
  assert.deepEqual(ok.state.meta.adSets[sales.adSet.id]!.placements.limitedSpend, ["facebook:marketplace", "audience_network:classic"]);
  const graph = softOptOutObject(["facebook:marketplace", "audience_network:classic"]);
  assert.deepEqual(graph, { facebook_positions: ["marketplace"], audience_network_positions: ["classic"] });
  assert.deepEqual(softOptOutFrom(graph), ["facebook:marketplace", "audience_network:classic"]);
  assert.throws(() => softOptOutFrom({ facebook_positions: ["nope"] }));
});
