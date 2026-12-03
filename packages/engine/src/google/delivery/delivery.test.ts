import { test } from "node:test";
import assert from "node:assert/strict";
import { packState } from "../../core/pack.ts";
import { advance, query } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";
import { addDays } from "../../core/time.ts";
import { createRng } from "../../core/rng.ts";
import { evalLadder, auctionField } from "./auction.ts";
import { addMediaCampaign, addMerchant, addPmaxCampaign, addSearchCampaign, workspaceWithGoogle } from "./fixtures.ts";
import { keywordMatches, negativeBlocks, searchTermMatchType } from "./matching.ts";
import { campaignRt, budgetRt } from "./util.ts";
import { visibleMetrics } from "../reporting/metrics.ts";
import { getPlan } from "./plan.ts";
import { fullBrand } from "./context.ts";

const googleRows = (s: SimState) => s.stats.filter((r) => r.platform === "google");
const baseRows = (s: SimState) => googleRows(s).filter((r) => (r.keys?.grain ?? "base") === "base" && !r.segment);
const sum = (rows: SimState["stats"], k: string) => rows.reduce((a, r) => a + (r.metrics[k] ?? 0), 0);

test("deterministic: same seed and inputs give identical worlds", () => {
  const run = (seed: number) => {
    const { state, customerId } = workspaceWithGoogle({ seed });
    addSearchCampaign(state, customerId, { budget: 60, bidding: "MAXIMIZE_CLICKS", aiMax: true });
    addSearchCampaign(state, customerId, { budget: 40, bidding: "MANUAL_CPC" });
    return JSON.stringify(advance(state, 24 * 4));
  };
  assert.equal(run(11), run(11));
  assert.notEqual(run(11), run(12));
});

test("deterministic across save/load boundaries (advancing in steps equals one advance)", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 5 });
  addSearchCampaign(state, customerId, { budget: 50, bidding: "MAXIMIZE_CONVERSIONS" });
  const a = advance(state, 72);
  let b = state;
  for (let i = 0; i < 6; i++) b = advance(structuredClone(b), 12);
  assert.equal(JSON.stringify(a.stats), JSON.stringify(b.stats));
  assert.equal(a.accounts[customerId]!.amountSpent, b.accounts[customerId]!.amountSpent);
});

test("budget invariants: never above 2x daily, never above the monthly limit, spend matches account charges", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 3 });
  const a = addSearchCampaign(state, customerId, { budget: 25, bidding: "MAXIMIZE_CONVERSIONS" });
  const b = addSearchCampaign(state, customerId, { budget: 15, bidding: "MANUAL_CPC", adGroupCpc: 3 });
  const s = advance(state, 24 * 40);
  for (const id of [a.campaignId, b.campaignId]) {
    const c = s.google.campaigns[id]!;
    const amount = s.google.budgets[c.budgetId]!.amount!;
    const byDay = new Map<string, number>();
    for (const r of baseRows(s).filter((r) => r.campaignId === id)) byDay.set(r.date, (byDay.get(r.date) ?? 0) + (r.metrics.spend ?? 0));
    for (const [d, v] of byDay) assert.ok(v <= amount * 2 + 0.05, `${d}: ${v} > 2x ${amount}`);
    const byMonth = new Map<string, number>();
    for (const [d, v] of byDay) byMonth.set(d.slice(0, 7), (byMonth.get(d.slice(0, 7)) ?? 0) + v);
    for (const [m, v] of byMonth) assert.ok(v <= amount * 30.4 + 0.5, `${m}: ${v} > 30.4x`);
  }
  const spent = sum(baseRows(s), "spend");
  assert.ok(Math.abs(spent - s.accounts[customerId]!.amountSpent) < 1, `stats ${spent} vs account ${s.accounts[customerId]!.amountSpent}`);
});

