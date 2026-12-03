import { test } from "node:test";
import assert from "node:assert/strict";
import type { SimState } from "../../core/types.ts";
import { addDays, dateOf } from "../../core/time.ts";
import { kitAccount, kitAdvance, kitDataset, kitTree, type Kit } from "./testkit.ts";
import { estimateAudienceSize } from "./audience.ts";
import { defaultAudience, emptyReview } from "../model.ts";
import { winProbabilities, phi } from "./experiments.ts";
import { createRng } from "../../core/rng.ts";
import { reachFor } from "./reach.ts";
import { lagCdf, clickWindowShares } from "./attribution.ts";
import { fullBrand } from "./cache.ts";

const metaRows = (s: SimState) => s.stats.filter((r) => r.platform === "meta");
const sum = (s: SimState, k: string, f: (r: SimState["stats"][number]) => boolean = () => true) => metaRows(s).filter(f).reduce((a, r) => a + (r.metrics[k] ?? 0), 0);

function salesKit(opts: Parameters<typeof kitTree>[1] = {}, kitOpts: Parameters<typeof kitAccount>[0] = {}): Kit & ReturnType<typeof kitTree> {
  const k = kitAccount(kitOpts);
  kitDataset(k);
  return { ...k, ...kitTree(k, opts) };
}

test("delivery is deterministic: same seed and setup produce identical worlds", () => {
  const a = salesKit({ adSets: 2 });
  const b = salesKit({ adSets: 2 });
  const sa = kitAdvance(a.state, 72);
  const sb = kitAdvance(b.state, 72);
  assert.equal(JSON.stringify(sa), JSON.stringify(sb));
  const c = salesKit({ adSets: 2 }, { seed: 7 });
  const sc = kitAdvance(c.state, 72);
  assert.notEqual(JSON.stringify(sa.stats), JSON.stringify(sc.stats));
});

test("advancing in one step or in many steps gives the same result", () => {
  const k = salesKit();
  const one = kitAdvance(k.state, 48);
  let many = k.state;
  for (let i = 0; i < 48; i += 6) many = kitAdvance(many, 6);
  assert.equal(JSON.stringify(one.stats), JSON.stringify(many.stats));
  assert.equal(one.accounts[k.accountId]!.amountSpent, many.accounts[k.accountId]!.amountSpent);
});

test("spend in stats equals the amount charged; daily budget caps hold (1.75x day, 7x week)", () => {
  const k = salesKit({ adSets: 3, budget: { type: "DAILY", amount: 50 } });
  const s = kitAdvance(k.state, 24 * 21);
  const acct = s.accounts[k.accountId]!;
  const spend = Math.round(sum(s, "spend") * 100) / 100;
  assert.ok(Math.abs(spend - acct.amountSpent) < 0.05, `stats ${spend} vs charged ${acct.amountSpent}`);
  assert.ok(Math.abs(acct.balance + acct.amountSpent - 100_000) < 0.05);
  for (const set of k.adSets) {
    const byDay = new Map<string, number>();
    for (const r of metaRows(s)) if (r.groupId === set.id) byDay.set(r.date, (byDay.get(r.date) ?? 0) + (r.metrics.spend ?? 0));
    for (const [d, v] of byDay) assert.ok(v <= 50 * 1.75 + 0.01, `${d}: ${v}`);
    const byWeek = new Map<string, number>();
    for (const [d, v] of byDay) {
      const ws = addDays(d, -new Date(d + "T00:00:00Z").getUTCDay());
      byWeek.set(ws, (byWeek.get(ws) ?? 0) + v);
    }
    for (const [, v] of byWeek) assert.ok(v <= 50 * 7 + 0.01);
    // Over three weeks the average day lands near the budget.
    const total = [...byDay.values()].reduce((a, b) => a + b, 0);
    assert.ok(total > 50 * 20 * 0.85 && total < 50 * 21 * 1.15, `total ${total}`);
  }
});

test("account balance is respected: delivery stops at $0 and the account goes unsettled", () => {
  const k = salesKit({ budget: { type: "DAILY", amount: 200 } }, { funds: 120 });
  const s = kitAdvance(k.state, 24 * 3);
  const acct = s.accounts[k.accountId]!;
  assert.ok(acct.amountSpent <= 120 + 1e-9);
  assert.ok(acct.balance >= 0);
  assert.equal(acct.status, "unsettled");
  assert.ok(Math.abs(sum(s, "spend") - acct.amountSpent) < 0.05);
});

