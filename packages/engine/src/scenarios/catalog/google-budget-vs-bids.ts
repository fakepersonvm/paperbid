// OWNER: google-delivery (scenario numbers calibrated against the Google delivery model; see
// scenarios/catalog/google-scenarios.test.ts, which runs good and bad playthroughs on several seeds).
import { approveSetupAds, googleAccount } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";
import { rules, SOURCES } from "./common.ts";

const RSA = (url: string, extra: string[]) => ({
  type: "RESPONSIVE_SEARCH_AD",
  finalUrls: [url],
  headlines: ["Waterproof. Recycled. Yours.", "Free Returns on Every Order", "Rated 4.8 by 6,000+ Hikers", "Recycled Rain Jackets", "Shop Northloop Outerwear", ...extra],
  descriptions: ["Recycled-fabric rain shells and puffers. Free shipping over $75 and free returns.", "Organic cotton basics and weatherproof outerwear from Portland, Oregon."],
});

/** Total daily budget across enabled campaigns. */
const totalBudget = (cap: number): CheckSpec => ({
  type: "custom",
  evaluate(c) {
    let total = 0;
    const seen = new Set<string>();
    for (const camp of Object.values(c.state.google.campaigns)) {
      if (camp.status !== "ENABLED" || camp.isDraft || !c.state.accounts[camp.customerId] || seen.has(camp.budgetId)) continue;
      seen.add(camp.budgetId);
      const b = c.state.google.budgets[camp.budgetId];
      if (b?.period === "DAILY") total += b.amount ?? 0;
    }
    const score = total <= cap + 0.01 ? 1 : Math.max(0, 1 - (total - cap) / (cap * 0.5));
    return { score, value: total, detail: `Total daily budget: $${total.toFixed(2)} (cap $${cap.toFixed(2)})` };
  },
});

