// Per-account time zones: helpers, budget days and pacing, reporting dates, DST days, legacy (UTC) workspaces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace, query } from "./engine.ts";
import { accountDate, accountDayStart, accountZone, localWindow } from "./clock.ts";
import { hoursInLocalDay, isLocalDayStart, localDateOf, localHourOf, timeZoneLabel, wallTime, zonedInstant, zonedStartOfDay, zoneOffsetMinutes } from "./time.ts";
import { readWorkspaceExport } from "./portable.ts";
import { migrateState, SCHEMA_VERSION, type MigrationReport } from "./migrate.ts";
import { packState, unpackState } from "./pack.ts";
import type { SimState, StatRow } from "./types.ts";
import { workspaceSystem } from "./workspace.ts";
import { kitAccount, kitAdvance, kitCtx, kitDataset, kitTree, type Kit } from "../meta/delivery/testkit.ts";
import { ensureMetaAccount } from "../meta/model.ts";
import { addSearchCampaign, workspaceWithGoogle } from "../google/delivery/fixtures.ts";
import { adAccountObject } from "../compat/meta/objects.ts";
import { graphTime } from "../compat/meta/graph.ts";
import type { InsightsResult } from "../meta/reporting/insights.ts";

const CHI = "America/Chicago";
const LA = "America/Los_Angeles";

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

test("zone helpers: offsets, local dates and hours, DST days, half-hour zones, no-DST zones", () => {
  assert.equal(zoneOffsetMinutes(Date.parse("2026-01-15T12:00:00Z"), CHI), -360);
  assert.equal(zoneOffsetMinutes(Date.parse("2026-07-15T12:00:00Z"), CHI), -300);
  assert.equal(zoneOffsetMinutes(Date.parse("2026-07-15T12:00:00Z"), "America/Phoenix"), -420, "Arizona has no DST");
  assert.equal(localDateOf("2026-12-01T05:59:00.000Z", CHI), "2026-11-30");
  assert.equal(localDateOf("2026-12-01T06:00:00.000Z", CHI), "2026-12-01");
  assert.equal(localHourOf("2026-12-01T06:00:00.000Z", LA), 22);
  assert.equal(wallTime("2026-12-01T06:00:00.000Z", CHI), "2026-12-01T00:00:00.000Z");
  assert.equal(zonedStartOfDay("2026-12-01", CHI), "2026-12-01T06:00:00.000Z");
  assert.equal(zonedStartOfDay("2026-12-01", LA), "2026-12-01T08:00:00.000Z");
  // US DST 2027: spring forward Sun Mar 14 (23-hour day), fall back Sun Nov 7 (25-hour day).
  assert.equal(hoursInLocalDay("2027-03-14", CHI), 23);
  assert.equal(hoursInLocalDay("2027-11-07", CHI), 25);
  assert.equal(hoursInLocalDay("2027-03-14", "America/Phoenix"), 24);
  assert.equal(zonedInstant("2027-03-14", CHI, 2), "2027-03-14T08:00:00.000Z", "2:00 AM doesn't exist: first instant after the gap (3:00 AM CDT)");
  assert.equal(zonedInstant("2027-11-07", CHI, 1), "2027-11-07T06:00:00.000Z", "1:00 AM happens twice: the first one (CDT)");
  assert.equal(zonedStartOfDay("2027-03-15", CHI), "2027-03-15T05:00:00.000Z", "midnight after spring forward is 05:00 UTC");
  assert.ok(isLocalDayStart("2027-03-15T05:00:00.000Z", CHI));
  assert.ok(!isLocalDayStart("2027-03-15T06:00:00.000Z", CHI));
  // Half-hour zone: the local day starts inside a UTC hour; the hour that crosses midnight opens the day.
  assert.equal(zonedStartOfDay("2026-12-01", "Asia/Kolkata"), "2026-11-30T18:30:00.000Z");
  assert.ok(isLocalDayStart("2026-11-30T19:00:00.000Z", "Asia/Kolkata"));
  assert.equal(localHourOf("2026-11-30T19:00:00.000Z", "Asia/Kolkata"), 0);
});

