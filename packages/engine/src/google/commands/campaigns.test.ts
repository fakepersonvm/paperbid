import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace } from "../../core/engine.ts";
import { ASSET_GROUP, RSA, linkedMerchant, searchCampaign, world } from "./test-helpers.ts";
import type { GoogleCampaign } from "../types.ts";

test("search campaign publish creates budget, ad group, keywords, ad, default targeting and change history", () => {
  const w = world();
  const r = searchCampaign(w);
  const c = w.s.google.campaigns[r.id]!;
  assert.equal(c.type, "SEARCH");
  assert.equal(c.status, "ENABLED");
  assert.equal(w.s.google.budgets[r.budgetId]!.amount, 50);
  assert.equal(r.adGroupIds.length, 1);
  assert.equal(r.keywordIds.length, 3);
  assert.equal(r.adIds.length, 1);
  const crit = Object.values(w.s.google.campaignCriteria).filter((x) => x.campaignId === r.id);
  assert.ok(crit.some((x) => x.target.kind === "LOCATION" && x.target.geoTargetConstantId === 2840), "defaults to United States");
  assert.ok(crit.some((x) => x.target.kind === "LANGUAGE" && x.target.languageConstantId === 1000), "defaults to English");
  assert.ok(c.search?.aiMax.enabled, "AI Max on by default in the UI");
  assert.equal(c.serving.bidStrategy.status, "LEARNING_NEW");
  const hist = w.q<Array<{ summary: string }>>("google.changeHistory", { customerId: w.cid });
  assert.ok(hist.some((h) => h.summary.includes('Search campaign "Search 1" created with budget $50.00/day')));
  assert.ok(w.s.google.customers[w.cid]!.onboarding.completed);
});

test("campaign name must be unique and dates validated", () => {
  const w = world();
  searchCampaign(w);
  const dup = w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "search 1", budget: { amount: 10 } });
  assert.equal(dup.platformCode, "CAMPAIGN_ERROR.DUPLICATE_CAMPAIGN_NAME");
  assert.equal(dup.field, "name");
  const past = w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S2", budget: { amount: 10 }, startDate: "2020-01-01" });
  assert.equal(past.platformCode, "CAMPAIGN_ERROR.CANNOT_SET_DATE_TO_PAST");
  const end = w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S2", budget: { amount: 10 }, startDate: "2026-12-10", endDate: "2026-12-05" });
  assert.equal(end.platformCode, "CAMPAIGN_ERROR.START_DATE_AFTER_END_DATE");
});

test("budget amount rules: minimum, cents, maximum", () => {
  const w = world();
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S", budget: { amount: 0 } }).platformCode, "BUDGET_ERROR.MONEY_AMOUNT_TOO_SMALL");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S", budget: { amount: 10.005 } }).platformCode, "BUDGET_ERROR.NON_MULTIPLE_OF_MINIMUM_CURRENCY_UNIT");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S", budget: { amount: 5_000_000 } }).platformCode, "BUDGET_ERROR.MONEY_AMOUNT_TOO_LARGE");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S" }).field, "budget.amount");
});

test("campaign total budgets: types, end date and 3-90 day duration", () => {
  const w = world();
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "T", budget: { totalAmount: 500 } }).platformCode, "CAMPAIGN_ERROR.END_DATE_TIME_REQUIRED_FOR_TOTAL_BUDGET");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "T", budget: { totalAmount: 500 }, startDate: "2026-12-01", endDate: "2026-12-02" }).platformCode, "CAMPAIGN_ERROR.DURATION_TOO_LONG_FOR_TOTAL_BUDGET");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "T", budget: { totalAmount: 500 }, startDate: "2026-12-01", endDate: "2027-04-01" }).platformCode, "CAMPAIGN_ERROR.DURATION_TOO_LONG_FOR_TOTAL_BUDGET");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "DISPLAY", name: "T", budget: { totalAmount: 500 }, startDate: "2026-12-01", endDate: "2026-12-10" }).platformCode, "BUDGET_ERROR.CAMPAIGN_BUDGET_PERIOD_NOT_AVAILABLE");
  const r = w.ok<{ id: string; budgetId: string }>("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "T", budget: { totalAmount: 500 }, startDate: "2026-12-01", endDate: "2026-12-10", bidding: { type: "MAXIMIZE_CLICKS" } });
  assert.equal(w.s.google.budgets[r.budgetId]!.period, "CUSTOM_PERIOD");
  // Target impression share isn't in the Search total-budget list? (it is) — tCPA via TARGET_CPA normalizes to Max conversions.
  assert.equal(w.err("google.budget.update", { budgetId: r.budgetId, amount: 20 }).platformCode, "CAMPAIGN_ERROR.CANNOT_CHANGE_BUDGET_PERIOD");
  assert.equal(w.err("google.campaign.update", { campaignId: r.id, endDate: null }).platformCode, "CAMPAIGN_ERROR.END_DATE_TIME_REQUIRED_FOR_TOTAL_BUDGET");
});

