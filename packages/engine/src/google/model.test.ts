import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorkspace, advance } from "../core/engine.ts";
import { SimFailure, type Ctx, type SimState } from "../core/types.ts";
import {
  campaignPrimaryStatus,
  defaultBidding,
  defaultCampaignServing,
  defaultTypeSettings,
  displayTextLength,
  emptyGoogleState,
  ensureCustomer,
  googleFail,
  googleId,
  keywordStatus,
  monthlyChargeLimit,
  maxDailyCharge,
  pendingPolicy,
  approvedPolicy,
  pmaxAdStrength,
  recordChange,
  resourceName,
  rsaAdStrength,
  textLength,
  validateKeywordText,
} from "./model.ts";
import type { GoogleCampaign } from "./types.ts";

function fakeCtx(s: SimState, actor: Ctx["actor"] = "user"): Ctx {
  return {
    now: s.now,
    rng: { next: () => 0.5 } as unknown as Ctx["rng"],
    actor,
    nextId(key) {
      const n = (s.counters[key] ?? 0) + 1;
      s.counters[key] = n;
      return n;
    },
    notify() {},
    ref() {},
  };
}

function withGoogleAccount(): SimState {
  const s = createWorkspace({ seed: 3 });
  s.brands.b1 = { id: "b1", name: "Brew Co", source: "fictional", vertical: "food", description: "", website: "https://brew.example", aov: 40 };
  s.accounts["123-456-7890"] = {
    id: "123-456-7890",
    platform: "google",
    name: "Brew Co Ads",
    currency: "USD",
    timezone: "America/Chicago",
    brandId: "b1",
    status: "active",
    balance: 1000,
    amountSpent: 0,
    spendCap: null,
    createdAt: s.now,
  };
  return s;
}

function makeCampaign(s: SimState, ctx: Ctx, over: Partial<GoogleCampaign> = {}): GoogleCampaign {
  const id = googleId(ctx, "campaign");
  const c: GoogleCampaign = {
    id,
    customerId: "123-456-7890",
    name: "Search - Brand",
    status: "ENABLED",
    type: "SEARCH",
    subtype: "STANDARD",
    objective: "SALES",
    isDraft: false,
    budgetId: "b",
    bidding: defaultBidding("MAXIMIZE_CONVERSIONS"),
    conversionGoals: { useAccountDefault: true, goals: [], customGoalId: null, customerAcquisition: null },
    startDate: s.now.slice(0, 10),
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
    experiment: null,
    createdAt: s.now,
    updatedAt: s.now,
    serving: defaultCampaignServing(),
    ...defaultTypeSettings("SEARCH", "STANDARD"),
    ...over,
  };
  s.google.campaigns[id] = c;
  return c;
}

test("workspace init creates the full empty Google slice", () => {
  const s = createWorkspace();
  assert.deepEqual(s.google, emptyGoogleState());
});

test("old {campaigns:{}} google slices are upgraded on tick", () => {
  const s = createWorkspace();
  (s as { google: unknown }).google = { campaigns: {} };
  const next = advance(s, 1);
  assert.equal(next.google.version, 1);
  assert.deepEqual(next.google.customers, {});
});

test("googleId is numeric, deterministic and unique per kind", () => {
  const s = createWorkspace();
  const ctx = fakeCtx(s);
  const a = googleId(ctx, "campaign");
  const b = googleId(ctx, "campaign");
  const g = googleId(ctx, "adGroup");
  assert.match(a, /^\d{11}$/);
  assert.match(g, /^\d{12}$/);
  assert.notEqual(a, b);
  const s2 = createWorkspace();
  assert.equal(googleId(fakeCtx(s2), "campaign"), a);
  assert.equal(resourceName("campaigns", "123-456-7890", a), `customers/1234567890/campaigns/${a}`);
});

test("ensureCustomer creates a customer once and rejects non-google accounts", () => {
  const s = withGoogleAccount();
  const c = ensureCustomer(s, "123-456-7890");
  assert.equal(c.descriptiveName, "Brew Co Ads");
  assert.equal(c.autoTaggingEnabled, true);
  assert.equal(c.billing.setup, "AUTOMATIC");
  assert.equal(c.billing.paymentThreshold, 50);
  assert.match(c.googleTag.tagId, /^AW-\d+$/);
  assert.equal(ensureCustomer(s, "123-456-7890"), c);
  assert.throws(() => ensureCustomer(s, "999-999-9999"), (e: unknown) => e instanceof SimFailure && e.error.platformCode === "AUTHORIZATION_ERROR.USER_PERMISSION_DENIED");
});

test("googleFail produces Google Ads API-shaped errors", () => {
  try {
    googleFail("BUDGET_TOO_SMALL", { field: "amount", params: { min: "$0.01" } });
    assert.fail("should throw");
  } catch (e) {
    assert.ok(e instanceof SimFailure);
    assert.equal(e.error.platformCode, "BUDGET_ERROR.MONEY_AMOUNT_TOO_SMALL");
    assert.equal(e.error.code, "budget_too_low");
    assert.equal(e.error.field, "amount");
    assert.equal(e.error.message, "Enter a budget of at least $0.01");
  }
});

