// Run: node --test apps/web/src/lib/meta/manage/*.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorkspace, meta, type SimState } from "@paperbid/engine";

type MetaAdSet = meta.MetaAdSet;
type MetaCampaign = meta.MetaCampaign;
const { defaultAttribution, defaultAudience, defaultPlacements, emptyDeliveryRuntime, emptyLearningState } = meta;
import { buildRows } from "./rows.ts";
import { activityFor, describeEntry } from "./activity.ts";

const ACCT = "act_42";

function world(cbo: boolean): SimState {
  const s = createWorkspace({ seed: 3, start: "2026-11-29T10:00:00.000Z" });
  s.accounts[ACCT] = { id: ACCT, platform: "meta", name: "T", currency: "USD", timezone: "UTC", brandId: "b", status: "active", balance: 500, amountSpent: 0, spendCap: null, createdAt: s.now };
  const base = { accountId: ACCT, createdAt: s.now, updatedAt: s.now, publishedAt: s.now, draft: null, archivedAt: null, deletedAt: null, issues: [], duplicatedFrom: null, experimentId: null };
  s.meta.campaigns.c1 = {
    ...base,
    id: "c1",
    name: "Holiday sales",
    status: "ACTIVE",
    objective: "OUTCOME_SALES",
    buyingType: "AUCTION",
    specialAdCategories: [],
    specialAdCategoryCountries: [],
    advantagePlusSetup: false,
    advantageCampaignBudget: cbo,
    budget: cbo ? { type: "DAILY", amount: 50 } : null,
    bidStrategy: cbo ? "COST_CAP" : null,
    bidAmount: null,
    roasGoal: null,
    budgetSchedules: [],
    spendCap: null,
    catalogId: null,
    schedule: null,
    abTestEnabled: false,
    tags: [],
    advantageState: { state: "DISABLED", budget: "DISABLED", audience: "DISABLED", placement: "DISABLED" },
    lastSignificantEditAt: null,
    delivery: emptyDeliveryRuntime(),
    budgetAllocation: {},
  } as MetaCampaign;
  s.meta.adSets.s1 = {
    ...base,
    id: "s1",
    campaignId: "c1",
    name: "US broad",
    status: "ACTIVE",
    conversionLocation: "WEBSITE",
    performanceGoal: "LINK_CLICKS",
    conversionEvent: null,
    pageId: null,
    appId: null,
    messagingApps: [],
    budget: cbo ? null : { type: "DAILY", amount: 20 },
    budgetSchedules: [],
    bidStrategy: null,
    bidAmount: null,
    roasGoal: null,
    billingEvent: "IMPRESSIONS",
    spendLimits: null,
    schedule: { startTime: s.now, endTime: null },
    dayparting: [],
    attribution: defaultAttribution(),
    audience: defaultAudience("US"),
    placements: defaultPlacements(),
    frequencyCap: null,
    productSetId: null,
    dynamicCreative: false,
    dsaBeneficiary: null,
    dsaPayor: null,
    valueRuleSetId: null,
    learning: emptyLearningState("LINK_CLICKS"),
    delivery: emptyDeliveryRuntime(),
    audienceSize: null,
    pausedAt: null,
    draft: { changes: { name: "US broad v2" }, createdAt: s.now, updatedAt: s.now, actor: "user" },
  } as MetaAdSet;
  return s;
}

test("budget and bid strategy columns follow campaign budget mode", () => {
  const abo = world(false);
  const [c] = buildRows(abo, { accountId: ACCT, level: "campaign" });
  assert.equal(c!.budget.kind, "using_adset");
  assert.equal(c!.bidStrategy, "Using ad set bid strategy");
  const [s] = buildRows(abo, { accountId: ACCT, level: "adset" });
  assert.equal(s!.budget.kind, "amount");
  assert.equal(s!.budget.amount, 20);
  assert.equal(s!.name, "US broad v2"); // draft overlay
  assert.equal(s!.hasDraft, true);
  assert.equal(s!.delivery.inDraft, true);
  assert.equal(s!.delivery.label, "No ads");
  assert.equal(s!.endTime, null);

  const cbo = world(true);
  const [cc] = buildRows(cbo, { accountId: ACCT, level: "campaign" });
  assert.equal(cc!.budget.kind, "amount");
  assert.equal(cc!.bidStrategy, "Cost per result goal");
  assert.equal(buildRows(cbo, { accountId: ACCT, level: "adset" })[0]!.budget.kind, "using_campaign");
  assert.equal(buildRows(cbo, { accountId: ACCT, level: "adset", campaignIds: ["other"] }).length, 0);
});

test("activity history describes log entries per account", () => {
  const s = world(false);
  s.log.push(
    { seq: 1, at: s.now, actor: "mcp", type: "meta.adset.update", payload: { adSetId: "s1", changes: { budget: { type: "DAILY", amount: 40 } }, asDraft: false }, ok: true, refs: ["s1"] },
    { seq: 2, at: s.now, actor: "user", type: "meta.entities.setStatus", payload: { level: "campaign", ids: ["c1"], status: "PAUSED" }, ok: true, refs: ["c1"] },
    { seq: 3, at: s.now, actor: "user", type: "google.campaign.create", payload: {}, ok: true },
  );
  const rows = activityFor(s, ACCT);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.activity, "Campaign status updated");
  assert.equal(rows[0]!.details, "Active → Inactive");
  assert.equal(rows[1]!.activity, "Ad set budget updated");
  assert.equal(rows[1]!.changedBy, "You (MCP / AI assistant)");
  assert.match(rows[1]!.details, /\$40\.00/);
  assert.equal(describeEntry(s, s.log[2]!), null);
  assert.equal(activityFor(s, ACCT, { entityId: "s1" }).length, 1);
});