test("shared budgets: create, use on Search, not on PMax, can't remove while in use", () => {
  const w = world();
  const b = w.ok<{ id: string }>("google.budget.create", { customerId: w.cid, name: "Shared A", amount: 100 });
  assert.equal(w.err("google.budget.create", { customerId: w.cid, name: "shared a", amount: 100 }).platformCode, "BUDGET_ERROR.DUPLICATE_NAME");
  const r = searchCampaign(w, { budget: { budgetId: b.id } });
  assert.equal(w.s.google.campaigns[r.id]!.budgetId, b.id);
  assert.equal(w.err("google.budget.remove", { budgetId: b.id }).platformCode, "BUDGET_ERROR.CAMPAIGN_BUDGET_IN_USE");
  const { merchantId } = linkedMerchant(w);
  void merchantId;
  const pm = w.err("google.campaign.create", { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "SALES", name: "PMax", budget: { budgetId: b.id }, assetGroups: [ASSET_GROUP] });
  assert.equal(pm.platformCode, "CAMPAIGN_ERROR.CAMPAIGN_CANNOT_USE_SHARED_BUDGET");
  // Move the campaign back to its own budget, then the shared budget can be removed.
  w.ok("google.campaign.setBudget", { campaignId: r.id, amount: 30 });
  assert.equal(w.s.google.budgets[w.s.google.campaigns[r.id]!.budgetId]!.amount, 30);
  w.ok("google.budget.remove", { budgetId: b.id });
});

test("bidding: ECPC removed, strategy availability per type, Target CPA normalizes on Search", () => {
  const w = world();
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S", budget: { amount: 10 }, bidding: { type: "ENHANCED_CPC" } }).platformCode, "BIDDING_ERROR.ENHANCED_CPC_NOT_AVAILABLE");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S", budget: { amount: 10 }, bidding: { type: "MANUAL_CPC", enhancedCpcEnabled: true } }).field, "bidding.enhancedCpcEnabled");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S", budget: { amount: 10 }, bidding: { type: "TARGET_CPM", targetCpm: 5 } }).platformCode, "BIDDING_ERROR.INVALID_ANONYMOUS_BIDDING_STRATEGY_TYPE");
  const r = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S", budget: { amount: 10 }, bidding: { type: "TARGET_CPA", targetCpa: 25 } });
  const c = w.s.google.campaigns[r.id]!;
  assert.equal(c.bidding.type, "MAXIMIZE_CONVERSIONS");
  assert.equal(c.bidding.targetCpa, 25);
  assert.equal(w.err("google.campaign.setBidding", { campaignId: r.id, bidding: { type: "TARGET_IMPRESSION_SHARE" } }).platformCode, "BIDDING_ERROR.BIDDING_STRATEGY_TARGET_REQUIRED");
  assert.equal(w.err("google.campaign.setBidding", { campaignId: r.id, bidding: { type: "MAXIMIZE_CLICKS", targetCpa: 10 } }).platformCode, "FIELD_ERROR.VALUE_MUST_BE_UNSET");
  w.ok("google.campaign.setBidding", { campaignId: r.id, bidding: { type: "TARGET_IMPRESSION_SHARE", targetImpressionShare: { location: "ABSOLUTE_TOP_OF_PAGE", fraction: 0.5, maxCpcBidLimit: 4 } } });
  assert.equal(w.s.google.campaigns[r.id]!.bidding.targetImpressionShare?.fraction, 0.5);
  const hist = w.q<Array<{ summary: string }>>("google.changeHistory", { customerId: w.cid });
  assert.match(hist[0]!.summary, /Bid strategy changed from Maximize conversions \(Target CPA\).* to Target impression share/);
});

