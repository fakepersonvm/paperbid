// OWNER: google-delivery (scenario numbers calibrated against the Google delivery model; see
// scenarios/catalog/google-scenarios.test.ts).
import { googleAccount } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";
import { googleAdStrengthCheck, googleSearchSettingsCheck, learnerGoogleCampaigns, rules, SOURCES } from "./common.ts";

/** At least two themed ad groups with keywords in the learner's Search campaigns. */
const adGroups: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const camps = new Set(learnerGoogleCampaigns(c, "SEARCH").map((x) => x.id));
    const groups = Object.values(c.state.google.adGroups).filter((g) => camps.has(g.campaignId) && g.status === "ENABLED");
    const withKw = groups.filter((g) => Object.values(c.state.google.adGroupCriteria).some((k) => k.adGroupId === g.id && !k.negative && k.status === "ENABLED" && k.target.kind === "KEYWORD"));
    return { score: Math.min(1, withKw.length / 2), value: withKw.length, detail: `${withKw.length} ad group${withKw.length === 1 ? "" : "s"} with keywords (${withKw.map((g) => g.name).slice(0, 4).join(", ")})` };
  },
};

/** Keywords use phrase or exact match (at least half). */
const matchTypes: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const camps = new Set(learnerGoogleCampaigns(c, "SEARCH").map((x) => x.id));
    const kws = Object.values(c.state.google.adGroupCriteria).filter((k) => camps.has(k.campaignId) && !k.negative && k.status === "ENABLED" && k.target.kind === "KEYWORD");
    if (!kws.length) return { score: 0, detail: "No keywords" };
    const tight = kws.filter((k) => k.target.kind === "KEYWORD" && k.target.matchType !== "BROAD").length;
    const share = tight / kws.length;
    const smart = learnerGoogleCampaigns(c, "SEARCH").some((x) => x.bidding.type === "MAXIMIZE_CONVERSIONS" || x.bidding.type === "TARGET_CPA" || x.bidding.type === "MAXIMIZE_CONVERSION_VALUE");
    // Broad match is fine with Smart Bidding; without it, phrase/exact keeps a small budget focused.
    const score = smart ? Math.max(share, 0.75) : share;
    return { score: Math.min(1, score / 0.5), detail: `${tight}/${kws.length} keywords phrase or exact${smart ? " (Smart Bidding on)" : ""}` };
  },
};

