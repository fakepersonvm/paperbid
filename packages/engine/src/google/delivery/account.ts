// OWNER: google-delivery. Account-level daily/hourly jobs: billing (automatic payments at the payment threshold or
// 30 days, threshold ladder, monthly cost documents, manual prepay depletion, payment issues during billing_hold
// incidents, promotions), advertiser verification requests, Google tag detection, conversion action tracking status,
// user list (audience) sizes, and account alerts (budget limited, out of funds, conversion tracking).
// Sources: payment threshold https://support.google.com/google-ads/answer/2375375 (spec PAYMENT_SETTINGS), advertiser
// verification https://support.google.com/adspolicy/answer/9703665 (spec ADVERTISER_VERIFICATION), conversion status
// (spec CONVERSION_TRACKING_STATUS). Verified 2026-11.

import { addHours, type ISODate } from "../../core/time.ts";
import type { Ctx, SimState } from "../../core/types.ts";
import { isBillingHold } from "../../chaos/index.ts";
import { PAYMENT_SETTINGS, ADVERTISER_VERIFICATION, BILLING_TIME_ZONE } from "../spec/account.ts";
import { CONVERSION_SOURCES } from "../spec/conversions.ts";
import { SIM_LIMITS } from "../spec/limits.ts";
import { USER_LIST_RULES } from "../spec/targeting.ts";
import { googleId, formatMoney } from "../model.ts";
import type { GoogleBillingTransaction, GoogleCustomer } from "../types.ts";
import { alertOnce } from "./alerts.ts";
import { campaignRt, customerRt, daysInMonth, r2, unit } from "./util.ts";
import { accountDate } from "../../core/clock.ts";
import { localDateOf, wallTime } from "../../core/time.ts";

const idCtx = (draft: SimState) => ({
  nextId(key: string) {
    const n = (draft.counters[key] ?? 0) + 1;
    draft.counters[key] = n;
    return n;
  },
});

function addTxn(draft: SimState, c: GoogleCustomer, t: Omit<GoogleBillingTransaction, "id" | "at" | "documentId"> & { documentId?: string | null }) {
  const id = googleId(idCtx(draft), "transaction");
  c.billing.transactions.push({ id, at: draft.now, documentId: t.documentId ?? `${id.slice(-4)}-${id.slice(0, 4)}-${id.slice(-8, -4)}`, ...t });
  if (c.billing.transactions.length > SIM_LIMITS.maxBillingTransactions) c.billing.transactions.splice(0, c.billing.transactions.length - SIM_LIMITS.maxBillingTransactions);
}

/** A promotion's last day is a billing-page (Pacific) date: it expires when the Pacific day after it starts, whatever
 * the account's time zone. Spend from then on doesn't count toward it (serve.ts recordSpend). */
export function promotionOpen(p: { expiresAt: ISODate }, at: string): boolean {
  return localDateOf(at, BILLING_TIME_ZONE) <= p.expiresAt;
}

function expirePromotion(p: GoogleCustomer["billing"]["promotions"][number], now: string): void {
  if (p.status === "IN_PROGRESS" && p.spendProgress < p.requiredSpend && !promotionOpen(p, now)) p.status = "EXPIRED";
}