test("portfolio bid strategies: create, attach, update mirrors to campaigns, can't remove in use", () => {
  const w = world();
  const ps = w.ok<{ id: string }>("google.bidStrategy.create", { customerId: w.cid, name: "Portfolio tCPA", settings: { type: "TARGET_CPA", targetCpa: 30, maxCpcBidLimit: 5 } });
  assert.equal(w.err("google.bidStrategy.create", { customerId: w.cid, name: "M", settings: { type: "MANUAL_CPC" } }).platformCode, "BIDDING_ERROR.INVALID_ANONYMOUS_BIDDING_STRATEGY_TYPE");
  const r = searchCampaign(w, { bidding: { type: "MAXIMIZE_CONVERSIONS", portfolioId: ps.id } });
  assert.equal(w.s.google.campaigns[r.id]!.bidding.portfolioId, ps.id);
  assert.equal(w.s.google.campaigns[r.id]!.bidding.type, "TARGET_CPA");
  w.ok("google.bidStrategy.update", { strategyId: ps.id, targetCpa: 40 });
  assert.equal(w.s.google.campaigns[r.id]!.bidding.targetCpa, 40);
  assert.equal(w.err("google.bidStrategy.update", { strategyId: ps.id, type: "TARGET_ROAS" }).platformCode, "BIDDING_STRATEGY_ERROR.CANNOT_CHANGE_BIDDING_STRATEGY_TYPE");
  assert.equal(w.err("google.bidStrategy.remove", { strategyId: ps.id }).platformCode, "BIDDING_STRATEGY_ERROR.CANNOT_REMOVE_ASSOCIATED_STRATEGY");
  // Demand Gen can't use portfolio strategies.
  const dg = w.err("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG", budget: { amount: 50 }, bidding: { type: "MAXIMIZE_CONVERSIONS", portfolioId: ps.id } });
  assert.equal(dg.field, "bidding.portfolioId");
});

test("nested child errors reject the whole publish with the child path", () => {
  const w = world();
  const e = w.err("google.campaign.create", {
    customerId: w.cid,
    type: "SEARCH",
    name: "Nested",
    budget: { amount: 20 },
    adGroups: [{ name: "AG", ads: [{ ...RSA, headlines: ["Good headline", "Another one", "This headline is definitely too long for google"] }] }],
  });
  assert.equal(e.field, "adGroups.0.ads.0.headlines.2.text");
  assert.equal(Object.keys(w.s.google.campaigns).length, 0, "atomic: nothing created");
});

test("type rules: PMax needs asset group & no ad groups, Shopping needs a linked merchant, App no schedule, Demand Gen display lock", () => {
  const w = world();
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "SALES", name: "P", budget: { amount: 50 } }).field, "assetGroups");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "SALES", name: "P", budget: { amount: 50 }, assetGroups: [ASSET_GROUP], adGroups: [{ name: "x" }] }).platformCode, "AD_GROUP_ERROR.CANNOT_ADD_ADGROUP_OF_TYPE_DSA_TO_CAMPAIGN_WITHOUT_DSA_SETTING");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SHOPPING", name: "Sh", budget: { amount: 50 } }).platformCode, "CAMPAIGN_ERROR.MISSING_SHOPPING_SETTING");
  const { merchantId: unlinked } = w.ok<{ merchantId: string }>("google.merchant.account.create", { name: "Other", businessName: "Other", website: "https://other.example" });
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "SHOPPING", name: "Sh", budget: { amount: 50 }, shopping: { merchantId: unlinked } }).platformCode, "CAMPAIGN_ERROR.SHOPPING_INVALID_MERCHANT");
  const { merchantId } = linkedMerchant(w);
  const sh = w.ok<{ id: string; adGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "SHOPPING", name: "Sh", budget: { amount: 50 }, shopping: { merchantId, campaignPriority: 2 }, adGroups: [{ name: "Products", cpcBid: 0.8 }] });
  assert.equal(w.s.google.campaigns[sh.id]!.shopping?.campaignPriority, 2);
  w.ok("google.campaign.update", { campaignId: sh.id, shopping: { enableLocal: true } });
  assert.equal(w.s.google.campaigns[sh.id]!.shopping?.campaignPriority, 2, "partial shopping update keeps priority");
  assert.equal(w.err("google.campaign.update", { campaignId: sh.id, shopping: { merchantId: unlinked } }).platformCode, "FIELD_ERROR.IMMUTABLE_FIELD");
  assert.equal(Object.values(w.s.google.listingGroups).filter((l) => l.ownerId === sh.adGroupIds[0]).length, 1, "default All products group");
  const app = w.err("google.campaign.create", { customerId: w.cid, type: "APP", subtype: "APP_INSTALLS", objective: "APP_PROMOTION", name: "App", budget: { amount: 50 }, bidding: { type: "TARGET_CPA", targetCpa: 2 }, app: { appId: "com.northloop.app", appStore: "GOOGLE_PLAY" }, adSchedule: [{ dayOfWeek: "MONDAY", startHour: 9, endHour: 17 }] });
  assert.equal(app.platformCode, "CAMPAIGN_CRITERION_ERROR.CANNOT_ADD_CRITERION_TYPE");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "APP", objective: "APP_PROMOTION", name: "App", budget: { amount: 50 }, bidding: { type: "TARGET_CPA", targetCpa: 2 } }).field, "app.appId");
  const dg = w.err("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG", budget: { amount: 50 }, networkSettings: { targetContentNetwork: false } });
  assert.equal(dg.message, "Display can't be turned off at the campaign level for Demand Gen. Use ad group channel controls.");
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "WEBSITE_TRAFFIC", name: "P", budget: { amount: 50 }, assetGroups: [ASSET_GROUP] }).field, "type");
});