test("account spending limit stops delivery and notifies", () => {
  const k = salesKit({ budget: { type: "DAILY", amount: 300 } });
  const acct = k.state.accounts[k.accountId]!;
  acct.spendCap = 150;
  k.state.meta.accounts[k.accountId]!.spendingLimit = 150;
  const s = kitAdvance(k.state, 24 * 2);
  assert.ok(s.accounts[k.accountId]!.amountSpent <= 150 + 1e-9);
  assert.ok(s.notifications.some((n) => n.title === "Account spending limit reached"));
  assert.equal(s.meta.adSets[k.adSets[0]!.id]!.delivery.status, "spending_limit_reached");
});

test("lifetime budgets never overspend and pace to the end date", () => {
  const k = kitAccount();
  kitDataset(k);
  const end = "2026-12-10T00:00:00.000Z";
  const t = kitTree(k, { budget: { type: "LIFETIME", amount: 700 }, endTime: end });
  const s = kitAdvance(k.state, 24 * 12);
  const spend = sum(s, "spend", (r) => r.groupId === t.adSets[0]!.id);
  assert.ok(spend <= 700 + 0.01, `spend ${spend}`);
  assert.ok(spend > 700 * 0.8, `underspent ${spend}`);
  assert.ok(!metaRows(s).some((r) => r.groupId === t.adSets[0]!.id && r.date >= "2026-12-10"));
  assert.ok(["completed", "recently_completed"].includes(s.meta.adSets[t.adSets[0]!.id]!.delivery.status));
});

test("learning phase: enough events exit learning, a small budget gets Learning limited (low budget)", () => {
  const big = salesKit({ budget: { type: "DAILY", amount: 2500 } });
  const sb = kitAdvance(big.state, 24 * 7);
  const L = sb.meta.adSets[big.adSets[0]!.id]!.learning;
  assert.equal(L.phase, "success", JSON.stringify(L));
  assert.ok(L.exitedAt);

  const small = salesKit({ budget: { type: "DAILY", amount: 40 } });
  const ss = kitAdvance(small.state, 24 * 8);
  const set = ss.meta.adSets[small.adSets[0]!.id]!;
  assert.equal(set.learning.phase, "learning_limited");
  assert.equal(set.learning.limitedReason, "low_budget");
  assert.equal(set.delivery.status, "learning_limited");
  assert.ok(set.issues.some((i) => i.code === "LEARNING_LIMITED" && i.fix));
  assert.ok(ss.notifications.some((n) => n.title === "Learning limited"));
});

test("plausibility against brand benchmarks (non-Q4) and Cyber Monday is more expensive", () => {
  const feb = salesKit({ budget: { type: "DAILY", amount: 500 } }, { start: "2027-02-08T00:00:00.000Z" });
  const sf = kitAdvance(feb.state, 24 * 14);
  const brand = fullBrand(sf.brands[sf.accounts[feb.accountId]!.brandId]!);
  const imp = sum(sf, "impressions");
  const cpm = (sum(sf, "spend") / imp) * 1000;
  const ctr = sum(sf, "link_clicks") / imp;
  const purchases = sum(sf, "purchases@7d_click") + sum(sf, "purchases@1d_ev") + sum(sf, "purchases@1d_view");
  const cvr = purchases / sum(sf, "link_clicks");
  const benchCpm = brand.meta.baseCpm * brand.meta.byObjective.OUTCOME_SALES.cpmMult;
  assert.ok(cpm > benchCpm * 0.6 && cpm < benchCpm * 1.7, `CPM ${cpm} vs ${benchCpm}`);
  assert.ok(ctr > brand.meta.baseCtr * 0.5 && ctr < brand.meta.baseCtr * 1.8, `CTR ${ctr} vs ${brand.meta.baseCtr}`);
  assert.ok(cvr > brand.funnel.metaCvr * 0.5 && cvr < brand.funnel.metaCvr * 2, `CVR ${cvr} vs ${brand.funnel.metaCvr}`);
  // Purchase value ~ AOV.
  const aov = (sum(sf, "purchase_value@7d_click") + sum(sf, "purchase_value@1d_view") + sum(sf, "purchase_value@1d_ev")) / purchases;
  assert.ok(aov > brand.economics.aov * 0.7 && aov < brand.economics.aov * 1.5, `AOV ${aov}`);

  const cm = salesKit({ budget: { type: "DAILY", amount: 500 } });
  const sc = kitAdvance(cm.state, 24);
  const cpmCm = (sum(sc, "spend") / sum(sc, "impressions")) * 1000;
  assert.ok(cpmCm > cpm * 1.2, `Cyber Monday CPM ${cpmCm} vs February ${cpm}`);
});

