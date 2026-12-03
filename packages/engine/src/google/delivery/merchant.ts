// OWNER: google-delivery. Simulated Merchant Center processing: product processing and review (Processing / Under
// review -> Approved / Limited / Not approved from item issues), 30-day product expiry, account issues and suspension
// review requests, link requests surfaced as Google Ads alerts, and daily price-competitiveness insights.
// Sources: https://support.google.com/merchants/answer/160491 (statuses), spec MERCHANT_TIMING (verified 2026-11).

import { addHours, type ISODate } from "../../core/time.ts";
import type { Ctx, SimState } from "../../core/types.ts";
import { MERCHANT_TIMING, MERCHANT_ITEM_ISSUES, MERCHANT_ACCOUNT_ISSUES } from "../spec/merchant.ts";
import type { MerchantIssue, MerchantProduct, MerchantProductStatus } from "../types.ts";
import { alertOnce } from "./alerts.ts";
import { customerRt, unit } from "./util.ts";

function statusFromIssues(issues: MerchantIssue[], dest: MerchantIssue["destinations"][number]): MerchantProductStatus {
  const rel = issues.filter((i) => i.destinations.length === 0 || i.destinations.includes(dest));
  if (rel.some((i) => i.severity === "DISAPPROVED")) return "NOT_APPROVED";
  if (rel.some((i) => i.severity === "DEMOTED")) return "LIMITED";
  return "APPROVED";
}

function bumpLinked(draft: SimState, merchantId: string) {
  for (const c of Object.values(draft.google.customers)) if (c.links.merchantCenterIds.includes(merchantId)) customerRt(draft, c.id).epoch++;
}

export function processMerchantHourly(draft: SimState, ctx: Ctx): void {
  const mc = draft.google.merchant;
  const now = draft.now;
  const changed = new Set<string>();
  for (const p of Object.values(mc.products)) {
    const pending = p.status.shoppingAds === "PROCESSING" || p.status.shoppingAds === "UNDER_REVIEW" || p.status.freeListings === "PROCESSING" || p.status.freeListings === "UNDER_REVIEW";
    if (pending) {
      const [pl, ph] = MERCHANT_TIMING.processingHours;
      const [rl, rh] = MERCHANT_TIMING.reviewHours;
      const proc = pl + (ph - pl) * unit("mcproc", p.key, p.updatedAt);
      const rev = rl + (rh - rl) * Math.pow(unit("mcrev", p.key, p.updatedAt), 2);
      const done = addHours(p.updatedAt, Math.round(proc + rev));
      const procDone = addHours(p.updatedAt, Math.round(proc));
      if (now >= done) {
        const issues = p.issues.filter((i) => i.code !== "pending_initial_review");
        p.issues = issues;
        p.status = { shoppingAds: statusFromIssues(issues, "SHOPPING_ADS"), freeListings: statusFromIssues(issues, "FREE_LISTINGS") };
        changed.add(p.merchantId);
      } else if (now >= procDone && p.status.shoppingAds === "PROCESSING") {
        p.status = { shoppingAds: "UNDER_REVIEW", freeListings: "UNDER_REVIEW" };
        if (!p.issues.some((i) => i.code === "pending_initial_review")) p.issues.push({ ...MERCHANT_ITEM_ISSUES.pending_initial_review, destinations: [], deadline: null });
      }
    } else if (p.expiresAt <= now && p.status.shoppingAds !== "NOT_APPROVED") {
      // Products expire 30 days after the last update unless the data source refreshes them.
      p.status = { shoppingAds: "NOT_APPROVED", freeListings: "NOT_APPROVED" };
      p.issues.push({ code: "item_expired", severity: "DISAPPROVED", attribute: null, title: "Expired item", detail: "This product expired because it wasn't updated in 30 days. Update your data source.", destinations: [], resolution: "MERCHANT_ACTION", documentationUrl: "https://support.google.com/merchants/answer/7052112", deadline: null });
      changed.add(p.merchantId);
    }
  }
  for (const a of Object.values(mc.accounts)) {
    const rr = a.reviewRequest;
    if (rr && rr.status === "IN_PROGRESS" && now >= rr.resolvesAt) {
      rr.status = rr.outcome;
      if (rr.outcome === "APPROVED") {
        a.status = "ACTIVE";
        a.accountIssues = a.accountIssues.filter((i) => i.code !== "misrepresentation");
      }
      changed.add(a.id);
      for (const c of Object.values(draft.google.customers)) {
        if (!c.links.merchantCenterIds.includes(a.id)) continue;
        ctx.notify({ platform: "google", accountId: c.id, severity: rr.outcome === "APPROVED" ? "success" : "error", title: rr.outcome === "APPROVED" ? "Merchant Center account review approved" : "Merchant Center account review rejected", body: rr.outcome === "APPROVED" ? "Your products can show again." : "Your account is still suspended. Fix the issues and request another review later." });
      }
    }
  }
  for (const id of changed) {
    refreshDataSources(draft, id);
    bumpLinked(draft, id);
  }
}

