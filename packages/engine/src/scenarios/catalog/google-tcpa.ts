// OWNER: google-delivery (scenario numbers calibrated against the Google delivery model; see
// scenarios/catalog/google-scenarios.test.ts, which checks good and bad playthroughs on several seeds).
// This campaign's AP software clicks cost about $18-21 (Keyword Planner top-of-page bids about $7-28 in the brand data
// after its bid calibration; the account-wide average is about 2x the B2B benchmark), so a demo costs
// several hundred dollars: realistic for B2B software, and why the campaign needs a $900/day budget to produce a
// countable number of demos per week.
import { approveSetupAds, googleAccount } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";
import { REMITROVE_RSA } from "./google-wasted-spend.ts";
import { rules, SOURCES } from "./common.ts";

/** Historical cost per demo under Maximize conversions (measured on the scenario seed and seeds 1-3, 11-55: $328-526,
 * rounded for the brief). */
const HISTORY_CPA = { low: 325, high: 525 };
/** The CFO's target: far below what the market supports. */
const CFO_TARGET = 120;

/** The final target CPA is realistic (near the historical CPA) or removed. */
const realisticTarget: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const camp = c.state.google.campaigns[c.run.refs.campaign!];
    if (!camp) return { score: 0, detail: "Campaign missing" };
    const t = camp.bidding.targetCpa;
    const type = camp.bidding.type;
    if (type !== "MAXIMIZE_CONVERSIONS" && type !== "TARGET_CPA") return { score: 0.4, detail: `Switched to ${type.replace(/_/g, " ").toLowerCase()}` };
    if (!t) return { score: 1, detail: "Target CPA removed (Maximize conversions without a target)" };
    const score = t >= HISTORY_CPA.low * 0.9 && t <= HISTORY_CPA.high * 1.2 ? 0.8 : t >= HISTORY_CPA.low * 0.6 && t <= HISTORY_CPA.high * 1.6 ? 0.5 : 0.1;
    return { score, value: t, detail: `Target CPA $${t.toFixed(2)}` };
  },
};

