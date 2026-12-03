// OWNER: scenarios team.
import { approveSetupAds, metaAccount, metaAdBody, metaInterests } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";
import { liveMetaAdSets, metaConsolidationCheck, rules, SOURCES } from "./common.ts";

const AD_SETS = [
  { name: "Dogs - Interest", interests: ["Dogs"] },
  { name: "Pets - Interest", interests: ["Pets"] },
  { name: "Organic food - Interest", interests: ["Organic food"] },
  { name: "Hiking - Interest", interests: ["Hiking"] },
  { name: "Parenting - Interest", interests: ["Parenting"] },
];

/** Total daily budget across live ad sets stays at or under the cap. */
const budgetCap = (cap: number): CheckSpec => ({
  type: "custom",
  evaluate(c) {
    let total = 0;
    for (const s of liveMetaAdSets(c.state)) {
      const camp = c.state.meta.campaigns[s.campaignId]!;
      if (camp.advantageCampaignBudget) continue;
      total += s.budget?.type === "DAILY" ? s.budget.amount : 0;
    }
    for (const camp of Object.values(c.state.meta.campaigns)) {
      if (camp.status !== "ACTIVE" || !camp.publishedAt || !camp.advantageCampaignBudget || camp.budget?.type !== "DAILY") continue;
      if (liveMetaAdSets(c.state).some((s) => s.campaignId === camp.id)) total += camp.budget.amount;
    }
    const score = total <= cap + 0.01 ? 1 : Math.max(0, 1 - (total - cap) / cap);
    return { score, value: total, detail: `Total daily budget on live ad sets: $${total.toFixed(2)} (cap $${cap.toFixed(2)})` };
  },
});