test("account balance: spend stops at $0 and the account becomes unsettled", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 4, funds: 30 });
  addSearchCampaign(state, customerId, { budget: 100, bidding: "MAXIMIZE_CLICKS" });
  const s = advance(state, 24 * 5);
  const acct = s.accounts[customerId]!;
  assert.ok(acct.amountSpent <= 30 + 1e-9, `spent ${acct.amountSpent}`);
  assert.ok(acct.balance >= -1e-9);
  assert.equal(acct.status, "unsettled");
  const c = Object.values(s.google.campaigns)[0]!;
  assert.ok(c.serving.blockers.includes("ACCOUNT_OUT_OF_FUNDS"));
  assert.ok(sum(baseRows(s), "spend") <= 30.01);
});

test("account spending limit is respected", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 8 });
  state.accounts[customerId]!.spendCap = 45;
  addSearchCampaign(state, customerId, { budget: 100, bidding: "MAXIMIZE_CLICKS" });
  const s = advance(state, 24 * 4);
  assert.ok(s.accounts[customerId]!.amountSpent <= 45 + 1e-9);
});

test("auction ladder: show rate and price ratio behave like a second-price auction", () => {
  const { state } = workspaceWithGoogle({ seed: 2 });
  const brand = fullBrand(Object.values(state.brands)[0]!);
  const field = auctionField(state, brand, state.now.slice(0, 10));
  for (const l of field.ladders) {
    let prev = -1;
    for (const x of [0.05, 0.2, 0.5, 1, 2, 4, 8]) {
      const o = evalLadder(l, x);
      assert.ok(o.show >= prev - 0.05, `show monotonic tier ${l.tier}`);
      prev = o.show;
      assert.ok(o.rho > 0 && o.rho <= 1, "you never pay more than your bid");
      assert.ok(o.top <= o.show + 1e-9 && o.abs <= o.top + 1e-9);
    }
    assert.ok(evalLadder(l, 0.05).show < 0.2, "very low Ad Rank rarely shows (threshold)");
    assert.ok(evalLadder(l, 10).show > 0.95);
  }
  assert.ok(field.rivals.length >= 3 && field.rivals.every((r) => r.domain.endsWith(".com")));
});

test("actual CPC never exceeds max CPC; higher bids win more impressions", () => {
  const run = (bid: number) => {
    const { state, customerId } = workspaceWithGoogle({ seed: 21 });
    const r = addSearchCampaign(state, customerId, { budget: 1000, bidding: "MANUAL_CPC", adGroupCpc: bid, keywords: [{ text: "rain jacket", matchType: "EXACT" }] });
    const s = advance(state, 24 * 3);
    const rows = googleRows(s).filter((x) => x.keys?.grain === "keyword" && x.keys.criterionId === r.keywordIds[0]);
    return { impr: sum(rows, "impressions"), clicks: sum(rows, "clicks") - sum(rows, "invalid_clicks"), cost: sum(rows, "spend") };
  };
  const low = run(0.4);
  const high = run(3);
  assert.ok(high.impr > low.impr, `${high.impr} > ${low.impr}`);
  assert.ok(high.cost / Math.max(1, high.clicks) <= 3 * 1.12, "avg CPC within max CPC (plus noise)");
  assert.ok(low.clicks === 0 || low.cost / low.clicks <= 0.4 * 1.12);
});

