// OWNER: google-features. Tests for standalone budgets, payload round-trips, billing ledger rows written by commands,
// Smart Bidding seasonality adjustments / data exclusions, Keyword Planner forecasts and the retired / new campaign
// types (Smart, Call-only ads, Hotel, Things to do, Local Services).
import { test } from "node:test";
import assert from "node:assert/strict";
import { RSA, searchCampaign, world } from "./test-helpers.ts";
import { zonedInstant, zonedStartOfDay } from "../../core/time.ts";

// ---------------------------------------------------------------------------------------------
// Standalone (non-shared) campaign budgets
// ---------------------------------------------------------------------------------------------

test("budget.create shared=false: a standalone budget attaches to exactly one campaign", () => {
  const w = world();
  const { id } = w.ok<{ id: string }>("google.budget.create", { customerId: w.cid, name: "Spring budget", amount: 40, shared: false });
  const b = w.s.google.budgets[id]!;
  assert.equal(b.explicitlyShared, false);
  assert.equal(b.period, "DAILY");
  const c1 = searchCampaign(w, { name: "S1", budget: { budgetId: id } });
  assert.equal(c1.budgetId, id);
  // A second campaign can't use another campaign's own budget.
  const e = w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S2", budget: { budgetId: id } });
  assert.equal(e.platformCode, "BUDGET_ERROR.CANNOT_USE_IMPLICITLY_SHARED_CAMPAIGN_BUDGET_WITH_MULTIPLE_CAMPAIGNS");
  assert.equal(e.field, "budget.budgetId");
  // Duplicate names among non-removed budgets are rejected.
  assert.equal(w.err("google.budget.create", { customerId: w.cid, name: "spring budget", amount: 10, shared: false }).platformCode, "BUDGET_ERROR.DUPLICATE_NAME");
});

test("budget.create shared=false: total budgets need an end date and setBudget moves a campaign to an unused standalone budget", () => {
  const w = world();
  const { id: total } = w.ok<{ id: string }>("google.budget.create", { customerId: w.cid, name: "Flight", totalAmount: 900, shared: false });
  assert.equal(w.s.google.budgets[total]!.period, "CUSTOM_PERIOD");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "No end", budget: { budgetId: total } }).field, "endDate");
  assert.equal(w.err("google.budget.create", { customerId: w.cid, name: "Shared total", totalAmount: 900 }).field, "totalAmount");
  assert.equal(w.err("google.budget.create", { customerId: w.cid, name: "Neither", shared: false }).field, "amount");

  const sc = searchCampaign(w);
  const { id: daily } = w.ok<{ id: string }>("google.budget.create", { customerId: w.cid, name: "New daily", amount: 75, shared: false });
  w.ok("google.campaign.setBudget", { campaignId: sc.id, budgetId: daily });
  assert.equal(w.s.google.campaigns[sc.id]!.budgetId, daily);
  assert.equal(w.s.google.budgets[sc.budgetId]!.status, "REMOVED", "the old inline budget is retired");
  // Can't switch a daily campaign onto a total budget.
  assert.equal(w.err("google.campaign.setBudget", { campaignId: sc.id, budgetId: total }).platformCode, "CAMPAIGN_ERROR.CANNOT_CHANGE_BUDGET_PERIOD");
});

// ---------------------------------------------------------------------------------------------
// UI payload fields are accepted consistently
// ---------------------------------------------------------------------------------------------

test("campaign.create accepts adGroups[].keywords[].source and display.migrationNotice under strict validation", () => {
  const w = world();
  const r = w.ok<{ keywordIds: string[] }>("google.campaign.create", {
    customerId: w.cid,
    type: "SEARCH",
    name: "With sources",
    budget: { amount: 20 },
    adGroups: [{ name: "AG", keywords: [{ text: "[trail shoes]", source: "KEYWORD_PLANNER" }, { text: "running shoes" }], ads: [RSA] }],
  });
  assert.equal(w.s.google.adGroupCriteria[r.keywordIds[0]!]!.source, "KEYWORD_PLANNER");
  assert.equal(w.s.google.adGroupCriteria[r.keywordIds[1]!]!.source, "USER");
  const d = w.ok<{ id: string; warnings: string[] }>("google.campaign.create", { customerId: w.cid, type: "DISPLAY", name: "Display", budget: { amount: 20 }, display: { migrationNotice: true, optimizedTargetingDefault: false } });
  assert.equal(w.s.google.campaigns[d.id]!.display!.optimizedTargetingDefault, false);
  assert.equal(w.s.google.campaigns[d.id]!.display!.migrationNotice, true);
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "Bad source", budget: { amount: 20 }, adGroups: [{ name: "AG", keywords: [{ text: "x", source: "MAGIC" }] }] }).code, "invalid_parameter");
});

