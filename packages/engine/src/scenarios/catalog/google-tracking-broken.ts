// OWNER: google-delivery (scenario numbers calibrated against the Google delivery model; see
// scenarios/catalog/google-scenarios.test.ts).
import { approveSetupAds, googleAccount } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";
import { rules, SOURCES } from "./common.ts";

const RSA = {
  type: "RESPONSIVE_SEARCH_AD",
  finalUrls: ["https://brindlebowlkitchen.com/fresh-dog-food"],
  headlines: ["Fresh Dog Food Delivered", "50% Off Your First Box", "Human-Grade Ingredients", "Skip or Cancel Anytime", "Fresh Food Portioned for You", "Vet-Formulated Recipes", "Real Chicken, Real Veggies"],
  descriptions: ["Real chicken, real veggies, nothing you can't pronounce. Fresh dog food delivered.", "Cyber deals aside, every box is portioned for your dog. Skip or cancel anytime."],
};

/** The Google tag is back, and how quickly the learner fixed it. */
const tagFixed: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const cust = c.state.google.customers[c.run.refs.google!];
    if (!cust?.googleTag.installed) return { score: 0, detail: "The Google tag is still missing from the site" };
    const fix = c.commands().find((l) => l.type === "google.tag.install");
    const hours = fix ? (Date.parse(fix.at) - Date.parse(c.run.startedAt)) / 3_600_000 : 0;
    const score = hours <= 48 ? 1 : hours <= 96 ? 0.7 : 0.4;
    return { score, value: hours, detail: `Google tag reinstalled ${hours < 1 ? "right away" : `after ${Math.round(hours)} hours`}` };
  },
};

/** Didn't tear up bidding or the campaign while data was broken. */
const keptBidding: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const camp = c.state.google.campaigns[c.run.refs.campaign!];
    const changes = c.commands().filter((l) => l.type === "google.campaign.setBidding" || l.type === "google.campaign.remove").length;
    const smart = camp && (camp.bidding.type === "MAXIMIZE_CONVERSIONS" || camp.bidding.type === "TARGET_CPA");
    return { score: !camp || camp.status === "REMOVED" ? 0 : changes === 0 && smart ? 1 : smart ? 0.6 : 0.3, detail: `${changes} bidding change${changes === 1 ? "" : "s"}; bidding is ${camp?.bidding.type.replace(/_/g, " ").toLowerCase() ?? "gone"}` };
  },
};

