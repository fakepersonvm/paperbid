// OWNER: google-commands. Ad groups (all campaign types except Performance Max, which uses asset groups), their bids,
// ad rotation, audience setting (Targeting vs Observation), AI Max ad group controls, Demand Gen channel controls,
// and ad-group-level targeting (audiences, demographics, content). Nested children (keywords, negatives, ads,
// audiences...) are created through the same validators as their own commands.
// Sources: SOURCES.accountLimits, SOURCES.targetingObservation, SOURCES.demandGenChannels, SOURCES.aiMax. Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { adGroupsOf, googleFail, googleId } from "../model.ts";
import type { GoogleAdGroup, GoogleAdGroupType, GoogleCampaign } from "../types.ts";
import { CAMPAIGN_TYPE_LABEL, subtypeSpec } from "../spec/campaign-types.ts";
import { ACCOUNT_LIMITS, FIELD_LIMITS } from "../spec/limits.ts";
import { AUDIENCE_SETTING } from "../spec/targeting.ts";
import { BID_STRATEGIES } from "../spec/bidding.ts";
import { createAdInternal, zAdInput } from "./ads.ts";
import { addKeywordsInternal, addNegativesInternal, parseKeywordLines, zKeywordItem, zNegativeItem } from "./keywords.ts";
import { applyAdGroupAudiences, applyAdGroupContent, applyAdGroupDemographics, checkGeoId, checkLanguageId, zAudiences, zContent, zDemographics } from "./targeting.ts";
import { setListingTreeInternal, zListingNode } from "./pmax.ts";
import { checkBid, checkFinalUrlSuffix, checkName, checkTrackingTemplate, checkUrl, editableAdGroup, editableCampaign, inPath, logChange, money, triggerLearning, zExempt, zId, zIds, zStatusEP } from "./shared.ts";

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

const zChannels = z.object({
  youtubeInStream: z.boolean().optional(),
  youtubeInFeed: z.boolean().optional(),
  youtubeShorts: z.boolean().optional(),
  discover: z.boolean().optional(),
  gmail: z.boolean().optional(),
  display: z.boolean().optional(),
  maps: z.boolean().optional(),
});

const zUrlRule = z.object({ kind: z.enum(["URL_EQUALS", "URL_CONTAINS"]), value: z.string().min(1) });

export const zAdGroupSettings = z.object({
  cpcBid: z.number().nullable().optional().describe("Default max. CPC (Manual CPC campaigns, Shopping)"),
  cpmBid: z.number().nullable().optional(),
  cpvBid: z.number().nullable().optional(),
  targetCpa: z.number().nullable().optional().describe("Ad group target CPA override (Smart Bidding only)"),
  targetRoas: z.number().nullable().optional().describe("Ad group target ROAS override, ratio (Smart Bidding only)"),
  adRotation: z.enum(["OPTIMIZE", "ROTATE_FOREVER"]).optional(),
  audienceTargetingMode: z.enum(["OBSERVATION", "TARGETING"]).optional(),
  optimizedTargeting: z.boolean().optional(),
  trackingTemplate: z.string().nullable().optional(),
  finalUrlSuffix: z.string().nullable().optional(),
  aiMax: z
    .object({ searchTermMatching: z.boolean().optional(), locationsOfInterest: z.array(z.number().int()).optional(), urlInclusions: z.array(zUrlRule).optional(), brandInclusionSetIds: z.array(z.string()).optional() })
    .optional()
    .describe("AI Max ad group controls (Search campaigns with AI Max on)"),
  demandGen: z
    .object({
      channelControls: z.object({ strategy: z.enum(["ALL_CHANNELS", "ALL_OWNED_AND_OPERATED_CHANNELS", "SELECTED_CHANNELS"]), selected: zChannels.optional() }).optional(),
      locations: z.array(z.number().int()).optional(),
      languages: z.array(z.number().int()).optional(),
    })
    .optional()
    .describe("Demand Gen ad group channel controls and ad-group-level locations/languages"),
});

