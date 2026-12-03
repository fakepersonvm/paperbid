// OWNER: google-commands. Budgets (campaign, shared, campaign total budgets) and bid strategies (standard + portfolio).
// Rules: spec/budgets.ts (DAILY_BUDGET, TOTAL_BUDGET, SHARED_BUDGETS) and spec/bidding.ts (BID_STRATEGIES, BID_LIMITS).
// Sources: SOURCES.budgetPacingSchedule, SOURCES.totalBudgetsFaq, SOURCES.sharedBudgets, SOURCES.smartBidding,
// SOURCES.ecpc, SOURCES.portfolio (spec/sources.ts). Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { campaignsUsingBudget, campaignsUsingPortfolio, defaultBidStrategyServing, defaultBidding, formatMoney, googleFail, googleId, getBudget } from "../model.ts";
import type { GoogleBidStrategySettings, GoogleBidStrategyType, GoogleBudget, GoogleCampaign, GoogleCampaignBidding, GoogleCampaignSubtype, GoogleCampaignType, GooglePortfolioBidStrategy } from "../types.ts";
import { BID_LIMITS, BID_STRATEGIES, FOCUS_TO_STRATEGY, bidStrategyLabel } from "../spec/bidding.ts";
import { SHARED_BUDGETS, TOTAL_BUDGET } from "../spec/budgets.ts";
import { CAMPAIGN_TYPES, CAMPAIGN_TYPE_LABEL, allowedBidStrategies } from "../spec/campaign-types.ts";
import { FIELD_LIMITS } from "../spec/limits.ts";
import { PMAX_CONTROLS } from "../spec/pmax.ts";
import { checkBid, checkBudgetAmount, checkName, checkRange, customerFor, editableCampaign, isAutomated, logChange, money, pct, triggerLearning, zId } from "./shared.ts";

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