export const googleTrackingBroken: ScenarioDef = {
  id: "google-conversion-tracking-broken",
  version: 2,
  title: "Conversion tracking broke after a site launch",
  platforms: ["google"],
  difficulty: "intermediate",
  estMinutes: 20,
  skills: ["Conversion tracking", "Google tag", "Smart Bidding", "Diagnostics", "Data freshness"],
  brandTemplateId: "brindlebowl",
  brief: {
    summary: "Conversions dropped to zero the day the new website went live. Sales didn't. Find the real problem.",
    role: "You manage Brindlebowl's Google Ads.",
    context:
      "Five days ago the dev team launched a redesigned website. Since then Google Ads reports almost no conversions, Maximize conversions is bidding blind, and spend per conversion looks infinite. Shopify says orders are normal.",
    problem: "\"Google says we've had no sales in five days, but our store had plenty. Do I need to pause everything?\"",
    constraints: ["10 sim days.", "Keep the campaign running.", "No new money."],
    facts: [
      { label: "Conversion action", value: "First box purchase (website)" },
      { label: "What changed", value: "New website template launched 5 days ago" },
    ],
    startHere: { label: "Open Conversions", href: "/google/aw/conversions" },
  },
  setup: {
    seed: 5808,
    startAt: "2027-05-10T09:00:00.000Z",
    historyDays: 24,
    steps: [
      googleAccount({ name: "Brindlebowl", funds: 25000, conversions: [{ key: "purchase", name: "First box purchase", category: "PURCHASE", value: 69 }] }),
      {
        cmd: "google.campaign.create",
        payload: {
          customerId: "$google",
          type: "SEARCH",
          objective: "SALES",
          name: "Search - Fresh dog food",
          budget: { amount: 200 },
          bidding: { type: "MAXIMIZE_CONVERSIONS" },
          locations: [{ geoTargetConstantId: 2840 }],
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
          negativeKeywords: [{ text: "recipe", matchType: "BROAD" }, { text: "homemade", matchType: "BROAD" }, { text: "cat", matchType: "BROAD" }, { text: "recall", matchType: "BROAD" }],
          adGroups: [
            { name: "Fresh dog food", keywordText: '"fresh dog food"\n"fresh dog food delivery"\n"human grade dog food"\n[fresh dog food subscription]', ads: [RSA] },
            { name: "Healthy dog food", keywordText: '"healthy dog food"\n"best dog food"\n"natural dog food"', ads: [{ ...RSA, finalUrls: ["https://brindlebowlkitchen.com"] }] },
          ],
        },
        save: { campaign: "id" },
      },
      approveSetupAds(),
      { advanceDays: 19 },
      {
        note: "Website relaunch: the new template ships without the Google tag",
        run(w) {
          const c = w.state.google.customers[w.ref("google")]!;
          c.googleTag.installed = false;
          c.googleTag.lastHitAt = null;
        },
      },
    ],
  },
  timeLimitDays: 10,
  goals: [
    { id: "conversions", label: "Conversions recorded, last 5 days", metric: { metric: "conversions", scope: { platform: "google" }, window: { kind: "last", days: 5 } }, op: ">=", target: 20, format: "decimal", partialFrom: 3, baseline: { improve: 1, floor: 5 } },
    { id: "cpa", label: "Cost / conv., last 5 days", metric: { metric: "cpa", scope: { platform: "google" }, window: { kind: "last", days: 5 } }, op: "<=", target: 50, format: "money", partialFrom: 120, minConversions: 3, baseline: { improve: 0.2, floor: 130 } },
  ],
  rules: rules([{ pattern: "meta.*", reason: "This project is Google Ads only." }]),
  rubric: [
    { id: "tag", category: "process", label: "Found and fixed the missing Google tag", weight: 3, check: tagFixed, pass: "Tracking restored at the source.", fail: "The site lost the Google tag; nothing else fixes reporting or Smart Bidding." },
    { id: "bidding", category: "process", label: "Didn't tear up bidding during the outage", weight: 2, check: keptBidding, pass: "You fixed the data instead of the strategy.", fail: "Switching strategies because of a tracking outage throws away bidding history." },
    { id: "kept", category: "process", label: "Kept the campaign running", weight: 1, check: { type: "pausedEverything", platform: "google", maxHours: 6 }, pass: "Sales kept coming while you fixed tracking.", fail: "Real customers were still buying; pausing cost real sales." },
    { id: "conversions", category: "outcome", label: "Conversions recorded again", weight: 2.5, check: { type: "goal", goalId: "conversions" }, pass: "Google Ads sees the sales again.", fail: "Conversions are still missing from Google Ads." },
    { id: "cpa", category: "outcome", label: "Cost / conv. back to normal", weight: 1.5, check: { type: "goal", goalId: "cpa" }, pass: "Smart Bidding is back on track.", fail: "Cost per conversion hasn't recovered." },
  ],
  hints: [
    { title: "Is it the ads or the measurement?", body: "Orders are normal on the store, so people are still buying. When conversions drop to zero overnight, suspect tracking before performance. Check Goals > Conversions: the status column shows whether the tag is still recording." },
    { title: "Check the Google tag", body: "Tools > Google tag (or the conversion action's status) shows whether the tag is detected on the site. A redesigned website often ships without the tag." },
    { title: "Fix it and wait", body: "Reinstall the Google tag. Don't switch bidding or pause; once conversions flow again, Smart Bidding recovers. (In real accounts, a data exclusion for the outage keeps bad days out of the bid model.)", cost: 4 },
  ],
  debrief: {
    diagnosis: "Measurement broke, not performance. The new site template dropped the Google tag, so purchases stopped reaching Google Ads, and Maximize conversions lost its signal.",
    steps: [
      "Compare platform conversions with the store's orders: a sudden drop to zero is a tracking signature.",
      "Check the Google tag and conversion action status (No recent conversions / tag inactive).",
      "Reinstall the Google tag on the new site (and test with Tag Assistant in real life).",
      "Keep bidding unchanged; in a real account, add a data exclusion for the outage days.",
    ],
    pitfalls: [
      "Pausing campaigns: real customers were still converting.",
      "Switching to Manual CPC or Maximize clicks: loses Smart Bidding history.",
      "Waiting for it to 'fix itself': every day without data degrades bidding.",
    ],
    realWorld: "Google Ads shows conversion action statuses like 'No recent conversions' and 'Tag inactive', and offers data exclusions for conversion tracking outages so Smart Bidding ignores those days.",
    sources: [SOURCES.googleConversionTracking, SOURCES.googleBidStrategyStatus],
  },
};
