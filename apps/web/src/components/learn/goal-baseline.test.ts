import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineNote, hasBaseline } from "./goal-baseline.ts";

test("grade report: the 'If nothing changed' column shows only when the grade has a baseline", () => {
  assert.equal(hasBaseline([{ baseline: 42 }, { baseline: null }]), true, "a null baseline (no value in that world) still shows the column");
  assert.equal(hasBaseline([{}, {}]), false);
  assert.equal(baselineNote({ version: 3, goals: [{ baseline: 10 }] as never }, 3), null);
  // computeBaseline returns null for a run on an older scenario version: goals carry no baseline at all.
  assert.match(baselineNote({ version: 3, goals: [{}] as never }, 4)!, /updated since this run/);
  assert.match(baselineNote({ version: 4, goals: [{}] as never }, 4)!, /targets only/);
});
