import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./test-helpers.ts";
import { isPrepaid } from "../model.ts";
import * as metaNs from "../index.ts";

test("prepaid Meta accounts record 'Funds added' (prepaid_funding) rows on account.create and account.addFunds", () => {
  const w = world();
  const s0 = w.s.meta.accounts[w.accountId]!;
  assert.ok(isPrepaid(s0));
  assert.equal(typeof metaNs.isPrepaid, "function");
  const opening = s0.billing.transactions.filter((t) => t.kind === "prepaid_funding");
  assert.equal(opening.length, 1);
  assert.equal(opening[0]!.amount, 10_000);
  assert.equal(opening[0]!.status, "paid");
  assert.match(opening[0]!.id, /^\d+-\d{7}$/);
  assert.equal(opening[0]!.description, "Opening paper money");

  w.ok("account.addFunds", { accountId: w.accountId, amount: 2500 });
  const rows = w.s.meta.accounts[w.accountId]!.billing.transactions.filter((t) => t.kind === "prepaid_funding");
  assert.deepEqual(rows.map((r) => r.amount), [2500, 10_000]);
  const funded = rows.reduce((a, r) => a + r.amount, 0);
  const acct = w.s.accounts[w.accountId]!;
  assert.equal(funded, acct.balance + acct.amountSpent);
});

test("threshold-billed Meta accounts get no prepaid_funding rows from addFunds", () => {
  const w = world();
  w.ok("meta.billing.addPaymentMethod", { accountId: w.accountId, type: "credit_card", label: "Visa", last4: "4242", expires: "12/29", makePrimary: true });
  assert.equal(isPrepaid(w.s.meta.accounts[w.accountId]!), false);
  w.ok("account.addFunds", { accountId: w.accountId, amount: 100 });
  assert.equal(w.s.meta.accounts[w.accountId]!.billing.transactions.filter((t) => t.kind === "prepaid_funding").length, 1, "only the opening row");
});