// ---------------------------------------------------------------------------------------------
// Billing rows written by commands keep a running balance
// ---------------------------------------------------------------------------------------------

test("billing.makePayment: balanceAfter is the previous row's balance plus the amount", () => {
  const w = world();
  w.ok("google.billing.setup", { customerId: w.cid, setup: "MANUAL" });
  if (!w.s.google.customers[w.cid]!.billing.paymentMethod) w.ok("google.billing.setPaymentMethod", { customerId: w.cid, kind: "CARD", label: "Visa" });
  w.ok("google.billing.makePayment", { customerId: w.cid, amount: 100 });
  w.ok("google.billing.makePayment", { customerId: w.cid, amount: 50 });
  const tx = w.s.google.customers[w.cid]!.billing.transactions;
  let bal = 0;
  for (const t of tx) {
    bal = Math.round((bal + t.amount) * 100) / 100;
    assert.equal(t.balanceAfter, bal, `${t.description}`);
  }
  assert.equal(tx.at(-1)!.amount, -50);
});

// ---------------------------------------------------------------------------------------------
// Seasonality adjustments and data exclusions
// ---------------------------------------------------------------------------------------------

test("seasonalityAdjustment.create/update/remove: validation, warnings, list status", () => {
  const w = world();
  const sc = searchCampaign(w);
  const day = (n: number) => new Date(Date.parse(w.s.now) + n * 86_400_000).toISOString().slice(0, 10);
  const base = { customerId: w.cid, name: "Black Friday flash sale", scope: "CAMPAIGN", campaignIds: [sc.id], start: day(2), end: day(4), conversionRateModifier: 1.5 };
  const { id, warnings } = w.ok<{ id: string; warnings: string[] }>("google.seasonalityAdjustment.create", base);
  assert.deepEqual(warnings, []);
  const a = w.s.google.biddingAdjustments![id]!;
  // Dates and times are account time (America/Chicago by default), stored as UTC instants.
  const tz = w.s.accounts[w.cid]!.timezone;
  assert.equal(a.start, zonedStartOfDay(day(2), tz));
  assert.equal(a.end, zonedStartOfDay(day(5), tz), "a date-only end date covers the whole day");
  assert.equal(w.err("google.seasonalityAdjustment.create", base).platformCode, "BIDDING_ERROR.DUPLICATE_NAME");
  assert.equal(w.err("google.seasonalityAdjustment.create", { ...base, name: "x", conversionRateModifier: 11 }).field, "conversionRateModifier");
  assert.equal(w.err("google.seasonalityAdjustment.create", { ...base, name: "x", start: day(5), end: day(3) }).field, "end");
  assert.equal(w.err("google.seasonalityAdjustment.create", { ...base, name: "x", start: day(-5), end: day(-2) }).field, "end");
  assert.equal(w.err("google.seasonalityAdjustment.create", { ...base, name: "x", campaignIds: [] }).field, "campaignIds");
  assert.equal(w.err("google.seasonalityAdjustment.create", { ...base, name: "x", campaignIds: ["999"] }).field, "campaignIds.0");
  assert.equal(w.err("google.seasonalityAdjustment.create", { ...base, name: "x", scope: "CHANNEL", campaignIds: undefined, channelTypes: ["VIDEO"] }).field, "channelTypes.0");
  const long = w.ok<{ warnings: string[] }>("google.seasonalityAdjustment.create", { ...base, name: "Holiday season", scope: "CHANNEL", campaignIds: undefined, channelTypes: ["SEARCH", "PERFORMANCE_MAX"], start: day(1), end: day(30), devices: ["MOBILE"] });
  assert.match(long.warnings[0]!, /1 to 7 days/);
  let list = w.q<Array<{ id: string; uiStatus: string; conversionRateChangePercent: number }>>("google.biddingAdjustments.list", { customerId: w.cid, kind: "SEASONALITY_ADJUSTMENT" });
  assert.equal(list.length, 2);
  assert.equal(list.find((x) => x.id === id)!.uiStatus, "Upcoming");
  assert.equal(list.find((x) => x.id === id)!.conversionRateChangePercent, 50);
  w.ok("google.seasonalityAdjustment.update", { seasonalityAdjustmentId: id, conversionRateModifier: 0.8, name: "Renamed" });
  assert.equal(w.s.google.biddingAdjustments![id]!.conversionRateModifier, 0.8);
  assert.equal(w.s.google.biddingAdjustments![id]!.name, "Renamed");
  // Switching scope requires the new scope's list.
  assert.equal(w.err("google.seasonalityAdjustment.update", { seasonalityAdjustmentId: id, scope: "CHANNEL" }).field, "channelTypes");
  w.ok("google.seasonalityAdjustment.remove", { seasonalityAdjustmentId: id });
  assert.equal(w.err("google.seasonalityAdjustment.update", { seasonalityAdjustmentId: id, name: "again" }).platformCode, "OPERATION_ACCESS_DENIED_ERROR.OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE");
  list = w.q("google.biddingAdjustments.list", { customerId: w.cid });
  assert.equal(list.length, 1);
  assert.ok(w.q<Array<{ summary: string }>>("google.changeHistory", { customerId: w.cid }).some((e) => /Seasonality adjustment "Black Friday flash sale" created/.test(e.summary)));
});