test("match types: labels, close variants, phrase order, negatives without close variants", () => {
  assert.equal(searchTermMatchType("rain jacket", "rain jacket", "EXACT"), "EXACT");
  assert.equal(searchTermMatchType("rain jackets", "rain jacket", "EXACT"), "EXACT_CLOSE_VARIANT");
  assert.equal(searchTermMatchType("womens rain jacket", "rain jacket", "PHRASE"), "PHRASE");
  assert.equal(searchTermMatchType("jacket for rain", "rain jacket", "PHRASE"), "PHRASE_CLOSE_VARIANT");
  assert.equal(searchTermMatchType("raincoat", "rain jacket", "BROAD"), "BROAD");
  // Negatives: broad = all terms any order, phrase = same order, exact = exactly; no plurals/close variants.
  assert.ok(negativeBlocks("free rain jacket", "free", "BROAD"));
  assert.ok(negativeBlocks("jacket rain cheap", "rain jacket", "BROAD"));
  assert.ok(!negativeBlocks("jacket rain cheap", "rain jacket", "PHRASE"));
  assert.ok(negativeBlocks("cheap rain jacket", "rain jacket", "PHRASE"));
  assert.ok(!negativeBlocks("cheap rain jacket", "rain jacket", "EXACT"));
  assert.ok(negativeBlocks("rain jacket", "rain jacket", "EXACT"));
  assert.ok(!negativeBlocks("rain jackets", "rain jacket", "EXACT"), "negatives don't match plurals");
  assert.ok(!negativeBlocks("jobs", "job", "BROAD"));
  const { state } = workspaceWithGoogle();
  const brand = fullBrand(Object.values(state.brands)[0]!);
  assert.ok(keywordMatches(brand, "rain jacket", "rain jacket", "EXACT"));
  assert.ok(!keywordMatches(brand, "rain jacket for hiking women", "rain jacket", "EXACT"));
  assert.ok(keywordMatches(brand, "rain jacket for hiking women", "rain jacket", "PHRASE"));
  assert.ok(!keywordMatches(brand, "jacket that keeps out rain", "rain jacket", "PHRASE"));
});

test("exact match keywords only get exact and close-variant search terms; negatives block queries", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 6 });
  addSearchCampaign(state, customerId, { budget: 300, bidding: "MANUAL_CPC", adGroupCpc: 2.5, keywords: [{ text: "rain jacket", matchType: "EXACT" }, { text: "puffer jacket", matchType: "BROAD" }], negatives: [{ text: "womens", matchType: "BROAD" }] });
  const s = advance(state, 24 * 4);
  const terms = googleRows(s).filter((r) => r.keys?.grain === "searchTerm");
  assert.ok(terms.length > 0);
  for (const r of terms) {
    if (r.keys!.searchTerm!.startsWith("(")) continue;
    if (r.keys!.matchType === "EXACT" || r.keys!.matchType === "EXACT_CLOSE_VARIANT") assert.ok(!r.keys!.searchTerm!.split(" ").includes("womens"));
    assert.ok(!r.keys!.searchTerm!.split(" ").includes("womens"), `negative "womens" should block ${r.keys!.searchTerm}`);
  }
  const kwTerms = terms.filter((r) => r.keys!.criterionId && s.google.adGroupCriteria[r.keys!.criterionId!]?.target.kind === "KEYWORD" && (s.google.adGroupCriteria[r.keys!.criterionId!]!.target as { matchType: string }).matchType === "EXACT");
  for (const r of kwTerms) assert.ok(r.keys!.matchType === "EXACT" || r.keys!.matchType === "EXACT_CLOSE_VARIANT", r.keys!.matchType);
  const broad = terms.filter((r) => r.keys!.matchType === "BROAD");
  assert.ok(broad.length > 0, "broad keyword expands to related searches");
});

test("Smart Bidding learning ends within 7 days", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 13 });
  const r = addSearchCampaign(state, customerId, { budget: 80, bidding: "MAXIMIZE_CONVERSIONS", learning: true });
  const s1 = advance(state, 24);
  const bs = s1.google.campaigns[r.campaignId]!.serving.bidStrategy;
  assert.ok(bs.status.startsWith("LEARNING"));
  assert.ok(bs.learningStartedAt && bs.learningEndsAt);
  assert.ok(Date.parse(bs.learningEndsAt!) - Date.parse(bs.learningStartedAt!) <= 7 * 86_400_000);
  const s2 = advance(s1, 24 * 8);
  assert.ok(!s2.google.campaigns[r.campaignId]!.serving.bidStrategy.status.startsWith("LEARNING"));
});

test("Smart Bidding without primary conversion actions is Misconfigured", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 14 });
  for (const id of Object.keys(state.google.conversionActions)) delete state.google.conversionActions[id];
  const r = addSearchCampaign(state, customerId, { budget: 40, bidding: "MAXIMIZE_CONVERSIONS" });
  const s = advance(state, 24 * 2);
  assert.equal(s.google.campaigns[r.campaignId]!.serving.bidStrategy.status, "MISCONFIGURED_CONVERSION_TYPES");
  assert.equal(sum(baseRows(s), "conversions"), 0, "no conversion tracking -> no conversions reported");
});

