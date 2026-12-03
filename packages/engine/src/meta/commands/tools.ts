// OWNER: meta commands team. Experiments (A/B tests, conversion lift, brand lift), automated rules,
// recommendations (Opportunity score), column presets and saved reports.
//
// Sources (verified 2026-11):
// - A/B testing: 2-5 versions, 1-30 days, variables creative / audience / placement / custom
//   https://www.facebook.com/business/help/1738164643098669
// - Lift studies (Experiments > Conversion lift / Brand lift, holdout groups)
//   https://www.facebook.com/business/help/1693381447650068
// - Automated rules (apply to all active or selected items; actions; conditions; schedule)
//   https://www.facebook.com/business/help/1188085964605553
// - Opportunity score and recommendations https://www.facebook.com/business/help/1176080130318380
import { z } from "zod";
import { defineCommand, type CommandDef, type Ctx, type SimState } from "../../core/types.ts";
import { newMetaId, levelOf } from "../model.ts";
import { EXPERIMENT_TYPES, AB_TEST_VARIABLES, EXPERIMENT_LIMITS, AB_TEST_KEY_METRICS, RULE_ACTIONS, RULE_METRICS, RULE_OPERATORS, RULE_TIME_RANGES, RULE_LIMITS, OBJECT_LIMITS } from "../spec/tools.ts";
import { COLUMNS, DATE_PRESETS, BREAKDOWNS } from "../spec/reporting.ts";
import type { MetaExperiment, MetaExperimentCell, MetaAutomatedRule, MetaLevel } from "../types.ts";
import { zId, zLevel, zDaypart, zDateTime, err, raise, failCustom, metaAccount, isoNorm } from "./shared.ts";

/** Key metrics for lift studies (sim list; Meta reports lift on the selected conversion events / brand poll questions). */
export const LIFT_KEY_METRICS = {
  CONVERSION_LIFT: ["purchases", "leads", "registrations_completed", "app_installs", "conversions", "purchase_value"],
  BRAND_LIFT: ["ad_recall", "brand_awareness", "favorability", "purchase_intent", "message_association"],
} as const;

const COLUMN_IDS = new Set(COLUMNS.map((c) => c.id));
const BREAKDOWN_IDS = new Set<string>(Object.values(BREAKDOWNS).flat().map((b) => b.id));

function experimentsInUse(state: SimState): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of Object.values(state.meta.experiments)) {
    if (e.status !== "scheduled" && e.status !== "running" && e.status !== "draft") continue;
    for (const c of e.cells) for (const id of [...c.campaignIds, ...c.adSetIds]) m.set(id, e.id);
  }
  return m;
}

function clearLinks(state: SimState, exp: MetaExperiment) {
  for (const c of exp.cells) {
    for (const id of c.campaignIds) if (state.meta.campaigns[id]?.experimentId === exp.id) state.meta.campaigns[id]!.experimentId = null;
    for (const id of c.adSetIds) if (state.meta.adSets[id]?.experimentId === exp.id) state.meta.adSets[id]!.experimentId = null;
  }
}

const zCell = z.object({ name: z.string().min(1).max(100).optional(), campaignIds: z.array(zId).max(50).default([]), adSetIds: z.array(zId).max(50).default([]) });

