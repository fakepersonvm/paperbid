// Run: node --test apps/web/src/components/google/manage/lib/entities.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { google, type SimState } from "@paperbid/engine";

type GoogleAdGroup = google.GoogleAdGroup;
type GoogleCampaign = google.GoogleCampaign;
type GoogleResponsiveSearchAd = google.GoogleResponsiveSearchAd;
const { emptyGoogleState, ensureCustomer, defaultBidding, defaultCampaignServing, defaultTypeSettings, approvedPolicy, pendingPolicy } = google.googleModel;
import { adGroupStatusInfo, adStatusInfo, coachingLines, adSummary, bidStrategyCell, budgetCell, campaignStatusInfo, demandGenLowBudget, displayUrl, usesManualBids } from "./entities.ts";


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

const CUST = "123-456-7890";

function world(): { s: SimState; c: GoogleCampaign; g: GoogleAdGroup } {
  const s = blankState("2026-11-29T12:00:00.000Z");
  s.accounts[CUST] = { id: CUST, platform: "google", name: "Test", currency: "USD", timezone: "America/Chicago", brandId: "b", status: "active", balance: 1000, amountSpent: 0, spendCap: null, createdAt: s.now };
  s.google.budgets.b1 = { id: "b1", customerId: CUST, name: "Budget", status: "ENABLED", period: "DAILY", amount: 50, totalAmount: null, explicitlyShared: false, deliveryMethod: "STANDARD", serving: { spentToday: 0, spentThisMonth: 0, spentTotal: 0, limited: true, recommendedAmount: 80, recommendedImpact: null }, createdAt: s.now };
  const c: GoogleCampaign = {
    id: "c1",
    customerId: CUST,
    name: "Search - Brand",
    status: "ENABLED",
    type: "SEARCH",
    subtype: "STANDARD",
    objective: "SALES",
    isDraft: false,
    budgetId: "b1",
    bidding: defaultBidding("MANUAL_CPC"),
    conversionGoals: { useAccountDefault: true, goals: [], customGoalId: null, customerAcquisition: null },
    startDate: "2026-11-01",
    endDate: null,
    geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE_OR_INTEREST", negativeGeoTargetType: "PRESENCE" },
    adRotation: "OPTIMIZE",
    trackingTemplate: null,
    finalUrlSuffix: null,
    customParameters: [],
    frequencyCaps: [],
    inventoryType: null,
    sharedSetIds: [],
    labelIds: [],
    pageFeedAssetSetIds: [],
    seasonalityAdjustments: [],
    ...defaultTypeSettings("SEARCH", "STANDARD"),
    experiment: null,
    createdAt: s.now,
    updatedAt: s.now,
    serving: defaultCampaignServing(),
  };
  s.google.campaigns.c1 = c;
  const g: GoogleAdGroup = { id: "g1", customerId: CUST, campaignId: "c1", name: "Brand", status: "ENABLED", type: "SEARCH_STANDARD", cpcBid: 1.5, cpmBid: null, cpvBid: null, targetCpa: null, targetRoas: null, adRotation: "OPTIMIZE", trackingTemplate: null, finalUrlSuffix: null, audienceTargetingMode: "OBSERVATION", optimizedTargeting: false, aiMax: null, demandGen: null, labelIds: [], createdAt: s.now, updatedAt: s.now, serving: { lastServedAt: null } };
  s.google.adGroups.g1 = g;
  return { s, c, g };
}

function rsa(s: SimState, id: string, approved: boolean): GoogleResponsiveSearchAd {
  const ad: GoogleResponsiveSearchAd = {
    id,
    customerId: CUST,
    campaignId: "c1",
    adGroupId: "g1",
    type: "RESPONSIVE_SEARCH_AD",
    status: "ENABLED",
    name: null,
    finalUrls: ["https://www.example.com/shoes"],
    finalMobileUrls: [],
    trackingTemplate: null,
    finalUrlSuffix: null,
    policy: approved ? approvedPolicy() : pendingPolicy(s.now),
    adStrength: "GOOD",
    adStrengthActionItems: [],
    labelIds: [],
    replacedAdId: null,
    createdAt: s.now,
    updatedAt: s.now,
    headlines: [{ text: "Running Shoes", pinnedField: null }, { text: "Free Shipping", pinnedField: null }, { text: "Shop Now", pinnedField: null }],
    descriptions: [{ text: "Great shoes.", pinnedField: null }, { text: "Fast delivery.", pinnedField: null }],
    path1: "Shoes",
    path2: "Running",
    generatedHeadlines: [],
    generatedDescriptions: [],
  };
  s.google.ads[id] = ad;
  return ad;
}

test("campaign without ads is Not eligible; limited by budget shows recommendation action", () => {
  const { s, c } = world();
  assert.equal(campaignStatusInfo(s, c).label, "Not eligible: No ads");
  rsa(s, "a1", true);
  s.google.adGroupCriteria.k1 = { id: "k1", customerId: CUST, campaignId: "c1", adGroupId: "g1", negative: false, status: "ENABLED", target: { kind: "KEYWORD", text: "running shoes", matchType: "PHRASE" }, cpcBid: null, bidModifier: null, finalUrls: [], finalMobileUrls: [], trackingTemplate: null, finalUrlSuffix: null, labelIds: [], policy: null, quality: null, servingStatus: null, lastImpressionAt: null, source: "USER", createdAt: s.now, updatedAt: s.now };
  assert.equal(campaignStatusInfo(s, c).label, "Eligible");
  c.serving.limitedByBudget = true;
  const st = campaignStatusInfo(s, c);
  assert.equal(st.label, "Limited by budget");
  assert.equal(st.tone, "yellow");
  assert.deepEqual(st.action, { kind: "RAISE_BUDGET", budgetId: "b1", recommendedAmount: 80 });
});