test("conversion lag: conversions for a past day keep rising; by-conv-time totals converge", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 15 });
  addSearchCampaign(state, customerId, { budget: 200, bidding: "MAXIMIZE_CONVERSIONS" });
  let s = advance(state, 24 * 4);
  // The last three full days: a single day can legitimately have zero conversions at ~3 a day.
  const to = addDays(s.now.slice(0, 10), -1);
  const from = addDays(to, -2);
  const conv = (st: SimState) => query<{ rows: Array<{ columns: Record<string, number | null> }> }>(st, "google.report", { customerId, level: "account", dateRange: { from, to }, columns: ["conversions"] }).rows[0]?.columns.conversions ?? 0;
  const c1 = conv(s);
  s = advance(s, 24 * 10);
  const c2 = conv(s);
  assert.ok(c2 > c1, `recent days' conversions rise as lagged conversions arrive (${c1} -> ${c2})`);
  const rows = baseRows(s);
  const byClick = sum(rows.filter((r) => r.date <= addDays(s.now.slice(0, 10), -12)), "conversions");
  assert.ok(byClick > 0);
});

test("reporting delay: clicks, impressions and cost appear about hourly; conversions keep their lag", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 16 });
  addSearchCampaign(state, customerId, { budget: 500, bidding: "MAXIMIZE_CLICKS" });
  const s0 = advance(state, 24 - 9 + 6); // next day 06:00
  const today = (st: SimState) => query<{ rows: Array<{ columns: Record<string, number | null> }> }>(st, "google.report", { customerId, level: "account", dateRange: { preset: "TODAY" }, columns: ["impressions", "clicks", "cost", "conversions"] }).rows[0]?.columns ?? {};
  const a = today(s0);
  const s1 = advance(s0, 1);
  const b = today(s1);
  assert.ok((b.impressions ?? 0) > (a.impressions ?? 0), `the 05:00-06:00 hour shows up by 07:00 (${a.impressions} -> ${b.impressions})`);
  assert.ok((b.cost ?? 0) > (a.cost ?? 0));
  // Each hour's rows are visible exactly statsDelayHours after the hour ends.
  const hourRows = s1.stats.filter((r) => r.platform === "google" && r.accountId === customerId && r.keys?.batch !== undefined && r.availableAt && r.date === s1.now.slice(0, 10));
  assert.ok(hourRows.length > 0);
  for (const r of hourRows) assert.equal(Date.parse(r.availableAt!) - Date.parse(`${r.date}T00:00:00Z`), (Number(r.keys!.batch) + 2) * 3_600_000, `batch ${r.keys!.batch}`);
  // Conversions from the last hours aren't reported yet (3h last-click delay plus the lag curve).
  const lastHour = hourRows.filter((r) => Number(r.keys!.batch) === 5);
  assert.ok(lastHour.length > 0);
  for (const r of lastHour) assert.equal(visibleMetrics(s1, r).conversions ?? 0, 0, "conversions from 05:00 aren't reported at 07:00");
});

test("queries are pure (no state mutation)", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 17 });
  addSearchCampaign(state, customerId, { budget: 50, bidding: "MAXIMIZE_CLICKS" });
  const s = advance(state, 24 * 2);
  const before = JSON.stringify(s);
  for (const [name, p] of [
    ["google.report", { customerId, level: "keyword" }],
    ["google.searchTerms", { customerId }],
    ["google.auctionInsights", { customerId }],
    ["google.adPreview", { customerId, query: "rain jacket" }],
    ["google.keywordPlanner.ideas", { customerId, seeds: ["rain jacket"] }],
    ["google.keywordPlanner.forecast", { customerId, keywords: [{ text: "rain jacket", matchType: "PHRASE", maxCpc: 1 }] }],
    ["google.budget.pacing", { customerId }],
    ["google.recommendations.list", { customerId }],
    ["google.overview", { customerId }],
  ] as const)
    query(s, name, p);
  assert.equal(JSON.stringify(s), before);
});

