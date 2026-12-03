// OWNER: google-commands. Keyword Planner plans (Tools > Planning > Keyword Planner > Saved plans): create, edit,
// remove, and "Create campaign" from a plan (a Search campaign built with the same validation as campaign.create).
// Ideas and forecasts are reporting queries owned by delivery. Sources: SOURCES.keywordPlanner. Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { addDays } from "../../core/time.ts";
import { googleFail, googleId, normalizeKeyword, validateKeywordText } from "../model.ts";
import type { GoogleKeywordPlan } from "../types.ts";
import { parseKeywordNotation } from "../spec/keywords.ts";
import { createCampaignInternal } from "./campaigns.ts";
import { zBidding } from "./budgets.ts";
import { checkBid, checkDate, checkName, customerFor, inPath, logChange, zDate, zId } from "./shared.ts";
import { checkGeoId, checkLanguageId } from "./targeting.ts";
import { accountDate } from "../../core/clock.ts";
import type { ISODate } from "../../core/time.ts";

const zKw = z.object({ text: z.string(), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]).optional(), maxCpc: z.number().nullable().optional() });
const zPlanAdGroup = z.object({ name: z.string(), maxCpc: z.number().nullable().optional(), keywords: z.array(zKw).max(10_000) });
const zBid = z.object({ type: z.enum(["MANUAL_CPC", "MAXIMIZE_CLICKS", "MAXIMIZE_CONVERSIONS"]).default("MANUAL_CPC"), maxCpc: z.number().nullable().default(null), dailyBudget: z.number().nullable().default(null), targetCpa: z.number().nullable().default(null) });

const zPlanFields = z.object({
  name: z.string(),
  forecastStart: zDate.optional().describe("Default: first day of next month"),
  forecastEnd: zDate.optional().describe("Default: last day of next month"),
  network: z.enum(["GOOGLE_SEARCH", "GOOGLE_SEARCH_AND_PARTNERS"]).default("GOOGLE_SEARCH"),
  geoTargetConstantIds: z.array(z.number().int()).default([2840]),
  languageConstantIds: z.array(z.number().int()).default([1000]),
  bidStrategy: zBid.default({ type: "MANUAL_CPC", maxCpc: null, dailyBudget: null, targetCpa: null }),
  adGroups: z.array(zPlanAdGroup).max(200).optional(),
  keywords: z.array(zKw).max(10_000).optional().describe("Keywords for a single ad group 'Ad group 1'"),
  negativeKeywords: z.array(z.object({ text: z.string(), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]).optional() })).default([]),
  conversionRate: z.number().min(0).max(1).nullable().default(null),
  conversionValue: z.number().min(0).nullable().default(null),
});

/** Update payload: same fields, no defaults (zod applies inner defaults even under .partial()). */
const zPlanUpdate = z.object({
  name: z.string().optional(),
  forecastStart: zDate.optional(),
  forecastEnd: zDate.optional(),
  network: z.enum(["GOOGLE_SEARCH", "GOOGLE_SEARCH_AND_PARTNERS"]).optional(),
  geoTargetConstantIds: z.array(z.number().int()).optional(),
  languageConstantIds: z.array(z.number().int()).optional(),
  bidStrategy: z.object({ type: z.enum(["MANUAL_CPC", "MAXIMIZE_CLICKS", "MAXIMIZE_CONVERSIONS"]), maxCpc: z.number().nullable(), dailyBudget: z.number().nullable(), targetCpa: z.number().nullable() }).optional(),
  adGroups: z.array(zPlanAdGroup).max(200).optional(),
  keywords: z.array(zKw).max(10_000).optional(),
  negativeKeywords: z.array(z.object({ text: z.string(), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]).optional() })).optional(),
  conversionRate: z.number().min(0).max(1).nullable().optional(),
  conversionValue: z.number().min(0).nullable().optional(),
});

function nextMonth(today: string): { start: string; end: string } {
  const d = new Date(today + "T00:00:00Z");
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0));
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

function normKw(k: z.infer<typeof zKw>, field: string) {
  const parsed = k.matchType ? { text: k.text, matchType: k.matchType } : parseKeywordNotation(k.text);
  const text = normalizeKeyword(parsed.text);
  const v = validateKeywordText(text);
  if (v) googleFail(v.key, { field: `${field}.text`, params: v.params });
  return { text, matchType: parsed.matchType, maxCpc: k.maxCpc === null || k.maxCpc === undefined ? null : checkBid(k.maxCpc, `${field}.maxCpc`) };
}

