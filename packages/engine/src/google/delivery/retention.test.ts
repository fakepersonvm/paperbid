// Review-finding regressions: old Google report detail is rolled up (never silently deleted), and reported spend
// reconciles with the account to the cent and never exceeds an account spending limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, query } from "../../core/engine.ts";
import { addDays } from "../../core/time.ts";
import type { SimState } from "../../core/types.ts";
import { selectRows } from "../reporting/metrics.ts";
import { RETENTION } from "./constants.ts";
import { expandRollups, weekStart } from "./stats.ts";
import { addSearchCampaign, workspaceWithGoogle } from "./fixtures.ts";

let cached: { s: SimState; customerId: string } | null = null;
function world() {
  if (cached) return cached;
  const { state, customerId } = workspaceWithGoogle({ seed: 5 });
  state.google.customers[customerId]!.advertiserVerification = { ...(state.google.customers[customerId]!.advertiserVerification ?? {}), status: "VERIFIED" } as never;
  addSearchCampaign(state, customerId, { name: "Jackets", budget: 80, bidding: "MAXIMIZE_CLICKS" });
  cached = { s: advance(state, 24 * 56), customerId };
  return cached;
}

test("weekStart is the Monday of the week", () => {
  assert.equal(weekStart("2026-12-02"), "2026-11-30");
  assert.equal(weekStart("2026-11-30"), "2026-11-30");
  assert.equal(weekStart("2026-12-06"), "2026-11-30");
});

test("expandRollups spreads a week evenly, keeps whole numbers whole and totals exact", () => {
  const row = { date: "2026-11-30", platform: "google" as const, accountId: "a", campaignId: "c", keys: { grain: "searchTerm", searchTerm: "x", rollup: "week", through: "2026-12-06" }, metrics: { impressions: 100, clicks: 10, spend: 12.34 } };
  const all = expandRollups([row], "2026-11-01", "2026-12-31");
  assert.equal(all.length, 7);
  assert.equal(all.reduce((a, r) => a + r.metrics.clicks!, 0), 10);
  assert.equal(all.reduce((a, r) => a + r.metrics.impressions!, 0), 100);
  assert.ok(Math.abs(all.reduce((a, r) => a + r.metrics.spend!, 0) - 12.34) < 1e-6);
  assert.ok(all.every((r) => Number.isInteger(r.metrics.clicks ?? 0) && r.keys!.rollup === undefined));
  const part = expandRollups([row], "2026-12-04", "2026-12-31");
  assert.deepEqual(part.map((r) => r.date), ["2026-12-04", "2026-12-05", "2026-12-06"]);
});

test("search terms and hour segments older than the daily window are rolled up, not deleted", () => {
  const { s, customerId } = world();
  const start = s.startedAt.slice(0, 10);
  const old = s.stats.filter((r) => r.platform === "google" && r.keys?.grain === "searchTerm" && r.date < addDays(s.now.slice(0, 10), -RETENTION.detailGrainDays - 7));
  assert.ok(old.length > 0, "old search term detail still exists");
  assert.ok(old.every((r) => r.keys?.rollup === "week" || r.keys?.rollup === "month"), "as weekly (then monthly) rollups");

  assert.ok(s.stats.some((r) => r.platform === "google" && r.segment?.hour !== undefined && r.keys?.rollup === "month"), "hour-of-day rolled up by month");
  // A rollup bucket never claims days that are still stored as daily rows (ranges starting mid-bucket stay exact).
  for (const r of s.stats) {
    if (r.platform !== "google" || !r.keys?.rollup) continue;
    const daily = s.stats.some((d) => d !== r && !d.keys?.rollup && d.keys?.batch === undefined && d.campaignId === r.campaignId && (d.groupId ?? "") === (r.groupId ?? "") && (d.keys?.grain ?? "base") === (r.keys!.grain ?? "base") && JSON.stringify(d.segment ?? {}) === JSON.stringify(r.segment ?? {}) && d.date >= r.date && d.date <= r.keys!.through! && (d.keys?.searchTerm ?? "") === (r.keys!.searchTerm ?? "") && (d.keys?.criterionId ?? "") === (r.keys!.criterionId ?? ""));
    assert.ok(!daily, `rollup ${r.date}..${r.keys.through} overlaps daily rows`);
    // ...and never starts before the campaign's first day of data (the workspace starts Nov 30, mid-month).
    assert.ok(r.date >= start, `rollup starts ${r.date}, before the first day ${start}`);
  }
  // The first two weeks still report clicks.
  const rows = selectRows(s, { accountId: customerId, from: start, to: addDays(start, 13), grain: "searchTerm", segment: "any" });
  assert.ok(rows.reduce((a, r) => a + (r.metrics.clicks ?? 0), 0) > 0);
  // Expansion preserves totals: the all-time sum equals the stored rows' sum.
  const stored = s.stats.filter((r) => r.platform === "google" && r.accountId === customerId && r.keys?.grain === "searchTerm" && (!r.availableAt || r.availableAt <= s.now));
  const all = selectRows(s, { accountId: customerId, from: "2000-01-01", to: "2100-01-01", grain: "searchTerm", segment: "any" });
  const sum = (xs: typeof all) => xs.reduce((a, r) => a + (r.metrics.clicks ?? 0), 0);
  assert.equal(sum(all), sum(stored));
  const st = query<{ rows: unknown[] }>(s, "google.searchTerms", { customerId, dateRange: { from: start, to: addDays(start, 20) } });
  assert.ok(st.rows.length > 0, "Search terms for an old range are still available");
});