const STRATEGY_TYPES = ["MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "TARGET_CPA", "TARGET_ROAS", "TARGET_IMPRESSION_SHARE", "MAXIMIZE_CLICKS", "MANUAL_CPC", "MANUAL_CPM", "MANUAL_CPV", "TARGET_CPM", "TARGET_CPV", "TARGET_CPC", "COMMISSION"] as const;

export const zBidding = z.object({
  type: z.enum([...STRATEGY_TYPES, "ENHANCED_CPC"]).describe("Bid strategy. ENHANCED_CPC is accepted only to return Google's 'Enhanced CPC is no longer available' error."),
  targetCpa: z.number().nullable().optional().describe("Target CPA in account currency (Maximize conversions optional target; Target CPA required)."),
  targetRoas: z.number().nullable().optional().describe("Target ROAS as a ratio: 4 = 400%."),
  targetImpressionShare: z
    .object({ location: z.enum(["ANYWHERE_ON_PAGE", "TOP_OF_PAGE", "ABSOLUTE_TOP_OF_PAGE"]), fraction: z.number().describe("0.01-1 (65% = 0.65)"), maxCpcBidLimit: z.number().nullable().optional() })
    .nullable()
    .optional(),
  maxCpcBidLimit: z.number().nullable().optional().describe("Maximize clicks 'Maximum CPC bid limit', or portfolio tCPA/tROAS bid limit."),
  minCpcBidLimit: z.number().nullable().optional().describe("Portfolio Target CPA / Target ROAS only."),
  targetCpm: z.number().nullable().optional(),
  targetCpv: z.number().nullable().optional(),
  targetCpc: z.number().nullable().optional(),
  portfolioId: z.string().nullable().optional().describe("Use a portfolio bid strategy from Shared library > Bid strategies."),
  enhancedCpcEnabled: z.boolean().optional(),
  focus: z.enum(["CONVERSIONS", "CONVERSION_VALUE", "CLICKS", "IMPRESSION_SHARE", "VIEWS", "REACH", "INSTALLS", "IN_APP_ACTIONS"]).nullable().optional(),
  appBiddingFocus: z.enum(["INSTALLS", "IN_APP_ACTIONS", "IN_APP_ACTION_VALUE", "PRE_REGISTRATION"]).nullable().optional(),
  exploration: z.object({ enabled: z.boolean(), roasTolerancePercent: z.number() }).nullable().optional().describe("Smart Bidding Exploration (PMax/Shopping tROAS, beta)."),
});
export type BiddingInput = z.infer<typeof zBidding>;

const zPortfolioSettings = zBidding.omit({ portfolioId: true, focus: true, appBiddingFocus: true });

// ---------------------------------------------------------------------------------------------
// Bidding validation
// ---------------------------------------------------------------------------------------------

const targetCpaFmt = (v: number) => formatMoney(v);

function checkTargetCpa(v: number, field: string): number {
  if (!Number.isFinite(v) || v < BID_LIMITS.minTargetCpa) googleFail("TOO_LOW", { field, params: { min: targetCpaFmt(BID_LIMITS.minTargetCpa) } });
  if (v > BID_LIMITS.maxTargetCpa) googleFail("TOO_HIGH", { field, params: { max: targetCpaFmt(BID_LIMITS.maxTargetCpa) } });
  return checkBid(v, field, BID_LIMITS.maxTargetCpa);
}

function checkTargetRoas(v: number, field: string): number {
  checkRange(v, BID_LIMITS.minTargetRoas, BID_LIMITS.maxTargetRoas, field, (n) => `${Math.round(n * 100)}%`);
  return Math.round(v * 10000) / 10000;
}

/** Validate strategy settings (standard or portfolio). Returns normalized settings. */
export function validateStrategySettings(
  input: Omit<BiddingInput, "portfolioId" | "focus" | "appBiddingFocus">,
  opts: { portfolio: boolean; campaignType?: GoogleCampaignType },
  field = "bidding",
): GoogleBidStrategySettings {
  const pre = field ? field + "." : "";
  if (input.type === "ENHANCED_CPC" || input.enhancedCpcEnabled) googleFail("ENHANCED_CPC_REMOVED", { field: input.type === "ENHANCED_CPC" ? `${pre}type` : `${pre}enhancedCpcEnabled` });
  const type = input.type as GoogleBidStrategyType;
  const spec = BID_STRATEGIES[type];
  if (type === "COMMISSION") googleFail("BID_STRATEGY_NOT_SUPPORTED", { field: `${pre}type`, params: { strategy: spec.label, type: opts.campaignType ? CAMPAIGN_TYPE_LABEL[opts.campaignType] : "these" } });
  const allowedFields = new Set<string>(spec.fields);
  if (opts.portfolio && (type === "TARGET_CPA" || type === "TARGET_ROAS")) {
    allowedFields.add("maxCpcBidLimit");
    allowedFields.add("minCpcBidLimit");
  }
  if (!opts.portfolio) allowedFields.delete("minCpcBidLimit");
  if (!opts.portfolio && (type === "TARGET_CPA" || type === "TARGET_ROAS")) allowedFields.delete("maxCpcBidLimit");
  const unset = (k: keyof typeof input, label: string) => {
    if (input[k] !== undefined && input[k] !== null && !allowedFields.has(k as string)) googleFail("VALUE_MUST_BE_UNSET", { field: `${pre}${String(k)}`, message: `${label} isn't used by ${spec.label}` });
  };
  unset("targetCpa", "Target CPA");
  unset("targetRoas", "Target ROAS");
  unset("targetImpressionShare", "Target impression share");
  unset("maxCpcBidLimit", "Maximum CPC bid limit");
  unset("minCpcBidLimit", "Minimum CPC bid limit");
  unset("targetCpm", "Target CPM");
  unset("targetCpv", "Target CPV");
  unset("targetCpc", "Target CPC");

  const s: GoogleBidStrategySettings = { ...defaultBidding(type), enhancedCpcEnabled: false };
  delete (s as Partial<GoogleCampaignBidding>).portfolioId;
  delete (s as Partial<GoogleCampaignBidding>).focus;
  delete (s as Partial<GoogleCampaignBidding>).appBiddingFocus;
  s.targetImpressionShare = null;
  const req = (v: number | null | undefined, target: string, k: string): number => {
    if (v === null || v === undefined) googleFail("TARGET_REQUIRED", { field: `${pre}${k}`, params: { target } });
    return v;
  };
  switch (type) {
    case "TARGET_CPA":
      s.targetCpa = checkTargetCpa(req(input.targetCpa, "CPA", "targetCpa"), `${pre}targetCpa`);
      break;
    case "MAXIMIZE_CONVERSIONS":
      s.targetCpa = input.targetCpa === null || input.targetCpa === undefined ? null : checkTargetCpa(input.targetCpa, `${pre}targetCpa`);
      break;
    case "TARGET_ROAS":
      s.targetRoas = checkTargetRoas(req(input.targetRoas, "ROAS", "targetRoas"), `${pre}targetRoas`);
      break;
    case "MAXIMIZE_CONVERSION_VALUE":
      s.targetRoas = input.targetRoas === null || input.targetRoas === undefined ? null : checkTargetRoas(input.targetRoas, `${pre}targetRoas`);
      break;
    case "TARGET_IMPRESSION_SHARE": {
      const t = input.targetImpressionShare;
      if (!t) googleFail("TARGET_REQUIRED", { field: `${pre}targetImpressionShare`, params: { target: "impression share" } });
      checkRange(t.fraction, BID_LIMITS.minImpressionShare, BID_LIMITS.maxImpressionShare, `${pre}targetImpressionShare.fraction`, (n) => `${Math.round(n * 100)}%`);
      s.targetImpressionShare = {
        location: t.location,
        fraction: Math.round(t.fraction * 10000) / 10000,
        maxCpcBidLimit: t.maxCpcBidLimit === null || t.maxCpcBidLimit === undefined ? null : checkBid(t.maxCpcBidLimit, `${pre}targetImpressionShare.maxCpcBidLimit`),
      };
      break;
    }
    case "TARGET_CPM":
      s.targetCpm = checkBid(req(input.targetCpm, "CPM", "targetCpm"), `${pre}targetCpm`);
      break;
    case "TARGET_CPV":
      s.targetCpv = checkBid(req(input.targetCpv, "CPV", "targetCpv"), `${pre}targetCpv`);
      break;
    case "TARGET_CPC":
      s.targetCpc = checkBid(req(input.targetCpc, "CPC", "targetCpc"), `${pre}targetCpc`);
      break;
    default:
      break;
  }
  if (allowedFields.has("maxCpcBidLimit") && input.maxCpcBidLimit !== null && input.maxCpcBidLimit !== undefined) s.maxCpcBidLimit = checkBid(input.maxCpcBidLimit, `${pre}maxCpcBidLimit`);
  if (allowedFields.has("minCpcBidLimit") && input.minCpcBidLimit !== null && input.minCpcBidLimit !== undefined) s.minCpcBidLimit = checkBid(input.minCpcBidLimit, `${pre}minCpcBidLimit`);
  if (s.maxCpcBidLimit !== null && s.minCpcBidLimit !== null && s.minCpcBidLimit > s.maxCpcBidLimit) googleFail("INVALID_VALUE", { field: `${pre}minCpcBidLimit`, message: "Minimum bid limit must be lower than the maximum bid limit" });
  if (input.exploration) {
    const okType = (type === "MAXIMIZE_CONVERSION_VALUE" || type === "TARGET_ROAS") && (!opts.campaignType || opts.campaignType === "PERFORMANCE_MAX" || opts.campaignType === "SHOPPING");
    if (!okType) googleFail("VALUE_MUST_BE_UNSET", { field: `${pre}exploration`, message: "Smart Bidding Exploration is available for Performance Max and Shopping campaigns that bid on conversion value" });
    if (input.exploration.enabled && !(PMAX_CONTROLS.explorationRoasTolerances as readonly number[]).includes(input.exploration.roasTolerancePercent))
      googleFail("INVALID_VALUE", { field: `${pre}exploration.roasTolerancePercent`, message: `Choose a ROAS tolerance of ${PMAX_CONTROLS.explorationRoasTolerances.join("%, ")}%` });
    s.exploration = input.exploration.enabled ? { enabled: true, roasTolerancePercent: input.exploration.roasTolerancePercent } : null;
  }
  return s;
}

const focusFor = (type: GoogleBidStrategyType): GoogleCampaignBidding["focus"] => {
  const hit = (Object.entries(FOCUS_TO_STRATEGY) as Array<[NonNullable<GoogleCampaignBidding["focus"]>, GoogleBidStrategyType]>).find(([, t]) => t === type);
  if (type === "TARGET_CPA") return "CONVERSIONS";
  if (type === "TARGET_ROAS") return "CONVERSION_VALUE";
  return hit?.[0] ?? null;
};

export interface BiddingContext {
  customerId: string;
  type: GoogleCampaignType;
  subtype: GoogleCampaignSubtype;
  budgetPeriod: GoogleBudget["period"];
}

/** Resolve a campaign's bidding payload (standard or portfolio) with all of Google's rules. */
export function resolveBidding(draft: SimState, cx: BiddingContext, input: BiddingInput, field = "bidding"): GoogleCampaignBidding {
  const pre = field ? field + "." : "";
  const typeLabel = CAMPAIGN_TYPE_LABEL[cx.type];
  if (input.type === "ENHANCED_CPC" || input.enhancedCpcEnabled) googleFail("ENHANCED_CPC_REMOVED", { field: input.type === "ENHANCED_CPC" ? `${pre}type` : `${pre}enhancedCpcEnabled` });
  const allowed = allowedBidStrategies(cx.type, cx.subtype);
  if (input.portfolioId) {
    if (!CAMPAIGN_TYPES[cx.type].supportsPortfolioStrategies) googleFail("PORTFOLIO_NOT_ALLOWED", { field: `${pre}portfolioId`, params: { type: typeLabel } });
    const p = draft.google.biddingStrategies[input.portfolioId];
    if (!p || p.customerId !== cx.customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "bid strategy" }, field: `${pre}portfolioId` });
    if (p.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "bid strategy" }, field: `${pre}portfolioId` });
    const t = p.settings.type;
    const compatible = allowed.includes(t) || (t === "TARGET_CPA" && allowed.includes("MAXIMIZE_CONVERSIONS")) || (t === "TARGET_ROAS" && allowed.includes("MAXIMIZE_CONVERSION_VALUE"));
    if (!compatible) googleFail("BID_STRATEGY_NOT_SUPPORTED", { field: `${pre}portfolioId`, params: { strategy: BID_STRATEGIES[t].label, type: typeLabel } });
    checkTotalBudgetStrategy(cx, t, `${pre}portfolioId`);
    return { ...structuredClone(p.settings), portfolioId: p.id, focus: focusFor(t), appBiddingFocus: null };
  }
  let type = input.type as GoogleBidStrategyType;
  let normalized = { ...input };
  // Search/Shopping/PMax present Target CPA / Target ROAS as targets on Maximize conversions / conversion value.
  if (type === "TARGET_CPA" && !allowed.includes("TARGET_CPA") && allowed.includes("MAXIMIZE_CONVERSIONS")) {
    type = "MAXIMIZE_CONVERSIONS";
    normalized = { ...normalized, type };
  }
  if (type === "TARGET_ROAS" && !allowed.includes("TARGET_ROAS") && allowed.includes("MAXIMIZE_CONVERSION_VALUE")) {
    type = "MAXIMIZE_CONVERSION_VALUE";
    normalized = { ...normalized, type };
  }
  if (!allowed.includes(type)) googleFail("BID_STRATEGY_NOT_SUPPORTED", { field: `${pre}type`, params: { strategy: BID_STRATEGIES[type].label, type: typeLabel } });
  checkTotalBudgetStrategy(cx, type, `${pre}type`);
  const s = validateStrategySettings(normalized, { portfolio: false, campaignType: cx.type }, field);
  if (input.appBiddingFocus && cx.type !== "APP") googleFail("VALUE_MUST_BE_UNSET", { field: `${pre}appBiddingFocus` });
  return {
    ...s,
    portfolioId: null,
    focus: input.focus ?? focusFor(type),
    appBiddingFocus: cx.type === "APP" ? (input.appBiddingFocus ?? (cx.subtype === "APP_ENGAGEMENT" ? "IN_APP_ACTIONS" : cx.subtype === "APP_PRE_REGISTRATION" ? "PRE_REGISTRATION" : "INSTALLS")) : null,
  };
}

