import { test } from "node:test";
import assert from "node:assert/strict";
import { GaqlError, likeToRegExp, parseGaql, tokenize } from "./gaql.ts";
import { dateBounds, duringRange } from "./search.ts";

const code = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    if (e instanceof GaqlError) return e.code;
    throw e;
  }
  return "NO_ERROR";
};

test("parses a full query with every clause", () => {
  const q = parseGaql(`
    SELECT campaign.id, campaign.name, segments.date, metrics.cost_micros
    FROM campaign
    WHERE segments.date DURING LAST_30_DAYS
      AND campaign.status IN ('ENABLED', 'PAUSED')
      AND metrics.impressions > 100
      AND campaign.name LIKE '%Brand%'
      AND campaign.end_date IS NOT NULL
    ORDER BY metrics.cost_micros DESC, campaign.name
    LIMIT 50
    PARAMETERS include_drafts=true`);
  assert.deepEqual(q.select, ["campaign.id", "campaign.name", "segments.date", "metrics.cost_micros"]);
  assert.equal(q.from, "campaign");
  assert.equal(q.where.length, 5);
  assert.deepEqual(q.where[0], { field: "segments.date", operator: "DURING", value: { kind: "literal", value: "LAST_30_DAYS" } });
  assert.equal(q.where[1]!.operator, "IN");
  assert.deepEqual(q.where[1]!.value, { kind: "list", items: [{ kind: "string", value: "ENABLED" }, { kind: "string", value: "PAUSED" }] });
  assert.deepEqual(q.where[2]!.value, { kind: "number", value: 100, raw: "100" });
  assert.equal(q.where[3]!.operator, "LIKE");
  assert.equal(q.where[4]!.operator, "IS NOT NULL");
  assert.deepEqual(q.orderBy, [
    { field: "metrics.cost_micros", direction: "DESC" },
    { field: "campaign.name", direction: "ASC" },
  ]);
  assert.equal(q.limit, 50);
  assert.deepEqual(q.parameters, { include_drafts: "true" });
});

test("keywords are case-insensitive; field names are not", () => {
  const q = parseGaql("select campaign.id from campaign where campaign.status = ENABLED order by campaign.id desc limit 5");
  assert.equal(q.from, "campaign");
  assert.equal(q.where[0]!.value.kind, "literal");
  assert.equal(q.orderBy[0]!.direction, "DESC");
  assert.equal(code(() => parseGaql("SELECT Campaign.Id FROM campaign")), "BAD_FIELD_NAME");
});

test("BETWEEN, NOT IN, NOT LIKE, CONTAINS ANY, REGEXP_MATCH, IS NULL", () => {
  const q = parseGaql(
    "SELECT campaign.id FROM campaign WHERE segments.date BETWEEN '2026-11-01' AND '2026-11-30' AND campaign.id NOT IN (1, 2) AND campaign.name NOT LIKE 'Test%' AND campaign.labels CONTAINS ANY ('customers/1/labels/2') AND campaign.name REGEXP_MATCH '(?i).*sale.*' AND campaign.tracking_url_template IS NULL",
  );
  assert.deepEqual(q.where.map((c) => c.operator), ["BETWEEN", "NOT IN", "NOT LIKE", "CONTAINS ANY", "REGEXP_MATCH", "IS NULL"]);
  assert.deepEqual(q.where[0]!.value, { kind: "between", from: { kind: "string", value: "2026-11-01" }, to: { kind: "string", value: "2026-11-30" } });
});

test("syntax errors use the real QueryError enum names", () => {
  assert.equal(code(() => parseGaql("")), "EXPECTED_SELECT");
  assert.equal(code(() => parseGaql("campaign.id FROM campaign")), "EXPECTED_SELECT");
  assert.equal(code(() => parseGaql("SELECT campaign.id")), "EXPECTED_FROM");
  assert.equal(code(() => parseGaql("SELECT campaign.id campaign")), "EXPECTED_FROM");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.name = 'x")), "STRING_NOT_TERMINATED");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.id IN ()")), "PROHIBITED_EMPTY_LIST_IN_CONDITION");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.id IN 5")), "EXPECTED_LIST");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.id = (1, 2)")), "EXPECTED_SINGLE_VALUE");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE segments.date BETWEEN '2026-11-01'")), "EXPECTED_AND");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE segments.date DURING 'LAST_7_DAYS'")), "INVALID_VALUE_WITH_DURING_OPERATOR");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign LIMIT 0")), "LIMIT_VALUE_TOO_LOW");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign LIMIT ten")), "BAD_LIMIT_VALUE");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign ORDER campaign.id")), "EXPECTED_BY");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.id == 1")), "BAD_VALUE");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.id = 1 OR campaign.id = 2")), "UNEXPECTED_INPUT");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.name LIKE Sale")), "INVALID_VALUE_WITH_LIKE_OPERATOR");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign PARAMETERS foo=true")), "BAD_PARAMETER_NAME");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.id IN ('1', 2)")), "PROHIBITED_VALUE_COMBINATION_IN_LIST");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.name = 'é' AND campaign.id = é")), "BAD_SYMBOL");
  assert.equal(code(() => parseGaql("SELECT campaign.id FROM campaign WHERE campaign.id >")), "UNEXPECTED_END_OF_QUERY");
});