test("policy review completes at reviewCompletesAt and disapproved ads stop serving", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 18 });
  const r = addSearchCampaign(state, customerId, { budget: 80, bidding: "MAXIMIZE_CLICKS" });
  const ad = state.google.ads[r.adId]!;
  ad.policy = { reviewStatus: "REVIEW_IN_PROGRESS", approvalStatus: "UNKNOWN", topics: [], reviewStartedAt: state.now, reviewCompletesAt: new Date(Date.parse(state.now) + 5 * 3_600_000).toISOString(), pendingOutcome: { approvalStatus: "DISAPPROVED", topics: [{ topic: "CAPITALIZATION", type: "PROHIBITED", evidences: ["FREE"], constraints: [] }] }, appeal: null };
  const s1 = advance(state, 3);
  assert.equal(s1.google.ads[r.adId]!.policy.approvalStatus, "UNKNOWN");
  assert.equal(sum(baseRows(s1), "impressions"), 0, "under review ads don't serve");
  const s2 = advance(s1, 30);
  assert.equal(s2.google.ads[r.adId]!.policy.approvalStatus, "DISAPPROVED");
  assert.ok(s2.notifications.some((n) => n.title.includes("disapproved")));
  assert.equal(sum(baseRows(s2), "impressions"), 0);
});

test("Merchant Center: products under review get approved; disapproved products don't serve", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 19 });
  const m = addMerchant(state, customerId, { disapproveFirst: 1 });
  const first = Object.values(state.google.merchant.products)[1]!;
  first.status = { shoppingAds: "PROCESSING", freeListings: "PROCESSING" };
  addPmaxCampaign(state, customerId, { merchantId: m });
  const s = advance(state, 24 * 4);
  assert.equal(s.google.merchant.products[first.key]!.status.shoppingAds, "APPROVED");
  const bad = Object.values(s.google.merchant.products)[0]!;
  assert.equal(googleRows(s).filter((r) => r.keys?.grain === "product" && r.keys.offerId === bad.offerId).length, 0);
  assert.ok(googleRows(s).some((r) => r.keys?.grain === "channel"));
});

test("Quality Score appears with enough impressions; recommendations and optimization score are generated", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 20 });
  const r = addSearchCampaign(state, customerId, { budget: 30, bidding: "MANUAL_CPC", adGroupCpc: 2 });
  const s = advance(state, 24 * 6);
  const kw = s.google.adGroupCriteria[r.keywordIds[0]!]!;
  assert.ok(kw.quality && kw.quality.qualityScore !== null && kw.quality.qualityScore >= 1 && kw.quality.qualityScore <= 10);
  assert.ok(kw.quality!.firstPageCpc! > 0);
  const recs = Object.values(s.google.recommendations).filter((x) => x.status === "ACTIVE");
  assert.ok(recs.some((x) => x.type === "CAMPAIGN_BUDGET"), "limited budget -> Raise your budget");
  const os = s.google.campaigns[r.campaignId]!.serving.optimizationScore!;
  assert.ok(os > 0 && os <= 1);
  assert.ok(s.google.customers[customerId]!.optimizationScore! > 0);
});

test("other campaign types deliver: PMax channels, Display, Demand Gen, Video views", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 22 });
  const pm = addPmaxCampaign(state, customerId, { videos: true });
  const d = addMediaCampaign(state, customerId, "DISPLAY");
  const dg = addMediaCampaign(state, customerId, "DEMAND_GEN");
  const v = addMediaCampaign(state, customerId, "VIDEO");
  const s = advance(state, 24 * 3);
  const spend = (id: string) => sum(baseRows(s).filter((r) => r.campaignId === id), "spend");
  for (const id of [pm.campaignId, d.campaignId, dg.campaignId, v.campaignId]) assert.ok(spend(id) > 0, `campaign ${s.google.campaigns[id]!.type} spends`);
  assert.ok(sum(baseRows(s).filter((r) => r.campaignId === v.campaignId), "video_views") > 0);
  const ch = query<{ rows: Array<{ channel: string; costShare: number }> }>(s, "google.channelPerformance", { campaignId: pm.campaignId });
  assert.ok(ch.rows.filter((x) => x.costShare > 0).length >= 3);
});

