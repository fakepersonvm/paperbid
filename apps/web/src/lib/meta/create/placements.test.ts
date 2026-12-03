// OWNER: meta ui-create. Placement controls UI helpers, checked against the engine command they feed
// (meta.adAccount.updateSettings with placementExclusionsByObjective).
// Run: node --test apps/web/src/lib/meta/create/placements.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, createWorkspace, type SimState } from "@paperbid/engine";
import { EXCLUSION_OBJECTIVES, accountExclusionsFor, exclusionError, manualPlacementsRemoved, manualRemovedCopy, objectiveExclusions, objectiveExclusionsPayload, toggleObjectiveExclusion } from "./placements.ts";

function setup() {
  let s: SimState = createWorkspace({ seed: 42 });
  const run = (type: string, payload: unknown) => {
    const r = apply<Record<string, unknown>>(s, { type, payload, actor: "user" });
    s = r.state;
    return r;
  };
  const b = run("brand.addFictional", { templateId: "northloop" });
  assert.ok(b.ok, b.error?.message);
  const a = run("account.create", { platform: "meta", name: "Northloop US", brandId: b.data!.id });
  assert.ok(a.ok, a.error?.message);
  return { run, get: () => s, accountId: a.data!.id as string };
}

test("placement controls UI: only Sales, Leads and App promotion lose manual placements; Engagement keeps them", () => {
  assert.equal(manualPlacementsRemoved("OUTCOME_SALES"), true);
  assert.equal(manualPlacementsRemoved("OUTCOME_LEADS"), true);
  assert.equal(manualPlacementsRemoved("OUTCOME_APP_PROMOTION"), true);
  assert.equal(manualPlacementsRemoved("OUTCOME_ENGAGEMENT"), false);
  assert.equal(manualPlacementsRemoved("OUTCOME_TRAFFIC"), false);
  assert.equal(manualPlacementsRemoved("OUTCOME_AWARENESS"), false);
  // The editor lists the exclusions-only objectives first, and every objective once.
  assert.deepEqual(EXCLUSION_OBJECTIVES.slice(0, 3).sort(), ["OUTCOME_APP_PROMOTION", "OUTCOME_LEADS", "OUTCOME_SALES"]);
  assert.equal(new Set(EXCLUSION_OBJECTIVES).size, 6);
  const copy = manualRemovedCopy("OUTCOME_LEADS");
  assert.match(copy, /placement exclusion for the Leads objective in your ad account's placement controls/);
  assert.doesNotMatch(copy, /—/, "no em dashes in user-facing copy");
});

test("placement controls UI: per-objective exclusions round-trip through meta.adAccount.updateSettings", () => {
  const { run, get, accountId } = setup();
  let map = objectiveExclusions(get().meta.accounts[accountId]);
  assert.deepEqual(map, {});
  const before = map;
  map = toggleObjectiveExclusion(map, "OUTCOME_SALES", "audience_network:classic", true);
  map = toggleObjectiveExclusion(map, "OUTCOME_SALES", "facebook:right_hand_column", true);
  map = toggleObjectiveExclusion(map, "OUTCOME_LEADS", "facebook:marketplace", true);
  const payload = objectiveExclusionsPayload(before, map);
  assert.deepEqual(Object.keys(payload).sort(), ["OUTCOME_LEADS", "OUTCOME_SALES"]);
  const r = run("meta.adAccount.updateSettings", { accountId, placementExclusionsByObjective: payload, placementExclusions: ["threads:threads_stream"] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const settings = get().meta.accounts[accountId];
  const sales = accountExclusionsFor(settings, "OUTCOME_SALES");
  assert.deepEqual(sales.byObjective.sort(), ["audience_network:classic", "facebook:right_hand_column"]);
  assert.deepEqual(sales.accountWide, ["threads:threads_stream"]);
  assert.equal(sales.all.length, 3);
  // Other objectives only see the account-wide list.
  assert.deepEqual(accountExclusionsFor(settings, "OUTCOME_TRAFFIC").all, ["threads:threads_stream"]);

  // Clearing an objective sends [] for it, which the engine treats as "remove".
  const saved = objectiveExclusions(settings);
  const cleared = toggleObjectiveExclusion(toggleObjectiveExclusion(saved, "OUTCOME_SALES", "audience_network:classic", false), "OUTCOME_SALES", "facebook:right_hand_column", false);
  const clearPayload = objectiveExclusionsPayload(saved, cleared);
  assert.deepEqual(clearPayload, { OUTCOME_SALES: [] });
  assert.equal(run("meta.adAccount.updateSettings", { accountId, placementExclusionsByObjective: clearPayload }).ok, true);
  assert.deepEqual(objectiveExclusions(get().meta.accounts[accountId]), { OUTCOME_LEADS: ["facebook:marketplace"] });
});

test("placement controls UI: the Facebook Feed + Instagram feed rule matches the engine's error", () => {
  const { run, accountId } = setup();
  const list = ["facebook:feed", "instagram:stream"] as const;
  const ui = exclusionError([...list], "OUTCOME_SALES");
  assert.ok(ui);
  const r = run("meta.adAccount.updateSettings", { accountId, placementExclusionsByObjective: { OUTCOME_SALES: [...list] } });
  assert.equal(r.ok, false);
  assert.equal(r.error?.message, ui);
  assert.equal(exclusionError(["facebook:feed"], "OUTCOME_SALES"), null);
  const acct = run("meta.adAccount.updateSettings", { accountId, placementExclusions: [...list] });
  assert.equal(acct.error?.message, exclusionError([...list]));
});