export const zAdGroupInput = zAdGroupSettings.extend({
  name: z.string(),
  type: z.enum(["SEARCH_STANDARD", "SEARCH_DYNAMIC_ADS", "DISPLAY_STANDARD", "SHOPPING_PRODUCT_ADS", "VIDEO_RESPONSIVE", "VIDEO_EFFICIENT_REACH", "VIDEO_NON_SKIPPABLE_IN_STREAM", "VIDEO_BUMPER", "VIDEO_TRUE_VIEW_IN_STREAM", "DEMAND_GEN", "APP"]).optional(),
  status: zStatusEP.optional(),
  keywords: z.array(zKeywordItem).max(5000).optional(),
  keywordText: z.string().optional().describe('One keyword per line with notation: broad, "phrase", [exact]'),
  negativeKeywords: z.array(zNegativeItem).max(5000).optional(),
  ads: z.array(zAdInput).max(50).optional(),
  audiences: zAudiences.optional(),
  demographics: zDemographics.optional(),
  content: zContent.optional(),
  listingGroups: zListingNode.optional().describe("Shopping product groups tree; default is one 'All products' group"),
  exemptPolicyTopics: zExempt,
});
export type AdGroupInput = z.infer<typeof zAdGroupInput>;

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const AD_GROUP_TYPES: Record<GoogleCampaign["type"], GoogleAdGroupType[]> = {
  SEARCH: ["SEARCH_STANDARD", "SEARCH_DYNAMIC_ADS"],
  DISPLAY: ["DISPLAY_STANDARD"],
  SHOPPING: ["SHOPPING_PRODUCT_ADS"],
  VIDEO: ["VIDEO_RESPONSIVE", "VIDEO_EFFICIENT_REACH", "VIDEO_NON_SKIPPABLE_IN_STREAM", "VIDEO_BUMPER", "VIDEO_TRUE_VIEW_IN_STREAM"],
  DEMAND_GEN: ["DEMAND_GEN"],
  APP: ["APP"],
  PERFORMANCE_MAX: [],
  LOCAL_SERVICES: [],
};

function applyBids(g: GoogleAdGroup, c: GoogleCampaign, s: z.infer<typeof zAdGroupSettings>, isCreate: boolean) {
  const bt = c.bidding.type;
  if (s.cpcBid !== undefined) g.cpcBid = s.cpcBid === null ? null : checkBid(s.cpcBid, "cpcBid");
  if (isCreate && g.cpcBid === null && bt === "MANUAL_CPC" && (c.type === "SEARCH" || c.type === "DISPLAY" || c.type === "SHOPPING")) googleFail("REQUIRED", { field: "cpcBid", message: "Enter a default bid" });
  if (s.cpmBid !== undefined) {
    if (s.cpmBid !== null && bt !== "MANUAL_CPM" && bt !== "TARGET_CPM") googleFail("VALUE_MUST_BE_UNSET", { field: "cpmBid", message: "CPM bids are only used with Manual CPM or Target CPM bidding" });
    g.cpmBid = s.cpmBid === null ? null : checkBid(s.cpmBid, "cpmBid");
  }
  if (s.cpvBid !== undefined) {
    if (s.cpvBid !== null && bt !== "MANUAL_CPV" && bt !== "TARGET_CPV") googleFail("VALUE_MUST_BE_UNSET", { field: "cpvBid", message: "CPV bids are only used with Target CPV bidding" });
    g.cpvBid = s.cpvBid === null ? null : checkBid(s.cpvBid, "cpvBid");
  }
  const smart = BID_STRATEGIES[bt].smartBidding;
  if (s.targetCpa !== undefined) {
    if (s.targetCpa !== null && !(smart && (bt === "MAXIMIZE_CONVERSIONS" || bt === "TARGET_CPA"))) googleFail("AD_GROUP_TARGET_WITHOUT_SMART_BIDDING", { field: "targetCpa" });
    g.targetCpa = s.targetCpa === null ? null : checkBid(s.targetCpa, "targetCpa", 100_000);
  }
  if (s.targetRoas !== undefined) {
    if (s.targetRoas !== null && !(smart && (bt === "MAXIMIZE_CONVERSION_VALUE" || bt === "TARGET_ROAS"))) googleFail("AD_GROUP_TARGET_WITHOUT_SMART_BIDDING", { field: "targetRoas" });
    if (s.targetRoas !== null && !(s.targetRoas >= 0.01 && s.targetRoas <= 1000)) googleFail("TOO_LOW", { field: "targetRoas", params: { min: "1%" } });
    g.targetRoas = s.targetRoas;
  }
}