export const googleBudgetVsBids: ScenarioDef = {
  id: "google-limited-by-budget-vs-bids",
  version: 3,
  title: "Limited by budget, or by Ad Rank?",
  platforms: ["google"],
  difficulty: "intermediate",
  estMinutes: 25,
  skills: ["Impression share", "Limited by budget", "Lost IS (budget) vs (rank)", "Budget allocation"],
  brandTemplateId: "northloop",
  brief: {
    summary: "One campaign is starved by its budget, the other soaks up the money on generic clicks. Move the money to where the buyers are.",
    role: "You're the Google Ads lead at Northloop.",
    context:
      "Two Search campaigns share a fixed $200/day. \"Rain jackets (exact)\" targets high-intent searches but shows 'Limited by budget' and loses most of its impression share to budget at $30/day. \"Outerwear (broad)\" spends $170/day on Maximize clicks for generic searches like \"jackets\" and \"coats\".",
    problem: "\"I can't add budget. Get more sales out of the same $200 a day.\"",
    constraints: ["Total daily budget stays at or under $200.", "14 sim days.", "No new money."],
    facts: [
      { label: "Target cost per conversion", value: "≤ $38" },
      { label: "Where the money goes", value: "Generic one-word searches (\"jackets\", \"coats\") are cheap clicks from browsers, not buyers" },
      { label: "Columns to add", value: "Search impr. share, Search lost IS (budget), Search lost IS (rank)" },
    ],
    startHere: { label: "Open Campaigns", href: "/google/aw/campaigns" },
  },
  setup: {
    seed: 5404,
    startAt: "2027-03-22T09:00:00.000Z",
    historyDays: 21,
    steps: [
      googleAccount({ name: "Northloop", funds: 20000, conversions: [{ key: "purchase", name: "Purchase", category: "PURCHASE", value: 110 }] }),
      {
        cmd: "google.campaign.create",
        payload: {
          customerId: "$google",
          type: "SEARCH",
          objective: "SALES",
          name: "Search - Rain jackets (exact)",
          budget: { amount: 30 },
          bidding: { type: "MAXIMIZE_CONVERSIONS" },
          locations: [{ geoTargetConstantId: 2840 }],
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
          // Built before AI Max existed: the exact campaign really is exact (AI Max is opt-in for existing campaigns).
          search: { aiMax: { enabled: false } },
          adGroups: [{ name: "Rain jackets", keywordText: "[womens rain jacket]\n[packable rain jacket]\n[lightweight rain jacket]\n[hiking rain jacket]\n[rain shell]\n[recycled rain jacket]", ads: [RSA("https://northloopwear.com/rain", ["Rain Jackets Built to Last", "Packable Rain Shells"])] }],
        },
        save: { campaignExact: "id", budgetExact: "budgetId" },
      },
      {
        cmd: "google.campaign.create",
        payload: {
          customerId: "$google",
          type: "SEARCH",
          objective: "SALES",
          name: "Search - Outerwear (broad)",
          budget: { amount: 170 },
          bidding: { type: "MAXIMIZE_CLICKS" },
          locations: [{ geoTargetConstantId: 2840 }],
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: false },
          search: { aiMax: { enabled: false } },
          adGroups: [{ name: "Outerwear", keywordText: "jackets\ncoats\nouterwear\nwinter coat\nfleece", ads: [RSA("https://northloopwear.com", ["Shop Jackets and Coats", "Warm Winter Outerwear"])] }],
        },
        save: { campaignBroad: "id", budgetBroad: "budgetId" },
      },
      approveSetupAds(),
    ],
  },
  timeLimitDays: 14,
  // Final-week sales swing with the exact campaign's conversion rate at full budget (on some seeds it converts worse
  // once it buys every exact search), so the diagnosis and the reallocation carry more of the grade.
  outcomeWeight: 0.4,
  goals: [
    { id: "conversions", label: "Conversions, last 7 days", metric: { metric: "conversions", scope: { platform: "google" }, window: { kind: "last", days: 7 } }, op: ">=", target: 32, format: "decimal", partialFrom: 15, baseline: { improve: 0.2, floor: 20 } },
    { id: "cpa", label: "Cost / conv., last 7 days", metric: { metric: "cpa", scope: { platform: "google" }, window: { kind: "last", days: 7 } }, op: "<=", target: 38, format: "money", partialFrom: 70, minConversions: 5, baseline: { improve: 0.15, floor: 55 } },
    { id: "lostBudget", label: "Rain jackets: Search lost IS (budget)", metric: { metric: "search_lost_is_budget", scope: { platform: "google", campaigns: ["campaignExact"] }, window: { kind: "last", days: 7 } }, op: "<=", target: 0.3, format: "percent", partialFrom: 0.55 },
  ],
  rules: rules([{ pattern: "meta.*", reason: "This project is Google Ads only." }]),
  rubric: [
    { id: "conversions", category: "outcome", label: "32+ conversions in the final week", weight: 2.5, check: { type: "goal", goalId: "conversions" }, pass: "More sales from the same budget.", fail: "Sales didn't grow: the efficient campaign is probably still starved." },
    { id: "cpa", category: "outcome", label: "Cost / conv. ≤ $38", weight: 2.5, check: { type: "goal", goalId: "cpa" }, pass: "Blended efficiency improved.", fail: "Blended cost per conversion is still high." },
    { id: "lostBudget", category: "outcome", label: "Rain jackets lose ≤30% IS to budget", weight: 2, check: { type: "goal", goalId: "lostBudget" }, pass: "The efficient campaign now shows for nearly every eligible search.", fail: "Lost IS (budget) is still high on the campaign that converts best." },
    { id: "cap", category: "process", label: "Total budget stayed ≤ $200/day", weight: 3, check: totalBudget(200), creditIf: { check: "lostBudget" }, pass: "Reallocated instead of adding money.", fail: "The brief capped total budget at $200/day." },
    { id: "kept", category: "process", label: "Kept campaigns serving", weight: 1, check: { type: "pausedEverything", platform: "google", maxHours: 0 }, creditIf: { check: "lostBudget" }, pass: "No downtime.", fail: "Everything was off for a while." },
  ],
  hints: [
    { title: "Which limit is it?", body: "Add Search impr. share, Search lost IS (budget) and Search lost IS (rank). Lost to budget means you run out of money; lost to rank means your Ad Rank (bid × quality) is too low. Raising bids doesn't fix a budget limit." },
    { title: "Move money, don't add it", body: "The exact-match campaign converts at a much lower cost but loses most of its impressions to budget. Shift budget from the broad campaign to it, keeping the total at $200/day." },
    { title: "Fix the broad campaign too", body: "Maximize clicks on broad keywords with search partners buys cheap, low-intent clicks. Lower its budget sharply and consider phrase match or turning search partners off.", cost: 4 },
  ],
  debrief: {
    diagnosis: "The efficient campaign was limited by budget (lost IS to budget), not by Ad Rank. The broad campaign absorbed most of the money on low-intent clicks.",
    steps: [
      "Add impression share columns and compare Search lost IS (budget) vs (rank).",
      "Move budget from Outerwear (broad) to Rain jackets (exact): for example $120 / $80, keeping the total at $200.",
      "Check the 'Limited by budget' status clears and the recommended budget is met.",
      "Tighten the broad campaign (phrase match, no search partners) or keep it small.",
    ],
    pitfalls: [
      "Raising bids on a budget-limited campaign: you just run out of budget earlier in the day.",
      "Adding budget beyond the cap.",
      "Pausing the broad campaign entirely without checking whether some of its terms convert.",
    ],
    realWorld: "Google Ads shows 'Limited by budget' when a campaign regularly can't spend enough to show for all eligible searches, and splits lost impression share into budget and rank. Reallocating budget across campaigns is the standard first fix.",
    sources: [SOURCES.googleLimitedByBudget, SOURCES.googleImpressionShare],
  },
};
