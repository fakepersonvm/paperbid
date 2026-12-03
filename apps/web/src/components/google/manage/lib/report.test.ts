// Run: node --test apps/web/src/components/google/manage/lib/report.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { google, type SimState, type StatRow } from "@paperbid/engine";

const { emptyGoogleState } = google.googleModel;
import {
  auctionInsights,
  comparePeriod,
  delayedRowCount,
  evalFormula,
  formatRange,
  groupMetrics,
  metricValue,
  relativeChange,
  resolvePreset,
  selectStats,
  timeBucket,
  timeseries,
  toCsv,
  csvCell,
} from "./report.ts";
import { addedExcludedLabel, buildSearchTerms, negativeBlocks } from "./search-terms.ts";


/** Minimal SimState (avoids loading every engine system so these UI tests don't depend on other teams' WIP). */
function blankState(now: string): SimState {
  return {
    schemaVersion: 1,
    id: "ws_test",
    name: "Test",
    seed: 1,
    now,
    startedAt: now,
    accounts: {},
    brands: {},
    meta: {} as SimState["meta"],
    google: emptyGoogleState(),
    chaos: {} as SimState["chaos"],
    stats: [],
    log: [],
    notifications: [],
    scenario: null,
    settings: { chaosLevel: 1, reportingDelay: true, coaching: true },
    counters: {},
  };
}

const row = (date: string, metrics: Record<string, number>, extra: Partial<StatRow> = {}): StatRow => ({
  date,
  platform: "google",
  accountId: "123-456-7890",
  campaignId: "c1",
  groupId: "g1",
  keys: { grain: "base" },
  metrics,
  ...extra,
});

function ws(rows: StatRow[]): SimState {
  const s = blankState("2026-11-29T12:00:00.000Z");
  s.stats.push(...rows);
  return s;
}