export const metaLearningLimited: ScenarioDef = {
  id: "meta-learning-limited",
  version: 3,
  title: "Stuck in Learning limited",
  platforms: ["meta"],
  difficulty: "intermediate",
  estMinutes: 25,
  skills: ["Learning phase", "Account consolidation", "Advantage+ audience", "Budget allocation"],
  brandTemplateId: "brindlebowl",
  brief: {
    summary: "Five interest ad sets, all stuck in Learning limited. Get Brindlebowl's prospecting out of the rut without raising spend.",
    role: "You're the new freelance media buyer for Brindlebowl, a fresh dog food subscription.",
    context:
      "The previous agency split a $500/day prospecting budget into five interest-based ad sets ($100/day each), each with its own creatives. Two weeks in, every ad set shows Learning limited and the founder thinks Meta is broken.",
    problem: "\"Every ad set says 'Learning limited'. Costs bounce around and I can't tell what's working. Fix it, but I can't spend more than the $500/day we spend now.\"",
    constraints: ["Keep total daily prospecting budget at or under $500.", "You have 14 sim days.", "No new money: the account balance is what it is."],
    facts: [
      { label: "First-box order value", value: "≈ $69 (subscriptions repeat)" },
      { label: "Target cost per purchase", value: "≤ $45 (break-even on first box ≈ $31, LTV covers the rest)" },
      { label: "Learning phase", value: "≈ 50 optimization events in 7 days per ad set" },
      { label: "The math", value: "$500/day is $3,500 a week: one ad set reaches 50 purchases a week at up to $70 per purchase. Split five ways at about $45 each, every ad set gets about 15 a week." },
    ],
    startHere: { label: "Open the Ad sets tab", href: "/meta/adsmanager/manage/adsets" },
  },
  setup: {
    seed: 4202,
    startAt: "2027-03-08T09:00:00.000Z",
    historyDays: 14,
    steps: [
      metaAccount({ name: "Brindlebowl Ads", funds: 25000 }),
      { cmd: "meta.campaign.create", payload: { accountId: "$meta", name: "Prospecting - Interests", objective: "OUTCOME_SALES", advantagePlusSetup: false, advantageCampaignBudget: false }, save: { campaign: "id" } },
      {
        note: "Five small interest ad sets",
        run(w) {
          AD_SETS.forEach((a, i) => {
            const id = w.cmd<{ id: string }>("meta.adset.create", {
              campaignId: w.ref("campaign"),
              name: a.name,
              budget: { type: "DAILY", amount: 100 },
              conversionEvent: { datasetId: w.ref("metaDataset"), eventName: "Purchase" },
              audience: { advantageAudience: false, ageMin: 25, ageMax: 54, detailedTargeting: [metaInterests(a.interests)] },
            }).id;
            w.refs[`adSet${i + 1}`] = id;
            const imgs = ["img_hero", "img_lifestyle", "img_story", "img_banner", "img_promo"];
            for (let k = 0; k < 2; k++) {
              const adId = w.cmd<{ id: string }>("meta.ad.create", { adSetId: id, ...metaAdBody(w, { name: `${a.name.split(" - ")[0]} - ${k + 1}`, img: imgs[(i + k) % imgs.length]!, text: (i + k) % 3, headline: (i + k) % 4 }) }).id;
              w.refs[`ad${i + 1}_${k + 1}`] = adId;
            }
          });
        },
      },
      approveSetupAds(),
      { advanceDays: 13 },
    ],
  },
  timeLimitDays: 14,
  // Whether the consolidated ad set crosses ~50 purchases in the final 7 days by the deadline depends a lot on which
  // creatives and audience the world favours (on some seeds the broad ad set is still Learning limited at the deadline
  // and exits hours later), so the structural fix carries most of the grade, and an ad set still in Learning (on
  // track, not Learning limited) at the deadline gets half credit.
  outcomeWeight: 0.35,
  goals: [
    { id: "exit", label: "50+ purchases in the last 7 days", description: "Total purchases across the account in the final 7 days (about what one ad set needs to exit learning).", metric: { metric: "conversions", scope: { platform: "meta", conversion: "purchases" }, window: { kind: "last", days: 7 } }, op: ">=", target: 50, format: "int", partialFrom: 20, unit: "purchases" },
    { id: "cpa", label: "Cost per purchase, last 7 days", metric: { metric: "cpa", scope: { platform: "meta", conversion: "purchases" }, window: { kind: "last", days: 7 } }, op: "<=", target: 45, format: "money", partialFrom: 65, minConversions: 10 },
  ],
  rules: rules([{ pattern: "google.*", reason: "This engagement is Meta only." }]),
  rubric: [
    { id: "phase", category: "outcome", label: "An ad set left the learning phase", weight: 3, check: { type: "learningPhase", adSets: "all", phases: ["success"], min: 1, partial: { phases: ["learning"], score: 0.5 } }, pass: "Delivery stabilized: at least one ad set is Active.", fail: "Every ad set is still in learning. Each one needs about 50 purchases in 7 days." },
    { id: "volume", category: "outcome", label: "50+ purchases in the final 7 days", weight: 2, check: { type: "goal", goalId: "exit" }, pass: "Enough weekly volume to stay out of learning.", fail: "Not enough weekly purchases in any single place for Meta to learn." },
    { id: "cpa", category: "outcome", label: "Cost per purchase ≤ $45 (last 7 days)", weight: 3, check: { type: "goal", goalId: "cpa" }, pass: "Efficient again.", fail: "Costs are still too high. Fragmented, narrow ad sets pay higher CPMs and never stabilize." },
    { id: "consolidate", category: "process", label: "Consolidated to 1-2 live ad sets", weight: 2, check: metaConsolidationCheck(2, false), pass: "Consolidation gives each ad set enough budget and events.", fail: "Five ad sets at $100/day can't each get 50 purchases a week. Consolidate." },
    { id: "budget", category: "process", label: "Kept total budget at or under $500/day", weight: 1.5, check: budgetCap(500), pass: "Same spend, better structure.", fail: "The brief capped spend at $500/day. Throwing money at learning limited isn't the fix." },
    { id: "resets", category: "process", label: "Didn't keep editing after consolidating", weight: 1.5, check: { type: "learningResets", max: 2, zeroAt: 6 }, pass: "You made the structural change once and let it learn.", fail: "Repeated significant edits keep resetting learning." },
    { id: "paused", category: "process", label: "Never switched everything off", weight: 0.5, check: { type: "pausedEverything", platform: "meta", maxHours: 6 }, pass: "Delivery kept running while you restructured.", fail: "Turning everything off for days throws away learning and sales." },
  ],
  hints: [
    { title: "Read the Delivery column", body: "Hover Learning limited on an ad set: Meta tells you why (low budget, small audience, many ad sets). With $100/day and ~$45 per purchase, an ad set gets about 15 purchases a week, far short of ~50." },
    { title: "Fewer, broader ad sets", body: "Put the budget behind one or two ad sets with Advantage+ audience (or use Advantage+ campaign budget) and the best creatives. Turn off the old ad sets." },
    { title: "Then wait", body: "Consolidating is a significant edit, so the new ad set starts learning. Leave it alone for 5-7 days: no budget or targeting changes.", cost: 5 },
  ],
  debrief: {
    diagnosis: "Learning limited here wasn't a creative or audience-quality problem. The structure divided $500/day five ways, so no ad set could reach about 50 purchases a week. Narrow interest audiences also raised CPMs.",
    steps: [
      "Check the Learning limited reason on each ad set (low budget / many ad sets).",
      "Create one ad set (or an Advantage+ campaign budget campaign) with Advantage+ audience in the US and Advantage+ placements at the full $500/day.",
      "Move the 3-5 best-performing creatives into it (or duplicate the best ad set and broaden it).",
      "Turn off the five interest ad sets.",
      "Leave it alone for a week; judge on 7-day cost per purchase.",
    ],
    pitfalls: [
      "Raising each ad set's budget: breaks the spend cap and still leaves five ad sets competing in the same auctions.",
      "Editing every day to 'help' learning: each significant edit restarts it.",
      "Pausing everything while you think: you lose sales and the learning history.",
    ],
    realWorld: "Meta lists 'many ad sets' and 'low budget' as Learning limited reasons and recommends combining ad sets or audiences. Advantage+ audience with broad targeting is the 2026 default for prospecting.",
    sources: [SOURCES.metaLearningLimited, SOURCES.metaLearning, SOURCES.metaSignificantEdits],
  },
};
