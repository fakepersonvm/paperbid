// OWNER: scenarios team.
import { approveSetupAds, googleAccount } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";
import { googleAdStrengthCheck, rules, SOURCES } from "./common.ts";

const GENERIC_RSA = {
  type: "RESPONSIVE_SEARCH_AD",
  finalUrls: ["https://brindlebowlkitchen.com"],
  headlines: ["Shop Now And Save", "Great Deals Today", "Order Online Today", "Quality You Can Trust", "Free Shipping Offer"],
  descriptions: ["Shop our store today and find something great for your family.", "Fast shipping and friendly service. Order today."],
};

/** Enabled ad groups with keywords across Search campaigns (themed structure). */
const themedGroups: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const groups = Object.values(c.state.google.adGroups).filter((g) => g.status === "ENABLED" && c.state.google.campaigns[g.campaignId]?.status === "ENABLED" && c.state.google.campaigns[g.campaignId]?.type === "SEARCH");
    const withKw = groups.filter((g) => Object.values(c.state.google.adGroupCriteria).some((k) => k.adGroupId === g.id && !k.negative && k.status === "ENABLED" && k.target.kind === "KEYWORD"));
    return { score: Math.min(1, withKw.length / 3), value: withKw.length, detail: `${withKw.length} enabled ad group${withKw.length === 1 ? "" : "s"} with keywords` };
  },
};

export const googleQualityScore: ScenarioDef = {
  id: "google-quality-score-fixes",
  version: 1,
  title: "Fix low Quality Scores",
  platforms: ["google"],
  difficulty: "intermediate",
  estMinutes: 30,
  skills: ["Quality Score", "Ad relevance", "Ad group structure", "Responsive search ads", "Landing pages"],
  brandTemplateId: "brindlebowl",
  brief: {
    summary: "Twenty keywords in one ad group, one generic ad, Quality Scores of 3-5. Restructure so ads match what people search.",
    role: "You've been hired to audit Brindlebowl's Google Ads account.",
    context:
      "Every keyword (fresh dog food, dog treats, puppy food, grain free...) sits in one ad group with a single generic ad (\"Shop Now And Save\") pointing at the homepage. Quality Scores are low, CPCs are high and the Keywords tab shows 'Ad relevance: Below average' everywhere.",
    problem: "\"We're paying more per click than competitors and I don't know why. Fix the account structure.\"",
    constraints: ["14 sim days.", "Keep spend around $150/day.", "No new money."],
    facts: [
      { label: "First-box order value", value: "≈ $69" },
      { label: "Target cost per conversion", value: "≤ $45" },
      { label: "Landing pages", value: "/fresh-dog-food, /treats, /puppy, /grain-free" },
    ],
    startHere: { label: "Open Keywords (add Quality Score columns)", href: "/google/aw/keywords" },
  },
  setup: {
    seed: 5303,
    startAt: "2027-03-15T09:00:00.000Z",
    historyDays: 21,
    steps: [
      googleAccount({ name: "Brindlebowl", funds: 15000, conversions: [{ key: "purchase", name: "First box purchase", category: "PURCHASE", value: 69 }] }),
      {
        cmd: "google.campaign.create",
        payload: {
          customerId: "$google",
          type: "SEARCH",
          objective: "SALES",
          name: "Search - All products",
          budget: { amount: 150 },
          bidding: { type: "MAXIMIZE_CLICKS" },
          locations: [{ geoTargetConstantId: 2840 }],
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
          adGroups: [
            {
              name: "All keywords",
              keywordText: '"fresh dog food"\n"dog food delivery"\n"human grade dog food"\n"healthy dog food"\n"dog treats"\n"puppy food"\n"grain free dog food"\n"dog food subscription"\n"natural dog treats"\n"best puppy food"\n"fresh dog food delivery"\n"dog food for allergies"',
              ads: [GENERIC_RSA],
            },
          ],
        },
        save: { campaign: "id" },
      },
      approveSetupAds(),
    ],
  },
  timeLimitDays: 14,
  goals: [
    { id: "cpc", label: "Avg. CPC, last 7 days", metric: { metric: "cpc", scope: { platform: "google" }, window: { kind: "last", days: 7 } }, op: "<=", target: 2.2, format: "money", partialFrom: 3.5 },
    { id: "cpa", label: "Cost / conv., last 7 days", metric: { metric: "cpa", scope: { platform: "google" }, window: { kind: "last", days: 7 } }, op: "<=", target: 45, format: "money", partialFrom: 80, minConversions: 5 },
  ],
  rules: rules([{ pattern: "meta.*", reason: "This audit is Google Ads only." }]),
  rubric: [
    { id: "qs", category: "outcome", label: "Average Quality Score 7+", weight: 3, check: { type: "qualityScore", min: 7, zeroAt: 4 }, pass: "Relevant ads and pages lifted Quality Score.", fail: "Quality Score is still low: the ads don't speak to each keyword's search." },
    { id: "cpc", category: "outcome", label: "Avg. CPC down to $2.20 or less (last 7 days)", weight: 2, check: { type: "goal", goalId: "cpc" }, pass: "Higher quality means paying less per click.", fail: "CPCs are still high." },
    { id: "cpa", category: "outcome", label: "Cost / conv. ≤ $45", weight: 2, check: { type: "goal", goalId: "cpa" }, pass: "More efficient conversions.", fail: "Conversions still cost too much." },
    { id: "structure", category: "process", label: "Split into 3+ themed ad groups", weight: 2, check: themedGroups, pass: "Each ad group has a tight theme its ad can match.", fail: "One ad group for every product means one ad can't be relevant to every search." },
    { id: "rsa", category: "process", label: "Ads with Good or Excellent Ad Strength", weight: 1.5, check: googleAdStrengthCheck("GOOD", false), pass: "Headlines include the keywords and offer variety.", fail: "Write headlines that contain each ad group's keywords, with 8-15 distinct headlines." },
  ],
  hints: [
    { title: "Read the Quality Score components", body: "In Keywords, add the Quality Score, Exp. CTR, Ad relevance and Landing page exp. columns. Below-average ad relevance means the ad doesn't match the keyword's theme." },
    { title: "One theme per ad group", body: "Create ad groups like Fresh dog food, Treats, Puppy food and Grain free, move the matching keywords into each (add them there and remove them from the catch-all), and write an RSA per ad group whose headlines repeat its keywords." },
    { title: "Send people to the right page", body: "Point each ad to the matching page (for example /fresh-dog-food or /puppy) on brindlebowlkitchen.com. Quality Score updates as new data comes in, so do this early.", cost: 4 },
  ],
  debrief: {
    diagnosis: "Quality Score was low because of ad relevance: one generic ad couldn't match twelve different searches. Low quality raises the CPC you pay for the same position.",
    steps: [
      "Add Quality Score component columns and confirm 'Ad relevance: Below average'.",
      "Create one ad group per theme and move the matching keywords into it.",
      "Write a responsive search ad per ad group with the keywords in several headlines (Ad Strength Good or Excellent).",
      "Use the most relevant landing page per ad group.",
      "Pause the old catch-all ad group once the new ones serve.",
    ],
    pitfalls: [
      "Raising bids to compensate: you pay even more per click.",
      "Pinning one generic headline everywhere: hurts Ad Strength and relevance.",
      "Judging QS after a day: it needs impressions to update.",
    ],
    realWorld: "Quality Score (1-10) is a diagnostic built from expected CTR, ad relevance and landing page experience, compared with other advertisers on the same keyword. Google says improving these components improves auction-time quality, which lowers costs.",
    sources: [SOURCES.googleQualityScore],
  },
};