export const googleFirstSearch: ScenarioDef = {
  id: "google-first-search-campaign",
  version: 2,
  title: "Your first Google Search campaign",
  platforms: ["google"],
  difficulty: "beginner",
  estMinutes: 25,
  skills: ["Search campaigns", "Keywords and match types", "Location targeting", "Responsive search ads", "Negative keywords"],
  brandTemplateId: "cocina-zarzalito",
  brief: {
    summary: "A South Austin restaurant wants online orders and catering requests from Google. Build the Search campaign from scratch.",
    role: "You're helping Cocina Zarzalito, a family Tex-Mex restaurant, run Google Ads for the first time.",
    context:
      "Zarzalito has a Google Ads account with the Google tag installed and two conversion actions: Online order and Catering request. People search for things like \"tacos near me\", \"queso austin\" and \"taco catering\". Only people in and around Austin can order.",
    problem: "\"We have $1,500 for two weeks. I want orders and catering leads from people who can actually come to us, not the whole country.\"",
    constraints: ["$1,500 of paper money for 14 sim days.", "Only the Google Ads account.", "No new money."],
    facts: [
      { label: "Average online order", value: "≈ $38" },
      { label: "Target cost per conversion", value: "≤ $20" },
      { label: "Service area", value: "Austin, TX (delivery radius ≈ 10 mi)" },
    ],
    startHere: { label: "Create a campaign", href: "/google/aw/campaigns/new" },
  },
  setup: {
    seed: 5101,
    startAt: "2027-03-01T09:00:00.000Z",
    historyDays: 2,
    steps: [
      googleAccount({
        name: "Cocina Zarzalito",
        funds: 1500,
        conversions: [
          { key: "order", name: "Online order", category: "PURCHASE", value: 38 },
          { key: "catering", name: "Catering request", category: "SUBMIT_LEAD_FORM", value: 120 },
        ],
      }),
    ],
  },
  timeLimitDays: 14,
  outcomeWeight: 0.5,
  // Doing nothing here means no campaign, so the do-nothing baseline is zero and each goal's floor is the real bar on
  // seeds with less local demand: 30+ conversions at $35 or less still proves the account works.
  goals: [
    { id: "conversions", label: "Conversions", metric: { metric: "conversions", scope: { platform: "google", campaigns: ["*new"] } }, op: ">=", target: 70, format: "decimal", partialFrom: 25, baseline: { improve: 1, floor: 30 } },
    { id: "cpa", label: "Cost / conv.", metric: { metric: "cpa", scope: { platform: "google", campaigns: ["*new"] } }, op: "<=", target: 20, format: "money", partialFrom: 35, minConversions: 5, baseline: { improve: 0.2, floor: 35 } },
  ],
  rules: rules([{ pattern: "meta.*", reason: "This project is Google Ads only." }]),
  rubric: [
    { id: "conversions", category: "outcome", label: "70+ conversions", weight: 3, check: { type: "goal", goalId: "conversions" }, pass: "Real orders and catering leads.", fail: "Too few conversions: check locations, keywords and whether the campaign optimizes for conversions." },
    { id: "cpa", category: "outcome", label: "Cost / conv. ≤ $20", weight: 3, check: { type: "goal", goalId: "cpa" }, pass: "Profitable orders.", fail: "Conversions cost too much: broad, nationwide or untargeted traffic usually explains it." },
    { id: "settings", category: "process", label: "Targets Austin (Presence) without the Display Network", weight: 2, check: googleSearchSettingsCheck([1026201]), pass: "Only people who can order see the ads.", fail: "The default 'Presence or interest' and all-countries targeting show ads to people who'll never visit. Target Austin with Presence, and uncheck the Display Network." },
    { id: "groups", category: "process", label: "Themed ad groups (2+)", weight: 1.5, check: adGroups, pass: "Ad groups by theme (tacos, catering, queso...) keep ads relevant.", fail: "One ad group for everything makes ads less relevant to each search." },
    { id: "match", category: "process", label: "Sensible match types", weight: 1, check: matchTypes, pass: "Match types fit the bidding strategy.", fail: "Broad match with Manual CPC or Maximize clicks on a small budget sprays spend on loosely related searches." },
    { id: "rsa", category: "process", label: "Ad Strength Good or better", weight: 1, check: googleAdStrengthCheck("GOOD"), pass: "Plenty of distinct headlines and descriptions.", fail: "Add more unique headlines (8-15) and include your keywords." },
    { id: "negatives", category: "process", label: "Negative keywords for obvious waste", weight: 1, check: { type: "negatives", words: ["recipe", "calories", "jobs", "hiring", "frozen", "seasoning", "how to make", "nutrition"], min: 2 }, pass: "You blocked recipe and job seekers up front.", fail: "Restaurant keywords attract recipe and job searches. Add negatives like recipe, how to make, jobs, hiring." },
  ],
  hints: [
    { title: "Start with the goal", body: "New campaign > Sales (or Leads) > Search. Choose your conversion goals (Online order, Catering request) and Maximize conversions bidding." },
    { title: "Locations matter most for a restaurant", body: "Target Austin, TX (or a radius around the restaurant) and in Location options choose Presence: people in or regularly in your locations. Turn off the Display Network." },
    { title: "Structure", body: "Two or three ad groups (Tacos & delivery, Catering, Queso & brunch) with 5-10 phrase or exact keywords each, one responsive search ad per group with 10+ headlines, and negatives like recipe, how to make, calories, jobs, hiring.", cost: 5 },
  ],
  debrief: {
    diagnosis: "A good first Search campaign is mostly about who sees it: the right place (Presence in Austin), the right searches (themed keywords, sensible match types, negatives) and the right goal (conversions).",
    steps: [
      "Create a Search campaign with the Online order and Catering request goals and Maximize conversions.",
      "Locations: Austin (or ~10 mi around the restaurant) with Presence; Search Network only.",
      "Two or three ad groups by theme with 5-10 keywords each.",
      "A responsive search ad per ad group with 10+ unique headlines that include the keywords.",
      "Negative keywords: recipe, how to make, calories, nutrition, jobs, hiring.",
      "About $100/day so the $1,500 lasts two weeks; leave bidding alone while it learns.",
    ],
    pitfalls: [
      "Leaving 'Presence or interest' and all countries: people in other states searching about Austin food.",
      "Keeping the Display Network on: cheap clicks that rarely order.",
      "One ad group with 40 keywords and a generic ad.",
    ],
    realWorld: "Google's campaign builder defaults to Presence or interest and includes the Display Network for Search campaigns; most local advertisers switch both off. Search terms and negatives are the first optimization in any new account.",
    sources: [SOURCES.googleCreateSearch, SOURCES.googleNegatives, SOURCES.googleSearchTerms],
  },
};