function applySettings(draft: SimState, g: GoogleAdGroup, c: GoogleCampaign, s: z.infer<typeof zAdGroupSettings>) {
  if (s.adRotation !== undefined) g.adRotation = s.adRotation;
  if (s.audienceTargetingMode !== undefined) g.audienceTargetingMode = s.audienceTargetingMode;
  if (s.optimizedTargeting !== undefined) {
    if (!["DISPLAY", "DEMAND_GEN"].includes(c.type) && s.optimizedTargeting) googleFail("VALUE_MUST_BE_UNSET", { field: "optimizedTargeting", message: "Optimized targeting is available for Display and Demand Gen ad groups" });
    g.optimizedTargeting = s.optimizedTargeting;
  }
  if (s.trackingTemplate !== undefined) g.trackingTemplate = checkTrackingTemplate(s.trackingTemplate);
  if (s.finalUrlSuffix !== undefined) g.finalUrlSuffix = checkFinalUrlSuffix(s.finalUrlSuffix);
  if (s.aiMax !== undefined) {
    if (c.type !== "SEARCH" || !g.aiMax) googleFail("VALUE_MUST_BE_UNSET", { field: "aiMax", message: "AI Max settings are only available in Search campaigns" });
    if (!c.search?.aiMax.enabled) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "aiMax", params: { entity: "ad group" }, message: "Turn on AI Max for this campaign to use ad group AI Max settings" });
    const a = s.aiMax;
    if (a.searchTermMatching !== undefined) g.aiMax.searchTermMatching = a.searchTermMatching;
    if (a.locationsOfInterest !== undefined) g.aiMax.locationsOfInterest = a.locationsOfInterest.map((id, i) => checkGeoId(id, `aiMax.locationsOfInterest.${i}`));
    if (a.urlInclusions !== undefined) {
      if (!c.search.aiMax.finalUrlExpansion) googleFail("AI_MAX_URL_EXCLUSIONS_REQUIRE_EXPANSION", { field: "aiMax.urlInclusions", message: "URL inclusions require Final URL expansion to be on" });
      g.aiMax.urlInclusions = a.urlInclusions.map((u, i) => ({ kind: u.kind, value: u.kind === "URL_EQUALS" ? checkUrl(u.value, `aiMax.urlInclusions.${i}.value`) : u.value.trim() }));
    }
    if (a.brandInclusionSetIds !== undefined)
      g.aiMax.brandInclusionSetIds = a.brandInclusionSetIds.map((id, i) => {
        const set = draft.google.sharedSets[id];
        if (!set || set.customerId !== c.customerId || set.type !== "BRAND_LIST" || set.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "brand list" }, field: `aiMax.brandInclusionSetIds.${i}` });
        return id;
      });
  }
  if (s.demandGen !== undefined) {
    if (c.type !== "DEMAND_GEN" || !g.demandGen) googleFail("VALUE_MUST_BE_UNSET", { field: "demandGen", message: "Channel controls are only available in Demand Gen ad groups" });
    const d = s.demandGen;
    if (d.channelControls) {
      const sel = { ...g.demandGen.channelControls.selected, ...(Object.fromEntries(Object.entries(d.channelControls.selected ?? {}).filter(([, v]) => v !== undefined)) as Partial<typeof g.demandGen.channelControls.selected>) };
      if (d.channelControls.strategy === "SELECTED_CHANNELS" && !Object.values(sel).some(Boolean)) googleFail("DEMAND_GEN_NO_CHANNEL", { field: "demandGen.channelControls.selected" });
      g.demandGen.channelControls = {
        strategy: d.channelControls.strategy,
        selected: d.channelControls.strategy === "ALL_CHANNELS" ? { youtubeInStream: true, youtubeInFeed: true, youtubeShorts: true, discover: true, gmail: true, display: true, maps: true } : d.channelControls.strategy === "ALL_OWNED_AND_OPERATED_CHANNELS" ? { ...sel, display: false, youtubeInStream: true, youtubeInFeed: true, youtubeShorts: true, discover: true, gmail: true, maps: true } : sel,
      };
    }
    if (d.locations !== undefined) g.demandGen.locations = d.locations.map((id, i) => checkGeoId(id, `demandGen.locations.${i}`));
    if (d.languages !== undefined) g.demandGen.languages = d.languages.map((id, i) => checkLanguageId(id, `demandGen.languages.${i}`));
  }
}