test("a cost per result goal far below the market under-delivers and flags low delivery", () => {
  const k = salesKit({ budget: { type: "DAILY", amount: 300 }, bidStrategy: "COST_CAP", bidAmount: 5 });
  const s = kitAdvance(k.state, 24 * 3);
  const spend = sum(s, "spend");
  assert.ok(spend < 300 * 3 * 0.2, `spent ${spend}`);
  const set = s.meta.adSets[k.adSets[0]!.id]!;
  assert.ok(set.issues.some((i) => i.code === "BID_TOO_LOW"), JSON.stringify(set.issues));
  const ok = salesKit({ budget: { type: "DAILY", amount: 300 }, bidStrategy: "COST_CAP", bidAmount: 400 });
  const so = kitAdvance(ok.state, 24 * 3);
  assert.ok(sum(so, "spend") > 300 * 3 * 0.7);
});

test("an untracked optimization event reports no results and shows an issue", () => {
  const k = kitAccount();
  kitDataset(k, ["PageView"]);
  const t = kitTree(k, { budget: { type: "DAILY", amount: 100 } });
  const s = kitAdvance(k.state, 24 * 2);
  assert.equal(sum(s, "purchases@7d_click"), 0);
  assert.ok(sum(s, "spend") > 0);
  assert.ok(s.meta.adSets[t.adSets[0]!.id]!.issues.some((i) => i.code === "NO_DATASET_EVENTS"));
});

test("Meta favors one ad in an ad set", () => {
  const k = salesKit({ adsPerSet: 4, budget: { type: "DAILY", amount: 300 } });
  const s = kitAdvance(k.state, 24 * 5);
  const imps = k.ads.map((a) => s.meta.ads[a.id]!.delivery.lifetimeImpressions).sort((a, b) => b - a);
  const total = imps.reduce((a, b) => a + b, 0);
  assert.ok(imps[0]! / total > 0.35, JSON.stringify(imps));
});

test("Advantage+ campaign budget spends the campaign budget across ad sets and records the allocation", () => {
  const k = salesKit({ cbo: true, adSets: 3, budget: { type: "DAILY", amount: 300 } });
  const s = kitAdvance(k.state, 24 * 4 + 1);
  const c = s.meta.campaigns[k.campaign.id]!;
  const shares = Object.values(c.budgetAllocation);
  assert.ok(shares.length >= 2);
  assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - 1) < 0.01);
  const spend = sum(s, "spend");
  assert.ok(spend > 300 * 4 * 0.8 && spend < 300 * 4 * 1.3, `spend ${spend}`);
});

test("ad review: rejected ads don't deliver and notify; approved ads start", () => {
  const k = salesKit({ adsPerSet: 2 });
  const [a1, a2] = k.ads;
  for (const ad of [a1!, a2!]) {
    const st = k.state.meta.ads[ad.id]!;
    st.review = { ...emptyReview(), status: "PENDING_REVIEW", submittedAt: k.state.now, completesAt: "2026-11-30T12:30:00.000Z", reviewCount: 1, decision: ad === a1 ? { status: "REJECTED", reasons: [{ policy: "meta.prohibited_commercial_practices", title: "Prohibited Commercial Practices", message: "Ads must not make exaggerated claims." }] } : { status: "APPROVED", reasons: [] } };
  }
  const s1 = kitAdvance(k.state, 2);
  assert.equal(s1.meta.ads[a1!.id]!.delivery.status, "in_review");
  assert.equal(sum(s1, "impressions"), 0);
  const s = kitAdvance(s1, 24);
  assert.equal(s.meta.ads[a1!.id]!.review.status, "REJECTED");
  assert.equal(s.meta.ads[a1!.id]!.delivery.lifetimeImpressions, 0);
  assert.ok(s.meta.ads[a2!.id]!.delivery.lifetimeImpressions > 0);
  assert.ok(s.notifications.some((n) => n.title === "Your ad was rejected"));
  assert.ok(s.notifications.some((n) => n.title === "Your ad is now active"));
  assert.ok(s.meta.ads[a1!.id]!.issues.some((i) => i.code === "AD_REJECTED"));
});

