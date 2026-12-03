import { test } from "node:test";
import assert from "node:assert/strict";
import { RSA, searchCampaign, world, type World } from "./test-helpers.ts";
import { googleId } from "../model.ts";
import type { Ctx } from "../../core/types.ts";
import type { GoogleRecommendation, GoogleResponsiveSearchAd } from "../types.ts";

// ---------------------------------------------------------------- experiments

test("custom experiment creates a trial copy, locks it, syncs base changes, applies to the original", () => {
  const w = world();
  const s = searchCampaign(w, { bidding: { type: "MAXIMIZE_CLICKS" } });
  const e = w.ok<{ id: string; trialCampaignId: string; status: string }>("google.experiment.create", { customerId: w.cid, type: "SEARCH_CUSTOM", name: "tCPA test", baseCampaignId: s.id, trafficSplitPercent: 50, trialBidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: 30 }, goals: [{ metric: "CONVERSIONS", direction: "INCREASE" }] });
  assert.equal(e.status, "SCHEDULED");
  const trial = w.s.google.campaigns[e.trialCampaignId]!;
  assert.equal(trial.experiment?.role, "TRIAL");
  assert.equal(trial.bidding.type, "MAXIMIZE_CONVERSIONS");
  assert.equal(w.s.google.campaigns[s.id]!.experiment?.role, "BASE");
  assert.equal(w.err("google.campaign.update", { campaignId: trial.id, name: "x" }).platformCode, "CAMPAIGN_ERROR.CANNOT_MODIFY_FOR_TRIAL_CAMPAIGN");
  w.ok("google.campaign.update", { campaignId: s.id, networkSettings: { targetSearchNetwork: false } });
  assert.equal(w.s.google.campaigns[trial.id]!.networkSettings.targetSearchNetwork, false, "sync");
  assert.match(w.err("google.experiment.create", { customerId: w.cid, type: "SEARCH_CUSTOM", name: "Second", baseCampaignId: s.id }).message, /already part of the experiment/);
  assert.equal(w.err("google.experiment.create", { customerId: w.cid, type: "SEARCH_CUSTOM", name: "tcpa TEST", baseCampaignId: s.id }).platformCode, "EXPERIMENT_ERROR.DUPLICATE_EXPERIMENT_NAME");
  assert.equal(w.err("google.experiment.apply", { experimentId: e.id, mode: "APPLY_TO_ORIGINAL" }).message, "Your experiment hasn't started yet");
  w.s.google.experiments[e.id]!.status = "ENABLED";
  w.ok("google.experiment.updateTrial", { experimentId: e.id, bidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: 35 } });
  w.ok("google.experiment.apply", { experimentId: e.id, mode: "APPLY_TO_ORIGINAL" });
  assert.equal(w.s.google.experiments[e.id]!.status, "PROMOTED");
  assert.equal(w.s.google.campaigns[s.id]!.bidding.targetCpa, 35);
  assert.equal(w.s.google.campaigns[trial.id]!.status, "REMOVED");
  assert.equal(w.s.google.campaigns[s.id]!.experiment, null);
});

test("experiment validation: shared budgets, dates, split, type match; convert to new campaign", () => {
  const w = world();
  const b = w.ok<{ id: string }>("google.budget.create", { customerId: w.cid, name: "Shared", amount: 50 });
  const shared = searchCampaign(w, { name: "Shared one", budget: { budgetId: b.id } });
  assert.equal(w.err("google.experiment.create", { customerId: w.cid, type: "SEARCH_CUSTOM", name: "E", baseCampaignId: shared.id }).platformCode, "EXPERIMENT_ERROR.CANNOT_CREATE_EXPERIMENT_CAMPAIGN_WITH_SHARED_BUDGET");
  const s = searchCampaign(w);
  assert.equal(w.err("google.experiment.create", { customerId: w.cid, type: "SEARCH_CUSTOM", name: "E", baseCampaignId: s.id, startDate: "2026-01-01" }).platformCode, "EXPERIMENT_ERROR.START_DATE_BEFORE_TODAY");
  assert.equal(w.err("google.experiment.create", { customerId: w.cid, type: "SEARCH_CUSTOM", name: "E", baseCampaignId: s.id, startDate: "2026-12-10", endDate: "2026-12-09" }).platformCode, "EXPERIMENT_ERROR.END_DATE_BEFORE_START_DATE");
  assert.equal(w.err("google.experiment.create", { customerId: w.cid, type: "SEARCH_CUSTOM", name: "E", baseCampaignId: s.id, trafficSplitPercent: 100 }).field, "trafficSplitPercent");
  assert.match(w.err("google.experiment.create", { customerId: w.cid, type: "DISPLAY_CUSTOM", name: "E", baseCampaignId: s.id }).message, /needs a Display campaign/);
  const e = w.ok<{ id: string; trialCampaignId: string }>("google.experiment.create", { customerId: w.cid, type: "AI_MAX", name: "AI Max test", baseCampaignId: searchCampaign(w, { name: "No AI", search: { aiMax: { enabled: false } } }).id, draft: true });
  assert.equal(w.s.google.experiments[e.id]!.status, "SETUP");
  assert.equal(w.s.google.campaigns[e.trialCampaignId]!.search!.aiMax.enabled, true);
  w.ok("google.experiment.schedule", { experimentId: e.id });
  w.s.google.experiments[e.id]!.status = "ENABLED";
  w.ok("google.experiment.end", { experimentId: e.id });
  assert.equal(w.s.google.experiments[e.id]!.status, "HALTED");
  const conv = w.ok<{ campaignId: string }>("google.experiment.apply", { experimentId: e.id, mode: "CONVERT_TO_NEW" });
  assert.equal(conv.campaignId, e.trialCampaignId);
  assert.equal(w.s.google.campaigns[e.trialCampaignId]!.experiment, null);
  assert.equal(w.s.google.experiments[e.id]!.status, "GRADUATED");
});