test("video subtypes need their bid target; target frequency only for target-frequency campaigns", () => {
  const w = world();
  assert.equal(w.err("google.campaign.create", { customerId: w.cid, type: "VIDEO", subtype: "VIDEO_VIEWS", name: "V", budget: { amount: 30 } }).platformCode, "BIDDING_ERROR.BIDDING_STRATEGY_TARGET_REQUIRED");
  const v = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "VIDEO", subtype: "VIDEO_VIEWS", objective: "YOUTUBE_REACH_VIEWS_ENGAGEMENTS", name: "V", budget: { amount: 30 }, bidding: { type: "TARGET_CPV", targetCpv: 0.05 } });
  assert.equal(w.s.google.campaigns[v.id]!.bidding.targetCpv, 0.05);
  assert.equal(w.err("google.campaign.update", { campaignId: v.id, video: { targetFrequency: { count: 3 } } }).platformCode, "FIELD_ERROR.VALUE_MUST_BE_UNSET");
  const tf = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "VIDEO", subtype: "VIDEO_REACH_TARGET_FREQUENCY", name: "TF", budget: { amount: 30 }, bidding: { type: "TARGET_CPM", targetCpm: 8 }, video: { targetFrequency: { count: 3 } } });
  assert.equal(w.s.google.campaigns[tf.id]!.video?.targetFrequency?.count, 3);
});

test("AI Max rules: Final URL expansion needs text customization; URL exclusions need expansion", () => {
  const w = world();
  const e1 = w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "A", budget: { amount: 10 }, search: { aiMax: { enabled: true, textCustomization: false, finalUrlExpansion: true } } });
  assert.equal(e1.field, "search.aiMax.finalUrlExpansion");
  const r = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "A", budget: { amount: 10 }, search: { aiMax: { enabled: false } } });
  const c = w.s.google.campaigns[r.id]!;
  assert.equal(c.search?.aiMax.finalUrlExpansion, false);
  assert.equal(w.err("google.campaign.update", { campaignId: r.id, search: { aiMax: { urlExclusions: [{ kind: "URL_CONTAINS", value: "/blog" }] } } }).field, "search.aiMax.urlExclusions");
  w.ok("google.campaign.update", { campaignId: r.id, search: { aiMax: { enabled: true, textCustomization: true, finalUrlExpansion: true, urlExclusions: [{ kind: "URL_CONTAINS", value: "/blog" }] } } });
  assert.equal(w.s.google.campaigns[r.id]!.search?.aiMax.urlExclusions.length, 1);
});

