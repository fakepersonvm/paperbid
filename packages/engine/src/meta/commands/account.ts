// OWNER: meta commands team. Ad account settings, account spending limit, billing and payments,
// Business portfolio (info, domains, brand safety block lists, political ads authorization),
// Pages, Instagram accounts, apps, organic posts and the media library.
//
// Sources (verified 2026-11):
// - Account spending limit (change / reset / remove, min $100): https://www.facebook.com/business/help/1149577085163683
// - Payment methods and billing thresholds: https://www.facebook.com/business/help/716180208457684
// - Domain verification (Business settings > Brand safety > Domains): https://www.facebook.com/business/help/286768115176155
// - Block lists: https://www.facebook.com/business/help/1181016865633496
// - Ads about social issues, elections or politics authorization: https://www.facebook.com/business/help/208949576550051
// - Facebook Page names: up to 75 characters; usernames 5-50 letters, numbers and periods
//   (https://www.facebook.com/help/121237621291199). Instagram usernames up to 30 characters.
import { z } from "zod";
import { defineCommand, type CommandDef, type Ctx, type SimState } from "../../core/types.ts";
import { addHours } from "../../core/time.ts";
import { hash } from "../../core/rng.ts";
import { newImageHash, newMetaId, formatMoney, campaignsOf, isPrepaid } from "../model.ts";
import { META_PLACEMENT_POSITIONS, INVENTORY_FILTERS } from "../spec/placements.ts";
import { META_OBJECTIVES, OBJECTIVES } from "../spec/objectives.ts";
import { PAYMENT_METHOD_TYPES, APP_STORES, OBJECT_LIMITS } from "../spec/tools.ts";
import { MEDIA_SPECS } from "../spec/creative.ts";
import { ACCOUNT_SPENDING_LIMIT } from "../spec/bidding.ts";
import { COLUMN_PRESETS, DATE_PRESETS, BREAKDOWNS } from "../spec/reporting.ts";
import type { MetaPaymentMethod } from "../types.ts";
import { zId, zAttribution, err, customErr, raise, failCustom, metaAccount, getBusiness, isValidUrl, DOMAIN_RE, normalizeDomain, normalizeAttribution, round2, fakeDigits } from "./shared.ts";
import { accountDate } from "../../core/clock.ts";

const PAYMENT_FAILURE = "Your payment didn't go through. Check your payment method details or try another payment method.";

function liveCampaigns(state: SimState, accountId: string) {
  return campaignsOf(state, accountId).filter((c) => c.publishedAt !== null && c.status === "ACTIVE");
}

const BREAKDOWN_IDS = new Set<string>(Object.values(BREAKDOWNS).flat().map((b) => b.id));
const zUsername = z.string().min(1).max(50);

const cardBrand = (seed: number, last4: string) => ["Visa", "Mastercard", "American Express", "Discover"][hash(seed, "card", last4) % 4]!;

