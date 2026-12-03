// Run: node --test apps/web/src/lib/meta/billing.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, createWorkspace, FICTIONAL_BRANDS, type SimState } from "@paperbid/engine";
import { isPrepaidAccount, prepaidLedger } from "./billing.ts";

function setup(): { s: SimState; acct: string } {
  let s = createWorkspace({ seed: 11 });
  const b = apply<{ id: string }>(s, { type: "brand.addFictional", payload: { templateId: FICTIONAL_BRANDS[0]!.id } });
  assert.ok(b.ok, b.error?.message);
  s = b.state;
  const brandId = Object.keys(s.brands)[0]!;
  const a = apply<{ id: string }>(s, { type: "account.create", payload: { platform: "meta", name: "Paper", brandId, startingFunds: 10_000 } });
  assert.ok(a.ok, a.error?.message);
  return { s: a.state, acct: Object.keys(a.state.accounts)[0]! };
}

test("new Meta paper-money accounts are prepaid (engine meta.isPrepaid)", () => {
  const { s, acct } = setup();
  assert.equal(isPrepaidAccount(s.meta.accounts[acct]), true);
  assert.equal(isPrepaidAccount(undefined), true);
  const card = structuredClone(s.meta.accounts[acct]!);
  card.billing.paymentModel = "automatic";
  card.billing.paymentMethods = [{ ...(card.billing.paymentMethods[0] ?? {}), id: "pm1", type: "credit_card", isPrimary: true } as (typeof card.billing.paymentMethods)[number]];
  assert.equal(isPrepaidAccount(card), false);
});

test("prepaid ledger uses the engine's prepaid_funding rows, labelled with their description", () => {
  const { s: s0, acct } = setup();
  const r = apply(s0, { type: "account.addFunds", payload: { accountId: acct, amount: 250 } });
  assert.ok(r.ok, r.error?.message);
  const funding = r.state.meta.accounts[acct]!.billing.transactions.filter((t) => t.kind === "prepaid_funding");
  assert.equal(funding.length, 2, "engine records opening funds and Add funds");
  const rows = prepaidLedger(r.state, acct);
  assert.deepEqual(
    rows.map((x) => [x.id, x.label, x.amount]),
    [
      [funding.find((t) => t.description)!.id, "Funds added (opening paper money)", 10_000],
      [funding.find((t) => !t.description)!.id, "Funds added", 250],
    ],
  );
});

test("accounts from before engine funding rows still get an opening row", () => {
  const { s: s0, acct } = setup();
  const s = structuredClone(s0);
  // An older workspace: no prepaid_funding rows for the opening balance, log trimmed.
  s.meta.accounts[acct]!.billing.transactions = [];
  s.log = [];
  const rows = prepaidLedger(s, acct);
  assert.deepEqual(rows.map((x) => [x.label, x.amount, x.balanceAfter]), [["Funds added (opening paper money)", 10_000, 10_000]]);
});

test("prepaid ledger shows the opening funds and reconciles to the balance", () => {
  const { s: s0, acct } = setup();
  const r = apply(s0, { type: "account.addFunds", payload: { accountId: acct, amount: 250 } });
  assert.ok(r.ok, r.error?.message);
  const s = structuredClone(r.state);
  // Simulate two days of delivery the way chargeAccount() would.
  for (const [date, spend] of [
    ["2026-12-01", 40.5],
    ["2026-12-02", 59.25],
  ] as const) {
    s.stats.push({ date, platform: "meta", accountId: acct, campaignId: "c1", groupId: "g1", adId: "a1", metrics: { spend } });
    s.accounts[acct]!.balance -= spend;
    s.accounts[acct]!.amountSpent += spend;
  }
  const rows = prepaidLedger(s, acct);
  assert.equal(rows[0]!.label, "Funds added (opening paper money)");
  assert.equal(rows[0]!.amount, 10_000);
  assert.ok(rows.some((x) => x.kind === "funds_added" && x.amount === 250));
  assert.deepEqual(
    rows.filter((x) => x.kind === "ad_spend").map((x) => x.amount),
    [-40.5, -59.25],
  );
  const last = rows.at(-1)!;
  assert.equal(last.balanceAfter, Math.round(s.accounts[acct]!.balance * 100) / 100);
  const sum = Math.round(rows.reduce((a, x) => a + x.amount, 0) * 100) / 100;
  assert.equal(sum, last.balanceAfter);
});

test("ledger folds funding the bounded log has dropped into the opening row", () => {
  const { s: s0, acct } = setup();
  const s = structuredClone(s0);
  s.log = [];
  const rows = prepaidLedger(s, acct);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.amount, 10_000);
  assert.equal(rows[0]!.balanceAfter, 10_000);
});