/** Hourly billing checks (payment issues follow account balance and chaos billing_hold). */
export function billingHourly(draft: SimState, ctx: Ctx, c: GoogleCustomer): void {
  const acct = draft.accounts[c.id];
  if (!acct) return;
  // Promotions expire at Pacific midnight, not at the account's local midnight (accountDaily): an account ahead of
  // Pacific time (Asia/Tokyo) would otherwise keep a promotion open for hours past its last billing day. A promotion
  // that met its spend requirement in time is credited at the account's next daily run.
  for (const p of c.billing.promotions) expirePromotion(p, draft.now);
  const rt = customerRt(draft, c.id);
  const hold = isBillingHold(draft, "google");
  if (acct.balance <= 0 || acct.status === "unsettled") {
    if (!c.billing.issue || (c.billing.issue.kind !== "PREPAY_BALANCE_DEPLETED" && c.billing.issue.kind !== "PAYMENT_DECLINED")) {
      c.billing.issue = { kind: c.billing.setup === "MANUAL" ? "PREPAY_BALANCE_DEPLETED" : "PAYMENT_DECLINED", since: draft.now };
      alertOnce(draft, ctx, c.id, "funds", 1, {
        severity: "CRITICAL",
        kind: c.billing.setup === "MANUAL" ? "PREPAY_BALANCE_DEPLETED" : "PAYMENT_DECLINED",
        title: c.billing.setup === "MANUAL" ? "Your ads stopped running because your account balance is $0.00" : "Your ads stopped running: your payment was declined",
        body: "Add funds to your account (Billing > Summary) to start running your ads again.",
        ref: { kind: "billing", id: c.id },
      }, "error");
    }
  } else if (hold) {
    if (!c.billing.issue && c.billing.setup !== "MANUAL") {
      c.billing.issue = { kind: "PAYMENT_DECLINED", since: draft.now };
      if (!rt.billingHoldNotified) {
        rt.billingHoldNotified = true;
        addTxn(draft, c, { kind: "FAILED_PAYMENT", description: `Payment declined: ${c.billing.paymentMethod?.label ?? "payment method"} •••• ${c.billing.paymentMethod?.last4 ?? "0000"}`, amount: 0, balanceAfter: r2(c.billing.unbilledCost) });
        alertOnce(draft, ctx, c.id, "declined", 1, { severity: "WARNING", kind: "PAYMENT_DECLINED", title: "Your payment was declined", body: "We'll retry automatically. Update your payment method in Billing > Settings to avoid interruptions.", ref: { kind: "billing", id: c.id } }, "warning");
      }
    }
  } else if (c.billing.issue && (c.billing.issue.kind === "PREPAY_BALANCE_DEPLETED" || c.billing.issue.kind === "PAYMENT_DECLINED")) {
    c.billing.issue = null;
    rt.billingHoldNotified = false;
  }
  accrueMonthCost(draft, c);
  // Automatic payments: charge at the threshold or 30 days after the last payment.
  if (c.billing.setup === "AUTOMATIC" && !hold && c.billing.unbilledCost > 0) {
    const days = rt.lastPaymentAt ? (Date.parse(draft.now) - Date.parse(rt.lastPaymentAt)) / 86_400_000 : (Date.parse(draft.now) - Date.parse(c.createdAt)) / 86_400_000;
    if (c.billing.unbilledCost >= c.billing.paymentThreshold || days >= PAYMENT_SETTINGS.billingCycleDays) {
      const amt = r2(c.billing.unbilledCost);
      addTxn(draft, c, { kind: "AUTOMATIC_PAYMENT", description: `Automatic payment: ${c.billing.paymentMethod?.label ?? "Paper money card"} •••• ${c.billing.paymentMethod?.last4 ?? "0000"}`, amount: -amt, balanceAfter: 0 });
      c.billing.unbilledCost = 0;
      rt.lastPaymentAt = draft.now;
      const ladder = PAYMENT_SETTINGS.thresholdLadder;
      rt.thresholdStep = Math.min(ladder.length - 1, rt.thresholdStep + 1);
      c.billing.paymentThreshold = Math.max(c.billing.paymentThreshold, ladder[rt.thresholdStep]!);
    }
  }
  reconcileLedger(draft, c);
}

/**
 * Current month's costs as one COST transaction ("Google Ads 1234567890: Nov 1 - 29") that grows as spend accrues,
 * the way Billing > Transactions shows month-to-date costs; it moves to the end of the list each time it changes so
 * the list stays in time order. Last month's row stays as the final "Nov 1 - 30" document.
 */