test("review_backlog incidents that start during review stretch it", () => {
  const k = salesKit();
  const ad = k.state.meta.ads[k.ads[0]!.id]!;
  ad.review = { ...emptyReview(), status: "PENDING_REVIEW", submittedAt: k.state.now, completesAt: "2026-11-30T11:00:00.000Z", reviewCount: 1, decision: { status: "APPROVED", reasons: [] } };
  k.state.chaos.incidents.push({ id: "i1", kind: "review_backlog", platform: "meta", startsAt: "2026-11-30T09:30:00.000Z", endsAt: "2026-12-01T09:00:00.000Z", title: "Backlog", message: "", params: { reviewDelayMultiplier: 4 } });
  const s = kitAdvance(k.state, 4);
  assert.equal(s.meta.ads[ad.id]!.review.status, "PENDING_REVIEW");
  const s2 = kitAdvance(s, 6);
  assert.equal(s2.meta.ads[ad.id]!.review.status, "APPROVED");
});

test("billing: card threshold charges, payment failure stops delivery", () => {
  const k = salesKit({ budget: { type: "DAILY", amount: 150 } });
  const settings = k.state.meta.accounts[k.accountId]!;
  settings.billing.paymentMethods = [{ id: "pm_card", type: "credit_card", label: "Visa ···· 4242", last4: "4242", expires: "12/29", isPrimary: true, simulateFailure: false, addedAt: k.state.now }];
  const s = kitAdvance(k.state, 24 * 2);
  const tx = s.meta.accounts[k.accountId]!.billing.transactions;
  assert.ok(tx.filter((t) => t.kind === "threshold_charge" && t.status === "paid").length >= 2);
  assert.ok(s.meta.accounts[k.accountId]!.billing.threshold > 25);

  s.meta.accounts[k.accountId]!.billing.paymentMethods[0]!.simulateFailure = true;
  const s2 = kitAdvance(s, 24);
  const b = s2.meta.accounts[k.accountId]!.billing;
  assert.ok(b.failedPayment);
  assert.equal(s2.accounts[k.accountId]!.status, "unsettled");
  assert.ok(s2.notifications.some((n) => n.title === "Payment failed"));
  const spentAt = s2.accounts[k.accountId]!.amountSpent;
  const s3 = kitAdvance(s2, 12);
  assert.equal(s3.accounts[k.accountId]!.amountSpent, spentAt);
});

test("automated rule turns off an ad set when spend passes a threshold", () => {
  const k = salesKit({ budget: { type: "DAILY", amount: 200 } });
  const id = "2381234567890001";
  k.state.meta.rules[id] = {
    id,
    accountId: k.accountId,
    name: "Stop spenders",
    status: "ACTIVE",
    applyTo: { level: "adset", mode: "all_active", entityIds: [] },
    action: { type: "TURN_OFF", amount: null, unit: null, maxBudget: null, minBudget: null, frequencyHours: null },
    conditions: [{ metric: "spend", operator: "GREATER_THAN", value: 40, value2: null }],
    timeRange: "TODAY",
    attributionWindow: "7d_click_1d_view",
    schedule: { type: "CONTINUOUSLY", custom: [] },
    notify: { onAction: true, dailyDigest: false },
    createdAt: k.state.now,
    updatedAt: k.state.now,
    runRequestedAt: null,
    lastEvaluatedAt: null,
    history: [],
  };
  const s = kitAdvance(k.state, 24);
  assert.equal(s.meta.adSets[k.adSets[0]!.id]!.status, "PAUSED");
  assert.ok(s.meta.rules[id]!.history.some((h) => h.actionsTaken.length));
  assert.ok(sum(s, "spend") < 200 * 0.7);
});