test("campaign.update: type immutable, start date immutable after start, goals trigger learning, removed is read-only", () => {
  const w = world();
  const r = searchCampaign(w, { bidding: { type: "MAXIMIZE_CONVERSIONS" } });
  assert.equal(w.err("google.campaign.update", { campaignId: r.id, type: "DISPLAY" }).platformCode, "FIELD_ERROR.IMMUTABLE_FIELD");
  assert.equal(w.err("google.campaign.update", { campaignId: r.id, startDate: "2026-12-20" }).platformCode, "CAMPAIGN_ERROR.CANNOT_MODIFY_START_DATE_IF_ALREADY_STARTED");
  const c = w.s.google.campaigns[r.id]!;
  c.serving.bidStrategy.status = "ENABLED";
  w.ok("google.campaign.update", { campaignId: r.id, conversionGoals: { useAccountDefault: false, goals: [{ category: "PURCHASE", origin: "WEBSITE", biddable: true }] } });
  assert.equal(w.s.google.campaigns[r.id]!.serving.bidStrategy.status, "LEARNING_CONVERSION_TYPE_CHANGE");
  w.ok("google.campaign.update", { campaignId: r.id, name: "Renamed", networkSettings: { targetSearchNetwork: false } });
  assert.equal(w.s.google.campaigns[r.id]!.networkSettings.targetSearchNetwork, false);
  assert.equal(w.err("google.campaign.update", { campaignId: r.id, networkSettings: { targetYouTube: true } }).platformCode, "CAMPAIGN_ERROR.INCOMPATIBLE_CAMPAIGN_FIELD");
  w.ok("google.campaign.remove", { ids: [r.id] });
  assert.equal(w.err("google.campaign.setStatus", { ids: [r.id], status: "ENABLED" }).platformCode, "CAMPAIGN_ERROR.CANNOT_MODIFY_REMOVED_CAMPAIGN");
});

test("setStatus pause/enable records history; drafts publish later", () => {
  const w = world();
  const r = searchCampaign(w);
  w.ok("google.campaign.setStatus", { ids: [r.id], status: "PAUSED" });
  assert.equal(w.s.google.campaigns[r.id]!.status, "PAUSED");
  assert.equal(w.q<Array<{ summary: string }>>("google.changeHistory", { customerId: w.cid })[0]!.summary, 'Campaign "Search 1" status changed from Enabled to Paused');
  const d = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "Draft", draft: true });
  assert.equal(w.s.google.campaigns[d.id]!.isDraft, true);
  w.ok("google.campaign.setStatus", { ids: [d.id], status: "PAUSED" });
  assert.equal(w.err("google.campaign.setStatus", { ids: [d.id], status: "ENABLED" }).field, "ids.0");
  assert.equal(w.err("google.campaign.publishDraft", { campaignId: d.id }).field, "budgetAmount");
  w.ok("google.campaign.publishDraft", { campaignId: d.id, budgetAmount: 15, status: "ENABLED" });
  assert.equal(w.s.google.campaigns[d.id]!.isDraft, false);
  // REST / MCP drafts may send blank budget fields as null.
  const n = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "Null budget draft", draft: true, budget: { amount: null, totalAmount: null, budgetId: null } });
  assert.equal(w.s.google.campaigns[n.id]!.isDraft, true);
});

test("billing: no payment method blocks publishing (not drafts)", () => {
  const w = world();
  w.ok("google.billing.setPaymentMethod", { customerId: w.cid, remove: true });
  assert.equal(searchCampaignErr(w), "BILLING_SETUP_ERROR.PAYMENTS_ACCOUNT_INELIGIBLE");
  w.ok("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "Draft ok", draft: true });
});

function searchCampaignErr(w: ReturnType<typeof world>) {
  return w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "S", budget: { amount: 10 } }).platformCode;
}

test("campaign copy deep-copies children with new ids, paused, '#2' name", () => {
  const w = world();
  const r = searchCampaign(w);
  w.ok("google.negativeKeyword.add", { level: "CAMPAIGN", ownerId: r.id, text: "free" });
  const cp = w.ok<{ id: string; adGroupIds: string[] }>("google.campaign.copy", { campaignId: r.id });
  const c = w.s.google.campaigns[cp.id]!;
  assert.equal(c.name, "Search 1 #2");
  assert.equal(c.status, "PAUSED");
  assert.notEqual(c.budgetId, w.s.google.campaigns[r.id]!.budgetId);
  assert.equal(cp.adGroupIds.length, 1);
  assert.notEqual(cp.adGroupIds[0], r.adGroupIds[0]);
  assert.equal(Object.values(w.s.google.adGroupCriteria).filter((k) => k.adGroupId === cp.adGroupIds[0] && k.target.kind === "KEYWORD").length, 3);
  assert.equal(Object.values(w.s.google.ads).filter((a) => a.adGroupId === cp.adGroupIds[0]).length, 1);
  assert.ok(Object.values(w.s.google.campaignCriteria).some((x) => x.campaignId === cp.id && x.negative && x.target.kind === "KEYWORD"));
  const cp2 = w.ok<{ id: string }>("google.campaign.copy", { campaignId: r.id });
  assert.equal(w.s.google.campaigns[cp2.id]!.name, "Search 1 #3");
});

