// OWNER: google-commands. Experiments (Campaigns > Experiments): custom experiments (Search/Display trial copies with a
// traffic split and sync), ad variations, AI Max experiments, Performance Max uplift / PMax vs Shopping / asset
// optimization, and Video / Demand Gen A/B (arms of existing campaigns). Schedule, end, apply to the original or
// convert to a new campaign, remove. Results are computed by delivery.
// Sources: SOURCES.experiments (support.google.com/google-ads/answer/6261395). Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { adGroupsOf, adsOf, campaignsOf, getBudget, googleFail, googleId } from "../model.ts";
import type { GoogleCampaign, GoogleExperiment, GoogleExperimentType } from "../types.ts";
import { CAMPAIGN_TYPES, CAMPAIGN_TYPE_LABEL } from "../spec/campaign-types.ts";
import { ACCOUNT_LIMITS, FIELD_LIMITS } from "../spec/limits.ts";
import { adToInput, updateAdInternal } from "./ads.ts";
import { setCampaignBidding, zBidding } from "./budgets.ts";
import { deepCopyCampaign, updateCampaignInternal, zCampaignSettings } from "./campaigns.ts";
import { checkDate, checkName, customerFor, editableCampaign, inPath, logChange, today, zDate, zId } from "./shared.ts";

const zType = z.enum(["SEARCH_CUSTOM", "DISPLAY_CUSTOM", "AD_VARIATION", "PERFORMANCE_MAX_UPLIFT", "PERFORMANCE_MAX_VS_SHOPPING", "PERFORMANCE_MAX_ASSET_OPTIMIZATION", "VIDEO", "DEMAND_GEN", "AI_MAX"]);
const zGoalMetric = z.object({ metric: z.enum(["CLICKS", "CONVERSIONS", "CONVERSION_VALUE", "COST", "CPC", "CPA", "ROAS", "IMPRESSIONS", "CTR"]), direction: z.enum(["INCREASE", "DECREASE", "NO_CHANGE"]) });

const BASE_TYPE: Record<GoogleExperimentType, GoogleCampaign["type"] | null> = {
  SEARCH_CUSTOM: "SEARCH",
  DISPLAY_CUSTOM: "DISPLAY",
  AD_VARIATION: "SEARCH",
  AI_MAX: "SEARCH",
  PERFORMANCE_MAX_UPLIFT: "PERFORMANCE_MAX",
  PERFORMANCE_MAX_VS_SHOPPING: "SHOPPING",
  PERFORMANCE_MAX_ASSET_OPTIMIZATION: "PERFORMANCE_MAX",
  VIDEO: "VIDEO",
  DEMAND_GEN: "DEMAND_GEN",
};
const COPY_TYPES: GoogleExperimentType[] = ["SEARCH_CUSTOM", "DISPLAY_CUSTOM", "AD_VARIATION", "AI_MAX", "PERFORMANCE_MAX_ASSET_OPTIMIZATION"];
const ARM_TYPES: GoogleExperimentType[] = ["VIDEO", "DEMAND_GEN"];
const ACTIVE: GoogleExperiment["status"][] = ["SETUP", "INITIATED", "SCHEDULED", "ENABLED"];

function getExperiment(draft: SimState, ctx: Ctx, id: string): GoogleExperiment {
  const e = draft.google.experiments[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "experiment" }, field: "experimentId" });
  customerFor(draft, ctx, e.customerId);
  return e;
}

function checkFree(draft: SimState, c: GoogleCampaign, field: string) {
  if (c.experiment) {
    const ex = draft.google.experiments[c.experiment.experimentId];
    if (ex && ACTIVE.includes(ex.status)) googleFail("EXPERIMENT_CAMPAIGN_IN_USE", { field, message: `This campaign is already part of the experiment "${ex.name}"` });
  }
}

