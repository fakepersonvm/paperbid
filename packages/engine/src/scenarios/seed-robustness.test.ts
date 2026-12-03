// OWNER: scenarios team. Root fixes behind the clean seed sweep (seed-sweep.test.ts): each one is pinned here so a
// later retune can't quietly bring a misgrade back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAYTHROUGHS, finish, startScenario } from "./test-playthroughs.ts";
import { buildScenarioWorld } from "./build.ts";
import { getScenario } from "./index.ts";

const settings = { chaosLevel: 0 as const, reportingDelay: true, coaching: false };

test("first Sales campaign: the objective check is required, so a Traffic campaign can't pass on a lucky seed", () => {
  const def = getScenario("meta-first-sales-campaign")!;
  assert.equal(def.rubric.find((r) => r.id === "objective")!.required, true);
  const bad = startScenario(def.id, 33);
  PLAYTHROUGHS[def.id]!.bad(bad);
  const g = finish(bad);
  assert.equal(g.passed, false, `seed 33 bad run: ${g.overall}`);
  assert.ok(g.overall < (def.passScore ?? 70));
  assert.match(g.verdict, /can't pass without: Sales objective optimizing for Purchase/);
});

test("quiet market: scenarios whose brief says the market didn't change have no competitor events on any seed", () => {
  for (const id of ["meta-cpa-spike-after-edits", "meta-scaling-without-reset"]) {
    const def = getScenario(id)!;
    assert.equal(def.setup.quietMarket, true, id);
    for (const seed of [def.setup.seed, 2, 22, 55]) {
      const { state } = buildScenarioWorld(def, { id: "t", name: "t", settings, seed });
      const m = state.brands[def.brandTemplateId]!.market!;
      assert.equal(m.quiet, true);
      assert.deepEqual(m.events, [], `${id} seed ${seed}`);
      assert.ok(m.history.length > 10, "the calendar and the daily walk still run");
    }
  }
  // Other scenarios keep a live market.
  const live = getScenario("meta-advantage-plus-vs-manual")!;
  const events = [11, 22, 33, 44].flatMap((seed) => buildScenarioWorld(live, { id: "t", name: "t", settings, seed }).state.brands[live.brandTemplateId]!.market!.events);
  assert.ok(events.length > 0);
});

test("Advantage+ vs manual: 'Moved the budget to the winner' follows the A/B test, even when the manual setup wins", () => {
  const def = getScenario("meta-advantage-plus-vs-manual")!;
  // Seed 44: the manual campaign wins the test with 82% confidence.
  const p = startScenario(def.id, 44);
  PLAYTHROUGHS[def.id]!.good(p);
  const g = finish(p);
  const decided = g.checks.find((c) => c.id === "decided")!;
  assert.match(decided.detail, /on the manual campaign \(the A\/B test picked "Manual"\)/);
  assert.equal(decided.score, 1);
  assert.ok(g.passed, `good run on seed 44: ${g.overall}`);
  // Leaving the money on Advantage+ after the manual side won is not acting on the result.
  const q = startScenario(def.id, 44);
  const r = q.ok<{ campaignId: string; adSetId: string }>("meta.campaign.createWithChildren", {
    accountId: q.refs.meta,
    campaign: { objective: "OUTCOME_SALES", name: "Advantage+ Sales", advantagePlusSetup: true, budget: { type: "DAILY", amount: 150 } },
    adSet: { name: "Advantage+ audience", conversionEvent: { datasetId: q.refs.metaDataset, eventName: "Purchase" } },
    ad: { name: "Hero", creative: { media: [{ kind: "image", id: q.refs.img_hero }], primaryTexts: ["Rain shells that survive a Portland winter, made from 38 recycled bottles each. Free returns, always."], headlines: ["Waterproof. Recycled. Yours."], destination: { url: "https://northloopwear.com/rain" } } },
  });
  q.ok("meta.ad.create", { adSetId: r.adSetId, name: "Lifestyle", creative: { media: [{ kind: "image", id: q.refs.img_lifestyle }], primaryTexts: ["\"Wore it on a 9-day trek in Patagonia. Bone dry.\" - Maya R., verified buyer"], headlines: ["Free Returns on Every Order"], destination: { url: "https://northloopwear.com" } } });
  q.ok("meta.entities.setStatus", { level: "adset", ids: [q.refs.adSet2, q.refs.adSet3], status: "PAUSED" });
  q.ok("meta.adset.update", { adSetId: q.refs.adSet1, changes: { budget: { type: "DAILY", amount: 150 } } });
  const end = new Date(Date.parse(q.s.now) + 10 * 86_400_000).toISOString();
  q.ok("meta.experiment.create", { accountId: q.refs.meta, name: "Advantage+ vs manual", type: "AB_TEST", variable: "CAMPAIGN_COMPARISON", cells: [{ name: "Manual", campaignIds: [q.refs.campaign] }, { name: "Advantage+", campaignIds: [r.campaignId] }], keyMetric: "cost_per_purchase", startTime: q.s.now, endTime: end });
  q.days(11);
  q.ok("meta.entities.setStatus", { level: "campaign", ids: [q.refs.campaign], status: "PAUSED" });
  q.days(def.timeLimitDays);
  const wrong = finish(q).checks.find((c) => c.id === "decided")!;
  assert.match(wrong.detail, /the A\/B test picked "Manual"/);
  assert.equal(wrong.score, 0, wrong.detail);
});

test("Advantage+ vs manual: when the A/B test is too close to call, either setup counts as acting on it", () => {
  // Seed 113: the test ends with no winner (72% / 28%). The good playthrough keeps the proven manual setup.
  const def = getScenario("meta-advantage-plus-vs-manual")!;
  const p = startScenario(def.id, 113);
  PLAYTHROUGHS[def.id]!.good(p);
  const g = finish(p);
  const decided = g.checks.find((c) => c.id === "decided")!;
  assert.match(decided.detail, /too close to call/);
  assert.equal(decided.score, 1);
  assert.ok(g.passed, `${g.overall}`);
});
