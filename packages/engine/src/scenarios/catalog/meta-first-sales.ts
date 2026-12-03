// OWNER: scenarios team.
import { metaAccount } from "../kit.ts";
import type { ScenarioDef } from "../types.ts";
import { metaAdvantageCheck, metaConsolidationCheck, metaCreativeVarietyCheck, metaObjectiveCheck, rules, SOURCES } from "./common.ts";

export const metaFirstSales: ScenarioDef = {
  id: "meta-first-sales-campaign",
  version: 2,
  title: "Launch your first Meta Sales campaign",
  platforms: ["meta"],
  difficulty: "beginner",
  estMinutes: 20,
  skills: ["Campaign structure", "Objectives", "Conversion events", "Advantage+ audience", "Learning phase"],
  brandTemplateId: "northloop",
  brief: {
    summary: "Northloop has never run Meta ads. Set up a Sales campaign that drives profitable purchases in two weeks.",
    role: "You're Northloop's first paid social hire. The founder set up the ad account and the Meta pixel, then handed you the keys.",
    context:
      "Northloop sells recycled-fabric rain shells, puffers and organic basics online (average order about $110, roughly 60% gross margin). The pixel and Conversions API already send PageView, ViewContent, AddToCart, InitiateCheckout and Purchase events to the dataset. The account has no campaigns yet.",
    problem: "\"We have $3,000 for a two-week test. I need to know whether Meta can bring in customers at a cost we can live with. Please don't overthink it, just set it up the way the pros do.\"",
    constraints: ["Total paper money in the account: $3,000. The founder won't add more.", "Two sim weeks (14 days) from today.", "Only the Meta ad account; Google isn't part of this test."],
    facts: [
      { label: "Average order value", value: "≈ $110" },
      { label: "Break-even cost per purchase", value: "≈ $65" },
      { label: "Dataset events", value: "PageView, ViewContent, AddToCart, InitiateCheckout, Purchase" },
    ],
    startHere: { label: "Open Ads Manager", href: "/meta/adsmanager/manage/campaigns" },
  },
  setup: {
    seed: 4101,
    startAt: "2027-03-01T09:00:00.000Z",
    historyDays: 2,
    steps: [metaAccount({ name: "Northloop Ads", funds: 3000 })],
  },
  timeLimitDays: 14,
  goals: [
    { id: "purchases", label: "Website purchases", description: "Purchases attributed to your campaigns (each ad set's attribution setting).", metric: { metric: "conversions", scope: { platform: "meta", campaigns: ["*new"], conversion: "purchases" } }, op: ">=", target: 30, format: "int", partialFrom: 5 },
    { id: "cpa", label: "Cost per purchase", metric: { metric: "cpa", scope: { platform: "meta", campaigns: ["*new"], conversion: "purchases" } }, op: "<=", target: 65, format: "money", partialFrom: 110, minConversions: 5 },
  ],
  rules: rules([{ pattern: "google.*", reason: "This test is Meta only." }]),
  rubric: [
    { id: "purchases", category: "outcome", label: "Drove at least 30 purchases", weight: 3, check: { type: "goal", goalId: "purchases" }, pass: "Enough volume to judge the channel.", fail: "Too few purchases to learn anything. Usually the budget was spread too thin, or the campaign optimized for something other than purchases." },
    { id: "cpa", category: "outcome", label: "Cost per purchase at or under $65", weight: 3, check: { type: "goal", goalId: "cpa" }, pass: "Profitable at the break-even CPA.", fail: "Purchases cost more than they're worth. Check the objective, the conversion event and how often you reset learning." },
    { id: "objective", category: "process", label: "Sales objective optimizing for Purchase", weight: 2, required: true, check: metaObjectiveCheck("OUTCOME_SALES", "Purchase", ["OFFSITE_CONVERSIONS", "VALUE"]), pass: "Right objective and event: Meta finds people likely to buy.", fail: "Meta delivers what you ask for. Traffic or engagement objectives find clickers, not buyers. Use Sales with the Purchase event." },
    { id: "structure", category: "process", label: "Simple structure (1-2 ad sets)", weight: 1.5, check: metaConsolidationCheck(2), pass: "Consolidated: each ad set gets enough events to learn.", fail: "Splitting $3,000 across many ad sets starves each of them of the ~50 weekly events needed to exit learning." },
    { id: "advantage", category: "process", label: "Advantage+ audience and placements", weight: 1, check: metaAdvantageCheck(), pass: "Broad delivery gives the algorithm room to find buyers cheaply.", fail: "Narrow audiences and manual placements raise CPMs on small budgets." },
    { id: "creative", category: "process", label: "At least 3 creatives live", weight: 1, check: metaCreativeVarietyCheck(3, true), pass: "Several creatives let delivery find what works.", fail: "One creative gives Meta nothing to choose from. Add 3-5 images or use a flexible ad." },
    { id: "resets", category: "process", label: "Let the learning phase run", weight: 1.5, check: { type: "learningResets", max: 1, zeroAt: 4 }, pass: "You let the ad set learn instead of tinkering.", fail: "Every significant edit (budget over ~20%, targeting, creative, optimization event) restarts learning and its higher costs." },
    { id: "rules", category: "process", label: "Stayed within the brief", weight: 0.5, check: { type: "forbiddenAttempts", max: 0 }, pass: "Stayed in scope.", fail: "Some actions were outside this test's scope." },
  ],
  hints: [
    { title: "Pick the objective that matches the goal", body: "In Ads Manager click + Create and choose Sales. In the ad set, keep Website as the conversion location and choose the Purchase event from the dataset as the conversion event." },
    { title: "Fewer ad sets learn faster", body: "Meta needs about 50 optimization events in 7 days per ad set to leave the learning phase. With ~$200/day, one ad set with Advantage+ audience beats five small ones." },
    { title: "Give delivery options, then leave it alone", body: "Add 3-5 creatives (or one flexible ad with several images), publish, and don't edit budget, audience or creative for at least 3-4 days. Big edits restart learning.", cost: 5 },
  ],
  debrief: {
    diagnosis: "A first test on Meta is about giving the delivery system a clear goal (purchases), enough budget per ad set and enough room (broad audience, Advantage+ placements, several creatives), then waiting.",
    steps: [
      "Create a Sales campaign; keep the Advantage+ campaign setup (or at least Advantage+ campaign budget).",
      "One ad set: Website conversion location, Purchase event, Advantage+ audience in the US, Advantage+ placements, about $200/day so the $3,000 lasts 14 days.",
      "Three to five creatives (different images or a flexible ad) with the brand's best copy.",
      "Publish and leave it alone for 3-4 days; judge on cost per purchase over 7+ days, not daily swings.",
      "If you must scale, raise the budget by 20% or less at a time.",
    ],
    pitfalls: [
      "Traffic or Engagement objectives: cheap clicks, few buyers.",
      "Five interest-stacked ad sets at $40/day: all stuck in Learning limited.",
      "Daily budget or targeting edits: each one resets learning and costs more.",
      "Spending the whole $3,000 in a few days with a huge budget: no time to learn.",
    ],
    realWorld: "Meta's own guidance is to avoid unnecessary edits during learning and to consolidate ad sets so each gets about 50 optimization events per week. In 2026 the Advantage+ campaign setup is the default for Sales because broad, automated delivery usually wins on small accounts.",
    sources: [SOURCES.metaLearning, SOURCES.metaSignificantEdits, SOURCES.metaAdvantagePlus],
  },
};