test("setTargeting: locations, proximity, exclusions, schedule overlap / limits, device and bid modifiers", () => {
  const w = world();
  const r = searchCampaign(w);
  w.ok("google.campaign.setTargeting", { campaignId: r.id, locations: [{ geoTargetConstantId: 21176, bidModifier: 1.2 }, { proximity: { lat: 29.76, lng: -95.37, radius: 25, radiusUnits: "MILES", address: "Houston, TX" } }], excludedLocations: [{ geoTargetConstantId: 1026339 }] });
  const loc = Object.values(w.s.google.campaignCriteria).filter((x) => x.campaignId === r.id && (x.target.kind === "LOCATION" || x.target.kind === "PROXIMITY"));
  assert.equal(loc.length, 3);
  assert.equal(w.err("google.campaign.setTargeting", { campaignId: r.id, locations: [{ geoTargetConstantId: 21176 }], excludedLocations: [{ geoTargetConstantId: 21176 }] }).platformCode, "CRITERION_ERROR.CANNOT_TARGET_AND_EXCLUDE");
  assert.equal(w.err("google.campaign.setTargeting", { campaignId: r.id, locations: [{ proximity: { lat: 1, lng: 1, radius: 900 } }] }).platformCode, "CRITERION_ERROR.INVALID_PROXIMITY_RADIUS");
  assert.equal(w.err("google.campaign.setTargeting", { campaignId: r.id, adSchedule: [{ dayOfWeek: "MONDAY", startHour: 9, endHour: 12 }, { dayOfWeek: "MONDAY", startHour: 11, endHour: 14 }] }).platformCode, "CRITERION_ERROR.AD_SCHEDULE_TIME_INTERVALS_OVERLAP");
  const seven = Array.from({ length: 7 }, (_, i) => ({ dayOfWeek: "TUESDAY", startHour: i * 3, endHour: i * 3 + 1 }));
  assert.equal(w.err("google.campaign.setTargeting", { campaignId: r.id, adSchedule: seven }).platformCode, "CRITERION_ERROR.AD_SCHEDULE_EXCEEDED_INTERVALS_PER_DAY_LIMIT");
  assert.equal(w.err("google.campaign.setTargeting", { campaignId: r.id, adSchedule: [{ dayOfWeek: "MONDAY", startHour: 12, endHour: 9 }] }).platformCode, "CRITERION_ERROR.AD_SCHEDULE_INVALID_TIME_INTERVAL");
  w.ok("google.campaign.setTargeting", { campaignId: r.id, adSchedule: [{ dayOfWeek: "MONDAY", startHour: 9, startMinute: 30, endHour: 17, endMinute: 45, bidModifier: 1.1 }], deviceModifiers: { MOBILE: 1.3, TABLET: 0 }, languages: [1000, 1003] });
  assert.equal(w.err("google.campaign.setTargeting", { campaignId: r.id, deviceModifiers: { MOBILE: 12 } }).platformCode, "CRITERION_ERROR.INVALID_CRITERION_BID_MODIFIER_VALUE");
  const det = w.q<{ targeting: { languages: Array<{ name: string }>; devices: unknown[]; adSchedule: unknown[] } }>("google.campaign.get", { campaignId: r.id });
  assert.deepEqual(det.targeting.languages.map((l) => l.name), ["English", "Spanish"]);
  assert.equal(det.targeting.devices.length, 2);
  assert.equal(det.targeting.adSchedule.length, 1);
});

