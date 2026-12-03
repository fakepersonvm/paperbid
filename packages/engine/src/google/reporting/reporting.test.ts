import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, query } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";
import { addSearchCampaign, workspaceWithGoogle } from "../delivery/fixtures.ts";
import { compileFormula, resolveRange } from "./metrics.ts";

interface Rep {
  rows: Array<{ entity: Record<string, unknown>; segments: Record<string, string>; metrics: Record<string, number>; columns: Record<string, number | string | null>; compare?: { change: Record<string, number | null> } }>;
  totals: { metrics: Record<string, number>; columns: Record<string, number | null> };
  totalRows: number;
}

let cached: { s: SimState; customerId: string; campaignId: string; keywordIds: string[] } | null = null;
function world() {
  if (cached) return cached;
  const { state, customerId } = workspaceWithGoogle({ seed: 31 });
  const a = addSearchCampaign(state, customerId, { name: "Jackets", budget: 120, bidding: "MAXIMIZE_CONVERSIONS", aiMax: true });
  addSearchCampaign(state, customerId, { name: "Basics", budget: 40, bidding: "MANUAL_CPC", keywords: [{ text: "joggers", matchType: "PHRASE" }, { text: "hoodie", matchType: "BROAD" }] });
  const s = advance(state, 24 * 16);
  cached = { s, customerId, campaignId: a.campaignId, keywordIds: a.keywordIds };
  return cached;
}

test("date presets: Last 7 days excludes today; Today/Yesterday", () => {
  const { state } = workspaceWithGoogle();
  const r7 = resolveRange(state, { preset: "LAST_7_DAYS" });
  assert.equal(r7.to < state.now.slice(0, 10), true);
  assert.equal(resolveRange(state, { preset: "TODAY" }).from, state.now.slice(0, 10));
  const c = resolveRange(state, { from: "2026-12-05", to: "2026-12-01" });
  assert.equal(c.from, "2026-12-01");
});

test("column formulas: ratios, money and divide-by-zero", () => {
  assert.equal(compileFormula("clicks / impressions")({ clicks: 5, impressions: 100 }), 0.05);
  assert.equal(compileFormula("spend / impressions * 1000")({ spend: 2, impressions: 1000 }), 2);
  assert.equal(compileFormula("spend / conversions")({ spend: 2 }), null);
  assert.equal(compileFormula("(a + b) / c")({ a: 1, b: 3, c: 2 }), 2);
});

test("campaign report: rows, totals equal the sum of rows, default columns", () => {
  const { s, customerId } = world();
  const rep = query<Rep>(s, "google.report", { customerId, level: "campaign", dateRange: { preset: "LAST_14_DAYS" } });
  assert.equal(rep.rows.length, 2);
  const costSum = rep.rows.reduce((a, r) => a + (r.metrics.spend ?? 0), 0);
  assert.ok(Math.abs(costSum - (rep.totals.metrics.spend ?? 0)) < 0.05);
  for (const r of rep.rows) {
    assert.ok("status" in r.columns && "budget" in r.columns && "cost" in r.columns);
    assert.ok(typeof r.entity.statusLabel === "string");
  }
});

test("device segment partitions campaign totals", () => {
  const { s, customerId, campaignId } = world();
  const base = query<Rep>(s, "google.report", { customerId, level: "campaign", ids: [campaignId], dateRange: { preset: "LAST_14_DAYS" }, columns: ["impressions", "clicks", "cost"] });
  const dev = query<Rep>(s, "google.report", { customerId, level: "campaign", ids: [campaignId], dateRange: { preset: "LAST_14_DAYS" }, segments: ["device"], columns: ["impressions", "clicks", "cost"] });
  const sumBy = (k: string) => dev.rows.reduce((a, r) => a + (r.metrics[k] ?? 0), 0);
  assert.ok(dev.rows.length >= 2);
  assert.ok(Math.abs(sumBy("impressions") - base.rows[0]!.metrics.impressions!) <= 1);
  assert.ok(Math.abs(sumBy("spend") - base.rows[0]!.metrics.spend!) < 0.1);
});