function validateExperimentSetup(
  state: SimState,
  ctx: Ctx,
  accountId: string,
  p: { type: MetaExperiment["type"]; variable?: MetaExperiment["variable"]; cells: z.infer<typeof zCell>[]; keyMetric: string; startTime: string; endTime: string; holdoutPercent?: number },
  selfId: string | null,
) {
  const lift = p.type !== "AB_TEST";
  if (!lift) {
    if (!p.variable) failCustom(ctx, { title: "Choose a variable", message: "Choose what you want to test: creative, audience, placement, custom or campaigns.", field: "variable" });
    if (p.cells.length < EXPERIMENT_LIMITS.minCells || p.cells.length > EXPERIMENT_LIMITS.maxCells) raise(err(ctx, "experimentNeedsCells", {}, "cells"));
    if (!(AB_TEST_KEY_METRICS as readonly string[]).includes(p.keyMetric))
      failCustom(ctx, { title: "Choose a key metric", message: `Choose a key metric: ${AB_TEST_KEY_METRICS.join(", ")}.`, field: "keyMetric" });
  } else {
    if (p.cells.length < 1 || p.cells.length > EXPERIMENT_LIMITS.maxCells - 1)
      failCustom(ctx, { title: "Add test groups", message: `Lift studies need between 1 and ${EXPERIMENT_LIMITS.maxCells - 1} test groups (a holdout group is added automatically).`, field: "cells" });
    const allowed: readonly string[] = LIFT_KEY_METRICS[p.type as "CONVERSION_LIFT" | "BRAND_LIFT"];
    if (!allowed.includes(p.keyMetric)) failCustom(ctx, { title: "Choose a metric", message: `Choose what to measure: ${allowed.join(", ")}.`, field: "keyMetric" });
    const h = p.holdoutPercent ?? EXPERIMENT_LIMITS.liftHoldoutPctDefault;
    if (h < 1 || h > 50) failCustom(ctx, { title: "Invalid holdout", message: "Holdout groups can be 1% to 50% of your audience.", field: "holdoutPercent" });
  }
  const start = isoNorm(p.startTime);
  const end = isoNorm(p.endTime);
  if (end <= start) raise(err(ctx, "endBeforeStart", {}, "endTime"));
  if (end <= ctx.now) raise(err(ctx, "endInPast", {}, "endTime"));
  const days = (new Date(end).getTime() - new Date(start).getTime()) / 86_400_000;
  if (days < EXPERIMENT_LIMITS.minDays - 1e-9 || days > EXPERIMENT_LIMITS.maxDays + 1e-9) raise(err(ctx, "experimentDuration", {}, "endTime"));
  const inUse = experimentsInUse(state);
  const seen = new Set<string>();
  p.cells.forEach((c, i) => {
    const ids = [...c.campaignIds, ...c.adSetIds];
    if (!ids.length) failCustom(ctx, { title: "Add campaigns or ad sets", message: "Each test version needs at least one campaign or ad set.", field: `cells.${i}` });
    if (!lift && p.variable === "CAMPAIGN_COMPARISON" && c.adSetIds.length) failCustom(ctx, { title: "Choose campaigns", message: "Campaign comparison tests compare whole campaigns.", field: `cells.${i}.adSetIds` });
    for (const id of ids) {
      const lvl = levelOf(state, id);
      const e = lvl === "campaign" ? state.meta.campaigns[id] : lvl === "adset" ? state.meta.adSets[id] : undefined;
      if (!e || e.status === "DELETED") raise(err(ctx, "notFound", { id }, `cells.${i}`));
      if (e.accountId !== accountId) raise(err(ctx, "wrongAccount", { kind: "campaign" }, `cells.${i}`));
      if (e.status === "ARCHIVED") raise(err(ctx, "archived", { level: lvl === "campaign" ? "campaign" : "ad set" }, `cells.${i}`));
      if (seen.has(id)) failCustom(ctx, { title: "Duplicate selection", message: "The same campaign or ad set can't be in more than one test version.", field: `cells.${i}` });
      seen.add(id);
      const owner = inUse.get(id);
      if (owner && owner !== selfId) raise(err(ctx, "experimentEntityInUse", {}, `cells.${i}`));
    }
  });
  return { start, end, days };
}

function buildCells(ctx: Ctx, p: { type: MetaExperiment["type"]; cells: z.infer<typeof zCell>[]; holdoutPercent?: number }): MetaExperimentCell[] {
  const lift = p.type !== "AB_TEST";
  const holdout = (p.holdoutPercent ?? EXPERIMENT_LIMITS.liftHoldoutPctDefault) / 100;
  const n = p.cells.length;
  const cells: MetaExperimentCell[] = p.cells.map((c, i) => ({
    id: `cell_${ctx.nextId("meta:id:cell")}`,
    name: c.name ?? (lift ? `Test group ${i + 1}` : `Version ${String.fromCharCode(65 + i)}`),
    campaignIds: [...c.campaignIds],
    adSetIds: [...c.adSetIds],
    share: Math.round(((lift ? 1 - holdout : 1) / n) * 10000) / 10000,
    isHoldout: false,
  }));
  if (lift) cells.push({ id: `cell_${ctx.nextId("meta:id:cell")}`, name: "Holdout", campaignIds: [], adSetIds: [], share: holdout, isHoldout: true });
  return cells;
}

const zRuleBody = {
  name: z.string().min(1).max(200),
  applyTo: z.object({ level: zLevel, mode: z.enum(["all_active", "selected"]).default("all_active"), entityIds: z.array(zId).max(1000).default([]) }),
  action: z.object({
    type: z.enum(RULE_ACTIONS.map((a) => a.id) as [MetaAutomatedRule["action"]["type"], ...MetaAutomatedRule["action"]["type"][]]),
    amount: z.number().positive().nullable().optional(),
    unit: z.enum(["PERCENT", "AMOUNT"]).nullable().optional(),
    maxBudget: z.number().positive().nullable().optional(),
    minBudget: z.number().positive().nullable().optional(),
    frequencyHours: z.number().int().positive().nullable().optional(),
  }),
  conditions: z.array(z.object({ metric: z.enum(RULE_METRICS), operator: z.enum(RULE_OPERATORS), value: z.number(), value2: z.number().nullable().optional() })).max(10),
  timeRange: z.enum(RULE_TIME_RANGES).default("LAST_7_DAYS"),
  attributionWindow: z.enum(["7d_click_1d_view", "1d_click", "7d_click"]).default("7d_click_1d_view"),
  schedule: z.object({ type: z.enum(["CONTINUOUSLY", "DAILY", "CUSTOM"]).default("DAILY"), custom: z.array(zDaypart).default([]) }).default({ type: "DAILY", custom: [] }),
  notify: z.object({ onAction: z.boolean().default(true), dailyDigest: z.boolean().default(false) }).default({ onAction: true, dailyDigest: false }),
};
type RuleBody = z.infer<z.ZodObject<typeof zRuleBody>>;