test("performance: 10 campaigns x 90 days advance quickly and state stays bounded", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 23, funds: 1_000_000 });
  const kws = fullBrand(Object.values(state.brands)[0]!).google.keywords;
  for (let i = 0; i < 10; i++)
    addSearchCampaign(state, customerId, { budget: 30 + i * 10, bidding: (["MANUAL_CPC", "MAXIMIZE_CLICKS", "MAXIMIZE_CONVERSIONS", "TARGET_IMPRESSION_SHARE", "MAXIMIZE_CONVERSION_VALUE"] as const)[i % 5], keywords: kws.slice(i * 3, i * 3 + 3).map((k, j) => ({ text: k.text, matchType: (["EXACT", "PHRASE", "BROAD"] as const)[j % 3] })) });
  // CPU time (not wall time) so the check is stable on a busy machine.
  const c0 = process.cpuUsage();
  const t0 = performance.now();
  const s = advance(state, 24 * 90);
  const wall = performance.now() - t0;
  const cu = process.cpuUsage(c0);
  const ms = (cu.user + cu.system) / 1000;
  const bytes = JSON.stringify(s).length;
  console.log(`[google-delivery perf] 10 campaigns x 90 days: ${Math.round(ms)} ms CPU (${Math.round(wall)} ms wall), state ${Math.round(bytes / 1024)} KB, ${s.stats.length} stat rows`);
  assert.ok(ms < 30_000, `took ${ms} ms`);
  // Architecture target: < 3 MB at rest (packState), and the in-memory JSON stays bounded too (hour-of-day rows roll
  // up by month after 8 days, device rows weekly after 14, other detail weekly after 35).
  const packed = JSON.stringify(packState(s)).length;
  console.log(`[google-delivery perf] packed ${Math.round(packed / 1024)} KB`);
  assert.ok(packed < 3 * 1024 * 1024, `packed state ${packed} bytes`);
  assert.ok(bytes < 6.5 * 1024 * 1024, `state ${bytes} bytes`);
  for (const c of Object.values(s.google.campaigns)) {
    assert.ok(campaignRt(s, c.id).hist.length <= 35);
    assert.ok(budgetRt(s, c.budgetId).spentMonth <= (s.google.budgets[c.budgetId]!.amount ?? 0) * 30.4 + 0.5);
  }
  void createRng;
});

test("campaign total budget never exceeds the total", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 24 });
  const r = addSearchCampaign(state, customerId, { bidding: "MAXIMIZE_CLICKS" });
  const b = state.google.budgets[r.budgetId]!;
  b.period = "CUSTOM_PERIOD";
  b.amount = null;
  b.totalAmount = 150;
  state.google.campaigns[r.campaignId]!.endDate = addDays(state.now.slice(0, 10), 5);
  const s = advance(state, 24 * 8);
  const spent = sum(baseRows(s).filter((x) => x.campaignId === r.campaignId), "spend");
  assert.ok(spent <= 150 + 0.05, `spent ${spent}`);
  assert.ok(spent > 50, "spreads the total over the flight");
});

test("mid-month budget change: monthly limit = spent so far + new budget x remaining days", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 25 });
  const r = addSearchCampaign(state, customerId, { budget: 40, bidding: "MAXIMIZE_CLICKS" });
  let s = advance(state, 24 * 6); // into December
  s.google.budgets[r.budgetId]!.amount = 10;
  s = advance(s, 2);
  const rt = budgetRt(s, r.budgetId);
  const today = s.now.slice(0, 10);
  const remaining = 31 - Number(today.slice(8, 10)) + 1;
  assert.ok(Math.abs(rt.monthLimit - Math.round((rt.spentMonth - rt.spentDay + 10 * remaining) * 100) / 100) < 15, `${rt.monthLimit}`);
});

