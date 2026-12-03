import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MINIMUM_BUDGETS, MINIMUM_BUDGET_TIERS, minimumBudgetRow, minimumBudgetTier } from "./spec/bidding.ts";
import { createWorkspace, advance } from "../core/engine.ts";
import { createRng } from "../core/rng.ts";
import type { Ctx, SimState } from "../core/types.ts";
import {
  attributedValue,
  attrKey,
  computeAdvantageState,
  computeDeliveryStatus,
  defaultAudience,
  defaultAttribution,
  defaultPlacements,
  draftsOf,
  emptyCreativeSpec,
  emptyDeliveryRuntime,
  emptyLearningState,
  emptyReview,
  ensureMetaAccount,
  formatAudienceRange,
  metaError,
  minDailyBudget,
  minLifetimeBudget,
  newImageHash,
  newMetaId,
  significantEdits,
  withDraft,
  effectiveDailyBudget,
  searchDetailedTargeting,
} from "./model.ts";
import { OBJECTIVES, GOALS_BY_OBJECTIVE, PERFORMANCE_GOALS, META_OBJECTIVES, defaultGoalFor } from "./spec/objectives.ts";
import { attributionSettingLabel, windowsForSetting } from "./spec/attribution.ts";
import { PLACEMENTS, META_PLACEMENT_POSITIONS } from "./spec/placements.ts";
import { COLUMN_PRESETS, COLUMNS } from "./spec/reporting.ts";
import type { MetaAd, MetaAdSet, MetaCampaign } from "./types.ts";

function testCtx(state: SimState): Ctx {
  return {
    now: state.now,
    rng: createRng(1),
    actor: "user",
    nextId(key) {
      const n = (state.counters[key] ?? 0) + 1;
      state.counters[key] = n;
      return n;
    },
    notify() {},
    ref() {},
  };
}

function withAccount(): { state: SimState; accountId: string; ctx: Ctx } {
  const state = createWorkspace({ seed: 7 });
  state.brands["b1"] = { id: "b1", name: "Bluebird Coffee", source: "fictional", vertical: "food", description: "", website: "https://bluebird.example", aov: 40 };
  const accountId = "act_1234567890";
  state.accounts[accountId] = { id: accountId, platform: "meta", name: "Bluebird", currency: "USD", timezone: "America/Chicago", brandId: "b1", status: "active", balance: 1000, amountSpent: 0, spendCap: null, createdAt: state.now };
  return { state, accountId, ctx: testCtx(state) };
}

function makeTree(state: SimState, ctx: Ctx, accountId: string) {
  const now = state.now;
  const base = { accountId, createdAt: now, updatedAt: now, publishedAt: now, draft: null, archivedAt: null, deletedAt: null, issues: [], duplicatedFrom: null, experimentId: null };
  const campaign: MetaCampaign = {
    ...base,
    id: newMetaId(state, ctx, "campaign"),
    name: "Sales",
    status: "ACTIVE",
    objective: "OUTCOME_SALES",
    buyingType: "AUCTION",
    specialAdCategories: [],
    specialAdCategoryCountries: [],
    advantagePlusSetup: true,
    advantageCampaignBudget: true,
    budget: { type: "DAILY", amount: 50 },
    bidStrategy: "LOWEST_COST_WITHOUT_CAP",
    bidAmount: null,
    roasGoal: null,
    budgetSchedules: [],
    spendCap: null,
    catalogId: null,
    schedule: null,
    abTestEnabled: false,
    tags: [],
    draft: null,
    advantageState: { state: "DISABLED", budget: "DISABLED", audience: "DISABLED", placement: "DISABLED" },
    lastSignificantEditAt: null,
    delivery: emptyDeliveryRuntime(),
    budgetAllocation: {},
  };
  const adSet: MetaAdSet = {
    ...base,
    id: newMetaId(state, ctx, "adset"),
    campaignId: campaign.id,
    name: "Ad set",
    status: "ACTIVE",
    conversionLocation: "WEBSITE",
    performanceGoal: "OFFSITE_CONVERSIONS",
    conversionEvent: { datasetId: "1", appId: null, eventName: "Purchase", customConversionId: null },
    pageId: null,
    appId: null,
    messagingApps: [],
    budget: null,
    budgetSchedules: [],
    bidStrategy: null,
    bidAmount: null,
    roasGoal: null,
    billingEvent: "IMPRESSIONS",
    spendLimits: null,
    schedule: { startTime: now, endTime: null },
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
    draft: null,
    learning: { ...emptyLearningState("OFFSITE_CONVERSIONS"), phase: "learning", eventsSinceStart: 12 },
    delivery: emptyDeliveryRuntime(),
    audienceSize: null,
    pausedAt: null,
  };
  const ad: MetaAd = {
    ...base,
    id: newMetaId(state, ctx, "ad"),
    campaignId: campaign.id,
    adSetId: adSet.id,
    name: "Ad",
    status: "ACTIVE",
    identity: { pageId: null, instagramAccountId: null, useFacebookPageForInstagram: false },
    creative: emptyCreativeSpec(),
    tracking: { websiteEvents: true, datasetId: "1", appEvents: false, offlineEvents: false, urlParameters: "" },
    draft: null,
    creativeId: null,
    review: { ...emptyReview(), status: "APPROVED" },
    delivery: emptyDeliveryRuntime(),
    rankings: { quality: "UNKNOWN", engagementRate: "UNKNOWN", conversionRate: "UNKNOWN", updatedAt: null },
    creativeHealth: { baseQuality: 0.5, fatigue: 0 },
    postId: null,
  };
  state.meta.campaigns[campaign.id] = campaign;
  state.meta.adSets[adSet.id] = adSet;
  state.meta.ads[ad.id] = ad;
  return { campaign, adSet, ad };
}