test("account.create: the account's zone drives its days; default is the brand's zone, else America/Chicago", () => {
  let s = createWorkspace({ seed: 3 });
  const ok = <T>(type: string, payload: unknown): T => {
    const r = apply<T>(s, { type, payload });
    assert.ok(r.ok, `${type}: ${JSON.stringify(r.error)}`);
    s = r.state;
    return r.data as T;
  };
  ok("brand.addFictional", { templateId: "northloop" });
  ok("brand.addFictional", { templateId: "brindlebowl" });
  const nl = ok<{ id: string }>("account.create", { platform: "meta", name: "NL", brandId: "northloop" }).id;
  const hh = ok<{ id: string }>("account.create", { platform: "google", name: "HH", brandId: "brindlebowl" }).id;
  const ny = ok<{ id: string }>("account.create", { platform: "meta", name: "NY", brandId: "brindlebowl", timezone: "America/New_York" }).id;
  assert.equal(s.accounts[nl]!.timezone, LA, "Northloop is a Portland business");
  assert.equal(s.accounts[hh]!.timezone, CHI);
  assert.equal(accountZone(s, ny), "America/New_York");
  assert.equal(s.accounts[ny]!.clockZone, "America/New_York");
  const bad = apply(s, { type: "account.create", payload: { platform: "meta", name: "X", brandId: "northloop", timezone: "Mars/Olympus" } });
  assert.equal(bad.ok, false);
  assert.equal(bad.error?.field, "timezone");
  // 2026-11-30T09:00Z is still Nov 30 everywhere in the US; at 03:00Z on Dec 1 it is Nov 30 evening in LA and Chicago.
  const late = { ...s, now: "2026-12-01T03:00:00.000Z" };
  assert.equal(accountDate(late, nl), "2026-11-30");
  assert.equal(accountDate(late, ny), "2026-11-30");
  assert.ok(accountDayStart(s, ny, "2026-12-01T05:00:00.000Z"));
});

// ---------------------------------------------------------------------------------------------
// Meta: budget days, pacing, reporting dates
// ---------------------------------------------------------------------------------------------

/** One workspace with a Chicago and a Los Angeles Meta account, each with a $100/day ad set. */
function metaPair(start: string): { k: Kit; la: Kit } {
  const k = kitAccount({ timezone: CHI, start });
  const def = workspaceSystem.commands!.find((c) => c.type === "account.create")!;
  const { id } = def.handler(k.state, def.schema.parse({ platform: "meta", name: "LA account", brandId: Object.keys(k.state.brands)[0], startingFunds: 100_000, timezone: LA }), kitCtx(k.state, "system", "la")) as { id: string };
  ensureMetaAccount(k.state, k.ctx, id);
  const la: Kit = { state: k.state, accountId: id, ctx: k.ctx };
  kitDataset(k);
  kitDataset(la);
  kitTree(k, { budget: { type: "DAILY", amount: 100 } });
  kitTree(la, { budget: { type: "DAILY", amount: 100 } });
  return { k, la };
}

const spendByDate = (s: SimState, accountId: string): Map<string, number> => {
  const m = new Map<string, number>();
  for (const r of s.stats) if (r.accountId === accountId && r.adId && !r.segment) m.set(r.date, (m.get(r.date) ?? 0) + (r.metrics.spend ?? 0));
  return m;
};

test("Meta: a Chicago and a Los Angeles account each spend their daily budget within their own local day", () => {
  const { k, la } = metaPair("2026-12-01T00:00:00.000Z");
  const s = kitAdvance(k.state, 24 * 4);
  for (const [acct, tz] of [[k.accountId, CHI], [la.accountId, LA]] as const) {
    const by = spendByDate(s, acct);
    // Delivery started on Nov 30 local evening; every row is dated by the local day it was delivered.
    assert.ok(by.has("2026-11-30"), `${tz}: evening of Nov 30 is reported on Nov 30`);
    assert.ok(!by.has("2026-12-05"), `${tz}: nothing on Dec 5 (the run ends Dec 4 afternoon/evening locally)`);
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) {
      const v = by.get(d) ?? 0;
      assert.ok(v >= 50 && v <= 175.01, `${tz} ${d}: spent $${v.toFixed(2)} of a $100 daily budget (Meta may spend up to 75% more on a day)`);
    }
    // Rows match the local date of the hour they were delivered in.
    for (const r of s.stats) if (r.accountId === acct && r.adId && !r.segment && (r.metrics.spend ?? 0) > 0) assert.ok(r.date >= "2026-11-30" && r.date <= "2026-12-04", r.date);
  }
});