test("shared budget with a non-portfolio Maximize strategy is Misconfigured", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 26 });
  const a = addSearchCampaign(state, customerId, { budget: 50, bidding: "MAXIMIZE_CONVERSIONS" });
  state.google.budgets[a.budgetId]!.explicitlyShared = true;
  addSearchCampaign(state, customerId, { bidding: "MANUAL_CPC", sharedBudgetId: a.budgetId });
  const s = advance(state, 24 * 2);
  assert.equal(s.google.campaigns[a.campaignId]!.serving.bidStrategy.status, "MISCONFIGURED_SHARED_BUDGET");
  const spent = sum(baseRows(s), "spend");
  const byDay = new Map<string, number>();
  for (const x of baseRows(s)) byDay.set(x.date, (byDay.get(x.date) ?? 0) + (x.metrics.spend ?? 0));
  for (const v of byDay.values()) assert.ok(v <= 100.05, "shared budget caps both campaigns together");
  assert.ok(spent > 0);
});

test("experiments: trial gets its traffic split and results are computed", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 27 });
  const base = addSearchCampaign(state, customerId, { budget: 200, bidding: "MAXIMIZE_CLICKS" });
  const trial = addSearchCampaign(state, customerId, { budget: 200, bidding: "MAXIMIZE_CONVERSIONS" });
  const id = "3200611953";
  state.google.experiments[id] = { id, customerId, name: "Max conv test", description: "", type: "SEARCH_CUSTOM", status: "ENABLED", baseCampaignId: base.campaignId, trialCampaignId: trial.campaignId, trafficSplitPercent: 50, splitType: "SEARCH_BASED", syncEnabled: true, startDate: state.now.slice(0, 10), endDate: null, goals: [{ metric: "CLICKS", direction: "INCREASE" }], adVariation: null, arms: [], result: null, createdAt: state.now, updatedAt: state.now };
  state.google.campaigns[base.campaignId]!.experiment = { experimentId: id, role: "BASE" };
  state.google.campaigns[trial.campaignId]!.experiment = { experimentId: id, role: "TRIAL" };
  const s = advance(state, 24 * 9);
  const imp = (cid: string) => sum(baseRows(s).filter((x) => x.campaignId === cid), "search_eligible_impressions");
  const ratio = imp(trial.campaignId) / Math.max(1, imp(base.campaignId));
  assert.ok(ratio > 0.6 && ratio < 1.6, `eligible traffic split ~50/50 (${ratio})`);
  const res = query<{ result: { metrics: Array<{ metric: string }>; verdict: string } | null }>(s, "google.experiment.results", { experimentId: id });
  assert.ok(res.result && res.result.metrics[0]!.metric === "CLICKS");
});

test("Keyword Planner: ranges for low-spend accounts, forecasts scale with bids", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 28 });
  const ideas = query<{ keywordIdeas: Array<{ avgMonthlySearches: number | null; avgMonthlySearchesRange: string }>; exactVolumes: boolean }>(state, "google.keywordPlanner.ideas", { customerId, seeds: ["rain jacket"] });
  assert.equal(ideas.exactVolumes, false);
  assert.ok(ideas.keywordIdeas.length > 3 && ideas.keywordIdeas.every((i) => i.avgMonthlySearches === null && i.avgMonthlySearchesRange.includes("–")));
  const f = (cpc: number) => query<{ totals: { clicks: number; cost: number } }>(state, "google.keywordPlanner.forecast", { customerId, keywords: [{ text: "rain jacket", matchType: "PHRASE", maxCpc: cpc }] }).totals;
  const lo = f(0.5);
  const hi = f(3);
  assert.ok(hi.clicks > lo.clicks && hi.cost > lo.cost);
});