test("text length counts double-width characters as 2 and ignores insertion syntax", () => {
  assert.equal(textLength("abc"), 3);
  assert.equal(textLength("日本"), 4);
  assert.equal(displayTextLength("{KeyWord:Running Shoes} Sale"), 18);
});

test("keyword validation mirrors Google rules", () => {
  assert.equal(validateKeywordText("")?.key, "KEYWORD_EMPTY");
  assert.equal(validateKeywordText("a ".repeat(11).trim())?.key, "KEYWORD_TOO_MANY_WORDS");
  assert.equal(validateKeywordText("x".repeat(81))?.key, "KEYWORD_TOO_LONG");
  assert.equal(validateKeywordText("shoes!")?.key, "KEYWORD_INVALID_CHARS");
  assert.equal(validateKeywordText("running shoes"), null);
});

test("budget limits: 2x daily, 30.4x monthly, 15-day schedule rule", () => {
  assert.equal(maxDailyCharge(50), 100);
  assert.equal(monthlyChargeLimit(100), 3040);
  assert.equal(monthlyChargeLimit(100, 10), 2000);
  assert.equal(monthlyChargeLimit(100, 20), 3040);
});

test("campaign primary status derives from config and serving", () => {
  const s = withGoogleAccount();
  const ctx = fakeCtx(s);
  ensureCustomer(s, "123-456-7890");
  const c = makeCampaign(s, ctx);
  assert.equal(campaignPrimaryStatus(s, c.id).reasons[0], "NO_AD_GROUPS");
  const agId = googleId(ctx, "adGroup");
  s.google.adGroups[agId] = {
    id: agId, customerId: c.customerId, campaignId: c.id, name: "Ad group 1", status: "ENABLED", type: "SEARCH_STANDARD", cpcBid: null, cpmBid: null, cpvBid: null,
    targetCpa: null, targetRoas: null, adRotation: "OPTIMIZE", trackingTemplate: null, finalUrlSuffix: null, audienceTargetingMode: "OBSERVATION", optimizedTargeting: false,
    aiMax: { searchTermMatching: true, brandInclusionSetIds: [], locationsOfInterest: [], urlInclusions: [] }, demandGen: null, labelIds: [], createdAt: s.now, updatedAt: s.now, serving: { lastServedAt: null },
  };
  assert.equal(campaignPrimaryStatus(s, c.id).reasons[0], "NO_AD_GROUP_ADS");
  const adId = googleId(ctx, "ad");
  s.google.ads[adId] = {
    id: adId, customerId: c.customerId, campaignId: c.id, adGroupId: agId, type: "RESPONSIVE_SEARCH_AD", status: "ENABLED", name: null,
    finalUrls: ["https://brew.example"], finalMobileUrls: [], trackingTemplate: null, finalUrlSuffix: null, policy: pendingPolicy(s.now), adStrength: "PENDING", adStrengthActionItems: [],
    labelIds: [], replacedAdId: null, createdAt: s.now, updatedAt: s.now,
    headlines: [{ text: "Fresh Coffee", pinnedField: null }, { text: "Brew Co Beans", pinnedField: null }, { text: "Order Today", pinnedField: null }],
    descriptions: [{ text: "Roasted weekly.", pinnedField: null }, { text: "Free shipping over $40.", pinnedField: null }],
    path1: null, path2: null, generatedHeadlines: [], generatedDescriptions: [],
  };
  const kwId = googleId(ctx, "criterion");
  s.google.adGroupCriteria[kwId] = {
    id: kwId, customerId: c.customerId, campaignId: c.id, adGroupId: agId, negative: false, status: "ENABLED", target: { kind: "KEYWORD", text: "coffee beans", matchType: "PHRASE" },
    cpcBid: null, bidModifier: null, finalUrls: [], finalMobileUrls: [], trackingTemplate: null, finalUrlSuffix: null, labelIds: [], policy: null, quality: null, servingStatus: null,
    lastImpressionAt: null, source: "USER", createdAt: s.now, updatedAt: s.now,
  };
  const st = campaignPrimaryStatus(s, c.id);
  assert.equal(st.reasons[0], "MOST_ADS_UNDER_REVIEW");
  s.google.ads[adId]!.policy = approvedPolicy();
  assert.equal(campaignPrimaryStatus(s, c.id).status, "ELIGIBLE");
  assert.equal(keywordStatus(s, kwId), "ELIGIBLE");
  c.serving.limitedByBudget = true;
  assert.equal(campaignPrimaryStatus(s, c.id).label, "Limited by budget");
  c.serving.bidStrategy.status = "LEARNING_NEW";
  assert.equal(campaignPrimaryStatus(s, c.id).label, "Limited by budget");
  c.serving.limitedByBudget = false;
  assert.equal(campaignPrimaryStatus(s, c.id).label, "Bid strategy learning");
  c.status = "PAUSED";
  assert.equal(campaignPrimaryStatus(s, c.id).label, "Paused");
  assert.equal(keywordStatus(s, kwId), "NOT_ELIGIBLE");
  c.status = "ENABLED";
  c.startDate = "2027-01-01";
  assert.equal(campaignPrimaryStatus(s, c.id).status, "PENDING");
});

