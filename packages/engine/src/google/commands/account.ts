// OWNER: google-commands. Account-level commands: first-run setup, Admin > Account settings, customer data terms,
// Access and security, Billing (payment settings, payment method, manual payments, promotions), advertiser
// verification, the Google tag, consent mode / enhanced conversions, linked accounts and alerts.
// Rules: spec/account.ts (PAYMENT_SETTINGS, ACCESS_LEVELS, ADVERTISER_VERIFICATION), spec/conversions.ts.
// Sources: SOURCES.paymentSettings, SOURCES.billingThreshold, SOURCES.accessLevels, SOURCES.advertiserVerification,
// SOURCES.enhancedConversions, SOURCES.consentMode. Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { addDays, addHours, daysBetween, localDateOf } from "../../core/time.ts";
import { formatMoney, googleFail, googleId, isCurrencyUnit } from "../model.ts";
import type { GoogleBillingTransaction, GoogleCustomer } from "../types.ts";
import { BILLING_TIME_ZONE, PAYMENT_SETTINGS, SIM_USER } from "../spec/account.ts";
import { FIELD_LIMITS, SIM_LIMITS } from "../spec/limits.ts";
import { checkFinalUrlSuffix, checkName, checkText, checkTrackingTemplate, checkUrl, customerFor, logChange, zId, zIds } from "./shared.ts";
import { accountDate } from "../../core/clock.ts";
import { isIanaTimeZone } from "../../core/workspace.ts";

const zAccess = z.enum(["ADMIN", "STANDARD", "READ_ONLY", "EMAIL_ONLY", "BILLING"]);
const ACCESS_LABEL: Record<string, string> = { ADMIN: "Admin", STANDARD: "Standard", READ_ONLY: "Read only", EMAIL_ONLY: "Email only", BILLING: "Billing" };

/** Sim promotional codes (paper money). Real Google promotions: spend X within 60 days, get X in credit. */
export const SIM_PROMOTIONS: Record<string, { title: string; requiredSpend: number; credit: number; days: number }> = {
  SPEND500GET500: { title: "Spend $500, get $500 in ad credit", requiredSpend: 500, credit: 500, days: 60 },
  SPEND400GET400: { title: "Spend $400, get $400 in ad credit", requiredSpend: 400, credit: 400, days: 60 },
  NEWADVERTISER100: { title: "Spend $100, get $100 in ad credit", requiredSpend: 100, credit: 100, days: 60 },
};
/** Promotions can be redeemed only in the first 14 days after the account's first ad impression (sim: account age). */
const PROMO_REDEEM_WINDOW_DAYS = 14;

export function pushTransaction(c: GoogleCustomer, t: Omit<GoogleBillingTransaction, "id">, ctx: Ctx): GoogleBillingTransaction {
  // Running balance: every row's balance is the previous row's balance plus its amount (delivery's reconcileLedger
  // keeps the same invariant hourly, from an opening balance of 0), so the caller's balanceAfter is ignored.
  const prev = c.billing.transactions.at(-1);
  const balanceAfter = Math.round(((prev?.balanceAfter ?? 0) + t.amount) * 100) / 100;
  const tx: GoogleBillingTransaction = { id: googleId(ctx, "transaction"), ...t, balanceAfter };
  c.billing.transactions.push(tx);
  if (c.billing.transactions.length > SIM_LIMITS.maxBillingTransactions) c.billing.transactions.splice(0, c.billing.transactions.length - SIM_LIMITS.maxBillingTransactions);
  return tx;
}

function documentId(ctx: Ctx): string {
  return String(5_000_000_000 + ctx.nextId("google:billingDocument") * 7_919);
}

function admins(c: GoogleCustomer) {
  return c.access.users.filter((u) => u.accessLevel === "ADMIN" && u.status === "ACTIVE");
}

function checkEmail(email: string, field = "email"): string {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e)) googleFail("INVALID_VALUE", { field, message: "Enter a valid email address" });
  return e;
}

const settingsChange = (draft: SimState, ctx: Ctx, c: GoogleCustomer, fields: string[], oldV: Record<string, unknown>, newV: Record<string, unknown>, summary: string) =>
  logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: c.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: fields, oldValue: oldV, newValue: newV, summary });

