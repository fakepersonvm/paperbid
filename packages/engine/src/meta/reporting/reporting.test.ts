import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EMQ_SCORE, emqMeetsRecommendation } from "../spec/events.ts";
import type { SimState } from "../../core/types.ts";
import { addDays, dateOf } from "../../core/time.ts";
import { kitAccount, kitAdvance, kitDataset, kitTree } from "../delivery/testkit.ts";
import { metaQueries } from "./index.ts";
import type { InsightsResult } from "./insights.ts";

function q<T = unknown>(state: SimState, name: string, params: unknown): T {
  const def = metaQueries.find((d) => d.name === name);
  assert.ok(def, `query ${name}`);
  return def.handler(state, def.schema.parse(params)) as T;
}

function world(days = 10) {
  const k = kitAccount();
  kitDataset(k);
  const t = kitTree(k, { adSets: 2, adsPerSet: 2, budget: { type: "DAILY", amount: 400 } });
  const s = kitAdvance(k.state, 24 * days);
  return { ...k, ...t, s };
}

const W = world();

test("catalog: every delivery query has a description and a schema", () => {
  const names = metaQueries.map((d) => d.name);
  for (const n of ["meta.insights", "meta.insights.timeseries", "meta.account.overview", "meta.estimate.audience", "meta.estimate.dailyResults", "meta.recommendations.list", "meta.learning.status", "meta.experiment.results", "meta.dataset.overview", "meta.deliveryInsights", "meta.billing.forecast"]) assert.ok(names.includes(n), n);
  for (const d of metaQueries) assert.ok(d.description.length > 20);
});

test("insights: ad set rows, performance preset columns, summary and purity", () => {
  const before = JSON.stringify(W.s);
  const r = q<InsightsResult>(W.s, "meta.insights", { accountId: W.accountId, level: "adset", datePreset: "maximum" });
  assert.equal(JSON.stringify(W.s), before);
  assert.equal(r.rows.length, 2);
  const row = r.rows[0]!;
  for (const c of ["name", "delivery", "results", "reach", "frequency", "cost_per_result", "spend", "budget", "attribution_setting"]) assert.ok(c in row.values, c);
  assert.equal(row.resultType, "Website purchases");
  const total = r.rows.reduce((a, x) => a + (x.values.spend as number), 0);
  assert.ok(Math.abs((r.summary.values.spend as number) - total) < 0.05);
  assert.ok(Math.abs((r.summary.values.spend as number) - W.s.accounts[W.accountId]!.amountSpent) < 0.05);
  // Reach is deduplicated, not summed over days.
  const daily = q<InsightsResult>(W.s, "meta.insights", { accountId: W.accountId, level: "adset", ids: [row.id], datePreset: "maximum", timeIncrement: 1, fields: ["reach", "impressions"] });
  const sumDaily = daily.rows.reduce((a, x) => a + (x.values.reach as number), 0);
  assert.ok((row.values.reach as number) < sumDaily);
  assert.ok((row.values.frequency as number) > 1);
});

test("date presets: last_7d excludes today; time increments bucket days", () => {
  const r = q<InsightsResult>(W.s, "meta.insights", { accountId: W.accountId, level: "account", datePreset: "last_7d", timeIncrement: 1, fields: ["spend"] });
  const today = dateOf(W.s.now);
  assert.equal(r.dateStop, addDays(today, -1));
  assert.equal(r.dateStart, addDays(today, -7));
  assert.equal(r.rows.length, 7);
  const weekly = q<InsightsResult>(W.s, "meta.insights", { accountId: W.accountId, level: "account", timeRange: { since: "2026-11-30", until: "2026-12-09" }, timeIncrement: 7, fields: ["spend"] });
  assert.deepEqual(weekly.rows.map((x) => [x.dateStart, x.dateStop]), [["2026-11-30", "2026-12-06"], ["2026-12-07", "2026-12-09"]]);
});

test("reporting delay: yesterday's conversions keep arriving; disabling the delay shows final numbers", () => {
  const k = kitAccount();
  kitDataset(k);
  kitTree(k, { budget: { type: "DAILY", amount: 1500 } });
  let s = kitAdvance(k.state, 15); // through midnight
  s = kitAdvance(s, 24);
  const day = "2026-12-01";
  const read = (st: SimState) => q<InsightsResult>(st, "meta.insights", { accountId: k.accountId, level: "account", timeRange: { since: day, until: day }, fields: ["purchases", "spend"] }).summary.values;
  const early = read(s);
  const later = read(kitAdvance(s, 24 * 6));
  assert.ok((later.purchases as number) > (early.purchases as number), `${early.purchases} -> ${later.purchases}`);
  assert.equal(early.spend, later.spend);
  const s2 = structuredClone(s);
  s2.settings.reportingDelay = false;
  assert.ok((read(s2).purchases as number) >= (later.purchases as number));
});

