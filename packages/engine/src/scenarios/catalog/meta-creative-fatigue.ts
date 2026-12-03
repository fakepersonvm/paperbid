// OWNER: scenarios team.
import { approveSetupAds, metaAccount, metaAdBody } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";
import { metaCreativeVarietyCheck, rules, SOURCES } from "./common.ts";

const AUSTIN = { key: "city:2357536", name: "Austin", type: "city", countryCode: "US", radius: 3, radiusUnit: "mile" };

/** Miles the learner has to widen to (or add locations): matches the hint and debrief ("10-15 miles"). */
export const WIDEN_MIN_MILES = 10;

/** Learner reached more people: a radius of WIDEN_MIN_MILES+ or more than one location. */
const widened: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const sets = Object.values(c.state.meta.adSets).filter((s) => s.publishedAt && s.status === "ACTIVE" && c.state.accounts[s.accountId]);
    let best = 0;
    let detail = "Still targeting a 3-mile radius";
    for (const s of sets) {
      const inc = s.audience.locations.include;
      const r = Math.max(0, ...inc.map((l) => (l.radius ?? (l.type === "city" ? 10 : 50)) * (l.radiusUnit === "kilometer" ? 0.621 : 1)));
      const score = inc.length > 1 || r >= WIDEN_MIN_MILES ? 1 : 0;
      if (score > best) {
        best = score;
        detail = `"${s.name}" reaches ${inc.length > 1 ? `${inc.length} locations` : `${Math.round(r)} miles`}`;
      }
    }
    return { score: best, detail };
  },
};