test("ad variation experiments rewrite trial ads; video arms need splits summing to 100", () => {
  const w = world();
  const s = searchCampaign(w);
  assert.match(w.err("google.experiment.create", { customerId: w.cid, type: "AD_VARIATION", name: "AV", baseCampaignId: s.id, adVariation: { find: "Nothing matches", replace: "x", field: "HEADLINES" } }).message, /No responsive search ads/);
  const e = w.ok<{ trialCampaignId: string }>("google.experiment.create", { customerId: w.cid, type: "AD_VARIATION", name: "AV", baseCampaignId: s.id, adVariation: { find: "Free Shipping", replace: "Free 2-Day Shipping", field: "HEADLINES" } });
  const trialAds = Object.values(w.s.google.ads).filter((a) => a.campaignId === e.trialCampaignId && a.status === "ENABLED") as GoogleResponsiveSearchAd[];
  assert.ok(trialAds[0]!.headlines.some((h) => h.text === "Free 2-Day Shipping Over $50"));
  const v1 = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "VIDEO", subtype: "VIDEO_VIEWS", name: "V1", budget: { amount: 30 }, bidding: { type: "TARGET_CPV", targetCpv: 0.04 } });
  const v2 = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "VIDEO", subtype: "VIDEO_VIEWS", name: "V2", budget: { amount: 30 }, bidding: { type: "TARGET_CPV", targetCpv: 0.04 } });
  assert.match(w.err("google.experiment.create", { customerId: w.cid, type: "VIDEO", name: "VX", arms: [{ name: "A", campaignIds: [v1.id], isControl: true, trafficSplitPercent: 50 }, { name: "B", campaignIds: [v2.id], trafficSplitPercent: 40 }] }).message, /add up to 100/);
  const vx = w.ok<{ id: string; trialCampaignId: string | null }>("google.experiment.create", { customerId: w.cid, type: "VIDEO", name: "VX", arms: [{ name: "A", campaignIds: [v1.id], isControl: true, trafficSplitPercent: 50 }, { name: "B", campaignIds: [v2.id], trafficSplitPercent: 50 }] });
  assert.equal(vx.trialCampaignId, null);
  w.ok("google.experiment.remove", { experimentId: vx.id });
  assert.equal(w.s.google.campaigns[v1.id]!.experiment, null);
  const list = w.q<Array<{ statusLabel: string }>>("google.experiments.list", { customerId: w.cid });
  assert.equal(list.length, 1);
});

// ---------------------------------------------------------------- recommendations

function addRec(w: World, r: Omit<GoogleRecommendation, "id" | "customerId" | "createdAt" | "status" | "autoApplied" | "expiresAt" | "resolvedAt" | "impact" | "scoreUplift">): string {
  let n = 0;
  const ctx = { nextId: (k: string) => (w.s.counters[k] = (w.s.counters[k] ?? 0) + 1 + n++ * 0) } as unknown as Ctx;
  const id = googleId(ctx, "recommendation");
  w.s.google.recommendations[id] = { id, customerId: w.cid, createdAt: w.s.now, status: "ACTIVE", autoApplied: false, expiresAt: null, resolvedAt: null, impact: null, scoreUplift: 3, ...r };
  return id;
}