function refreshDataSources(draft: SimState, merchantId: string) {
  const mc = draft.google.merchant;
  for (const ds of Object.values(mc.dataSources)) {
    if (ds.merchantId !== merchantId) continue;
    const items = Object.values(mc.products).filter((p) => p.dataSourceId === ds.id);
    ds.itemsTotal = items.length;
    ds.itemsWithIssues = items.filter((p) => p.issues.some((i) => i.severity !== "NOT_IMPACTED")).length;
    if (ds.lastProcessStatus === "PROCESSING" || ds.lastProcessStatus === null) {
      ds.lastProcessedAt = draft.now;
      ds.lastProcessStatus = ds.itemsWithIssues ? "WARNINGS" : "SUCCESS";
    }
  }
}

/** Daily: account issue escalation, link-request alerts, price insights, disapproval alerts. */
export function processMerchantDaily(draft: SimState, ctx: Ctx, date: ISODate): void {
  const mc = draft.google.merchant;
  for (const a of Object.values(mc.accounts)) {
    // Account issues: unverified website and missing shipping keep products from showing.
    const issues = a.accountIssues.filter((i) => i.code !== "website_not_verified" && i.code !== "missing_shipping_settings" && i.code !== "missing_return_policy");
    if (!a.websiteVerified || !a.websiteClaimed) issues.push({ ...MERCHANT_ACCOUNT_ISSUES.website_not_verified, destinations: [], deadline: null });
    if (!a.shippingConfigured) issues.push({ ...MERCHANT_ACCOUNT_ISSUES.missing_shipping_settings, destinations: [], deadline: null });
    if (!a.returnPolicyConfigured) issues.push({ ...MERCHANT_ACCOUNT_ISSUES.missing_return_policy, destinations: [], deadline: null });
    a.accountIssues = issues;
    if (a.accountIssues.some((i) => i.code === "misrepresentation") && a.reviewRequest?.status !== "IN_PROGRESS") a.status = "SUSPENDED";
    else if (a.status !== "SUSPENDED" && a.status !== "UNDER_REVIEW") a.status = issues.some((i) => i.severity === "DISAPPROVED") ? "WARNING" : "ACTIVE";
    for (const cid of a.pendingLinkCustomerIds) {
      if (!draft.google.customers[cid]) continue;
      alertOnce(draft, ctx, cid, `mclink:${a.id}`, 7, { severity: "INFO", kind: "MERCHANT_CENTER_LINK_REQUEST", title: "Merchant Center link request", body: `${a.name} (${a.id}) wants to link to your Google Ads account. Review the request in Linked accounts.`, ref: { kind: "merchant", id: a.id } }, "info");
    }
    const products = Object.values(mc.products).filter((p) => p.merchantId === a.id);
    const dis = products.filter((p) => p.status.shoppingAds === "NOT_APPROVED").length;
    if (products.length && dis / products.length >= 0.2) {
      for (const cid of a.linkedCustomerIds) {
        if (!draft.google.customers[cid]) continue;
        alertOnce(draft, ctx, cid, `mcdis:${a.id}`, 7, { severity: "WARNING", kind: "MERCHANT_CENTER_ISSUE", title: "Some of your products are disapproved", body: `${dis} of ${products.length} products in Merchant Center can't show in Shopping ads. Fix the issues in Merchant Center (Products > Needs attention).`, ref: { kind: "merchant", id: a.id } }, "warning");
      }
    }
    for (const p of products) updateInsights(p, date);
  }
}

function updateInsights(p: MerchantProduct, date: ISODate) {
  const u = unit("bench", p.key, date.slice(0, 7));
  const bench = Math.round(p.price * (0.88 + 0.22 * u) * 100) / 100;
  const price = p.salePrice ?? p.price;
  const ratio = bench / price;
  p.insights = { benchmarkPrice: bench, clickPotential: ratio > 1.04 ? "HIGH" : ratio > 0.96 ? "MEDIUM" : "LOW", popularityRank: null };
}