test("dataExclusion.create/update/remove: past dates allowed, supported types only, removal warns", () => {
  const w = world();
  const sc = searchCampaign(w);
  const day = (n: number) => new Date(Date.parse(w.s.now) + n * 86_400_000).toISOString().slice(0, 10);
  const { id } = w.ok<{ id: string }>("google.dataExclusion.create", { customerId: w.cid, name: "Tag outage", scope: "CAMPAIGN", campaignIds: [sc.id], start: `${day(-3)} 06:00`, end: `${day(-1)} 18:30` });
  const a = w.s.google.biddingAdjustments![id]!;
  assert.equal(a.kind, "DATA_EXCLUSION");
  assert.equal(a.conversionRateModifier, null);
  const tz = w.s.accounts[w.cid]!.timezone;
  assert.equal(a.end, zonedInstant(day(-1), tz, 18), "account time, rounded down to the hour");
  // Data exclusions aren't available for Demand Gen (seasonality adjustments are).
  const dg = w.err("google.dataExclusion.create", { customerId: w.cid, name: "DG", scope: "CHANNEL", channelTypes: ["DEMAND_GEN"], start: day(-1), end: day(0) });
  assert.equal(dg.field, "channelTypes.0");
  assert.equal(w.err("google.dataExclusion.create", { customerId: w.cid, name: "Bad", scope: "CAMPAIGN", campaignIds: [sc.id], channelTypes: ["SEARCH"], start: day(-1), end: day(0) }).field, "channelTypes");
  w.ok("google.dataExclusion.update", { dataExclusionId: id, end: day(0) });
  assert.equal(w.s.google.biddingAdjustments![id]!.end, zonedStartOfDay(day(1), tz));
  const r = w.ok<{ warnings: string[] }>("google.dataExclusion.remove", { dataExclusionId: id });
  assert.match(r.warnings[0]!, /learn from the affected data again/);
  assert.equal(w.q<unknown[]>("google.biddingAdjustments.list", { customerId: w.cid, kind: "DATA_EXCLUSION", includeRemoved: true }).length, 1);
});

// ---------------------------------------------------------------------------------------------
// Advertiser verification overdue: label and explanation reach the campaign list and export
// ---------------------------------------------------------------------------------------------

test("ADVERTISER_VERIFICATION_OVERDUE: campaign list and campaign.get carry the label; the spec exports it", async () => {
  const { CAMPAIGN_STATUS_REASON } = await import("../spec/statuses.ts");
  const { google } = await import("../../index.ts");
  const w = world();
  const sc = searchCampaign(w);
  const s = structuredClone(w.s);
  const av = s.google.customers[w.cid]!.advertiserVerification;
  av.status = "PENDING_USER_ACTION";
  av.dueAt = new Date(Date.parse(s.now) - 3_600_000).toISOString();
  w.s = s;
  const row = w.q<Array<{ id: string; statusReasons: Array<{ reason: string; label: string; explanation: string }> }>>("google.campaigns.list", { customerId: w.cid }).find((r) => r.id === sc.id)!;
  const r = row.statusReasons.find((x) => x.reason === "ADVERTISER_VERIFICATION_OVERDUE");
  assert.ok(r, JSON.stringify(row.statusReasons));
  assert.equal(r.label, CAMPAIGN_STATUS_REASON.ADVERTISER_VERIFICATION_OVERDUE.label);
  assert.match(r.explanation, /Advertiser verification/);
  assert.equal(google.googleSpec.CAMPAIGN_STATUS_REASON.ADVERTISER_VERIFICATION_OVERDUE.label, "Not eligible: Account paused (advertiser verification)");
});

// ---------------------------------------------------------------------------------------------
// Keyword Planner forecast is an engine query (the UI can drop its own model)
// ---------------------------------------------------------------------------------------------