function checkTotalBudgetStrategy(cx: BiddingContext, type: GoogleBidStrategyType, field: string) {
  if (cx.budgetPeriod !== "CUSTOM_PERIOD") return;
  const list = TOTAL_BUDGET.bidStrategies[cx.type];
  if (list && !list.includes(type)) googleFail("BID_STRATEGY_NOT_SUPPORTED", { field, params: { strategy: BID_STRATEGIES[type].label, type: `${CAMPAIGN_TYPE_LABEL[cx.type]} campaigns with a total budget` }, message: `${BID_STRATEGIES[type].label} isn't available for campaigns with a campaign total budget` });
}

export function biddingSummary(b: GoogleCampaignBidding): string {
  const label = bidStrategyLabel(b);
  const parts: string[] = [];
  if (b.targetCpa !== null) parts.push(`target CPA ${money(b.targetCpa)}`);
  if (b.targetRoas !== null) parts.push(`target ROAS ${Math.round(b.targetRoas * 100)}%`);
  if (b.targetImpressionShare) parts.push(`${pct(b.targetImpressionShare.fraction)} ${b.targetImpressionShare.location.toLowerCase().replace(/_/g, " ")}`);
  if (b.maxCpcBidLimit !== null) parts.push(`max CPC ${money(b.maxCpcBidLimit)}`);
  if (b.targetCpm !== null) parts.push(`target CPM ${money(b.targetCpm)}`);
  if (b.targetCpv !== null) parts.push(`target CPV ${money(b.targetCpv)}`);
  if (b.targetCpc !== null) parts.push(`target CPC ${money(b.targetCpc)}`);
  return parts.length ? `${label} (${parts.join(", ")})` : label;
}

