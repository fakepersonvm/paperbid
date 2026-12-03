// OWNER: google-commands. Goals > Conversions: conversion actions (sources, categories, primary/secondary, counting,
// windows, attribution, enhanced conversions), account-default goals, custom goals and offline conversion imports.
// Rules: spec/conversions.ts (CONVERSION_SOURCES, CONVERSION_DEFAULTS, CONVERSION_CATEGORIES).
// Sources: SOURCES.conversionGoals, SOURCES.conversionWindows, SOURCES.attribution, SOURCES.enhancedConversions,
// Offline import errors: developers.google.com/google-ads/api/reference/rpc/v21/ConversionUploadErrorEnum.ConversionUploadError
// (EXPIRED_EVENT, UNPARSEABLE_GCLID, CLICK_NOT_FOUND). Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { addDays } from "../../core/time.ts";
import { googleFail, googleId, isCurrencyUnit } from "../model.ts";
import type { GoogleConversionAction, GoogleConversionCategory, GoogleConversionOrigin, GoogleCustomConversionGoal } from "../types.ts";
import { CONVERSION_CATEGORIES, CONVERSION_DEFAULTS, CONVERSION_ORIGINS, CONVERSION_SOURCES } from "../spec/conversions.ts";
import { FIELD_LIMITS } from "../spec/limits.ts";
import { zGoal } from "./campaigns.ts";
import { checkName, customerFor, logChange, triggerLearning, zDate, zId } from "./shared.ts";
import { accountDate } from "../../core/clock.ts";

const SOURCES = Object.keys(CONVERSION_SOURCES) as [keyof typeof CONVERSION_SOURCES, ...Array<keyof typeof CONVERSION_SOURCES>];
const CATEGORIES = Object.keys(CONVERSION_CATEGORIES) as [GoogleConversionCategory, ...GoogleConversionCategory[]];
const LEAD_CATEGORIES: GoogleConversionCategory[] = ["CONTACT", "SUBMIT_LEAD_FORM", "BOOK_APPOINTMENT", "SIGNUP", "REQUEST_QUOTE", "GET_DIRECTIONS", "OUTBOUND_CLICK", "PHONE_CALL_LEAD", "IMPORTED_LEAD", "QUALIFIED_LEAD", "CONVERTED_LEAD"];
const CALL_SOURCES = ["AD_CALL", "WEBSITE_CALL", "CLICK_TO_CALL", "UPLOAD_CALLS"];

const zValue = z.object({ mode: z.enum(["SAME_VALUE", "DIFFERENT_VALUES", "NO_VALUE"]), defaultValue: z.number().min(0).default(1), alwaysUseDefault: z.boolean().default(false) });

const zActionSettings = z.object({
  name: z.string().optional(),
  category: z.enum(CATEGORIES).optional(),
  primaryForGoal: z.boolean().optional().describe("Primary action = used for bidding and the Conversions column; secondary = All conv. only"),
  countingType: z.enum(["ONE_PER_CLICK", "MANY_PER_CLICK"]).optional().describe("'One' (recommended for leads) or 'Every' (recommended for purchases)"),
  value: zValue.optional(),
  clickThroughLookbackWindowDays: z.number().int().optional().describe("1-90 days (default 30)"),
  engagedViewLookbackWindowDays: z.number().int().optional().describe("1-30 days (default 3)"),
  viewThroughLookbackWindowDays: z.number().int().optional().describe("1-30 days (default 1)"),
  attributionModel: z.enum(["DATA_DRIVEN", "LAST_CLICK"]).optional(),
  enhancedConversions: z.boolean().optional(),
  reportsNewCustomers: z.boolean().optional(),
  phoneCallDurationSeconds: z.number().int().nullable().optional(),
});

function checkWindow(v: number, spec: { min: number; max: number }, field: string) {
  if (!Number.isInteger(v) || v < spec.min || v > spec.max) googleFail("CONVERSION_WINDOW", { field, params: { min: spec.min, max: spec.max } });
  return v;
}

function tagLabel(ctx: Ctx, tagId: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let s = "";
  for (let i = 0; i < 20; i++) s += alphabet[ctx.rng.int(0, alphabet.length - 1)];
  return `${tagId}/${s}`;
}