export const accountCommands: CommandDef[] = [
  defineCommand({
    type: "meta.adAccount.updateSettings",
    description:
      "Ad account settings: default Facebook Page, Instagram account and dataset for new ads, the default attribution setting for new ad sets, account-level placement exclusions (account-wide, and by objective with `placementExclusionsByObjective`: for Sales, Leads and App promotion, whose ad sets can't choose placements manually, this is where placements are excluded), brand safety (inventory filter Expanded/Moderate/Limited, block lists, content type exclusions) and table preferences (column preset, date preset, breakdown).",
    schema: z.object({
      accountId: zId,
      defaultPageId: z.string().nullable().optional(),
      defaultInstagramAccountId: z.string().nullable().optional(),
      defaultDatasetId: z.string().nullable().optional(),
      defaultAttribution: zAttribution.optional(),
      placementExclusions: z.array(z.enum(META_PLACEMENT_POSITIONS)).optional(),
      placementExclusionsByObjective: z
        .partialRecord(z.enum(META_OBJECTIVES), z.array(z.enum(META_PLACEMENT_POSITIONS)))
        .optional()
        .describe("Placement exclusions per campaign objective (each listed objective's array replaces its current list; [] clears it)."),
      brandSafety: z
        .object({
          inventoryFilter: z.enum(INVENTORY_FILTERS.map((f) => f.id) as ["EXPANDED", "MODERATE", "LIMITED"]).optional(),
          blockListIds: z.array(z.string()).optional(),
          contentTypeExclusions: z.array(z.enum(["live_videos", "embedded_videos", "mature_content", "debatable_social_issues", "tragedy_and_conflict"])).optional(),
        })
        .optional(),
      tablePrefs: z.object({ columnPresetId: z.string().optional(), datePreset: z.string().optional(), breakdown: z.string().nullable().optional(), attributionComparison: z.boolean().optional() }).optional(),
    }),
    handler(draft, p, ctx) {
      const { settings, business } = metaAccount(draft, ctx, p.accountId);
      if (p.defaultPageId !== undefined) {
        if (p.defaultPageId && !business.pageIds.includes(p.defaultPageId)) raise(err(ctx, "notFound", { id: p.defaultPageId }, "defaultPageId"));
        settings.defaultPageId = p.defaultPageId;
      }
      if (p.defaultInstagramAccountId !== undefined) {
        if (p.defaultInstagramAccountId && !business.instagramAccountIds.includes(p.defaultInstagramAccountId)) raise(err(ctx, "notFound", { id: p.defaultInstagramAccountId }, "defaultInstagramAccountId"));
        settings.defaultInstagramAccountId = p.defaultInstagramAccountId;
      }
      if (p.defaultDatasetId !== undefined) {
        if (p.defaultDatasetId) {
          const ds = draft.meta.datasets[p.defaultDatasetId];
          if (!ds) raise(err(ctx, "notFound", { id: p.defaultDatasetId }, "defaultDatasetId"));
          if (!ds.accountIds.includes(p.accountId)) raise(err(ctx, "datasetNotConnected", {}, "defaultDatasetId"));
        }
        settings.defaultDatasetId = p.defaultDatasetId;
      }
      if (p.defaultAttribution) {
        settings.defaultAttribution = normalizeAttribution(p.defaultAttribution, settings.defaultAttribution);
        if (settings.defaultAttribution.model === "INCREMENTAL") settings.defaultAttribution = { model: "INCREMENTAL", clickThroughDays: 7, engageThroughDays: 1, viewThroughDays: 1 };
      }
      if (p.placementExclusions) {
        if (p.placementExclusions.includes("facebook:feed") && p.placementExclusions.includes("instagram:stream"))
          failCustom(ctx, { title: "Can't exclude these placements", message: "You can't exclude both Facebook Feed and Instagram feed at the account level.", field: "placementExclusions" });
        settings.placementExclusions = [...new Set(p.placementExclusions)];
      }
      if (p.placementExclusionsByObjective) {
        const next = { ...(settings.placementExclusionsByObjective ?? {}) };
        for (const [objective, list] of Object.entries(p.placementExclusionsByObjective)) {
          if (!list) continue;
          if (list.includes("facebook:feed") && list.includes("instagram:stream"))
            failCustom(ctx, {
              title: "Can't exclude these placements",
              message: `You can't exclude both Facebook Feed and Instagram feed for ${OBJECTIVES[objective as keyof typeof OBJECTIVES].label} campaigns.`,
              field: `placementExclusionsByObjective.${objective}`,
            });
          if (list.length) next[objective] = [...new Set(list)];
          else delete next[objective];
        }
        settings.placementExclusionsByObjective = next;
      }
      if (p.brandSafety) {
        if (p.brandSafety.blockListIds)
          for (const [i, id] of p.brandSafety.blockListIds.entries()) if (!business.blockLists.some((b) => b.id === id)) raise(err(ctx, "notFound", { id }, `brandSafety.blockListIds.${i}`));
        settings.brandSafety = {
          inventoryFilter: p.brandSafety.inventoryFilter ?? settings.brandSafety.inventoryFilter,
          blockListIds: p.brandSafety.blockListIds ?? settings.brandSafety.blockListIds,
          contentTypeExclusions: p.brandSafety.contentTypeExclusions ?? settings.brandSafety.contentTypeExclusions,
        };
      }
      if (p.tablePrefs) {
        const t = p.tablePrefs;
        if (t.columnPresetId && !COLUMN_PRESETS[t.columnPresetId] && draft.meta.columnPresets[t.columnPresetId]?.accountId !== p.accountId) raise(err(ctx, "notFound", { id: t.columnPresetId }, "tablePrefs.columnPresetId"));
        if (t.datePreset && !DATE_PRESETS.some((d) => d.id === t.datePreset)) failCustom(ctx, { title: "Invalid date range", message: `"${t.datePreset}" isn't a valid date range.`, field: "tablePrefs.datePreset" });
        if (t.breakdown && !BREAKDOWN_IDS.has(t.breakdown)) failCustom(ctx, { title: "Invalid breakdown", message: `"${t.breakdown}" isn't a valid breakdown.`, field: "tablePrefs.breakdown" });
        settings.tablePrefs = { ...settings.tablePrefs, ...Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) };
      }
      ctx.ref(p.accountId);
      return { settings };
    },
  }),

  defineCommand({
    type: "meta.adAccount.setSpendingLimit",
    description:
      "Account spending limit (Billing and payments > Payment settings). Not available for prepaid (available funds) accounts. 'change' sets a limit no lower than what's been spent since the last reset (at most 10 limit changes per day); 'reset' starts counting spend from zero again; 'remove' deletes the limit. Ads stop when the account reaches its limit.",
    schema: z.object({ accountId: zId, action: z.enum(ACCOUNT_SPENDING_LIMIT.actions), amount: z.number().positive().max(100_000_000).optional() }),
    handler(draft, p, ctx) {
      const { settings } = metaAccount(draft, ctx, p.accountId);
      const acct = draft.accounts[p.accountId]!;
      const spentSinceReset = round2(acct.amountSpent - settings.spendingLimitBaseline);
      // Help Center 203321833042958: account spending limits aren't available for accounts that pay
      // with prepaid (available) funds; those ads already stop when the funds run out.
      if (p.action !== "remove" && isPrepaid(settings))
        failCustom(ctx, {
          title: "Not available for prepaid accounts",
          message: "Account spending limits aren't available when you pay with prepaid funds: your ads stop when your available funds run out. To use a limit, add a card in Payment methods and switch to automatic payments.",
          field: "action",
        });
      // Graph: account spending limits can be changed 10 times per day (account's local day).
      if (p.action !== "remove") {
        const today = accountDate(draft, p.accountId);
        const c = settings.spendingLimitChanges?.date === today ? settings.spendingLimitChanges : { date: today, count: 0 };
        if (c.count >= ACCOUNT_SPENDING_LIMIT.maxChangesPerDay)
          failCustom(ctx, { code: "rate_limited", title: "Too many changes", message: "You've made too many changes to your account spending limit. Try again in about an hour.", field: "amount" });
        settings.spendingLimitChanges = { date: today, count: c.count + 1 };
      }
      if (p.action === "change") {
        if (p.amount === undefined) failCustom(ctx, { title: "Enter an amount", message: "Enter a spending limit amount.", field: "amount" });
        const min = Math.max(0.01, spentSinceReset);
        if (p.amount < min) raise(err(ctx, "spendingLimitTooLow", { min: formatMoney(min) }, "amount"));
        settings.spendingLimit = round2(p.amount);
      } else if (p.action === "reset") {
        if (settings.spendingLimit === null) failCustom(ctx, { title: "No spending limit", message: "You don't have an account spending limit to reset.", field: "action" });
        settings.spendingLimitBaseline = acct.amountSpent;
        settings.spendingLimitResetAt = ctx.now;
      } else {
        settings.spendingLimit = null;
      }
      acct.spendCap = settings.spendingLimit === null ? null : round2(settings.spendingLimitBaseline + settings.spendingLimit);
      ctx.ref(p.accountId);
      return {
        spendingLimit: settings.spendingLimit,
        spentSinceReset: round2(acct.amountSpent - settings.spendingLimitBaseline),
        remaining: settings.spendingLimit === null ? null : round2(Math.max(0, settings.spendingLimit - (acct.amountSpent - settings.spendingLimitBaseline))),
        resetAt: settings.spendingLimitResetAt,
      };
    },
  }),

  defineCommand({
    type: "meta.billing.addPaymentMethod",
    description:
      "Add a simulated payment method (credit/debit card, PayPal, bank account, prepaid funds, ad credit). Never enter real card numbers: only the last 4 digits are accepted. simulateFailure: true makes charges to this method fail, to practice the 'Payment failed' / account unsettled flow.",
    schema: z.object({
      accountId: zId,
      type: z.enum(PAYMENT_METHOD_TYPES),
      label: z.string().max(60).optional(),
      last4: z.string().optional(),
      expires: z.string().optional().describe("MM/YY"),
      makePrimary: z.boolean().optional(),
      simulateFailure: z.boolean().optional(),
    }),
    handler(draft, p, ctx) {
      const { settings } = metaAccount(draft, ctx, p.accountId);
      const methods = settings.billing.paymentMethods;
      if (methods.length >= 10) failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: "You can add up to 10 payment methods to an ad account." });
      const card = p.type === "credit_card" || p.type === "debit_card";
      if (p.last4 !== undefined) {
        const digits = p.last4.replace(/\D/g, "");
        if (digits.length > 4) failCustom(ctx, { title: "Only enter the last 4 digits", message: "This is a simulator. For your security, never enter a real card or account number: only the last 4 digits are used.", field: "last4" });
        if (!/^\d{4}$/.test(p.last4)) failCustom(ctx, { title: "Invalid card number", message: "Enter the last 4 digits of the card.", field: "last4" });
      }
      if (card && !p.last4) failCustom(ctx, { title: "Enter card details", message: "Enter the last 4 digits of the card.", field: "last4" });
      if (card) {
        const m = /^(\d{2})\/(\d{2})$/.exec(p.expires ?? "");
        if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) failCustom(ctx, { title: "Invalid expiration date", message: "Enter the expiration date as MM/YY.", field: "expires" });
        const exp = `20${m[2]}-${m[1]}`;
        if (exp < ctx.now.slice(0, 7)) failCustom(ctx, { title: "Card expired", message: "This card has expired. Use a different card.", field: "expires" });
      }
      const label =
        p.label ??
        (card ? `${cardBrand(draft.seed, p.last4!)} ···· ${p.last4}` : p.type === "paypal" ? "PayPal (you@example.com)" : p.type === "bank_account" ? `Bank account ···· ${p.last4 ?? fakeDigits(draft.seed, "bank", 4)}` : p.type === "prepaid_funds" ? "Prepaid funds" : "Ad credit");
      const pm: MetaPaymentMethod = {
        id: `pm_${ctx.nextId("meta:id:pm")}`,
        type: p.type,
        label,
        last4: p.last4 ?? null,
        expires: card ? p.expires! : null,
        isPrimary: methods.length === 0 || !!p.makePrimary,
        simulateFailure: !!p.simulateFailure,
        addedAt: ctx.now,
      };
      if (pm.isPrimary) for (const m of methods) m.isPrimary = false;
      methods.push(pm);
      ctx.ref(p.accountId);
      return { paymentMethod: pm };
    },
  }),

  defineCommand({
    type: "meta.billing.removePaymentMethod",
    description: "Remove a payment method. You can't remove your only payment method while campaigns are running. Removing the primary method makes the next one primary.",
    schema: z.object({ accountId: zId, paymentMethodId: zId }),
    handler(draft, p, ctx) {
      const { settings } = metaAccount(draft, ctx, p.accountId);
      const methods = settings.billing.paymentMethods;
      const idx = methods.findIndex((m) => m.id === p.paymentMethodId);
      if (idx < 0) raise(err(ctx, "notFound", { id: p.paymentMethodId }, "paymentMethodId"));
      if (methods.length === 1 && liveCampaigns(draft, p.accountId).length)
        failCustom(ctx, { code: "payment_method_required", title: "Payment method required", message: "You can't remove your only payment method while you have active campaigns. Add another payment method or turn off your campaigns first.", field: "paymentMethodId" });
      const [removed] = methods.splice(idx, 1);
      if (removed!.isPrimary && methods[0]) methods[0].isPrimary = true;
      return { removed: removed!.id };
    },
  }),

  defineCommand({
    type: "meta.billing.setPrimary",
    description: "Make a payment method the primary one (charged first for billing thresholds and monthly bills).",
    schema: z.object({ accountId: zId, paymentMethodId: zId }),
    handler(draft, p, ctx) {
      const { settings } = metaAccount(draft, ctx, p.accountId);
      const pm = settings.billing.paymentMethods.find((m) => m.id === p.paymentMethodId);
      if (!pm) raise(err(ctx, "notFound", { id: p.paymentMethodId }, "paymentMethodId"));
      for (const m of settings.billing.paymentMethods) m.isPrimary = m === pm;
      return { primary: pm.id };
    },
  }),

  defineCommand({
    type: "meta.billing.payNow",
    description:
      "'Pay now': pay the outstanding balance (default: the failed payment amount, or unbilled spend) with the primary payment method. Clears a failed payment and reactivates an unsettled account if it still has paper money (add more with account.addFunds).",
    schema: z.object({ accountId: zId, amount: z.number().positive().optional(), paymentMethodId: zId.optional() }),
    handler(draft, p, ctx) {
      const { settings } = metaAccount(draft, ctx, p.accountId);
      const b = settings.billing;
      const acct = draft.accounts[p.accountId]!;
      const due = round2(b.failedPayment?.amount ?? b.unbilledSpend);
      if (due <= 0 && p.amount === undefined) failCustom(ctx, { title: "Nothing to pay", message: "You don't have a balance due right now.", field: "amount" });
      const pm = p.paymentMethodId ? b.paymentMethods.find((m) => m.id === p.paymentMethodId) : b.paymentMethods.find((m) => m.isPrimary);
      if (!pm) raise(p.paymentMethodId ? err(ctx, "notFound", { id: p.paymentMethodId }, "paymentMethodId") : err(ctx, "noPaymentMethod", {}, "paymentMethodId"));
      if (pm.simulateFailure) failCustom(ctx, { code: "payment_failed", title: "Payment failed", message: PAYMENT_FAILURE, field: "paymentMethodId" });
      const amount = round2(p.amount ?? due);
      b.transactions.unshift({
        id: `${fakeDigits(draft.seed, `txn:${ctx.nextId("meta:id:txn")}`, 16)}-${fakeDigits(draft.seed, `txn2:${ctx.now}`, 7)}`,
        at: ctx.now,
        kind: "manual_payment",
        amount,
        status: "paid",
        paymentMethodId: pm.id,
        periodFrom: null,
        periodTo: accountDate(draft, p.accountId, ctx.now),
      });
      if (b.transactions.length > 500) b.transactions.length = 500;
      if (b.failedPayment && amount >= b.failedPayment.amount - 0.005) b.failedPayment = null;
      else if (b.failedPayment) b.failedPayment = { ...b.failedPayment, amount: round2(b.failedPayment.amount - amount) };
      b.unbilledSpend = round2(Math.max(0, b.unbilledSpend - amount));
      if (acct.status === "unsettled" && !b.failedPayment && acct.balance > 0) acct.status = "active";
      settings.accountQuality.issues = settings.accountQuality.issues.filter((i) => !(i.code === "PAYMENT_FAILED" && i.source === "commands"));
      ctx.ref(p.accountId);
      return { paid: amount, accountStatus: acct.status, failedPayment: b.failedPayment };
    },
  }),

  defineCommand({
    type: "meta.billing.setPaymentModel",
    description: "Payment settings: 'automatic' (charged when spend reaches your billing threshold and on your monthly billing date) or 'manual' (prepaid funds).",
    schema: z.object({ accountId: zId, model: z.enum(["automatic", "manual"]) }),
    handler(draft, p, ctx) {
      const { settings } = metaAccount(draft, ctx, p.accountId);
      if (p.model === "manual" && !settings.billing.paymentMethods.some((m) => m.type === "prepaid_funds" || m.type === "ad_credit"))
        failCustom(ctx, { title: "Add funds first", message: "Manual payments use prepaid funds. Add prepaid funds to your account before switching.", field: "model" });
      settings.billing.paymentModel = p.model;
      return { paymentModel: p.model };
    },
  }),

  defineCommand({
    type: "meta.business.update",
    description: "Business portfolio info: rename it, or start business verification ('pending', verified after about 24 hours).",
    schema: z.object({ businessId: zId, name: z.string().min(1).max(100).optional(), verificationStatus: z.enum(["pending"]).optional() }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      if (p.name !== undefined) b.name = p.name.trim();
      if (p.verificationStatus) {
        if (b.verificationStatus !== "not_verified") failCustom(ctx, { title: "Verification already started", message: b.verificationStatus === "verified" ? "Your business is already verified." : "Your verification is being reviewed.", field: "verificationStatus" });
        b.verificationStatus = "pending";
      }
      ctx.ref(b.id);
      return { business: { id: b.id, name: b.name, verificationStatus: b.verificationStatus } };
    },
  }),

  defineCommand({
    type: "meta.business.addDomain",
    description: "Add a domain to Brand safety > Domains (e.g. example.com). Verify it with meta.business.verifyDomain.",
    schema: z.object({ businessId: zId, domain: z.string().min(1).max(253) }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      const d = normalizeDomain(p.domain);
      if (!DOMAIN_RE.test(d)) raise(err(ctx, "domainInvalid", {}, "domain"));
      if (b.domains.some((x) => x.domain === d)) failCustom(ctx, { code: "already_exists", title: "Domain already added", message: `${d} has already been added to this business portfolio.`, field: "domain" });
      b.domains.push({ domain: d, verified: false, verifiedAt: null });
      return { domain: d };
    },
  }),

  defineCommand({
    type: "meta.business.verifyDomain",
    description: "Verify a domain (meta-tag method; immediate in the sim). Verified domains let you configure events for that domain.",
    schema: z.object({ businessId: zId, domain: z.string().min(1) }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      const d = normalizeDomain(p.domain);
      const row = b.domains.find((x) => x.domain === d);
      if (!row) raise(err(ctx, "notFound", { id: d }, "domain"));
      row.verified = true;
      row.verifiedAt = ctx.now;
      return { domain: d, verified: true };
    },
  }),

  defineCommand({
    type: "meta.business.removeDomain",
    description: "Remove a domain from the business portfolio.",
    schema: z.object({ businessId: zId, domain: z.string().min(1) }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      const d = normalizeDomain(p.domain);
      if (!b.domains.some((x) => x.domain === d)) raise(err(ctx, "notFound", { id: d }, "domain"));
      b.domains = b.domains.filter((x) => x.domain !== d);
      return { removed: d };
    },
  }),

  defineCommand({
    type: "meta.business.createBlockList",
    description: "Create a brand safety block list: domains and apps where your ads won't appear on Audience Network, Facebook in-stream and ads on Facebook Reels.",
    schema: z.object({ businessId: zId, name: z.string().min(1).max(100), domains: z.array(z.string()).min(1).max(10_000) }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      const domains = [...new Set(p.domains.map(normalizeDomain))];
      domains.forEach((d, i) => {
        if (!DOMAIN_RE.test(d)) raise(err(ctx, "domainInvalid", {}, `domains.${i}`));
      });
      const id = newMetaId(draft, ctx, "misc");
      b.blockLists.push({ id, name: p.name.trim(), domains, createdAt: ctx.now });
      return { id, count: domains.length };
    },
  }),

  defineCommand({
    type: "meta.business.deleteBlockList",
    description: "Delete a block list (also removes it from ad account brand safety settings).",
    schema: z.object({ businessId: zId, blockListId: zId }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      if (!b.blockLists.some((x) => x.id === p.blockListId)) raise(err(ctx, "notFound", { id: p.blockListId }, "blockListId"));
      b.blockLists = b.blockLists.filter((x) => x.id !== p.blockListId);
      for (const id of b.adAccountIds) {
        const s = draft.meta.accounts[id];
        if (s) s.brandSafety.blockListIds = s.brandSafety.blockListIds.filter((x) => x !== p.blockListId);
      }
      return { removed: p.blockListId };
    },
  }),

  defineCommand({
    type: "meta.business.requestPoliticalAuthorization",
    description: "Start the ad authorization process for ads about social issues, elections or politics (identity confirmation). Status goes to 'pending' and is authorized after about 48 hours.",
    schema: z.object({ businessId: zId }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      if (b.politicalAuthorization.status !== "none")
        failCustom(ctx, { title: "Authorization already requested", message: b.politicalAuthorization.status === "authorized" ? "You're already authorized to run ads about social issues, elections or politics." : "Your authorization is being reviewed.", field: "businessId" });
      b.politicalAuthorization.status = "pending";
      return { status: "pending", expectedBy: addHours(ctx.now, 48) };
    },
  }),

  defineCommand({
    type: "meta.business.addDisclaimer",
    description: "Add a 'Paid for by' disclaimer for ads about social issues, elections or politics.",
    schema: z.object({ businessId: zId, paidForBy: z.string().max(100) }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      if (b.politicalAuthorization.status === "none")
        failCustom(ctx, { code: "authorization_required", title: "Get authorized first", message: "Complete the ad authorization process before you add a disclaimer.", field: "businessId" });
      const text = p.paidForBy.trim();
      if (!text) failCustom(ctx, { title: "Enter a disclaimer", message: 'Enter who paid for the ads, like "Paid for by Friends of the Park".', field: "paidForBy" });
      if (/^(n\/?a|none|me|myself|test)$/i.test(text)) failCustom(ctx, { title: "Disclaimer not accepted", message: "Your disclaimer must accurately name the person or organization paying for the ads.", field: "paidForBy" });
      const id = newMetaId(draft, ctx, "misc");
      b.politicalAuthorization.disclaimers.push({ id, paidForBy: text, createdAt: ctx.now });
      return { id };
    },
  }),

  defineCommand({
    type: "meta.page.create",
    description: "Create a simulated Facebook Page in the business portfolio (name up to 75 characters, category, optional username, website, phone and WhatsApp number).",
    schema: z.object({
      businessId: zId,
      name: z.string().min(1).max(75),
      category: z.string().min(1).max(100),
      username: zUsername.optional(),
      website: z.string().optional(),
      phone: z.string().max(30).optional(),
      whatsappNumber: z.string().max(30).optional(),
    }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      validatePageFields(draft, ctx, p, null);
      const id = newMetaId(draft, ctx, "page");
      draft.meta.pages[id] = {
        id,
        businessId: b.id,
        name: p.name.trim(),
        username: p.username ?? null,
        category: p.category,
        profileImage: null,
        coverImage: null,
        website: p.website ?? null,
        phone: p.phone ?? null,
        followers: 0,
        likes: 0,
        createdAt: ctx.now,
        whatsappNumber: p.whatsappNumber ?? null,
        messengerEnabled: true,
      };
      b.pageIds.push(id);
      b.primaryPageId ??= id;
      ctx.ref(id);
      return { id };
    },
  }),

  defineCommand({
    type: "meta.page.update",
    description: "Edit a Facebook Page's name, category, username, website, phone, WhatsApp number, profile/cover image or Messenger setting.",
    schema: z.object({
      pageId: zId,
      name: z.string().min(1).max(75).optional(),
      category: z.string().min(1).max(100).optional(),
      username: zUsername.nullable().optional(),
      website: z.string().nullable().optional(),
      phone: z.string().max(30).nullable().optional(),
      whatsappNumber: z.string().max(30).nullable().optional(),
      profileImage: z.string().nullable().optional(),
      coverImage: z.string().nullable().optional(),
      messengerEnabled: z.boolean().optional(),
    }),
    handler(draft, p, ctx) {
      const page = draft.meta.pages[p.pageId];
      if (!page) raise(err(ctx, "notFound", { id: p.pageId }, "pageId"));
      validatePageFields(draft, ctx, p, page.id);
      const { pageId: _p, ...rest } = p;
      void _p;
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) (page as unknown as Record<string, unknown>)[k] = v;
      ctx.ref(page.id);
      return { page };
    },
  }),

  defineCommand({
    type: "meta.instagram.connect",
    description: "Connect a simulated Instagram professional account to the business portfolio (optionally linked to a Facebook Page).",
    schema: z.object({ businessId: zId, pageId: z.string().optional(), username: z.string().min(1).max(30), name: z.string().max(64).optional(), accountType: z.enum(["business", "creator"]).optional() }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      validateIgUsername(draft, ctx, p.username, null);
      if (p.pageId && !b.pageIds.includes(p.pageId)) raise(err(ctx, "notFound", { id: p.pageId }, "pageId"));
      const id = newMetaId(draft, ctx, "instagram");
      draft.meta.instagramAccounts[id] = { id, businessId: b.id, pageId: p.pageId ?? null, username: p.username.toLowerCase(), name: p.name ?? p.username, profileImage: null, accountType: p.accountType ?? "business", followers: 0, createdAt: ctx.now };
      b.instagramAccountIds.push(id);
      ctx.ref(id);
      return { id };
    },
  }),

  defineCommand({
    type: "meta.instagram.update",
    description: "Edit an Instagram account's username, display name, linked Page or account type.",
    schema: z.object({ instagramAccountId: zId, pageId: z.string().nullable().optional(), username: z.string().min(1).max(30).optional(), name: z.string().max(64).optional(), accountType: z.enum(["business", "creator"]).optional() }),
    handler(draft, p, ctx) {
      const ig = draft.meta.instagramAccounts[p.instagramAccountId];
      if (!ig) raise(err(ctx, "notFound", { id: p.instagramAccountId }, "instagramAccountId"));
      if (p.username) {
        validateIgUsername(draft, ctx, p.username, ig.id);
        ig.username = p.username.toLowerCase();
      }
      if (p.pageId !== undefined) {
        if (p.pageId && !draft.meta.businesses[ig.businessId]!.pageIds.includes(p.pageId)) raise(err(ctx, "notFound", { id: p.pageId }, "pageId"));
        ig.pageId = p.pageId;
      }
      if (p.name !== undefined) ig.name = p.name;
      if (p.accountType) ig.accountType = p.accountType;
      return { instagramAccount: ig };
    },
  }),

  defineCommand({
    type: "meta.app.create",
    description: "Register a simulated app for App promotion: name, store listings (Google Play: play.google.com/store/apps/details?id=..., App Store: apps.apple.com/.../id123) and whether the Meta SDK is installed (needed for app events).",
    schema: z.object({ businessId: zId, name: z.string().min(1).max(100), stores: z.array(z.object({ store: z.enum(APP_STORES), storeUrl: z.string() })).min(1).max(3), sdkInstalled: z.boolean().optional() }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      const stores = p.stores.map((s, i) => ({ store: s.store, storeUrl: s.storeUrl, storeId: parseStoreId(ctx, s.store, s.storeUrl, i) }));
      const id = newMetaId(draft, ctx, "app");
      draft.meta.apps[id] = { id, businessId: b.id, name: p.name.trim(), stores, sdkInstalled: !!p.sdkInstalled, datasetId: null, createdAt: ctx.now };
      b.appIds.push(id);
      ctx.ref(id);
      return { id };
    },
  }),

  defineCommand({
    type: "meta.app.update",
    description: "Edit an app's name, store listings or SDK status.",
    schema: z.object({ appId: zId, name: z.string().min(1).max(100).optional(), stores: z.array(z.object({ store: z.enum(APP_STORES), storeUrl: z.string() })).min(1).max(3).optional(), sdkInstalled: z.boolean().optional() }),
    handler(draft, p, ctx) {
      const app = draft.meta.apps[p.appId];
      if (!app) raise(err(ctx, "notFound", { id: p.appId }, "appId"));
      if (p.name) app.name = p.name.trim();
      if (p.stores) app.stores = p.stores.map((s, i) => ({ store: s.store, storeUrl: s.storeUrl, storeId: parseStoreId(ctx, s.store, s.storeUrl, i) }));
      if (p.sdkInstalled !== undefined) app.sdkInstalled = p.sdkInstalled;
      return { app };
    },
  }),

  defineCommand({
    type: "meta.post.create",
    description: "Publish an organic post on a Facebook Page or Instagram account, so it can be used with 'Use existing post' (Facebook posts up to 63,206 characters; Instagram captions up to 2,200 and need an image or video).",
    schema: z.object({
      pageId: z.string().optional(),
      instagramAccountId: z.string().optional(),
      message: z.string().max(63_206),
      media: z.array(z.object({ kind: z.enum(["image", "video"]), id: z.string() })).max(10).default([]),
      link: z.string().optional(),
    }),
    handler(draft, p, ctx) {
      if (!p.pageId === !p.instagramAccountId) failCustom(ctx, { title: "Choose where to post", message: "Choose a Facebook Page or an Instagram account.", field: "pageId" });
      for (const [i, m] of p.media.entries()) if (!(m.kind === "image" ? draft.meta.images[m.id] : draft.meta.videos[m.id])) raise(err(ctx, "mediaNotFound", {}, `media.${i}`));
      if (p.link && !isValidUrl(p.link)) raise(err(ctx, "urlInvalid", {}, "link"));
      let id: string;
      if (p.pageId) {
        if (!draft.meta.pages[p.pageId]) raise(err(ctx, "notFound", { id: p.pageId }, "pageId"));
        if (!p.message.trim() && !p.media.length) failCustom(ctx, { title: "Post is empty", message: "Write something or add a photo or video.", field: "message" });
        id = `${p.pageId}_${newMetaId(draft, ctx, "post")}`;
      } else {
        if (!draft.meta.instagramAccounts[p.instagramAccountId!]) raise(err(ctx, "notFound", { id: p.instagramAccountId! }, "instagramAccountId"));
        if (p.message.length > 2200) raise(err(ctx, "textTooLong", { field: "Caption", max: "2,200" }, "message"));
        if (!p.media.length) failCustom(ctx, { title: "Add a photo or video", message: "Instagram posts need a photo or video.", field: "media" });
        id = `1789${newMetaId(draft, ctx, "post").slice(4)}`;
      }
      draft.meta.posts[id] = {
        id,
        platform: p.pageId ? "facebook" : "instagram",
        pageId: p.pageId ?? null,
        instagramAccountId: p.instagramAccountId ?? null,
        kind: "organic",
        message: p.message,
        media: p.media,
        link: p.link ?? null,
        createdAt: ctx.now,
        engagement: { reactions: 0, comments: 0, shares: 0, saves: 0 },
        comments: [],
        eligibleForAds: true,
      };
      ctx.ref(id);
      return { id };
    },
  }),

  defineCommand({
    type: "meta.media.uploadImage",
    description:
      "Upload an image to the ad account's media library. JPG or PNG, at least 600 x 600 pixels, up to 30 MB (simulated data URLs must be under 200 KB; bundled paths like /brands/... are fine). Returns {hash} (the image_hash used in ad creatives).",
    schema: z.object({ accountId: zId, name: z.string().min(1).max(200), src: z.string().min(1), width: z.number().int().positive(), height: z.number().int().positive(), bytes: z.number().int().positive() }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      checkMediaLimit(draft, ctx, p.accountId);
      checkSrc(ctx, p.src, "image");
      if (p.bytes > MEDIA_SPECS.image.maxBytes) raise(err(ctx, "mediaTooLarge", {}, "bytes"));
      if (p.src.startsWith("data:") && p.src.length * 0.75 > MEDIA_SPECS.image.simMaxDataUrlBytes) raise(err(ctx, "mediaTooLarge", {}, "src"));
      if (p.width < MEDIA_SPECS.image.minWidth) raise(err(ctx, "imageTooSmall", {}, "width"));
      if (p.height < MEDIA_SPECS.image.minHeight) failCustom(ctx, { title: "Image too small", message: "Your image must be at least 600 pixels tall.", field: "height" });
      const h = newImageHash(draft, ctx, p.name);
      draft.meta.images[h] = { hash: h, accountId: p.accountId, name: p.name, src: p.src, width: p.width, height: p.height, bytes: p.bytes, createdAt: ctx.now, generated: false, appeal: 0.35 + (hash(draft.seed, p.name) % 500) / 1000 };
      ctx.ref(h);
      const ratio = p.width / p.height;
      const warnings: string[] = [];
      if (ratio > MEDIA_SPECS.image.aspectRatioRange.max || ratio < MEDIA_SPECS.image.aspectRatioRange.min) warnings.push("This image's aspect ratio will be cropped in most placements.");
      return { hash: h, warnings };
    },
  }),

  defineCommand({
    type: "meta.media.uploadVideo",
    description: "Upload a video to the media library (MP4/MOV/GIF, 1 second to 241 minutes, up to 4 GB). Videos are 'Processing' until the next simulated hour; ads can't publish with a processing video. Returns {id}.",
    schema: z.object({
      accountId: zId,
      title: z.string().min(1).max(255),
      src: z.string().min(1),
      thumbnailSrc: z.string().optional(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      durationSec: z.number().positive(),
      bytes: z.number().int().positive(),
    }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      checkMediaLimit(draft, ctx, p.accountId);
      checkSrc(ctx, p.src, "video");
      if (p.bytes > MEDIA_SPECS.video.maxBytes) failCustom(ctx, { title: "File too large", message: "Videos can be up to 4 GB.", field: "bytes" });
      if (p.src.startsWith("data:") && p.src.length * 0.75 > MEDIA_SPECS.video.simMaxDataUrlBytes) raise(err(ctx, "mediaTooLarge", {}, "src"));
      if (p.durationSec < MEDIA_SPECS.video.minDurationSec || p.durationSec > MEDIA_SPECS.video.maxDurationSec)
        failCustom(ctx, { title: "Invalid video length", message: "Videos must be between 1 second and 241 minutes long.", field: "durationSec" });
      const id = newMetaId(draft, ctx, "video");
      draft.meta.videos[id] = {
        id,
        accountId: p.accountId,
        title: p.title,
        src: p.src,
        thumbnailSrc: p.thumbnailSrc ?? null,
        width: p.width,
        height: p.height,
        durationSec: p.durationSec,
        bytes: p.bytes,
        status: "processing",
        readyAt: addHours(ctx.now, 1),
        createdAt: ctx.now,
        appeal: 0.4 + (hash(draft.seed, p.title, "video") % 500) / 1000,
      };
      ctx.ref(id);
      return { id, status: "processing", readyAt: draft.meta.videos[id]!.readyAt };
    },
  }),

  defineCommand({
    type: "meta.media.rename",
    description: "Rename an image or video in the media library.",
    schema: z.object({ accountId: zId, kind: z.enum(["image", "video"]), id: zId, name: z.string().min(1).max(255) }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      if (p.kind === "image") {
        const img = draft.meta.images[p.id];
        if (!img || img.accountId !== p.accountId) raise(err(ctx, "mediaNotFound", {}, "id"));
        img.name = p.name;
      } else {
        const v = draft.meta.videos[p.id];
        if (!v || v.accountId !== p.accountId) raise(err(ctx, "mediaNotFound", {}, "id"));
        v.title = p.name;
      }
      return { id: p.id };
    },
  }),

  defineCommand({
    type: "meta.media.delete",
    description: "Delete an image or video from the media library. Media used by active ads can't be deleted.",
    schema: z.object({ accountId: zId, kind: z.enum(["image", "video"]), id: zId }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      const exists = p.kind === "image" ? draft.meta.images[p.id] : draft.meta.videos[p.id];
      if (!exists || exists.accountId !== p.accountId) raise(err(ctx, "mediaNotFound", {}, "id"));
      const used = Object.values(draft.meta.ads).filter((a) => a.accountId === p.accountId && a.status === "ACTIVE" && a.publishedAt !== null && JSON.stringify(a.creative).includes(`"${p.id}"`));
      if (used.length)
        failCustom(ctx, { code: "in_use", title: "Media in use", message: `This ${p.kind} is used in ${used.length} active ${used.length === 1 ? "ad" : "ads"}. Turn off or edit those ads before deleting it.`, field: "id" });
      if (p.kind === "image") delete draft.meta.images[p.id];
      else delete draft.meta.videos[p.id];
      return { deleted: p.id };
    },
  }),
];

