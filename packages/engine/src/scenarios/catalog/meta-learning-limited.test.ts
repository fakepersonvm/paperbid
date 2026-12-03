import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorkspace, query } from "../../core/engine.ts";
import { metaLearningLimited } from "./meta-learning-limited.ts";

test("Stuck in Learning limited: the volume goal says what it measures, with a unit, and the brief states the math", () => {
  const exit = metaLearningLimited.goals.find((g) => g.id === "exit")!;
  assert.equal(exit.label, "50+ purchases in the last 7 days");
  assert.equal(exit.unit, "purchases");
  assert.ok((metaLearningLimited.brief.facts ?? []).some((f) => /\$70 per purchase/.test(f.value)));
  const s = createWorkspace();
  const got = query<{ goals: { id: string; unit: string | null }[] }>(s, "scenario.get", { scenarioId: metaLearningLimited.id });
  assert.equal(got.goals.find((g) => g.id === "exit")!.unit, "purchases");
  const cat = query<Array<{ id: string; goals: { id: string; unit: string | null }[] }>>(s, "scenario.catalog", {});
  assert.equal(cat.find((x) => x.id === metaLearningLimited.id)!.goals.find((g) => g.id === "exit")!.unit, "purchases");
});
