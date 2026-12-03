// OWNER: google-delivery. Billing > Transactions ledger: month-to-date COST row accrues as spend happens, automatic
// payments at the threshold, and a running balance (previous balance + amount) that reconciles
// (https://support.google.com/google-ads/answer/2375375, verified 2026-11).
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance } from "../../core/engine.ts";
import { addSearchCampaign, workspaceWithGoogle } from "./fixtures.ts";

test("transactions: month-to-date cost row, payments and a running balance that equals the sum of amounts", () => {
  // A Pacific-time account, so its report dates and the (always Pacific) billing months line up exactly.
  const { state, customerId } = workspaceWithGoogle({ seed: 51, timezone: "America/Los_Angeles" });
  addSearchCampaign(state, customerId, { budget: 60, bidding: "MAXIMIZE_CLICKS" });
  // The workspace starts on Nov 30: run into mid-December so a month closes and a new month accrues.
  let s = advance(state, 24 * 12 + 5);
  const c = s.google.customers[customerId]!;
  const txns = c.billing.transactions;
  assert.ok(txns.some((t) => t.kind === "AUTOMATIC_PAYMENT"), "threshold payments happened");
  // Time order and running balance.
  let bal = 0;
  for (let i = 0; i < txns.length; i++) {
    if (i) assert.ok(txns[i]!.at >= txns[i - 1]!.at, "transactions are in time order");
    bal = Math.round((bal + txns[i]!.amount) * 100) / 100;
    assert.equal(txns[i]!.balanceAfter, bal, `row ${i} (${txns[i]!.kind}) balance`);
  }
  // Without promotions, the balance is what's owed: costs not yet paid.
  assert.equal(bal, Math.round(c.billing.unbilledCost * 100) / 100);
  // Cost rows match base-row spend per month, and the current month's row is month-to-date.
  const spendIn = (month: string) => Math.round(s.stats.filter((r) => r.platform === "google" && r.accountId === customerId && (r.keys?.grain ?? "base") === "base" && !r.segment && r.date.startsWith(month)).reduce((a, r) => a + (r.metrics.spend ?? 0), 0) * 100) / 100;
  const costs = txns.filter((t) => t.kind === "COST");
  const nov = costs.find((t) => t.description.endsWith("Nov 1 - 30"));
  assert.ok(nov, "November cost document");
  assert.equal(nov!.amount, spendIn("2026-11"));
  const dec = costs.at(-1)!;
  assert.match(dec.description, /Dec 1 - 12$/);
  // Month-to-date includes the hours not yet flushed to report rows (the current hour).
  assert.ok(dec.amount >= spendIn("2026-12") && dec.amount - spendIn("2026-12") < 60);
  assert.equal(Math.round((nov!.amount + dec.amount) * 100) / 100, Math.round(s.accounts[customerId]!.amountSpent * 100) / 100);
  // The cost row keeps growing hour by hour, staying the latest cost entry.
  s = advance(s, 6);
  const dec2 = s.google.customers[customerId]!.billing.transactions.filter((t) => t.kind === "COST").at(-1)!;
  assert.equal(dec2.id, dec.id);
  assert.ok(dec2.amount > dec.amount);
});

test("billing pages use Pacific time whatever the account time zone: monthly cost documents close at Pacific midnight", () => {
  // A UTC account: reports use UTC dates, but Google's billing pages only show Pacific time (answer 17006726).
  const { state, customerId } = workspaceWithGoogle({ seed: 51 });
  addSearchCampaign(state, customerId, { budget: 60, bidding: "MAXIMIZE_CLICKS" });
  // Nov 30 09:00 UTC + 24h + 5h = Dec 1 14:00 UTC = Dec 1 06:00 PST: December has started in both zones.
  const s = advance(state, 29);
  const c = s.google.customers[customerId]!;
  const costs = c.billing.transactions.filter((t) => t.kind === "COST");
  const nov = costs.find((t) => t.description.endsWith("Nov 1 - 30"))!;
  const dec = costs.at(-1)!;
  assert.ok(nov && dec !== nov, "a closed November document and a December month-to-date row");
  assert.match(dec.description, /Dec 1 - 1$/);
  const spendUtc = (month: string) => Math.round(s.stats.filter((r) => r.platform === "google" && r.accountId === customerId && (r.keys?.grain ?? "base") === "base" && !r.segment && r.date.startsWith(month)).reduce((a, r) => a + (r.metrics.spend ?? 0), 0) * 100) / 100;
  // November in Pacific time runs to Dec 1 08:00 UTC, so it holds more than the UTC-dated November report rows.
  assert.ok(nov.amount > spendUtc("2026-11"), `Nov PT ${nov.amount} > Nov UTC ${spendUtc("2026-11")}`);
  assert.equal(Math.round((nov.amount + dec.amount) * 100) / 100, Math.round(s.accounts[customerId]!.amountSpent * 100) / 100, "nothing lost or double counted");
});