function buildPlanParts(p: z.infer<typeof zPlanUpdate>, ctx: Ctx, t0: ISODate, existing?: GoogleKeywordPlan) {
  const nm = nextMonth(t0);
  const forecastStart = p.forecastStart ? checkDate(p.forecastStart, "forecastStart") : (existing?.forecastStart ?? nm.start);
  const forecastEnd = p.forecastEnd ? checkDate(p.forecastEnd, "forecastEnd") : (existing?.forecastEnd ?? nm.end);
  if (forecastStart < t0) googleFail("DATE_IN_PAST", { field: "forecastStart", message: "Forecasts must start today or later" });
  if (forecastEnd < forecastStart) googleFail("END_BEFORE_START", { field: "forecastEnd" });
  if (forecastEnd > addDays(t0, 365)) googleFail("INVALID_VALUE", { field: "forecastEnd", message: "Forecasts can be up to 1 year ahead" });
  let adGroups = existing?.adGroups ?? [];
  if (p.adGroups || p.keywords) {
    const raw = p.adGroups ?? [{ name: "Ad group 1", maxCpc: null, keywords: p.keywords ?? [] }];
    const names = new Set<string>();
    adGroups = raw.map((g, i) => {
      const name = checkName(g.name, 256, `adGroups.${i}.name`);
      if (names.has(name.toLowerCase())) googleFail("AD_GROUP_DUPLICATE_NAME", { field: `adGroups.${i}.name` });
      names.add(name.toLowerCase());
      const seen = new Set<string>();
      const keywords = g.keywords.map((k, j) => {
        const n = normKw(k, p.adGroups ? `adGroups.${i}.keywords.${j}` : `keywords.${j}`);
        const key = `${n.matchType}:${n.text}`;
        if (seen.has(key)) googleFail("KEYWORD_DUPLICATE", { field: `${p.adGroups ? `adGroups.${i}.keywords.${j}` : `keywords.${j}`}.text`, params: { keyword: n.text } });
        seen.add(key);
        return n;
      });
      return { name, maxCpc: g.maxCpc === null || g.maxCpc === undefined ? null : checkBid(g.maxCpc, `adGroups.${i}.maxCpc`), keywords };
    });
  }
  if (adGroups.reduce((s, g) => s + g.keywords.length, 0) > 10_000) googleFail("TOO_MANY", { field: "keywords", params: { max: "10,000", thing: "keywords per plan" } });
  const geo = p.geoTargetConstantIds ?? existing?.geoTargetConstantIds ?? [2840];
  const lang = p.languageConstantIds ?? existing?.languageConstantIds ?? [1000];
  geo.forEach((g, i) => checkGeoId(g, `geoTargetConstantIds.${i}`));
  lang.forEach((l, i) => checkLanguageId(l, `languageConstantIds.${i}`));
  const negativeKeywords = p.negativeKeywords ? p.negativeKeywords.map((k, i) => normKw(k, `negativeKeywords.${i}`)).map(({ text, matchType }) => ({ text, matchType })) : (existing?.negativeKeywords ?? []);
  const bs = p.bidStrategy ?? existing?.bidStrategy ?? { type: "MANUAL_CPC" as const, maxCpc: null, dailyBudget: null, targetCpa: null };
  if (bs.maxCpc !== null) checkBid(bs.maxCpc, "bidStrategy.maxCpc");
  return { forecastStart, forecastEnd, adGroups, geoTargetConstantIds: geo, languageConstantIds: lang, negativeKeywords, bidStrategy: bs };
}

function getPlan(draft: SimState, ctx: Ctx, id: string): GoogleKeywordPlan {
  const pl = draft.google.keywordPlans[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "plan" }, field: "planId" });
  customerFor(draft, ctx, pl.customerId);
  if (pl.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "plan" }, field: "planId" });
  return pl;
}