test("A/B test computes win probabilities and finishes with a notification", () => {
  const k = salesKit({ adSets: 2, budget: { type: "DAILY", amount: 600 } });
  const id = "6000000000000001";
  const [s1, s2] = k.adSets;
  k.state.meta.adSets[s2!.id]!.audience = { ...k.state.meta.adSets[s2!.id]!.audience, advantageAudience: false, ageMin: 55, ageMax: 65, gender: "men" };
  k.state.meta.experiments[id] = {
    id,
    accountId: k.accountId,
    name: "Audience test",
    type: "AB_TEST",
    variable: "AUDIENCE",
    status: "scheduled",
    cells: [
      { id: "A", name: "Broad", campaignIds: [], adSetIds: [s1!.id], share: 0.5, isHoldout: false },
      { id: "B", name: "Men 55+", campaignIds: [], adSetIds: [s2!.id], share: 0.5, isHoldout: false },
    ],
    keyMetric: "cost_per_result",
    secondaryMetrics: [],
    startTime: k.state.now,
    endTime: "2026-12-07T09:00:00.000Z",
    endEarlyOnWinner: false,
    createdAt: k.state.now,
    results: null,
  };
  const s = kitAdvance(k.state, 24 * 7 + 1);
  const e = s.meta.experiments[id]!;
  assert.equal(e.status, "completed");
  const p = Object.values(e.results!.winProbability);
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 0.01);
  assert.ok(s.notifications.some((n) => n.title === "Your test results are ready"));
});

test("win probabilities favor the cheaper cell and phi is a CDF", () => {
  const rng = createRng(1);
  const w = winProbabilities(rng, [{ id: "a", spend: 1000, count: 40 }, { id: "b", spend: 1000, count: 20 }]);
  assert.ok(w.a! > 0.95);
  assert.ok(Math.abs(phi(0) - 0.5) < 1e-6 && phi(3) > 0.99 && phi(-3) < 0.01);
});

test("audience size: narrower targeting is smaller, special ad categories lock age and gender", () => {
  const k = kitAccount();
  const broad = estimateAudienceSize(k.state, k.accountId, defaultAudience("US"));
  const narrow = estimateAudienceSize(k.state, k.accountId, { ...defaultAudience("US"), advantageAudience: false, ageMin: 25, ageMax: 34, gender: "women", detailedTargeting: [[{ id: "6003305411689", name: "Yoga", type: "interests" }]] });
  assert.ok(narrow.estimate < broad.estimate / 5);
  assert.equal(broad.breadth, "broad");
  assert.ok(narrow.lower < narrow.upper);
  const sac = estimateAudienceSize(k.state, k.accountId, { ...defaultAudience("US"), advantageAudience: false, ageMin: 30, ageMax: 40 }, { specialAdCategories: ["HOUSING"] });
  assert.ok(sac.warnings.some((w) => w.includes("special ad category")));
  const tiny = estimateAudienceSize(k.state, k.accountId, { ...defaultAudience("US"), advantageAudience: false, locations: { include: [{ key: "zip:77479", name: "77479", type: "zip", countryCode: "US", radius: null, radiusUnit: null }], exclude: [], locationType: "home_and_recent" }, ageMin: 64, ageMax: 64, gender: "men", detailedTargeting: [[{ id: "6003107902434", name: "Aquariums", type: "interests" }], [{ id: "6003305411689", name: "Yoga", type: "interests" }]] });
  assert.equal(tiny.tooNarrow, true);
});

test("reach saturates and lag curves are proper CDFs", () => {
  assert.equal(reachFor(0, 1000), 0);
  assert.ok(reachFor(10_000, 1_000_000) > 9000);
  assert.ok(reachFor(5_000_000, 1_000_000) <= 1_000_000);
  const k = kitAccount();
  const b = fullBrand(k.state.brands[k.state.accounts[k.accountId]!.brandId]!);
  const f = lagCdf(b);
  assert.equal(f(0), 0);
  assert.ok(f(24) < f(168) && f(168) <= f(672));
  assert.equal(f(1000), 1);
  const w = clickWindowShares(b);
  assert.ok(w.p1 > 0.4 && w.p1 < w.p7 && w.p7 <= 1);
});

test("performance: 90 days of a 10-ad-set account stays fast and small", () => {
  const k = kitAccount();
  kitDataset(k);
  kitTree(k, { adSets: 5, adsPerSet: 3, budget: { type: "DAILY", amount: 60 } });
  kitTree(k, { adSets: 5, adsPerSet: 3, cbo: true, budget: { type: "DAILY", amount: 400 } });
  const t0 = performance.now();
  const s = kitAdvance(k.state, 24 * 90);
  const ms = performance.now() - t0;
  assert.ok(ms < 8000, `took ${Math.round(ms)}ms`);
  const bytes = JSON.stringify(s).length;
  assert.ok(bytes < 3 * 1024 * 1024, `state ${Math.round(bytes / 1024)} KB`);
  assert.ok(dateOf(s.now) === "2027-02-28");
});