test("meta init creates an empty, versioned state", () => {
  const s = createWorkspace();
  assert.equal(s.meta.version, 1);
  assert.deepEqual(s.meta.campaigns, {});
  assert.deepEqual(s.meta.adLibrary, []);
});

test("newMetaId: 18-digit, unique across levels, increasing, deterministic", () => {
  const { state, ctx } = withAccount();
  const ids = [newMetaId(state, ctx, "campaign"), newMetaId(state, ctx, "adset"), newMetaId(state, ctx, "ad"), newMetaId(state, ctx, "campaign")];
  for (const id of ids) assert.match(id, /^\d{18}$/);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids[3]! > ids[0]!);
  const again = withAccount();
  assert.equal(newMetaId(again.state, again.ctx, "campaign"), ids[0]);
  assert.match(newMetaId(state, ctx, "page"), /^\d{15}$/);
  assert.match(newMetaId(state, ctx, "instagram"), /^17841\d{12}$/);
  assert.match(newMetaId(state, ctx, "audience"), /^238\d{14}$/);
  assert.match(newImageHash(state, ctx, "x.jpg"), /^[0-9a-f]{32}$/);
});

test("ensureMetaAccount bootstraps business, page, IG and settings once per brand", () => {
  const { state, accountId, ctx } = withAccount();
  const s1 = ensureMetaAccount(state, ctx, accountId);
  const s2 = ensureMetaAccount(state, ctx, accountId);
  assert.equal(s1, s2);
  assert.equal(Object.keys(state.meta.businesses).length, 1);
  const page = state.meta.pages[s1.defaultPageId!];
  assert.equal(page?.name, "Bluebird Coffee");
  assert.ok(s1.defaultInstagramAccountId && state.meta.instagramAccounts[s1.defaultInstagramAccountId]);
  assert.equal(s1.billing.paymentMethods.length, 1);
  // A second account of the same brand shares the business portfolio.
  state.accounts["act_2"] = { ...state.accounts[accountId]!, id: "act_2" };
  const s3 = ensureMetaAccount(state, ctx, "act_2");
  assert.equal(s3.businessId, s1.businessId);
  assert.equal(Object.keys(state.meta.pages).length, 1);
});

test("metaSystem tick bootstraps accounts created after init", () => {
  const { state, accountId } = withAccount();
  assert.equal(state.meta.accounts[accountId], undefined);
  const next = advance(state, 1);
  assert.ok(next.meta.accounts[accountId]);
});

test("advantage state requires all three levers and an eligible objective", () => {
  const { state, ctx, accountId } = withAccount();
  const { campaign, adSet } = makeTree(state, ctx, accountId);
  assert.equal(computeAdvantageState(campaign, [adSet]).state, "ADVANTAGE_PLUS_SALES");
  assert.equal(computeAdvantageState({ ...campaign, advantageCampaignBudget: false }, [adSet]).state, "DISABLED");
  const manual = { ...adSet, placements: { ...adSet.placements, mode: "manual" as const } };
  const r = computeAdvantageState(campaign, [manual]);
  assert.equal(r.state, "DISABLED");
  assert.equal(r.placement, "DISABLED");
  assert.equal(computeAdvantageState({ ...campaign, objective: "OUTCOME_TRAFFIC" }, [adSet]).state, "DISABLED");
});