function buildRule(state: SimState, ctx: Ctx, accountId: string, p: RuleBody): Omit<MetaAutomatedRule, "id" | "createdAt" | "updatedAt" | "runRequestedAt" | "lastEvaluatedAt" | "history" | "status" | "accountId"> {
  if (!p.conditions.length) raise(err(ctx, "ruleConditionsRequired", {}, "conditions"));
  const a = p.action;
  const budgetAction = a.type.includes("BUDGET");
  const bidAction = a.type.includes("BID");
  const level: MetaLevel = p.applyTo.level;
  if (budgetAction && level === "ad") failCustom(ctx, { title: "Action unavailable", message: "Budget actions are only available for campaigns and ad sets.", field: "action.type" });
  if (bidAction && level !== "adset") failCustom(ctx, { title: "Action unavailable", message: "Bid actions are only available for ad sets.", field: "action.type" });
  if (budgetAction || bidAction) {
    if (!a.amount) failCustom(ctx, { title: "Enter an amount", message: "Enter how much to change the budget or bid.", field: "action.amount" });
    if (!a.unit) failCustom(ctx, { title: "Choose a unit", message: "Choose a percentage or an amount.", field: "action.unit" });
    if (a.unit === "PERCENT" && a.type.startsWith("DECREASE") && a.amount >= 100) failCustom(ctx, { title: "Invalid amount", message: "You can decrease by less than 100%.", field: "action.amount" });
    if (a.minBudget && a.maxBudget && a.minBudget > a.maxBudget) failCustom(ctx, { title: "Invalid limits", message: "The minimum budget can't be more than the maximum budget.", field: "action.minBudget" });
    if (a.frequencyHours && a.frequencyHours < RULE_LIMITS.minBudgetChangeFrequencyHours)
      failCustom(ctx, { title: "Invalid frequency", message: `Budget and bid changes can run at most once every ${RULE_LIMITS.minBudgetChangeFrequencyHours} hours.`, field: "action.frequencyHours" });
  }
  p.conditions.forEach((c, i) => {
    if ((c.operator === "IN_RANGE" || c.operator === "NOT_IN_RANGE") && (c.value2 === null || c.value2 === undefined || c.value2 <= c.value))
      failCustom(ctx, { title: "Invalid range", message: "Enter a range where the second value is greater than the first.", field: `conditions.${i}.value2` });
    if (c.value < 0) failCustom(ctx, { title: "Invalid value", message: "Condition values can't be negative.", field: `conditions.${i}.value` });
  });
  if (p.schedule.type === "CUSTOM" && !p.schedule.custom.length) failCustom(ctx, { title: "Choose days and times", message: "Choose when the rule should run.", field: "schedule.custom" });
  if (p.applyTo.mode === "selected") {
    if (!p.applyTo.entityIds.length) failCustom(ctx, { title: "Select items", message: "Select the campaigns, ad sets or ads this rule applies to.", field: "applyTo.entityIds" });
    p.applyTo.entityIds.forEach((id, i) => {
      if (levelOf(state, id) !== level) raise(err(ctx, "notFound", { id }, `applyTo.entityIds.${i}`));
      const e = level === "campaign" ? state.meta.campaigns[id]! : level === "adset" ? state.meta.adSets[id]! : state.meta.ads[id]!;
      if (e.accountId !== accountId) raise(err(ctx, "wrongAccount", { kind: "item" }, `applyTo.entityIds.${i}`));
    });
  }
  return {
    name: p.name.trim(),
    applyTo: { level, mode: p.applyTo.mode, entityIds: p.applyTo.mode === "selected" ? [...new Set(p.applyTo.entityIds)] : [] },
    action: { type: a.type, amount: a.amount ?? null, unit: a.unit ?? null, maxBudget: a.maxBudget ?? null, minBudget: a.minBudget ?? null, frequencyHours: budgetAction || bidAction ? (a.frequencyHours ?? RULE_LIMITS.minBudgetChangeFrequencyHours) : null },
    conditions: p.conditions.map((c) => ({ metric: c.metric, operator: c.operator, value: c.value, value2: c.value2 ?? null })),
    timeRange: p.timeRange,
    attributionWindow: p.attributionWindow,
    schedule: { type: p.schedule.type, custom: p.schedule.type === "CUSTOM" ? p.schedule.custom : [] },
    notify: p.notify,
  };
}