function accrueMonthCost(draft: SimState, c: GoogleCustomer): void {
  const rt = customerRt(draft, c.id);
  const amount = r2(rt.costMonthAmount ?? 0);
  if (!rt.costMonth || amount <= 0) return;
  const list = c.billing.transactions;
  const idx = rt.costTxnId ? list.findIndex((t) => t.id === rt.costTxnId) : -1;
  const cur = idx >= 0 ? list[idx]! : null;
  // Ticks run with now = the start of the hour just served: costs are through today.
  const last = new Date(wallTime(draft.now, BILLING_TIME_ZONE)); // Pacific wall clock: billing pages use Pacific time
  const sameMonth = last.toISOString().slice(0, 7) === rt.costMonth;
  const endDay = sameMonth ? last.getUTCDate() : daysInMonth(`${rt.costMonth}-01`);
  const mon = new Date(`${rt.costMonth}-01T00:00:00Z`).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const description = `Google Ads ${c.id.replace(/-/g, "")}: ${mon} 1 - ${endDay}`;
  if (cur && cur.amount === amount && cur.description === description) return;
  if (cur) {
    list.splice(idx, 1);
    list.push({ ...cur, at: draft.now, amount, description });
  } else {
    addTxn(draft, c, { kind: "COST", description, amount, balanceAfter: 0 });
    rt.costTxnId = list.at(-1)!.id;
  }
}

/** Running balance on Billing > Transactions: each row's balance = previous balance + amount (costs +, payments -). */
export function reconcileLedger(draft: SimState, c: GoogleCustomer): void {
  const list = c.billing.transactions;
  if (!list.length) return;
  const rt = customerRt(draft, c.id);
  const first = list[0]!;
  let bal = rt.ledgerOpening ?? 0;
  // Older rows were trimmed (the anchor row is gone): the new first row's stored balance carries the history. A row
  // that only moved (the month-to-date cost row) keeps the anchor.
  if (rt.ledgerFirstId && rt.ledgerFirstId !== first.id && !list.some((t) => t.id === rt.ledgerFirstId)) bal = r2(first.balanceAfter - first.amount);
  else if (rt.ledgerFirstId && rt.ledgerFirstId !== first.id) {
    // The anchor moved down the list: the opening balance (before the first row) is unchanged.
  }
  rt.ledgerFirstId = first.id;
  rt.ledgerOpening = bal;
  for (const t of list) {
    bal = r2(bal + t.amount);
    if (t.balanceAfter !== bal) t.balanceAfter = bal;
  }
}