/** Create an ad group with nested children. `inCampaignCreate` suppresses learning (the campaign is new anyway). */
export function createAdGroupInternal(draft: SimState, ctx: Ctx, c: GoogleCampaign, p: AdGroupInput, opts: { inCampaignCreate?: boolean } = {}): { id: string; adIds: string[]; keywordIds: string[]; warnings: string[] } {
  if (c.type === "PERFORMANCE_MAX") googleFail("AD_GROUPS_NOT_ALLOWED");
  const name = checkName(p.name, FIELD_LIMITS.adGroupName);
  const siblings = adGroupsOf(draft, c.id);
  if (siblings.some((g) => g.name.toLowerCase() === name.toLowerCase())) googleFail("AD_GROUP_DUPLICATE_NAME", { field: "name" });
  const max = c.type === "APP" ? ACCOUNT_LIMITS.adGroupsPerAppCampaign : ACCOUNT_LIMITS.adGroupsPerCampaign;
  if (siblings.length >= max) googleFail("CAMPAIGN_LIMIT", { params: { max: max.toLocaleString("en-US"), thing: "ad groups" } });
  const type: GoogleAdGroupType = p.type ?? subtypeSpec(c.type, c.subtype)?.defaultAdGroupType ?? AD_GROUP_TYPES[c.type][0]!;
  if (!AD_GROUP_TYPES[c.type].includes(type)) googleFail("AD_GROUP_TYPE_NOT_ALLOWED", { field: "type", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
  if (type === "SEARCH_DYNAMIC_ADS" && !c.search?.dynamicSearchAds) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "type", params: { entity: "campaign" }, message: "Add a website domain in Dynamic Search Ads settings before creating dynamic ad groups" });
  const id = googleId(ctx, "adGroup");
  const defaultsMode = (AUDIENCE_SETTING.defaults as Record<string, "OBSERVATION" | "TARGETING">)[c.type] ?? "OBSERVATION";
  const g: GoogleAdGroup = {
    id,
    customerId: c.customerId,
    campaignId: c.id,
    name,
    status: p.status ?? "ENABLED",
    type,
    cpcBid: null,
    cpmBid: null,
    cpvBid: null,
    targetCpa: null,
    targetRoas: null,
    adRotation: c.adRotation,
    trackingTemplate: null,
    finalUrlSuffix: null,
    audienceTargetingMode: defaultsMode,
    optimizedTargeting: c.type === "DISPLAY" ? (c.display?.optimizedTargetingDefault ?? true) : c.type === "DEMAND_GEN",
    aiMax: c.type === "SEARCH" ? { searchTermMatching: c.search?.aiMax.enabled ?? false, brandInclusionSetIds: [], locationsOfInterest: [], urlInclusions: [] } : null,
    demandGen:
      c.type === "DEMAND_GEN"
        ? { channelControls: { strategy: "ALL_CHANNELS", selected: { youtubeInStream: true, youtubeInFeed: true, youtubeShorts: true, discover: true, gmail: true, display: true, maps: true } }, locations: [], languages: [] }
        : null,
    labelIds: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
    serving: { lastServedAt: null },
  };
  applyBids(g, c, p, true);
  applySettings(draft, g, c, p);
  draft.google.adGroups[id] = g;
  ctx.ref(id);
  logChange(draft, ctx, { customerId: c.customerId, resourceType: "AD_GROUP", resourceId: id, operation: "CREATE", campaignId: c.id, adGroupId: id, changedFields: ["name", "status", "type"], oldValue: null, newValue: { name, status: g.status, type, cpcBid: g.cpcBid }, summary: `Ad group "${name}" created${g.cpcBid !== null ? ` with default max. CPC ${money(g.cpcBid)}` : ""}` });

  if (c.type === "SHOPPING") inPath("listingGroups", () => setListingTreeInternal(draft, ctx, "AD_GROUP", g.id, c, p.listingGroups ?? { type: "UNIT_INCLUDED" }, { quiet: !p.listingGroups }));
  else if (p.listingGroups) googleFail("VALUE_MUST_BE_UNSET", { field: "listingGroups", message: "Product groups are only available in Shopping ad groups" });

  const warnings: string[] = [];
  let keywordIds: string[] = [];
  const kwItems = [...(p.keywords ?? []), ...(p.keywordText ? parseKeywordLines(p.keywordText) : [])];
  if (kwItems.length) {
    const r = addKeywordsInternal(draft, ctx, g, c, kwItems, { exempt: p.exemptPolicyTopics, base: p.keywords ? "keywords" : "keywordText" });
    keywordIds = r.ids;
    warnings.push(...r.warnings.map((w) => w.message));
  }
  if (p.negativeKeywords?.length) addNegativesInternal(draft, ctx, "AD_GROUP", g.id, p.negativeKeywords, "negativeKeywords");
  if (p.audiences) inPath("audiences", () => applyAdGroupAudiences(draft, ctx, g, c, p.audiences!));
  if (p.demographics) inPath("demographics", () => applyAdGroupDemographics(draft, ctx, g, c, p.demographics!));
  if (p.content) inPath("content", () => applyAdGroupContent(draft, ctx, g, c, p.content!));
  const adIds: string[] = [];
  (p.ads ?? []).forEach((ad, j) => {
    const built = inPath(`ads.${j}`, () => createAdInternal(draft, ctx, g, c, ad, { exempt: p.exemptPolicyTopics }));
    adIds.push(built.ad.id);
    warnings.push(...built.warnings);
  });
  if (!opts.inCampaignCreate) triggerLearning(c, "LEARNING_COMPOSITION_CHANGE", ctx.now, { smartOnly: true });
  return { id, adIds, keywordIds, warnings };
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

const statusLabel = (s: string) => (s === "ENABLED" ? "Enabled" : s === "PAUSED" ? "Paused" : "Removed");

export const adGroupCommands = [
  defineCommand({
    type: "google.adGroup.create",
    description:
      "Create an ad group (not for Performance Max, which uses asset groups). Type defaults from the campaign subtype. Manual CPC Search/Display/Shopping ad groups need a default bid (cpcBid). Optionally include keywords, negative keywords, ads, audiences, demographics, content targeting and Shopping product groups; any child error rejects the whole create with the child path in `field`. Returns {id, adIds, keywordIds, warnings}.",
    schema: zAdGroupInput.extend({ campaignId: zId }),
    handler(draft, p, ctx) {
      const c = editableCampaign(draft, ctx, p.campaignId);
      return createAdGroupInternal(draft, ctx, c, p);
    },
  }),
  defineCommand({
    type: "google.adGroup.update",
    description: "Edit an ad group: name, default max. CPC / CPM / CPV bids, ad group target CPA/ROAS (Smart Bidding), ad rotation, Targeting vs Observation, optimized targeting, tracking, AI Max controls, Demand Gen channel controls. Ad group type can't change.",
    schema: zAdGroupSettings.extend({ adGroupId: zId, name: z.string().optional(), type: z.string().optional() }),
    handler(draft, p, ctx) {
      const { adGroup: g, campaign: c } = editableAdGroup(draft, ctx, p.adGroupId);
      if (p.type !== undefined && p.type !== g.type) googleFail("IMMUTABLE_FIELD", { field: "type", params: { entity: "ad group" } });
      const before = structuredClone(g);
      if (p.name !== undefined) {
        const name = checkName(p.name, FIELD_LIMITS.adGroupName);
        if (adGroupsOf(draft, c.id).some((o) => o.id !== g.id && o.name.toLowerCase() === name.toLowerCase())) googleFail("AD_GROUP_DUPLICATE_NAME", { field: "name" });
        g.name = name;
      }
      applyBids(g, c, p, false);
      applySettings(draft, g, c, p);
      g.updatedAt = ctx.now;
      const fields = (["name", "cpcBid", "cpmBid", "cpvBid", "targetCpa", "targetRoas", "adRotation", "audienceTargetingMode", "optimizedTargeting", "trackingTemplate", "finalUrlSuffix", "aiMax", "demandGen"] as const).filter((f) => JSON.stringify(before[f]) !== JSON.stringify(g[f]));
      if (fields.length) {
        const parts = fields.map((f) =>
          f === "name" ? `Name changed from "${before.name}" to "${g.name}"` : f === "cpcBid" ? `Default max. CPC changed from ${money(before.cpcBid)} to ${money(g.cpcBid)}` : f === "targetCpa" ? `Target CPA changed from ${money(before.targetCpa)} to ${money(g.targetCpa)}` : `${f} changed`,
        );
        logChange(draft, ctx, { customerId: g.customerId, resourceType: "AD_GROUP", resourceId: g.id, operation: "UPDATE", campaignId: c.id, adGroupId: g.id, changedFields: [...fields], oldValue: Object.fromEntries(fields.map((f) => [f, before[f]])), newValue: Object.fromEntries(fields.map((f) => [f, g[f]])), summary: parts.join("; ") });
      }
      ctx.ref(g.id);
      return { id: g.id };
    },
  }),
  defineCommand({
    type: "google.adGroup.setStatus",
    description: "Enable or pause ad groups (bulk).",
    schema: z.object({ ids: zIds, status: zStatusEP }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const { adGroup: g } = editableAdGroup(draft, ctx, id, `ids.${i}`);
        if (g.status === p.status) return;
        const old = g.status;
        g.status = p.status;
        g.updatedAt = ctx.now;
        out.push(id);
        logChange(draft, ctx, { customerId: g.customerId, resourceType: "AD_GROUP", resourceId: id, operation: "UPDATE", campaignId: g.campaignId, adGroupId: id, changedFields: ["status"], oldValue: { status: old }, newValue: { status: p.status }, summary: `Ad group "${g.name}" status changed from ${statusLabel(old)} to ${statusLabel(p.status)}` });
        ctx.ref(id);
      });
      return { ids: out };
    },
  }),
  defineCommand({
    type: "google.adGroup.remove",
    description: "Remove ad groups (bulk). Their ads and keywords stop serving. Smart Bidding campaigns enter learning (composition change).",
    schema: z.object({ ids: zIds }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const g = draft.google.adGroups[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "ad group" }, field: `ids.${i}` });
        if (g.status === "REMOVED") return;
        const c = inPath(`ids.${i}`, () => editableCampaign(draft, ctx, g.campaignId));
        const old = g.status;
        g.status = "REMOVED";
        g.updatedAt = ctx.now;
        out.push(id);
        triggerLearning(c, "LEARNING_COMPOSITION_CHANGE", ctx.now, { smartOnly: true });
        logChange(draft, ctx, { customerId: g.customerId, resourceType: "AD_GROUP", resourceId: id, operation: "REMOVE", campaignId: g.campaignId, adGroupId: id, changedFields: ["status"], oldValue: { status: old }, newValue: { status: "REMOVED" }, summary: `Ad group "${g.name}" removed` });
        ctx.ref(id);
      });
      return { ids: out };
    },
  }),
  defineCommand({
    type: "google.adGroup.setAudiences",
    description:
      "Replace an ad group's audience segments: segments [{segmentType: USER_LIST|AFFINITY|IN_MARKET|LIFE_EVENT|DETAILED_DEMOGRAPHIC|CUSTOM_SEGMENT, segmentId, bidModifier?}], excluded, and the audience setting mode (Targeting vs Observation). Demand Gen ad groups can use a saved audience (audienceId). For campaign-level audiences use google.campaign.setTargeting.",
    schema: zAudiences.extend({ adGroupId: zId }),
    handler(draft, p, ctx) {
      const { adGroup: g, campaign: c } = editableAdGroup(draft, ctx, p.adGroupId);
      const r = applyAdGroupAudiences(draft, ctx, g, c, p);
      logChange(draft, ctx, { customerId: g.customerId, resourceType: "AD_GROUP_CRITERION", resourceId: g.id, operation: "UPDATE", campaignId: c.id, adGroupId: g.id, changedFields: ["audiences"], oldValue: null, newValue: { ...r, mode: g.audienceTargetingMode }, summary: `Audience segments updated: ${r.added} added${r.excluded ? `, ${r.excluded} excluded` : ""} (${g.audienceTargetingMode === "OBSERVATION" ? "Observation" : "Targeting"})` });
      ctx.ref(g.id);
      return { id: g.id, ...r };
    },
  }),
  defineCommand({
    type: "google.adGroup.setDemographics",
    description: "Replace an ad group's demographic exclusions and bid adjustments (age, gender, parental status, household income).",
    schema: zDemographics.extend({ adGroupId: zId }),
    handler(draft, p, ctx) {
      const { adGroup: g, campaign: c } = editableAdGroup(draft, ctx, p.adGroupId);
      const n = applyAdGroupDemographics(draft, ctx, g, c, p);
      logChange(draft, ctx, { customerId: g.customerId, resourceType: "AD_GROUP_CRITERION", resourceId: g.id, operation: "UPDATE", campaignId: c.id, adGroupId: g.id, changedFields: ["demographics"], oldValue: null, newValue: { criteria: n }, summary: `Demographics updated (${p.excluded.ageRanges.length + p.excluded.genders.length + p.excluded.parentalStatuses.length + p.excluded.incomeRanges.length} excluded)` });
      ctx.ref(g.id);
      return { id: g.id, criteria: n };
    },
  }),
  defineCommand({
    type: "google.adGroup.setContent",
    description: "Set Display/Video/Demand Gen content targeting for an ad group: placements, topics, content keywords, YouTube channels/videos and excluded placements (replace-set per provided key). placementBids sets per-placement max CPC.",
    schema: zContent.extend({ adGroupId: zId, placementBids: z.record(z.string(), z.number()).optional() }),
    handler(draft, p, ctx) {
      const { adGroup: g, campaign: c } = editableAdGroup(draft, ctx, p.adGroupId);
      const n = applyAdGroupContent(draft, ctx, g, c, p);
      logChange(draft, ctx, { customerId: g.customerId, resourceType: "AD_GROUP_CRITERION", resourceId: g.id, operation: "UPDATE", campaignId: c.id, adGroupId: g.id, changedFields: ["content"], oldValue: null, newValue: { criteria: n }, summary: `Content targeting updated (${n} items)` });
      ctx.ref(g.id);
      return { id: g.id, criteria: n };
    },
  }),
];
