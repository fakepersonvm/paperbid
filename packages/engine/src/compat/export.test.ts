import { test } from "node:test";
import assert from "node:assert/strict";
import { compatWorld } from "./testkit.ts";
import { ExportError, exportDaily, toCsv } from "./export.ts";
import { runGaql } from "./google/search.ts";
import { metaGraphRequest } from "./meta/api.ts";

const w = compatWorld();

test("CSV follows RFC 4180 (quotes, commas, newlines, empty nulls, CRLF)", () => {
  const csv = toCsv(["a", "b", "c", "d"], [{ a: 'He said "hi"', b: "x,y", c: null, d: "line1\nline2" }, { a: 1, b: 2.5, c: 0, d: "plain" }]);
  assert.equal(csv, 'a,b,c,d\r\n"He said ""hi""","x,y",,"line1\nline2"\r\n1,2.5,0,plain\r\n');
});

test("Meta daily export matches the Graph insights numbers", () => {
  const r = exportDaily(w.state, { platform: "meta", level: "campaign", since: "2026-12-01", until: "2026-12-07" });
  assert.equal(r.level, "campaign");
  assert.equal(r.rows.length, 7);
  assert.ok(r.columns.includes("purchases") && r.columns.includes("reach"));
  const g = metaGraphRequest(w.state, { method: "GET", version: "v27.0", path: [w.metaId, "insights"], params: { level: "campaign", fields: "spend,impressions", time_increment: "1", time_range: '{"since":"2026-12-01","until":"2026-12-07"}' }, url: null });
  const graphRows = (g.body as { data: Array<{ spend: string; impressions: string; date_start: string }> }).data;
  for (const row of r.rows) {
    const match = graphRows.find((x) => x.date_start === row.date)!;
    assert.equal(String(row.spend), match.spend);
    assert.equal(String(row.impressions), match.impressions);
    assert.equal(row.platform, "meta");
    assert.equal(row.campaign_id, w.meta.campaignId);
  }
});

test("Google daily export matches GAQL and covers keyword level", () => {
  const r = exportDaily(w.state, { platform: "google", level: "campaign", since: "2026-12-01", until: "2026-12-07" });
  assert.equal(r.rows.length, 7);
  const q = runGaql(w.state, w.googleId, "SELECT segments.date, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date BETWEEN '2026-12-01' AND '2026-12-07' ORDER BY segments.date");
  r.rows.forEach((row, i) => {
    const x = q.results[i] as { segments: { date: string }; metrics: { clicks: string; costMicros: string } };
    assert.equal(row.date, x.segments.date);
    assert.equal(row.clicks, Number(x.metrics.clicks));
    assert.equal(row.spend, Number(x.metrics.costMicros) / 1e6);
  });
  const kw = exportDaily(w.state, { platform: "google", level: "keyword", since: "2026-12-01", until: "2026-12-01" });
  assert.ok(kw.rows.some((x) => x.keyword_text === "rain jacket" && x.match_type === "EXACT"));
  const csv = toCsv(kw.columns, kw.rows);
  assert.ok(csv.startsWith("date,platform,account_id,"));
});

test("export validation", () => {
  assert.throws(() => exportDaily(w.state, { platform: "meta", level: "keyword" }), ExportError);
  assert.throws(() => exportDaily(w.state, { platform: "google", since: "2026-12-05", until: "2026-12-01" }), ExportError);
  assert.throws(() => exportDaily(w.state, { platform: "google", accountId: "000-000-0000" }), ExportError);
  assert.equal(exportDaily(w.state, { platform: "google", accountId: w.googleId.replace(/-/g, ""), since: "2026-12-01", until: "2026-12-01" }).rows.length, 1);
});
