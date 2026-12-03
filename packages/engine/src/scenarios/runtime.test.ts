// OWNER: scenarios team. Scenario worlds are current-schema states: scenario.start copies the built world over the
// workspace, so a stale schemaVersion there would make the next load re-run old migrations on a new world.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCHEMA_VERSION } from "../core/migrate.ts";
import { blankWorld } from "./runtime.ts";
import { startScenario } from "./test-playthroughs.ts";
import { kitAccount } from "../meta/delivery/testkit.ts";

test("scenario worlds and test fixtures use the current SCHEMA_VERSION", () => {
  const w = blankWorld({ id: "w", name: "W", seed: 1, start: "2026-11-30T09:00:00.000Z", settings: { chaosLevel: 0, reportingDelay: true, coaching: true } });
  assert.equal(w.schemaVersion, SCHEMA_VERSION);
  assert.equal(startScenario("meta-cpa-spike-after-edits").s.schemaVersion, SCHEMA_VERSION);
  assert.equal(kitAccount().state.schemaVersion, SCHEMA_VERSION);
});
