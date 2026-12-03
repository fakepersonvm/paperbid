// OWNER: meta delivery team. Billing: threshold and monthly charges, payment failures, the threshold
// ladder, and account spending limit notifications.
//
// Meta (Business Help Center, verified 2026-11): with automatic payments you're charged when spend
// reaches your billing threshold and on your monthly billing date; new accounts start with a low
// threshold that rises after successful payments; a failed payment stops delivery until the balance
// is paid ("Account unsettled"). https://www.facebook.com/business/help/716180208457684
// Prepaid funds (manual payments) are deducted as ads run, with no threshold charges.
// Chaos billing_hold incidents defer charges (banner only); they never stop delivery or double charge.

import type { Ctx, SimState } from "../../core/types.ts";
import type { ISODate } from "../../core/time.ts";
import type { MetaAdAccountSettings, MetaBillingTransaction } from "../types.ts";
import { BILLING } from "../spec/tools.ts";
import { formatMoney, isPrepaid, newMetaId } from "../model.ts";
import { isBillingHold } from "../../chaos/index.ts";
import { addDays, hoursBetween, r2 } from "./util.ts";
import { setIssue, clearIssue } from "./issues.ts";
import { accountDate } from "../../core/clock.ts";

const MAX_TX = 500;

function primaryMethod(s: MetaAdAccountSettings) {
  return s.billing.paymentMethods.find((m) => m.isPrimary) ?? s.billing.paymentMethods[0] ?? null;
}

export { isPrepaid, recordPrepaidFunding } from "../model.ts";

function pushTx(s: MetaAdAccountSettings, tx: MetaBillingTransaction) {
  s.billing.transactions.unshift(tx);
  if (s.billing.transactions.length > MAX_TX) s.billing.transactions.length = MAX_TX;
}

function txId(draft: SimState, ctx: Ctx): string {
  return `${newMetaId(draft, ctx, "transaction")}-${String(1_000_000 + ctx.nextId("meta:txSuffix")).slice(-7)}`;
}

function charge(draft: SimState, ctx: Ctx, s: MetaAdAccountSettings, kind: "threshold_charge" | "monthly_charge", today: ISODate): void {
  const pm = primaryMethod(s);
  const amount = r2(s.billing.unbilledSpend);
  if (!pm || amount <= 0) return;
  const lastPaid = s.billing.transactions.find((t) => t.status === "paid" && (t.kind === "threshold_charge" || t.kind === "monthly_charge"));
  const periodFrom = lastPaid?.periodTo ?? accountDate(draft, s.accountId, s.createdAt);
  const acct = draft.accounts[s.accountId];
  if (pm.simulateFailure) {
    pushTx(s, { id: txId(draft, ctx), at: ctx.now, kind, amount, status: "failed", paymentMethodId: pm.id, periodFrom, periodTo: today });
    s.billing.failedPayment = { amount, at: ctx.now };
    if (acct && acct.status === "active") acct.status = "unsettled";
    setIssue(s.accountQuality, {
      code: "PAYMENT_FAILED",
      severity: "error",
      title: "Payment failed",
      message: `We couldn't charge your ${pm.label} for ${formatMoney(amount)}. Your ads have stopped running. Pay your balance or update your payment method to continue.`,
      source: "delivery",
      createdAt: ctx.now,
      fix: { label: "Pay now", command: "meta.billing.payNow", payload: { accountId: s.accountId } },
    });
    ctx.notify({ platform: "meta", accountId: s.accountId, severity: "error", title: "Payment failed", body: `Your payment of ${formatMoney(amount)} for ad account ${acct?.name ?? s.accountId} failed. Your ads won't run until you pay your outstanding balance.`, ref: { kind: "account", id: s.accountId } });
    return;
  }
  pushTx(s, { id: txId(draft, ctx), at: ctx.now, kind, amount, status: "paid", paymentMethodId: pm.id, periodFrom, periodTo: today });
  s.billing.unbilledSpend = 0;
  if (kind === "threshold_charge") {
    const paid = s.billing.transactions.filter((t) => t.kind === "threshold_charge" && t.status === "paid").length;
    const step = Math.min(BILLING.thresholdLadderUSD.length - 1, Math.floor(paid / BILLING.chargesPerStep));
    if (step > s.billing.thresholdLadderStep) {
      s.billing.thresholdLadderStep = step;
      s.billing.threshold = BILLING.thresholdLadderUSD[step]!;
    }
  }
  ctx.notify({ platform: "meta", accountId: s.accountId, severity: "info", title: "Payment receipt", body: `You were charged ${formatMoney(amount)} for ads in ${acct?.name ?? s.accountId} (${pm.label}).`, ref: { kind: "account", id: s.accountId } });
}

