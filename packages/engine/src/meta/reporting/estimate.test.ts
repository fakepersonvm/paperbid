import { test } from "node:test";
import assert from "node:assert/strict";
import { query } from "../../core/engine.ts";
import { kitAccount, kitDataset, kitTree } from "../delivery/testkit.ts";

interface Est { available: boolean; resultLabel: string; results: { lower: number; upper: number } | null; costPerResult: { lower: number; upper: number } | null }

test("meta.estimate.dailyResults names results like Ads Manager and shows diminishing returns", () => {
  const k = kitAccount();
  kitDataset(k);
  const t = kitTree(k, { eventName: "AddToCart", budget: { type: "DAILY", amount: 150 } });
  const id = t.adSets[0]!.id;
  const at150 = query<Est>(k.state, "meta.estimate.dailyResults", { adSetId: id });
  assert.equal(at150.resultLabel, "Website adds to cart");
  const purchase = query<Est>(k.state, "meta.estimate.dailyResults", { adSetId: id, adSet: { conversionEvent: { datasetId: k.state.meta.accounts[k.accountId]!.defaultDatasetId, eventName: "Purchase" } } });
  assert.equal(purchase.resultLabel, "Website purchases");
  const at600 = query<Est>(k.state, "meta.estimate.dailyResults", { adSetId: id, adSet: { budget: { type: "DAILY", amount: 600 } } });
  assert.ok(at600.costPerResult!.upper > at150.costPerResult!.upper * 1.2, `${at600.costPerResult!.upper} vs ${at150.costPerResult!.upper}`);
  assert.ok(at600.results!.upper < at150.results!.upper * 4);
});