const zReportBody = {
  name: z.string().min(1).max(200),
  level: z.enum(["account", "campaign", "adset", "ad"]),
  datePreset: z.string().default("last_7d"),
  dateRange: z.object({ from: z.iso.date(), to: z.iso.date() }).nullable().optional(),
  breakdowns: z.array(z.string()).max(5).default([]),
  columns: z.array(z.string()).min(1).max(100),
  filters: z.array(z.object({ field: z.string(), operator: z.string(), value: z.union([z.string(), z.number(), z.array(z.string())]) })).max(20).default([]),
  view: z.enum(["pivot", "trend", "bar"]).default("pivot"),
  schedule: z.object({ frequency: z.enum(["daily", "weekly", "monthly"]) }).nullable().optional(),
};

function checkReport(ctx: Ctx, p: { datePreset?: string; dateRange?: { from: string; to: string } | null; breakdowns?: string[]; columns?: string[] }) {
  if (p.datePreset && p.datePreset !== "custom" && !DATE_PRESETS.some((d) => d.id === p.datePreset)) failCustom(ctx, { title: "Invalid date range", message: `"${p.datePreset}" isn't a valid date range.`, field: "datePreset" });
  if (p.dateRange && p.dateRange.from > p.dateRange.to) raise(err(ctx, "endBeforeStart", {}, "dateRange.to"));
  p.breakdowns?.forEach((b, i) => {
    if (!BREAKDOWN_IDS.has(b)) failCustom(ctx, { title: "Invalid breakdown", message: `"${b}" isn't a valid breakdown.`, field: `breakdowns.${i}` });
  });
  p.columns?.forEach((c, i) => {
    if (!COLUMN_IDS.has(c) && !/@/.test(c)) failCustom(ctx, { title: "Invalid column", message: `"${c}" isn't a valid column.`, field: `columns.${i}` });
  });
}