/** Accrue spend; charge when the billing threshold is reached. */
export function accrueSpend(draft: SimState, ctx: Ctx, s: MetaAdAccountSettings, amount: number, today: ISODate) {
  if (amount <= 0 || isPrepaid(s)) return;
  s.billing.unbilledSpend = r2(s.billing.unbilledSpend + amount);
  if (s.billing.failedPayment) return;
  if (s.billing.unbilledSpend >= s.billing.threshold && !isBillingHold(draft, "meta")) charge(draft, ctx, s, "threshold_charge", today);
}

/** Hourly billing upkeep: deferred threshold charges after a hold, automatic retries of failed payments. */
export function billingHourly(draft: SimState, ctx: Ctx, s: MetaAdAccountSettings, today: ISODate) {
  const b = s.billing;
  if (isPrepaid(s)) {
    if (b.unbilledSpend > 0) b.unbilledSpend = 0;
    return;
  }
  if (b.failedPayment) {
    const pm = primaryMethod(s);
    // Paid manually (commands cleared it) or the payment method was fixed: retry automatically every 24h.
    if (pm && !pm.simulateFailure && hoursBetween(b.failedPayment.at, ctx.now) >= BILLING.failedPaymentRetryHours && !isBillingHold(draft, "meta")) {
      b.failedPayment = null;
      clearIssue(s.accountQuality, "PAYMENT_FAILED");
      charge(draft, ctx, s, "threshold_charge", today);
      if (!b.failedPayment) {
        const acct = draft.accounts[s.accountId];
        if (acct && acct.status === "unsettled" && acct.balance > 0) acct.status = "active";
      }
    }
    return;
  }
  clearIssue(s.accountQuality, "PAYMENT_FAILED");
  if (b.unbilledSpend >= b.threshold && !isBillingHold(draft, "meta")) charge(draft, ctx, s, "threshold_charge", today);
}

/** Daily: monthly bill on the billing date. */
export function billingDaily(draft: SimState, ctx: Ctx, s: MetaAdAccountSettings, today: ISODate) {
  if (isPrepaid(s)) return;
  const b = s.billing;
  if (b.nextBillDate && b.nextBillDate <= today) {
    if (b.unbilledSpend > 0 && !b.failedPayment && !isBillingHold(draft, "meta")) charge(draft, ctx, s, "monthly_charge", today);
    let next = b.nextBillDate;
    while (next <= today) next = addDays(next, 30);
    b.nextBillDate = next;
  }
}

/** Account spending limit notifications at 90% and 100% (once per limit/baseline). */
export function spendingLimitNotices(draft: SimState, ctx: Ctx, s: MetaAdAccountSettings) {
  const acct = draft.accounts[s.accountId];
  if (!acct) return;
  // Keep the Billing view and the delivery cap in sync if the core cap was set some other way
  // (older workspaces, direct state edits): the Meta limit counts spend since the last reset.
  if (acct.spendCap === null) {
    if (s.spendingLimit !== null) s.spendingLimit = null;
    return;
  }
  const derived = Math.round((acct.spendCap - s.spendingLimitBaseline) * 100) / 100;
  if (s.spendingLimit === null || Math.abs(s.spendingLimit - derived) > 0.005) s.spendingLimit = Math.max(0, derived);
  const spent = acct.amountSpent - s.spendingLimitBaseline;
  // Delivery stops a cent or so short of the cap (no partial impressions), which still counts as reached.
  const reached = spent >= s.spendingLimit - 0.01;
  const key = `meta:dlv:sl:${s.accountId}:${Math.round(acct.spendCap * 100)}`;
  const level = draft.counters[key] ?? 0;
  if (reached && level < 2) {
    draft.counters[key] = 2;
    ctx.notify({ platform: "meta", accountId: s.accountId, severity: "error", title: "Account spending limit reached", body: `Your ads stopped running because ${acct.name} reached its account spending limit of ${formatMoney(s.spendingLimit)}. Change, reset or remove the limit to keep advertising.`, ref: { kind: "account", id: s.accountId } });
  } else if (spent >= s.spendingLimit * 0.9 && level < 1) {
    draft.counters[key] = 1;
    ctx.notify({ platform: "meta", accountId: s.accountId, severity: "warning", title: "You're close to your account spending limit", body: `${acct.name} has spent ${formatMoney(spent)} of its ${formatMoney(s.spendingLimit)} account spending limit. Your ads will stop when the limit is reached.`, ref: { kind: "account", id: s.accountId } });
  }
}