export const metaCreativeFatigue: ScenarioDef = {
  id: "meta-creative-fatigue",
  version: 4,
  title: "Creative fatigue in a small market",
  platforms: ["meta"],
  difficulty: "intermediate",
  estMinutes: 20,
  skills: ["Frequency", "Creative fatigue", "Ad relevance diagnostics", "Creative testing"],
  brandTemplateId: "cocina-zarzalito",
  brief: {
    summary: "One ad has run for five weeks to the same 3-mile radius. Clicks are falling and online orders cost more every week.",
    role: "You run ads for Cocina Zarzalito, a Tex-Mex restaurant in South Austin, as a side gig.",
    context:
      "Zarzalito's online ordering campaign has used a single image ad since it launched. It targets 21-44 year-olds within 3 miles of the restaurant at $180/day. It did well in its first week; since then the same ~30K people have seen it again and again, link CTR has roughly halved and the cost per order has about doubled.",
    problem: "\"Same ad, same budget, but orders cost twice what they used to. Did Meta change something?\"",
    constraints: ["Budget stays around $180/day.", "10 sim days.", "No new money.", "Zarzalito serves alcohol: every audience must stay 21+ (with Advantage+ audience, set the minimum age control to 21)."],
    facts: [
      { label: "Average online order", value: "≈ $38" },
      { label: "Target cost per order", value: "≤ $30 over your last 5 days" },
      { label: "Audience", value: "≈ 30K people (3 miles, ages 21-44)" },
    ],
    startHere: { label: "Open the Ads tab", href: "/meta/adsmanager/manage/ads" },
  },
  setup: {
    seed: 4404,
    startAt: "2027-03-22T09:00:00.000Z",
    historyDays: 35,
    steps: [
      metaAccount({ name: "Cocina Zarzalito", funds: 9000, events: ["PageView", "ViewContent", "FindLocation", "Purchase"] }),
      { cmd: "meta.campaign.create", payload: { accountId: "$meta", name: "Online orders - South Austin", objective: "OUTCOME_SALES", advantagePlusSetup: false, advantageCampaignBudget: false }, save: { campaign: "id" } },
      { cmd: "meta.adset.create", payload: { campaignId: "$campaign", name: "3 mi radius - 21-44", budget: { type: "DAILY", amount: 180 }, conversionEvent: { datasetId: "$metaDataset", eventName: "Purchase" }, audience: { advantageAudience: false, ageMin: 21, ageMax: 44, locations: { include: [AUSTIN] } } }, save: { adSet: "id" } },
      { run: (w) => void (w.refs.adOld = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Brisket tacos - hero", img: "img_hero", text: 0, headline: 0, path: "/order" }) }).id) },
      approveSetupAds(),
    ],
  },
  timeLimitDays: 10,
  goals: [
    { id: "cpa", label: "Cost per order, last 5 days", metric: { metric: "cpa", scope: { platform: "meta", conversion: "purchases" }, window: { kind: "last", days: 5 } }, op: "<=", target: 30, format: "money", partialFrom: 60, minConversions: 10, unit: "orders", baseline: { improve: 0.3, floor: 60 } },
    { id: "ctr", label: "Link CTR, last 5 days", metric: { metric: "ctr", scope: { platform: "meta" }, window: { kind: "last", days: 5 } }, op: ">=", target: 0.013, format: "percent", partialFrom: 0.008, baseline: { improve: 0.3, floor: 0.008 } },
  ],
  rules: rules([{ pattern: "google.*", reason: "This engagement is Meta only." }]),
  rubric: [
    { id: "cpa", category: "outcome", label: "Cost per order ≤ $30 (last 5 days)", weight: 3, check: { type: "goal", goalId: "cpa" }, pass: "Fresh creative brought costs back down.", fail: "Costs stayed high: the audience kept seeing a worn-out ad." },
    { id: "ctr", category: "outcome", label: "Link CTR back above 1.3%", weight: 2, check: { type: "goal", goalId: "ctr" }, pass: "People are clicking again.", fail: "CTR is still depressed, the classic sign of fatigue." },
    { id: "fresh", category: "process", label: "Launched 3+ new creatives", weight: 3, check: metaCreativeVarietyCheck(3, false, true), pass: "New angles (catering, patio, reviews) gave the same people something new to look at.", fail: "With one ad and a small audience, frequency only climbs. Add several new creatives." },
    { id: "budget", category: "process", label: "Didn't push more budget into a saturated audience", weight: 1.5, check: { type: "budgetJumps", platform: "meta", maxPct: 20, max: 0, direction: "up", zeroAt: 2 }, pass: "Budget held steady.", fail: "More budget on a saturated audience just raises frequency." },
    { id: "widen", category: "process", label: "Widened reach (10+ mile radius or more locations)", weight: 1, check: widened, pass: "A slightly larger radius gives new creatives fresh people too.", fail: "3 miles is tiny for $180/day; widening to 10+ miles (or adding locations) was a lever you didn't use." },
  ],
  hints: [
    { title: "Look at frequency and the diagnostics", body: "Add Frequency and Link CTR columns, and check the ad's Quality ranking and issues. Frequency well above 3 a week on one ad means the same people see it again and again." },
    { title: "Give people something new", body: "Create 3+ new ads in the same ad set with different images and angles (catering, patio, reviews). The old ad can stay on while the new ones ramp up." },
    { title: "Reach is a lever too", body: "If the radius is tiny, expanding to 10-15 miles (and opening up the age range) adds fresh people. Big budget increases on a saturated audience make fatigue worse.", cost: 4 },
  ],
  debrief: {
    diagnosis: "This was creative fatigue: one ad shown to a small local audience for five weeks. As 7-day frequency climbed past about 3 a week, CTR decayed and every order cost more. Nothing changed on Meta's side.",
    steps: [
      "Confirm fatigue: rising frequency, falling link CTR, a 'Creative fatigue' notice or slipping ad relevance rankings.",
      "Launch 3-5 new creatives with distinct angles in the same ad set (adding ads resets learning once, which is worth it).",
      "Keep budget steady; widen the radius to 10-15 miles (or add locations) and open up the age range when the audience is this small.",
      "Turn the fatigued ad off once the new ones are delivering, and plan a creative refresh every few weeks.",
    ],
    pitfalls: [
      "Raising the budget: more impressions on the same people.",
      "Swapping one tired ad for one new ad: it fatigues again in two weeks.",
      "Rebuilding the whole campaign: loses learning for no reason.",
    ],
    realWorld: "Meta shows a 'Creative fatigue' signal and ad relevance diagnostics (quality, engagement and conversion rate rankings). Small local audiences fatigue fastest; regular creative refreshes are standard practice.",
    sources: [SOURCES.metaCreativeFatigue, SOURCES.metaLearning],
  },
};