test("tokenizer handles escapes, negative numbers and positions", () => {
  const t = tokenize("WHERE a.b = 'it\\'s' AND c.d >= -1.5");
  assert.deepEqual(
    t.map((x) => [x.kind, x.text]),
    [
      ["ident", "WHERE"],
      ["ident", "a.b"],
      ["op", "="],
      ["string", "it's"],
      ["ident", "AND"],
      ["ident", "c.d"],
      ["op", ">="],
      ["number", "-1.5"],
      ["eof", ""],
    ],
  );
  const q = "SELECT campaign.id FROM campaign WHERE campaign.name = 'x";
  assert.throws(() => parseGaql(q), (e: unknown) => e instanceof GaqlError && e.position === q.indexOf("'"));
});

test("LIKE patterns: % and _ wildcards, escapes, case-sensitive", () => {
  assert.ok(likeToRegExp("%Brand%").test("My Brand campaign"));
  assert.ok(!likeToRegExp("%brand%").test("My Brand campaign"));
  assert.ok(likeToRegExp("Q_ 2026").test("Q4 2026"));
  assert.ok(likeToRegExp("100\\%").test("100%"));
  assert.ok(!likeToRegExp("100\\%").test("1000"));
  assert.ok(likeToRegExp("a.b(c)").test("a.b(c)"));
});

test("DURING literals resolve like Google Ads (LAST_7_DAYS excludes today)", () => {
  const today = "2026-12-03"; // a Thursday
  assert.deepEqual(duringRange("TODAY", today), { from: "2026-12-03", to: "2026-12-03" });
  assert.deepEqual(duringRange("YESTERDAY", today), { from: "2026-12-02", to: "2026-12-02" });
  assert.deepEqual(duringRange("LAST_7_DAYS", today), { from: "2026-11-26", to: "2026-12-02" });
  assert.deepEqual(duringRange("LAST_30_DAYS", today), { from: "2026-11-03", to: "2026-12-02" });
  assert.deepEqual(duringRange("THIS_MONTH", today), { from: "2026-12-01", to: "2026-12-03" });
  assert.deepEqual(duringRange("LAST_MONTH", today), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(duringRange("THIS_WEEK_SUN_TODAY", today), { from: "2026-11-29", to: "2026-12-03" });
  assert.deepEqual(duringRange("THIS_WEEK_MON_TODAY", today), { from: "2026-11-30", to: "2026-12-03" });
  assert.deepEqual(duringRange("LAST_WEEK_SUN_SAT", today), { from: "2026-11-22", to: "2026-11-28" });
  assert.deepEqual(duringRange("LAST_WEEK_MON_SUN", today), { from: "2026-11-23", to: "2026-11-29" });
  assert.deepEqual(duringRange("LAST_BUSINESS_WEEK", today), { from: "2026-11-23", to: "2026-11-27" });
});

test("date bounds combine filters and validate periods", () => {
  const b = (where: string) => dateBounds(parseGaql(`SELECT campaign.id FROM campaign WHERE ${where}`), "2026-12-03");
  assert.deepEqual(b("segments.date >= '2026-11-10' AND segments.date < '2026-11-20'"), { from: "2026-11-10", to: "2026-11-19" });
  assert.deepEqual(b("segments.date DURING LAST_30_DAYS AND segments.date > '2026-11-20'"), { from: "2026-11-21", to: "2026-12-02" });
  assert.deepEqual(b("segments.date IN ('2026-11-05', '2026-11-01')"), { from: "2026-11-01", to: "2026-11-05" });
  assert.deepEqual(b("segments.month = '2026-11-01'"), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(b("segments.week = '2026-11-23'"), { from: "2026-11-23", to: "2026-11-29" });
  assert.deepEqual(b("segments.quarter = '2026-10-01'"), { from: "2026-10-01", to: "2026-12-31" });
  assert.deepEqual(b("segments.year = 2025"), { from: "2025-01-01", to: "2025-12-31" });
  assert.equal(code(() => b("segments.week = '2026-11-24'")), "MISALIGNED_DATE_FOR_FILTER");
  assert.equal(code(() => b("segments.month = '2026-11-15'")), "MISALIGNED_DATE_FOR_FILTER");
  assert.equal(code(() => b("segments.date = '11/01/2026'")), "INVALID_DATE_FORMAT");
  assert.equal(code(() => b("segments.date BETWEEN '2026-11-30' AND '2026-11-01'")), "DATE_RANGE_TOO_NARROW");
  assert.equal(code(() => b("segments.date > '2026-11-30' AND segments.date < '2026-11-01'")), "DATE_RANGE_TOO_NARROW");
});