// ---------------------------------------------------------------------------------------------
// Budget helpers
// ---------------------------------------------------------------------------------------------

export function newBudget(draft: SimState, ctx: Ctx, b: { customerId: string; name: string; period: GoogleBudget["period"]; amount: number | null; totalAmount: number | null; shared: boolean }): GoogleBudget {
  const id = googleId(ctx, "budget");
  const budget: GoogleBudget = {
    id,
    customerId: b.customerId,
    name: b.name,
    status: "ENABLED",
    period: b.period,
    amount: b.amount,
    totalAmount: b.totalAmount,
    explicitlyShared: b.shared,
    deliveryMethod: "STANDARD",
    serving: { spentToday: 0, spentThisMonth: 0, spentTotal: 0, limited: false, recommendedAmount: null, recommendedImpact: null },
    createdAt: ctx.now,
  };
  draft.google.budgets[id] = budget;
  return budget;
}

export const budgetLabel = (b: Pick<GoogleBudget, "period" | "amount" | "totalAmount">): string => (b.period === "DAILY" ? `${money(b.amount)}/day` : `${money(b.totalAmount)} total`);

function sharedBudgetsOf(draft: SimState, customerId: string): GoogleBudget[] {
  return Object.values(draft.google.budgets).filter((b) => b.customerId === customerId && b.explicitlyShared && b.status !== "REMOVED");
}

function editableBudget(draft: SimState, ctx: Ctx, budgetId: string): GoogleBudget {
  const b = getBudget(draft, budgetId);
  customerFor(draft, ctx, b.customerId);
  if (b.status === "REMOVED") googleFail("BUDGET_REMOVED", { field: "budgetId" });
  return b;
}

/** Shared budget usable by a campaign of this type. */
export function checkSharedBudget(draft: SimState, customerId: string, budgetId: string, type: GoogleCampaignType, field: string): GoogleBudget {
  const b = draft.google.budgets[budgetId];
  if (!b || b.customerId !== customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "budget" }, field });
  if (b.status === "REMOVED") googleFail("BUDGET_REMOVED", { field });
  if (!b.explicitlyShared) googleFail("IMPLICIT_BUDGET_MULTIPLE_CAMPAIGNS", { field });
  if (!SHARED_BUDGETS.campaignTypes.includes(type)) googleFail("SHARED_BUDGET_NOT_ALLOWED", { field, params: { type: CAMPAIGN_TYPE_LABEL[type] } });
  return b;
}