test("promotions expire at Pacific midnight, not the account's midnight: a Tokyo account earns no credit from spend after the Pacific expiry date", () => {
  // Tokyo midnight comes ~17 hours before Pacific midnight, so the account's daily run on the day after the expiry date
  // lands mid-morning Pacific time. Spend between Pacific midnight and then must not count toward the promotion.
  const { state, customerId } = workspaceWithGoogle({ seed: 51, timezone: "Asia/Tokyo" });
  addSearchCampaign(state, customerId, { budget: 400, bidding: "MAXIMIZE_CLICKS" });
  // Nov 30 09:00 UTC = Nov 30 01:00 PST. The promotion's last (Pacific) day is Nov 30.
  state.google.customers[customerId]!.billing.promotions.push({ id: "promo_t", title: "Spend $X, get $100", requiredSpend: 1e9, credit: 100, spendProgress: 0, status: "IN_PROGRESS", expiresAt: "2026-11-30" });
  // Through the hour starting Dec 1 07:00 UTC, the last Pacific hour of Nov 30.
  let s = advance(state, 23);
  let p = s.google.customers[customerId]!.billing.promotions[0]!;
  assert.equal(p.status, "IN_PROGRESS");
  assert.ok(p.spendProgress > 0, "spend before the expiry counts");
  // Any further spend would meet the requirement.
  p.requiredSpend = p.spendProgress + 0.01;
  const progress = p.spendProgress;
  const spentBefore = s.accounts[customerId]!.amountSpent;
  // First hour of Dec 1 Pacific: expired right away, not at the next Tokyo midnight.
  s = advance(s, 1);
  p = s.google.customers[customerId]!.billing.promotions[0]!;
  assert.equal(p.status, "EXPIRED");
  // On past the account's next local midnight (Dec 2 00:00 JST = Dec 1 15:00 UTC), when the daily run credits promotions.
  s = advance(s, 10);
  p = s.google.customers[customerId]!.billing.promotions[0]!;
  assert.ok(s.accounts[customerId]!.amountSpent > spentBefore, "the account kept spending after the expiry");
  assert.equal(p.status, "EXPIRED");
  assert.equal(p.spendProgress, progress, "spend after the Pacific expiry date doesn't count");
  assert.ok(!s.google.customers[customerId]!.billing.transactions.some((t) => t.kind === "PROMOTION_CREDIT"), "no promotional credit");
});

test("a promotion that met its spend by the Pacific expiry date is still credited at the account's next daily run", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 51, timezone: "Asia/Tokyo" });
  addSearchCampaign(state, customerId, { budget: 400, bidding: "MAXIMIZE_CLICKS" });
  state.google.customers[customerId]!.billing.promotions.push({ id: "promo_t", title: "Spend $1, get $100", requiredSpend: 1, credit: 100, spendProgress: 0, status: "IN_PROGRESS", expiresAt: "2026-11-30" });
  const s = advance(state, 33);
  const p = s.google.customers[customerId]!.billing.promotions[0]!;
  assert.equal(p.status, "EARNED");
  assert.ok(s.google.customers[customerId]!.billing.transactions.some((t) => t.kind === "PROMOTION_CREDIT"));
});
