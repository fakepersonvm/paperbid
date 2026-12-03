// OWNER: google-delivery (scenario numbers calibrated against the Google delivery model; see
// scenarios/catalog/google-scenarios.test.ts). BFCM CPCs run ~40-50% above normal, so ROAS sits near 2x; conversions
// from the last days are still arriving when the scenario ends (Google's conversion lag).
import { approveSetupAds, googleAccount } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";
import { rules, SOURCES } from "./common.ts";

const RSA = {
  type: "RESPONSIVE_SEARCH_AD",
  finalUrls: ["https://northloopwear.com/sale"],
  headlines: ["20% Off Outerwear", "Waterproof. Recycled. Yours.", "Free Returns on Every Order", "Recycled Rain Jackets", "Puffers Rated to 20F", "Shop Northloop Outerwear", "Black Friday Jacket Sale", "Cyber Monday Outerwear Deals"],
  descriptions: ["Cyber Week: 20% off jackets and fleece. Made to last, built from recycled materials.", "Recycled-fabric rain shells and puffers. Free shipping over $75 and free returns."],
};

const BFCM_FROM = "2026-11-26";
const BFCM_TO = "2026-12-01";

/** Share of the scenario's spend that landed on Thanksgiving through the Tuesday after Cyber Monday. */
const peakShare: CheckSpec = {
  type: "custom",
  evaluate(c) {
    let total = 0;
    let peak = 0;
    for (const r of c.state.stats) {
      if (r.platform !== "google" || (r.keys?.grain ?? "base") !== "base" || r.segment || r.date < c.run.startedAt.slice(0, 10)) continue;
      const v = r.metrics.spend ?? 0;
      total += v;
      if (r.date >= BFCM_FROM && r.date <= BFCM_TO) peak += v;
    }
    const share = total ? peak / total : 0;
    return { score: Math.min(1, share / 0.5), value: share, detail: `${Math.round(share * 100)}% of spend landed Nov 26 - Dec 1 (target 50%+)` };
  },
};

/** Still delivering on Cyber Monday (didn't run out of money early). */
const cyberMonday: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const spend = c.state.stats.filter((r) => r.platform === "google" && (r.keys?.grain ?? "base") === "base" && !r.segment && r.date === "2026-11-30").reduce((s, r) => s + (r.metrics.spend ?? 0), 0);
    return { score: spend >= 250 ? 1 : spend / 250, value: spend, detail: `$${spend.toFixed(2)} spent on Cyber Monday` };
  },
};