/**
 * A budget id given to a campaign: a shared budget (checkSharedBudget rules) or a standalone non-shared budget made
 * with google.budget.create {shared:false} (API: CampaignBudget with explicitly_shared=false), which only one
 * campaign may use. `campaignId` is the campaign that will use it (so re-attaching its own budget is a no-op).
 */
export function checkCampaignBudget(draft: SimState, customerId: string, budgetId: string, type: GoogleCampaignType, field: string, campaignId: string | null = null): GoogleBudget {
  const b = draft.google.budgets[budgetId];
  if (!b || b.customerId !== customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "budget" }, field });
  if (b.status === "REMOVED") googleFail("BUDGET_REMOVED", { field });
  if (b.explicitlyShared) return checkSharedBudget(draft, customerId, budgetId, type, field);
  if (campaignsUsingBudget(draft, b.id).some((c) => c.id !== campaignId)) googleFail("IMPLICIT_BUDGET_MULTIPLE_CAMPAIGNS", { field });
  if (b.period === "CUSTOM_PERIOD" && !TOTAL_BUDGET.campaignTypes.includes(type)) googleFail("TOTAL_BUDGET_NOT_ALLOWED", { field, params: { type: CAMPAIGN_TYPE_LABEL[type] } });
  return b;
}

/** When a campaign stops using its own budget, the implicit budget is removed. */
function retireImplicitBudget(draft: SimState, budgetId: string) {
  const b = draft.google.budgets[budgetId];
  if (b && !b.explicitlyShared && campaignsUsingBudget(draft, budgetId).length === 0) b.status = "REMOVED";
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

export const budgetCommands = [
  defineCommand({
    type: "google.budget.create",
    description:
      "Create a budget. shared=true (default): a shared budget (Tools > Shared library > Shared budgets), daily only, usable by Search, Shopping and Display campaigns. shared=false: a standalone campaign budget (API CampaignBudget with explicitly_shared=false) to attach to exactly one campaign with google.campaign.create budget.budgetId or google.campaign.setBudget; give amount (average daily) or totalAmount (campaign total budget, the campaign then needs an end date 3-90 days out). Campaign budgets can also be created inline by google.campaign.create. Returns {id}.",
    schema: z.object({
      customerId: zId,
      name: z.string(),
      amount: z.number().optional().describe("Average daily budget in account currency"),
      totalAmount: z.number().optional().describe("Campaign total budget (shared=false only)"),
      shared: z.boolean().default(true),
    }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, FIELD_LIMITS.budgetName);
      if ((p.amount === undefined) === (p.totalAmount === undefined)) googleFail("REQUIRED", { field: "amount", message: "Enter an average daily budget or a campaign total budget" });
      if (p.totalAmount !== undefined && p.shared) googleFail("INVALID_VALUE", { field: "totalAmount", message: "Shared budgets must be average daily budgets" });
      const live = Object.values(draft.google.budgets).filter((b) => b.customerId === p.customerId && b.status !== "REMOVED");
      // The API rejects a duplicate name among non-removed budgets (CampaignBudgetError.DUPLICATE_NAME). Shared budgets
      // keep the old rule (unique among shared budgets) because inline campaign budgets are named after their campaign.
      if ((p.shared ? sharedBudgetsOf(draft, p.customerId) : live).some((b) => b.name.toLowerCase() === name.toLowerCase())) googleFail("BUDGET_DUPLICATE_NAME", { field: "name" });
      if (p.shared) {
        const shared = sharedBudgetsOf(draft, p.customerId);
        if (shared.length >= SHARED_BUDGETS.maxPerAccount) googleFail("ACCOUNT_LIMIT", { params: { max: SHARED_BUDGETS.maxPerAccount.toLocaleString("en-US"), thing: "shared budgets" } });
      }
      const amount = p.amount !== undefined ? checkBudgetAmount(p.amount, "amount") : null;
      const totalAmount = p.totalAmount !== undefined ? checkBudgetAmount(p.totalAmount, "totalAmount") : null;
      const b = newBudget(draft, ctx, { customerId: p.customerId, name, period: totalAmount !== null ? "CUSTOM_PERIOD" : "DAILY", amount, totalAmount, shared: p.shared });
      logChange(draft, ctx, { customerId: p.customerId, resourceType: "CAMPAIGN_BUDGET", resourceId: b.id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name", totalAmount !== null ? "totalAmount" : "amount"], oldValue: null, newValue: { name, amount, totalAmount, shared: p.shared }, summary: `${p.shared ? "Shared budget" : "Budget"} "${name}" created: ${budgetLabel(b)}` });
      ctx.ref(b.id);
      return { id: b.id };
    },
  }),
  defineCommand({
    type: "google.budget.update",
    description:
      "Change a budget's amount (average daily budget), campaign total budget amount, or shared budget name. The budget period can't change after creation. Mid-month changes reset the monthly charging limit (spent so far + new budget x remaining days).",
    schema: z.object({ budgetId: zId, amount: z.number().optional(), totalAmount: z.number().optional(), name: z.string().optional(), period: z.enum(["DAILY", "CUSTOM_PERIOD"]).optional() }),
    handler(draft, p, ctx) {
      const b = editableBudget(draft, ctx, p.budgetId);
      if (p.period !== undefined && p.period !== b.period) googleFail("TOTAL_BUDGET_TYPE_IMMUTABLE", { field: "period" });
      const before = structuredClone(b);
      if (p.amount !== undefined) {
        if (b.period !== "DAILY") googleFail("TOTAL_BUDGET_TYPE_IMMUTABLE", { field: "amount" });
        b.amount = checkBudgetAmount(p.amount, "amount");
      }
      if (p.totalAmount !== undefined) {
        if (b.period !== "CUSTOM_PERIOD") googleFail("TOTAL_BUDGET_TYPE_IMMUTABLE", { field: "totalAmount" });
        const t = checkBudgetAmount(p.totalAmount, "totalAmount");
        if (t < b.serving.spentTotal) googleFail("TOTAL_BUDGET_BELOW_SPEND", { field: "totalAmount", params: { spent: formatMoney(b.serving.spentTotal) } });
        b.totalAmount = t;
      }
      if (p.name !== undefined) {
        const name = checkName(p.name, FIELD_LIMITS.budgetName);
        if (b.explicitlyShared && sharedBudgetsOf(draft, b.customerId).some((o) => o.id !== b.id && o.name.toLowerCase() === name.toLowerCase())) googleFail("BUDGET_DUPLICATE_NAME", { field: "name" });
        b.name = name;
      }
      const users = campaignsUsingBudget(draft, b.id);
      const d = diffBudget(before, b);
      if (d) {
        const campaignId = !b.explicitlyShared && users[0] ? users[0].id : null;
        const summary =
          before.amount !== b.amount ? `Budget changed from ${budgetLabel(before)} to ${budgetLabel(b)}` : before.totalAmount !== b.totalAmount ? `Campaign total budget changed from ${budgetLabel(before)} to ${budgetLabel(b)}` : `Budget name changed from "${before.name}" to "${b.name}"`;
        logChange(draft, ctx, { customerId: b.customerId, resourceType: "CAMPAIGN_BUDGET", resourceId: b.id, operation: "UPDATE", campaignId, adGroupId: null, ...d, summary });
      }
      ctx.ref(b.id);
      return { id: b.id, campaigns: users.map((c) => c.id) };
    },
  }),
  defineCommand({
    type: "google.budget.remove",
    description: "Remove a shared budget. Fails with CAMPAIGN_BUDGET_IN_USE while any non-removed campaign uses it.",
    schema: z.object({ budgetId: zId }),
    handler(draft, p, ctx) {
      const b = editableBudget(draft, ctx, p.budgetId);
      if (campaignsUsingBudget(draft, b.id).length > 0) googleFail("BUDGET_IN_USE", { field: "budgetId" });
      b.status = "REMOVED";
      logChange(draft, ctx, { customerId: b.customerId, resourceType: "CAMPAIGN_BUDGET", resourceId: b.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `Shared budget "${b.name}" removed` });
      ctx.ref(b.id);
      return { id: b.id };
    },
  }),
  defineCommand({
    type: "google.campaign.setBudget",
    description:
      "Move a campaign to a shared budget or an unused standalone daily budget ({budgetId}), or give it its own average daily budget ({amount}). Campaigns with a campaign total budget can't switch budget type. Shared budgets: Search, Shopping, Display only.",
    schema: z.object({ campaignId: zId, budgetId: zId.optional(), amount: z.number().optional() }),
    handler(draft, p, ctx) {
      const c = editableCampaign(draft, ctx, p.campaignId);
      const old = getBudget(draft, c.budgetId);
      if ((p.budgetId === undefined) === (p.amount === undefined)) googleFail("REQUIRED", { field: "budgetId", message: "Choose a shared budget or enter an average daily budget" });
      if (old.period === "CUSTOM_PERIOD") googleFail("TOTAL_BUDGET_TYPE_IMMUTABLE", { field: p.budgetId ? "budgetId" : "amount" });
      if (p.budgetId) {
        if (p.budgetId === old.id) return { budgetId: old.id };
        const next = checkCampaignBudget(draft, c.customerId, p.budgetId, c.type, "budgetId", c.id);
        if (next.period !== "DAILY") googleFail("TOTAL_BUDGET_TYPE_IMMUTABLE", { field: "budgetId" });
        if (c.experiment) googleFail("EXPERIMENT_CAMPAIGN_IN_USE", { field: "budgetId" });
        c.budgetId = next.id;
      } else {
        const amount = checkBudgetAmount(p.amount!, "amount");
        if (!old.explicitlyShared) {
          const before = structuredClone(old);
          old.amount = amount;
          logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN_BUDGET", resourceId: old.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, changedFields: ["amount"], oldValue: { amount: before.amount }, newValue: { amount }, summary: `Budget changed from ${budgetLabel(before)} to ${budgetLabel(old)}` });
          ctx.ref(old.id);
          return { budgetId: old.id };
        }
        const nb = newBudget(draft, ctx, { customerId: c.customerId, name: c.name, period: "DAILY", amount, totalAmount: null, shared: false });
        c.budgetId = nb.id;
      }
      retireImplicitBudget(draft, old.id);
      c.updatedAt = ctx.now;
      const nb = draft.google.budgets[c.budgetId]!;
      logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: c.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, changedFields: ["budgetId"], oldValue: { budgetId: old.id }, newValue: { budgetId: nb.id }, summary: `Budget changed from ${old.explicitlyShared ? `"${old.name}" (shared)` : budgetLabel(old)} to ${nb.explicitlyShared ? `"${nb.name}" (shared, ${budgetLabel(nb)})` : budgetLabel(nb)}` });
      ctx.ref(c.id);
      return { budgetId: nb.id };
    },
  }),
  defineCommand({
    type: "google.bidStrategy.create",
    description:
      "Create a portfolio bid strategy (Tools > Shared library > Bid strategies): Maximize conversions, Maximize conversion value, Target CPA, Target ROAS (with optional bid limits), Target impression share or Maximize clicks. Returns {id}.",
    schema: z.object({ customerId: zId, name: z.string(), settings: zPortfolioSettings }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, FIELD_LIMITS.campaignName);
      const existing = Object.values(draft.google.biddingStrategies).filter((s) => s.customerId === p.customerId && s.status !== "REMOVED");
      if (existing.some((s) => s.name.toLowerCase() === name.toLowerCase())) googleFail("BID_STRATEGY_DUPLICATE_NAME", { field: "name" });
      if (p.settings.type !== "ENHANCED_CPC" && !BID_STRATEGIES[p.settings.type as GoogleBidStrategyType].portfolio && !p.settings.enhancedCpcEnabled)
        googleFail("BID_STRATEGY_NOT_SUPPORTED", { field: "settings.type", params: { strategy: BID_STRATEGIES[p.settings.type as GoogleBidStrategyType].label, type: "portfolio" }, message: `${BID_STRATEGIES[p.settings.type as GoogleBidStrategyType].label} can't be used as a portfolio bid strategy` });
      const settings = validateStrategySettings(p.settings, { portfolio: true }, "settings");
      const id = googleId(ctx, "biddingStrategy");
      const s: GooglePortfolioBidStrategy = { id, customerId: p.customerId, name, status: "ENABLED", settings, createdAt: ctx.now, serving: { ...defaultBidStrategyServing(), status: "LEARNING_NEW", reasons: ["LEARNING_NEW"], learningStartedAt: ctx.now, learningEndsAt: null } };
      draft.google.biddingStrategies[id] = s;
      logChange(draft, ctx, { customerId: p.customerId, resourceType: "BIDDING_STRATEGY", resourceId: id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name", "type"], oldValue: null, newValue: { name, type: settings.type }, summary: `Portfolio bid strategy "${name}" created: ${biddingSummary({ ...settings, portfolioId: null, focus: null, appBiddingFocus: null })}` });
      ctx.ref(id);
      return { id };
    },
  }),
  defineCommand({
    type: "google.bidStrategy.update",
    description: "Edit a portfolio bid strategy's name, targets or bid limits. The strategy type can't be changed. Changes apply to every campaign using it.",
    schema: z.object({
      strategyId: zId,
      name: z.string().optional(),
      type: z.string().optional(),
      targetCpa: z.number().nullable().optional(),
      targetRoas: z.number().nullable().optional(),
      maxCpcBidLimit: z.number().nullable().optional(),
      minCpcBidLimit: z.number().nullable().optional(),
      targetImpressionShare: zBidding.shape.targetImpressionShare,
    }),
    handler(draft, p, ctx) {
      const s = draft.google.biddingStrategies[p.strategyId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "bid strategy" }, field: "strategyId" });
      customerFor(draft, ctx, s.customerId);
      if (s.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "bid strategy" }, field: "strategyId" });
      if (p.type !== undefined && p.type !== s.settings.type) googleFail("BID_STRATEGY_TYPE_IMMUTABLE", { field: "type" });
      const before = structuredClone(s);
      if (p.name !== undefined) {
        const name = checkName(p.name, FIELD_LIMITS.campaignName);
        if (Object.values(draft.google.biddingStrategies).some((o) => o.id !== s.id && o.customerId === s.customerId && o.status !== "REMOVED" && o.name.toLowerCase() === name.toLowerCase())) googleFail("BID_STRATEGY_DUPLICATE_NAME", { field: "name" });
        s.name = name;
      }
      const merged = {
        type: s.settings.type,
        targetCpa: p.targetCpa !== undefined ? p.targetCpa : s.settings.targetCpa,
        targetRoas: p.targetRoas !== undefined ? p.targetRoas : s.settings.targetRoas,
        maxCpcBidLimit: p.maxCpcBidLimit !== undefined ? p.maxCpcBidLimit : s.settings.maxCpcBidLimit,
        minCpcBidLimit: p.minCpcBidLimit !== undefined ? p.minCpcBidLimit : s.settings.minCpcBidLimit,
        targetImpressionShare: p.targetImpressionShare !== undefined ? p.targetImpressionShare : s.settings.targetImpressionShare,
        exploration: s.settings.exploration,
      };
      s.settings = validateStrategySettings(merged, { portfolio: true }, "");
      for (const c of campaignsUsingPortfolio(draft, s.id)) {
        Object.assign(c.bidding, structuredClone(s.settings), { portfolioId: s.id });
        c.updatedAt = ctx.now;
      }
      const d = diff(before.settings, s.settings, ["targetCpa", "targetRoas", "maxCpcBidLimit", "minCpcBidLimit", "targetImpressionShare"]);
      const nameChanged = before.name !== s.name;
      if (d || nameChanged)
        logChange(draft, ctx, {
          customerId: s.customerId,
          resourceType: "BIDDING_STRATEGY",
          resourceId: s.id,
          operation: "UPDATE",
          campaignId: null,
          adGroupId: null,
          changedFields: [...(nameChanged ? ["name"] : []), ...(d?.changedFields ?? [])],
          oldValue: { ...(nameChanged ? { name: before.name } : {}), ...(d?.oldValue ?? {}) },
          newValue: { ...(nameChanged ? { name: s.name } : {}), ...(d?.newValue ?? {}) },
          summary: d
            ? `Bid strategy "${s.name}" changed from ${biddingSummary({ ...before.settings, portfolioId: null, focus: null, appBiddingFocus: null })} to ${biddingSummary({ ...s.settings, portfolioId: null, focus: null, appBiddingFocus: null })}`
            : `Bid strategy renamed from "${before.name}" to "${s.name}"`,
        });
      ctx.ref(s.id);
      return { id: s.id };
    },
  }),
  defineCommand({
    type: "google.bidStrategy.remove",
    description: "Remove a portfolio bid strategy. Fails with CANNOT_REMOVE_ASSOCIATED_STRATEGY while campaigns use it.",
    schema: z.object({ strategyId: zId }),
    handler(draft, p, ctx) {
      const s = draft.google.biddingStrategies[p.strategyId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "bid strategy" }, field: "strategyId" });
      customerFor(draft, ctx, s.customerId);
      if (campaignsUsingPortfolio(draft, s.id).length) googleFail("BID_STRATEGY_IN_USE", { field: "strategyId" });
      s.status = "REMOVED";
      logChange(draft, ctx, { customerId: s.customerId, resourceType: "BIDDING_STRATEGY", resourceId: s.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `Portfolio bid strategy "${s.name}" removed` });
      ctx.ref(s.id);
      return { id: s.id };
    },
  }),
  defineCommand({
    type: "google.campaign.setBidding",
    description:
      "Change a campaign's bid strategy (standard or portfolio). Allowed strategies depend on campaign type/subtype; Enhanced CPC was removed (Mar 2025). Changing the strategy type starts a learning period (up to 7 days). Search shows Target CPA / Target ROAS as optional targets on Maximize conversions / conversion value.",
    schema: z.object({ campaignId: zId, bidding: zBidding }),
    handler(draft, p, ctx) {
      const c = editableCampaign(draft, ctx, p.campaignId);
      return setCampaignBidding(draft, ctx, c, p.bidding);
    },
  }),
];