test("recommendations apply budgets/keywords/bidding/settings, record GOOGLE_ADS_RECOMMENDATIONS, dismiss, auto-apply", () => {
  const w = world();
  const s = searchCampaign(w);
  const budget = addRec(w, { type: "CAMPAIGN_BUDGET", campaignId: s.id, adGroupId: null, payload: { kind: "BUDGET", budgetId: s.budgetId, currentAmount: 50, recommendedAmount: 75 } });
  w.ok("google.recommendation.apply", { ids: [budget] });
  assert.equal(w.s.google.budgets[s.budgetId]!.amount, 75);
  assert.equal(w.s.google.recommendations[budget]!.status, "APPLIED");
  const hist = w.q<Array<{ clientType: string; summary: string }>>("google.changeHistory", { customerId: w.cid });
  assert.equal(hist[0]!.clientType, "GOOGLE_ADS_RECOMMENDATIONS");
  assert.ok(hist.some((h) => h.summary === "Budget changed from $50.00/day to $75.00/day" && h.clientType === "GOOGLE_ADS_RECOMMENDATIONS"));
  assert.equal(w.err("google.recommendation.apply", { ids: [budget] }).platformCode, "RECOMMENDATION_ERROR.RECOMMENDATION_INVALIDATED");
  const kw = addRec(w, { type: "KEYWORD", campaignId: s.id, adGroupId: s.adGroupIds[0]!, payload: { kind: "KEYWORDS", keywords: [{ text: "trail sneakers", matchType: "PHRASE", cpcBid: null }] } });
  w.ok("google.recommendation.apply", { ids: [kw], overrides: { keywords: [{ text: "trail sneakers sale", matchType: "PHRASE" }] } });
  assert.ok(Object.values(w.s.google.adGroupCriteria).some((k) => k.source === "RECOMMENDATION" && k.target.kind === "KEYWORD" && k.target.text === "trail sneakers sale"));
  const bid = addRec(w, { type: "MAXIMIZE_CONVERSIONS_OPT_IN", campaignId: s.id, adGroupId: null, payload: { kind: "BID_STRATEGY", to: "MAXIMIZE_CONVERSIONS", targetCpa: null, targetRoas: null } });
  w.ok("google.recommendation.apply", { ids: [bid] });
  assert.equal(w.s.google.campaigns[s.id]!.bidding.type, "MAXIMIZE_CONVERSIONS");
  const tgt = addRec(w, { type: "SET_TARGET_CPA", campaignId: s.id, adGroupId: null, payload: { kind: "TARGET", field: "targetCpa", current: null, recommended: 42 } });
  w.ok("google.recommendation.apply", { ids: [tgt] });
  assert.equal(w.s.google.campaigns[s.id]!.bidding.targetCpa, 42);
  const sp = addRec(w, { type: "SEARCH_PARTNERS_OPT_IN", campaignId: s.id, adGroupId: null, payload: { kind: "SETTING", setting: "searchPartners", value: false } });
  w.ok("google.recommendation.apply", { ids: [sp] });
  assert.equal(w.s.google.campaigns[s.id]!.networkSettings.targetSearchNetwork, false);
  const neg = addRec(w, { type: "ADD_NEGATIVE_KEYWORDS", campaignId: s.id, adGroupId: null, payload: { kind: "NEGATIVE_KEYWORDS", keywords: [{ text: "free", matchType: "BROAD" }] } });
  w.ok("google.recommendation.apply", { ids: [neg] });
  const sl = addRec(w, { type: "SITELINK_ASSET", campaignId: s.id, adGroupId: null, payload: { kind: "ASSETS", assetType: "SITELINK", suggestions: [{ type: "SITELINK", linkText: "Trail Shoes", description1: null, description2: null, finalUrls: ["https://northloop.example/trail"], startDate: null, endDate: null }] } });
  w.ok("google.recommendation.apply", { ids: [sl] });
  assert.equal(Object.values(w.s.google.assetLinks).filter((l) => l.ownerId === s.id && l.fieldType === "SITELINK").length, 1);
  const rsa = addRec(w, { type: "RESPONSIVE_SEARCH_AD_ASSET", campaignId: s.id, adGroupId: s.adGroupIds[0]!, payload: { kind: "RSA", adId: s.adIds[0]!, headlines: ["Built For Every Trail"], descriptions: [] } });
  const applied = w.ok<{ applied: Array<{ result: { id: string } }> }>("google.recommendation.apply", { ids: [rsa] });
  assert.notEqual(applied.applied[0]!.result.id, s.adIds[0], "RSA edit creates a new ad");
  const view = addRec(w, { type: "IMPROVE_GOOGLE_TAG_COVERAGE", campaignId: null, adGroupId: null, payload: { kind: "NONE" } });
  assert.match(w.err("google.recommendation.apply", { ids: [view] }).message, /can't be applied automatically/);
  const d1 = addRec(w, { type: "CALLOUT_ASSET", campaignId: s.id, adGroupId: null, payload: { kind: "NONE" } });
  const d2 = addRec(w, { type: "CALLOUT_ASSET", campaignId: s.id, adGroupId: null, payload: { kind: "NONE" } });
  void d2;
  w.ok("google.recommendation.dismiss", { ids: [view] });
  const all = w.ok<{ dismissed: string[] }>("google.recommendation.dismiss", { customerId: w.cid, type: "CALLOUT_ASSET" });
  assert.equal(all.dismissed.length, 2);
  assert.equal(w.s.google.recommendations[d1]!.status, "DISMISSED");
  assert.match(w.err("google.recommendation.setAutoApply", { customerId: w.cid, types: ["CAMPAIGN_BUDGET"] }).message, /can't be auto-applied/);
  w.ok("google.recommendation.setAutoApply", { customerId: w.cid, types: ["KEYWORD", "SITELINK_ASSET"] });
  assert.deepEqual(w.s.google.customers[w.cid]!.autoApplyRecommendationTypes, ["KEYWORD", "SITELINK_ASSET"]);
});

// ---------------------------------------------------------------- policy appeals

test("appeals: only reviewed disapproved/limited items; pre-rolled via the policy ledger", () => {
  const w = world();
  const s = searchCampaign(w);
  const adId = s.adIds[0]!;
  assert.match(w.err("google.policy.appeal", { entity: "ad", ids: [adId], reason: "DISPUTE_DECISION" }).message, /still under review/);
  // Simulate delivery completing the review as a disapproval for a non-editorial policy.
  const ad = w.s.google.ads[adId]!;
  const review = ad.policy.review!;
  ad.policy = {
    ...ad.policy,
    reviewStatus: "REVIEWED",
    approvalStatus: "DISAPPROVED",
    topics: [{ topic: "UNRELIABLE_CLAIMS", type: "PROHIBITED", evidences: ["guaranteed"], constraints: [] }],
    review: { ...review, decision: "rejected", appealable: true, appealOverturnProbability: 0.3, findings: [{ policyId: "google.misrepresentation.unreliable_claims", platform: "google", policyName: "Unreliable claims", section: "Misrepresentation", topic: "UNRELIABLE_CLAIMS", severity: "disapproved", explanation: "x", fix: "y", helpUrl: "https://support.google.com/adspolicy/answer/6020955", triggers: [], appealable: true, enforcement: "standard" }] },
  };
  const r = w.ok<{ appeals: Array<{ id: string; resolvesAt: string }> }>("google.policy.appeal", { entity: "ad", ids: [adId], reason: "DISPUTE_DECISION" });
  assert.equal(r.appeals.length, 1);
  assert.equal(w.s.google.ads[adId]!.policy.reviewStatus, "UNDER_APPEAL");
  assert.equal(w.s.google.ads[adId]!.policy.appeal!.status, "IN_PROGRESS");
  assert.ok(["UPHELD", "OVERTURNED"].includes(w.s.google.ads[adId]!.policy.appeal!.outcome));
  assert.match(w.err("google.policy.appeal", { entity: "ad", ids: [adId], reason: "MADE_CHANGES" }).message, /already in progress/);
  const issues = w.q<{ issues: Array<{ entity: string; policy: { label: string; findings: Array<{ policyName: string }> } }>; appeals: unknown[] }>("google.policy.issues", { customerId: w.cid });
  assert.equal(issues.issues[0]!.policy.label, "Disapproved");
  assert.equal(issues.issues[0]!.policy.findings[0]!.policyName, "Unreliable claims");
  assert.equal(issues.appeals.length, 1);
  assert.ok(!JSON.stringify(issues).includes("falsePositive"), "false positives are never revealed");
});

// ---------------------------------------------------------------- keyword plans

test("keyword plans: create, validate, update and create a campaign", () => {
  const w = world();
  const p = w.ok<{ id: string; forecastStart: string; forecastEnd: string }>("google.keywordPlan.create", { customerId: w.cid, name: "Q1 plan", keywords: [{ text: "[trail running shoes]", maxCpc: 1.5 }, { text: '"waterproof trail shoes"' }], negativeKeywords: [{ text: "free" }], bidStrategy: { type: "MANUAL_CPC", maxCpc: 1.2, dailyBudget: null, targetCpa: null } });
  assert.equal(p.forecastStart, "2026-12-01");
  assert.equal(p.forecastEnd, "2026-12-31");
  assert.equal(w.err("google.keywordPlan.create", { customerId: w.cid, name: "Bad", keywords: [{ text: "a!" }] }).platformCode, "CRITERION_ERROR.KEYWORD_HAS_INVALID_CHARS");
  assert.equal(w.err("google.keywordPlan.create", { customerId: w.cid, name: "Bad", keywords: [{ text: "shoes" }, { text: "Shoes" }] }).platformCode, "AD_GROUP_CRITERION_ERROR.DUPLICATE_KEYWORD");
  w.ok("google.keywordPlan.update", { planId: p.id, geoTargetConstantIds: [21176], network: "GOOGLE_SEARCH_AND_PARTNERS" });
  const c = w.ok<{ id: string; keywordIds: string[]; adGroupIds: string[] }>("google.keywordPlan.createCampaign", { planId: p.id, budgetAmount: 40 });
  const camp = w.s.google.campaigns[c.id]!;
  assert.equal(camp.name, "Q1 plan");
  assert.equal(camp.status, "PAUSED");
  assert.equal(camp.bidding.type, "MANUAL_CPC");
  assert.equal(camp.networkSettings.targetSearchNetwork, true);
  assert.equal(c.keywordIds.length, 2);
  assert.equal(w.s.google.adGroupCriteria[c.keywordIds[0]!]!.source, "KEYWORD_PLANNER");
  assert.equal(w.s.google.adGroupCriteria[c.keywordIds[0]!]!.cpcBid, 1.5);
  assert.equal(w.s.google.adGroups[c.adGroupIds[0]!]!.cpcBid, 1.2);
  assert.ok(Object.values(w.s.google.campaignCriteria).some((x) => x.campaignId === c.id && x.target.kind === "LOCATION" && x.target.geoTargetConstantId === 21176));
  assert.equal(w.q<unknown[]>("google.keywordPlans.list", { customerId: w.cid }).length, 1);
  w.ok("google.keywordPlan.remove", { planId: p.id });
  assert.equal(w.q<unknown[]>("google.keywordPlans.list", { customerId: w.cid }).length, 0);
});

// ---------------------------------------------------------------- queries

test("status explain and list queries return labels the tables need", () => {
  const w = world();
  const s = searchCampaign(w);
  const ex = w.q<{ label: string; reasons: Array<{ label: string }> }>("google.status.explain", { entity: "campaign", id: s.id });
  assert.equal(ex.label, "Under review");
  assert.ok(ex.reasons.some((r) => r.label === "Bid strategy learning"));
  const ag = w.q<Array<{ statusLabel: string; keywordCount: number }>>("google.adGroups.list", { customerId: w.cid });
  assert.equal(ag[0]!.statusLabel, "Eligible");
  assert.equal(ag[0]!.keywordCount, 3);
  const kw = w.q<{ label: string; group: string }>("google.status.explain", { entity: "keyword", id: s.keywordIds[0] });
  assert.equal(kw.group, "Eligible");
  w.ok("google.adGroup.setStatus", { ids: s.adGroupIds, status: "PAUSED" });
  assert.equal(w.q<{ label: string }>("google.status.explain", { entity: "keyword", id: s.keywordIds[0] }).label, "Not eligible");
  const empty = w.ok<{ id: string }>("google.adGroup.create", { campaignId: s.id, name: "Empty" });
  assert.equal(w.q<{ label: string }>("google.status.explain", { entity: "adGroup", id: empty.id }).label, "Incomplete");
  const det = w.q<{ ad: { type: string }; row: { displayUrl: string } }>("google.ad.get", { adId: s.adIds[0] });
  assert.equal(det.row.displayUrl, "northloop.example/shoes");
  assert.equal(det.ad.type, RSA.type);
  const budgets = w.q<Array<{ label: string; campaigns: unknown[] }>>("google.budgets.list", { customerId: w.cid });
  assert.equal(budgets[0]!.label, "$50.00/day");
  const custs = w.q<Array<{ id: string; campaigns: number }>>("google.customers.list");
  assert.equal(custs[0]!.campaigns, 1);
});
