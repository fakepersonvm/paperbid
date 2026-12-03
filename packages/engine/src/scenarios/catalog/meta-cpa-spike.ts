// OWNER: scenarios team.
import { approveSetupAds, metaAccount, metaAdBody, metaInterests } from "../kit.ts";
import type { ScenarioDef } from "../types.ts";
import { rules, SOURCES } from "./common.ts";

export const metaCpaSpike: ScenarioDef = {
  id: "meta-cpa-spike-after-edits",
  version: 3,
  title: "The CPA spike after a week of edits",
  platforms: ["meta"],
  difficulty: "intermediate",
  estMinutes: 20,
  skills: ["Activity history", "Learning phase", "Significant edits", "Diagnosis"],
  brandTemplateId: "northloop",
  brief: {
    summary: "A healthy campaign's cost per purchase doubled after a burst of 'optimizations'. Find out why and stabilize it.",
    role: "You're covering the Northloop account while the in-house marketer is on leave.",
    context:
      "Northloop's evergreen Sales campaign ran for weeks at a healthy cost per purchase. Over the last few days, a well-meaning teammate doubled the budget, narrowed the audience to 55-65 year-olds interested in golf and luxury goods (to reach 'higher-income buyers') and swapped in a new creative. Now costs have spiked and the ad set says Learning.",
    problem: "\"CPA was around $50 and now it's way higher. Undo whatever's broken and get us back to normal. Don't turn it off; it's our main source of sales.\"",
    constraints: ["10 sim days.", "Don't turn the campaign off.", "No new money."],
    facts: [
      { label: "Normal cost per purchase", value: "≈ $45-60 at $300/day (expect a little more at $600/day: bigger budgets reach less responsive people)" },
      { label: "Target", value: "≤ $90 cost per purchase and 30+ purchases over your last 5 days (the ad set is still at $600/day with its best ad paused, so expect more than the old $45-60)" },
    ],
    startHere: { label: "Check Activity history", href: "/meta/adsmanager/history" },
  },
  setup: {
    seed: 4303,
    startAt: "2027-03-15T09:00:00.000Z",
    historyDays: 24,
    // The debrief: "Nothing was wrong with the market." Keep competitor events out so no seed contradicts it.
    quietMarket: true,
    steps: [
      metaAccount({ name: "Northloop Ads", funds: 25000 }),
      { cmd: "meta.campaign.create", payload: { accountId: "$meta", name: "Evergreen - Sales", objective: "OUTCOME_SALES", advantagePlusSetup: false, advantageCampaignBudget: false }, save: { campaign: "id" } },
      { cmd: "meta.adset.create", payload: { campaignId: "$campaign", name: "US - Broad", budget: { type: "DAILY", amount: 300 }, conversionEvent: { datasetId: "$metaDataset", eventName: "Purchase" } }, save: { adSet: "id" } },
      {
        run(w) {
          w.refs.adBest = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Rain shell - hero", img: "img_hero", text: 0, headline: 0, path: "/rain" }) }).id;
          w.refs.ad2 = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Review - lifestyle", img: "img_lifestyle", text: 2, headline: 3 }) }).id;
          w.refs.ad3 = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Story - vertical", img: "img_story", text: 1, headline: 2 }) }).id;
        },
      },
      approveSetupAds(),
      { advanceDays: 19 },
      { cmd: "meta.adset.update", payload: { adSetId: "$adSet", changes: { budget: { type: "DAILY", amount: 600 } } }, note: "Budget doubled" },
      { advanceDays: 1 },
      { run: (w) => void w.cmd("meta.adset.update", { adSetId: w.ref("adSet"), changes: { audience: { advantageAudience: false, ageMin: 55, ageMax: 65, detailedTargeting: [metaInterests(["Golf", "Luxury goods"])] } } }), note: "Audience narrowed" },
      { advanceDays: 1 },
      {
        note: "Best ad paused, new creative added",
        run(w) {
          w.refs.adNew = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "NEW - promo banner", img: "img_banner", text: "New season, new gear. Check out what's new at Northloop.", headline: "New Arrivals" }) }).id;
          w.cmd("meta.entities.setStatus", { level: "ad", ids: [w.ref("adBest")], status: "PAUSED" });
        },
      },
      approveSetupAds(),
    ],
  },
  timeLimitDays: 10,
  goals: [
    { id: "cpa", label: "Cost per purchase, last 5 days", metric: { metric: "cpa", scope: { platform: "meta", conversion: "purchases" }, window: { kind: "last", days: 5 } }, op: "<=", target: 90, format: "money", partialFrom: 140, minConversions: 15, baseline: { improve: 0.2, floor: 140 } },
    { id: "purchases", label: "Purchases, last 5 days", metric: { metric: "conversions", scope: { platform: "meta", conversion: "purchases" }, window: { kind: "last", days: 5 } }, op: ">=", target: 30, format: "int", partialFrom: 10, unit: "purchases", baseline: { improve: 0.2, floor: 10 } },
  ],
  rules: rules([{ pattern: "google.*", reason: "This engagement is Meta only." }]),
  rubric: [
    { id: "cpa", category: "outcome", label: "Cost per purchase back under $90", weight: 3, check: { type: "goal", goalId: "cpa" }, pass: "Stable and efficient again.", fail: "Costs are still elevated: the ad set never got a quiet week to re-learn." },
    { id: "volume", category: "outcome", label: "Kept sales volume", weight: 2, check: { type: "goal", goalId: "purchases" }, pass: "Sales kept flowing.", fail: "Volume dropped a lot." },
    { id: "resets", category: "process", label: "At most one corrective significant edit", weight: 3, check: { type: "learningResets", max: 1, zeroAt: 5 }, pass: "One targeted fix (or none), then patience.", fail: "More edits meant more resets: the same mistake that caused the spike." },
    { id: "budget", category: "process", label: "No budget swings over 20%", weight: 2, check: { type: "budgetJumps", platform: "meta", maxPct: 20, max: 0, zeroAt: 3 }, pass: "No shock budget changes.", fail: "Cutting or raising the budget by more than ~20% is itself a significant edit." },
    { id: "paused", category: "process", label: "Kept the campaign running", weight: 1, check: { type: "pausedEverything", platform: "meta", maxHours: 0 }, pass: "Delivery never stopped.", fail: "The brief said not to turn it off." },
  ],
  hints: [
    { title: "What changed?", body: "Open Activity history (or the ad set's history). Three significant edits in three days: budget doubled, audience narrowed, the best ad paused. Each one restarted learning." },
    { title: "Fix the worst edit, once", body: "The audience edit (ages 55-65, Golf and Luxury goods interests) hurts most: it's far from Northloop's buyers. Restoring Advantage+ audience in one edit is reasonable. The budget can stay; cutting it 50% would be another reset.", cost: 4 },
    { title: "Then hands off", body: "After at most one fix, don't touch budget, audience or creative for the rest of the scenario. Learning needs a stable week.", cost: 5 },
  ],
  debrief: {
    diagnosis: "Nothing was wrong with the market. Three significant edits in three days put the ad set back into learning each time, and the narrower audience and weaker creative made each restart more expensive.",
    steps: [
      "Use Activity history to see the edits and their timing.",
      "Make at most one corrective edit: restore the broad audience (Advantage+ audience), or turn the original best ad back on.",
      "Don't swing the budget back by 50%; if you must change it, do it in steps of 20% or less.",
      "Leave the ad set alone and let it exit learning; judge on a 5-7 day window.",
    ],
    pitfalls: [
      "Reverting everything at once, then 'tuning' daily: each change is another reset.",
      "Halving the budget to 'save money': a large budget change also resets learning.",
      "Turning the campaign off: you lose sales and the ad set's history.",
    ],
    realWorld: "Meta warns that significant edits (budget, bid, targeting, creative, optimization event, pausing 7+ days) send ad sets back into learning, where performance is less stable and usually costlier. Practitioners batch changes and wait between them.",
    sources: [SOURCES.metaSignificantEdits, SOURCES.metaLearning],
  },
};