test("labels: create, apply, unique, remove strips", () => {
  const w = world();
  const r = searchCampaign(w);
  const l = w.ok<{ id: string }>("google.label.create", { customerId: w.cid, name: "Brand", backgroundColor: "#3b49b8" });
  assert.equal(w.err("google.label.create", { customerId: w.cid, name: "brand" }).platformCode, "LABEL_ERROR.DUPLICATE_NAME");
  w.ok("google.label.apply", { entity: "campaign", ids: [r.id], labelId: l.id });
  w.ok("google.label.apply", { entity: "keyword", ids: r.keywordIds, labelId: l.id });
  assert.deepEqual(w.s.google.campaigns[r.id]!.labelIds, [l.id]);
  assert.equal(w.q<Array<{ usage: { keywords: number } }>>("google.labels.list", { customerId: w.cid })[0]!.usage.keywords, 3);
  w.ok("google.label.remove", { labelId: l.id });
  assert.deepEqual(w.s.google.campaigns[r.id]!.labelIds, []);
});

test("Display campaigns warn about the move to Demand Gen and stay creatable (Google has announced no cut-off date)", () => {
  const w = world();
  const r = w.ok<{ warnings: string[] }>("google.campaign.create", { customerId: w.cid, type: "DISPLAY", name: "D", budget: { amount: 20 }, bidding: { type: "MAXIMIZE_CLICKS" } });
  assert.ok(r.warnings.some((x) => x.includes("moving into Demand Gen") && x.includes("hasn't announced")));
  let s = createWorkspace({ seed: 2, start: "2027-01-05T09:00:00.000Z" });
  for (const cmd of [
    { type: "settings.update", payload: { chaosLevel: 0 } },
    { type: "brand.addFictional", payload: { templateId: "northloop" } },
    { type: "account.create", payload: { platform: "google", name: "A", brandId: "northloop" } },
  ]) s = apply(s, cmd).state;
  const id = Object.keys(s.accounts)[0]!;
  const e = apply(s, { type: "google.campaign.create", payload: { customerId: id, type: "DISPLAY", name: "D", budget: { amount: 20 }, bidding: { type: "MAXIMIZE_CLICKS" } } });
  assert.ok(e.ok, `still creatable in 2027: ${JSON.stringify(e.error)}`);
});

test("determinism: same seed and commands produce identical Google state", () => {
  const run = () => {
    const w = world({ seed: 99 });
    searchCampaign(w);
    w.ok("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG", budget: { amount: 40 } });
    return JSON.stringify(w.s.google);
  };
  assert.equal(run(), run());
});

test("campaign rows expose status labels and bid strategy labels", () => {
  const w = world();
  searchCampaign(w, { bidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: 20 } });
  const rows = w.q<Array<{ statusLabel: string; bidStrategyLabel: string; budget: { label: string }; bidStrategyStatusLabel: string }>>("google.campaigns.list", { customerId: w.cid });
  assert.equal(rows[0]!.bidStrategyLabel, "Maximize conversions (Target CPA)");
  assert.equal(rows[0]!.budget.label, "$50.00/day");
  assert.equal(rows[0]!.bidStrategyStatusLabel, "Learning");
  assert.equal(rows[0]!.statusLabel, "Under review");
  const c: GoogleCampaign = w.s.google.campaigns[Object.keys(w.s.google.campaigns)[0]!]!;
  assert.equal(c.bidding.focus, "CONVERSIONS");
});

test("AI Max defaults: on in the UI (with text customization and final URL expansion), off through the API", () => {
  const w = world();
  const payload = (name: string) => ({ customerId: w.cid, type: "SEARCH", name, budget: { amount: 50 }, bidding: { type: "MAXIMIZE_CLICKS" } });
  const ui = w.ok<{ id: string }>("google.campaign.create", payload("UI"));
  assert.deepEqual(pickAiMax(w.s.google.campaigns[ui.id]!), { enabled: true, textCustomization: true, finalUrlExpansion: true });
  for (const actor of ["api", "mcp"] as const) {
    const r = apply(w.s, { type: "google.campaign.create", payload: payload(`API ${actor}`), actor });
    assert.ok(r.ok, JSON.stringify(r.error));
    assert.deepEqual(pickAiMax(r.state.google.campaigns[(r.data as { id: string }).id]!), { enabled: false, textCustomization: false, finalUrlExpansion: false }, actor);
  }
  const on = apply(w.s, { type: "google.campaign.create", payload: { ...payload("API on"), search: { aiMax: { enabled: true } } }, actor: "api" });
  assert.ok(on.ok, JSON.stringify(on.error));
  assert.deepEqual(pickAiMax(on.state.google.campaigns[(on.data as { id: string }).id]!), { enabled: true, textCustomization: false, finalUrlExpansion: false }, "enabling through the API turns on search term matching only");
});

