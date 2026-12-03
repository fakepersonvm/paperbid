// OWNER: scenarios team.
import { approveSetupAds, metaAccount, metaAdBody, metaInterests } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";
import { learnerMetaCampaigns, rules, SOURCES } from "./common.ts";

/** The learner ran an Advantage+ Sales campaign (all three levers on). */
const advantageLaunched: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const camps = learnerMetaCampaigns(c).filter((x) => x.objective === "OUTCOME_SALES");
    const plus = camps.find((x) => x.advantageState.state === "ADVANTAGE_PLUS_SALES");
    if (plus) return { score: 1, detail: `"${plus.name}" is an Advantage+ sales campaign` };
    const partial = camps.find((x) => x.advantageState.budget === "ENABLED" || x.advantageState.audience === "ENABLED");
    return partial ? { score: 0.5, detail: `"${partial.name}" uses some Advantage+ levers, not all three` } : { score: 0, detail: "No Advantage+ sales campaign launched" };
  },
};

/** A fair comparison: an A/B test, or both setups running side by side for 7+ days. */
const fairTest: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const tests = c.commands().filter((l) => l.type === "meta.experiment.create");
    if (tests.length) return { score: 1, detail: "Used an A/B test with a split audience" };
    const plus = learnerMetaCampaigns(c).find((x) => x.advantageState.budget === "ENABLED" || x.advantageState.audience === "ENABLED");
    const manualIds = c.run.tracking.activeAtStart.meta;
    if (!plus?.delivery.firstDeliveredAt) return { score: 0, detail: "No comparison ran" };
    const manualOn = manualIds.some((id) => c.state.meta.campaigns[id]?.status === "ACTIVE");
    const days = (Date.parse(c.run.endedAt ?? c.state.now) - Date.parse(plus.delivery.firstDeliveredAt)) / 86_400_000;
    const overlap = manualOn || (c.run.tracking.allPausedHours.meta === 0 && days >= 7);
    return days >= 7 && overlap ? { score: 0.75, detail: `Side-by-side for ${Math.floor(days)} days (no holdout split, so results overlap)` } : { score: 0.3, detail: `Compared for only ${Math.max(0, Math.floor(days))} days` };
  },
};

type CustomContext = Parameters<Extract<CheckSpec, { type: "custom" }>["evaluate"]>[0];

/**
 * Which setup won: the learner's A/B test winner when the test found one; otherwise whichever setup had the lower
 * cost per purchase while both ran (with no clear winner either is a fair call, so the cheaper one counts).
 */
function comparisonWinner(c: CustomContext, plusIds: string[], manualIds: string[]): { side: "plus" | "manual"; why: string } {
  const tests = Object.values(c.state.meta.experiments)
    .filter((e) => e.createdAt >= c.run.startedAt && e.results?.winnerCellId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  for (const e of tests) {
    const cell = e.cells.find((x) => x.id === e.results!.winnerCellId);
    if (!cell) continue;
    if (cell.campaignIds.some((id) => plusIds.includes(id))) return { side: "plus", why: `the A/B test picked "${cell.name}"` };
    if (cell.campaignIds.some((id) => manualIds.includes(id))) return { side: "manual", why: `the A/B test picked "${cell.name}"` };
  }
  const cpa = (ids: string[]) => (ids.length ? c.metric({ metric: "cpa", scope: { platform: "meta", campaigns: ids, conversion: "purchases" } }) : null);
  const p = cpa(plusIds);
  const m = cpa(manualIds);
  if (p !== null && m !== null && m < p) return { side: "manual", why: `the manual campaign had the lower cost per purchase ($${m.toFixed(2)} vs $${p.toFixed(2)})` };
  return { side: "plus", why: p !== null && m !== null ? `Advantage+ had the lower cost per purchase ($${p.toFixed(2)} vs $${m.toFixed(2)})` : "no comparison ran, so Advantage+ is the default" };
}

/** Campaigns a test cell covers: its campaigns plus the campaigns of its ad sets. */
function cellCampaigns(c: CustomContext, cell: { campaignIds: string[]; adSetIds: string[] }): string[] {
  return [...cell.campaignIds, ...cell.adSetIds.map((id) => c.state.meta.adSets[id]?.campaignId).filter((id): id is string => !!id)];
}

/**
 * The learner's Advantage+ vs manual comparisons: A/B tests (CAMPAIGN_COMPARISON) started during the run with one cell
 * on the manual campaign and another on an Advantage+ campaign. Other tests (a creative test, say) say nothing about
 * which setup won.
 */
export function setupComparisons(c: CustomContext, plusIds: string[], manualIds: string[]) {
  return Object.values(c.state.meta.experiments).filter((e) => {
    if (e.createdAt < c.run.startedAt || e.type !== "AB_TEST" || e.variable !== "CAMPAIGN_COMPARISON") return false;
    const cells = e.cells.map((cell) => cellCampaigns(c, cell));
    const manualCell = cells.findIndex((ids) => ids.some((id) => manualIds.includes(id)));
    return manualCell >= 0 && cells.some((ids, i) => i !== manualCell && ids.some((id) => plusIds.includes(id)));
  });
}

/** The learner's Advantage+ vs manual A/B test finished without a winner (Meta: no significant difference). */
function inconclusiveTest(c: CustomContext, plusIds: string[], manualIds: string[]): boolean {
  const mine = setupComparisons(c, plusIds, manualIds).filter((e) => e.results);
  return mine.length > 0 && mine.every((e) => !e.results!.winnerCellId) && mine.some((e) => e.endTime <= (c.run.endedAt ?? c.state.now));
}

/** At the end, most of the budget sits on the better setup: the test's winner, whichever it was. When the learner's
 * test ended too close to call, either setup is a fair call, so the budget counts wherever it went. */
export const decided: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const plusIds = learnerMetaCampaigns(c).filter((x) => x.advantageState.budget === "ENABLED" || x.advantageState.audience === "ENABLED").map((x) => x.id);
    const manualIds = c.run.tracking.activeAtStart.meta;
    const manual = c.metric({ metric: "spend", scope: { platform: "meta", campaigns: manualIds }, window: { kind: "last", days: 3 } }) ?? 0;
    const plus = plusIds.length ? (c.metric({ metric: "spend", scope: { platform: "meta", campaigns: plusIds }, window: { kind: "last", days: 3 } }) ?? 0) : 0;
    if (inconclusiveTest(c, plusIds, manualIds) && manual + plus > 0) {
      const share = Math.max(manual, plus) / (manual + plus);
      return { score: Math.min(1, share / 0.7), value: share, detail: `${Math.round(share * 100)}% of the last 3 days' spend on ${plus >= manual ? "Advantage+" : "the manual campaign"} (the A/B test was too close to call, so either setup is a fair call)` };
    }
    const win = comparisonWinner(c, plusIds, manualIds);
    const share = manual + plus > 0 ? (win.side === "plus" ? plus : manual) / (manual + plus) : 0;
    return { score: Math.min(1, share / 0.7), value: share, detail: `${Math.round(share * 100)}% of the last 3 days' spend on ${win.side === "plus" ? "Advantage+" : "the manual campaign"} (${win.why})` };
  },
};