export function accountDaily(draft: SimState, ctx: Ctx, c: GoogleCustomer, yesterdayDate: ISODate): void {
  const acct = draft.accounts[c.id];
  if (!acct) return;
  const rt = customerRt(draft, c.id);
  const campaigns = Object.values(draft.google.campaigns).filter((x) => x.customerId === c.id);
  const spentYesterday = campaigns.reduce((s, x) => s + (campaignRt(draft, x.id).hist.at(-1)?.[0] === yesterdayDate ? campaignRt(draft, x.id).hist.at(-1)![1] : 0), 0);
  if (spentYesterday > 0) {
    rt.spendDays++;
    rt.lastSpendDate = yesterdayDate;
  }
  // Promotions
  for (const p of c.billing.promotions) {
    if (p.status !== "IN_PROGRESS") continue;
    if (p.spendProgress >= p.requiredSpend) {
      p.status = "EARNED";
      acct.balance = r2(acct.balance + p.credit);
      if (acct.status === "unsettled" && acct.balance > 0) acct.status = "active";
      addTxn(draft, c, { kind: "PROMOTION_CREDIT", description: `Promotional credit: ${p.title}`, amount: -p.credit, balanceAfter: r2(c.billing.unbilledCost) });
      ctx.notify({ platform: "google", accountId: c.id, severity: "success", title: "You earned a promotional credit", body: `${formatMoney(p.credit)} was added to your account (${p.title}).` });
    } else expirePromotion(p, draft.now);
  }
  // Advertiser verification
  const av = c.advertiserVerification;
  if (av.status === "NOT_STARTED" && rt.spendDays >= ADVERTISER_VERIFICATION.requestAfterDaysOfSpend) {
    av.status = "PENDING_USER_ACTION";
    av.dueAt = addHours(draft.now, ADVERTISER_VERIFICATION.deadlineDays * 24);
    alertOnce(draft, ctx, c.id, "verify", 30, { severity: "WARNING", kind: "VERIFICATION_REQUIRED", title: "Complete advertiser verification", body: `Google needs to verify your identity. Complete verification by ${accountDate(draft, c.id, av.dueAt)} to keep your ads running.`, ref: { kind: "verification", id: c.id } }, "warning");
  } else if (av.status === "PENDING_USER_ACTION" && av.dueAt && draft.now > av.dueAt) {
    alertOnce(draft, ctx, c.id, "verify-overdue", 7, { severity: "CRITICAL", kind: "VERIFICATION_REQUIRED", title: "Your ads stopped running: advertiser verification overdue", body: "Complete advertiser verification in Billing > Advertiser verification to resume your ads.", ref: { kind: "verification", id: c.id } }, "error");
  } else if (av.status === "UNDER_REVIEW") {
    if (!rt.verifyResolveAt) {
      const [lo, hi] = ADVERTISER_VERIFICATION.reviewDays;
      rt.verifyResolveAt = addHours(draft.now, Math.round((lo + (hi - lo) * unit("verify", c.id)) * 24));
    } else if (draft.now >= rt.verifyResolveAt) {
      av.status = "VERIFIED";
      av.dueAt = null;
      rt.verifyResolveAt = null;
      ctx.notify({ platform: "google", accountId: c.id, severity: "success", title: "Advertiser verification complete", body: "Your identity was verified. Your ads will show your verified name in ad disclosures." });
    }
  }
  if (c.billing.issue?.kind === "VERIFICATION_REQUIRED" && av.status === "VERIFIED") c.billing.issue = null;
  // Customer Match eligibility: good history + 90 days + $50,000 lifetime spend (Google's rule).
  c.settings.customerMatchEligible = acct.amountSpent >= 50_000 && (Date.parse(draft.now) - Date.parse(c.createdAt)) / 86_400_000 >= 90;
  conversionTrackingDaily(draft, ctx, c);
  userListsDaily(draft, c);
  for (const x of campaigns) {
    if (x.status !== "ENABLED" || !x.serving.limitedByBudget) continue;
    alertOnce(draft, ctx, c.id, `budget:${x.id}`, 7, { severity: "WARNING", kind: "BUDGET_LIMITED", title: `"${x.name}" is limited by budget`, body: "Your campaign stopped showing ads on some searches because it reached its budget. Raise your budget to get more traffic.", ref: { kind: "campaign", id: x.id } }, "warning");
  }
  // keep alert de-dup memory bounded
  for (const [k, d] of Object.entries(rt.alertsSent)) if ((Date.parse(yesterdayDate) - Date.parse(d)) / 86_400_000 > 60) delete rt.alertsSent[k];
}

function conversionTrackingDaily(draft: SimState, ctx: Ctx, c: GoogleCustomer) {
  const now = draft.now;
  const tag = c.googleTag;
  if (tag.installed && !tag.installedAt) tag.installedAt = now;
  for (const a of Object.values(draft.google.conversionActions)) {
    if (a.customerId !== c.id) continue;
    if (a.status === "REMOVED") {
      a.trackingStatus = "REMOVED";
      continue;
    }
    const needsTag = CONVERSION_SOURCES[a.source]?.needsTag ?? false;
    const recent = a.lastConversionAt && (Date.parse(now) - Date.parse(a.lastConversionAt)) / 86_400_000 <= 7;
    const before = a.trackingStatus;
    if (needsTag && !tag.installed) a.trackingStatus = tag.lastHitAt ? "TAG_INACTIVE" : "UNVERIFIED";
    else if (needsTag && tag.lastHitAt && (Date.parse(now) - Date.parse(tag.lastHitAt)) / 86_400_000 > 7) a.trackingStatus = "TAG_INACTIVE";
    else if (recent) a.trackingStatus = "RECORDING_CONVERSIONS";
    else if (needsTag && !tag.lastHitAt) a.trackingStatus = "UNVERIFIED";
    else a.trackingStatus = "NO_RECENT_CONVERSIONS";
    if (a.primaryForGoal && before !== a.trackingStatus && (a.trackingStatus === "TAG_INACTIVE" || (a.trackingStatus === "NO_RECENT_CONVERSIONS" && before === "RECORDING_CONVERSIONS"))) {
      alertOnce(draft, ctx, c.id, `conv:${a.id}`, 7, { severity: "WARNING", kind: "CONVERSION_TRACKING_INACTIVE", title: `Conversion action "${a.name}" isn't recording conversions`, body: "Check that your Google tag is installed on all pages and that the event fires. Smart Bidding needs conversion data.", ref: { kind: "conversionAction", id: a.id } }, "warning");
    }
  }
}