function diff<T extends object>(a: T, b: T, keys: Array<keyof T>) {
  const changedFields: string[] = [];
  const oldValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};
  for (const k of keys) {
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) {
      changedFields.push(String(k));
      oldValue[String(k)] = a[k];
      newValue[String(k)] = b[k];
    }
  }
  return changedFields.length ? { changedFields, oldValue, newValue } : null;
}

function diffBudget(a: GoogleBudget, b: GoogleBudget) {
  return diff(a, b, ["amount", "totalAmount", "name"]);
}

/** Shared implementation used by campaign.setBidding, recommendations and experiments. */
export function setCampaignBidding(draft: SimState, ctx: Ctx, c: GoogleCampaign, input: BiddingInput): { id: string; learning: boolean } {
  const budget = getBudget(draft, c.budgetId);
  const next = resolveBidding(draft, { customerId: c.customerId, type: c.type, subtype: c.subtype, budgetPeriod: budget.period }, input, "bidding");
  const before = structuredClone(c.bidding);
  const typeChanged = before.type !== next.type || before.portfolioId !== next.portfolioId;
  c.bidding = next;
  c.updatedAt = ctx.now;
  if (typeChanged && next.type === "MANUAL_CPC") {
    // Ad groups need a default max. CPC under Manual CPC; Google fills $1.00 when none was set.
    for (const g of Object.values(draft.google.adGroups)) if (g.campaignId === c.id && g.cpcBid === null) g.cpcBid = 1;
  }
  let learning = false;
  if (typeChanged && isAutomated(next.type)) {
    triggerLearning(c, "LEARNING_NEW", ctx.now);
    learning = true;
  } else if (typeChanged) {
    c.serving.bidStrategy = defaultBidStrategyServing();
  }
  const d = diff(before, next, ["type", "targetCpa", "targetRoas", "targetImpressionShare", "maxCpcBidLimit", "targetCpm", "targetCpv", "targetCpc", "portfolioId", "exploration"]);
  if (d) logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: c.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, ...d, summary: `Bid strategy changed from ${biddingSummary(before)} to ${biddingSummary(next)}` });
  ctx.ref(c.id);
  return { id: c.id, learning };
}