function validatePageFields(state: SimState, ctx: Ctx, p: { name?: string; username?: string | null; website?: string | null; phone?: string | null; whatsappNumber?: string | null }, selfId: string | null) {
  if (p.name !== undefined && /\b(facebook|meta|instagram)\b/i.test(p.name))
    failCustom(ctx, { title: "Page name not allowed", message: "Page names can't include the words Facebook, Meta or Instagram.", field: "name" });
  if (p.username) {
    if (!/^[A-Za-z0-9.]{5,50}$/.test(p.username)) failCustom(ctx, { title: "Invalid username", message: "Usernames must be 5-50 characters and can only contain letters, numbers and periods.", field: "username" });
    if (Object.values(state.meta.pages).some((x) => x.id !== selfId && x.username?.toLowerCase() === p.username!.toLowerCase()))
      failCustom(ctx, { code: "already_exists", title: "Username unavailable", message: "This username isn't available. Try another one.", field: "username" });
  }
  if (p.website && !isValidUrl(p.website)) raise(err(ctx, "urlInvalid", {}, "website"));
  for (const k of ["phone", "whatsappNumber"] as const) {
    const v = p[k];
    if (v && !/^\+?[\d\s().-]{7,20}$/.test(v)) failCustom(ctx, { title: "Invalid phone number", message: "Enter a valid phone number.", field: k });
  }
}

