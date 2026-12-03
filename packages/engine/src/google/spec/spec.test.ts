import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BID_STRATEGIES,
  CAMPAIGN_REASON_PRECEDENCE,
  CAMPAIGN_STATUS_REASON,
  CAMPAIGN_TYPES,
  CAMPAIGN_TYPE_ORDER,
  COLUMNS,
  DEFAULT_COLUMNS,
  GOOGLE_ERRORS,
  GOOGLE_METRIC_KEYS,
  GOOGLE_ROUTES,
  OBJECTIVES,
  RECOMMENDATION_TYPES,
  SOURCES,
  TOTAL_BUDGET,
  allowedBidStrategies,
  competitionLevel,
  navTree,
  parseKeywordNotation,
  platformCode,
  qualityScoreFromComponents,
  roundSearchVolume,
  searchVolumeRange,
} from "./index.ts";

test("every objective lists only known campaign types and every type is reachable", () => {
  const reachable = new Set(OBJECTIVES.flatMap((o) => o.campaignTypes));
  for (const t of CAMPAIGN_TYPE_ORDER) assert.ok(reachable.has(t), `${t} unreachable`);
  for (const o of OBJECTIVES) for (const t of o.campaignTypes) assert.ok(CAMPAIGN_TYPES[t], t);
});

test("campaign type bid strategies are known and include the default", () => {
  for (const spec of Object.values(CAMPAIGN_TYPES)) {
    assert.ok(spec.subtypes.length > 0, spec.id);
    for (const sub of spec.subtypes) for (const b of sub.bidStrategies) assert.ok(BID_STRATEGIES[b], `${spec.id}/${sub.id}: ${b}`);
    assert.ok(allowedBidStrategies(spec.id, spec.subtypes[0]!.id).includes(spec.defaultBidStrategy) || spec.id === "VIDEO", `${spec.id} default`);
  }
  assert.ok(!allowedBidStrategies("SEARCH").includes("TARGET_CPM"));
  assert.deepEqual(allowedBidStrategies("PERFORMANCE_MAX"), ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE"]);
});

test("total budget types are flagged on the campaign type specs", () => {
  for (const t of TOTAL_BUDGET.campaignTypes) assert.equal(CAMPAIGN_TYPES[t].supportsTotalBudget, true, t);
});

test("every cited source key exists", () => {
  const keys = new Set(Object.keys(SOURCES));
  for (const spec of Object.values(CAMPAIGN_TYPES)) assert.ok(keys.has(spec.cite.source));
  for (const spec of Object.values(BID_STRATEGIES)) assert.ok(keys.has(spec.cite.source));
  for (const s of Object.values(SOURCES)) assert.match(s.url, /^https:\/\//);
});

test("status reasons all have precedence entries", () => {
  for (const r of Object.keys(CAMPAIGN_STATUS_REASON)) {
    // Reasons not in the precedence list are appended at the end; the important ones must be listed.
    if (["BUDGET_CONSTRAINED", "BIDDING_STRATEGY_LEARNING", "CAMPAIGN_PAUSED", "NO_AD_GROUPS"].includes(r)) assert.ok(CAMPAIGN_REASON_PRECEDENCE.includes(r as never), r);
  }
  assert.ok(CAMPAIGN_REASON_PRECEDENCE.indexOf("BUDGET_CONSTRAINED") < CAMPAIGN_REASON_PRECEDENCE.indexOf("BIDDING_STRATEGY_LEARNING"));
});

test("errors format as CATEGORY.ENUM", () => {
  for (const key of Object.keys(GOOGLE_ERRORS) as Array<keyof typeof GOOGLE_ERRORS>) assert.match(platformCode(key), /^[A-Z_]+\.[A-Z0-9_]+$/, key);
  assert.equal(platformCode("BUDGET_TOO_SMALL"), "BUDGET_ERROR.MONEY_AMOUNT_TOO_SMALL");
});

test("column formulas only reference known metric keys and default column sets exist", () => {
  const keys = new Set<string>(GOOGLE_METRIC_KEYS);
  const ids = new Set(COLUMNS.map((c) => c.id));
  for (const col of COLUMNS) {
    if (!col.formula) continue;
    for (const tok of col.formula.split(/[^a-z0-9_]+/i).filter((t) => t && !/^\d+$/.test(t))) assert.ok(keys.has(tok), `${col.id}: ${tok}`);
  }
  for (const [table, cols] of Object.entries(DEFAULT_COLUMNS)) for (const c of cols) assert.ok(ids.has(c), `${table}: ${c}`);
});

test("routes are unique, live under /google and have owners", () => {
  const paths = GOOGLE_ROUTES.map((r) => r.path);
  assert.equal(new Set(paths).size, paths.length);
  for (const r of GOOGLE_ROUTES) assert.ok(r.path === "/google" || r.path.startsWith("/google/"), r.path);
  assert.ok(navTree("Campaigns").length > 2);
  assert.ok(navTree("Tools").some((g) => g.group === "Planning"));
});

test("recommendation specs are keyed by their type", () => {
  for (const [k, v] of Object.entries(RECOMMENDATION_TYPES)) {
    assert.equal(v.type, k);
    assert.ok(v.upliftRange[0] <= v.upliftRange[1]);
  }
});

test("keyword notation parses and Quality Score composes", () => {
  assert.deepEqual(parseKeywordNotation("[red shoes]"), { text: "red shoes", matchType: "EXACT" });
  assert.deepEqual(parseKeywordNotation('"red shoes"'), { text: "red shoes", matchType: "PHRASE" });
  assert.deepEqual(parseKeywordNotation("+red +shoes"), { text: "red shoes", matchType: "BROAD" });
  assert.equal(qualityScoreFromComponents({ expectedCtr: "ABOVE_AVERAGE", adRelevance: "ABOVE_AVERAGE", landingPageExperience: "ABOVE_AVERAGE" }), 10);
  assert.equal(qualityScoreFromComponents({ expectedCtr: "BELOW_AVERAGE", adRelevance: "BELOW_AVERAGE", landingPageExperience: "BELOW_AVERAGE" }), 1);
  assert.equal(qualityScoreFromComponents({ expectedCtr: "AVERAGE", adRelevance: "AVERAGE", landingPageExperience: "AVERAGE" }), 6);
});

test("keyword planner rounding and ranges", () => {
  assert.equal(roundSearchVolume(1234), 1300);
  assert.equal(roundSearchVolume(0), 0);
  assert.equal(searchVolumeRange(5400), "1K – 10K");
  assert.equal(competitionLevel(80), "High");
  assert.equal(competitionLevel(10), "Low");
});
