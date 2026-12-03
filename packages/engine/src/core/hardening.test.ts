// Review-finding regressions for the core engine: API strictness, advance() resilience,
// advanceIter, the cheap reject path, account.update spending limits and timezones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, advanceIter, apply, createWorkspace, findUnknownKey } from "./engine.ts";
import type { SimState } from "./types.ts";

function world(seed = 7) {
  let s: SimState = createWorkspace({ seed });
  const ok = <T = unknown>(type: string, payload: unknown, actor: "user" | "api" | "system" = "system"): T => {
    const r = apply<T>(s, { type, payload, actor });
    assert.equal(r.ok, true, `${type}: ${r.error?.message}`);
    s = r.state;
    return r.data as T;
  };
  ok("settings.update", { chaosLevel: 0 });
  ok("brand.addFictional", { templateId: "northloop" });
  const meta = ok<{ id: string }>("account.create", { platform: "meta", name: "M", brandId: "northloop", startingFunds: 5000 }).id;
  const google = ok<{ id: string }>("account.create", { platform: "google", name: "G", brandId: "northloop", startingFunds: 5000 }).id;
  return { get s() { return s; }, set s(v) { s = v; }, ok, meta, google };
}

test("findUnknownKey walks objects and arrays", () => {
  assert.deepEqual(findUnknownKey({ a: 1, b: { c: 2, d: 3 } }, { a: 1, b: { c: 2 } }, []), ["b", "d"]);
  assert.deepEqual(findUnknownKey({ xs: [{ a: 1 }, { a: 1, z: 2 }] }, { xs: [{ a: 1 }, { a: 1 }] }, []), ["xs", "1", "z"]);
  assert.equal(findUnknownKey({ a: undefined }, {}, []), null);
  assert.equal(findUnknownKey({ a: 1 }, { a: 1, b: 2 }, []), null, "defaults added by the schema are fine");
});

test("API/CLI/MCP callers get platform-shaped errors for unknown fields instead of a silent no-op", () => {
  const w = world();
  const before = w.s;
  const meta = apply(before, { type: "account.update", payload: { accountId: w.meta, nmae: "typo" }, actor: "api" });
  assert.equal(meta.ok, false);
  assert.equal(meta.error!.field, "nmae");
  const g = apply(before, { type: "google.customer.setup", payload: { customerId: w.google, bogusField: 1 }, actor: "mcp" });
  assert.equal(g.ok, false);
  assert.equal(g.error!.code, "invalid_parameter");
  assert.match(g.error!.message, /Unknown name "bogusField"/);
  assert.equal(g.error!.platformCode, "INVALID_ARGUMENT");
  const m = apply(before, { type: "meta.adAccount.setSpendingLimit", payload: { accountId: w.meta, action: "change", amount: 500, budgett: 5 }, actor: "cli" });
  assert.equal(m.ok, false);
  assert.match(m.error!.message, /^\(#100\) Param budgett/);
  assert.equal(m.error!.platformCode, 100);
  // Failed attempts are logged; the rest of the state is shared, not cloned, and the input is untouched.
  assert.equal(m.state.log.length, before.log.length + 1);
  assert.equal(before.log.length, w.s.log.length);
  assert.equal(m.state.meta, before.meta);
  // The web UI (actor "user") keeps the lenient behavior.
  assert.equal(apply(before, { type: "account.update", payload: { accountId: w.meta, name: "ok", extra: 1 }, actor: "user" }).ok, true);
});

test("account.update spendCap on Meta goes through the account spending limit rules and notifications", () => {
  const w = world();
  // Prepaid (paper money) Meta accounts can't have a spending limit, like on Meta.
  assert.equal(apply(w.s, { type: "account.update", payload: { accountId: w.meta, spendCap: 333 }, actor: "api" }).error?.title, "Not available for prepaid accounts");
  w.ok("meta.billing.addPaymentMethod", { accountId: w.meta, type: "credit_card", last4: "4242", expires: "12/29", makePrimary: true });
  w.ok("meta.billing.setPaymentModel", { accountId: w.meta, model: "automatic" });
  // No fixed minimum (Meta documents none); the limit can't be below what's been spent since the last reset.
  w.s.accounts[w.meta]!.amountSpent = 120;
  const low = apply(w.s, { type: "account.update", payload: { accountId: w.meta, spendCap: 50 }, actor: "api" });
  assert.equal(low.ok, false, "below the amount already spent");
  w.s.accounts[w.meta]!.amountSpent = 0;
  w.ok("account.update", { accountId: w.meta, spendCap: 333 });
  assert.equal(w.s.meta.accounts[w.meta]!.spendingLimit, 333);
  assert.equal(w.s.accounts[w.meta]!.spendCap, 333);
  w.ok("account.update", { accountId: w.meta, spendCap: null });
  assert.equal(w.s.accounts[w.meta]!.spendCap, null);
  assert.equal(w.s.meta.accounts[w.meta]!.spendingLimit, null);
  // Google keeps the simple core cap.
  w.ok("account.update", { accountId: w.google, spendCap: 250 });
  assert.equal(w.s.accounts[w.google]!.spendCap, 250);
});

test("account.create validates the time zone (display only)", () => {
  const w = world();
  assert.equal(apply(w.s, { type: "account.create", payload: { platform: "meta", name: "X", brandId: "northloop", timezone: "Mars/Olympus" } }).ok, false);
  assert.equal(apply(w.s, { type: "account.create", payload: { platform: "meta", name: "X", brandId: "northloop", timezone: "Europe/London" } }).ok, true);
});

test("a system tick that throws is skipped with one notification; the clock keeps moving", () => {
  const w = world();
  // Corrupt a brand the way the old brand.add allowed (funnel without steps).
  const s = structuredClone(w.s);
  (s.brands.northloop as { funnel: unknown }).funnel = { purchaseRate: 5 };
  (s.brands.northloop as { creatives: unknown }).creatives = { images: 5 };
  const after = advance(s, 48);
  assert.equal(after.now > s.now, true);
  const errs = after.notifications.filter((n) => n.title === "Simulation error");
  assert.ok(errs.length <= 6, `deduped per system per day: ${errs.length}`);
});

test("advanceIter yields per day and ends in the same state as advance()", () => {
  const w = world();
  const direct = advance(w.s, 60);
  const it = advanceIter(w.s, 60, { chunkHours: 24 });
  const seen: number[] = [];
  let last: SimState | null = null;
  for (const p of it) {
    seen.push(p.hoursDone);
    last = p.state;
  }
  assert.deepEqual(seen, [24, 48, 60]);
  assert.deepEqual(JSON.parse(JSON.stringify(last)), JSON.parse(JSON.stringify(direct)));
});