/** Find/replace in a trial's RSA text (ad variations). Returns number of ads changed. */
function applyAdVariation(draft: SimState, ctx: Ctx, campaign: GoogleCampaign, v: NonNullable<GoogleExperiment["adVariation"]>): number {
  let n = 0;
  const re = new RegExp(v.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  for (const g of adGroupsOf(draft, campaign.id))
    for (const ad of adsOf(draft, g.id)) {
      if (ad.type !== "RESPONSIVE_SEARCH_AD") continue;
      const input = adToInput(ad);
      let changed = false;
      if (v.field === "FINAL_URL") {
        const urls = ad.finalUrls.map((u) => u.replace(re, v.replace));
        changed = urls.join() !== ad.finalUrls.join();
        input.finalUrls = urls;
      } else {
        const key = v.field === "HEADLINES" ? "headlines" : "descriptions";
        const list = (input[key] ?? []).map((t) => (typeof t === "string" ? { text: t, pinnedField: null } : t));
        const next = list.map((t) => ({ ...t, text: t.text.replace(re, v.replace) }));
        changed = JSON.stringify(next) !== JSON.stringify(list);
        input[key] = next;
      }
      if (!changed) continue;
      inPath("adVariation", () => updateAdInternal(draft, ctx, ad.id, input));
      n++;
    }
  return n;
}

export const experimentCommands = [
  defineCommand({
    type: "google.experiment.create",
    description:
      "Create an experiment. Custom experiments (SEARCH_CUSTOM, DISPLAY_CUSTOM) and AI_MAX / AD_VARIATION / PERFORMANCE_MAX_ASSET_OPTIMIZATION create a trial campaign (a copy of the base) that gets trafficSplitPercent of traffic (search- or cookie-based), with optional sync of base changes; apply trialChanges / trialBidding to define the treatment. VIDEO and DEMAND_GEN experiments compare 2-4 arms of existing campaigns. PERFORMANCE_MAX_UPLIFT and PERFORMANCE_MAX_VS_SHOPPING measure PMax without a trial copy. Campaigns with shared budgets can't be experimented on. Returns {id, trialCampaignId}.",
    schema: z.object({
      customerId: zId,
      type: zType,
      name: z.string(),
      description: z.string().max(2000).default(""),
      baseCampaignId: zId.optional(),
      trafficSplitPercent: z.number().int().default(50),
      splitType: z.enum(["SEARCH_BASED", "COOKIE_BASED"]).default("SEARCH_BASED"),
      syncEnabled: z.boolean().default(true),
      startDate: zDate.optional(),
      endDate: zDate.nullable().optional(),
      goals: z.array(zGoalMetric).max(2).default([]),
      adVariation: z.object({ scope: z.enum(["ALL_CAMPAIGNS", "SELECTED_CAMPAIGNS"]).default("SELECTED_CAMPAIGNS"), campaignIds: z.array(zId).default([]), find: z.string().min(1), replace: z.string(), field: z.enum(["HEADLINES", "DESCRIPTIONS", "FINAL_URL"]) }).optional(),
      arms: z.array(z.object({ name: z.string(), campaignIds: z.array(zId).min(1), isControl: z.boolean().default(false), trafficSplitPercent: z.number().int() })).optional(),
      trialChanges: zCampaignSettings.optional(),
      trialBidding: zBidding.optional(),
      draft: z.boolean().default(false).describe("Save as Draft (SETUP) instead of scheduling"),
    }),
    handler(draft, p, ctx) {
      const customer = customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, FIELD_LIMITS.experimentName);
      if (Object.values(draft.google.experiments).some((e) => e.customerId === customer.id && e.status !== "REMOVED" && e.name.toLowerCase() === name.toLowerCase())) googleFail("EXPERIMENT_DUPLICATE_NAME", { field: "name" });
      const t0 = today(ctx, draft, customer.id);
      const startDate = p.startDate ? checkDate(p.startDate, "startDate") : t0;
      if (startDate < t0) googleFail("EXPERIMENT_START_PAST", { field: "startDate" });
      const endDate = p.endDate ? checkDate(p.endDate, "endDate") : null;
      if (endDate && endDate <= startDate) googleFail("EXPERIMENT_END_BEFORE_START", { field: "endDate" });
      if (!(p.trafficSplitPercent >= 1 && p.trafficSplitPercent <= 99)) googleFail("INVALID_VALUE", { field: "trafficSplitPercent", message: "Experiment split must be between 1% and 99%" });
      const wantType = BASE_TYPE[p.type];
      const arms: GoogleExperiment["arms"] = [];
      let base: GoogleCampaign;
      if (ARM_TYPES.includes(p.type)) {
        const list = p.arms ?? [];
        if (list.length < 2 || list.length > 4) googleFail("INVALID_VALUE", { field: "arms", message: "Add 2 to 4 experiment arms" });
        if (list.filter((a) => a.isControl).length !== 1) googleFail("INVALID_VALUE", { field: "arms", message: "Choose exactly one control arm" });
        if (list.reduce((s, a) => s + a.trafficSplitPercent, 0) !== 100) googleFail("INVALID_VALUE", { field: "arms", message: "Arm traffic splits must add up to 100%" });
        const used = new Set<string>();
        list.forEach((a, i) =>
          a.campaignIds.forEach((cid, j) => {
            const c = inPath(`arms.${i}.campaignIds.${j}`, () => editableCampaign(draft, ctx, cid));
            if (c.type !== wantType) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: `arms.${i}.campaignIds.${j}`, params: { entity: "campaign" }, message: `Use ${CAMPAIGN_TYPE_LABEL[wantType!]} campaigns in this experiment` });
            if (used.has(cid)) googleFail("DUPLICATE_ELEMENT", { field: `arms.${i}.campaignIds.${j}`, params: { thing: "campaigns" } });
            used.add(cid);
            checkFree(draft, c, `arms.${i}.campaignIds.${j}`);
          }),
        );
        for (const a of list) arms.push({ name: checkName(a.name, 100, "arms"), campaignIds: a.campaignIds, isControl: a.isControl, trafficSplitPercent: a.trafficSplitPercent });
        base = draft.google.campaigns[list.find((a) => a.isControl)!.campaignIds[0]!]!;
      } else {
        if (!p.baseCampaignId) googleFail("REQUIRED", { field: "baseCampaignId", message: "Choose a base campaign" });
        base = inPath("baseCampaignId", () => editableCampaign(draft, ctx, p.baseCampaignId!));
        if (base.customerId !== customer.id) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "campaign" }, field: "baseCampaignId" });
        if (wantType && base.type !== wantType) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "baseCampaignId", params: { entity: "campaign" }, message: `This experiment type needs a ${CAMPAIGN_TYPE_LABEL[wantType]} campaign` });
        if (!CAMPAIGN_TYPES[base.type].supportsExperiments || base.isDraft) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "baseCampaignId", params: { entity: "campaign" } });
        checkFree(draft, base, "baseCampaignId");
        if (getBudget(draft, base.budgetId).explicitlyShared) googleFail("EXPERIMENT_CAMPAIGN_IN_USE", { field: "baseCampaignId" });
        if (p.type === "AI_MAX" && base.search?.aiMax.enabled) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "baseCampaignId", params: { entity: "campaign" }, message: "AI Max is already on for this campaign" });
        if (p.type === "AD_VARIATION" && !p.adVariation) googleFail("REQUIRED", { field: "adVariation", message: "Describe the ad variation: what text to find and replace" });
      }
      const id = googleId(ctx, "experiment");
      let trialCampaignId: string | null = null;
      if (COPY_TYPES.includes(p.type)) {
        if (campaignsOf(draft, customer.id).length >= ACCOUNT_LIMITS.campaignsPerAccount) googleFail("ACCOUNT_LIMIT", { params: { max: ACCOUNT_LIMITS.campaignsPerAccount.toLocaleString("en-US"), thing: "active and paused campaigns" } });
        let trialName = `${base.name} [${name}] trial`.slice(0, FIELD_LIMITS.campaignName);
        if (campaignsOf(draft, customer.id).some((c) => c.name.toLowerCase() === trialName.toLowerCase())) trialName = `${trialName.slice(0, 240)} ${id}`;
        const trial = deepCopyCampaign(draft, ctx, base, { name: trialName, status: "ENABLED", experiment: { experimentId: id, role: "TRIAL" }, startDate, endDate });
        trialCampaignId = trial.id;
        if (p.type === "AI_MAX") updateCampaignInternal(draft, ctx, trial, { search: { aiMax: { enabled: true, textCustomization: true, finalUrlExpansion: true } } });
        if (p.trialChanges) inPath("trialChanges", () => updateCampaignInternal(draft, ctx, trial, p.trialChanges!));
        if (p.trialBidding) inPath("trialBidding", () => setCampaignBidding(draft, ctx, trial, p.trialBidding!));
        if (p.type === "AD_VARIATION") {
          const changed = applyAdVariation(draft, ctx, trial, { scope: p.adVariation!.scope, campaignIds: [base.id], find: p.adVariation!.find, replace: p.adVariation!.replace, field: p.adVariation!.field });
          if (!changed) googleFail("INVALID_VALUE", { field: "adVariation.find", message: `No responsive search ads in this campaign contain "${p.adVariation!.find}"` });
        }
      } else if (p.trialChanges || p.trialBidding) googleFail("VALUE_MUST_BE_UNSET", { field: p.trialChanges ? "trialChanges" : "trialBidding", message: "This experiment type doesn't use a trial campaign" });
      const ex: GoogleExperiment = {
        id,
        customerId: customer.id,
        name,
        description: p.description,
        type: p.type,
        status: p.draft ? "SETUP" : "SCHEDULED",
        baseCampaignId: base.id,
        trialCampaignId,
        trafficSplitPercent: ARM_TYPES.includes(p.type) ? 100 - (arms.find((a) => a.isControl)?.trafficSplitPercent ?? 50) : p.trafficSplitPercent,
        splitType: p.splitType,
        syncEnabled: COPY_TYPES.includes(p.type) ? p.syncEnabled : false,
        startDate,
        endDate,
        goals: p.goals,
        adVariation: p.adVariation ? { scope: p.adVariation.scope, campaignIds: [base.id], find: p.adVariation.find, replace: p.adVariation.replace, field: p.adVariation.field } : null,
        arms,
        result: null,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      };
      draft.google.experiments[id] = ex;
      for (const cid of [base.id, ...arms.flatMap((a) => a.campaignIds)]) {
        const c = draft.google.campaigns[cid]!;
        if (c.id !== trialCampaignId) c.experiment = { experimentId: id, role: "BASE" };
      }
      logChange(draft, ctx, { customerId: customer.id, resourceType: "EXPERIMENT", resourceId: id, operation: "CREATE", campaignId: base.id, adGroupId: null, changedFields: ["name", "type", "status"], oldValue: null, newValue: { name, type: p.type, status: ex.status, trafficSplitPercent: ex.trafficSplitPercent }, summary: `Experiment "${name}" created (${ex.trafficSplitPercent}% split, starts ${startDate})` });
      ctx.ref(id);
      if (trialCampaignId) ctx.ref(trialCampaignId);
      return { id, trialCampaignId, status: ex.status };
    },
  }),
  defineCommand({
    type: "google.experiment.updateTrial",
    description: "Edit the trial (treatment) campaign of an experiment: campaign settings (AI Max, networks, URL options...) and/or its bid strategy.",
    schema: z.object({ experimentId: zId, campaignUpdate: zCampaignSettings.optional(), bidding: zBidding.optional() }),
    handler(draft, p, ctx) {
      const ex = getExperiment(draft, ctx, p.experimentId);
      if (!["SETUP", "SCHEDULED", "ENABLED"].includes(ex.status)) googleFail("EXPERIMENT_BAD_STATUS", { field: "experimentId" });
      const trial = ex.trialCampaignId ? draft.google.campaigns[ex.trialCampaignId] : undefined;
      if (!trial) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "experimentId", params: { entity: "experiment" }, message: "This experiment doesn't have a trial campaign" });
      const changed = p.campaignUpdate ? inPath("campaignUpdate", () => updateCampaignInternal(draft, ctx, trial, p.campaignUpdate!)) : [];
      if (p.bidding) inPath("bidding", () => setCampaignBidding(draft, ctx, trial, p.bidding!));
      ex.updatedAt = ctx.now;
      return { trialCampaignId: trial.id, changedFields: [...changed, ...(p.bidding ? ["bidding"] : [])] };
    },
  }),
  defineCommand({
    type: "google.experiment.schedule",
    description: "Schedule a draft (SETUP) experiment. It starts on its start date.",
    schema: z.object({ experimentId: zId }),
    handler(draft, p, ctx) {
      const ex = getExperiment(draft, ctx, p.experimentId);
      if (ex.status !== "SETUP") googleFail("EXPERIMENT_BAD_STATUS", { field: "experimentId" });
      if (ex.startDate < today(ctx, draft, ex.customerId)) ex.startDate = today(ctx, draft, ex.customerId);
      ex.status = "SCHEDULED";
      ex.updatedAt = ctx.now;
      logChange(draft, ctx, { customerId: ex.customerId, resourceType: "EXPERIMENT", resourceId: ex.id, operation: "UPDATE", campaignId: ex.baseCampaignId, adGroupId: null, changedFields: ["status"], oldValue: { status: "SETUP" }, newValue: { status: "SCHEDULED" }, summary: `Experiment "${ex.name}" scheduled to start ${ex.startDate}` });
      return { status: ex.status };
    },
  }),
  defineCommand({
    type: "google.experiment.end",
    description: "End a running or scheduled experiment now. The trial campaign stops serving; you can still apply or convert it.",
    schema: z.object({ experimentId: zId }),
    handler(draft, p, ctx) {
      const ex = getExperiment(draft, ctx, p.experimentId);
      if (!["SCHEDULED", "ENABLED", "INITIATED"].includes(ex.status)) googleFail("EXPERIMENT_BAD_STATUS", { field: "experimentId" });
      const old = ex.status;
      ex.status = ex.endDate && ex.endDate <= today(ctx, draft, ex.customerId) ? "ENDED" : "HALTED";
      ex.endDate = today(ctx, draft, ex.customerId);
      ex.updatedAt = ctx.now;
      const trial = ex.trialCampaignId ? draft.google.campaigns[ex.trialCampaignId] : undefined;
      if (trial && trial.status === "ENABLED") trial.status = "PAUSED";
      logChange(draft, ctx, { customerId: ex.customerId, resourceType: "EXPERIMENT", resourceId: ex.id, operation: "UPDATE", campaignId: ex.baseCampaignId, adGroupId: null, changedFields: ["status"], oldValue: { status: old }, newValue: { status: ex.status }, summary: `Experiment "${ex.name}" ended` });
      return { status: ex.status };
    },
  }),
  defineCommand({
    type: "google.experiment.apply",
    description: "Apply an experiment: APPLY_TO_ORIGINAL copies the trial's settings, bid strategy, ad group bids and ad changes to the base campaign (experiment status Applied); CONVERT_TO_NEW keeps the trial as a new standalone campaign and pauses the original (status Converted).",
    schema: z.object({ experimentId: zId, mode: z.enum(["APPLY_TO_ORIGINAL", "CONVERT_TO_NEW"]) }),
    handler(draft, p, ctx) {
      const ex = getExperiment(draft, ctx, p.experimentId);
      if (!["ENABLED", "ENDED", "HALTED"].includes(ex.status)) googleFail("EXPERIMENT_BAD_STATUS", { field: "experimentId", message: ex.status === "SCHEDULED" || ex.status === "SETUP" ? "Your experiment hasn't started yet" : undefined });
      const base = draft.google.campaigns[ex.baseCampaignId]!;
      const trial = ex.trialCampaignId ? draft.google.campaigns[ex.trialCampaignId] : undefined;
      if (!trial) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "experimentId", params: { entity: "experiment" }, message: "Apply the winning arm's changes to your campaigns manually" });
      const old = ex.status;
      if (p.mode === "APPLY_TO_ORIGINAL") {
        for (const k of ["networkSettings", "geoTargetTypeSetting", "adRotation", "conversionGoals", "trackingTemplate", "finalUrlSuffix", "customParameters", "frequencyCaps", "search", "performanceMax", "demandGen", "shopping", "video", "display"] as const) (base as unknown as Record<string, unknown>)[k] = structuredClone(trial[k]);
        if (JSON.stringify(base.bidding) !== JSON.stringify(trial.bidding))
          setCampaignBidding(draft, ctx, base, { ...trial.bidding, type: trial.bidding.type, portfolioId: trial.bidding.portfolioId ?? undefined } as never);
        const trialGroups = new Map(adGroupsOf(draft, trial.id).map((g) => [g.name, g]));
        for (const g of adGroupsOf(draft, base.id)) {
          const tg = trialGroups.get(g.name);
          if (!tg) continue;
          g.cpcBid = tg.cpcBid;
          g.targetCpa = tg.targetCpa;
          g.targetRoas = tg.targetRoas;
        }
        if (ex.adVariation) applyAdVariation(draft, ctx, base, ex.adVariation);
        trial.status = "REMOVED";
        base.experiment = null;
        base.updatedAt = ctx.now;
        ex.status = "PROMOTED";
      } else {
        trial.experiment = null;
        trial.status = "ENABLED";
        trial.name = trial.name.replace(/ \[.*\] trial$/, "") === base.name ? `${base.name} (experiment)` : trial.name;
        if (base.status === "ENABLED") base.status = "PAUSED";
        base.experiment = null;
        ex.status = "GRADUATED";
      }
      ex.updatedAt = ctx.now;
      logChange(draft, ctx, { customerId: ex.customerId, resourceType: "EXPERIMENT", resourceId: ex.id, operation: "UPDATE", campaignId: base.id, adGroupId: null, changedFields: ["status"], oldValue: { status: old }, newValue: { status: ex.status }, summary: p.mode === "APPLY_TO_ORIGINAL" ? `Experiment "${ex.name}" applied to "${base.name}"` : `Experiment "${ex.name}" converted to a new campaign "${trial.name}"` });
      return { status: ex.status, campaignId: p.mode === "APPLY_TO_ORIGINAL" ? base.id : trial.id };
    },
  }),
  defineCommand({
    type: "google.experiment.remove",
    description: "Remove an experiment (and its trial campaign). The base campaign keeps running unchanged.",
    schema: z.object({ experimentId: zId }),
    handler(draft, p, ctx) {
      const ex = getExperiment(draft, ctx, p.experimentId);
      if (ex.status === "REMOVED") return { status: ex.status };
      const old = ex.status;
      ex.status = "REMOVED";
      ex.updatedAt = ctx.now;
      const trial = ex.trialCampaignId ? draft.google.campaigns[ex.trialCampaignId] : undefined;
      if (trial && trial.experiment?.experimentId === ex.id) trial.status = "REMOVED";
      for (const c of Object.values(draft.google.campaigns)) if (c.experiment?.experimentId === ex.id && c.experiment.role === "BASE") c.experiment = null;
      logChange(draft, ctx, { customerId: ex.customerId, resourceType: "EXPERIMENT", resourceId: ex.id, operation: "REMOVE", campaignId: ex.baseCampaignId, adGroupId: null, changedFields: ["status"], oldValue: { status: old }, newValue: { status: "REMOVED" }, summary: `Experiment "${ex.name}" removed` });
      return { status: ex.status };
    },
  }),
];