export const metaAdvantageVsManual: ScenarioDef = {
  id: "meta-advantage-plus-vs-manual",
  version: 4,
  title: "Advantage+ vs. a manual setup",
  platforms: ["meta"],
  difficulty: "advanced",
  estMinutes: 35,
  skills: ["Advantage+ campaigns", "A/B testing", "Interest targeting", "Original audience options", "Budget reallocation"],
  brandTemplateId: "northloop",
  brief: {
    summary: "A hand-built campaign with interest stacks and Advantage+ campaign budget off. Prove (or disprove) that Advantage+ does better, then act on it.",
    role: "You're the growth lead at Northloop, inheriting the account from a consultant who swears by manual control.",
    context:
      "The consultant's campaign has three interest-stacked ad sets (original audience options, Advantage+ audience off) with their own $100/day budgets. It has been running for three weeks. Cost per purchase is above target, and the CEO has heard Advantage+ is better. (Meta no longer lets Sales campaigns pick placements by hand, so the consultant's control is all in the audience and budget.)",
    problem: "\"Should we switch to Advantage+? I don't want opinions, I want a real test. Then put the money where it works.\"",
    constraints: ["Total budget stays around $300/day.", "21 sim days.", "No new money."],
    facts: [
      { label: "Target cost per purchase", value: "≤ $50" },
      { label: "Current setup", value: "3 interest ad sets × $100/day, original audience" },
    ],
    startHere: { label: "Open Experiments", href: "/meta/experiments" },
  },
  setup: {
    seed: 4707,
    startAt: "2027-04-19T09:00:00.000Z",
    historyDays: 21,
    steps: [
      metaAccount({ name: "Northloop Ads", funds: 20000 }),
      { cmd: "meta.campaign.create", payload: { accountId: "$meta", name: "Manual - Interests (consultant)", objective: "OUTCOME_SALES", advantagePlusSetup: false, advantageCampaignBudget: false }, save: { campaign: "id" } },
      {
        run(w) {
          const groups = [["Hiking", "Camping"], ["Clothing", "Online shopping"], ["Travel", "Beaches"]];
          const names = ["Outdoor + hiking", "Clothing + shopping", "Travel + beaches"];
          groups.forEach((g, i) => {
            const id = w.cmd<{ id: string }>("meta.adset.create", { campaignId: w.ref("campaign"), name: names[i]!, budget: { type: "DAILY", amount: 100 }, conversionEvent: { datasetId: w.ref("metaDataset"), eventName: "Purchase" }, audience: { advantageAudience: false, ageMin: 25, ageMax: 54, detailedTargeting: [metaInterests(g)] } }).id;
            w.refs[`adSet${i + 1}`] = id;
            w.cmd("meta.ad.create", { adSetId: id, ...metaAdBody(w, { name: `${names[i]} - hero`, img: "img_hero", text: i % 3, headline: i }) });
            w.cmd("meta.ad.create", { adSetId: id, ...metaAdBody(w, { name: `${names[i]} - lifestyle`, img: "img_lifestyle", text: (i + 1) % 3, headline: i + 1 }) });
          });
        },
      },
      approveSetupAds(),
    ],
  },
  timeLimitDays: 21,
  // The lesson is the decision (a fair test, then acting on it). What the account does in the 10 days after a test is
  // mostly the auction: on some seeds even the winner gets worse at full budget, and testing itself costs a little
  // versus doing nothing. So the process carries most of the grade, and an outcome 10%+ better than the do-nothing
  // world counts as met.
  outcomeWeight: 0.3,
  goals: [
    { id: "cpa", label: "Blended cost per purchase, last 10 days", metric: { metric: "cpa", scope: { platform: "meta", conversion: "purchases" }, window: { kind: "last", days: 10 } }, op: "<=", target: 50, format: "money", partialFrom: 75, minConversions: 15, baseline: { improve: 0.1, floor: 75 } },
    { id: "purchases", label: "Purchases, last 10 days", metric: { metric: "conversions", scope: { platform: "meta", conversion: "purchases" }, window: { kind: "last", days: 10 } }, op: ">=", target: 50, format: "int", partialFrom: 20, unit: "purchases" },
  ],
  rules: rules([{ pattern: "google.*", reason: "This engagement is Meta only." }]),
  rubric: [
    { id: "cpa", category: "outcome", label: "Blended CPA ≤ $50 over the last 10 days", weight: 3, check: { type: "goal", goalId: "cpa" }, pass: "The account is more efficient after your decision.", fail: "Costs didn't come down: either the test never concluded or the budget stayed on the worse setup." },
    { id: "purchases", category: "outcome", label: "Kept purchase volume", weight: 2, check: { type: "goal", goalId: "purchases" }, pass: "Volume held up.", fail: "Volume dropped." },
    { id: "launched", category: "process", label: "Launched an Advantage+ sales campaign", weight: 1.5, check: advantageLaunched, pass: "Advantage+ (budget, audience and placements) set up properly.", fail: "An Advantage+ sales campaign needs Advantage+ campaign budget, Advantage+ audience and Advantage+ placements." },
    { id: "test", category: "process", label: "Ran a fair comparison", weight: 2, check: fairTest, pass: "A real test: split audiences and enough time.", fail: "Switching blindly, or judging after 2-3 days, isn't a test." },
    { id: "decided", category: "process", label: "Moved the budget to the winner", weight: 1.5, check: decided, pass: "You acted on the result.", fail: "A test only pays off if you act on it." },
    { id: "budget", category: "process", label: "No budget shocks over 20% on running ad sets", weight: 1, check: { type: "budgetJumps", platform: "meta", maxPct: 20, max: 2, zeroAt: 6 }, pass: "Budget moves were gradual or done by pausing.", fail: "Big budget swings reset learning mid-test." },
  ],
  hints: [
    { title: "Use Experiments for a clean test", body: "Experiments > A/B test splits the audience so the two setups don't compete for the same people. Compare the manual campaign with a new Advantage+ sales campaign on cost per purchase, for at least 7-10 days." },
    { title: "Build the challenger properly", body: "Create a Sales campaign with the Advantage+ setup on: Advantage+ campaign budget (~$150/day), Advantage+ audience, Advantage+ placements, the same creatives. Meanwhile, cut the manual ad sets so total spend stays near $300/day." },
    { title: "Act on the result", body: "When the test ends, move most of the budget to the winner (turn off the losing ad sets rather than slashing budgets by 50%+).", cost: 4 },
  ],
  debrief: {
    diagnosis: "Interest stacks with Advantage+ audience off, split across three small ad set budgets, pay higher CPMs and limit where Meta can find buyers. Advantage+ usually wins on small and mid-size accounts, but the right move is to test it rather than assume.",
    steps: [
      "Build an Advantage+ sales campaign with the same creatives at about half the budget; reduce the manual campaign to keep total spend near $300/day.",
      "Set up an A/B test (Experiments) comparing the two campaigns on cost per purchase, 7-14 days.",
      "Don't edit either side during the test.",
      "Read the result (winner chance), then shift the budget to the winner by turning off the loser.",
    ],
    pitfalls: [
      "Switching everything at once: no comparison, and a full learning reset.",
      "Judging on 2-3 days: both sides are still in learning.",
      "Editing the test cells mid-test: invalidates the result.",
    ],
    realWorld: "In 2025-2026 Meta unified Advantage+ shopping into the Advantage+ campaign experience (budget, audience and placement levers), and from October 2026 Sales, Leads, App promotion and Engagement ad sets can't choose placements manually (exclusions moved to account settings). Meta's A/B testing tool splits audiences so test cells don't overlap.",
    sources: [SOURCES.metaAdvantagePlus, SOURCES.metaAbTest, SOURCES.metaLearning],
  },
};