export const accountCommands = [
  defineCommand({
    type: "google.customer.setup",
    description: "First-run setup for a Google Ads (simulated) account: business name, website, and whether to skip the guided first campaign. Creates the Google customer for the ad account if needed.",
    schema: z.object({ customerId: zId, businessName: z.string().optional(), website: z.string().optional(), skipGuidedFlow: z.boolean().optional(), timeZone: z.string().optional() }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      if (p.timeZone !== undefined && p.timeZone !== c.timeZone && c.onboarding.completed) googleFail("TIME_ZONE_IMMUTABLE", { field: "timeZone" });
      if (p.timeZone !== undefined && !c.onboarding.completed && p.timeZone !== c.timeZone) {
        if (!isIanaTimeZone(p.timeZone)) googleFail("INVALID_VALUE", { field: "timeZone", message: "Choose a valid time zone, e.g. America/Chicago" });
        c.timeZone = p.timeZone;
        // Chosen during sign-up, before anything ran: the ad account's days follow it from now on.
        const acct = draft.accounts[c.id];
        if (acct && acct.amountSpent === 0) {
          acct.timezone = p.timeZone;
          acct.clockZone = p.timeZone;
        }
      }
      if (p.businessName !== undefined) c.settings.brand.businessName = checkText(p.businessName, 25, "businessName", "ASSET_TEXT_TOO_LONG");
      if (p.website !== undefined) checkUrl(p.website, "website");
      if (p.skipGuidedFlow !== undefined) c.onboarding.skippedGuidedFlow = p.skipGuidedFlow;
      if (p.skipGuidedFlow) c.onboarding.completed = true;
      settingsChange(draft, ctx, c, ["onboarding"], {}, { businessName: c.settings.brand.businessName, skippedGuidedFlow: c.onboarding.skippedGuidedFlow }, "Account setup completed");
      ctx.ref(c.id);
      return { customerId: c.id, tagId: c.googleTag.tagId };
    },
  }),
  defineCommand({
    type: "google.customer.update",
    description:
      "Admin > Account settings: account name, auto-tagging, tracking template (must contain {lpurl}), final URL suffix, call reporting, automatically created assets, ad suggestions, default location option, default attribution model, content suitability (inventory type, excluded content labels/types). The time zone can't be changed after the account is created.",
    schema: z.object({
      customerId: zId,
      descriptiveName: z.string().optional(),
      timeZone: z.string().optional(),
      autoTaggingEnabled: z.boolean().optional(),
      trackingTemplate: z.string().nullable().optional(),
      finalUrlSuffix: z.string().nullable().optional(),
      callReportingEnabled: z.boolean().optional(),
      automatedAssets: z.object({ dynamicSitelinks: z.boolean(), dynamicCallouts: z.boolean(), dynamicStructuredSnippets: z.boolean(), dynamicImages: z.boolean(), businessLogoAndName: z.boolean() }).partial().optional(),
      adSuggestionsEnabled: z.boolean().optional(),
      defaultLocationTargetType: z.enum(["PRESENCE_OR_INTEREST", "PRESENCE"]).optional(),
      defaultAttributionModel: z.enum(["DATA_DRIVEN", "LAST_CLICK"]).optional(),
      contentSuitability: z
        .object({
          inventoryType: z.enum(["EXPANDED", "STANDARD", "LIMITED"]).optional(),
          excludedContentLabels: z.array(z.enum(["DL_G", "DL_PG", "DL_T", "DL_MA", "LIVE_STREAMING_VIDEO", "EMBEDDED_VIDEO", "NOT_YET_RATED"])).optional(),
          excludedContentTypes: z.array(z.enum(["GAMES", "PARKED_DOMAINS", "LIVE_STREAMING"])).optional(),
        })
        .optional(),
    }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      if (p.timeZone !== undefined && p.timeZone !== c.timeZone) googleFail("TIME_ZONE_IMMUTABLE", { field: "timeZone" });
      const before = structuredClone(c);
      if (p.descriptiveName !== undefined) {
        c.descriptiveName = checkName(p.descriptiveName, FIELD_LIMITS.accountName, "descriptiveName");
        const acct = draft.accounts[c.id];
        if (acct) acct.name = c.descriptiveName;
      }
      if (p.autoTaggingEnabled !== undefined) c.autoTaggingEnabled = p.autoTaggingEnabled;
      if (p.trackingTemplate !== undefined) c.trackingTemplate = checkTrackingTemplate(p.trackingTemplate);
      if (p.finalUrlSuffix !== undefined) c.finalUrlSuffix = checkFinalUrlSuffix(p.finalUrlSuffix);
      if (p.callReportingEnabled !== undefined) c.settings.callReportingEnabled = p.callReportingEnabled;
      if (p.automatedAssets) c.settings.automatedAssets = { ...c.settings.automatedAssets, ...p.automatedAssets };
      if (p.adSuggestionsEnabled !== undefined) c.settings.adSuggestionsEnabled = p.adSuggestionsEnabled;
      if (p.defaultLocationTargetType !== undefined) c.settings.defaultLocationTargetType = p.defaultLocationTargetType;
      if (p.defaultAttributionModel !== undefined) c.settings.defaultAttributionModel = p.defaultAttributionModel;
      if (p.contentSuitability) {
        const cs = p.contentSuitability;
        if (cs.inventoryType) c.contentSuitability.inventoryType = cs.inventoryType;
        if (cs.excludedContentLabels) c.contentSuitability.excludedContentLabels = [...new Set(cs.excludedContentLabels)];
        if (cs.excludedContentTypes) c.contentSuitability.excludedContentTypes = [...new Set(cs.excludedContentTypes)];
      }
      const keys = ["descriptiveName", "autoTaggingEnabled", "trackingTemplate", "finalUrlSuffix", "settings", "contentSuitability"] as const;
      const changed = keys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(c[k]));
      if (changed.length) {
        const parts: string[] = [];
        if (changed.includes("descriptiveName")) parts.push(`Account name changed from "${before.descriptiveName}" to "${c.descriptiveName}"`);
        if (changed.includes("autoTaggingEnabled")) parts.push(`Auto-tagging turned ${c.autoTaggingEnabled ? "on" : "off"}`);
        if (changed.includes("trackingTemplate")) parts.push(`Tracking template changed`);
        if (changed.includes("finalUrlSuffix")) parts.push(`Final URL suffix changed`);
        if (changed.includes("settings")) parts.push(`Account settings changed`);
        if (changed.includes("contentSuitability")) parts.push(`Content suitability changed (inventory: ${c.contentSuitability.inventoryType.toLowerCase()})`);
        settingsChange(draft, ctx, c, [...changed], Object.fromEntries(changed.map((k) => [k, before[k]])), Object.fromEntries(changed.map((k) => [k, c[k]])), parts.join("; "));
      }
      ctx.ref(c.id);
      return { customerId: c.id, changedFields: changed };
    },
  }),
  defineCommand({
    type: "google.customer.acceptCustomerDataTerms",
    description: "Accept the Google Ads customer data terms (required for Customer Match uploads and enhanced conversions).",
    schema: z.object({ customerId: zId }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      if (!c.settings.customerDataTermsAccepted) {
        c.settings.customerDataTermsAccepted = true;
        settingsChange(draft, ctx, c, ["customerDataTermsAccepted"], { customerDataTermsAccepted: false }, { customerDataTermsAccepted: true }, "Customer data terms accepted");
      }
      return { accepted: true };
    },
  }),
  defineCommand({
    type: "google.access.invite",
    description: "Admin > Access and security: invite a user by email with an access level (Admin, Standard, Read only, Email only, Billing). The invite stays pending until accepted.",
    schema: z.object({ customerId: zId, email: z.string(), accessLevel: zAccess, name: z.string().max(100).optional() }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const email = checkEmail(p.email);
      if (c.access.users.some((u) => u.email === email)) googleFail("ACCESS_DUPLICATE_USER", { field: "email" });
      if (c.access.users.length >= 1000) googleFail("ACCOUNT_LIMIT", { params: { max: 1000, thing: "users" } });
      c.access.users.push({ email, name: p.name ?? email.split("@")[0]!, accessLevel: p.accessLevel, status: "PENDING_INVITE", invitedAt: ctx.now, isYou: false });
      logChange(draft, ctx, { customerId: c.id, resourceType: "ACCESS", resourceId: email, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["accessLevel"], oldValue: null, newValue: { email, accessLevel: p.accessLevel }, summary: `Invited ${email} with ${ACCESS_LABEL[p.accessLevel]} access` });
      return { email, status: "PENDING_INVITE" };
    },
  }),
  defineCommand({
    type: "google.access.update",
    description: "Change a user's access level. The account must always keep at least one active admin.",
    schema: z.object({ customerId: zId, email: z.string(), accessLevel: zAccess }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const email = checkEmail(p.email);
      const u = c.access.users.find((x) => x.email === email) ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "user" }, field: "email" });
      if (u.accessLevel === "ADMIN" && p.accessLevel !== "ADMIN" && u.status === "ACTIVE" && admins(c).length <= 1) googleFail("LAST_ADMIN", { field: "accessLevel" });
      const old = u.accessLevel;
      u.accessLevel = p.accessLevel;
      if (old !== p.accessLevel) logChange(draft, ctx, { customerId: c.id, resourceType: "ACCESS", resourceId: email, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["accessLevel"], oldValue: { accessLevel: old }, newValue: { accessLevel: p.accessLevel }, summary: `${email} access changed from ${ACCESS_LABEL[old]} to ${ACCESS_LABEL[p.accessLevel]}` });
      return { email, accessLevel: u.accessLevel };
    },
  }),
  defineCommand({
    type: "google.access.remove",
    description: "Remove a user's access (or cancel a pending invite). You can't remove the only admin.",
    schema: z.object({ customerId: zId, email: z.string() }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const email = checkEmail(p.email);
      const u = c.access.users.find((x) => x.email === email) ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "user" }, field: "email" });
      if (u.accessLevel === "ADMIN" && u.status === "ACTIVE" && admins(c).length <= 1) googleFail("LAST_ADMIN", { field: "email" });
      c.access.users = c.access.users.filter((x) => x.email !== email);
      logChange(draft, ctx, { customerId: c.id, resourceType: "ACCESS", resourceId: email, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["access"], oldValue: { email, accessLevel: u.accessLevel }, newValue: null, summary: u.status === "PENDING_INVITE" ? `Invitation to ${email} canceled` : `Access removed for ${email}` });
      return { email };
    },
  }),
  defineCommand({
    type: "google.access.setSecurity",
    description: "Admin > Access and security > Security: require 2-Step Verification for all users.",
    schema: z.object({ customerId: zId, require2sv: z.boolean() }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const old = c.access.require2sv;
      c.access.require2sv = p.require2sv;
      if (old !== p.require2sv) logChange(draft, ctx, { customerId: c.id, resourceType: "ACCESS", resourceId: c.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["require2sv"], oldValue: { require2sv: old }, newValue: { require2sv: p.require2sv }, summary: `2-Step Verification ${p.require2sv ? "required" : "no longer required"} for all users` });
      return { require2sv: c.access.require2sv };
    },
  }),
  defineCommand({
    type: "google.billing.setup",
    description: "Billing > Settings: choose Automatic payments (pay after ads run; charged at the payment threshold, starting at $50, or every 30 days) or Manual payments (prepay; ads stop when the balance runs out). Monthly invoicing needs eligibility (not available in the sim). Optionally set the payment method label.",
    schema: z.object({ customerId: zId, setup: z.enum(["AUTOMATIC", "MANUAL", "MONTHLY_INVOICING"]), paymentMethodLabel: z.string().max(60).optional() }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      if (p.setup === "MONTHLY_INVOICING") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "setup", params: { entity: "account" }, message: "Your account isn't eligible for monthly invoicing. Accounts need a history of significant spend; contact your Google Ads representative to apply." });
      const old = c.billing.setup;
      c.billing.setup = p.setup;
      if (p.paymentMethodLabel && c.billing.paymentMethod) c.billing.paymentMethod.label = p.paymentMethodLabel;
      if (p.setup === "AUTOMATIC" && old !== "AUTOMATIC") c.billing.paymentThreshold = PAYMENT_SETTINGS.thresholdLadder[0]!;
      if (old !== p.setup) logChange(draft, ctx, { customerId: c.id, resourceType: "BILLING", resourceId: c.billing.paymentsAccountId, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["setup"], oldValue: { setup: old }, newValue: { setup: p.setup }, summary: `Payment setting changed from ${old === "AUTOMATIC" ? "Automatic payments" : "Manual payments"} to ${p.setup === "AUTOMATIC" ? "Automatic payments" : "Manual payments"}` });
      return { setup: c.billing.setup, paymentThreshold: c.billing.paymentThreshold };
    },
  }),
  defineCommand({
    type: "google.billing.setPaymentMethod",
    description: "Add or replace the payment method (sim: a paper-money card or bank account), or remove it (remove=true). Campaigns can't be published without a payment method.",
    schema: z.object({ customerId: zId, kind: z.enum(["CARD", "BANK_ACCOUNT", "PAPER_MONEY"]).default("PAPER_MONEY"), label: z.string().max(60).default("Paper money card"), last4: z.string().regex(/^\d{4}$/).optional(), remove: z.boolean().default(false) }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const before = c.billing.paymentMethod;
      if (p.remove) {
        c.billing.paymentMethod = null;
        c.billing.issue = { kind: "PAYMENT_METHOD_MISSING", since: ctx.now };
      } else {
        c.billing.paymentMethod = { kind: p.kind, label: p.label, last4: p.last4 ?? c.id.replace(/-/g, "").slice(-4) };
        if (c.billing.issue?.kind === "PAYMENT_METHOD_MISSING" || c.billing.issue?.kind === "PAYMENT_DECLINED") c.billing.issue = null;
      }
      logChange(draft, ctx, { customerId: c.id, resourceType: "BILLING", resourceId: c.billing.paymentsAccountId, operation: p.remove ? "REMOVE" : "UPDATE", campaignId: null, adGroupId: null, changedFields: ["paymentMethod"], oldValue: { paymentMethod: before }, newValue: { paymentMethod: c.billing.paymentMethod }, summary: p.remove ? "Payment method removed" : `Payment method set to ${p.label} •••• ${c.billing.paymentMethod!.last4}` });
      return { paymentMethod: c.billing.paymentMethod };
    },
  }),
  defineCommand({
    type: "google.billing.makePayment",
    description: "Make a payment. Manual payments: adds paper money to the prepaid balance (minimum $10.00). Automatic payments: pays down the unbilled cost early.",
    schema: z.object({ customerId: zId, amount: z.number() }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      if (!c.billing.paymentMethod) googleFail("BILLING_NO_PAYMENT_METHOD", { field: "amount", message: "Add a payment method to make a payment" });
      if (!(p.amount >= PAYMENT_SETTINGS.manualMinimumPayment)) googleFail("BILLING_PREPAY_TOO_SMALL", { field: "amount" });
      if (!isCurrencyUnit(p.amount)) googleFail("INVALID_VALUE", { field: "amount", message: "Enter an amount with at most 2 decimal places" });
      if (p.amount > 10_000_000) googleFail("TOO_HIGH", { field: "amount", params: { max: formatMoney(10_000_000) } });
      const acct = draft.accounts[c.id]!;
      const method = `${c.billing.paymentMethod.label} •••• ${c.billing.paymentMethod.last4}`;
      if (c.billing.setup === "MANUAL") {
        acct.balance = Math.round((acct.balance + p.amount) * 100) / 100;
        if (acct.status === "unsettled") acct.status = "active";
        if (c.billing.issue?.kind === "PREPAY_BALANCE_DEPLETED") c.billing.issue = null;
        pushTransaction(c, { at: ctx.now, kind: "MANUAL_PAYMENT", description: `Manual payment: ${method}`, amount: -p.amount, balanceAfter: acct.balance, documentId: documentId(ctx) }, ctx);
      } else {
        if (c.billing.unbilledCost <= 0) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "amount", params: { entity: "account" }, message: "You don't have an outstanding balance to pay" });
        const amt = Math.min(p.amount, c.billing.unbilledCost);
        c.billing.unbilledCost = Math.round((c.billing.unbilledCost - amt) * 100) / 100;
        pushTransaction(c, { at: ctx.now, kind: "MANUAL_PAYMENT", description: `Payment: ${method}`, amount: -amt, balanceAfter: c.billing.unbilledCost, documentId: documentId(ctx) }, ctx);
      }
      logChange(draft, ctx, { customerId: c.id, resourceType: "BILLING", resourceId: c.billing.paymentsAccountId, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["payment"], oldValue: null, newValue: { amount: p.amount }, summary: `Payment of ${formatMoney(p.amount)} made` });
      return { balance: acct.balance, unbilledCost: c.billing.unbilledCost };
    },
  }),
  defineCommand({
    type: "google.billing.addPromotion",
    description: "Billing > Promotions: redeem a promotional code (sim codes: SPEND500GET500, SPEND400GET400, NEWADVERTISER100). Spend the required amount within 60 days to earn the credit. One promotion per account; redeem within 14 days of starting to advertise.",
    schema: z.object({ customerId: zId, code: z.string().min(1) }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const code = p.code.trim().toUpperCase().replace(/[\s-]/g, "");
      const promo = SIM_PROMOTIONS[code] ?? googleFail("INVALID_VALUE", { field: "code", message: "This promotional code isn't valid. Check the code and try again." });
      if (c.billing.promotions.length) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "code", params: { entity: "account" }, message: "This account has already redeemed a promotional code" });
      const acct = draft.accounts[c.id]!;
      const age = daysBetween(accountDate(draft, c.id, acct.createdAt), accountDate(draft, c.id, ctx.now));
      if (age > PROMO_REDEEM_WINDOW_DAYS && acct.amountSpent > 0) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "code", params: { entity: "account" }, message: `Promotional codes must be entered within ${PROMO_REDEEM_WINDOW_DAYS} days of your first ad impression` });
      const id = `promo_${ctx.nextId("google:promotion")}`;
      c.billing.promotions.push({ id, title: promo.title, requiredSpend: promo.requiredSpend, credit: promo.credit, spendProgress: 0, status: "IN_PROGRESS", expiresAt: addDays(localDateOf(ctx.now, BILLING_TIME_ZONE), promo.days) });
      logChange(draft, ctx, { customerId: c.id, resourceType: "BILLING", resourceId: id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["promotions"], oldValue: null, newValue: { code, title: promo.title }, summary: `Promotional code redeemed: ${promo.title}` });
      return { id, title: promo.title, expiresAt: addDays(localDateOf(ctx.now, BILLING_TIME_ZONE), promo.days) };
    },
  }),
  defineCommand({
    type: "google.verification.submit",
    description: "Billing > Advertiser verification: submit your organization's legal name and documents. Status becomes Under review; Google decides in 1-5 days. Ads stop if verification isn't completed within 30 days of the request.",
    schema: z.object({ customerId: zId, legalName: z.string(), country: z.string().length(2).default("US"), organizationType: z.enum(["ORGANIZATION", "INDIVIDUAL"]).default("ORGANIZATION"), payingForSelf: z.boolean().default(true) }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const v = c.advertiserVerification;
      if (v.status === "UNDER_REVIEW") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "customerId", params: { entity: "account" }, message: "Your verification is already under review" });
      if (v.status === "VERIFIED") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "customerId", params: { entity: "account" }, message: "This account is already verified" });
      v.status = "UNDER_REVIEW";
      v.verifiedName = checkName(p.legalName, 200, "legalName");
      logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: c.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["advertiserVerification"], oldValue: { status: "PENDING_USER_ACTION" }, newValue: { status: "UNDER_REVIEW", legalName: v.verifiedName }, summary: `Advertiser verification submitted for "${v.verifiedName}"` });
      return { status: v.status };
    },
  }),
  defineCommand({
    type: "google.verification.submitFinancialServices",
    description: "Advertiser verification > Financial services verification: required before financial services ads (mortgages, loans, credit, investments, insurance) can serve in the countries that require it (UK, EU/EEA, Australia, New Zealand, India, Singapore, Korea, Taiwan, Thailand, Indonesia, Malaysia, Brazil, Turkiye; not the US or Canada). Submit the regulated entity's legal name and license; status is Under review and Google usually decides within 3 business days. Ads disapproved for \"Financial services verification\" need an appeal or edit after you're verified. Source: https://support.google.com/adspolicy/answer/10770884 (verified 2026-11-30; the 3-day review is a sim choice).",
    schema: z.object({
      customerId: zId,
      legalName: z.string(),
      regulator: z.string().min(1).max(200).describe('Licensing authority, e.g. "NMLS" or a state banking department.'),
      licenseNumber: z.string().min(1).max(100),
      countries: z.array(z.string().length(2)).min(1).default(["US"]),
    }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const v = c.financialServicesVerification;
      if (v?.status === "UNDER_REVIEW") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "customerId", params: { entity: "account" }, message: "Your financial services verification is already under review" });
      if (v?.status === "VERIFIED") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "customerId", params: { entity: "account" }, message: "This account is already verified for financial services" });
      const legalName = checkName(p.legalName, 200, "legalName");
      c.financialServicesVerification = { status: "UNDER_REVIEW", submittedAt: draft.now, resolvesAt: addHours(draft.now, 72), legalName, countries: p.countries };
      logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: c.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["financialServicesVerification"], oldValue: { status: "NOT_STARTED" }, newValue: { status: "UNDER_REVIEW", legalName, regulator: p.regulator }, summary: `Financial services verification submitted for "${legalName}"` });
      return { status: "UNDER_REVIEW", resolvesAt: c.financialServicesVerification.resolvesAt };
    },
  }),
  defineCommand({
    type: "google.tag.install",
    description: "Goals > Google tag: install the Google tag on your website (method: website builder/CMS, manual, Google Tag Manager or email to developer). Google detects the tag within a few hours; website conversion actions stay Unverified until then. coverage = share of pages tagged (0-1).",
    schema: z.object({ customerId: zId, method: z.enum(["WEBSITE_BUILDER", "MANUAL", "GTM", "EMAIL"]), coverage: z.number().min(0).max(1).default(1), developerEmail: z.string().optional() }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      if (p.method === "EMAIL") {
        checkEmail(p.developerEmail ?? "", "developerEmail");
        logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: c.googleTag.tagId, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["googleTag"], oldValue: null, newValue: { emailed: true }, summary: `Google tag instructions emailed to ${p.developerEmail}` });
        return { tagId: c.googleTag.tagId, installed: c.googleTag.installed };
      }
      const before = { ...c.googleTag };
      c.googleTag.installed = true;
      c.googleTag.installedAt = c.googleTag.installedAt ?? ctx.now;
      c.googleTag.coverage = p.coverage;
      logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: c.googleTag.tagId, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["googleTag"], oldValue: before as unknown as Record<string, unknown>, newValue: { ...c.googleTag }, summary: `Google tag ${c.googleTag.tagId} installed (${p.method === "GTM" ? "Google Tag Manager" : p.method === "WEBSITE_BUILDER" ? "website builder" : "manually"}, ${Math.round(p.coverage * 100)}% of pages)` });
      return { tagId: c.googleTag.tagId, installed: true, snippet: `<script async src="https://www.googletagmanager.com/gtag/js?id=${c.googleTag.tagId}"></script>` };
    },
  }),
  defineCommand({
    type: "google.measurement.update",
    description: "Goals > Settings: consent mode (Basic or Advanced, with the share of EEA/UK users granting consent) and enhanced conversions for web / leads (method Google tag, Google Tag Manager or API). Enhanced conversions require accepting the customer data terms.",
    schema: z.object({
      customerId: zId,
      consentMode: z.enum(["NOT_SET_UP", "BASIC", "ADVANCED"]).optional(),
      consentRate: z.number().min(0).max(1).optional(),
      enhancedConversions: z.object({ web: z.boolean().optional(), leads: z.boolean().optional(), method: z.enum(["GOOGLE_TAG", "GTM", "API"]).nullable().optional() }).optional(),
    }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const before = structuredClone(c.settings);
      if (p.consentMode !== undefined) {
        if (p.consentMode !== "NOT_SET_UP" && !c.googleTag.installed) googleFail("CONVERSION_TAG_NOT_INSTALLED", { field: "consentMode" });
        c.settings.consentMode.status = p.consentMode;
      }
      if (p.consentRate !== undefined) c.settings.consentMode.consentRate = p.consentRate;
      if (p.enhancedConversions) {
        const ec = { ...c.settings.enhancedConversions, ...Object.fromEntries(Object.entries(p.enhancedConversions).filter(([, v]) => v !== undefined)) } as typeof c.settings.enhancedConversions;
        if ((ec.web || ec.leads) && !c.settings.customerDataTermsAccepted) googleFail("CUSTOMER_DATA_TERMS", { field: "enhancedConversions" });
        if ((ec.web || ec.leads) && !ec.method) googleFail("REQUIRED", { field: "enhancedConversions.method", message: "Choose how to set up enhanced conversions" });
        if (!ec.web && !ec.leads) ec.method = null;
        c.settings.enhancedConversions = ec;
      }
      const parts: string[] = [];
      if (JSON.stringify(before.consentMode) !== JSON.stringify(c.settings.consentMode)) parts.push(`Consent mode: ${c.settings.consentMode.status.toLowerCase().replace("_", " ")}`);
      if (JSON.stringify(before.enhancedConversions) !== JSON.stringify(c.settings.enhancedConversions)) parts.push(`Enhanced conversions for web ${c.settings.enhancedConversions.web ? "on" : "off"}, for leads ${c.settings.enhancedConversions.leads ? "on" : "off"}`);
      if (parts.length) settingsChange(draft, ctx, c, ["consentMode", "enhancedConversions"], { consentMode: before.consentMode, enhancedConversions: before.enhancedConversions }, { consentMode: c.settings.consentMode, enhancedConversions: c.settings.enhancedConversions }, parts.join("; "));
      return { consentMode: c.settings.consentMode, enhancedConversions: c.settings.enhancedConversions };
    },
  }),
  defineCommand({
    type: "google.linkedAccount.link",
    description: "Admin > Linked accounts: link a Google Analytics 4 property, YouTube channel, app or Business Profile (simulated ids). Merchant Center links use google.merchant.link.request / accept.",
    schema: z.object({ customerId: zId, kind: z.enum(["GA4", "YOUTUBE", "APP", "BUSINESS_PROFILE"]), id: z.string().min(1).max(100) }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const l = c.links;
      const list = p.kind === "GA4" ? l.ga4PropertyIds : p.kind === "YOUTUBE" ? l.youtubeChannelIds : p.kind === "APP" ? l.appIds : null;
      if (p.kind === "GA4" && !/^\d{6,12}$/.test(p.id)) googleFail("INVALID_VALUE", { field: "id", message: "Enter a GA4 property id (numbers only)" });
      if (p.kind === "YOUTUBE" && !/^UC[\w-]{10,}$/.test(p.id)) googleFail("INVALID_VALUE", { field: "id", message: "Enter a YouTube channel id (starts with UC)" });
      if (list) {
        if (list.includes(p.id)) googleFail("DUPLICATE_ELEMENT", { field: "id", params: { thing: "links" }, message: "This account is already linked" });
        list.push(p.id);
      } else l.businessProfileId = p.id;
      logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: p.id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["links"], oldValue: null, newValue: { kind: p.kind, id: p.id }, summary: `${p.kind === "GA4" ? "Google Analytics 4 property" : p.kind === "YOUTUBE" ? "YouTube channel" : p.kind === "APP" ? "App" : "Business Profile"} ${p.id} linked` });
      return { links: l };
    },
  }),
  defineCommand({
    type: "google.linkedAccount.unlink",
    description: "Unlink a GA4 property, YouTube channel, app or Business Profile.",
    schema: z.object({ customerId: zId, kind: z.enum(["GA4", "YOUTUBE", "APP", "BUSINESS_PROFILE"]), id: z.string().min(1) }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const l = c.links;
      if (p.kind === "BUSINESS_PROFILE") {
        if (l.businessProfileId !== p.id) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "link" }, field: "id" });
        l.businessProfileId = null;
      } else {
        const key = p.kind === "GA4" ? "ga4PropertyIds" : p.kind === "YOUTUBE" ? "youtubeChannelIds" : "appIds";
        if (!l[key].includes(p.id)) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "link" }, field: "id" });
        l[key] = l[key].filter((x) => x !== p.id);
      }
      logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: p.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["links"], oldValue: { kind: p.kind, id: p.id }, newValue: null, summary: `${p.kind} ${p.id} unlinked` });
      return { links: l };
    },
  }),
  defineCommand({
    type: "google.alert.dismiss",
    description: "Dismiss Google Ads notifications (the bell) by id, or all when ids are omitted.",
    schema: z.object({ customerId: zId, ids: zIds.optional() }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      let n = 0;
      for (const a of c.alerts) if (!a.dismissed && (!p.ids || p.ids.includes(a.id))) {
        a.dismissed = true;
        n++;
      }
      return { dismissed: n };
    },
  }),
];

export { SIM_USER };