test("significant edits: audience any change, budget > 20%, name never", () => {
  const { state, ctx, accountId } = withAccount();
  const { campaign, adSet } = makeTree(state, ctx, accountId);
  assert.deepEqual(significantEdits("adset", adSet, { name: "New" }), []);
  assert.deepEqual(significantEdits("adset", adSet, { audience: { ...adSet.audience, ageMin: 25 } }), ["audience"]);
  assert.deepEqual(significantEdits("campaign", campaign, { budget: { type: "DAILY", amount: 55 } }), []);
  assert.deepEqual(significantEdits("campaign", campaign, { budget: { type: "DAILY", amount: 70 } }), ["budget.amount"]);
  assert.deepEqual(significantEdits("ad", { creative: emptyCreativeSpec() }, { creative: { ...emptyCreativeSpec(), headlines: ["Hi"] } }), ["creative"]);
});

test("delivery status: draft, learning, in review, campaign off, account unsettled", () => {
  const { state, ctx, accountId } = withAccount();
  ensureMetaAccount(state, ctx, accountId);
  const { campaign, adSet, ad } = makeTree(state, ctx, accountId);
  assert.equal(computeDeliveryStatus(state, "adset", adSet.id)?.status, "learning");
  assert.equal(computeDeliveryStatus(state, "campaign", campaign.id)?.status, "active");
  assert.equal(computeDeliveryStatus(state, "ad", ad.id)?.label, "Active");
  ad.review.status = "PENDING_REVIEW";
  assert.equal(computeDeliveryStatus(state, "ad", ad.id)?.status, "in_review");
  assert.equal(computeDeliveryStatus(state, "adset", adSet.id)?.status, "in_review");
  ad.review.status = "APPROVED";
  campaign.status = "PAUSED";
  assert.equal(computeDeliveryStatus(state, "ad", ad.id)?.status, "campaign_off");
  campaign.status = "ACTIVE";
  state.accounts[accountId]!.status = "unsettled";
  assert.equal(computeDeliveryStatus(state, "adset", adSet.id)?.status, "account_unsettled");
  state.accounts[accountId]!.status = "active";
  ad.publishedAt = null;
  assert.equal(computeDeliveryStatus(state, "ad", ad.id)?.status, "draft");
  assert.equal(computeDeliveryStatus(state, "adset", adSet.id)?.status, "no_ads");
  assert.ok(draftsOf(state, accountId).some((d) => d.id === ad.id && d.isNew));
});

test("withDraft overlays unpublished changes", () => {
  const { state, ctx, accountId } = withAccount();
  const { campaign } = makeTree(state, ctx, accountId);
  campaign.draft = { changes: { name: "Renamed" }, createdAt: state.now, updatedAt: state.now, actor: "user" };
  assert.equal(withDraft(campaign).name, "Renamed");
  assert.equal(campaign.name, "Sales");
  assert.equal(computeDeliveryStatus(state, "campaign", campaign.id)?.inDraft, true);
});

test("metaError fills templates and prefixes Graph API codes for API actors", () => {
  const ui = metaError("budgetTooLow", { min: "$1.00" }, { field: "budget.amount", actor: "user" });
  assert.equal(ui.message, "Your daily budget must be at least $1.00.");
  assert.equal(ui.field, "budget.amount");
  const api = metaError("nameRequired", { level: "campaign" }, { actor: "api" });
  assert.equal(api.message, "(#100) Please enter a campaign name.");
  assert.equal(metaError("nameRequired", { level: "ad set" }).message, "Please enter an ad set name.");
  assert.equal(metaError("nameRequired", { level: "ad" }).message, "Please enter an ad name.");
  assert.equal(metaError("nameTooLong", { level: "ad set", max: 400 }).message, "Ad set names can't be longer than 400 characters.");
});

test("budgets: minimums, lifetime minimum, scheduled increases", () => {
  // Minimums come from the sim's minimum_budgets table (sim values), by currency and billing-frequency tier.
  assert.equal(minDailyBudget("REACH", "IMPRESSIONS"), 1);
  assert.equal(minDailyBudget("LINK_CLICKS", "LINK_CLICKS"), 5);
  assert.equal(minDailyBudget("APP_INSTALLS", "APP_INSTALLS"), 40);
  assert.equal(minLifetimeBudget(1, "2026-12-01T00:00:00.000Z", "2026-12-08T00:00:00.000Z"), 7);
  const sched = [{ startTime: "2026-11-27T00:00:00.000Z", endTime: "2026-12-01T00:00:00.000Z", increaseType: "PERCENT" as const, value: 50 }];
  assert.equal(effectiveDailyBudget({ type: "DAILY", amount: 100 }, sched, "2026-11-29T10:00:00.000Z"), 150);
  assert.equal(effectiveDailyBudget({ type: "DAILY", amount: 100 }, sched, "2026-12-02T10:00:00.000Z"), 100);
});