/** Smart Bidding campaigns optimizing toward a goal (account default, campaign goals or custom goal). */
export function campaignsUsingGoal(draft: SimState, customerId: string, category: GoogleConversionCategory, origin: GoogleConversionOrigin, actionId?: string) {
  const c = draft.google.customers[customerId];
  return Object.values(draft.google.campaigns).filter((camp) => {
    if (camp.customerId !== customerId || camp.status === "REMOVED") return false;
    const g = camp.conversionGoals;
    if (g.customGoalId) return !!actionId && (draft.google.customConversionGoals[g.customGoalId]?.conversionActionIds.includes(actionId) ?? false);
    if (g.useAccountDefault) return !!c?.conversionGoals.some((x) => x.category === category && x.origin === origin && x.biddable);
    return g.goals.some((x) => x.category === category && x.origin === origin && x.biddable);
  });
}

function relearn(draft: SimState, ctx: Ctx, a: GoogleConversionAction, status: "LEARNING_CONVERSION_TYPE_CHANGE" | "LEARNING_CONVERSION_SETTING_CHANGE") {
  for (const camp of campaignsUsingGoal(draft, a.customerId, a.category, a.origin, a.id)) triggerLearning(camp, status, ctx.now, { smartOnly: true });
}

const label = (a: GoogleConversionAction) => `Conversion action "${a.name}"`;