test("overdue advertiser verification: Not eligible label and a Complete verification action", () => {
  const { s, c } = world();
  rsa(s, "a1", true);
  s.google.adGroupCriteria.k1 = { id: "k1", customerId: CUST, campaignId: "c1", adGroupId: "g1", negative: false, status: "ENABLED", target: { kind: "KEYWORD", text: "running shoes", matchType: "PHRASE" }, cpcBid: null, bidModifier: null, finalUrls: [], finalMobileUrls: [], trackingTemplate: null, finalUrlSuffix: null, labelIds: [], policy: null, quality: null, servingStatus: null, lastImpressionAt: null, source: "USER", createdAt: s.now, updatedAt: s.now };
  const cust = ensureCustomer(s, CUST);
  cust.advertiserVerification = { status: "PENDING_USER_ACTION", dueAt: "2026-11-20T00:00:00.000Z", verifiedName: null };
  c.serving.limitedByBudget = true;
  const st = campaignStatusInfo(s, c);
  assert.equal(st.label, "Not eligible: Account paused (advertiser verification)");
  assert.equal(st.tone, "red");
  assert.deepEqual(st.action, { kind: "VERIFY_ADVERTISER" }, "verification beats the budget recommendation");
});

test("ad group and ad statuses", () => {
  const { s, g } = world();
  assert.equal(adGroupStatusInfo(s, g).label, "Incomplete");
  const ad = rsa(s, "a1", false);
  assert.equal(adStatusInfo(s, ad).label, "Under review");
  s.google.campaigns.c1!.status = "PAUSED";
  assert.equal(adGroupStatusInfo(s, g).label, "Campaign paused");
  assert.equal(adStatusInfo(s, ad).label, "Not eligible");
});

test("budget and bid strategy cells", () => {
  const { s, c } = world();
  assert.equal(budgetCell(s.google.budgets.b1).text, "$50.00/day");
  assert.equal(usesManualBids(c), true);
  c.bidding = { ...defaultBidding("MAXIMIZE_CONVERSIONS"), targetCpa: 25 };
  c.serving.bidStrategy.status = "LEARNING_NEW";
  const b = bidStrategyCell(s, c);
  assert.equal(b.target, "Target CPA $25.00");
  assert.equal(b.status, "Learning");
  assert.equal(usesManualBids(c), false);
});

test("ad summary and display URL", () => {
  const { s } = world();
  const ad = rsa(s, "a1", true);
  const x = adSummary(ad);
  assert.equal(x.headline, "Running Shoes | Free Shipping | Shop Now");
  assert.equal(x.url, "www.example.com/Shoes/Running");
  assert.equal(displayUrl("https://shop.example.com/x", null, "ignored"), "shop.example.com");
});

test("coaching hint on a reviewer-mistake disapproval, only with coaching on", () => {
  const { s } = world();
  const policy = { approvalStatus: "DISAPPROVED", review: { findings: [{ policyName: "Destination not working", falsePositive: true, coachingHint: "This was a reviewer mistake. Appeal it." }] } };
  assert.deepEqual(coachingLines(s, policy), [{ title: 'Coaching: "Destination not working" was a reviewer mistake', body: "This was a reviewer mistake. Appeal it." }]);
  assert.equal(coachingLines(s, { ...policy, review: { findings: [{ policyName: "x", falsePositive: true }] } })[0]!.body.length > 0, true, "falls back to REVIEW_MISTAKE_HINT");
  assert.deepEqual(coachingLines(s, { approvalStatus: "DISAPPROVED", review: { findings: [{ policyName: "Real", falsePositive: false }] } }), []);
  s.settings.coaching = false;
  assert.deepEqual(coachingLines(s, policy), []);
});

test("Demand Gen low-budget diagnosis: Limited by budget explains the 20x target CPA rule and raises to it", () => {
  const { s, c } = world();
  rsa(s, "a1", true);
  s.google.adGroupCriteria.k1 = { id: "k1", customerId: CUST, campaignId: "c1", adGroupId: "g1", negative: false, status: "ENABLED", target: { kind: "KEYWORD", text: "running shoes", matchType: "PHRASE" }, cpcBid: null, bidModifier: null, finalUrls: [], finalMobileUrls: [], trackingTemplate: null, finalUrlSuffix: null, labelIds: [], policy: null, quality: null, servingStatus: null, lastImpressionAt: null, source: "USER", createdAt: s.now, updatedAt: s.now };
  const dg: GoogleCampaign = { ...c, type: "DEMAND_GEN", bidding: { ...defaultBidding("TARGET_CPA"), targetCpa: 20 } };
  s.google.budgets.b1!.serving.recommendedAmount = null;
  // $50/day < 20 x $20 = $400
  assert.deepEqual(demandGenLowBudget(dg, s.google.budgets.b1), { targetCpa: 20, recommended: 400 });
  assert.equal(demandGenLowBudget({ ...dg, type: "SEARCH" }, s.google.budgets.b1), null, "Search campaigns don't use the Demand Gen rule");
  assert.equal(demandGenLowBudget(dg, { ...s.google.budgets.b1!, amount: 400 }), null, "20x exactly is enough");
  dg.serving = { ...dg.serving, limitedByBudget: true };
  s.google.campaigns.c1 = dg;
  const st = campaignStatusInfo(s, dg);
  const line = st.details.find((d) => d.title === "Limited by budget");
  assert.ok(line, `expected a Limited by budget line, got ${JSON.stringify(st.details)}`);
  assert.match(line.body, /at least 20 times the target CPA \(\$400\.00 for a \$20\.00 target CPA\)/);
  assert.deepEqual(st.action, { kind: "RAISE_BUDGET", budgetId: "b1", recommendedAmount: 400 });
});