test("Meta: daily budgets reset at each account's own midnight", () => {
  const { k, la } = metaPair("2026-12-01T00:00:00.000Z");
  const set = (s: SimState, acct: string) => Object.values(s.meta.adSets).find((x) => x.accountId === acct)!;
  let s = kitAdvance(k.state, 6); // 06:00Z: Chicago midnight has just started (the 06:00 hour hasn't run yet)
  assert.equal(set(s, k.accountId).delivery.spendTodayDate, "2026-11-30");
  s = kitAdvance(s, 1); // ran 06:00-07:00Z: 00:00 in Chicago, 22:00 in LA
  assert.equal(set(s, k.accountId).delivery.spendTodayDate, "2026-12-01", "Chicago's budget day turned over at 06:00 UTC");
  assert.equal(set(s, la.accountId).delivery.spendTodayDate, "2026-11-30", "LA is still on Nov 30");
  s = kitAdvance(s, 2); // through 09:00Z: LA midnight was 08:00Z
  assert.equal(set(s, la.accountId).delivery.spendTodayDate, "2026-12-01");
  assert.ok(set(s, k.accountId).delivery.spendToday < 100, "a fresh day starts from zero");
});

test("Meta: reports group by local date and 'today' is the account's today", () => {
  const { k } = metaPair("2026-12-01T00:00:00.000Z");
  const s = kitAdvance(k.state, 24 * 3 + 3); // 2026-12-04T03:00Z = Dec 3, 9 PM in Chicago
  const today = query<InsightsResult>(s, "meta.insights", { accountId: k.accountId, level: "account", datePreset: "today", fields: ["spend"] });
  assert.deepEqual([today.dateStart, today.dateStop], ["2026-12-03", "2026-12-03"], "9 PM on Dec 3 in Chicago");
  const daily = query<InsightsResult>(s, "meta.insights", { accountId: k.accountId, level: "account", timeRange: { since: "2026-11-30", until: "2026-12-03" }, timeIncrement: 1, fields: ["spend"] });
  const dates = daily.rows.map((r) => r.dateStart);
  assert.deepEqual(dates, ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"]);
  const by = spendByDate(s, k.accountId);
  for (const r of daily.rows) assert.ok(Math.abs((r.values.spend as number) - (by.get(r.dateStart) ?? 0)) < 0.02, `${r.dateStart}: report matches local-day rows`);
});

test("Meta: DST days (23 and 25 hours) keep one budget day each and reset at the new local midnight", () => {
  // Spring forward: Sun 2027-03-14 has 23 hours in Chicago; the next midnight is 05:00 UTC.
  const k = kitAccount({ timezone: CHI, start: "2027-03-13T06:00:00.000Z" });
  kitDataset(k);
  kitTree(k, { budget: { type: "DAILY", amount: 100 } });
  let s = kitAdvance(k.state, 24 + 23); // through 2027-03-15T05:00Z
  const set = () => Object.values(s.meta.adSets)[0]!;
  assert.equal(set().delivery.spendTodayDate, "2027-03-14", "the 05:00 UTC hour hasn't run yet");
  s = kitAdvance(s, 1);
  assert.equal(set().delivery.spendTodayDate, "2027-03-15", "the budget day turned over at 05:00 UTC (CDT midnight)");
  const spring = spendByDate(s, k.accountId).get("2027-03-14") ?? 0;
  assert.ok(spring > 30 && spring <= 175.01, `23-hour day spent $${spring.toFixed(2)}`);

  // Fall back: Sun 2027-11-07 has 25 hours (1:00 AM twice).
  const f = kitAccount({ timezone: CHI, start: "2027-11-06T05:00:00.000Z" });
  kitDataset(f);
  kitTree(f, { budget: { type: "DAILY", amount: 100 } });
  const s2 = kitAdvance(f.state, 24 * 3);
  const fall = spendByDate(s2, f.accountId).get("2027-11-07") ?? 0;
  assert.ok(fall > 30 && fall <= 175.01, `25-hour day spent $${fall.toFixed(2)} (still one daily budget)`);
  assert.equal(localWindow(s2, f.accountId, { from: "2027-11-08T06:00:00.000Z", to: "2027-11-08T07:00:00.000Z", dayStart: false }).dayStart, true, "CST midnight is 06:00 UTC again");
});

// ---------------------------------------------------------------------------------------------
// Google: budget days, report dates
// ---------------------------------------------------------------------------------------------

test("Google: Chicago and Los Angeles accounts spend their daily budget per local day; report days are local", () => {
  for (const tz of [CHI, LA]) {
    const { state, customerId } = workspaceWithGoogle({ seed: 21, timezone: tz });
    state.now = "2026-12-01T00:00:00.000Z";
    addSearchCampaign(state, customerId, { budget: 60, bidding: "MAXIMIZE_CLICKS" });
    const s = advance(state, 24 * 4);
    const by = new Map<string, number>();
    for (const r of s.stats) if (r.accountId === customerId && (r.keys?.grain ?? "base") === "base" && !r.segment && r.adId) by.set(r.date, (by.get(r.date) ?? 0) + (r.metrics.spend ?? 0));
    assert.ok(by.has("2026-11-30"), `${tz}: Nov 30 local evening has its own day`);
    assert.ok(!by.has("2026-12-05"), `${tz}: Dec 5 hasn't started locally`);
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) {
      const v = by.get(d) ?? 0;
      assert.ok(v > 20 && v <= 120.01, `${tz} ${d}: $${v.toFixed(2)} on a $60 average daily budget (at most 2x on a day)`);
    }
    const today = query<{ range: { from: string; to: string } }>(s, "google.report", { customerId, level: "account", dateRange: { preset: "TODAY" }, columns: ["cost"] });
    assert.deepEqual([today.range.from, today.range.to], ["2026-12-04", "2026-12-04"], `${tz}: 00:00 UTC on Dec 5 is still Dec 4 locally`);
  }
});

