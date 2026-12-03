// OWNER: scenarios team. "Moved the budget to the winner": only the learner's Advantage+ vs manual comparison can be
// too close to call; an unrelated inconclusive test (a creative test, say) says nothing about which setup won.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startScenario } from "../test-playthroughs.ts";
import { learnerLog } from "../grade.ts";
import { evalMetric } from "../metrics.ts";
import type { CheckContext, CheckSpec } from "../types.ts";
import { decided, metaAdvantageVsManual as def } from "./meta-advantage-vs-manual.ts";

const evaluate = (decided as Extract<CheckSpec, { type: "custom" }>).evaluate;

test("advantage vs manual: an unrelated inconclusive creative test does not trigger the lenient 'too close to call' path", () => {
  const p = startScenario(def.id);
  const plus = p.ok<{ campaignId: string; adSetId: string }>("meta.campaign.createWithChildren", {
    accountId: p.refs.meta,
    campaign: { objective: "OUTCOME_SALES", name: "Advantage+ Sales", advantagePlusSetup: true, budget: { type: "DAILY", amount: 150 } },
    adSet: { name: "Advantage+ audience", conversionEvent: { datasetId: p.refs.metaDataset, eventName: "Purchase" } },
    ad: { name: "Hero", creative: { media: [{ kind: "image", id: p.refs.img_hero }], primaryTexts: ["Rain shells made from recycled bottles. Free returns."], headlines: ["Waterproof. Recycled."], destination: { url: "https://northloopwear.com/rain" } } },
  });
  // A creative test inside the manual campaign: nothing to do with Advantage+ vs manual.
  const end = new Date(Date.parse(p.s.now) + 2 * 86_400_000).toISOString();
  const exp = p.ok<{ id: string }>("meta.experiment.create", { accountId: p.refs.meta, name: "Creative test", type: "AB_TEST", variable: "CREATIVE", cells: [{ adSetIds: [p.refs.adSet2] }, { adSetIds: [p.refs.adSet3] }], keyMetric: "cost_per_purchase", startTime: p.s.now, endTime: end });
  p.days(4);
  const e = p.s.meta.experiments[exp.id]!;
  // Force it inconclusive and finished, whatever this seed produced.
  e.results = { updatedAt: p.s.now, perCell: e.results?.perCell ?? {}, winProbability: e.results?.winProbability ?? {}, winnerCellId: null, lift: null };
  e.endTime = end;
  const run = p.s.scenario!;
  const ctx = (): CheckContext => ({ state: p.s, run, def, truth: true, metric: (ref) => evalMetric(p.s, run, ref, true), commands: (o) => learnerLog(p.s, run, o?.includeFailed ?? false) });

  const unrelated = evaluate(ctx());
  assert.doesNotMatch(unrelated.detail ?? "", /too close to call/, unrelated.detail);

  // The same inconclusive result on a campaign comparison of the manual campaign vs Advantage+ does count.
  e.variable = "CAMPAIGN_COMPARISON";
  e.cells = [
    { ...e.cells[0]!, campaignIds: [p.refs.campaign!], adSetIds: [] },
    { ...e.cells[1]!, campaignIds: [plus.campaignId], adSetIds: [] },
  ];
  const comparison = evaluate(ctx());
  assert.match(comparison.detail ?? "", /too close to call/, comparison.detail);

  // A campaign comparison that leaves out Advantage+ (two manual cells) doesn't.
  e.cells = [
    { ...e.cells[0]!, campaignIds: [], adSetIds: [p.refs.adSet2!] },
    { ...e.cells[1]!, campaignIds: [], adSetIds: [p.refs.adSet3!] },
  ];
  assert.doesNotMatch(evaluate(ctx()).detail ?? "", /too close to call/);
});