test("compare attribution settings: nested click windows, deprecated windows return 0 with a notice", () => {
  const r = q<InsightsResult>(W.s, "meta.insights", { accountId: W.accountId, level: "account", datePreset: "maximum", attributionWindows: ["1d_click", "7d_click", "28d_click", "1d_view", "7d_view"], fields: ["results", "purchases@1d_click", "purchases@7d_click", "purchases@28d_click"] });
  const v = r.summary.values;
  assert.ok((v["results@1d_click"] as number) <= (v["results@7d_click"] as number));
  assert.ok((v["results@7d_click"] as number) <= (v["results@28d_click"] as number));
  assert.equal(v["results@7d_view"], 0);
  assert.ok(r.notices.some((n) => n.includes("no longer available")));
  const acct = q<InsightsResult>(W.s, "meta.insights", { accountId: W.accountId, level: "account", datePreset: "maximum", fields: ["results"], useAccountAttributionSetting: true });
  assert.equal(acct.summary.values.results, v.results);
});

test("breakdowns: segments sum to totals and keep windows nested", () => {
  const total = q<InsightsResult>(W.s, "meta.insights", { accountId: W.accountId, level: "account", datePreset: "maximum", fields: ["spend", "impressions", "purchases@7d_click", "purchases@1d_click", "link_clicks"] }).summary.values;
  for (const bd of [["age", "gender"], ["placement"], ["region"], ["impression_device"], ["country"], ["hourly_advertiser"], ["device_platform"]]) {
    const r = q<InsightsResult>(W.s, "meta.insights", { accountId: W.accountId, level: "account", datePreset: "maximum", breakdowns: bd, fields: ["spend", "impressions", "purchases@7d_click", "purchases@1d_click", "link_clicks"] });
    assert.ok(r.rows.length > (bd[0] === "country" ? 0 : 1), bd.join());
    for (const k of ["impressions", "purchases@7d_click", "link_clicks"]) {
      const s = r.rows.reduce((a, x) => a + (x.values[k] as number), 0);
      assert.equal(s, total[k], `${bd.join()} ${k}`);
    }
    const spend = r.rows.reduce((a, x) => a + (x.values.spend as number), 0);
    assert.ok(Math.abs(spend - (total.spend as number)) < 0.05);
    for (const row of r.rows) assert.ok((row.values["purchases@1d_click"] as number) <= (row.values["purchases@7d_click"] as number));
  }
  const ag = q<InsightsResult>(W.s, "meta.insights", { accountId: W.accountId, level: "account", datePreset: "maximum", breakdowns: ["age"], fields: ["spend"] });
  assert.ok(ag.rows.every((r) => ["18-24", "25-34", "35-44", "45-54", "55-64", "65+"].includes(r.breakdown.age!)));
  assert.throws(() => q(W.s, "meta.insights", { accountId: W.accountId, breakdowns: ["age", "country"] }), /combination/);
});

test("mixed result types roll up as Multiple at campaign level", () => {
  const k = kitAccount();
  kitDataset(k);
  const t = kitTree(k, { adSets: 2, budget: { type: "DAILY", amount: 100 } });
  k.state.meta.adSets[t.adSets[1]!.id]!.performanceGoal = "LINK_CLICKS";
  k.state.meta.adSets[t.adSets[1]!.id]!.conversionEvent = null;
  const s = kitAdvance(k.state, 30);
  const r = q<InsightsResult>(s, "meta.insights", { accountId: k.accountId, level: "campaign", datePreset: "maximum" });
  assert.equal(r.rows[0]!.resultType, "Multiple");
  assert.equal(r.rows[0]!.values.results, null);
});

test("conversion-time reporting totals match impression-time once conversions have arrived", () => {
  const s = kitAdvance(W.s, 24 * 30);
  const range = { since: "2026-11-30", until: dateOf(s.now) };
  const imp = q<InsightsResult>(s, "meta.insights", { accountId: W.accountId, level: "account", timeRange: range, fields: ["purchases"] }).summary.values.purchases as number;
  const conv = q<InsightsResult>(s, "meta.insights", { accountId: W.accountId, level: "account", timeRange: range, actionReportTime: "conversion", fields: ["purchases"] }).summary.values.purchases as number;
  assert.ok(Math.abs(imp - conv) <= Math.max(3, imp * 0.08), `${imp} vs ${conv}`);
});

