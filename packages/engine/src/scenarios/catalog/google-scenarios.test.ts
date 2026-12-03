// OWNER: google-delivery. Google scenario calibration against the delivery model: the scripted good playthrough
// passes and the bad one fails on several world seeds (not just the default), plus the delivery behaviors the
// scenarios teach (Target CPA recovery, BFCM pacing within the monthly charging limit).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAYTHROUGHS, finish, startScenario, type Play } from "../test-playthroughs.ts";
import { budgetRt, campaignRt } from "../../google/delivery/util.ts";

const SEEDS = [undefined, 1, 2, 3] as const;

for (const id of ["google-limited-by-budget-vs-bids", "google-tcpa-too-aggressive", "google-pmax-feed-disapprovals", "google-wasted-search-terms"]) {
  for (const seed of SEEDS) {
    test(`${id}: good passes, bad fails (seed ${seed ?? "default"})`, () => {
      const g = startScenario(id, seed);
      PLAYTHROUGHS[id]!.good(g);
      const b = startScenario(id, seed);
      PLAYTHROUGHS[id]!.bad(b);
      const good = finish(g);
      const bad = finish(b);
      const detail = (x: typeof good) => x.checks.map((c) => `${c.id}:${c.score.toFixed(2)} ${c.detail}`).join(" | ");
      assert.ok(good.passed, `good ${good.overall}: ${detail(good)}`);
      assert.ok(!bad.passed, `bad ${bad.overall}: ${detail(bad)}`);
      assert.ok(good.overall > bad.overall + 10, `good ${good.overall} vs bad ${bad.overall}`);
    });
  }
}

const days = (p: Play, id: string, n: number) => campaignRt(p.s, id).hist.slice(-n);

for (const seed of [undefined, 1, 2]) {
  test(`google-tcpa-too-aggressive: raising the target to the historical CPA brings delivery back (seed ${seed ?? "default"})`, () => {
    const p = startScenario("google-tcpa-too-aggressive", seed);
    const id = p.refs.campaign!;
    const budget = p.s.google.budgets[p.s.google.campaigns[id]!.budgetId]!.amount!;
    // Starved under the CFO's target.
    const starved = days(p, id, 7).reduce((a, d) => a + d[1], 0) / 7;
    assert.ok(starved < budget * 0.5, `starved at $${starved.toFixed(0)}/day`);
    p.ok("google.campaign.setBidding", { campaignId: id, bidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: 500 } });
    p.days(14);
    const after = days(p, id, 14);
    const spend = after.reduce((a, d) => a + d[1], 0) / after.length;
    const conv = after.reduce((a, d) => a + d[4], 0);
    // Smart Bidding re-enters the auctions right away (bids scale with the target); how much of the budget it then
    // keeps spending depends on the CPA it actually achieves against the $500 target.
    const firstDays = after.slice(0, 3).reduce((a, d) => a + d[1], 0) / 3;
    assert.ok(firstDays > budget * 0.5, `delivery comes back within days ($${firstDays.toFixed(0)}/day in the first 3 days)`);
    assert.ok(spend > Math.max(budget * 0.3, starved * 2.5), `recovered to $${spend.toFixed(0)}/day of $${budget} (starved at $${starved.toFixed(0)})`);
    assert.ok(conv >= 3, `demos back: ${conv.toFixed(1)} in 14 days`);
  });
}

for (const seed of [undefined, 1]) {
  test(`google-bfcm-pacing: a mid-month budget increase still delivers on Cyber Monday (seed ${seed ?? "default"})`, () => {
    const p = startScenario("google-bfcm-pacing", seed);
    PLAYTHROUGHS["google-bfcm-pacing"]!.good(p);
    const id = p.refs.campaign!;
    const byDate = new Map(campaignRt(p.s, id).hist.map((d) => [d[0], d[1]] as const));
    const cm = byDate.get("2026-11-30") ?? 0;
    // $1,000/day from Wednesday Nov 25: the monthly limit after the change is spent-so-far + $1,000 x 6 days.
    assert.ok(cm >= 900, `Cyber Monday spend $${cm.toFixed(2)}`);
    const peak = ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30"].reduce((a, d) => a + (byDate.get(d) ?? 0), 0);
    // The change happened at 09:00 on Nov 25: that morning still paced the old $200/day budget.
    assert.ok(peak <= 6000 + 200, `Nov 25-30 spend $${peak.toFixed(2)} stays within the monthly charging limit increase`);
    assert.ok(peak >= 5000, `Nov 25-30 used the budget ($${peak.toFixed(2)})`);
    // December started a fresh monthly limit.
    const brt = budgetRt(p.s, p.refs.budget!);
    assert.equal(brt.month, "2026-12");
  });
}

test("google-pmax-feed-disapprovals: fixing the feed brings ROAS back (Shopping takes its searches back from text ads); deleting the products fails the approval check", () => {
  const sum = { fixed: { spend: 0, value: 0, shop: 0 }, broken: { spend: 0, value: 0, shop: 0 } };
  for (const seed of [1, 2, 3]) {
    for (const kind of ["fixed", "broken"] as const) {
      const p = startScenario("google-pmax-feed-disapprovals", seed);
      const start = p.s.now.slice(0, 10);
      if (kind === "fixed") PLAYTHROUGHS["google-pmax-feed-disapprovals"]!.good(p);
      else p.days(15);
      // Days 6-13 of the run: the fixed products have been re-reviewed and serve again.
      for (const d of campaignRt(p.s, p.refs.campaign!).hist.slice(-10, -2)) {
        sum[kind].spend += d[1];
        sum[kind].value += d[5];
      }
      for (const r of p.s.stats) if (r.campaignId === p.refs.campaign && r.date > start && r.segment?.network === "SHOPPING") sum[kind].shop += r.metrics.spend ?? 0;
    }
  }
  const roas = (k: "fixed" | "broken") => sum[k].value / sum[k].spend;
  assert.ok(roas("fixed") > roas("broken") * 1.25, `fixed ROAS ${roas("fixed").toFixed(2)} vs still broken ${roas("broken").toFixed(2)}`);
  assert.ok(sum.fixed.shop > sum.broken.shop * 2.5, `Shopping spend after the fix ${sum.fixed.shop.toFixed(0)} vs ${sum.broken.shop.toFixed(0)}`);
  const bad = startScenario("google-pmax-feed-disapprovals", 1);
  PLAYTHROUGHS["google-pmax-feed-disapprovals"]!.bad(bad);
  const approved = finish(bad).checks.find((c) => c.id === "approved")!;
  assert.ok(approved.score < 0.5 && /3 deleted/.test(approved.detail), approved.detail);
});