test("network segment: Google search + search partners add up to totals", () => {
  const { s, customerId, campaignId } = world();
  const base = query<Rep>(s, "google.report", { customerId, level: "campaign", ids: [campaignId], dateRange: { preset: "LAST_14_DAYS" }, columns: ["impressions"] });
  const net = query<Rep>(s, "google.report", { customerId, level: "campaign", ids: [campaignId], dateRange: { preset: "LAST_14_DAYS" }, segments: ["network"], columns: ["impressions"] });
  const nets = net.rows.map((r) => r.segments.network);
  assert.ok(nets.includes("SEARCH") && nets.includes("SEARCH_PARTNERS"));
  const tot = net.rows.reduce((a, r) => a + (r.metrics.impressions ?? 0), 0);
  assert.ok(Math.abs(tot - base.rows[0]!.metrics.impressions!) <= 2);
});

test("daily segment, compare and sort/filter", () => {
  const { s, customerId } = world();
  const daily = query<Rep>(s, "google.report", { customerId, level: "account", dateRange: { preset: "LAST_7_DAYS" }, segments: ["day"], columns: ["cost"] });
  assert.equal(daily.rows.length, 7);
  const cmp = query<Rep>(s, "google.report", { customerId, level: "campaign", dateRange: { preset: "LAST_7_DAYS" }, compare: { preset: "PREVIOUS_PERIOD" }, columns: ["cost", "clicks"] });
  assert.ok(cmp.rows.every((r) => r.compare && "cost" in r.compare.change));
  const f = query<Rep>(s, "google.report", { customerId, level: "campaign", dateRange: { preset: "LAST_7_DAYS" }, columns: ["cost"], filters: [{ column: "cost", operator: ">", value: 1_000_000 }] });
  assert.equal(f.rows.length, 0);
  const sorted = query<Rep>(s, "google.report", { customerId, level: "keyword", dateRange: { preset: "LAST_14_DAYS" }, sort: { column: "clicks", direction: "asc" } });
  const clicks = sorted.rows.map((r) => (r.columns.clicks as number | null) ?? -1);
  assert.deepEqual(clicks, [...clicks].sort((a, b) => a - b));
});

test("keyword report shows Quality Score columns and an AI Max row", () => {
  // Own world: keywordless AI Max traffic is marginal when a second campaign competes for the same queries.
  const { state, customerId } = workspaceWithGoogle({ seed: 31 });
  const { campaignId } = addSearchCampaign(state, customerId, { name: "Jackets", budget: 120, bidding: "MAXIMIZE_CONVERSIONS", aiMax: true });
  const s = advance(state, 24 * 16);
  const rep = query<Rep>(s, "google.report", { customerId, level: "keyword", campaignIds: [campaignId], dateRange: { preset: "LAST_14_DAYS" } });
  assert.ok(rep.rows.some((r) => r.entity.id === "AI_MAX"), "AI Max summary row");
  const kw = rep.rows.find((r) => r.entity.id !== "AI_MAX")!;
  assert.ok("qualityScore" in kw.columns && "firstPageBid" in kw.columns);
});

test("impression share is hidden for the most recent days and shown for older ones", () => {
  const { s, customerId, campaignId } = world();
  const today = s.now.slice(0, 10);
  const recent = query<Rep>(s, "google.report", { customerId, level: "campaign", ids: [campaignId], dateRange: { preset: "YESTERDAY" }, columns: ["searchImprShare"] });
  assert.equal(recent.rows[0]!.columns.searchImprShare, null);
  const older = query<Rep>(s, "google.report", { customerId, level: "campaign", ids: [campaignId], dateRange: { from: "2026-12-01", to: "2026-12-07" }, columns: ["searchImprShare", "searchLostIsBudget", "searchLostIsRank"] });
  const is = older.rows[0]!.columns;
  assert.ok(typeof is.searchImprShare === "number" && is.searchImprShare > 0 && is.searchImprShare <= 1);
  const tot = (is.searchImprShare as number) + (is.searchLostIsBudget as number) + (is.searchLostIsRank as number);
  assert.ok(Math.abs(tot - 1) < 0.02, `IS + lost budget + lost rank = 100% (${tot})`);
  void today;
});