test("Google: the budget day turns over at local midnight across spring forward", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 22, timezone: CHI });
  state.now = "2027-03-13T06:00:00.000Z";
  const { campaignId } = addSearchCampaign(state, customerId, { budget: 60, bidding: "MAXIMIZE_CLICKS" });
  const day = (s: SimState) => (s.google.runtime as unknown as { campaigns: Record<string, { day?: string }> }).campaigns[campaignId]?.day;
  let s = advance(state, 24 + 23); // through 2027-03-15T05:00Z: the 23-hour Mar 14 is over
  assert.equal(day(s), "2027-03-14");
  s = advance(s, 1);
  assert.equal(day(s), "2027-03-15", "new budget day at 05:00 UTC (CDT midnight)");
});

// ---------------------------------------------------------------------------------------------
// Back-compat and API surfaces
// ---------------------------------------------------------------------------------------------

test("legacy workspaces (accounts without clockZone) load as explicit Etc/UTC accounts and keep UTC days", () => {
  const k = kitAccount({ timezone: CHI });
  delete k.state.accounts[k.accountId]!.clockZone; // as saved before per-account time zones
  (k.state as { schemaVersion: number }).schemaVersion = 1;
  kitDataset(k);
  kitTree(k, { budget: { type: "DAILY", amount: 100 } });
  const loaded = readWorkspaceExport({ paperbid: "workspace", exportedAt: "2026-12-01T00:00:00.000Z", state: JSON.parse(JSON.stringify(k.state)) });
  assert.equal(loaded.schemaVersion, SCHEMA_VERSION);
  assert.equal(accountZone(loaded, k.accountId), "Etc/UTC");
  assert.equal(loaded.accounts[k.accountId]!.timezone, "Etc/UTC", "the shown zone now matches how its days were computed");
  assert.equal(timeZoneLabel(loaded.accounts[k.accountId]!.timezone, Date.parse(loaded.now)), "(GMT+00:00) UTC");
  const s = kitAdvance(loaded, 15); // 09:00Z -> 00:00Z next day
  const dates = new Set(s.stats.filter((r: StatRow) => r.accountId === k.accountId).map((r) => r.date));
  assert.deepEqual([...dates].sort(), ["2026-11-30"], "rows keep UTC dates");
  const obj = adAccountObject(s, s.accounts[k.accountId]!);
  assert.equal(obj.timezone_name, "Etc/UTC");
  assert.equal(obj.timezone_offset_hours_utc, 0);
});