test("attribution: windows, labels, attributed sums", () => {
  const s = defaultAttribution();
  assert.deepEqual(windowsForSetting(s), ["7d_click", "1d_ev", "1d_view"]);
  assert.equal(attributionSettingLabel(s), "7-day click, 1-day engage-through or 1-day view");
  const m = { [attrKey("purchases", "1d_click")]: 3, [attrKey("purchases", "7d_click")]: 5, [attrKey("purchases", "1d_view")]: 2, [attrKey("purchases", "1d_ev")]: 1 };
  assert.equal(attributedValue(m, "purchases", s), 8);
  assert.equal(attributedValue(m, "purchases", { ...s, clickThroughDays: 1, viewThroughDays: 0, engageThroughDays: 0 }), 3);
  assert.equal(attributedValue(m, "purchases", s, "1d_view"), 2);
});

test("spec consistency", () => {
  for (const o of META_OBJECTIVES) {
    const info = OBJECTIVES[o];
    const table = GOALS_BY_OBJECTIVE[o];
    for (const loc of info.conversionLocations) assert.ok(table[loc]?.length, `${o}/${loc} has goals`);
    assert.ok(defaultGoalFor(o, info.defaultConversionLocation), `${o} default goal`);
    for (const goals of Object.values(table)) for (const g of goals ?? []) assert.ok(PERFORMANCE_GOALS[g], g);
  }
  for (const id of META_PLACEMENT_POSITIONS) assert.equal(PLACEMENTS[id].id, id);
  const colIds = new Set(COLUMNS.map((c) => c.id));
  for (const [name, preset] of Object.entries(COLUMN_PRESETS)) for (const c of preset.columns) assert.ok(colIds.has(c), `${name}: ${c}`);
  assert.ok(searchDetailedTargeting("coffee").length > 0);
  assert.ok(searchDetailedTargeting("", { specialAdCategory: true }).every((o) => o.allowedInSpecialAdCategories));
  assert.equal(formatAudienceRange(1_200_000, 1_400_000), "1.2M - 1.4M");
  assert.equal(formatAudienceRange(10, 900), "Below 1,000");
});

test("minimum budgets: a minimum_budgets-style table by currency and tier, labelled as sim values, read by validation", () => {
  const usd = minimumBudgetRow("USD")!;
  assert.equal(minDailyBudget("REACH", "IMPRESSIONS", "USD"), usd.min_daily_budget_imp / usd.offset);
  assert.equal(minDailyBudget("THRUPLAY", "THRUPLAY", "USD"), usd.min_daily_budget_video_views / usd.offset);
  assert.equal(minimumBudgetTier("POST_ENGAGEMENT"), "min_daily_budget_high_freq");
  assert.equal(minimumBudgetTier("APP_INSTALLS"), "min_daily_budget_low_freq");
  const jpy = minimumBudgetRow("jpy")!;
  assert.equal(jpy.offset, 1, "zero-decimal currency");
  assert.equal(minDailyBudget("REACH", "IMPRESSIONS", "JPY"), jpy.min_daily_budget_imp);
  assert.notEqual(minDailyBudget("LINK_CLICKS", "LINK_CLICKS", "GBP"), minDailyBudget("LINK_CLICKS", "LINK_CLICKS", "INR"), "minimums vary by currency");
  assert.equal(minDailyBudget("REACH", "IMPRESSIONS", "XYZ"), minDailyBudget("REACH", "IMPRESSIONS", "USD"), "unknown currency falls back to USD");
  for (const r of MINIMUM_BUDGETS) for (const t of MINIMUM_BUDGET_TIERS) assert.ok(Number.isInteger(r[t]) && r[t] > 0, `${r.currency} ${t}`);
  // The spec no longer states fixed $1 / $5 / $40 amounts as Meta's numbers.
  const spec = readFileSync(new URL("./spec/bidding.ts", import.meta.url), "utf8");
  assert.doesNotMatch(spec, /MIN_DAILY_BUDGET_USD/);
  assert.match(spec, /SIM VALUES/);
});