export const conversionCommands = [
  defineCommand({
    type: "google.conversionAction.create",
    description:
      "Goals > Conversions > New conversion action. Sources: website (Google tag; status Unverified until the tag is detected), GA4 import, offline click/call imports, calls from ads, calls to your website number, app (Firebase/Google Play), store visits/sales, lead form submissions. Category maps to a goal (e.g. Purchases (Website)); the first action in a goal makes it an account-default goal. Defaults: counting 'Every' (leads: 'One'), click-through 30 days, engaged-view 3, view-through 1, data-driven attribution. Returns {id, tagSnippetLabel}.",
    schema: zActionSettings.extend({ customerId: zId, name: z.string(), category: z.enum(CATEGORIES), source: z.enum(SOURCES) }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, FIELD_LIMITS.conversionActionName);
      if (Object.values(draft.google.conversionActions).some((a) => a.customerId === c.id && a.status !== "REMOVED" && a.name.toLowerCase() === name.toLowerCase())) googleFail("CONVERSION_DUPLICATE_NAME", { field: "name" });
      const src = CONVERSION_SOURCES[p.source];
      const isLead = LEAD_CATEGORIES.includes(p.category);
      if (p.phoneCallDurationSeconds !== undefined && p.phoneCallDurationSeconds !== null && !CALL_SOURCES.includes(p.source)) googleFail("VALUE_MUST_BE_UNSET", { field: "phoneCallDurationSeconds", message: "Call length only applies to call conversions" });
      if (p.phoneCallDurationSeconds !== undefined && p.phoneCallDurationSeconds !== null && !(p.phoneCallDurationSeconds >= 0 && p.phoneCallDurationSeconds <= 600)) googleFail("INVALID_VALUE", { field: "phoneCallDurationSeconds", message: "Enter a call length between 0 and 600 seconds" });
      if (p.enhancedConversions && !c.settings.customerDataTermsAccepted) googleFail("CUSTOMER_DATA_TERMS", { field: "enhancedConversions" });
      if (p.value && p.value.mode !== "NO_VALUE" && !isCurrencyUnit(p.value.defaultValue)) googleFail("INVALID_VALUE", { field: "value.defaultValue", message: "Enter a value with at most 2 decimal places" });
      const id = googleId(ctx, "conversionAction");
      const a: GoogleConversionAction = {
        id,
        customerId: c.id,
        name,
        category: p.category,
        origin: src.origin,
        source: p.source,
        status: "ENABLED",
        primaryForGoal: p.primaryForGoal ?? true,
        countingType: p.countingType ?? (isLead ? CONVERSION_DEFAULTS.leadCountingType : CONVERSION_DEFAULTS.countingType),
        value: p.value ? { mode: p.value.mode, defaultValue: p.value.mode === "NO_VALUE" ? 0 : p.value.defaultValue, currencyCode: "USD", alwaysUseDefault: p.value.alwaysUseDefault } : { mode: p.category === "PURCHASE" ? "DIFFERENT_VALUES" : "SAME_VALUE", defaultValue: 1, currencyCode: "USD", alwaysUseDefault: false },
        clickThroughLookbackWindowDays: checkWindow(p.clickThroughLookbackWindowDays ?? CONVERSION_DEFAULTS.clickThroughDays.default, CONVERSION_DEFAULTS.clickThroughDays, "clickThroughLookbackWindowDays"),
        engagedViewLookbackWindowDays: checkWindow(p.engagedViewLookbackWindowDays ?? CONVERSION_DEFAULTS.engagedViewDays.default, CONVERSION_DEFAULTS.engagedViewDays, "engagedViewLookbackWindowDays"),
        viewThroughLookbackWindowDays: checkWindow(p.viewThroughLookbackWindowDays ?? CONVERSION_DEFAULTS.viewThroughDays.default, CONVERSION_DEFAULTS.viewThroughDays, "viewThroughLookbackWindowDays"),
        attributionModel: p.attributionModel ?? c.settings.defaultAttributionModel,
        enhancedConversions: p.enhancedConversions ?? false,
        reportsNewCustomers: p.reportsNewCustomers ?? p.category === "PURCHASE",
        phoneCallDurationSeconds: CALL_SOURCES.includes(p.source) ? (p.phoneCallDurationSeconds ?? CONVERSION_DEFAULTS.phoneCallSeconds) : null,
        tagSnippetLabel: src.needsTag ? tagLabel(ctx, c.googleTag.tagId) : null,
        trackingStatus: src.needsTag ? "UNVERIFIED" : "NO_RECENT_CONVERSIONS",
        lastConversionAt: null,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      };
      if (a.clickThroughLookbackWindowDays < a.viewThroughLookbackWindowDays) googleFail("INVALID_VALUE", { field: "viewThroughLookbackWindowDays", message: "View-through window can't be longer than the click-through window" });
      draft.google.conversionActions[id] = a;
      const goalExists = c.conversionGoals.find((g) => g.category === a.category && g.origin === a.origin);
      if (!goalExists) c.conversionGoals.push({ category: a.category, origin: a.origin, biddable: a.primaryForGoal });
      else if (a.primaryForGoal) relearn(draft, ctx, a, "LEARNING_CONVERSION_TYPE_CHANGE");
      logChange(draft, ctx, { customerId: c.id, resourceType: "CONVERSION_ACTION", resourceId: id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name", "category", "source"], oldValue: null, newValue: { name, category: a.category, source: a.source, primaryForGoal: a.primaryForGoal }, summary: `${label(a)} created (${CONVERSION_CATEGORIES[a.category].action}, ${CONVERSION_SOURCES[a.source].label}, ${a.primaryForGoal ? "Primary" : "Secondary"})` });
      ctx.ref(id);
      const warnings: string[] = [];
      if (src.needsTag && !c.googleTag.installed) warnings.push("Install the Google tag on your website so this conversion action can start recording conversions.");
      return { id, tagSnippetLabel: a.tagSnippetLabel, trackingStatus: a.trackingStatus, goal: `${CONVERSION_CATEGORIES[a.category].goal} (${CONVERSION_ORIGINS[a.origin]})`, warnings };
    },
  }),
  defineCommand({
    type: "google.conversionAction.update",
    description: "Edit a conversion action: name, category, primary/secondary, counting, value, conversion windows, attribution model, enhanced conversions, call length, or hide it (status HIDDEN). The source can't be changed. Changing primary status or category puts affected Smart Bidding campaigns into learning; window/counting changes trigger a conversion setting change.",
    schema: zActionSettings.extend({ conversionActionId: zId, status: z.enum(["ENABLED", "HIDDEN"]).optional(), source: z.string().optional() }),
    handler(draft, p, ctx) {
      const a = draft.google.conversionActions[p.conversionActionId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "conversion action" }, field: "conversionActionId" });
      const c = customerFor(draft, ctx, a.customerId);
      if (a.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "conversion action" }, field: "conversionActionId" });
      if (p.source !== undefined && p.source !== a.source) googleFail("IMMUTABLE_FIELD", { field: "source", params: { entity: "conversion action" } });
      const before = structuredClone(a);
      if (p.name !== undefined) {
        const name = checkName(p.name, FIELD_LIMITS.conversionActionName);
        if (Object.values(draft.google.conversionActions).some((o) => o.id !== a.id && o.customerId === a.customerId && o.status !== "REMOVED" && o.name.toLowerCase() === name.toLowerCase())) googleFail("CONVERSION_DUPLICATE_NAME", { field: "name" });
        a.name = name;
      }
      if (p.category !== undefined) a.category = p.category;
      if (p.primaryForGoal !== undefined) a.primaryForGoal = p.primaryForGoal;
      if (p.countingType !== undefined) a.countingType = p.countingType;
      if (p.value) a.value = { mode: p.value.mode, defaultValue: p.value.mode === "NO_VALUE" ? 0 : p.value.defaultValue, currencyCode: "USD", alwaysUseDefault: p.value.alwaysUseDefault };
      if (p.clickThroughLookbackWindowDays !== undefined) a.clickThroughLookbackWindowDays = checkWindow(p.clickThroughLookbackWindowDays, CONVERSION_DEFAULTS.clickThroughDays, "clickThroughLookbackWindowDays");
      if (p.engagedViewLookbackWindowDays !== undefined) a.engagedViewLookbackWindowDays = checkWindow(p.engagedViewLookbackWindowDays, CONVERSION_DEFAULTS.engagedViewDays, "engagedViewLookbackWindowDays");
      if (p.viewThroughLookbackWindowDays !== undefined) a.viewThroughLookbackWindowDays = checkWindow(p.viewThroughLookbackWindowDays, CONVERSION_DEFAULTS.viewThroughDays, "viewThroughLookbackWindowDays");
      if (a.clickThroughLookbackWindowDays < a.viewThroughLookbackWindowDays) googleFail("INVALID_VALUE", { field: "viewThroughLookbackWindowDays", message: "View-through window can't be longer than the click-through window" });
      if (p.attributionModel !== undefined) a.attributionModel = p.attributionModel;
      if (p.enhancedConversions !== undefined) {
        if (p.enhancedConversions && !c.settings.customerDataTermsAccepted) googleFail("CUSTOMER_DATA_TERMS", { field: "enhancedConversions" });
        a.enhancedConversions = p.enhancedConversions;
      }
      if (p.reportsNewCustomers !== undefined) a.reportsNewCustomers = p.reportsNewCustomers;
      if (p.phoneCallDurationSeconds !== undefined) {
        if (!CALL_SOURCES.includes(a.source)) googleFail("VALUE_MUST_BE_UNSET", { field: "phoneCallDurationSeconds", message: "Call length only applies to call conversions" });
        a.phoneCallDurationSeconds = p.phoneCallDurationSeconds;
      }
      if (p.status !== undefined) a.status = p.status;
      a.updatedAt = ctx.now;
      if (!c.conversionGoals.some((g) => g.category === a.category && g.origin === a.origin)) c.conversionGoals.push({ category: a.category, origin: a.origin, biddable: a.primaryForGoal });
      const fields = (["name", "category", "primaryForGoal", "countingType", "value", "clickThroughLookbackWindowDays", "engagedViewLookbackWindowDays", "viewThroughLookbackWindowDays", "attributionModel", "enhancedConversions", "reportsNewCustomers", "phoneCallDurationSeconds", "status"] as const).filter((f) => JSON.stringify(before[f]) !== JSON.stringify(a[f]));
      if (fields.some((f) => f === "primaryForGoal" || f === "category" || f === "status")) {
        relearn(draft, ctx, before, "LEARNING_CONVERSION_TYPE_CHANGE");
        relearn(draft, ctx, a, "LEARNING_CONVERSION_TYPE_CHANGE");
      } else if (fields.some((f) => f === "countingType" || f.endsWith("WindowDays") || f === "attributionModel" || f === "value")) relearn(draft, ctx, a, "LEARNING_CONVERSION_SETTING_CHANGE");
      if (fields.length)
        logChange(draft, ctx, {
          customerId: a.customerId,
          resourceType: "CONVERSION_ACTION",
          resourceId: a.id,
          operation: "UPDATE",
          campaignId: null,
          adGroupId: null,
          changedFields: [...fields],
          oldValue: Object.fromEntries(fields.map((f) => [f, before[f]])),
          newValue: Object.fromEntries(fields.map((f) => [f, a[f]])),
          summary: fields.includes("primaryForGoal") ? `${label(a)} changed from ${before.primaryForGoal ? "Primary" : "Secondary"} to ${a.primaryForGoal ? "Primary" : "Secondary"}` : `${label(a)} edited (${fields.join(", ")})`,
        });
      return { id: a.id, changedFields: fields };
    },
  }),
  defineCommand({
    type: "google.conversionAction.remove",
    description: "Remove a conversion action. Historical conversions stay in reports; Smart Bidding campaigns that used it go into learning.",
    schema: z.object({ conversionActionId: zId }),
    handler(draft, p, ctx) {
      const a = draft.google.conversionActions[p.conversionActionId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "conversion action" }, field: "conversionActionId" });
      customerFor(draft, ctx, a.customerId);
      if (a.status === "REMOVED") return { id: a.id };
      if (a.primaryForGoal) relearn(draft, ctx, a, "LEARNING_CONVERSION_TYPE_CHANGE");
      a.status = "REMOVED";
      a.trackingStatus = "REMOVED";
      a.updatedAt = ctx.now;
      for (const g of Object.values(draft.google.customConversionGoals)) if (g.conversionActionIds.includes(a.id)) g.conversionActionIds = g.conversionActionIds.filter((x) => x !== a.id);
      logChange(draft, ctx, { customerId: a.customerId, resourceType: "CONVERSION_ACTION", resourceId: a.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `${label(a)} removed` });
      return { id: a.id };
    },
  }),
  defineCommand({
    type: "google.conversionGoal.setAccountDefault",
    description: "Goals > Summary: choose which goals (category × origin, e.g. Purchases (Website)) are account-default goals used for bidding by campaigns on account defaults. Goals not listed keep their current setting.",
    schema: z.object({ customerId: zId, goals: z.array(zGoal).min(1) }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const before = structuredClone(c.conversionGoals);
      p.goals.forEach((g, i) => {
        const hasAction = Object.values(draft.google.conversionActions).some((a) => a.customerId === c.id && a.status === "ENABLED" && a.category === g.category && a.origin === g.origin);
        if (!hasAction) googleFail("INVALID_VALUE", { field: `goals.${i}`, message: `Add a conversion action for ${CONVERSION_CATEGORIES[g.category].goal} (${CONVERSION_ORIGINS[g.origin]}) first` });
        const existing = c.conversionGoals.find((x) => x.category === g.category && x.origin === g.origin);
        if (existing) existing.biddable = g.biddable;
        else c.conversionGoals.push({ category: g.category, origin: g.origin, biddable: g.biddable });
      });
      const changed = c.conversionGoals.filter((g) => before.find((b) => b.category === g.category && b.origin === g.origin)?.biddable !== g.biddable);
      if (changed.length) for (const camp of Object.values(draft.google.campaigns)) if (camp.customerId === c.id && camp.status !== "REMOVED" && camp.conversionGoals.useAccountDefault && !camp.conversionGoals.customGoalId) triggerLearning(camp, "LEARNING_CONVERSION_TYPE_CHANGE", ctx.now, { smartOnly: true });
      if (changed.length) logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: c.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["conversionGoals"], oldValue: { conversionGoals: before }, newValue: { conversionGoals: c.conversionGoals }, summary: `Account-default goals changed: ${changed.map((g) => `${CONVERSION_CATEGORIES[g.category].goal} (${CONVERSION_ORIGINS[g.origin]}) ${g.biddable ? "added" : "removed"}`).join(", ")}` });
      return { goals: c.conversionGoals };
    },
  }),
  defineCommand({
    type: "google.customGoal.create",
    description: "Goals > Conversions > Custom goals: group specific conversion actions into a custom goal that campaigns can optimize for instead of account-default goals.",
    schema: z.object({ customerId: zId, name: z.string(), conversionActionIds: z.array(zId).min(1) }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, 100);
      if (Object.values(draft.google.customConversionGoals).some((g) => g.customerId === c.id && g.status !== "REMOVED" && g.name.toLowerCase() === name.toLowerCase())) googleFail("DUPLICATE_ELEMENT", { field: "name", params: { thing: "names" }, message: "A custom goal with this name already exists" });
      const ids = checkActions(draft, c.id, p.conversionActionIds);
      const id = googleId(ctx, "customConversionGoal");
      const g: GoogleCustomConversionGoal = { id, customerId: c.id, name, conversionActionIds: ids, status: "ENABLED", createdAt: ctx.now };
      draft.google.customConversionGoals[id] = g;
      logChange(draft, ctx, { customerId: c.id, resourceType: "CONVERSION_ACTION", resourceId: id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["customGoal"], oldValue: null, newValue: { name, conversionActionIds: ids }, summary: `Custom goal "${name}" created with ${ids.length} conversion action${ids.length === 1 ? "" : "s"}` });
      ctx.ref(id);
      return { id };
    },
  }),
  defineCommand({
    type: "google.customGoal.update",
    description: "Rename a custom goal or change its conversion actions (campaigns using it go into learning).",
    schema: z.object({ customGoalId: zId, name: z.string().optional(), conversionActionIds: z.array(zId).min(1).optional() }),
    handler(draft, p, ctx) {
      const g = draft.google.customConversionGoals[p.customGoalId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "custom goal" }, field: "customGoalId" });
      customerFor(draft, ctx, g.customerId);
      if (g.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "custom goal" }, field: "customGoalId" });
      if (p.name !== undefined) g.name = checkName(p.name, 100);
      if (p.conversionActionIds) {
        g.conversionActionIds = checkActions(draft, g.customerId, p.conversionActionIds);
        for (const camp of Object.values(draft.google.campaigns)) if (camp.conversionGoals.customGoalId === g.id) triggerLearning(camp, "LEARNING_CONVERSION_TYPE_CHANGE", ctx.now, { smartOnly: true });
      }
      logChange(draft, ctx, { customerId: g.customerId, resourceType: "CONVERSION_ACTION", resourceId: g.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["customGoal"], oldValue: null, newValue: { name: g.name, conversionActionIds: g.conversionActionIds }, summary: `Custom goal "${g.name}" edited` });
      return { id: g.id };
    },
  }),
  defineCommand({
    type: "google.customGoal.remove",
    description: "Remove a custom goal. It can't be removed while campaigns use it.",
    schema: z.object({ customGoalId: zId }),
    handler(draft, p, ctx) {
      const g = draft.google.customConversionGoals[p.customGoalId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "custom goal" }, field: "customGoalId" });
      customerFor(draft, ctx, g.customerId);
      if (Object.values(draft.google.campaigns).some((c) => c.status !== "REMOVED" && c.conversionGoals.customGoalId === g.id)) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "customGoalId", params: { entity: "custom goal" }, message: "This custom goal is used by campaigns. Change their goals first." });
      g.status = "REMOVED";
      logChange(draft, ctx, { customerId: g.customerId, resourceType: "CONVERSION_ACTION", resourceId: g.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `Custom goal "${g.name}" removed` });
      return { id: g.id };
    },
  }),
  defineCommand({
    type: "google.conversions.upload",
    description:
      "Import offline conversions (Goals > Uploads) for an 'Import from clicks' or 'Import from calls' conversion action: rows of {date (click date), conversions, value?, campaignId?, gclid?}. Rows older than the click-through window or in the future are rejected per row (partial failure, like the API). Imported conversions appear in reports after processing (delivery attributes them to clicks).",
    schema: z.object({
      customerId: zId,
      conversionActionId: zId,
      rows: z.array(z.object({ date: zDate, conversions: z.number().positive().max(100_000), value: z.number().min(0).optional(), campaignId: z.string().optional(), gclid: z.string().optional(), conversionTime: z.string().optional() })).min(1).max(2000),
    }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const a = draft.google.conversionActions[p.conversionActionId];
      if (!a || a.customerId !== c.id) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "conversion action" }, field: "conversionActionId" });
      if (a.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "conversion action" }, field: "conversionActionId" });
      if (a.source !== "UPLOAD_CLICKS" && a.source !== "UPLOAD_CALLS") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "conversionActionId", params: { entity: "conversion action" }, message: "Choose an 'Import from clicks' or 'Import from calls' conversion action" });
      const todayD = accountDate(draft, c.id, ctx.now);
      const oldest = addDays(todayD, -a.clickThroughLookbackWindowDays);
      const accepted: Array<{ date: string; conversions: number; value: number; campaignId: string | null; gclid: string | null }> = [];
      const errors: Array<{ index: number; field: string; message: string; platformCode: string }> = [];
      p.rows.forEach((r, i) => {
        if (r.date > todayD) return errors.push({ index: i, field: `rows.${i}.date`, message: "The conversion time can't be in the future", platformCode: "DATE_ERROR.LATER_THAN_MAXIMUM_DATE" });
        if (r.date < oldest) return errors.push({ index: i, field: `rows.${i}.date`, message: `The click is older than the conversion window (${a.clickThroughLookbackWindowDays} days)`, platformCode: "CONVERSION_UPLOAD_ERROR.EXPIRED_EVENT" });
        if (r.campaignId) {
          const camp = draft.google.campaigns[r.campaignId];
          if (!camp || camp.customerId !== c.id) return errors.push({ index: i, field: `rows.${i}.campaignId`, message: "The click wasn't found in this account", platformCode: "CONVERSION_UPLOAD_ERROR.CLICK_NOT_FOUND" });
        }
        if (r.gclid !== undefined && !/^[A-Za-z0-9_-]{20,}$/.test(r.gclid)) return errors.push({ index: i, field: `rows.${i}.gclid`, message: "The Google Click ID can't be decoded", platformCode: "CONVERSION_UPLOAD_ERROR.UNPARSEABLE_GCLID" });
        accepted.push({ date: r.date, conversions: r.conversions, value: r.value ?? (a.value.mode === "NO_VALUE" ? 0 : a.value.defaultValue * r.conversions), campaignId: r.campaignId ?? null, gclid: r.gclid ?? null });
      });
      if (accepted.length) {
        // Inbox for the delivery team: attributed to clicks within the window and written as StatRows.
        const rt = (draft.google.runtime.customers[c.id] ??= {});
        const inbox = ((rt.offlineConversionUploads as unknown[]) ??= []) as Array<Record<string, unknown>>;
        inbox.push({ uploadId: `upl_${ctx.nextId("google:conversionUpload")}`, conversionActionId: a.id, receivedAt: ctx.now, rows: accepted });
        if (inbox.length > 200) inbox.splice(0, inbox.length - 200);
      }
      logChange(draft, ctx, { customerId: c.id, resourceType: "CONVERSION_ACTION", resourceId: a.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["upload"], oldValue: null, newValue: { accepted: accepted.length, rejected: errors.length }, summary: `Offline conversions uploaded to "${a.name}": ${accepted.length} rows accepted, ${errors.length} rejected` });
      return { accepted: accepted.length, rejected: errors.length, errors, status: accepted.length ? "PROCESSING" : "FAILED" };
    },
  }),
];

function checkActions(draft: SimState, customerId: string, ids: string[]): string[] {
  const seen = new Set<string>();
  return ids.map((id, i) => {
    const a = draft.google.conversionActions[id];
    if (!a || a.customerId !== customerId || a.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "conversion action" }, field: `conversionActionIds.${i}` });
    if (seen.has(id)) googleFail("DUPLICATE_ELEMENT", { field: `conversionActionIds.${i}`, params: { thing: "conversion actions" } });
    seen.add(id);
    return id;
  });
}
