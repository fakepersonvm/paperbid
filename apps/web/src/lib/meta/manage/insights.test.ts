// Run: node --test apps/web/src/lib/meta/manage/insights.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorkspace, type meta, type SimState, type StatRow } from "@paperbid/engine";

type MetaAdSet = meta.MetaAdSet;
import { aggregate, dailySeries, estimateReach, metricColumn, presetRange, previousPeriod, rangeDays, resultSpecFor, total } from "./insights.ts";

const ACCT = "act_1000";

function world(): SimState {
  const s = createWorkspace({ seed: 7, start: "2026-11-29T10:00:00.000Z" });
  s.accounts[ACCT] = { id: ACCT, platform: "meta", name: "Test", currency: "USD", timezone: "UTC", brandId: "b", status: "active", balance: 1000, amountSpent: 0, spendCap: null, createdAt: s.now };
  const base = { accountId: ACCT, status: "ACTIVE", campaignId: "c1", attribution: { model: "STANDARD", clickThroughDays: 7, engageThroughDays: 1, viewThroughDays: 1 } };
  s.meta.adSets.s1 = { ...base, id: "s1", performanceGoal: "OFFSITE_CONVERSIONS", conversionLocation: "WEBSITE", conversionEvent: { datasetId: "d", appId: null, eventName: "Purchase", customConversionId: null } } as unknown as MetaAdSet;
  s.meta.adSets.s2 = { ...base, id: "s2", performanceGoal: "LINK_CLICKS", conversionLocation: "WEBSITE", conversionEvent: null, attribution: { model: "STANDARD", clickThroughDays: 1, engageThroughDays: 0, viewThroughDays: 0 } } as unknown as MetaAdSet;
  const row = (date: string, groupId: string, adId: string, metrics: Record<string, number>, extra: Partial<StatRow> = {}): StatRow => ({ date, platform: "meta", accountId: ACCT, campaignId: "c1", groupId, adId, metrics, ...extra });
  s.stats.push(
    row("2026-11-27", "s1", "a1", { spend: 50, impressions: 5000, reach: 4000, link_clicks: 80, "purchases@7d_click": 4, "purchases@1d_click": 3, "purchases@1d_view": 1, "purchase_value@7d_click": 200 }),
    row("2026-11-28", "s1", "a1", { spend: 50, impressions: 5000, reach: 4000, link_clicks: 70, "purchases@7d_click": 2 }),
    row("2026-11-28", "s2", "a2", { spend: 20, impressions: 3000, reach: 2500, link_clicks: 60 }),
    row("2026-11-28", "s1", "a1", { impressions: 3000, spend: 30 }, { segment: { age: "25-34", gender: "female" } }),
    row("2026-11-28", "s1", "a1", { impressions: 2000, spend: 20 }, { segment: { age: "35-44", gender: "male" } }),
    // Today, not yet available (reporting delay).
    row("2026-11-29", "s1", "a1", { spend: 10, impressions: 900, reach: 800 }, { availableAt: "2026-11-29T23:00:00.000Z" }),
  );
  return s;
}

test("date presets follow Ads Manager (Last 7 days excludes today)", () => {
  const now = "2026-11-29T10:00:00.000Z";
  assert.deepEqual(presetRange("last_7d", now, now), { since: "2026-11-22", until: "2026-11-28" });
  assert.deepEqual(presetRange("today", now, now), { since: "2026-11-29", until: "2026-11-29" });
  assert.deepEqual(presetRange("this_week_sun_today", now, now), { since: "2026-11-29", until: "2026-11-29" }); // 29th is a Sunday
  assert.deepEqual(presetRange("last_month", now, now), { since: "2026-10-01", until: "2026-10-31" });
  assert.deepEqual(previousPeriod({ since: "2026-11-22", until: "2026-11-28" }), { since: "2026-11-15", until: "2026-11-21" });
  assert.equal(rangeDays({ since: "2026-11-22", until: "2026-11-28" }), 7);
});

test("results use each ad set's goal and attribution; mixed goals show no campaign result", () => {
  const s = world();
  const range = { since: "2026-11-22", until: "2026-11-28" };
  const sets = new Map(aggregate(s, { accountId: ACCT, level: "adset", range }).map((a) => [a.id, a]));
  // 7-day click + 1-day view = 4 + 1 + 2
  assert.equal(metricColumn("results", sets.get("s1")), 7);
  assert.equal(sets.get("s1")!.resultSpec!.label, "Website purchases");
  assert.equal(metricColumn("results", sets.get("s2")), 60);
  assert.equal(metricColumn("cost_per_result", sets.get("s2")), 20 / 60);
  const camp = aggregate(s, { accountId: ACCT, level: "campaign", range })[0]!;
  assert.equal(camp.resultLabels.length, 2);
  assert.equal(metricColumn("results", camp), null);
  assert.equal(metricColumn("spend", camp), 120);
});

test("reporting delay hides unavailable rows; reach is deduplicated", () => {
  const s = world();
  const todayAgg = aggregate(s, { accountId: ACCT, level: "account", range: { since: "2026-11-29", until: "2026-11-29" } });
  assert.equal(todayAgg.length, 0);
  s.settings.reportingDelay = false;
  assert.equal(aggregate(s, { accountId: ACCT, level: "account", range: { since: "2026-11-29", until: "2026-11-29" } }).length, 1);
  assert.ok(estimateReach(8000, 4000, 2, 10000) < 8000);
  assert.equal(estimateReach(500, 500, 1, 900), 500);
});

test("breakdowns read segment rows; time breakdown buckets by day", () => {
  const s = world();
  const range = { since: "2026-11-22", until: "2026-11-28" };
  const age = aggregate(s, { accountId: ACCT, level: "adset", range, breakdown: "age" });
  assert.deepEqual(age.map((a) => a.bucket).sort(), ["25-34", "35-44"]);
  const days = aggregate(s, { accountId: ACCT, level: "adset", ids: ["s1"], range, breakdown: "day" });
  assert.deepEqual(days.map((a) => a.bucket).sort(), ["2026-11-27", "2026-11-28"]);
  const series = dailySeries(s, { accountId: ACCT, level: "account", range, columns: ["spend"] });
  assert.equal(series.length, 7);
  assert.equal(series.at(-1)!.spend, 70);
  assert.equal(metricColumn("spend", total(aggregate(s, { accountId: ACCT, level: "ad", range }))), 120);
});

test("result labels for goals", () => {
  const s = world();
  assert.equal(resultSpecFor(s, s.meta.adSets.s2!).costLabel, "Per Link Click");
  assert.equal(resultSpecFor(s, { performanceGoal: "REACH", conversionEvent: null, conversionLocation: "NONE" }).perThousand, true);
});