/** Tool commands. `lookup` resolves another Meta command by type (recommendation one-click apply). */
export function makeToolCommands(lookup: (type: string) => CommandDef | undefined): CommandDef[] {
  return [
    defineCommand({
      type: "meta.experiment.create",
      description:
        "Set up a test in Experiments. AB_TEST: 2-5 versions (cells) of campaigns or ad sets, a variable (CREATIVE, AUDIENCE, PLACEMENT, CUSTOM, CAMPAIGN_COMPARISON), a key metric (cost_per_result, cost_per_purchase, ...) and 1-30 days. Pass sourceAdSetId with one fewer cell to duplicate that ad set into the remaining versions (edit the copies, then publish). CONVERSION_LIFT / BRAND_LIFT: test groups plus an automatic holdout (holdoutPercent, default 10%). Items can only be in one test at a time. Returns {id, createdAdSetIds}.",
      schema: z.object({
        accountId: zId,
        name: z.string().min(1).max(200),
        type: z.enum(EXPERIMENT_TYPES),
        variable: z.enum(AB_TEST_VARIABLES).optional(),
        cells: z.array(zCell).max(EXPERIMENT_LIMITS.maxCells),
        sourceAdSetId: zId.optional(),
        versions: z.number().int().min(EXPERIMENT_LIMITS.minCells).max(EXPERIMENT_LIMITS.maxCells).optional().describe("With sourceAdSetId: total number of versions (the source is Version A)."),
        keyMetric: z.string(),
        secondaryMetrics: z.array(z.string()).max(10).default([]),
        startTime: zDateTime,
        endTime: zDateTime,
        endEarlyOnWinner: z.boolean().default(false),
        holdoutPercent: z.number().min(1).max(50).optional(),
      }),
      handler(draft, p, ctx) {
        metaAccount(draft, ctx, p.accountId);
        const cells = [...p.cells];
        const createdAdSetIds: string[] = [];
        if (p.sourceAdSetId) {
          if (p.type !== "AB_TEST") failCustom(ctx, { title: "Invalid parameter", message: "sourceAdSetId is only used for A/B tests.", field: "sourceAdSetId" });
          const src = draft.meta.adSets[p.sourceAdSetId];
          if (!src) raise(err(ctx, "notFound", { id: p.sourceAdSetId }, "sourceAdSetId"));
          const dup = lookup("meta.entities.duplicate")!;
          const copies = (p.versions ?? 2) - 1 - cells.length;
          if (copies < 0) raise(err(ctx, "experimentNeedsCells", {}, "versions"));
          const res = copies > 0 ? (dup.handler(draft, dup.schema.parse({ level: "adset", id: src.id, copies, statusOption: "INHERITED" }), ctx) as { ids: string[] }) : { ids: [] };
          createdAdSetIds.push(...res.ids);
          cells.unshift({ name: "Version A", campaignIds: [], adSetIds: [src.id] });
          res.ids.forEach((id, i) => cells.push({ name: `Version ${String.fromCharCode(66 + i)}`, campaignIds: [], adSetIds: [id] }));
        }
        const { start, end } = validateExperimentSetup(draft, ctx, p.accountId, { ...p, cells }, null);
        const id = newMetaId(draft, ctx, "experiment");
        const exp: MetaExperiment = {
          id,
          accountId: p.accountId,
          name: p.name.trim(),
          type: p.type,
          variable: p.type === "AB_TEST" ? (p.variable ?? null) : null,
          status: start > ctx.now ? "scheduled" : "running",
          cells: buildCells(ctx, { type: p.type, cells, holdoutPercent: p.holdoutPercent }),
          keyMetric: p.keyMetric,
          secondaryMetrics: p.secondaryMetrics,
          startTime: start,
          endTime: end,
          endEarlyOnWinner: p.endEarlyOnWinner,
          createdAt: ctx.now,
          results: null,
        };
        draft.meta.experiments[id] = exp;
        for (const c of exp.cells) {
          for (const cid of c.campaignIds) draft.meta.campaigns[cid]!.experimentId = id;
          for (const sid of c.adSetIds) draft.meta.adSets[sid]!.experimentId = id;
        }
        const warnings: string[] = [];
        if ((new Date(end).getTime() - new Date(start).getTime()) / 86_400_000 < EXPERIMENT_LIMITS.recommendedMinDays) warnings.push("Tests of at least 7 days usually give more reliable results.");
        ctx.ref(id);
        return { id, status: exp.status, createdAdSetIds, warnings };
      },
    }),

    defineCommand({
      type: "meta.experiment.update",
      description: "Edit a test's name, end time (total duration still 1-30 days), secondary metrics or 'End test early if a winner is found'. Versions can't change once the test has started.",
      schema: z.object({ experimentId: zId, name: z.string().min(1).max(200).optional(), endTime: zDateTime.optional(), secondaryMetrics: z.array(z.string()).max(10).optional(), endEarlyOnWinner: z.boolean().optional(), cells: z.array(zCell).optional() }),
      handler(draft, p, ctx) {
        const e = draft.meta.experiments[p.experimentId];
        if (!e) raise(err(ctx, "notFound", { id: p.experimentId }, "experimentId"));
        if (e.status === "completed" || e.status === "cancelled") failCustom(ctx, { title: "Test ended", message: "This test has ended and can't be edited. Duplicate it to run it again.", field: "experimentId" });
        if (p.cells) {
          if (e.status === "running") failCustom(ctx, { title: "Test is running", message: "You can't change the versions of a test that has already started.", field: "cells" });
          validateExperimentSetup(draft, ctx, e.accountId, { type: e.type, variable: e.variable, cells: p.cells, keyMetric: e.keyMetric, startTime: e.startTime, endTime: p.endTime ?? e.endTime }, e.id);
          clearLinks(draft, e);
          e.cells = buildCells(ctx, { type: e.type, cells: p.cells, holdoutPercent: (e.cells.find((c) => c.isHoldout)?.share ?? 0.1) * 100 });
          for (const c of e.cells) {
            for (const cid of c.campaignIds) draft.meta.campaigns[cid]!.experimentId = e.id;
            for (const sid of c.adSetIds) draft.meta.adSets[sid]!.experimentId = e.id;
          }
        }
        if (p.endTime) {
          const end = isoNorm(p.endTime);
          if (end <= ctx.now) raise(err(ctx, "endInPast", {}, "endTime"));
          const days = (new Date(end).getTime() - new Date(e.startTime).getTime()) / 86_400_000;
          if (days < EXPERIMENT_LIMITS.minDays || days > EXPERIMENT_LIMITS.maxDays) raise(err(ctx, "experimentDuration", {}, "endTime"));
          e.endTime = end;
        }
        if (p.name) e.name = p.name.trim();
        if (p.secondaryMetrics) e.secondaryMetrics = p.secondaryMetrics;
        if (p.endEarlyOnWinner !== undefined) e.endEarlyOnWinner = p.endEarlyOnWinner;
        return { id: e.id };
      },
    }),

    defineCommand({
      type: "meta.experiment.end",
      description: "End a test now ('End test'). Results stay available; the campaigns and ad sets keep running outside the test.",
      schema: z.object({ experimentId: zId }),
      handler(draft, p, ctx) {
        const e = draft.meta.experiments[p.experimentId];
        if (!e) raise(err(ctx, "notFound", { id: p.experimentId }, "experimentId"));
        if (e.status === "completed" || e.status === "cancelled") failCustom(ctx, { title: "Test already ended", message: "This test has already ended.", field: "experimentId" });
        e.status = e.status === "running" ? "completed" : "cancelled";
        e.endTime = e.endTime > ctx.now ? ctx.now : e.endTime;
        clearLinks(draft, e);
        ctx.ref(e.id);
        return { id: e.id, status: e.status };
      },
    }),

    defineCommand({
      type: "meta.experiment.delete",
      description: "Delete a test and unlink its campaigns and ad sets (which keep running).",
      schema: z.object({ experimentId: zId }),
      handler(draft, p, ctx) {
        const e = draft.meta.experiments[p.experimentId];
        if (!e) raise(err(ctx, "notFound", { id: p.experimentId }, "experimentId"));
        clearLinks(draft, e);
        delete draft.meta.experiments[e.id];
        return { deleted: e.id };
      },
    }),

    defineCommand({
      type: "meta.experiment.duplicate",
      description: "Duplicate a test's setup with the same versions and duration, starting now (the original must have ended if it uses the same items). Returns {id}.",
      schema: z.object({ experimentId: zId, name: z.string().min(1).max(200).optional() }),
      handler(draft, p, ctx) {
        const src = draft.meta.experiments[p.experimentId];
        if (!src) raise(err(ctx, "notFound", { id: p.experimentId }, "experimentId"));
        const durMs = new Date(src.endTime).getTime() - new Date(src.startTime).getTime();
        const cells = src.cells.filter((c) => !c.isHoldout).map((c) => ({ name: c.name, campaignIds: c.campaignIds, adSetIds: c.adSetIds }));
        const end = new Date(new Date(ctx.now).getTime() + durMs).toISOString();
        const holdout = src.cells.find((c) => c.isHoldout);
        validateExperimentSetup(draft, ctx, src.accountId, { type: src.type, variable: src.variable, cells, keyMetric: src.keyMetric, startTime: ctx.now, endTime: end, holdoutPercent: holdout ? holdout.share * 100 : undefined }, null);
        const id = newMetaId(draft, ctx, "experiment");
        const exp: MetaExperiment = { ...structuredClone(src), id, name: p.name ?? `${src.name} - Copy`, status: "running", cells: buildCells(ctx, { type: src.type, cells, holdoutPercent: holdout ? holdout.share * 100 : undefined }), startTime: ctx.now, endTime: end, createdAt: ctx.now, results: null };
        draft.meta.experiments[id] = exp;
        for (const c of exp.cells) {
          for (const cid of c.campaignIds) draft.meta.campaigns[cid]!.experimentId = id;
          for (const sid of c.adSetIds) draft.meta.adSets[sid]!.experimentId = id;
        }
        return { id };
      },
    }),

    defineCommand({
      type: "meta.rule.create",
      description:
        "Create an automated rule: apply to all active campaigns/ad sets/ads or selected ones; action (turn on/off, notify only, increase/decrease daily or lifetime budget, increase/decrease bid) with amount, unit and min/max budget caps; conditions on metrics (spend, results, cost per result, frequency, CPM, CTR, ROAS, ...) over a time range; schedule continuously, daily or custom. Rules change live entities when they run. Returns {id}.",
      schema: z.object({ accountId: zId, ...zRuleBody, status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE") }),
      handler(draft, p, ctx) {
        metaAccount(draft, ctx, p.accountId);
        if (Object.values(draft.meta.rules).filter((r) => r.accountId === p.accountId && r.status !== "DELETED").length >= RULE_LIMITS.maxRulesPerAccount)
          failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: `You can have up to ${RULE_LIMITS.maxRulesPerAccount} automated rules per ad account.` });
        const body = buildRule(draft, ctx, p.accountId, p);
        const id = newMetaId(draft, ctx, "rule");
        draft.meta.rules[id] = { id, accountId: p.accountId, ...body, status: p.status, createdAt: ctx.now, updatedAt: ctx.now, runRequestedAt: null, lastEvaluatedAt: null, history: [] };
        ctx.ref(id);
        return { id };
      },
    }),

    defineCommand({
      type: "meta.rule.update",
      description: "Edit an automated rule (send the full rule definition).",
      schema: z.object({ ruleId: zId, ...zRuleBody }),
      handler(draft, p, ctx) {
        const r = draft.meta.rules[p.ruleId];
        if (!r || r.status === "DELETED") raise(err(ctx, "notFound", { id: p.ruleId }, "ruleId"));
        Object.assign(r, buildRule(draft, ctx, r.accountId, p), { updatedAt: ctx.now });
        return { id: r.id };
      },
    }),

    defineCommand({
      type: "meta.rule.setStatus",
      description: "Turn an automated rule on (ACTIVE) or off (INACTIVE).",
      schema: z.object({ ruleIds: z.array(zId).min(1).max(250), status: z.enum(["ACTIVE", "INACTIVE"]) }),
      handler(draft, p, ctx) {
        for (const id of p.ruleIds) if (!draft.meta.rules[id] || draft.meta.rules[id]!.status === "DELETED") raise(err(ctx, "notFound", { id }, "ruleIds"));
        for (const id of p.ruleIds) Object.assign(draft.meta.rules[id]!, { status: p.status, updatedAt: ctx.now });
        return { updated: p.ruleIds };
      },
    }),

    defineCommand({
      type: "meta.rule.delete",
      description: "Delete automated rules (their history is removed too).",
      schema: z.object({ ruleIds: z.array(zId).min(1).max(250) }),
      handler(draft, p, ctx) {
        for (const id of p.ruleIds) if (!draft.meta.rules[id]) raise(err(ctx, "notFound", { id }, "ruleIds"));
        for (const id of p.ruleIds) delete draft.meta.rules[id];
        return { deleted: p.ruleIds };
      },
    }),

    defineCommand({
      type: "meta.rule.runNow",
      description: "'Run rule': evaluate the rule at the next simulated hour regardless of its schedule.",
      schema: z.object({ ruleId: zId }),
      handler(draft, p, ctx) {
        const r = draft.meta.rules[p.ruleId];
        if (!r || r.status === "DELETED") raise(err(ctx, "notFound", { id: p.ruleId }, "ruleId"));
        r.runRequestedAt = ctx.now;
        return { id: r.id, runRequestedAt: r.runRequestedAt };
      },
    }),

    defineCommand({
      type: "meta.recommendation.apply",
      description: "Apply a recommendation from Opportunity score (one click). Runs the recommended change (e.g. turn on Advantage+ audience) and marks it applied.",
      schema: z.object({ recommendationId: zId }),
      handler(draft, p, ctx) {
        const rec = draft.meta.recommendations[p.recommendationId];
        if (!rec) raise(err(ctx, "notFound", { id: p.recommendationId }, "recommendationId"));
        if (rec.status !== "active") failCustom(ctx, { title: "Recommendation unavailable", message: `This recommendation was already ${rec.status}.`, field: "recommendationId" });
        if (!rec.apply) failCustom(ctx, { title: "Apply manually", message: "This recommendation can't be applied automatically. Open the item to make the change.", field: "recommendationId" });
        const def = lookup(rec.apply.command);
        if (!def || def.type === "meta.recommendation.apply") failCustom(ctx, { title: "Recommendation unavailable", message: "This recommendation can't be applied right now.", field: "recommendationId" });
        const parsed = def.schema.safeParse(rec.apply.payload);
        if (!parsed.success) failCustom(ctx, { title: "Recommendation unavailable", message: "This recommendation is out of date. Refresh to see current recommendations.", field: "recommendationId" });
        // Recommendations apply live, like Ads Manager's one-click Apply (no draft).
        const payload = parsed.data as Record<string, unknown>;
        const shape = (def.schema as unknown as { shape?: Record<string, unknown> }).shape;
        if (shape && "asDraft" in shape && payload.asDraft === undefined) payload.asDraft = false;
        const data = def.handler(draft, payload, ctx);
        rec.status = "applied";
        ctx.ref(rec.id);
        if (rec.entityId) ctx.ref(rec.entityId);
        return { id: rec.id, status: rec.status, result: data };
      },
    }),

    defineCommand({
      type: "meta.recommendation.dismiss",
      description: "Dismiss a recommendation (with an optional reason).",
      schema: z.object({ recommendationId: zId, reason: z.string().max(500).optional() }),
      handler(draft, p, ctx) {
        const rec = draft.meta.recommendations[p.recommendationId];
        if (!rec) raise(err(ctx, "notFound", { id: p.recommendationId }, "recommendationId"));
        if (rec.status !== "active") failCustom(ctx, { title: "Recommendation unavailable", message: `This recommendation was already ${rec.status}.`, field: "recommendationId" });
        rec.status = "dismissed";
        rec.dismissReason = p.reason ?? null;
        return { id: rec.id, status: rec.status };
      },
    }),

    defineCommand({
      type: "meta.columns.savePreset",
      description: "Save a custom column preset ('Customize columns' > 'Save as preset'). Column ids come from the Ads Manager column catalog. Up to 50 per ad account. Returns {id}.",
      schema: z.object({ accountId: zId, name: z.string().min(1).max(100), columns: z.array(z.string()).min(1).max(100) }),
      handler(draft, p, ctx) {
        metaAccount(draft, ctx, p.accountId);
        checkReport(ctx, { columns: p.columns });
        if (Object.values(draft.meta.columnPresets).filter((c) => c.accountId === p.accountId).length >= OBJECT_LIMITS.columnPresetsPerAccount)
          failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: `You can save up to ${OBJECT_LIMITS.columnPresetsPerAccount} column presets.` });
        const id = `cp_${ctx.nextId("meta:id:columnPreset")}`;
        draft.meta.columnPresets[id] = { id, accountId: p.accountId, name: p.name.trim(), columns: [...new Set(p.columns)], createdAt: ctx.now };
        return { id };
      },
    }),

    defineCommand({
      type: "meta.columns.deletePreset",
      description: "Delete a saved column preset. Tables using it switch back to the Performance preset.",
      schema: z.object({ presetId: zId }),
      handler(draft, p, ctx) {
        const preset = draft.meta.columnPresets[p.presetId];
        if (!preset) raise(err(ctx, "notFound", { id: p.presetId }, "presetId"));
        delete draft.meta.columnPresets[p.presetId];
        const s = draft.meta.accounts[preset.accountId];
        if (s?.tablePrefs.columnPresetId === p.presetId) s.tablePrefs.columnPresetId = "performance";
        return { deleted: p.presetId };
      },
    }),

    defineCommand({
      type: "meta.report.save",
      description: "Save a report in Ads Reporting: level, date range, breakdowns, columns (metrics), filters, view (pivot table, trend or bar chart) and an optional email schedule. Returns {id}.",
      schema: z.object({ accountId: zId, ...zReportBody }),
      handler(draft, p, ctx) {
        metaAccount(draft, ctx, p.accountId);
        checkReport(ctx, p);
        if (Object.values(draft.meta.savedReports).filter((r) => r.accountId === p.accountId).length >= OBJECT_LIMITS.savedReportsPerAccount)
          failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: `You can save up to ${OBJECT_LIMITS.savedReportsPerAccount} reports.` });
        const id = `rpt_${ctx.nextId("meta:id:report")}`;
        draft.meta.savedReports[id] = {
          id,
          accountId: p.accountId,
          name: p.name.trim(),
          level: p.level,
          datePreset: p.dateRange ? "custom" : p.datePreset,
          dateRange: p.dateRange ?? null,
          breakdowns: p.breakdowns,
          columns: p.columns,
          filters: p.filters,
          view: p.view,
          schedule: p.schedule ? { frequency: p.schedule.frequency, lastSentAt: null } : null,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        };
        return { id };
      },
    }),

    defineCommand({
      type: "meta.report.update",
      description: "Edit a saved report in Ads Reporting (name, level, dates, breakdowns, columns, filters, view, schedule).",
      schema: z.object({ reportId: zId, ...Object.fromEntries(Object.entries(zReportBody).map(([k, v]) => [k, (v as z.ZodType).optional()])) as { [K in keyof typeof zReportBody]: z.ZodOptional<(typeof zReportBody)[K]> } }),
      handler(draft, p, ctx) {
        const r = draft.meta.savedReports[p.reportId];
        if (!r) raise(err(ctx, "notFound", { id: p.reportId }, "reportId"));
        checkReport(ctx, p);
        if (p.name) r.name = p.name.trim();
        if (p.level) r.level = p.level;
        if (p.dateRange !== undefined) r.dateRange = p.dateRange ?? null;
        if (p.datePreset) r.datePreset = r.dateRange ? "custom" : p.datePreset;
        if (p.breakdowns) r.breakdowns = p.breakdowns;
        if (p.columns) r.columns = p.columns;
        if (p.filters) r.filters = p.filters;
        if (p.view) r.view = p.view;
        if (p.schedule !== undefined) r.schedule = p.schedule ? { frequency: p.schedule.frequency, lastSentAt: r.schedule?.lastSentAt ?? null } : null;
        r.updatedAt = ctx.now;
        return { id: r.id };
      },
    }),

    defineCommand({
      type: "meta.report.delete",
      description: "Delete a saved report from Ads Reporting.",
      schema: z.object({ reportId: zId }),
      handler(draft, p, ctx) {
        if (!draft.meta.savedReports[p.reportId]) raise(err(ctx, "notFound", { id: p.reportId }, "reportId"));
        delete draft.meta.savedReports[p.reportId];
        return { deleted: p.reportId };
      },
    }),
  ];
}