/** Audience list sizes (Size columns) from site traffic, conversions, uploads and lookalike expansion. */
function userListsDaily(draft: SimState, c: GoogleCustomer) {
  const lists = Object.values(draft.google.userLists).filter((u) => u.customerId === c.id);
  if (!lists.length) return;
  let clicks35 = 0;
  let conv35 = 0;
  for (const x of Object.values(draft.google.campaigns)) {
    if (x.customerId !== c.id) continue;
    for (const h of campaignRt(draft, x.id).hist) {
      clicks35 += h[3];
      conv35 += h[4];
    }
  }
  const acct = draft.accounts[c.id];
  const brand = acct ? draft.brands[acct.brandId] : undefined;
  const local = brand?.businessModel === "local_service" || brand?.businessModel === "local_venue";
  const organicPerDay = c.googleTag.installed ? (local ? 45 : 380) : 0;
  const tagOk = c.googleTag.installed;
  for (const u of lists) {
    const days = u.membershipLifeSpanDays;
    const f = Math.min(1, days / 35);
    let size = 0;
    switch (u.type) {
      case "ALL_VISITORS":
        size = tagOk ? (clicks35 * 0.85 * f + organicPerDay * Math.min(days, 540)) * 0.92 : 0;
        break;
      case "RULE_BASED": {
        const v = u.rule?.value.toLowerCase() ?? "";
        const share = /cart|checkout/.test(v) ? 0.12 : /thank|purchase|order|confirm/.test(v) ? 0.03 : /product|shop|collection/.test(v) ? 0.45 : 0.3;
        size = tagOk ? (clicks35 * 0.85 * f + organicPerDay * Math.min(days, 540)) * share : 0;
        break;
      }
      case "ALL_CONVERTERS":
        size = tagOk ? conv35 * f * 1.1 + organicPerDay * 0.02 * Math.min(days, 540) : 0;
        break;
      case "CRM_BASED": {
        const crm = u.crm;
        if (crm?.lastUploadAt) {
          const hrs = (Date.parse(draft.now) - Date.parse(crm.lastUploadAt)) / 3_600_000;
          const ramp = Math.min(1, Math.max(0, (hrs - 6) / 42));
          size = crm.recordsUploaded * crm.matchRate * ramp;
        }
        break;
      }
      case "LOOKALIKE": {
        const seeds = (u.lookalike?.seedUserListIds ?? []).reduce((s, id) => s + (draft.google.userLists[id]?.sizeForDisplay ?? 0), 0);
        const mult = u.lookalike?.expansion === "NARROW" ? 50 : u.lookalike?.expansion === "BROAD" ? 400 : 150;
        size = Math.min(40_000_000, seeds * mult);
        break;
      }
      case "YOUTUBE":
        size = 1200 + clicks35 * 0.3;
        break;
      case "APP":
        size = 800;
        break;
      default:
        size = clicks35 * 0.5;
    }
    size = Math.round(size);
    const round2sig = (n: number) => (n < 1000 ? n : Number(n.toPrecision(2)));
    u.sizeForDisplay = round2sig(size);
    u.sizeForSearch = round2sig(Math.round(size * 0.72));
    u.sizeForYouTube = round2sig(Math.round(size * 0.6));
    u.sizeForGmail = round2sig(Math.round(size * 0.4));
    u.eligibleForSearch = u.sizeForSearch >= USER_LIST_RULES.minActiveUsersSearch;
    u.eligibleForDisplay = u.sizeForDisplay >= USER_LIST_RULES.minActiveUsersDisplay;
    u.updatedAt = draft.now;
  }
}