test("search terms report and auction insights", () => {
  const { s, customerId, campaignId } = world();
  const st = query<{ rows: Array<{ searchTerm: string; matchTypeLabel: string; addedExcluded: string; columns: Record<string, number | null> }>; other: unknown }>(s, "google.searchTerms", { customerId, campaignId, dateRange: { preset: "LAST_14_DAYS" } });
  assert.ok(st.rows.length > 3);
  assert.ok(st.rows.some((r) => r.matchTypeLabel === "AI Max" || r.matchTypeLabel === "Broad match"));
  assert.ok(st.rows.some((r) => r.addedExcluded === "ADDED"));
  const ai = query<{ rows: Array<{ domain: string; metrics: Record<string, number | null> }> }>(s, "google.auctionInsights", { customerId, campaignId, dateRange: { preset: "LAST_14_DAYS" } });
  assert.equal(ai.rows[0]!.domain, "You");
  assert.ok(ai.rows.length >= 3);
  for (const r of ai.rows) for (const v of Object.values(r.metrics)) if (v !== null) assert.ok(v >= 0 && v <= 1);
});

test("derived dimensions (demographics, locations) partition totals", () => {
  const { s, customerId, campaignId } = world();
  const base = query<Rep>(s, "google.report", { customerId, level: "campaign", ids: [campaignId], dateRange: { preset: "LAST_14_DAYS" }, columns: ["impressions"] });
  const demo = query<Rep>(s, "google.report", { customerId, level: "demographic", campaignIds: [campaignId], dateRange: { preset: "LAST_14_DAYS" }, columns: ["impressions"] });
  const ages = demo.rows.filter((r) => r.entity.dimension === "age").reduce((a, r) => a + (r.metrics.impressions ?? 0), 0);
  assert.ok(Math.abs(ages - base.rows[0]!.metrics.impressions!) / base.rows[0]!.metrics.impressions! < 0.15);
  const loc = query<Rep>(s, "google.report", { customerId, level: "location", campaignIds: [campaignId], dateRange: { preset: "LAST_14_DAYS" }, columns: ["impressions"] });
  assert.equal(loc.rows[0]!.entity.name, "United States");
});

test("overview, timeseries, pacing and ad preview", () => {
  const { s, customerId } = world();
  const ov = query<{ summary: Record<string, number | null>; topCampaigns: unknown[]; optimizationScore: number | null }>(s, "google.overview", { customerId, dateRange: { preset: "LAST_7_DAYS" } });
  assert.ok((ov.summary.clicks ?? 0) > 0 && ov.topCampaigns.length > 0 && ov.optimizationScore !== null);
  const ts = query<{ points: Array<{ x: string; values: Record<string, number | null> }> }>(s, "google.timeseries", { customerId, dateRange: { preset: "LAST_14_DAYS" }, metrics: ["cost"] });
  assert.equal(ts.points.length, 14);
  const pacing = query<{ budgets: Array<{ dailyMax: number; amount: number; spentThisMonth: number; monthlyLimit: number }> }>(s, "google.budget.pacing", { customerId });
  for (const b of pacing.budgets) {
    assert.equal(b.dailyMax, b.amount * 2);
    assert.ok(b.spentThisMonth <= b.monthlyLimit + 0.01);
  }
  const ap = query<{ status: string }>(s, "google.adPreview", { customerId, query: "joggers" });
  assert.ok(["SHOWING", "NOT_SHOWING"].includes(ap.status));
  const none = query<{ status: string; reasons: Array<{ code: string }> }>(s, "google.adPreview", { customerId, query: "car insurance quotes" });
  assert.equal(none.status, "NOT_SHOWING");
  assert.equal(none.reasons[0]!.code, "NO_MATCHING_KEYWORD");
});