export const keywordPlanCommands = [
  defineCommand({
    type: "google.keywordPlan.create",
    description: "Save a Keyword Planner plan: keywords (grouped in ad groups), negative keywords, locations, languages, network (Google Search / + partners), bid strategy and the forecast date range (default next month). Forecasts come from the google.keywordPlanner.forecast query.",
    schema: zPlanFields.extend({ customerId: zId }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, 255);
      if (Object.values(draft.google.keywordPlans).some((k) => k.customerId === p.customerId && k.status !== "REMOVED" && k.name.toLowerCase() === name.toLowerCase())) googleFail("DUPLICATE_ELEMENT", { field: "name", params: { thing: "names" }, message: "A plan with this name already exists" });
      const parts = buildPlanParts(p, ctx, accountDate(draft, p.customerId, ctx.now));
      const id = googleId(ctx, "keywordPlan");
      draft.google.keywordPlans[id] = { id, customerId: p.customerId, name, status: "ENABLED", network: p.network, conversionRate: p.conversionRate, conversionValue: p.conversionValue, createdAt: ctx.now, updatedAt: ctx.now, ...parts };
      ctx.ref(id);
      return { id, forecastStart: parts.forecastStart, forecastEnd: parts.forecastEnd };
    },
  }),
  defineCommand({
    type: "google.keywordPlan.update",
    description: "Edit a saved plan (any of the create fields).",
    schema: zPlanUpdate.extend({ planId: zId }),
    handler(draft, p, ctx) {
      const pl = getPlan(draft, ctx, p.planId);
      if (p.name !== undefined) pl.name = checkName(p.name, 255);
      Object.assign(pl, buildPlanParts(p, ctx, accountDate(draft, pl.customerId, ctx.now), pl));
      if (p.network) pl.network = p.network;
      if (p.conversionRate !== undefined) pl.conversionRate = p.conversionRate;
      if (p.conversionValue !== undefined) pl.conversionValue = p.conversionValue;
      pl.updatedAt = ctx.now;
      return { id: pl.id };
    },
  }),
  defineCommand({
    type: "google.keywordPlan.remove",
    description: "Remove a saved plan.",
    schema: z.object({ planId: zId }),
    handler(draft, p, ctx) {
      const pl = getPlan(draft, ctx, p.planId);
      pl.status = "REMOVED";
      pl.updatedAt = ctx.now;
      return { id: pl.id };
    },
  }),
  defineCommand({
    type: "google.keywordPlan.createCampaign",
    description: "Keyword Planner 'Create campaign': build a Search campaign from the plan's ad groups, keywords, negatives, locations and languages, with your budget and bidding (default: the plan's strategy). Same validation as google.campaign.create; ads still need to be added. Returns the campaign create result.",
    schema: z.object({ planId: zId, name: z.string().optional(), budgetAmount: z.number(), bidding: zBidding.optional(), status: z.enum(["ENABLED", "PAUSED"]).default("PAUSED") }),
    handler(draft, p, ctx) {
      const pl = getPlan(draft, ctx, p.planId);
      if (!pl.adGroups.some((g) => g.keywords.length)) googleFail("REQUIRED_NONEMPTY_LIST", { field: "planId", params: { thing: "keyword to your plan" } });
      const bidding = p.bidding ?? (pl.bidStrategy.type === "MANUAL_CPC" ? { type: "MANUAL_CPC" as const } : pl.bidStrategy.type === "MAXIMIZE_CLICKS" ? { type: "MAXIMIZE_CLICKS" as const, maxCpcBidLimit: pl.bidStrategy.maxCpc } : { type: "MAXIMIZE_CONVERSIONS" as const, targetCpa: pl.bidStrategy.targetCpa });
      const manual = bidding.type === "MANUAL_CPC";
      const res = inPath("plan", () =>
        createCampaignInternal(draft, ctx, {
          customerId: pl.customerId,
          type: "SEARCH",
          objective: "NONE",
          name: p.name ?? pl.name,
          status: p.status,
          draft: false,
          budget: { amount: p.budgetAmount },
          bidding,
          networkSettings: { targetSearchNetwork: pl.network === "GOOGLE_SEARCH_AND_PARTNERS", targetContentNetwork: false },
          locations: pl.geoTargetConstantIds.map((id) => ({ geoTargetConstantId: id })),
          languages: pl.languageConstantIds,
          search: { aiMax: { enabled: false } },
          adGroups: pl.adGroups.map((g) => ({ name: g.name, cpcBid: manual ? (g.maxCpc ?? pl.bidStrategy.maxCpc ?? 1) : undefined, keywords: g.keywords.map((k) => ({ text: k.text, matchType: k.matchType, cpcBid: manual ? k.maxCpc : null })) })),
          negativeKeywords: pl.negativeKeywords,
        }),
      );
      for (const id of res.keywordIds) {
        const k = draft.google.adGroupCriteria[id];
        if (k) k.source = "KEYWORD_PLANNER";
      }
      logChange(draft, ctx, { customerId: pl.customerId, resourceType: "CAMPAIGN", resourceId: res.id, operation: "UPDATE", campaignId: res.id, adGroupId: null, changedFields: ["source"], oldValue: null, newValue: { keywordPlanId: pl.id }, summary: `Campaign created from Keyword Planner plan "${pl.name}"` });
      return res;
    },
  }),
];