/** Hourly: Google tag hits when the site gets traffic. */
export function tagHourly(draft: SimState, c: GoogleCustomer, hadTraffic: boolean): void {
  // Ad clicks and organic visitors both fire the tag.
  void hadTraffic;
  if (c.googleTag.installed) {
    if (!c.googleTag.installedAt) c.googleTag.installedAt = draft.now;
    // Detection takes about an hour after install.
    if ((Date.parse(draft.now) - Date.parse(c.googleTag.installedAt)) / 3_600_000 >= 1) c.googleTag.lastHitAt = draft.now;
  }
}

/**
 * Offline conversion imports (google.conversions.upload puts accepted rows in runtime.customers[id].offlineConversionUploads):
 * attribute them to the click date (and campaign, or campaigns that had clicks that day) and write conversion rows.
 * Imported conversions appear in reports a few hours after upload.
 */
export function processOfflineUploads(draft: SimState, c: GoogleCustomer): void {
  const rt = (draft.google.runtime.customers as Record<string, Record<string, unknown>>)[c.id];
  const inbox = rt?.offlineConversionUploads as Array<{ conversionActionId: string; receivedAt: string; rows: Array<{ date: string; conversions: number; value: number; campaignId: string | null }> }> | undefined;
  if (!inbox?.length) return;
  const availableAt = addHours(draft.now, 9);
  for (const up of inbox) {
    const action = draft.google.conversionActions[up.conversionActionId];
    if (!action) continue;
    for (const row of up.rows) {
      let targets: Array<{ id: string; w: number }> = [];
      if (row.campaignId && draft.google.campaigns[row.campaignId]) targets = [{ id: row.campaignId, w: 1 }];
      else {
        for (const camp of Object.values(draft.google.campaigns)) {
          if (camp.customerId !== c.id) continue;
          const h = campaignRt(draft, camp.id).hist.find((d) => d[0] === row.date);
          if (h && h[3] > 0) targets.push({ id: camp.id, w: h[3] });
        }
      }
      const tw = targets.reduce((s2, t) => s2 + t.w, 0);
      for (const t of targets) {
        const f = tw ? t.w / tw : 0;
        const camp = draft.google.campaigns[t.id]!;
        const cust = draft.google.customers[camp.customerId]!;
        const goals = (camp.conversionGoals.useAccountDefault ? cust.conversionGoals : camp.conversionGoals.goals).filter((g) => g.biddable);
        const primary = action.primaryForGoal && goals.some((g) => g.category === action.category && g.origin === action.origin);
        const conv = row.conversions * f;
        const val = row.value * f;
        const m: Record<string, number> = { all_conversions: r2(conv * 1000) / 1000, all_conversions_value: r2(val) };
        if (primary) Object.assign(m, { conversions: m.all_conversions, conversion_value: m.all_conversions_value });
        const groupId = Object.values(draft.google.adGroups).find((g) => g.campaignId === t.id)?.id ?? Object.values(draft.google.assetGroups).find((g) => g.campaignId === t.id)?.id;
        draft.stats.push({ date: row.date, platform: "google", accountId: c.id, campaignId: t.id, groupId, keys: { grain: "base" }, metrics: m, availableAt });
        draft.stats.push({ date: row.date, platform: "google", accountId: c.id, campaignId: t.id, keys: { grain: "base" }, segment: { conversionActionId: action.id }, metrics: m, availableAt });
      }
    }
    action.lastConversionAt = draft.now;
  }
  rt!.offlineConversionUploads = [];
}