test("auto-apply recommendations record changes as Recommendations auto-apply", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 29 });
  const r = addSearchCampaign(state, customerId, { budget: 50, bidding: "MANUAL_CPC", partners: false });
  state.google.customers[customerId]!.autoApplyRecommendationTypes = ["SEARCH_PARTNERS_OPT_IN"];
  const s = advance(state, 24 * 2);
  assert.equal(s.google.campaigns[r.campaignId]!.networkSettings.targetSearchNetwork, true);
  const ev = s.google.changeHistory.find((e) => e.clientType === "GOOGLE_ADS_RECOMMENDATIONS");
  assert.ok(ev && ev.summary.includes("search partners"));
});

test("Demand Gen: campaign-level Display off keeps ad groups off Display, and the Dec 2026 backfill doesn't change serving", () => {
  const { state: s0, customerId } = workspaceWithGoogle({ seed: 31, start: "2026-11-24T09:00:00.000Z" });
  const off = addMediaCampaign(s0, customerId, "DEMAND_GEN", { budget: 300 });
  const on = addMediaCampaign(s0, customerId, "DEMAND_GEN", { budget: 300 });
  // A campaign set up before the week of Dec 1, 2026 with Display off at the campaign level (ad group: all channels).
  s0.google.campaigns[off.campaignId]!.networkSettings.targetContentNetwork = false;
  s0.google.campaigns[on.campaignId]!.networkSettings.targetContentNetwork = true;
  const state = advance(s0, 24 * 2); // Nov 26: serving, still before the change
  const channels = (s: SimState, campaignId: string) =>
    new Set(getPlan(s, customerId, s.now.slice(0, 10))!.campaigns.find((c) => c.id === campaignId)?.media?.units.map((u) => u.channel) ?? []);
  assert.ok(!channels(state, off.campaignId).has("DISPLAY"), "campaign-level false overrides the ad group's Display");
  assert.ok(channels(state, off.campaignId).has("DISCOVER"), "other channels still serve");
  assert.ok(channels(state, on.campaignId).has("DISPLAY"), "the twin campaign with Display on serves there");
  assert.equal(state.google.campaigns[off.campaignId]!.networkSettings.targetContentNetwork, false, "no backfill before the week of Dec 1");
  const s2 = advance(state, 24 * 6); // Dec 2
  assert.equal(s2.google.campaigns[off.campaignId]!.networkSettings.targetContentNetwork, true, "backfilled at the account's midnight");
  assert.equal(s2.google.adGroups[off.adGroupId]!.demandGen!.channelControls.strategy, "ALL_OWNED_AND_OPERATED_CHANNELS");
  assert.ok(!channels(s2, off.campaignId).has("DISPLAY"), "still off Display after the backfill");
  const displaySpend = (campaignId: string) => s2.stats.filter((r) => r.campaignId === campaignId && r.segment?.network === "DISPLAY").reduce((t, r) => t + (r.metrics.spend ?? 0), 0);
  assert.equal(displaySpend(off.campaignId), 0);
  assert.ok(displaySpend(on.campaignId) > 0);
});

test("Demand Gen with a target CPA under 20x the daily budget gets Google's low-budget diagnosis", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 24 });
  const low = addMediaCampaign(state, customerId, "DEMAND_GEN", { budget: 200 });
  const ok = addMediaCampaign(state, customerId, "DEMAND_GEN", { budget: 500 });
  state.google.campaigns[low.campaignId]!.bidding = { ...state.google.campaigns[low.campaignId]!.bidding, targetCpa: 20 };
  state.google.campaigns[ok.campaignId]!.bidding = { ...state.google.campaigns[ok.campaignId]!.bidding, targetCpa: 20 };
  const s = advance(state, 24 * 2);
  assert.equal(s.google.campaigns[low.campaignId]!.serving.limitedByBudget, true, "$200/day < 20 x $20 target CPA");
  const alerts = s.google.customers[customerId]!.alerts.filter((a) => a.title.startsWith("Low budget"));
  assert.deepEqual(alerts.map((a) => a.ref?.id), [low.campaignId], "only the $200/day campaign ($500 covers 20 x $20)");
  assert.match(alerts[0]!.body, /at least 20 times the target CPA .*\$400\.00/);
});