test("schema 1 -> 2 migration: packed and plain saves, Google customer zone, new accounts untouched, idempotent", () => {
  const { state: g, customerId } = workspaceWithGoogle({ timezone: CHI });
  let s = g;
  const r = apply<{ id: string }>(s, { type: "account.create", payload: { platform: "meta", name: "New", brandId: Object.keys(s.brands)[0]!, timezone: LA } });
  assert.ok(r.ok);
  s = r.state;
  const metaId = r.data!.id;
  assert.ok(s.google.customers[customerId], "fixture created the Google customer");
  // Make the Google account look like a pre-time-zone save.
  const legacy = JSON.parse(JSON.stringify(s)) as SimState;
  (legacy as { schemaVersion: number }).schemaVersion = 1;
  delete legacy.accounts[customerId]!.clockZone;
  // Same days before and after migration: Etc/UTC behaves exactly like the old implicit UTC.
  const before = advance(JSON.parse(JSON.stringify(legacy)) as SimState, 30);
  const report: MigrationReport = { from: 0, to: 0, utcAccounts: [], templateBrands: [] };
  const migrated = migrateState(JSON.parse(JSON.stringify(legacy)) as SimState, report);
  assert.deepEqual(report, { from: 1, to: SCHEMA_VERSION, utcAccounts: [customerId], templateBrands: [] });
  assert.equal(migrated.accounts[customerId]!.timezone, "Etc/UTC");
  assert.equal(migrated.accounts[customerId]!.clockZone, "Etc/UTC");
  assert.equal(migrated.google.customers[customerId]!.timeZone, "Etc/UTC");
  assert.equal(migrated.accounts[metaId]!.timezone, LA, "accounts with a zone are untouched");
  assert.equal(migrated.accounts[metaId]!.clockZone, LA);
  const after = advance(migrated, 30);
  assert.deepEqual(after.stats.map((x) => x.date), before.stats.map((x) => x.date), "stat dates identical");
  assert.deepEqual(after.stats.map((x) => x.metrics), before.stats.map((x) => x.metrics), "delivery identical");
  // Every load path migrates: packed saves (files, IndexedDB) and plain states.
  const fromPacked = unpackState(JSON.parse(JSON.stringify(packState(legacy))));
  assert.equal(fromPacked.schemaVersion, SCHEMA_VERSION);
  assert.equal(fromPacked.accounts[customerId]!.clockZone, "Etc/UTC");
  assert.equal(unpackState(JSON.parse(JSON.stringify(legacy)) as SimState).accounts[customerId]!.timezone, "Etc/UTC");
  // Idempotent, and a fresh workspace is already current.
  const again: MigrationReport = { from: 0, to: 0, utcAccounts: [], templateBrands: [] };
  migrateState(migrated, again);
  assert.deepEqual(again, { from: SCHEMA_VERSION, to: SCHEMA_VERSION, utcAccounts: [], templateBrands: [] });
  assert.equal(createWorkspace({ seed: 1 }).schemaVersion, SCHEMA_VERSION);
});

test("time zone labels", () => {
  assert.equal(timeZoneLabel("UTC", Date.parse("2026-12-01T00:00:00Z")), "(GMT+00:00) UTC");
  assert.equal(timeZoneLabel(CHI, Date.parse("2026-12-01T00:00:00Z")), "(GMT-06:00) America/Chicago");
  assert.equal(timeZoneLabel(CHI, Date.parse("2026-07-01T00:00:00Z")), "(GMT-05:00) America/Chicago");
  assert.equal(timeZoneLabel("Asia/Kolkata", Date.parse("2026-12-01T00:00:00Z")), "(GMT+05:30) Asia/Kolkata");
  assert.equal(localDateOf("2026-12-01T23:30:00.000Z", "Etc/UTC"), "2026-12-01");
  assert.equal(zonedStartOfDay("2026-12-01", "Etc/UTC"), "2026-12-01T00:00:00.000Z");
});

test("Graph API: ad account objects report times and offsets in the account time zone", () => {
  const k = kitAccount({ timezone: CHI });
  const obj = adAccountObject(k.state, k.state.accounts[k.accountId]!);
  assert.equal(obj.timezone_name, CHI);
  assert.equal(obj.timezone_offset_hours_utc, -6);
  assert.equal(obj.created_time, "2026-11-30T03:00:00-0600");
  assert.equal(graphTime("2026-07-01T12:00:00.000Z", CHI), "2026-07-01T07:00:00-0500");
  assert.equal(graphTime("2026-07-01T12:00:00.000Z"), "2026-07-01T12:00:00+0000");
});
