// OWNER: scenarios team.
import { approveSetupAds, metaAccount, metaAdBody } from "../kit.ts";
import type { ScenarioDef } from "../types.ts";
import { rules, SOURCES } from "./common.ts";

export const metaScaling: ScenarioDef = {
  id: "meta-scaling-without-reset",
  version: 3,
  title: "Scale the budget without breaking learning",
  platforms: ["meta"],
  difficulty: "intermediate",
  estMinutes: 20,
  skills: ["Scaling", "Budget changes", "Learning phase", "Budget scheduling"],
  brandTemplateId: "brindlebowl",
  brief: {
    summary: "The campaign is profitable at $150/day. The founder wants $400+/day within two weeks without the CPA falling apart.",
    role: "You're Brindlebowl's performance marketer.",
    context:
      "Brindlebowl's prospecting ad set has run for three weeks at $150/day at about $40-45 per purchase, under the $55 target, though it still shows Learning limited. At ~3-4 purchases a day, any single week can swing between roughly $35 and $55. Investors want growth, and the founder wants to triple spend.",
    problem: "\"We're leaving money on the table. Get us to $400 a day or more by the end of next week, and keep CPA under $55.\"",
    constraints: ["14 sim days.", "Average daily spend over your last 3 days must reach $400.", "No new money beyond the account balance."],
    facts: [
      { label: "Current budget", value: "$150/day, single ad set (Learning limited: low budget)" },
      { label: "Target cost per purchase", value: "≤ $55" },
      { label: "Cost of scale", value: "Bigger budgets reach less responsive people: expect cost per purchase to rise ~15% each time spend doubles, more right after a learning reset" },
    ],
    startHere: { label: "Open the Ad sets tab", href: "/meta/adsmanager/manage/adsets" },
  },
  setup: {
    seed: 4808,
    startAt: "2027-05-03T09:00:00.000Z",
    historyDays: 21,
    // The lesson is scaling without resets: keep random competitor events from confounding the no-edit baseline.
    quietMarket: true,
    steps: [
      metaAccount({ name: "Brindlebowl Ads", funds: 30000 }),
      { cmd: "meta.campaign.create", payload: { accountId: "$meta", name: "Prospecting - Broad", objective: "OUTCOME_SALES", advantagePlusSetup: false, advantageCampaignBudget: false }, save: { campaign: "id" } },
      { cmd: "meta.adset.create", payload: { campaignId: "$campaign", name: "US - Advantage+ audience", budget: { type: "DAILY", amount: 150 }, conversionEvent: { datasetId: "$metaDataset", eventName: "Purchase" } }, save: { adSet: "id" } },
      {
        run(w) {
          w.cmd("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Fresh food - hero", img: "img_hero", text: 0, headline: 1 }) });
          w.cmd("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Picky beagle review", img: "img_lifestyle", text: 2, headline: 2 }) });
          w.cmd("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "50% off first box", img: "img_promo", text: 1, headline: 0 }) });
        },
      },
      approveSetupAds(),
    ],
  },
  timeLimitDays: 14,
  outcomeWeight: 0.45,
  goals: [
    { id: "spend", label: "Average daily spend, last 3 days", metric: { metric: "avg_daily_spend", scope: { platform: "meta" }, window: { kind: "last", days: 3 } }, op: ">=", target: 400, format: "money", partialFrom: 150 },
    { id: "cpa", label: "Cost per purchase (scenario)", metric: { metric: "cpa", scope: { platform: "meta", conversion: "purchases" } }, op: "<=", target: 55, format: "money", partialFrom: 80, minConversions: 20, unit: "purchases" },
  ],
  rules: rules([{ pattern: "google.*", reason: "This engagement is Meta only." }]),
  rubric: [
    { id: "spend", category: "outcome", label: "Reached $400/day", weight: 3, check: { type: "goal", goalId: "spend" }, pass: "Scaled to the target spend.", fail: "Spend didn't reach $400/day by the end." },
    { id: "cpa", category: "outcome", label: "CPA stayed ≤ $55", weight: 3, check: { type: "goal", goalId: "cpa" }, pass: "Efficiency held while scaling.", fail: "Scaling broke efficiency: usually from resetting learning or jumping too fast." },
    { id: "jumps", category: "process", label: "No single budget jump over 20%", weight: 2.5, check: { type: "budgetJumps", platform: "meta", maxPct: 20, max: 0, direction: "up", zeroAt: 3 }, creditIf: { check: "spend", min: 0.1 }, pass: "Gradual steps (20% or less) kept the ad set out of learning.", fail: "Big jumps are significant edits: the ad set re-enters learning at a higher cost." },
    { id: "resets", category: "process", label: "Learning reset at most once", weight: 1.5, check: { type: "learningResets", max: 1, zeroAt: 4 }, creditIf: { check: "spend", min: 0.1 }, pass: "The proven ad set kept its learning.", fail: "Repeated resets erased the ad set's learning." },
  ],
  hints: [
    { title: "How big is too big?", body: "Changing a budget by more than roughly 20% is treated as a significant edit and restarts learning. Going from $150 to $450 in one step is a 200% jump." },
    { title: "Compound small steps", body: "+20% every two days: 150 → 180 → 216 → 259 → 310 → 372 → 446 (round down so no step is over 20%). That reaches $400+ inside the time limit." },
    { title: "Other scaling tools", body: "You can also duplicate the winning ad set at a higher budget (the original keeps learning) or use Schedule budget increases. Avoid editing audience or creative while scaling.", cost: 4 },
  ],
  debrief: {
    diagnosis: "Scaling isn't just a bigger number. A large budget jump counts as a significant edit, so the proven ad set goes back to learning with higher, more volatile costs, and bigger budgets reach pricier inventory.",
    steps: [
      "Raise the budget by 15-20% at a time, every 2-3 days, while watching 3-day CPA.",
      "If CPA holds, keep stepping; if it climbs, pause the steps for a few days.",
      "Optionally duplicate the winner into a second ad set at a higher budget so the original keeps its learning.",
      "Don't change audience or creative while scaling.",
    ],
    pitfalls: [
      "Tripling the budget overnight: learning reset and a CPA spike.",
      "Scaling and changing creative at the same time: you can't tell what caused what.",
      "Stopping at the first noisy day: judge on 3+ days.",
    ],
    realWorld: "Meta doesn't publish an exact threshold, but practitioners treat budget changes over ~20% as significant edits. Meta's own help lists large budget changes among the edits that can send an ad set back into learning.",
    sources: [SOURCES.metaSignificantEdits, SOURCES.metaBudget, SOURCES.metaLearning],
  },
};