export const googleBfcm: ScenarioDef = {
  id: "google-bfcm-pacing",
  version: 1,
  title: "BFCM budget pacing",
  platforms: ["google"],
  difficulty: "advanced",
  estMinutes: 30,
  skills: ["Budget pacing", "Seasonality", "Average daily budgets", "Shared budgets", "Peak planning"],
  brandTemplateId: "northloop",
  brief: {
    summary: "Northloop has $9,000 for the last two weeks of November. Spend it where the demand is: Black Friday through Cyber Monday.",
    role: "You own Northloop's holiday Google Ads plan.",
    context:
      "It's Monday, November 16, 2026. The Search campaign runs at $150/day year-round. Black Friday is November 27 and Cyber Monday is November 30; outerwear searches and conversion rates spike that week (so do CPCs). The CFO approved $9,000 total for Nov 16 - Dec 1.",
    problem: "\"Don't leave money on the table during Cyber Week, and don't blow it all before Black Friday either.\"",
    constraints: ["$9,000 total: that's all the paper money in the account.", "Scenario ends Wednesday, December 2.", "Don't add funds."],
    facts: [
      { label: "BFCM 2026", value: "Thanksgiving Nov 26 · Black Friday Nov 27 · Cyber Monday Nov 30" },
      { label: "Average daily budget", value: "Google can spend up to 2x the daily budget on a given day" },
      { label: "Target ROAS", value: "≥ 1.6x (conversions keep arriving for days after a click)" },
    ],
    startHere: { label: "Open Campaigns", href: "/google/aw/campaigns" },
  },
  setup: {
    seed: 5707,
    startAt: "2026-11-16T09:00:00.000Z",
    historyDays: 21,
    steps: [
      googleAccount({ name: "Northloop", funds: 12000, conversions: [{ key: "purchase", name: "Purchase", category: "PURCHASE" }] }),
      {
        cmd: "google.campaign.create",
        payload: {
          customerId: "$google",
          type: "SEARCH",
          objective: "SALES",
          name: "Search - Outerwear",
          budget: { amount: 150 },
          bidding: { type: "MAXIMIZE_CONVERSION_VALUE" },
          locations: [{ geoTargetConstantId: 2840 }],
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
          negativeKeywords: [{ text: "used", matchType: "BROAD" }, { text: "free", matchType: "BROAD" }, { text: "jobs", matchType: "BROAD" }],
          adGroups: [
            { name: "Rain jackets", keywordText: '"rain jacket"\n"womens rain jacket"\n"waterproof jacket"\n"recycled rain jacket"', ads: [RSA] },
            { name: "Puffers", keywordText: '"puffer jacket"\n"down jacket"\n"womens puffer jacket"\n"recycled puffer"', ads: [{ ...RSA, finalUrls: ["https://northloopwear.com/puffers"] }] },
            { name: "Fleece & basics", keywordText: '"fleece pullover"\n"organic cotton hoodie"\n"sherpa fleece"', ads: [{ ...RSA, finalUrls: ["https://northloopwear.com/basics"] }] },
          ],
        },
        save: { campaign: "id", budget: "budgetId" },
      },
      approveSetupAds(),
      { advanceHours: 21 * 24 },
      {
        note: "The CFO's holiday allocation: exactly $9,000 left in the account",
        run(w) {
          const a = w.state.accounts[w.ref("google")]!;
          a.balance = 9000;
          a.status = "active";
        },
      },
    ],
  },
  timeLimitDays: 16,
  goals: [
    { id: "spend", label: "Holiday spend (of $9,000)", metric: { metric: "spend", scope: { platform: "google" } }, op: ">=", target: 7600, format: "money", partialFrom: 3000 },
    { id: "roas", label: "ROAS (conv. value / cost)", metric: { metric: "roas", scope: { platform: "google" } }, op: ">=", target: 1.6, format: "ratio", partialFrom: 0.9 },
  ],
  rules: rules([{ pattern: "meta.*", reason: "This plan is Google Ads only." }]),
  rubric: [
    { id: "spend", category: "outcome", label: "Used 85%+ of the $9,000", weight: 2.5, check: { type: "goal", goalId: "spend" }, pass: "The approved budget went to work.", fail: "Money left on the table during the biggest week of the year." },
    { id: "roas", category: "outcome", label: "ROAS ≥ 1.6x", weight: 2.5, check: { type: "goal", goalId: "roas" }, pass: "Profitable holiday spend.", fail: "Return on spend was too low: the money went out on weaker days." },
    { id: "peak", category: "process", label: "Concentrated spend on Thanksgiving - Cyber Monday", weight: 2.5, check: peakShare, pass: "Budget followed demand.", fail: "Flat spend wastes money on quiet days and starves the peak." },
    { id: "cyber", category: "process", label: "Still delivering on Cyber Monday", weight: 2, check: cyberMonday, pass: "You had money left for Cyber Monday.", fail: "Ran out of budget (or paused) on one of the best days of the year." },
  ],
  hints: [
    { title: "Do the math first", body: "$9,000 over 16 days is about $560/day on average. At $150/day you'd spend about $2,400. Plan to spend less early and much more Nov 26 - Dec 1." },
    { title: "Step budgets up before the peak", body: "Raise the daily budget the day before demand jumps (Wednesday Nov 25), not on Friday at noon. Google can spend up to 2x the daily budget on a high-demand day." },
    { title: "Watch your balance and the monthly limit", body: "Paper money is the hard stop: if the account hits $0 on Saturday, you miss Cyber Monday. Google also caps a calendar month at 30.4x the daily budget (after a mid-month change: spent so far + new budget x days left), so check Budget pacing before Cyber Monday.", cost: 4 },
  ],
  debrief: {
    diagnosis: "BFCM is a pacing problem. Demand and conversion rates peak Thanksgiving through Cyber Monday, so the budget should follow that curve, without running dry before Monday.",
    steps: [
      "Keep ~$150-250/day through Nov 24.",
      "Raise the daily budget on Nov 25 (e.g. to $1,000) so Thanksgiving through Cyber Monday can spend fully.",
      "Track spend vs. the remaining balance each day; ease off if you're ahead of plan.",
      "Drop back to normal on Dec 1-2.",
    ],
    pitfalls: [
      "Leaving $150/day all month: most of the budget unspent.",
      "Setting $560/day from day one: overspends on quiet days and leaves less for the peak.",
      "Huge budgets on Black Friday with no cap: account runs out before Cyber Monday.",
    ],
    realWorld: "Average daily budgets can overdeliver up to 2x on a single day, within a monthly limit of 30.4x the daily budget. Many advertisers schedule budget increases (or seasonality adjustments for Smart Bidding) for Black Friday-Cyber Monday.",
    sources: [SOURCES.googleBudgets, SOURCES.googleSeasonality],
  },
};
