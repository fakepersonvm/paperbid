import { test } from "node:test";
import assert from "node:assert/strict";
import { searchCampaign, world } from "./test-helpers.ts";
import { apply, createWorkspace } from "../../core/engine.ts";
import { addDays, localDateOf } from "../../core/time.ts";
import { BILLING_TIME_ZONE } from "../spec/account.ts";

test("customer setup/update: time zone immutable, tracking template needs {lpurl}, account name mirrors", () => {
  const w = world();
  w.ok("google.customer.setup", { customerId: w.cid, businessName: "Northloop", skipGuidedFlow: true });
  assert.equal(w.err("google.customer.update", { customerId: w.cid, timeZone: "Europe/London" }).message, "You can't change the time zone after the account is created");
  assert.equal(w.err("google.customer.update", { customerId: w.cid, trackingTemplate: "https://track.example/?u=x" }).platformCode, "FIELD_ERROR.INVALID_VALUE");
  w.ok("google.customer.update", { customerId: w.cid, trackingTemplate: "https://track.example/?url={lpurl}", finalUrlSuffix: "utm_source=google&utm_medium=cpc", descriptiveName: "Northloop US", autoTaggingEnabled: false, contentSuitability: { inventoryType: "LIMITED" } });
  const c = w.q<{ descriptiveName: string; autoTaggingEnabled: boolean; contentSuitability: { inventoryType: string } }>("google.customer.get", { customerId: w.cid });
  assert.equal(c.descriptiveName, "Northloop US");
  assert.equal(w.s.accounts[w.cid]!.name, "Northloop US");
  assert.equal(c.autoTaggingEnabled, false);
  assert.equal(c.contentSuitability.inventoryType, "LIMITED");
  assert.equal(w.err("google.customer.update", { customerId: w.cid, finalUrlSuffix: "has space=1" }).field, "finalUrlSuffix");
});

test("customer.get works before any Google command and for unknown/meta accounts returns null", () => {
  const w = world();
  assert.equal(w.q<{ id: string } | null>("google.customer.get", { customerId: w.cid })!.id, w.cid);
  assert.equal(Object.keys(w.s.google.customers).length, 0, "queries never create customers");
  assert.equal(w.q("google.customer.get", { customerId: "000-000-0000" }), null);
  const e = w.err("google.campaign.create", { customerId: "000-000-0000", type: "SEARCH", name: "x", budget: { amount: 1 } });
  assert.equal(e.platformCode, "AUTHORIZATION_ERROR.USER_PERMISSION_DENIED");
  assert.equal(e.field, "customerId");
});

test("access: invite, duplicate, last admin protection, update, remove", () => {
  const w = world();
  w.ok("google.access.invite", { customerId: w.cid, email: "Ana@Agency.example", accessLevel: "STANDARD" });
  assert.equal(w.err("google.access.invite", { customerId: w.cid, email: "ana@agency.example", accessLevel: "ADMIN" }).platformCode, "CUSTOMER_USER_ACCESS_ERROR.INVALID_USER_ID");
  assert.equal(w.err("google.access.invite", { customerId: w.cid, email: "not-an-email", accessLevel: "ADMIN" }).field, "email");
  assert.equal(w.err("google.access.update", { customerId: w.cid, email: "you@paperbid.dev", accessLevel: "READ_ONLY" }).platformCode, "CUSTOMER_USER_ACCESS_ERROR.LAST_ADMIN_USER_OF_SERVING_CUSTOMER");
  assert.equal(w.err("google.access.remove", { customerId: w.cid, email: "you@paperbid.dev" }).platformCode, "CUSTOMER_USER_ACCESS_ERROR.LAST_ADMIN_USER_OF_SERVING_CUSTOMER");
  w.ok("google.access.update", { customerId: w.cid, email: "ana@agency.example", accessLevel: "ADMIN" });
  w.ok("google.access.remove", { customerId: w.cid, email: "ana@agency.example" });
  const a = w.q<{ users: Array<{ email: string }> }>("google.access.list", { customerId: w.cid });
  assert.deepEqual(a.users.map((u) => u.email), ["you@paperbid.dev"]);
  w.ok("google.access.setSecurity", { customerId: w.cid, require2sv: true });
});