export const googleTcpa: ScenarioDef = {
  id: "google-tcpa-too-aggressive",
  version: 3,
  title: "Target CPA set too low",
  platforms: ["google"],
  difficulty: "advanced",
  estMinutes: 20,
  skills: ["Smart Bidding", "Target CPA", "Bid strategy status", "Budget utilization"],
  brandTemplateId: "remitrove",
  brief: {
    summary: `Finance set a $${CFO_TARGET} target CPA on a campaign that historically books demos at ~$${HISTORY_CPA.low}-${HISTORY_CPA.high}. Now it barely spends. Get the demos back.`,
    role: "You manage Remitrove's Google Ads.",
    context: `The Search campaign used Maximize conversions without a target and booked demos at roughly $${HISTORY_CPA.low}-${HISTORY_CPA.high} each (AP software clicks cost about $20). Two weeks ago the CFO set a $${CFO_TARGET} target CPA "to force efficiency". Since then the campaign spends a fraction of its $900 budget and demos dried up.`,
    problem: "\"We set a strict target and now there are no demos. What's the right number?\"",
    constraints: ["14 sim days.", "Budget stays at $900/day.", "No new money."],
    facts: [
      { label: "Value of a demo", value: "≈ $900 (about 1 in 8 demos closes a $7,200/yr contract)" },
      { label: "Historical cost per demo", value: `≈ $${HISTORY_CPA.low}-${HISTORY_CPA.high}` },
      { label: "Goal", value: "≥ 6 demos in your final week at ≤ $800 each" },
    ],
    startHere: { label: "Open Bid strategies", href: "/google/aw/bidstrategies" },
  },
  setup: {
    seed: 5606,
    startAt: "2027-04-12T09:00:00.000Z",
    historyDays: 28,
    steps: [
      googleAccount({ name: "Remitrove", funds: 60000, conversions: [{ key: "demo", name: "Demo request", category: "SUBMIT_LEAD_FORM", value: 900 }] }),
      {
        cmd: "google.campaign.create",
        payload: {
          customerId: "$google",
          type: "SEARCH",
          objective: "LEADS",
          name: "Search - AP automation",
          budget: { amount: 900 },
          bidding: { type: "MAXIMIZE_CONVERSIONS" },
          // An established campaign from before AI Max: keyword matching only.
          search: { aiMax: { enabled: false } },
          locations: [{ geoTargetConstantId: 2840 }],
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
          negativeKeywords: [{ text: "jobs", matchType: "BROAD" }, { text: "salary", matchType: "BROAD" }, { text: "clerk", matchType: "BROAD" }, { text: "template", matchType: "BROAD" }, { text: "free", matchType: "BROAD" }, { text: "course", matchType: "BROAD" }],
          adGroups: [
            { name: "AP automation", keywordText: '"ap automation"\n"accounts payable automation"\n"accounts payable software"\n[ap automation software]', ads: [REMITROVE_RSA] },
            { name: "Invoice processing", keywordText: '"invoice processing software"\n"invoice automation"\n[automated invoice processing]', ads: [{ ...REMITROVE_RSA, finalUrls: ["https://remitroveap.com/invoice-processing"] }] },
          ],
        },
        save: { campaign: "id" },
      },
      approveSetupAds(),
      { advanceDays: 14 },
      { cmd: "google.campaign.setBidding", payload: { campaignId: "$campaign", bidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: CFO_TARGET } }, note: `CFO sets a $${CFO_TARGET} target CPA` },
    ],
  },
  timeLimitDays: 14,
  goals: [
    { id: "conversions", label: "Demos, last 7 days", metric: { metric: "conversions", scope: { platform: "google" }, window: { kind: "last", days: 7 } }, op: ">=", target: 6, format: "decimal", partialFrom: 1, baseline: { improve: 0.5, floor: 1.5 } },
    { id: "cpa", label: "Cost / conv., last 7 days", metric: { metric: "cpa", scope: { platform: "google" }, window: { kind: "last", days: 7 } }, op: "<=", target: 800, format: "money", partialFrom: 1400, minConversions: 2 },
  ],
  rules: rules([{ pattern: "meta.*", reason: "This project is Google Ads only." }]),
  rubric: [
    { id: "conversions", category: "outcome", label: "6+ demos in the final week", weight: 3, check: { type: "goal", goalId: "conversions" }, pass: "Volume is back.", fail: "Demo volume is still starved." },
    { id: "cpa", category: "outcome", label: "Cost per demo ≤ $800", weight: 2.5, check: { type: "goal", goalId: "cpa" }, pass: "Back to historical efficiency.", fail: "Demos cost far more than they used to." },
    { id: "target", category: "process", label: "Removed the unrealistic target (or set one near history)", weight: 2.5, check: realisticTarget, pass: "Smart Bidding can enter the auctions it needs again.", fail: "A target far below what the market supports makes Smart Bidding bid too low to win." },
    { id: "thrash", category: "process", label: "Didn't thrash the bidding", weight: 1.5, check: { type: "commands", patterns: ["google.campaign.setBidding", "google.bidStrategy.update"], max: 3, label: "bidding changes" }, pass: "One or two deliberate changes, then patience.", fail: "Changing the bid strategy every day keeps it from settling." },
    { id: "budget", category: "process", label: "Kept the $900/day budget", weight: 1, check: { type: "budgetJumps", platform: "google", maxPct: 1, max: 0, direction: "up" }, pass: "Budget wasn't the problem, so you didn't touch it.", fail: "Raising the budget doesn't help when the target CPA is what's blocking delivery." },
  ],
  hints: [
    { title: "Check the bid strategy status", body: "Campaigns > Bid strategy type shows the status. With a target far below your actual CPA, Smart Bidding only enters cheap auctions and the campaign can't spend its budget." },
    { title: "Use your history", body: `Look at Cost / conv. for the weeks before the target was set (about $${HISTORY_CPA.low}-${HISTORY_CPA.high}). Two weeks with almost no conversions also left Smart Bidding with very little recent data.` },
    { title: "Rebuild volume first", body: "Remove the target (Maximize conversions with no target CPA) so the campaign can spend its budget and collect conversions again. Once it has a few weeks of data, add a target near the actual CPA and tighten it in 10-20% steps.", cost: 4 },
  ],
  debrief: {
    diagnosis: `The campaign wasn't broken; the target was. A $${CFO_TARGET} target CPA against a ~$${HISTORY_CPA.low}-${HISTORY_CPA.high} market made Smart Bidding bid so low that it lost almost every auction, and two weeks without conversions left it short of data (Limited by data).`,
    steps: [
      "Check historical Cost / conv. for the weeks before the change.",
      "Remove the target (or set it at the historical level) so Smart Bidding can win auctions and rebuild conversion data.",
      "Leave it for at least a week; then add or lower a target in 10-20% steps if you need more efficiency.",
    ],
    pitfalls: [
      "Raising the budget: the target, not the budget, was limiting spend.",
      "Switching between strategies daily: each change resets what the bid strategy learned.",
      "Jumping to a very high target: over-spends on expensive clicks.",
    ],
    realWorld: "Google Ads recommends basing Target CPA on recent performance; very low targets restrict volume, and the bid strategy status can show 'Limited'. Learning periods follow strategy or goal changes.",
    sources: [SOURCES.googleTargetCpa, SOURCES.googleBidStrategyStatus],
  },
};