test("recordChange stamps user/api actor and stays bounded", () => {
  const s = withGoogleAccount();
  const ev = recordChange(s, fakeCtx(s, "api"), { customerId: "123-456-7890", resourceType: "CAMPAIGN", resourceId: "1", operation: "CREATE", campaignId: "1", adGroupId: null, changedFields: [], oldValue: null, newValue: null, summary: "Campaign created" });
  assert.equal(ev.clientType, "GOOGLE_ADS_API");
  const ev2 = recordChange(s, fakeCtx(s, "user"), { customerId: "123-456-7890", resourceType: "CAMPAIGN", resourceId: "1", operation: "UPDATE", campaignId: "1", adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "PAUSED" }, summary: "Status changed" });
  assert.equal(ev2.clientType, "GOOGLE_ADS_WEB_CLIENT");
  assert.equal(s.google.changeHistory.length, 2);
});

test("RSA Ad Strength rewards more unique headlines and keyword coverage", () => {
  const poor = rsaAdStrength(
    { headlines: ["Coffee", "Coffee Beans", "Coffee Bean"].map((text) => ({ text, pinnedField: null })), descriptions: ["Buy coffee.", "Buy coffee now."].map((text) => ({ text, pinnedField: null })) },
    ["espresso machine"],
  );
  const heads = ["Fresh Roasted Coffee", "Espresso Machine Deals", "Order Beans Online", "Free Shipping Over $40", "Small Batch Roasts", "Single Origin Beans", "Subscribe & Save 15%", "Brew Better At Home", "Ethically Sourced", "Roasted Every Week", "Gift Cards Available", "Shop Decaf Options", "Award Winning Roasters", "Try Our Sampler Pack", "Cold Brew Kits"];
  const great = rsaAdStrength(
    { headlines: heads.map((text) => ({ text, pinnedField: null })), descriptions: ["Roasted weekly in small batches.", "Free shipping on orders over $40.", "Subscribe and save on every bag.", "Espresso machines and grinders in stock."].map((text) => ({ text, pinnedField: null })) },
    ["espresso machine", "coffee beans"],
  );
  assert.ok(great.score > poor.score);
  assert.equal(great.strength, "EXCELLENT");
  assert.ok(["POOR", "AVERAGE"].includes(poor.strength));
  assert.ok(poor.actionItems.includes("Add more headlines"));
  assert.equal(rsaAdStrength({ headlines: [{ text: "a", pinnedField: null }], descriptions: [] }, []).strength, "INCOMPLETE");
});

test("PMax Ad Strength requires minimums, then scales with assets", () => {
  const base = { headlines: 3, longHeadlines: 1, descriptions: 2, businessName: true, landscapeImages: 1, squareImages: 1, portraitImages: 0, logos: 1, videos: 0, searchThemes: 0, hasAudienceSignal: false };
  assert.equal(pmaxAdStrength({ ...base, logos: 0 }).strength, "INCOMPLETE");
  const low = pmaxAdStrength(base);
  const high = pmaxAdStrength({ ...base, headlines: 15, longHeadlines: 5, descriptions: 5, landscapeImages: 5, squareImages: 5, portraitImages: 3, videos: 2, searchThemes: 10, hasAudienceSignal: true });
  assert.equal(high.strength, "EXCELLENT");
  assert.ok(low.score < high.score);
  assert.ok(low.actionItems.includes("Add a video"));
});

test("campaign with every enabled ad disapproved is Not eligible (not Bid strategy learning)", async () => {
  const { apply, createWorkspace } = await import("../core/engine.ts");
  let s = createWorkspace({ seed: 5 });
  const run = (type: string, payload: unknown) => {
    const r = apply<{ id: string }>(s, { type, payload });
    assert.ok(r.ok, JSON.stringify(r.error));
    s = r.state;
    return r.data!;
  };
  const b = run("brand.addFictional", { templateId: "northloop" });
  const cid = run("account.create", { platform: "google", name: "N", brandId: b.id }).id;
  const camp = run("google.campaign.create", { customerId: cid, type: "SEARCH", name: "S", budget: { amount: 40 }, bidding: { type: "MAXIMIZE_CLICKS" }, adGroups: [{ name: "AG", keywordText: '"rain jacket"', ads: [{ type: "RESPONSIVE_SEARCH_AD", finalUrls: ["https://northloopwear.com"], headlines: ["Rain Shells", "Recycled Jackets", "Free Returns"], descriptions: ["Recycled rain shells, seam sealed.", "Free shipping over $75."] }] }] });
  for (const a of Object.values(s.google.ads)) Object.assign(a.policy, { reviewStatus: "REVIEWED", approvalStatus: "DISAPPROVED" });
  const st = campaignPrimaryStatus(s, camp.id);
  assert.equal(st.status, "NOT_ELIGIBLE");
  assert.equal(st.label, "Not eligible: Ads disapproved");
});