function pickAiMax(c: { search: { aiMax: { enabled: boolean; textCustomization: boolean; finalUrlExpansion: boolean } } | null }) {
  const a = c.search!.aiMax;
  return { enabled: a.enabled, textCustomization: a.textCustomization, finalUrlExpansion: a.finalUrlExpansion };
}

test("Demand Gen campaign-level Display: default false before the week of Dec 1, 2026, then locked to true with an ad group backfill", () => {
  const w = world({ start: "2026-11-20T15:00:00.000Z" });
  const sel = (o: Record<string, boolean>) => ({ youtubeInStream: false, youtubeInFeed: false, youtubeShorts: false, discover: false, gmail: false, display: false, maps: false, ...o });
  const dflt = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG default", budget: { amount: 50 } });
  assert.equal(w.s.google.campaigns[dflt.id]!.networkSettings.targetContentNetwork, false, "default was false before the change");
  const off = w.ok<{ id: string; adGroupIds: string[] }>("google.campaign.create", {
    customerId: w.cid, type: "DEMAND_GEN", name: "DG off", budget: { amount: 50 }, networkSettings: { targetContentNetwork: false },
    adGroups: [
      { name: "All channels", demandGen: { channelControls: { strategy: "ALL_CHANNELS" } } },
      { name: "Gmail and Display", demandGen: { channelControls: { strategy: "SELECTED_CHANNELS", selected: sel({ gmail: true, display: true }) } } },
      { name: "Display only", demandGen: { channelControls: { strategy: "SELECTED_CHANNELS", selected: sel({ display: true }) } } },
      { name: "Owned", demandGen: { channelControls: { strategy: "ALL_OWNED_AND_OPERATED_CHANNELS" } } },
    ],
  });
  const on = w.ok<{ id: string; adGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG on", budget: { amount: 50 }, networkSettings: { targetContentNetwork: true }, adGroups: [{ name: "All", demandGen: { channelControls: { strategy: "ALL_CHANNELS" } } }] });
  w.ok("google.campaign.update", { campaignId: on.id, networkSettings: { targetContentNetwork: false } });
  w.ok("google.campaign.update", { campaignId: on.id, networkSettings: { targetContentNetwork: true } });
  // Fast-forward past the account's midnight on 2026-11-30 (America/Chicago).
  w.s = advance(w.s, 24 * 10);
  const g = w.s.google;
  assert.equal(g.campaigns[off.id]!.networkSettings.targetContentNetwork, true, "backfilled to true");
  assert.equal(g.campaigns[dflt.id]!.networkSettings.targetContentNetwork, true);
  const [all, gmailDisplay, displayOnly, owned] = off.adGroupIds.map((id) => g.adGroups[id]!);
  assert.equal(all!.demandGen!.channelControls.strategy, "ALL_OWNED_AND_OPERATED_CHANNELS", "ALL_CHANNELS keeps Display off");
  assert.equal(gmailDisplay!.demandGen!.channelControls.selected.display, false);
  assert.equal(gmailDisplay!.demandGen!.channelControls.selected.gmail, true);
  assert.equal(displayOnly!.status, "PAUSED", "Display-only ad groups are paused");
  assert.equal(displayOnly!.demandGen!.channelControls.selected.display, true, "channel controls left intact");
  assert.equal(owned!.status, "ENABLED");
  assert.equal(g.adGroups[on.adGroupIds[0]!]!.demandGen!.channelControls.strategy, "ALL_CHANNELS", "campaigns already on Display aren't touched");
  assert.ok(g.changeHistory.some((e) => e.campaignId === off.id && e.changedFields.includes("network_settings.target_content_network") && e.clientType === "INTERNAL_TOOL"));
  // From now on false is refused and new campaigns default to true.
  assert.equal(w.err("google.campaign.update", { campaignId: off.id, networkSettings: { targetContentNetwork: false } }).platformCode, "OPERATION_ACCESS_DENIED_ERROR.OPERATION_NOT_PERMITTED_FOR_CONTEXT");
  const late = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG late", budget: { amount: 50 } });
  assert.equal(w.s.google.campaigns[late.id]!.networkSettings.targetContentNetwork, true);
});
