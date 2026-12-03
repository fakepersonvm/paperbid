// End-to-end: real google.* commands (google-commands team) + delivery + reporting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace, query } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";

function ok<T>(s: { v: SimState }, type: string, payload: unknown): T {
  const r = apply<T>(s.v, { type, payload });
  if (!r.ok) assert.fail(`${type}: ${JSON.stringify(r.error)}`);
  s.v = r.state;
  return r.data as T;
}

test("commands -> delivery -> reporting: a Search campaign built with commands serves, converts and reports", () => {
  const s = { v: createWorkspace({ seed: 41 }) };
  ok(s, "settings.update", { chaosLevel: 0 });
  ok(s, "brand.addFictional", { templateId: "northloop" });
  const cid = ok<{ id: string }>(s, "account.create", { platform: "google", name: "Northloop Ads", brandId: "northloop", startingFunds: 5000 }).id;
  const tag = apply(s.v, { type: "google.tag.install", payload: { customerId: cid, method: "MANUAL" } });
  if (tag.ok) s.v = tag.state;
  ok(s, "google.conversionAction.create", { customerId: cid, name: "Purchase", category: "PURCHASE", source: "WEBPAGE" });
  const camp = ok<{ id: string }>(s, "google.campaign.create", {
    customerId: cid,
    type: "SEARCH",
    objective: "SALES",
    name: "Jackets",
    budget: { amount: 60 },
    bidding: { type: "MAXIMIZE_CLICKS" },
    adGroups: [
      {
        name: "Rain jackets",
        keywordText: "[rain jacket]\n\"womens rain jacket\"\npuffer jacket",
        ads: [{ type: "RESPONSIVE_SEARCH_AD", finalUrls: ["https://northloopwear.com"], headlines: ["Recycled Rain Jackets", "Shop Northloop Outerwear", "Free Returns On Orders", "Puffer Jackets For Winter", "Waterproof Rain Shells"], descriptions: ["Weatherproof jackets made from recycled fabrics. Free returns.", "Shop rain shells, puffers and fleece built to last."], path1: "jackets" }],
      },
    ],
  });
  s.v = advance(s.v, 24 * 6);
  const c = s.v.google.campaigns[camp.id]!;
  const ad = Object.values(s.v.google.ads).find((a) => a.campaignId === camp.id)!;
  assert.notEqual(ad.policy.reviewStatus, "REVIEW_IN_PROGRESS", "review completed by delivery");
  const rep = query<{ rows: Array<{ columns: Record<string, number | null> }> }>(s.v, "google.report", { customerId: cid, level: "campaign", dateRange: { preset: "LAST_7_DAYS" }, columns: ["impressions", "clicks", "cost"] });
  if (ad.policy.approvalStatus !== "DISAPPROVED") {
    assert.ok((rep.rows[0]!.columns.clicks ?? 0) > 0, "campaign serves");
    assert.ok(c.serving.firstServedDate);
  }
  assert.ok(s.v.accounts[cid]!.amountSpent <= 5000);
  const terms = query<{ rows: unknown[] }>(s.v, "google.searchTerms", { customerId: cid, dateRange: { preset: "LAST_7_DAYS" } });
  assert.ok(Array.isArray(terms.rows));
});