test("weekly rollups older than weeklyRollupDays fold into one row per month, totals unchanged", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 6 });
  state.google.customers[customerId]!.advertiserVerification = { ...(state.google.customers[customerId]!.advertiserVerification ?? {}), status: "VERIFIED" } as never;
  addSearchCampaign(state, customerId, { name: "Jackets", budget: 60, bidding: "MAXIMIZE_CLICKS" });
  const s = advance(state, 24 * 84);
  const today = s.now.slice(0, 10);
  const detail = s.stats.filter((r) => r.platform === "google" && r.keys?.grain === "searchTerm");
  // A weekly pass runs every Saturday, so a week can wait up to 7 more days before it folds.
  assert.ok(detail.every((r) => r.keys?.rollup !== "week" || r.keys.through! >= addDays(today, -RETENTION.weeklyRollupDays - 14)), "no stale weekly rollups");
  const months = detail.filter((r) => r.keys?.rollup === "month");
  assert.ok(months.length > 0, "old search terms are kept as monthly rows");
  assert.ok(months.every((r) => r.keys!.through! >= r.date && r.keys!.through!.slice(0, 7) >= r.date.slice(0, 7)));
  const stored = detail.filter((r) => !r.availableAt || r.availableAt <= s.now);
  const all = selectRows(s, { accountId: customerId, from: "2000-01-01", to: "2100-01-01", grain: "searchTerm", segment: "any" });
  const clicks = (xs: Array<{ metrics: Record<string, number> }>) => xs.reduce((a, r) => a + (r.metrics.clicks ?? 0), 0);
  assert.equal(clicks(all), clicks(stored));
});

test("reported Google spend equals the account's amount spent to the cent", () => {
  const { s, customerId } = world();
  let sum = 0;
  for (const r of s.stats) if (r.platform === "google" && r.accountId === customerId && (r.keys?.grain ?? "base") === "base" && !r.segment && r.adId) sum += r.metrics.spend ?? 0;
  assert.equal(Math.round(sum * 100) / 100, s.accounts[customerId]!.amountSpent);
});

test("a $333 account limit is never over-reported", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 9 });
  addSearchCampaign(state, customerId, { name: "Jackets", budget: 150, bidding: "MAXIMIZE_CLICKS" });
  const capped = apply(state, { type: "account.update", payload: { accountId: customerId, spendCap: 333 }, actor: "system" }).state;
  const s = advance(capped, 24 * 6);
  let sum = 0;
  for (const r of s.stats) if (r.platform === "google" && r.accountId === customerId && (r.keys?.grain ?? "base") === "base" && !r.segment && r.adId) sum += r.metrics.spend ?? 0;
  assert.ok(s.accounts[customerId]!.amountSpent <= 333);
  assert.ok(Math.round(sum * 100) / 100 <= 333, `reported ${sum}`);
});

test("clicks, impressions and cost become visible within the hour after each batch (Google's 1-hour freshness target)", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 41 });
  addSearchCampaign(state, customerId, { budget: 200, keywords: [{ text: "rain jacket", matchType: "BROAD" }] });
  const s = advance(state, 30);
  const batchRows = s.stats.filter((r) => r.platform === "google" && r.accountId === customerId && r.keys?.batch !== undefined && r.availableAt);
  assert.ok(batchRows.length > 0, "intraday batch rows were written");
  for (const r of batchRows) {
    const at = new Date(Date.parse(r.availableAt!));
    // Hourly batches (UTC fixture): batch N covers hour N and is visible 1 hour after it ends.
    assert.equal(at.getTime() - Date.parse(`${r.date}T00:00:00Z`), (Number(r.keys!.batch) + 2) * 3_600_000, `availableAt ${r.availableAt}`);
  }
});