function validateIgUsername(state: SimState, ctx: Ctx, u: string, selfId: string | null) {
  if (!/^[a-z0-9._]{1,30}$/i.test(u) || u.startsWith(".") || u.endsWith(".")) failCustom(ctx, { title: "Invalid username", message: "Usernames can only use letters, numbers, underscores and periods (up to 30 characters).", field: "username" });
  if (Object.values(state.meta.instagramAccounts).some((x) => x.id !== selfId && x.username.toLowerCase() === u.toLowerCase()))
    failCustom(ctx, { code: "already_exists", title: "Username unavailable", message: "This username isn't available.", field: "username" });
}

function parseStoreId(ctx: Ctx, store: string, url: string, i: number): string {
  if (store === "google_play") {
    const m = /^https:\/\/play\.google\.com\/store\/apps\/details\?id=([A-Za-z][\w.]+)/.exec(url);
    if (!m) failCustom(ctx, { title: "Invalid store URL", message: "Enter a Google Play URL like https://play.google.com/store/apps/details?id=com.example.app.", field: `stores.${i}.storeUrl` });
    return m[1]!;
  }
  const m = /^https:\/\/apps\.apple\.com\/[\w/-]*id(\d{6,12})/.exec(url);
  if (!m) failCustom(ctx, { title: "Invalid store URL", message: "Enter an App Store URL like https://apps.apple.com/us/app/example/id1234567890.", field: `stores.${i}.storeUrl` });
  return m[1]!;
}

function checkMediaLimit(state: SimState, ctx: Ctx, accountId: string) {
  const n = Object.values(state.meta.images).filter((i) => i.accountId === accountId).length + Object.values(state.meta.videos).filter((v) => v.accountId === accountId).length;
  if (n >= OBJECT_LIMITS.mediaPerAccountSim)
    failCustom(ctx, { code: "limit_reached", title: "Media library full", message: `The simulated media library holds up to ${OBJECT_LIMITS.mediaPerAccountSim} images and videos per ad account. Delete some to upload more.` });
}

function checkSrc(ctx: Ctx, src: string, kind: "image" | "video") {
  const okData = kind === "image" ? /^data:image\/(png|jpe?g|svg\+xml|webp);base64,/.test(src) : /^data:video\/(mp4|quicktime);base64,|^data:image\/gif;base64,/.test(src);
  if (!okData && !src.startsWith("/") && !/^https:\/\//.test(src))
    failCustom(ctx, { title: "Unsupported file", message: kind === "image" ? "Upload a JPG or PNG image." : "Upload an MP4, MOV or GIF video.", field: "src" });
}

export { customErr };