test("billing: monthly invoicing not eligible, manual prepay adds funds, min $10, promotions", () => {
  const w = world();
  assert.match(w.err("google.billing.setup", { customerId: w.cid, setup: "MONTHLY_INVOICING" }).message, /isn't eligible for monthly invoicing/);
  w.ok("google.billing.setup", { customerId: w.cid, setup: "MANUAL" });
  assert.equal(w.err("google.billing.makePayment", { customerId: w.cid, amount: 5 }).platformCode, "BILLING_SETUP_ERROR.INVALID_PAYMENT_AMOUNT");
  const before = w.s.accounts[w.cid]!.balance;
  w.ok("google.billing.makePayment", { customerId: w.cid, amount: 250 });
  assert.equal(w.s.accounts[w.cid]!.balance, before + 250);
  const tx = w.q<Array<{ kind: string; amount: number }>>("google.billing.transactions", { customerId: w.cid });
  assert.equal(tx[0]!.kind, "MANUAL_PAYMENT");
  assert.equal(tx[0]!.amount, -250);
  assert.equal(w.err("google.billing.addPromotion", { customerId: w.cid, code: "FREEMONEY" }).field, "code");
  const p = w.ok<{ title: string }>("google.billing.addPromotion", { customerId: w.cid, code: "spend500get500" });
  assert.equal(p.title, "Spend $500, get $500 in ad credit");
  // Promotion dates are billing-page dates, so Pacific (spec BILLING_TIME_ZONE), not the account zone.
  assert.equal((p as unknown as { expiresAt: string }).expiresAt, addDays(localDateOf(w.s.now, BILLING_TIME_ZONE), 60));
  assert.match(w.err("google.billing.addPromotion", { customerId: w.cid, code: "SPEND400GET400" }).message, /already redeemed/);
  w.ok("google.billing.setup", { customerId: w.cid, setup: "AUTOMATIC" });
  assert.match(w.err("google.billing.makePayment", { customerId: w.cid, amount: 50 }).message, /outstanding balance/);
  const sum = w.q<{ setupLabel: string; paymentThreshold: number }>("google.billing.summary", { customerId: w.cid });
  assert.equal(sum.setupLabel, "Automatic payments");
  assert.equal(sum.paymentThreshold, 50);
});

test("advertiser verification and the Google tag", () => {
  const w = world();
  w.ok("google.verification.submit", { customerId: w.cid, legalName: "Northloop Outfitters LLC" });
  assert.equal(w.s.google.customers[w.cid]!.advertiserVerification.status, "UNDER_REVIEW");
  assert.match(w.err("google.verification.submit", { customerId: w.cid, legalName: "x" }).message, /already under review/);
  const t = w.ok<{ tagId: string; installed: boolean }>("google.tag.install", { customerId: w.cid, method: "GTM", coverage: 0.8 });
  assert.ok(t.tagId.startsWith("AW-"));
  assert.equal(w.s.google.customers[w.cid]!.googleTag.coverage, 0.8);
  assert.equal(w.err("google.tag.install", { customerId: w.cid, method: "EMAIL", developerEmail: "nope" }).field, "developerEmail");
});

test("enhanced conversions need customer data terms; consent mode needs the tag", () => {
  const w = world();
  assert.equal(w.err("google.measurement.update", { customerId: w.cid, enhancedConversions: { web: true, method: "GOOGLE_TAG" } }).platformCode, "USER_LIST_ERROR.ADVERTISER_TOS_NOT_ACCEPTED");
  assert.equal(w.err("google.measurement.update", { customerId: w.cid, consentMode: "ADVANCED" }).platformCode, "CONVERSION_ACTION_ERROR.TAG_NOT_INSTALLED");
  w.ok("google.customer.acceptCustomerDataTerms", { customerId: w.cid });
  assert.equal(w.err("google.measurement.update", { customerId: w.cid, enhancedConversions: { web: true } }).field, "enhancedConversions.method");
  w.ok("google.measurement.update", { customerId: w.cid, enhancedConversions: { web: true, method: "GOOGLE_TAG" } });
  w.ok("google.tag.install", { customerId: w.cid, method: "MANUAL" });
  w.ok("google.measurement.update", { customerId: w.cid, consentMode: "ADVANCED", consentRate: 0.6 });
  assert.equal(w.s.google.customers[w.cid]!.settings.consentMode.status, "ADVANCED");
});

test("suspended accounts are read-only", () => {
  const w = world();
  w.ok("google.customer.setup", { customerId: w.cid });
  w.s.google.customers[w.cid]!.status = "SUSPENDED";
  const e = w.err("google.campaign.create", { customerId: w.cid, type: "SEARCH", name: "x", budget: { amount: 5 } });
  assert.equal(e.code, "account_inactive");
});

test("change history: API actors are labelled; undo simple edits", () => {
  let s = createWorkspace({ seed: 3 });
  for (const c of [
    { type: "settings.update", payload: { chaosLevel: 0 } },
    { type: "brand.addFictional", payload: { templateId: "northloop" } },
    { type: "account.create", payload: { platform: "google", name: "A", brandId: "northloop" } },
  ]) s = apply(s, c).state;
  const cid = Object.keys(s.accounts)[0]!;
  const r = apply(s, { type: "google.campaign.create", payload: { customerId: cid, type: "SEARCH", name: "API made", budget: { amount: 9 } }, actor: "mcp" });
  assert.ok(r.ok);
  assert.equal(r.state.google.changeHistory.at(-1)!.clientType, "GOOGLE_ADS_API");
  const w = world();
  const sc = searchCampaign(w);
  w.ok("google.budget.update", { budgetId: sc.budgetId, amount: 80 });
  const ev = w.q<Array<{ id: string; summary: string }>>("google.changeHistory", { customerId: w.cid })[0]!;
  assert.equal(ev.summary, "Budget changed from $50.00/day to $80.00/day");
  w.ok("google.changeHistory.undo", { changeEventId: ev.id });
  assert.equal(w.s.google.budgets[sc.budgetId]!.amount, 50);
  assert.match(w.err("google.changeHistory.undo", { changeEventId: ev.id }).message, /changed since/);
  const create = w.q<Array<{ id: string; operation: string }>>("google.changeHistory", { customerId: w.cid, operation: "CREATE" })[0]!;
  assert.equal(w.err("google.changeHistory.undo", { changeEventId: create.id }).message, "This change can't be undone");
  w.ok("google.campaign.setStatus", { ids: [sc.id], status: "PAUSED" });
  const pause = w.q<Array<{ id: string }>>("google.changeHistory", { customerId: w.cid, resourceType: "CAMPAIGN" })[0]!;
  w.ok("google.changeHistory.undo", { changeEventId: pause.id });
  assert.equal(w.s.google.campaigns[sc.id]!.status, "ENABLED");
});

test("linked accounts and alerts", () => {
  const w = world();
  w.ok("google.linkedAccount.link", { customerId: w.cid, kind: "GA4", id: "312345678" });
  assert.equal(w.err("google.linkedAccount.link", { customerId: w.cid, kind: "GA4", id: "312345678" }).platformCode, "LIST_OPERATION_ERROR.DUPLICATE_VALUES");
  assert.equal(w.err("google.linkedAccount.link", { customerId: w.cid, kind: "YOUTUBE", id: "abc" }).field, "id");
  w.ok("google.linkedAccount.unlink", { customerId: w.cid, kind: "GA4", id: "312345678" });
  const { merchantId } = w.ok<{ merchantId: string }>("google.merchant.account.create", { name: "MC", businessName: "N", website: "https://northloop.example", requestLinkToCustomerId: w.cid });
  void merchantId;
  const alerts = w.q<Array<{ id: string; kind: string }>>("google.alerts.list", { customerId: w.cid });
  assert.equal(alerts[0]!.kind, "MERCHANT_CENTER_LINK_REQUEST");
  w.ok("google.alert.dismiss", { customerId: w.cid });
  assert.equal(w.q<unknown[]>("google.alerts.list", { customerId: w.cid }).length, 0);
});

test("financial services verification: submit, resolves after 3 days, then policy review passes FSV", async () => {
  const { advance } = await import("../../core/engine.ts");
  const w = world();
  w.ok("google.verification.submitFinancialServices", { customerId: w.cid, legalName: "Mesavane Home Lending LLC", regulator: "NMLS", licenseNumber: "123456" });
  assert.equal(w.s.google.customers[w.cid]!.financialServicesVerification!.status, "UNDER_REVIEW");
  assert.match(w.err("google.verification.submitFinancialServices", { customerId: w.cid, legalName: "x", regulator: "NMLS", licenseNumber: "1" }).message, /already under review/);
  const later = advance(w.s, 73);
  assert.equal(later.google.customers[w.cid]!.financialServicesVerification!.status, "VERIFIED");
  assert.ok(later.notifications.some((n) => n.title === "Financial services verification complete"));
});