test("google.keywordPlanner.forecast: inline plan returns totals, keyword rows and a bid curve; a budget caps cost", () => {
  const w = world();
  type Fx = { totals: { clicks: number; cost: number; impressions: number; conversions: number } | null; adGroups: unknown[]; keywords: unknown[]; bidCurve: unknown[] };
  const base = { customerId: w.cid, keywords: [{ text: "trail running shoes", matchType: "PHRASE" }, { text: "running shoes", matchType: "EXACT" }], bidStrategy: { type: "MANUAL_CPC", maxCpc: 2 } };
  const fx = w.q<Fx>("google.keywordPlanner.forecast", base);
  assert.ok(fx.totals && fx.totals.clicks > 0 && fx.totals.cost > 0, JSON.stringify(fx.totals));
  assert.equal(fx.keywords.length, 2);
  assert.equal(fx.adGroups.length, 1);
  assert.ok(fx.bidCurve.length > 1);
  const capped = w.q<Fx & { forecastPeriod: { days: number } }>("google.keywordPlanner.forecast", { ...base, bidStrategy: { type: "MAXIMIZE_CLICKS", dailyBudget: 0.1 } });
  assert.ok(capped.totals!.cost <= 0.1 * capped.forecastPeriod.days + 0.01, `a $0.10/day budget caps forecast cost (${capped.totals!.cost})`);
});

// ---------------------------------------------------------------------------------------------
// Retired campaign types and ad types (late 2026)
// ---------------------------------------------------------------------------------------------

test("campaign.create: Smart, Hotel and Things to do campaigns can no longer be created, with the replacement", () => {
  const w = world();
  const smart = w.err("google.campaign.create", { customerId: w.cid, type: "SMART", name: "Smart", budget: { amount: 10 } });
  assert.equal(smart.platformCode, "SMART_CAMPAIGN_ERROR.CREATION_FAILED");
  assert.match(smart.message, /September 23, 2026/);
  assert.equal(smart.field, "type");
  const hotel = w.err("google.campaign.create", { customerId: w.cid, type: "HOTEL", name: "Hotel", budget: { amount: 10 } });
  assert.match(hotel.message, /Search campaigns for Travel/);
  const ttd = w.err("google.campaign.create", { customerId: w.cid, type: "TRAVEL", name: "Things to do", budget: { amount: 10 } });
  assert.match(ttd.message, /Things to do/);
  assert.equal(Object.keys(w.s.google.campaigns).length, 0);
});

test("ad.create: call-only ads can't be created any more; call assets on RSAs replace them", () => {
  const w = world();
  const sc = searchCampaign(w);
  const e = w.err("google.ad.create", { adGroupId: sc.adGroupIds[0], ad: { type: "CALL_AD", businessName: "Northloop", phoneNumber: "+15555550100" } });
  assert.equal(e.platformCode, "AD_ERROR.CANNOT_CREATE_DEPRECATED_ADS");
  assert.match(e.message, /call asset/);
  const e2 = w.err("google.ad.create", { adGroupId: sc.adGroupIds[0], ad: { ...RSA, phoneNumber: "+15555550100" } });
  assert.equal(e2.field, "ad.phoneNumber");
});

test("campaign.create LOCAL_SERVICES needs local_service brand; other types reject localServices settings", () => {
  const w = world({ template: "brazoswick-plumbing" });
  w.ok("google.linkedAccount.link", { customerId: w.cid, kind: "BUSINESS_PROFILE", id: "bp-1" });
  const r = w.ok<{ id: string; warnings: string[] }>("google.campaign.create", { customerId: w.cid, type: "LOCAL_SERVICES", objective: "LEADS", name: "Leads", budget: { amount: 80 }, bidding: { type: "TARGET_CPA", targetCpa: 70 } });
  const c = w.s.google.campaigns[r.id]!;
  assert.equal(c.bidding.type, "MAXIMIZE_CONVERSIONS", "Target CPA is a target on Maximize conversions (leads)");
  assert.equal(c.bidding.targetCpa, 70);
  assert.ok(Object.values(w.s.google.conversionActions).some((a) => a.name === "Local Services leads" && a.category === "QUALIFIED_LEAD"));
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S", budget: { amount: 10 }, localServices: { messageLeads: false } }).field, "localServices");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "LOCAL_SERVICES", objective: "SALES", name: "Sales LSA", budget: { amount: 10 } }).field, "type");
  // Shared budgets aren't available for Local Services.
  const { id: shared } = w.ok<{ id: string }>("google.budget.create", { customerId: w.cid, name: "Pool", amount: 50 });
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "LOCAL_SERVICES", objective: "LEADS", name: "Pooled", budget: { budgetId: shared } }).field, "budget.budgetId");
});
