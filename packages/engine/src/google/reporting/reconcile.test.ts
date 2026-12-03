// OWNER: google-delivery. Report reconciliation: the search terms report (listed terms + "Other search terms")
// partitions the keyword report, which is a subset of the campaign totals (search partners, PMax / DSA traffic and
// keywordless AI Max matches aren't keyword rows). Mirrors https://support.google.com/google-ads/answer/2472708.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, query } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";
import { addSearchCampaign, workspaceWithGoogle } from "../delivery/fixtures.ts";

interface Rep {
  rows: Array<{ entity: Record<string, unknown>; metrics: Record<string, number> }>;
  totals: { metrics: Record<string, number> };
}
interface Terms {
  rows: Array<{ searchTerm: string; criterionId: string | null; source: string; metrics: Record<string, number> }>;
  other: { metrics: Record<string, number> } | null;
  totals: { metrics: Record<string, number> };
}

function world(seed: number, aiMax: boolean, days: number): { s: SimState; customerId: string; campaignId: string } {
  const { state, customerId } = workspaceWithGoogle({ seed });
  const a = addSearchCampaign(state, customerId, { name: "Jackets", budget: 90, bidding: "MAXIMIZE_CONVERSIONS", aiMax, partners: true });
  addSearchCampaign(state, customerId, { name: "Basics", budget: 30, bidding: "MANUAL_CPC", keywords: [{ text: "joggers", matchType: "PHRASE" }, { text: "hoodie", matchType: "BROAD" }] });
  return { s: advance(state, 24 * days), customerId, campaignId: a.campaignId };
}

const KEYS = ["impressions", "clicks", "spend"] as const;

for (const [seed, aiMax, days, preset] of [[41, false, 9, "LAST_7_DAYS"], [42, true, 9, "LAST_7_DAYS"], [43, true, 50, "LAST_30_DAYS"]] as const) {
  test(`search terms + Other == keyword totals <= campaign totals (seed ${seed}, AI Max ${aiMax}, ${preset})`, () => {
    const { s, customerId, campaignId } = world(seed, aiMax, days);
    const dateRange = { preset };
    const terms = query<Terms>(s, "google.searchTerms", { customerId, campaignId, dateRange, limit: 5000 });
    const kw = query<Rep>(s, "google.report", { customerId, level: "keyword", campaignIds: [campaignId], dateRange, columns: ["impressions", "clicks", "cost"] });
    const camp = query<Rep>(s, "google.report", { customerId, level: "campaign", ids: [campaignId], dateRange, columns: ["impressions", "clicks", "cost"] });
    // Keyword-matched terms only (AI Max keywordless terms have no keyword and aren't in the keyword report).
    const kwTerms: Record<string, number> = { impressions: 0, clicks: 0, spend: 0 };
    const allTerms: Record<string, number> = { impressions: 0, clicks: 0, spend: 0 };
    for (const r of terms.rows) for (const k of KEYS) {
      allTerms[k]! += r.metrics[k] ?? 0;
      if (r.source !== "AI_MAX_KEYWORDLESS") kwTerms[k]! += r.metrics[k] ?? 0;
    }
    for (const k of KEYS) allTerms[k]! += terms.other?.metrics[k] ?? 0;
    const kwTot = kw.totals.metrics;
    const campTot = camp.rows[0]!.metrics;
    assert.ok((kwTot.impressions ?? 0) > 100, "has keyword traffic");
    for (const k of KEYS) {
      const eps = k === "spend" ? 0.011 : 0.5;
      assert.ok(allTerms[k]! <= (campTot[k] ?? 0) + eps, `${k}: terms ${allTerms[k]} > campaign ${campTot[k]}`);
      assert.ok((kwTot[k] ?? 0) <= (campTot[k] ?? 0) + eps, `${k}: keywords ${kwTot[k]} > campaign ${campTot[k]}`);
      // Keywordless AI Max matches report on the keyword report's "AI Max" row, so the partition holds with AI Max on too.
      assert.ok(Math.abs(allTerms[k]! - (kwTot[k] ?? 0)) <= eps, `${k}: terms+other ${allTerms[k]} != keywords ${kwTot[k]}`);
      assert.ok(kwTerms[k]! <= (kwTot[k] ?? 0) + eps, `${k}: keyword terms ${kwTerms[k]} > keywords ${kwTot[k]}`);
    }
    // Terms totals scorecard equals listed rows + Other.
    for (const k of KEYS) assert.ok(Math.abs((terms.totals.metrics[k] ?? 0) - allTerms[k]!) <= (k === "spend" ? 0.011 : 0.5), `${k} totals`);
  });
}