test("timeseries, overview, learning status, delivery insights, billing forecast", () => {
  const ts = q<{ points: { date: string; value: number }[] }>(W.s, "meta.insights.timeseries", { accountId: W.accountId, datePreset: "last_7d", metric: "spend" });
  assert.equal(ts.points.length, 7);
  assert.ok(ts.points.every((p) => p.value > 0));
  const ov = q<{ cards: { id: string; value: number | null }[]; topCampaigns: unknown[]; opportunityScore: { score: number } }>(W.s, "meta.account.overview", { accountId: W.accountId });
  assert.ok((ov.cards.find((c) => c.id === "spend")!.value as number) > 0);
  assert.equal(ov.topCampaigns.length, 1);
  assert.ok(ov.opportunityScore.score <= 100);
  const ls = q<{ phase: string; eventsNeeded: number }>(W.s, "meta.learning.status", { adSetId: W.adSets[0]!.id });
  assert.equal(ls.eventsNeeded, 50);
  assert.ok(["learning", "success", "learning_limited"].includes(ls.phase));
  const di = q<{ daily: unknown[]; auctionOverlap: { adSets: unknown[] } }>(W.s, "meta.deliveryInsights", { adSetId: W.adSets[0]!.id });
  assert.equal(di.daily.length, 14);
  assert.equal(di.auctionOverlap.adSets.length, 1);
  const bf = q<{ averageDailySpend: number; daysOfFundsLeft: number }>(W.s, "meta.billing.forecast", { accountId: W.accountId });
  assert.ok(bf.averageDailySpend > 0 && bf.daysOfFundsLeft > 0);
});

test("estimates: audience size and estimated daily results (available and not available)", () => {
  const a = q<{ lower: number; upper: number; breadth: string }>(W.s, "meta.estimate.audience", { accountId: W.accountId, targeting: { advantageAudience: false, ageMin: 25, ageMax: 34 } });
  assert.ok(a.lower > 1_000_000 && a.upper > a.lower);
  const d = q<{ available: boolean; results: { lower: number; upper: number } | null; reach: { lower: number; upper: number } | null }>(W.s, "meta.estimate.dailyResults", { adSetId: W.adSets[0]!.id });
  assert.equal(d.available, true);
  assert.ok(d.results!.upper > d.results!.lower && d.reach!.lower > 0);
  const none = q<{ available: boolean; reason: string }>(W.s, "meta.estimate.dailyResults", { accountId: W.accountId, campaign: { objective: "OUTCOME_TRAFFIC" }, adSet: { performanceGoal: "LINK_CLICKS", conversionEvent: null } });
  assert.equal(none.available, false);
  assert.match(none.reason, /budget/);
  const traffic = q<{ available: boolean; results: { lower: number } }>(W.s, "meta.estimate.dailyResults", { accountId: W.accountId, campaign: { objective: "OUTCOME_TRAFFIC" }, adSet: { performanceGoal: "LINK_CLICKS", conversionEvent: null, budget: { type: "DAILY", amount: 50 } } });
  assert.equal(traffic.available, true);
  assert.ok(traffic.results.lower > 10);
});

test("recommendations and opportunity score", () => {
  const k = kitAccount();
  kitDataset(k);
  kitTree(k, { adSets: 2, advantageAudience: false, budget: { type: "DAILY", amount: 50 } });
  const s = kitAdvance(k.state, 26);
  const r = q<{ opportunityScore: { score: number }; recommendations: { type: string; points: number; apply: unknown }[] }>(s, "meta.recommendations.list", { accountId: k.accountId });
  const types = r.recommendations.map((x) => x.type);
  assert.ok(types.includes("ADVANTAGE_PLUS_AUDIENCE"));
  assert.ok(types.includes("ADVANTAGE_PLUS_CAMPAIGN_BUDGET"));
  assert.ok(r.opportunityScore.score < 100);
  assert.ok(r.recommendations.find((x) => x.type === "ADVANTAGE_PLUS_AUDIENCE")!.apply);
});

test("dataset overview shows browser/server events from ads and EMQ", () => {
  const ds = Object.values(W.s.meta.datasets)[0]!;
  const o = q<{ events: { eventName: string; totalEvents: number; fromAds: number; emq: number | null }[]; status: string }>(W.s, "meta.dataset.overview", { datasetId: ds.id });
  const pur = o.events.find((e) => e.eventName === "Purchase")!;
  assert.ok(pur.totalEvents > 0 && pur.fromAds > 0);
  assert.ok((pur.emq ?? 0) >= 6);
  assert.equal(o.status, "Active");
});

test("event match quality: only what Meta publishes (a 0-10 score and the 6.0+ recommendation), no named bands", () => {
  assert.deepEqual({ ...EMQ_SCORE }, { min: 0, max: 10, recommendedMin: 6 });
  assert.equal(emqMeetsRecommendation(6), true);
  assert.equal(emqMeetsRecommendation(5.9), false);
  const ds = Object.values(W.s.meta.datasets)[0]!;
  const o = q<{ events: Record<string, unknown>[] }>(W.s, "meta.dataset.overview", { datasetId: ds.id });
  const pur = o.events.find((e) => e.eventName === "Purchase")!;
  assert.equal("emqLabel" in pur, false, "no unconfirmed Poor/OK/Good/Great label");
  assert.equal(pur.emqMeetsRecommendation, (pur.emq as number) >= 6);
  const spec = readFileSync(new URL("../spec/events.ts", import.meta.url), "utf8");
  assert.doesNotMatch(spec, /label: "(Poor|OK|Good|Great)"/);
});