test("date presets follow Google Ads (Last N days excludes today, weeks start Sunday)", () => {
  const today = "2026-11-29"; // a Sunday
  assert.deepEqual(resolvePreset("LAST_7_DAYS", today), { from: "2026-11-22", to: "2026-11-28" });
  assert.deepEqual(resolvePreset("LAST_30_DAYS", today), { from: "2026-10-30", to: "2026-11-28" });
  assert.deepEqual(resolvePreset("THIS_WEEK_SUN_TODAY", today), { from: "2026-11-29", to: "2026-11-29" });
  assert.deepEqual(resolvePreset("LAST_WEEK_SUN_SAT", today), { from: "2026-11-22", to: "2026-11-28" });
  assert.deepEqual(resolvePreset("LAST_BUSINESS_WEEK", today), { from: "2026-11-23", to: "2026-11-27" });
  assert.deepEqual(resolvePreset("THIS_MONTH", today), { from: "2026-11-01", to: "2026-11-29" });
  assert.deepEqual(resolvePreset("LAST_MONTH", today), { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual(resolvePreset("ALL_TIME", today, "2026-09-01"), { from: "2026-09-01", to: "2026-11-29" });
  assert.deepEqual(resolvePreset("CUSTOM", today, undefined, { from: "2026-11-10", to: "2026-11-01" }), { from: "2026-11-01", to: "2026-11-10" });
});

test("compare periods", () => {
  assert.deepEqual(comparePeriod({ from: "2026-11-22", to: "2026-11-28" }, "PREVIOUS_PERIOD"), { from: "2026-11-15", to: "2026-11-21" });
  assert.deepEqual(comparePeriod({ from: "2024-02-29", to: "2024-03-01" }, "SAME_PERIOD_LAST_YEAR"), { from: "2023-02-28", to: "2023-03-01" });
  assert.equal(formatRange({ from: "2026-11-01", to: "2026-11-29" }), "Nov 1 – 29, 2026");
  assert.equal(formatRange({ from: "2026-10-30", to: "2026-11-28" }), "Oct 30 – Nov 28, 2026");
});

test("formulas: precedence, parentheses and divide-by-zero", () => {
  assert.equal(evalFormula("spend / impressions * 1000", { spend: 5, impressions: 1000 }), 5);
  assert.equal(evalFormula("(a + b) / c", { a: 1, b: 3, c: 2 }), 2);
  assert.equal(evalFormula("clicks / impressions", { clicks: 3 }), null);
  assert.equal(metricValue("ctr", { clicks: 5, impressions: 100 }), 0.05);
  assert.equal(metricValue("costPerConv", { spend: 30, conversions: 1.5 }), 20);
  assert.equal(metricValue("status", { spend: 1 }), null);
  assert.equal(relativeChange(110, 100), 0.1);
  assert.equal(relativeChange(5, 0), null);
});

test("selectStats honours grain, segments, scope and reporting delay", () => {
  const s = ws([
    row("2026-11-27", { impressions: 100, clicks: 10, spend: 20 }),
    row("2026-11-28", { impressions: 50, clicks: 5, spend: 10 }, { availableAt: "2026-11-29T15:00:00.000Z" }),
    row("2026-11-28", { impressions: 30 }, { segment: { device: "MOBILE" } }),
    row("2026-11-28", { impressions: 7 }, { keys: { grain: "keyword", criterionId: "k1" } }),
    row("2026-11-28", { impressions: 9 }, { campaignId: "c2" }),
  ]);
  const range = { from: "2026-11-22", to: "2026-11-28" };
  const base = selectStats(s, { customerId: "123-456-7890", range });
  assert.equal(base.length, 2, "delayed row hidden, segmented & other grains excluded");
  assert.equal(selectStats(s, { customerId: "123-456-7890", range, respectDelay: false }).length, 3);
  assert.equal(selectStats(s, { customerId: "123-456-7890", range, segmentKey: "device" }).length, 1);
  assert.equal(selectStats(s, { customerId: "123-456-7890", range, grain: "keyword" }).length, 1);
  assert.equal(selectStats(s, { customerId: "123-456-7890", range, campaignIds: new Set(["c2"]) }).length, 1);
  assert.equal(delayedRowCount(s, "123-456-7890", range), 1);
  s.settings.reportingDelay = false;
  assert.equal(selectStats(s, { customerId: "123-456-7890", range }).length, 3);
  const by = groupMetrics(base, (r) => r.campaignId);
  assert.equal(by.get("c1")?.impressions, 100);
});

test("selectStats spreads weekly and monthly rollups over the days in range (google.expandRollups)", () => {
  const s = ws([
    // Weekly rollup Mon Nov 2 - Sun Nov 8: 70 clicks, $140.
    row("2026-11-02", { impressions: 700, clicks: 70, spend: 140 }, { keys: { grain: "base", rollup: "week", through: "2026-11-08" } }),
    // Monthly hour-of-day rollup for October (hour 9).
    row("2026-10-01", { impressions: 310, clicks: 31 }, { segment: { hour: "9" }, keys: { grain: "base", rollup: "month", through: "2026-10-31" } }),
    row("2026-11-09", { impressions: 100, clicks: 10, spend: 20 }),
  ]);
  s.settings.reportingDelay = false;
  // Range starts mid-week: the rollup is dated before `from` but still covers Nov 6-8.
  const r1 = selectStats(s, { customerId: "123-456-7890", range: { from: "2026-11-06", to: "2026-11-09" } });
  const t1 = groupMetrics(r1, () => "all").get("all")!;
  assert.equal(t1.clicks, 30 + 10, "3 of 7 rollup days + the daily row");
  assert.ok(Math.abs(t1.spend! - (60 + 20)) < 0.01);
  assert.ok(r1.every((r) => !r.keys?.rollup && r.date >= "2026-11-06" && r.date <= "2026-11-09"), "expanded rows are plain daily rows inside the range");
  // Range that ends on the Monday the rollup is dated: only that day counts, not the whole week.
  const r2 = selectStats(s, { customerId: "123-456-7890", range: { from: "2026-10-27", to: "2026-11-02" } });
  assert.equal(groupMetrics(r2, () => "all").get("all")!.clicks, 10);
  // Month rollups work the same way (10 of 31 October days).
  const r3 = selectStats(s, { customerId: "123-456-7890", range: { from: "2026-10-22", to: "2026-10-31" }, segmentKey: "hour" });
  assert.equal(groupMetrics(r3, (r) => String(r.segment?.hour)).get("9")!.clicks, 10);
  // customerId null reads every customer; `where` filters before expansion.
  assert.equal(selectStats(s, { customerId: null, range: { from: "2026-11-09", to: "2026-11-09" }, where: (r) => r.campaignId === "c1" }).length, 1);
  assert.equal(selectStats(s, { customerId: null, range: { from: "2026-11-09", to: "2026-11-09" }, where: () => false }).length, 0);
});

test("time buckets and series", () => {
  assert.equal(timeBucket("2026-11-26", "date:week"), "2026-11-22");
  assert.equal(timeBucket("2026-11-26", "date:quarter"), "2026-Q4");
  const pts = timeseries([row("2026-11-27", { clicks: 4, impressions: 40 })], { from: "2026-11-26", to: "2026-11-28" }, ["clicks", "ctr"]);
  assert.equal(pts.length, 3);
  assert.equal(pts[0]!.values.clicks, 0);
  assert.equal(pts[0]!.values.ctr, null);
  assert.equal(pts[1]!.values.ctr, 0.1);
});

test("auction insights are eligible-weighted with You first", () => {
  const ai = auctionInsights(
    [
      row("2026-11-27", { impression_share: 0.5, eligible: 100 }, { keys: { grain: "auctionInsight", domain: "You" } }),
      row("2026-11-28", { impression_share: 0.2, eligible: 300 }, { keys: { grain: "auctionInsight", domain: "You" } }),
      row("2026-11-28", { impression_share: 0.6, overlap_rate: 0.4, eligible: 300 }, { keys: { grain: "auctionInsight", domain: "rival.com" } }),
    ],
    ["impression_share", "overlap_rate"],
  );
  assert.equal(ai[0]!.domain, "You");
  assert.ok(Math.abs(ai[0]!.metrics.impression_share! - 0.275) < 1e-9);
  assert.equal(ai[0]!.metrics.overlap_rate, null);
  assert.equal(ai[1]!.metrics.overlap_rate, 0.4);
});

test("negatives never match close variants", () => {
  assert.ok(negativeBlocks("cheap running shoes", { text: "cheap", matchType: "BROAD" }));
  assert.ok(!negativeBlocks("cheaper running shoes", { text: "cheap", matchType: "BROAD" }));
  assert.ok(negativeBlocks("buy red shoes now", { text: "red shoes", matchType: "PHRASE" }));
  assert.ok(!negativeBlocks("shoes red", { text: "red shoes", matchType: "PHRASE" }));
  assert.ok(negativeBlocks("red shoes", { text: "red shoes", matchType: "EXACT" }));
  assert.ok(!negativeBlocks("red shoe", { text: "red shoes", matchType: "EXACT" }));
});

test("search terms: added/excluded, privacy threshold, other terms", () => {
  const s = ws([
    row("2026-11-28", { impressions: 50, clicks: 5 }, { keys: { grain: "searchTerm", searchTerm: "running shoes", matchType: "EXACT", criterionId: "k1", source: "KEYWORD" } }),
    row("2026-11-27", { impressions: 20, clicks: 1 }, { keys: { grain: "searchTerm", searchTerm: "Running  Shoes", matchType: "EXACT", criterionId: "k1", source: "KEYWORD" } }),
    row("2026-11-28", { impressions: 30 }, { keys: { grain: "searchTerm", searchTerm: "free shoes", matchType: "BROAD", criterionId: "k1", source: "KEYWORD" } }),
    row("2026-11-28", { impressions: 3 }, { keys: { grain: "searchTerm", searchTerm: "rare query", matchType: "BROAD", criterionId: "k1", source: "KEYWORD" } }),
    row("2026-11-28", { impressions: 12 }, { keys: { grain: "searchTerm", searchTerm: "(other search terms)", matchType: "BROAD", criterionId: "", source: "KEYWORD" } }),
  ]);
  const base = { customerId: "123-456-7890", campaignId: "c1", adGroupId: "g1", status: "ENABLED" as const, bidModifier: null, finalUrls: [], finalMobileUrls: [], trackingTemplate: null, finalUrlSuffix: null, labelIds: [], policy: null, quality: null, servingStatus: null, lastImpressionAt: null, source: "USER" as const, createdAt: s.now, updatedAt: s.now, cpcBid: null };
  s.google.adGroupCriteria.k1 = { ...base, id: "k1", negative: false, target: { kind: "KEYWORD", text: "running shoes", matchType: "EXACT" } };
  s.google.adGroupCriteria.n1 = { ...base, id: "n1", negative: true, target: { kind: "KEYWORD", text: "free", matchType: "BROAD" } };
  const res = buildSearchTerms(s, selectStats(s, { customerId: "123-456-7890", range: { from: "2026-11-01", to: "2026-11-28" }, grain: "searchTerm" }));
  assert.equal(res.rows.length, 2);
  assert.equal(res.rows[0]!.metrics.impressions, 70, "case/space variants merge");
  assert.equal(addedExcludedLabel(res.rows[0]!), "Added");
  assert.equal(addedExcludedLabel(res.rows[1]!), "Excluded");
  assert.equal(res.other.impressions, 15);
  assert.equal(res.total.impressions, 115);
});

test("CSV quoting", () => {
  assert.equal(toCsv("Campaigns", { from: "2026-11-01", to: "2026-11-01" }, ["a", "b"], [["x,y", 'q"']]), 'Campaigns\n"Nov 1, 2026"\na,b\n"x,y","q"""');
});

test("CSV formula guard: text that a spreadsheet would run gets an apostrophe, numbers don't", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell("+running shoes"), "'+running shoes");
  assert.equal(csvCell("@cmd"), "'@cmd");
  assert.equal(csvCell("-12.5"), "-12.5");
  assert.equal(csvCell("-$1,234.50"), '"-$1,234.50"');
  assert.equal(csvCell("+3.2%"), "+3.2%");
  assert.equal(csvCell("[rain jacket]"), "[rain jacket]");
});
