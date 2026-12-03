// OWNER: google-commands. Campaigns of every type (Search incl. AI Max & DSA, Performance Max, Demand Gen, Shopping,
// Video subtypes, Display, App subtypes): "Publish campaign" as one atomic command with nested ad groups / asset
// groups / assets / targeting, drafts, settings edits, status, copy, targeting and labels.
// Rules: spec/campaign-types.ts, spec/budgets.ts, spec/bidding.ts, spec/limits.ts, spec/targeting.ts.
// Sources: SOURCES.objectives, SOURCES.pmaxAbout, SOURCES.demandGen, SOURCES.demandGenDisplayDec2026,
// SOURCES.videoCampaigns, SOURCES.appCampaigns, SOURCES.aiMax, SOURCES.totalBudgets, SOURCES.accountLimits. Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { addDays, daysBetween } from "../../core/time.ts";
import { accountDate } from "../../core/clock.ts";
import {
  adGroupsOf,
  adsOf,
  assetGroupsOf,
  assetLinksOf,
  campaignFlight,
  campaignsOf,
  defaultCampaignServing,
  defaultTypeSettings,
  getBudget,
  googleFail,
  googleId,
  listingGroupsOf,
  signalsOf,
} from "../model.ts";
import type {
  GoogleAdGroup,
  GoogleCampaign,
  GoogleCampaignConversionGoals,
  GoogleCampaignSubtype,
  GoogleCampaignType,
  GoogleConversionCategory,
  GoogleConversionOrigin,
  GoogleCustomer,
  GoogleLabel,
  GoogleListingGroup,
} from "../types.ts";
import { CAMPAIGN_TYPES, CAMPAIGN_TYPE_IDS, CAMPAIGN_TYPE_LABEL, DEMAND_GEN_DISPLAY_CHANGE, OBJECTIVES, RETIRED_CAMPAIGN_TYPES, RETIRED_CAMPAIGN_TYPE_IDS, defaultSubtype, subtypeSpec, type RetiredCampaignType } from "../spec/campaign-types.ts";
import { setupLocalServicesCampaign, zLocalServicesSettings } from "./local-services.ts";
import { BID_STRATEGIES } from "../spec/bidding.ts";
import { BUDGET_GUIDANCE, TOTAL_BUDGET } from "../spec/budgets.ts";
import { ACCOUNT_LIMITS, FIELD_LIMITS } from "../spec/limits.ts";
import { NEW_CUSTOMER_ACQUISITION, PMAX_CONTROLS } from "../spec/pmax.ts";
import { adToInput, createAdInternal } from "./ads.ts";
import { createAdGroupInternal, zAdGroupInput } from "./ad-groups.ts";
import { createAssetInternal, linkAssetInternal, zAssetData } from "./assets.ts";
import { budgetLabel, checkCampaignBudget, newBudget, resolveBidding, zBidding, type BiddingInput } from "./budgets.ts";
import { addNegativesInternal, attachSharedSet, zNegativeItem } from "./keywords.ts";
import { createAssetGroupInternal, newAssetLink, zAssetGroupInput } from "./pmax.ts";
import { applyCampaignTargeting, zAgeRange, zAudiences, zContent, zDemographics, zDevice, zDeviceModifiers, zGender, zLocation, zSchedule, type CampaignTargetingInput } from "./targeting.ts";
import {
  checkBudgetAmount,
  checkCustomParameters,
  checkDate,
  checkFinalUrlSuffix,
  checkName,
  checkTrackingTemplate,
  checkUrl,
  customerFor,
  editableCampaign,
  flightDays,
  inPath,
  logChange,
  partialNoDefaults,
  today,
  triggerLearning,
  zDate,
  zExempt,
  zId,
  zIds,
  zStatusEP,
} from "./shared.ts";

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

const SUBTYPES = ["STANDARD", "VIDEO_REACH_EFFICIENT", "VIDEO_REACH_NON_SKIPPABLE", "VIDEO_REACH_TARGET_FREQUENCY", "VIDEO_VIEWS", "VIDEO_SEQUENCE", "APP_INSTALLS", "APP_ENGAGEMENT", "APP_PRE_REGISTRATION"] as const;
const zCategory = z.enum(["PURCHASE", "ADD_TO_CART", "BEGIN_CHECKOUT", "SUBSCRIBE_PAID", "PAGE_VIEW", "CONTACT", "SUBMIT_LEAD_FORM", "BOOK_APPOINTMENT", "SIGNUP", "REQUEST_QUOTE", "GET_DIRECTIONS", "OUTBOUND_CLICK", "PHONE_CALL_LEAD", "IMPORTED_LEAD", "QUALIFIED_LEAD", "CONVERTED_LEAD", "DOWNLOAD", "STORE_VISIT", "STORE_SALE", "ENGAGEMENT", "DEFAULT"]);
const zOrigin = z.enum(["WEBSITE", "APP", "CALL_FROM_ADS", "STORE", "GOOGLE_HOSTED", "YOUTUBE_HOSTED"]);
export const zGoal = z.object({ category: zCategory, origin: zOrigin, biddable: z.boolean().default(true) });

export const zConversionGoals = z.object({
  useAccountDefault: z.boolean().default(true),
  goals: z.array(zGoal).default([]),
  customGoalId: z.string().nullable().default(null),
  customerAcquisition: z
    .object({
      mode: z.enum(["BID_EQUALLY", "BID_HIGHER_FOR_NEW_CUSTOMERS", "ONLY_BID_FOR_NEW_CUSTOMERS"]),
      newCustomerValue: z.number().nullable().default(null),
      identification: z.enum(["CUSTOMER_LISTS", "GOOGLE_TAG", "CUSTOMER_LISTS_AND_TAG", "AUTO_DETECT"]).default("AUTO_DETECT"),
    })
    .nullable()
    .default(null),
});

const zUrlRule = z.object({ kind: z.enum(["URL_EQUALS", "URL_CONTAINS"]), value: z.string().min(1) });

const zSearchSettings = z.object({
  aiMax: z
    .object({
      enabled: z.boolean().optional(),
      textCustomization: z.boolean().optional(),
      finalUrlExpansion: z.boolean().optional(),
      urlExclusions: z.array(zUrlRule).optional(),
      textGuidelines: z.object({ termExclusions: z.array(z.string()).default([]), messagingRestrictions: z.array(z.string()).default([]) }).optional(),
      brandInclusionSetIds: z.array(z.string()).optional(),
      brandExclusionSetIds: z.array(z.string()).optional(),
    })
    .optional(),
  dynamicSearchAds: z.object({ domainName: z.string(), languageCode: z.string().default("en"), useSuppliedUrlsOnly: z.boolean().default(false) }).nullable().optional(),
  broadMatchForAllKeywords: z.boolean().optional(),
});

const zPmaxSettings = z.object({
  merchant: z.object({ merchantId: z.string(), feedLabel: z.string().nullable().default(null), enableLocal: z.boolean().default(false) }).nullable().optional(),
  finalUrlExpansion: z.boolean().optional(),
  urlExclusions: z.array(zUrlRule).optional(),
  urlInclusions: z.array(zUrlRule).optional(),
  assetAutomation: z.object({ textCustomization: z.boolean(), imageEnhancement: z.boolean(), videoEnhancement: z.boolean(), landingPageImages: z.boolean(), autoGeneratedVideos: z.boolean() }).partial().optional(),
  brandGuidelines: z
    .object({ enabled: z.boolean(), businessNameAssetId: z.string().nullable(), logoAssetIds: z.array(z.string()), mainColor: z.string().nullable(), accentColor: z.string().nullable(), font: z.string().nullable() })
    .partial()
    .optional(),
  devices: z.array(zDevice).optional().describe("Empty = all devices"),
  ageRanges: z.array(zAgeRange).optional(),
  genders: z.array(zGender).optional(),
  searchPartners: z.boolean().optional(),
  brandExclusionSetIds: z.array(z.string()).optional().describe("Brand lists to exclude (Brand exclusions)"),
});

const zShoppingSettings = z.object({
  merchantId: z.string(),
  feedLabel: z.string().nullable().default(null),
  campaignPriority: z.union([z.literal(0), z.literal(1), z.literal(2)]).default(0).describe("0 Low (default), 1 Medium, 2 High"),
  enableLocal: z.boolean().default(false),
  inventoryFilter: z.array(z.object({ dimension: z.string(), value: z.string() })).default([]),
});

const zVideoSettings = z.object({
  youtubeChannelId: z.string().nullable().optional(),
  adFormats: z.array(z.enum(["SKIPPABLE_IN_STREAM", "NON_SKIPPABLE_IN_STREAM", "BUMPER", "IN_FEED", "SHORTS"])).optional(),
  targetFrequency: z.object({ count: z.number().int(), timeUnit: z.literal("WEEK").default("WEEK") }).nullable().optional(),
  networks: z.object({ youtubeVideos: z.boolean(), youtubeSearch: z.boolean(), videoPartners: z.boolean() }).partial().optional(),
});

const zFrequencyCap = z.object({ events: z.number().int(), eventType: z.enum(["IMPRESSION", "VIDEO_VIEW"]).default("IMPRESSION"), timeUnit: z.enum(["DAY", "WEEK", "MONTH"]), level: z.enum(["CAMPAIGN", "AD_GROUP", "AD"]).default("CAMPAIGN") });

export const zCampaignSettings = z.object({
  name: z.string().optional(),
  startDate: zDate.optional(),
  endDate: zDate.nullable().optional(),
  networkSettings: z.object({ targetGoogleSearch: z.boolean(), targetSearchNetwork: z.boolean(), targetContentNetwork: z.boolean(), targetYouTube: z.boolean() }).partial().optional().describe("Search: targetSearchNetwork = Google search partners, targetContentNetwork = Display Network (Display Expansion)"),
  geoTargetTypeSetting: z
    .object({
      positiveGeoTargetType: z.enum(["PRESENCE_OR_INTEREST", "PRESENCE"]),
      // Exclusions are Presence only (Google retired "Presence or interest" for excluded locations).
      negativeGeoTargetType: z.literal("PRESENCE").optional(),
    })
    .optional()
    .describe("Location options: Presence or interest (recommended) vs Presence"),
  trackingTemplate: z.string().nullable().optional(),
  finalUrlSuffix: z.string().nullable().optional(),
  customParameters: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
  frequencyCaps: z.array(zFrequencyCap).optional(),
  inventoryType: z.enum(["EXPANDED", "STANDARD", "LIMITED"]).nullable().optional(),
  adRotation: z.enum(["OPTIMIZE", "ROTATE_FOREVER"]).optional(),
  conversionGoals: zConversionGoals.optional(),
  search: zSearchSettings.optional(),
  performanceMax: zPmaxSettings.optional(),
  demandGen: z.object({ merchant: z.object({ merchantId: z.string(), feedLabel: z.string().nullable().default(null) }).nullable().optional(), adGroupLevelTargeting: z.boolean().optional() }).optional(),
  shopping: partialNoDefaults(zShoppingSettings).optional(),
  video: zVideoSettings.optional(),
  display: z
    .object({
      optimizedTargetingDefault: z.boolean(),
      migrationNotice: z.boolean().describe("Read-only acknowledgement of the Display to Demand Gen notice. Accepted so payloads can round-trip; Display campaigns always carry the notice."),
    })
    .partial()
    .optional(),
  app: z.object({ appId: z.string(), appStore: z.enum(["GOOGLE_PLAY", "APPLE_APP_STORE"]), selectedConversionActionIds: z.array(z.string()) }).partial().optional(),
});
export type CampaignSettingsInput = z.infer<typeof zCampaignSettings>;

const zCampaignAsset = z.union([
  z.object({ assetId: zId, fieldType: z.string().optional() }),
  z.object({ data: zAssetData, name: z.string().optional(), fieldType: z.string().optional() }),
]);

export const zCampaignCreate = zCampaignSettings.extend({
  customerId: zId,
  type: z.enum([...CAMPAIGN_TYPE_IDS, ...RETIRED_CAMPAIGN_TYPE_IDS]).describe("Campaign type. SMART, HOTEL and TRAVEL (Things to do) are accepted only to return Google's 'can no longer be created' error."),
  subtype: z.enum(SUBTYPES).optional(),
  localServices: zLocalServicesSettings.optional().describe("LOCAL_SERVICES only: job types, lead types, weekly budget."),
  objective: z.enum(["SALES", "LEADS", "WEBSITE_TRAFFIC", "APP_PROMOTION", "YOUTUBE_REACH_VIEWS_ENGAGEMENTS", "LOCAL_STORE_VISITS", "NONE"]).default("NONE"),
  name: z.string(),
  status: zStatusEP.default("ENABLED"),
  draft: z.boolean().default(false).describe("Save as a campaign draft (not served) instead of publishing"),
  budget: z
    .preprocess(
      // REST / MCP callers saving a draft often send blank fields as null: treat them as not set.
      (v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null)) : v),
      z.object({ amount: z.number().optional().describe("Average daily budget (null = not set yet, for drafts)"), totalAmount: z.number().optional().describe("Campaign total budget (needs endDate, 3-90 days)"), budgetId: z.string().optional().describe("Shared budget id, or an unused standalone budget from google.budget.create {shared:false}") }),
    )
    .optional(),
  bidding: zBidding.optional(),
  locations: z.array(zLocation).optional().describe("Default: United States"),
  excludedLocations: z.array(zLocation).optional(),
  languages: z.array(z.number().int()).optional().describe("Language constant ids; default English (1000). [] = all languages"),
  adSchedule: z.array(zSchedule).optional(),
  deviceModifiers: zDeviceModifiers.optional(),
  audiences: zAudiences.optional(),
  demographics: zDemographics.optional(),
  content: zContent.optional(),
  adGroups: z.array(zAdGroupInput).max(100).optional(),
  assetGroups: z.array(zAssetGroupInput).max(100).optional(),
  assets: z.array(zCampaignAsset).max(100).optional().describe("Campaign-level assets: sitelinks, callouts, snippets, call, lead form, images..."),
  negativeKeywords: z.array(zNegativeItem).max(10_000).optional(),
  negativeKeywordListIds: z.array(zId).optional(),
  brandExclusionListIds: z.array(zId).optional(),
  placementExclusionListIds: z.array(zId).optional(),
  labelIds: z.array(zId).optional(),
  exemptPolicyTopics: zExempt,
});
export type CampaignCreateInput = Omit<z.infer<typeof zCampaignCreate>, "type"> & { type: GoogleCampaignType };

// ---------------------------------------------------------------------------------------------
// Settings validation (shared by create and update)
// ---------------------------------------------------------------------------------------------

/** Display can no longer be turned off at the Demand Gen campaign level from the week of Dec 1, 2026. */
const DEMAND_GEN_DISPLAY_LOCK_DATE = DEMAND_GEN_DISPLAY_CHANGE.lockDate;

function checkMerchantLinked(draft: SimState, customer: GoogleCustomer, merchantId: string, field: string) {
  if (!merchantId.trim()) googleFail("MISSING_SHOPPING_SETTING", { field });
  if (!draft.google.merchant.accounts[merchantId]) googleFail("MC_NOT_FOUND", { field, params: { id: merchantId } });
  if (!customer.links.merchantCenterIds.includes(merchantId)) googleFail("MERCHANT_NOT_LINKED", { field });
}

function checkUrlRules(rules: Array<{ kind: "URL_EQUALS" | "URL_CONTAINS"; value: string }>, field: string) {
  return rules.map((r, i) => ({ kind: r.kind, value: r.kind === "URL_EQUALS" ? checkUrl(r.value, `${field}.${i}.value`) : r.value.trim() }));
}

function checkBrandSets(draft: SimState, customerId: string, ids: string[], field: string): string[] {
  return ids.map((id, i) => {
    const s = draft.google.sharedSets[id];
    if (!s || s.customerId !== customerId || s.type !== "BRAND_LIST" || s.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "brand list" }, field: `${field}.${i}` });
    return id;
  });
}

function validateGoals(draft: SimState, customerId: string, g: z.infer<typeof zConversionGoals>, type: GoogleCampaignType, field = "conversionGoals"): GoogleCampaignConversionGoals {
  if (g.customGoalId) {
    const cg = draft.google.customConversionGoals[g.customGoalId];
    if (!cg || cg.customerId !== customerId || cg.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "custom goal" }, field: `${field}.customGoalId` });
  }
  if (!g.useAccountDefault && !g.customGoalId && !g.goals.some((x) => x.biddable)) googleFail("CONVERSION_GOAL_REQUIRED", { field: `${field}.goals` });
  const seen = new Set<string>();
  g.goals.forEach((x, i) => {
    const k = `${x.category}:${x.origin}`;
    if (seen.has(k)) googleFail("DUPLICATE_ELEMENT", { field: `${field}.goals.${i}`, params: { thing: "goals" } });
    seen.add(k);
  });
  if (g.customerAcquisition) {
    if (!(NEW_CUSTOMER_ACQUISITION.campaignTypes as readonly string[]).includes(type)) googleFail("VALUE_MUST_BE_UNSET", { field: `${field}.customerAcquisition`, message: "The new customer acquisition goal is available for Performance Max, Search and Shopping campaigns" });
    if (g.customerAcquisition.mode === "BID_HIGHER_FOR_NEW_CUSTOMERS" && (g.customerAcquisition.newCustomerValue === null || !(g.customerAcquisition.newCustomerValue > 0)))
      googleFail("REQUIRED", { field: `${field}.customerAcquisition.newCustomerValue`, message: "Enter the extra value of a new customer" });
  }
  return { useAccountDefault: g.useAccountDefault, goals: g.goals.map((x) => ({ category: x.category as GoogleConversionCategory, origin: x.origin as GoogleConversionOrigin, biddable: x.biddable })), customGoalId: g.customGoalId, customerAcquisition: g.customerAcquisition };
}

/** Apply type/network settings onto a campaign (create or update). */
function applySettings(draft: SimState, ctx: Ctx, c: GoogleCampaign, s: CampaignSettingsInput, isCreate: boolean): void {
  const customer = draft.google.customers[c.customerId]!;
  const typeLabel = CAMPAIGN_TYPE_LABEL[c.type];
  const wrong = (key: string) => googleFail("VALUE_MUST_BE_UNSET", { field: key, message: `These settings aren't available for ${typeLabel} campaigns` });
  if (s.search && c.type !== "SEARCH") wrong("search");
  if (s.performanceMax && c.type !== "PERFORMANCE_MAX") wrong("performanceMax");
  if (s.demandGen && c.type !== "DEMAND_GEN") wrong("demandGen");
  if (s.shopping && c.type !== "SHOPPING") wrong("shopping");
  if (s.video && c.type !== "VIDEO") wrong("video");
  if (s.display && c.type !== "DISPLAY") wrong("display");
  if (s.app && c.type !== "APP") wrong("app");

  if (s.networkSettings) {
    const n = { ...c.networkSettings, ...s.networkSettings };
    const ns = s.networkSettings;
    switch (c.type) {
      case "SEARCH":
        if (ns.targetGoogleSearch === false) googleFail("NETWORK_NOT_ALLOWED", { field: "networkSettings.targetGoogleSearch", params: { type: typeLabel }, message: "Search campaigns always show on Google Search" });
        if (ns.targetYouTube) googleFail("NETWORK_NOT_ALLOWED", { field: "networkSettings.targetYouTube", params: { type: typeLabel } });
        break;
      case "DEMAND_GEN":
        if (ns.targetContentNetwork === false && today(ctx, draft, c.customerId) >= DEMAND_GEN_DISPLAY_LOCK_DATE) googleFail("DEMAND_GEN_DISPLAY_CAMPAIGN_LEVEL", { field: "networkSettings.targetContentNetwork" });
        if (ns.targetGoogleSearch || ns.targetSearchNetwork) googleFail("NETWORK_NOT_ALLOWED", { field: "networkSettings", params: { type: typeLabel } });
        break;
      case "SHOPPING":
        if (ns.targetGoogleSearch === false) googleFail("NETWORK_NOT_ALLOWED", { field: "networkSettings.targetGoogleSearch", params: { type: typeLabel } });
        if (ns.targetContentNetwork) googleFail("NETWORK_NOT_ALLOWED", { field: "networkSettings.targetContentNetwork", params: { type: typeLabel } });
        break;
      default:
        for (const k of Object.keys(ns) as Array<keyof typeof ns>) if (ns[k] !== undefined && ns[k] !== c.networkSettings[k]) googleFail("NETWORK_NOT_ALLOWED", { field: `networkSettings.${k}`, params: { type: typeLabel } });
    }
    c.networkSettings = n;
  }
  if (s.geoTargetTypeSetting) c.geoTargetTypeSetting = { positiveGeoTargetType: s.geoTargetTypeSetting.positiveGeoTargetType, negativeGeoTargetType: "PRESENCE" };
  if (s.trackingTemplate !== undefined) c.trackingTemplate = checkTrackingTemplate(s.trackingTemplate);
  if (s.finalUrlSuffix !== undefined) c.finalUrlSuffix = checkFinalUrlSuffix(s.finalUrlSuffix);
  if (s.customParameters !== undefined) c.customParameters = checkCustomParameters(s.customParameters);
  if (s.adRotation !== undefined) c.adRotation = s.adRotation;
  if (s.frequencyCaps !== undefined) {
    if (!["DISPLAY", "VIDEO", "DEMAND_GEN"].includes(c.type) && s.frequencyCaps.length) googleFail("VALUE_MUST_BE_UNSET", { field: "frequencyCaps", message: `Frequency caps aren't available for ${typeLabel} campaigns` });
    s.frequencyCaps.forEach((f, i) => {
      if (!(f.events >= 1 && f.events <= 1000)) googleFail("INVALID_VALUE", { field: `frequencyCaps.${i}.events`, message: "Enter a number of impressions between 1 and 1,000" });
    });
    const keys = new Set(s.frequencyCaps.map((f) => `${f.eventType}:${f.timeUnit}:${f.level}`));
    if (keys.size !== s.frequencyCaps.length) googleFail("DUPLICATE_ELEMENT", { field: "frequencyCaps", params: { thing: "frequency caps" } });
    c.frequencyCaps = s.frequencyCaps.map((f) => ({ ...f }));
  }
  if (s.inventoryType !== undefined) {
    if (s.inventoryType !== null && !["DISPLAY", "VIDEO", "DEMAND_GEN"].includes(c.type)) googleFail("VALUE_MUST_BE_UNSET", { field: "inventoryType", message: `Inventory type is only available for Video, Display and Demand Gen campaigns` });
    c.inventoryType = s.inventoryType;
  }
  if (s.conversionGoals !== undefined) c.conversionGoals = validateGoals(draft, c.customerId, s.conversionGoals, c.type);

  // --- Search: AI Max, DSA, broad match setting
  if (c.search) {
    const ss = s.search;
    // Defaults differ by surface (docs/platforms/google.md section 7): the UI turns AI Max on for new Search campaigns
    // with text customization and final URL expansion (Help Center 15909989); the Google Ads API leaves AI Max off,
    // and enabling it there turns on search term matching only (TEXT_ASSET_AUTOMATION and
    // FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION default to OPTED_OUT; SOURCES.aiMaxApi). REST, MCP and CLI calls
    // follow the API.
    if (isCreate && (ctx.actor === "api" || ctx.actor === "mcp" || ctx.actor === "cli"))
      c.search.aiMax = { ...c.search.aiMax, enabled: false, textCustomization: false, finalUrlExpansion: false };
    if (ss?.aiMax) {
      const a = { ...c.search.aiMax, ...Object.fromEntries(Object.entries(ss.aiMax).filter(([, v]) => v !== undefined)) } as typeof c.search.aiMax;
      if (ss.aiMax.urlExclusions) a.urlExclusions = checkUrlRules(ss.aiMax.urlExclusions, "search.aiMax.urlExclusions");
      if (ss.aiMax.brandInclusionSetIds) a.brandInclusionSetIds = checkBrandSets(draft, c.customerId, ss.aiMax.brandInclusionSetIds, "search.aiMax.brandInclusionSetIds");
      if (ss.aiMax.brandExclusionSetIds) a.brandExclusionSetIds = checkBrandSets(draft, c.customerId, ss.aiMax.brandExclusionSetIds, "search.aiMax.brandExclusionSetIds");
      if (ss.aiMax.enabled === false) {
        // Text customization and Final URL expansion are AI Max features.
        a.textCustomization = false;
        a.finalUrlExpansion = false;
        a.urlExclusions = [];
      }
      if (a.finalUrlExpansion && !a.textCustomization) googleFail("AI_MAX_REQUIRES_TEXT_CUSTOMIZATION", { field: "search.aiMax.finalUrlExpansion" });
      if (a.urlExclusions.length && !(a.finalUrlExpansion && a.textCustomization)) googleFail("AI_MAX_URL_EXCLUSIONS_REQUIRE_EXPANSION", { field: "search.aiMax.urlExclusions" });
      if (ss.aiMax.textGuidelines) {
        const tg = ss.aiMax.textGuidelines;
        if (tg.termExclusions.length > 25) googleFail("TOO_MANY", { field: "search.aiMax.textGuidelines.termExclusions", params: { max: 25, thing: "term exclusions" } });
        if (tg.messagingRestrictions.length > 40) googleFail("TOO_MANY", { field: "search.aiMax.textGuidelines.messagingRestrictions", params: { max: 40, thing: "messaging restrictions" } });
        tg.termExclusions.forEach((t, i) => (t.length > 30 ? googleFail("TOO_LONG", { field: `search.aiMax.textGuidelines.termExclusions.${i}`, params: { max: 30 } }) : null));
        tg.messagingRestrictions.forEach((t, i) => (t.length > 300 ? googleFail("TOO_LONG", { field: `search.aiMax.textGuidelines.messagingRestrictions.${i}`, params: { max: 300 } }) : null));
      }
      const wasOn = c.search.aiMax.enabled;
      c.search.aiMax = a;
      if (!isCreate && wasOn !== a.enabled) for (const g of Object.values(draft.google.adGroups)) if (g.campaignId === c.id && g.aiMax) g.aiMax.searchTermMatching = a.enabled;
    }
    if (ss?.dynamicSearchAds !== undefined) {
      if (ss.dynamicSearchAds === null) c.search.dynamicSearchAds = null;
      else {
        const dom = ss.dynamicSearchAds.domainName.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
        if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(dom)) googleFail("INVALID_URL", { field: "search.dynamicSearchAds.domainName" });
        c.search.dynamicSearchAds = { domainName: dom.toLowerCase(), languageCode: ss.dynamicSearchAds.languageCode, useSuppliedUrlsOnly: ss.dynamicSearchAds.useSuppliedUrlsOnly };
      }
    }
    if (ss?.broadMatchForAllKeywords !== undefined) c.search.broadMatchForAllKeywords = ss.broadMatchForAllKeywords;
  }

  // --- Performance Max
  if (c.performanceMax && s.performanceMax) {
    const pm = s.performanceMax;
    const cur = c.performanceMax;
    if (pm.merchant !== undefined) {
      if (pm.merchant === null) cur.merchant = null;
      else {
        checkMerchantLinked(draft, customer, pm.merchant.merchantId, "performanceMax.merchant.merchantId");
        cur.merchant = { merchantId: pm.merchant.merchantId, feedLabel: pm.merchant.feedLabel, enableLocal: pm.merchant.enableLocal };
      }
    }
    if (pm.finalUrlExpansion !== undefined) cur.finalUrlExpansion = pm.finalUrlExpansion;
    if (pm.urlExclusions !== undefined) cur.urlExclusions = checkUrlRules(pm.urlExclusions, "performanceMax.urlExclusions");
    if (pm.urlInclusions !== undefined) cur.urlInclusions = checkUrlRules(pm.urlInclusions, "performanceMax.urlInclusions");
    if ((cur.urlExclusions.length || cur.urlInclusions.length) && !cur.finalUrlExpansion) googleFail("AI_MAX_URL_EXCLUSIONS_REQUIRE_EXPANSION", { field: "performanceMax.urlExclusions", message: "URL rules require Final URL expansion to be on" });
    if (pm.brandExclusionSetIds) cur.brandExclusionSetIds = checkBrandSets(draft, c.customerId, pm.brandExclusionSetIds, "performanceMax.brandExclusionSetIds");
    if (pm.assetAutomation) cur.assetAutomation = { ...cur.assetAutomation, ...pm.assetAutomation };
    if (pm.brandGuidelines) {
      const bg = { ...cur.brandGuidelines, ...pm.brandGuidelines };
      if (bg.businessNameAssetId) {
        const a = draft.google.assets[bg.businessNameAssetId];
        if (!a || a.customerId !== c.customerId || a.data.type !== "TEXT") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "business name asset" }, field: "performanceMax.brandGuidelines.businessNameAssetId" });
      }
      bg.logoAssetIds.forEach((id, i) => {
        const a = draft.google.assets[id];
        if (!a || a.customerId !== c.customerId || a.data.type !== "IMAGE") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "logo" }, field: `performanceMax.brandGuidelines.logoAssetIds.${i}` });
      });
      for (const k of ["mainColor", "accentColor"] as const) if (bg[k] && !/^#[0-9A-Fa-f]{6}$/.test(bg[k]!)) googleFail("INVALID_VALUE", { field: `performanceMax.brandGuidelines.${k}`, message: "Enter a hex color like #3B49B8" });
      if (bg.enabled && (!bg.businessNameAssetId || !bg.logoAssetIds.length)) googleFail("REQUIRED", { field: "performanceMax.brandGuidelines", message: "Brand guidelines need a business name and at least one logo" });
      cur.brandGuidelines = bg;
    }
    if (pm.devices !== undefined) {
      if (pm.devices.length && !PMAX_CONTROLS.deviceTargeting) wrong("performanceMax.devices");
      cur.devices = [...new Set(pm.devices)];
    }
    if (pm.ageRanges !== undefined) cur.ageRanges = [...new Set(pm.ageRanges)];
    if (pm.genders !== undefined) cur.genders = [...new Set(pm.genders)];
    if (pm.searchPartners !== undefined) cur.searchPartners = pm.searchPartners;
  }

  // --- Demand Gen
  if (c.demandGen && s.demandGen) {
    if (s.demandGen.merchant !== undefined) {
      if (s.demandGen.merchant) checkMerchantLinked(draft, customer, s.demandGen.merchant.merchantId, "demandGen.merchant.merchantId");
      c.demandGen.merchant = s.demandGen.merchant ? { merchantId: s.demandGen.merchant.merchantId, feedLabel: s.demandGen.merchant.feedLabel } : null;
    }
    if (s.demandGen.adGroupLevelTargeting !== undefined) c.demandGen.adGroupLevelTargeting = s.demandGen.adGroupLevelTargeting;
  }

  // --- Shopping
  if (c.shopping) {
    const sh = s.shopping;
    if (sh?.merchantId !== undefined) {
      if (!isCreate && sh.merchantId !== c.shopping.merchantId) googleFail("IMMUTABLE_FIELD", { field: "shopping.merchantId", params: { entity: "campaign" } });
      c.shopping.merchantId = sh.merchantId;
    }
    if (isCreate) {
      if (!c.shopping.merchantId) googleFail("MISSING_SHOPPING_SETTING", { field: "shopping.merchantId" });
      checkMerchantLinked(draft, customer, c.shopping.merchantId, "shopping.merchantId");
    }
    if (sh?.feedLabel !== undefined) c.shopping.feedLabel = sh.feedLabel;
    if (sh?.campaignPriority !== undefined) c.shopping.campaignPriority = sh.campaignPriority;
    if (sh?.enableLocal !== undefined) c.shopping.enableLocal = sh.enableLocal;
    if (sh?.inventoryFilter !== undefined) c.shopping.inventoryFilter = sh.inventoryFilter.map((f) => ({ dimension: f.dimension as never, value: f.value }));
  }

  // --- Video
  if (c.video && s.video) {
    const v = s.video;
    if (v.youtubeChannelId !== undefined) {
      if (v.youtubeChannelId !== null && !/^UC[\w-]{10,}$/.test(v.youtubeChannelId)) googleFail("INVALID_VALUE", { field: "video.youtubeChannelId", message: "Enter a YouTube channel id (starts with UC)" });
      c.video.youtubeChannelId = v.youtubeChannelId;
    }
    if (v.adFormats !== undefined) {
      if (!v.adFormats.length) googleFail("REQUIRED_NONEMPTY_LIST", { field: "video.adFormats", params: { thing: "ad format" } });
      c.video.adFormats = [...new Set(v.adFormats)];
    }
    if (v.targetFrequency !== undefined) {
      if (v.targetFrequency !== null && c.subtype !== "VIDEO_REACH_TARGET_FREQUENCY") googleFail("VALUE_MUST_BE_UNSET", { field: "video.targetFrequency", message: "Target frequency is only available in Target frequency campaigns" });
      if (v.targetFrequency && !(v.targetFrequency.count >= 1 && v.targetFrequency.count <= 4)) googleFail("INVALID_VALUE", { field: "video.targetFrequency.count", message: "Choose a target frequency of 1 to 4 per week" });
      c.video.targetFrequency = v.targetFrequency ? { count: v.targetFrequency.count, timeUnit: "WEEK" } : null;
    }
    if (v.networks) c.video.networks = { ...c.video.networks, ...v.networks };
  }
  if (c.display && s.display?.optimizedTargetingDefault !== undefined) c.display.optimizedTargetingDefault = s.display.optimizedTargetingDefault;

  // --- App
  if (c.app && s.app) {
    if (s.app.appId !== undefined) {
      if (!isCreate && s.app.appId !== c.app.appId) googleFail("IMMUTABLE_FIELD", { field: "app.appId", params: { entity: "campaign" } });
      c.app.appId = s.app.appId.trim();
    }
    if (s.app.appStore !== undefined) {
      if (!isCreate && s.app.appStore !== c.app.appStore) googleFail("IMMUTABLE_FIELD", { field: "app.appStore", params: { entity: "campaign" } });
      c.app.appStore = s.app.appStore;
    }
    if (s.app.selectedConversionActionIds !== undefined)
      c.app.selectedConversionActionIds = s.app.selectedConversionActionIds.map((id, i) => {
        const a = draft.google.conversionActions[id];
        if (!a || a.customerId !== c.customerId || a.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "conversion action" }, field: `app.selectedConversionActionIds.${i}` });
        return id;
      });
  }
  if (c.app && isCreate) {
    if (!c.app.appId) googleFail("REQUIRED", { field: "app.appId", message: "Find your app to create an App campaign" });
    if (c.app.appStore === "GOOGLE_PLAY" ? !/^[a-zA-Z][\w]*(\.[\w]+)+$/.test(c.app.appId) : !/^(id)?\d{6,12}$/.test(c.app.appId)) googleFail("INVALID_VALUE", { field: "app.appId", message: "Enter a valid app id" });
    if (c.subtype === "APP_PRE_REGISTRATION" && c.app.appStore !== "GOOGLE_PLAY") googleFail("INVALID_VALUE", { field: "app.appStore", message: "Pre-registration campaigns are available for Android apps on Google Play only" });
  }
}

/** Budget for a new campaign. */
function createCampaignBudget(draft: SimState, ctx: Ctx, p: CampaignCreateInput, c: Pick<GoogleCampaign, "customerId" | "name" | "type" | "startDate" | "endDate">): string {
  const b = p.budget ?? {};
  const given = [b.amount, b.totalAmount, b.budgetId].filter((x) => x !== undefined).length;
  if (given > 1) googleFail("INVALID_VALUE", { field: "budget", message: "Choose one: an average daily budget, a campaign total budget or a shared budget" });
  if (given === 0) {
    if (!p.draft) googleFail("REQUIRED", { field: "budget.amount", message: "Enter a budget" });
    return newBudget(draft, ctx, { customerId: c.customerId, name: c.name, period: "DAILY", amount: null, totalAmount: null, shared: false }).id;
  }
  if (b.budgetId !== undefined) {
    const existing = checkCampaignBudget(draft, c.customerId, b.budgetId, c.type, "budget.budgetId");
    if (existing.period === "CUSTOM_PERIOD") {
      if (!c.endDate) googleFail("TOTAL_BUDGET_NEEDS_END_DATE", { field: "endDate" });
      const days = flightDays(c.startDate, c.endDate);
      if (days < TOTAL_BUDGET.minRecommendedDays || days > TOTAL_BUDGET.maxDays) googleFail("TOTAL_BUDGET_DURATION", { field: "endDate", params: { min: TOTAL_BUDGET.minRecommendedDays, max: TOTAL_BUDGET.maxDays } });
    }
    return existing.id;
  }
  if (b.totalAmount !== undefined) {
    if (!TOTAL_BUDGET.campaignTypes.includes(c.type)) googleFail("TOTAL_BUDGET_NOT_ALLOWED", { field: "budget.totalAmount", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
    if (!c.endDate) googleFail("TOTAL_BUDGET_NEEDS_END_DATE", { field: "endDate" });
    const days = flightDays(c.startDate, c.endDate);
    if (days < TOTAL_BUDGET.minRecommendedDays || days > TOTAL_BUDGET.maxDays) googleFail("TOTAL_BUDGET_DURATION", { field: "endDate", params: { min: TOTAL_BUDGET.minRecommendedDays, max: TOTAL_BUDGET.maxDays } });
    const total = checkBudgetAmount(b.totalAmount, "budget.totalAmount");
    return newBudget(draft, ctx, { customerId: c.customerId, name: c.name, period: "CUSTOM_PERIOD", amount: null, totalAmount: total, shared: false }).id;
  }
  return newBudget(draft, ctx, { customerId: c.customerId, name: c.name, period: "DAILY", amount: checkBudgetAmount(b.amount!, "budget.amount"), totalAmount: null, shared: false }).id;
}

function defaultBiddingInput(type: GoogleCampaignType, subtype: GoogleCampaignSubtype): BiddingInput {
  const t = subtypeSpec(type, subtype)?.bidStrategies[0] ?? CAMPAIGN_TYPES[type].defaultBidStrategy;
  return { type: type === "SEARCH" || type === "PERFORMANCE_MAX" || type === "DEMAND_GEN" || type === "DISPLAY" ? CAMPAIGN_TYPES[type].defaultBidStrategy : t };
}

export interface CreatedCampaign {
  id: string;
  budgetId: string;
  adGroupIds: string[];
  adIds: string[];
  keywordIds: string[];
  assetGroupIds: string[];
  assetIds: string[];
  warnings: string[];
}

/** The full "Publish campaign" flow. Exposed for keyword plans and recommendations. */
export function createCampaignInternal(draft: SimState, ctx: Ctx, p: CampaignCreateInput): CreatedCampaign {
  const customer = customerFor(draft, ctx, p.customerId);
  const spec = CAMPAIGN_TYPES[p.type];
  const typeLabel = CAMPAIGN_TYPE_LABEL[p.type];
  const t0 = today(ctx, draft, p.customerId);
  // 1. Type & objective
  // Standalone Display stays creatable: Google lists "Display only in Demand Gen" as "Coming later" with no date.
  if (!spec.creatable) googleFail("CAMPAIGN_TYPE_NOT_CREATABLE", { field: "type", params: { type: typeLabel } });
  const objective = OBJECTIVES.find((o) => o.id === p.objective)!;
  if (!objective.campaignTypes.includes(p.type)) googleFail("INVALID_VALUE", { field: "type", message: `${typeLabel} campaigns aren't available for the "${objective.label}" objective` });
  const subtype = p.subtype ?? defaultSubtype(p.type);
  if (!subtypeSpec(p.type, subtype)) googleFail("INVALID_VALUE", { field: "subtype", message: `Choose a ${typeLabel} campaign subtype: ${spec.subtypes.map((s) => s.label).join(", ")}` });
  // 2. Name & limits
  const name = checkName(p.name, FIELD_LIMITS.campaignName);
  const existing = campaignsOf(draft, p.customerId);
  if (existing.some((c) => c.name.toLowerCase() === name.toLowerCase())) googleFail("CAMPAIGN_DUPLICATE_NAME", { field: "name" });
  if (existing.length >= ACCOUNT_LIMITS.campaignsPerAccount) googleFail("ACCOUNT_LIMIT", { params: { max: ACCOUNT_LIMITS.campaignsPerAccount.toLocaleString("en-US"), thing: "active and paused campaigns" } });
  if (p.type === "PERFORMANCE_MAX" && existing.filter((c) => c.type === "PERFORMANCE_MAX").length >= ACCOUNT_LIMITS.performanceMaxCampaignsPerAccount) googleFail("PMAX_LIMIT");
  if (p.draft && existing.filter((c) => c.isDraft).length >= ACCOUNT_LIMITS.campaignDrafts) googleFail("ACCOUNT_LIMIT", { params: { max: ACCOUNT_LIMITS.campaignDrafts, thing: "campaign drafts" } });
  // 3. Dates
  const startDate = p.startDate ? checkDate(p.startDate, "startDate") : t0;
  if (startDate < t0) googleFail("DATE_IN_PAST", { field: "startDate" });
  const endDate = p.endDate ? checkDate(p.endDate, "endDate") : null;
  if (endDate && endDate < startDate) googleFail("END_BEFORE_START", { field: "endDate" });
  // 4. Budget
  const budgetId = createCampaignBudget(draft, ctx, p, { customerId: p.customerId, name, type: p.type, startDate, endDate });
  const budget = getBudget(draft, budgetId);
  // 5. Bidding
  const bidding = resolveBidding(draft, { customerId: p.customerId, type: p.type, subtype, budgetPeriod: budget.period }, p.bidding ?? defaultBiddingInput(p.type, subtype), "bidding");
  // 6. Build the campaign with Google's defaults
  const id = googleId(ctx, "campaign");
  const c: GoogleCampaign = {
    id,
    customerId: p.customerId,
    name,
    status: p.status,
    type: p.type,
    subtype,
    objective: p.objective,
    isDraft: p.draft,
    budgetId,
    bidding,
    conversionGoals: { useAccountDefault: true, goals: [], customGoalId: null, customerAcquisition: null },
    startDate,
    endDate,
    geoTargetTypeSetting: { positiveGeoTargetType: customer.settings.defaultLocationTargetType, negativeGeoTargetType: "PRESENCE" },
    adRotation: "OPTIMIZE",
    trackingTemplate: null,
    finalUrlSuffix: null,
    customParameters: [],
    frequencyCaps: [],
    inventoryType: null,
    sharedSetIds: [],
    labelIds: [],
    pageFeedAssetSetIds: [],
    seasonalityAdjustments: [],
    ...defaultTypeSettings(p.type, subtype, { date: t0 }),
    experiment: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    serving: defaultCampaignServing(),
  };
  draft.google.campaigns[id] = c;
  applySettings(draft, ctx, c, p, true);
  let lsaWarnings: string[] = [];
  if (c.type === "LOCAL_SERVICES") lsaWarnings = setupLocalServicesCampaign(draft, ctx, c, p.localServices, { locations: p.locations, adGroups: p.adGroups });
  else if (p.localServices) googleFail("VALUE_MUST_BE_UNSET", { field: "localServices", message: `These settings aren't available for ${typeLabel} campaigns` });
  if (c.type === "SEARCH" && c.search && !c.search.aiMax.enabled) {
    c.search.aiMax.textCustomization = false;
    c.search.aiMax.finalUrlExpansion = false;
  }
  if (BID_STRATEGIES[c.bidding.type].automated) triggerLearning(c, "LEARNING_NEW", ctx.now);
  // Billing
  if (!p.draft && !customer.billing.paymentMethod) googleFail("BILLING_NO_PAYMENT_METHOD");
  if (p.type === "PERFORMANCE_MAX" && p.adGroups?.length) googleFail("AD_GROUPS_NOT_ALLOWED", { field: "adGroups" });
  if (p.type !== "PERFORMANCE_MAX" && p.assetGroups?.length) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "assetGroups", params: { entity: "campaign" }, message: "Asset groups are only used by Performance Max campaigns" });
  if (p.type === "PERFORMANCE_MAX" && !p.draft && !p.assetGroups?.length) googleFail("REQUIRED_NONEMPTY_LIST", { field: "assetGroups", params: { thing: "asset group" } });

  // 7. Targeting (default United States + English like the creation flow)
  const targeting: CampaignTargetingInput = {
    locations: p.locations ?? [{ geoTargetConstantId: 2840 }],
    excludedLocations: p.excludedLocations ?? [],
    languages: p.languages ?? [1000],
    deviceModifiers: p.deviceModifiers,
    adSchedule: p.adSchedule,
    audiences: p.audiences,
    demographics: p.demographics,
    content: p.content,
  };
  if (c.type === "APP" && p.adSchedule?.length) googleFail("APP_SCHEDULE_NOT_ALLOWED", { field: "adSchedule" });
  applyCampaignTargeting(draft, ctx, c, Object.fromEntries(Object.entries(targeting).filter(([, v]) => v !== undefined)) as CampaignTargetingInput);
  for (const g of p.labelIds ?? []) {
    const l = draft.google.labels[g];
    if (!l || l.customerId !== c.customerId || l.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "label" }, field: "labelIds" });
    c.labelIds.push(g);
  }

  logChange(draft, ctx, {
    customerId: c.customerId,
    resourceType: "CAMPAIGN",
    resourceId: id,
    operation: "CREATE",
    campaignId: id,
    adGroupId: null,
    changedFields: ["name", "type", "status", "budget", "bidding"],
    oldValue: null,
    newValue: { name, type: c.type, subtype, status: c.status, budget: budgetLabel(budget), bidStrategy: c.bidding.type, isDraft: c.isDraft },
    summary: `${p.draft ? "Campaign draft" : `${typeLabel} campaign`} "${name}" created with budget ${budget.explicitlyShared ? `"${budget.name}" (shared)` : budgetLabel(budget)}`,
  });
  ctx.ref(id);

  // 8. Children
  const out: CreatedCampaign = { id, budgetId, adGroupIds: [], adIds: [], keywordIds: [], assetGroupIds: [], assetIds: [], warnings: [] };
  (p.adGroups ?? []).forEach((ag, i) => {
    const r = inPath(`adGroups.${i}`, () => createAdGroupInternal(draft, ctx, c, ag, { inCampaignCreate: true }));
    out.adGroupIds.push(r.id);
    out.adIds.push(...r.adIds);
    out.keywordIds.push(...r.keywordIds);
    out.warnings.push(...r.warnings);
  });
  (p.assetGroups ?? []).forEach((ag, i) => {
    const r = inPath(`assetGroups.${i}`, () => createAssetGroupInternal(draft, ctx, c, { ...ag, exemptPolicyTopics: ag.exemptPolicyTopics ?? p.exemptPolicyTopics }));
    out.assetGroupIds.push(r.id);
    out.warnings.push(...r.warnings);
  });
  (p.assets ?? []).forEach((a, i) =>
    inPath(`assets.${i}`, () => {
      const asset = "assetId" in a ? (draft.google.assets[a.assetId] && draft.google.assets[a.assetId]!.customerId === c.customerId ? draft.google.assets[a.assetId]! : googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset" }, field: "assetId" })) : createAssetInternal(draft, ctx, c.customerId, a.name ?? null, a.data, { exempt: p.exemptPolicyTopics }).asset;
      linkAssetInternal(draft, ctx, asset, "CAMPAIGN", c.id, a.fieldType as never);
      out.assetIds.push(asset.id);
    }),
  );
  if (p.negativeKeywords?.length) addNegativesInternal(draft, ctx, "CAMPAIGN", c.id, p.negativeKeywords, "negativeKeywords");
  const lists: Array<[string, string[] | undefined, string]> = [
    ["negativeKeywordListIds", p.negativeKeywordListIds, "NEGATIVE_KEYWORDS"],
    ["brandExclusionListIds", p.brandExclusionListIds, "BRAND_LIST"],
    ["placementExclusionListIds", p.placementExclusionListIds, "NEGATIVE_PLACEMENTS"],
  ];
  for (const [field, ids, type] of lists)
    (ids ?? []).forEach((sid, i) => {
      const set = draft.google.sharedSets[sid];
      if (!set || set.customerId !== c.customerId || set.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "list" }, field: `${field}.${i}` });
      if (set.type !== type) googleFail("SHARED_SET_TYPE_MISMATCH", { field: `${field}.${i}` });
      inPath(`${field}.${i}`, () => attachSharedSet(draft, ctx, c, set));
    });
  if (!p.draft) customer.onboarding.completed = true;
  if (c.type === "DISPLAY" && c.display?.migrationNotice) out.warnings.push(CAMPAIGN_TYPES.DISPLAY.notice!);
  out.warnings.push(...lsaWarnings);
  if (c.type === "DEMAND_GEN" && c.bidding.targetCpa !== null && budget.amount !== null && budget.amount < c.bidding.targetCpa * BUDGET_GUIDANCE.demandGenDailyBudgetMultipleOfTargetCpa) out.warnings.push(`For best results, set a daily budget of at least ${BUDGET_GUIDANCE.demandGenDailyBudgetMultipleOfTargetCpa} times your target CPA (${budgetLabel({ period: "DAILY", amount: Math.round(c.bidding.targetCpa * BUDGET_GUIDANCE.demandGenDailyBudgetMultipleOfTargetCpa * 100) / 100, totalAmount: null })}).`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Campaign copy (also used for experiment trials)
// ---------------------------------------------------------------------------------------------

export function uniqueCopyName(draft: SimState, customerId: string, base: string): string {
  const names = new Set(campaignsOf(draft, customerId).map((c) => c.name.toLowerCase()));
  const root = base.replace(/ #\d+$/, "");
  for (let i = 2; i < 10_000; i++) {
    const n = `${root} #${i}`;
    if (!names.has(n.toLowerCase())) return n;
  }
  return `${root} (copy)`;
}

/** Deep copy a campaign and all non-removed children with new ids (ads are re-reviewed). Stats are not copied. */
export function deepCopyCampaign(draft: SimState, ctx: Ctx, src: GoogleCampaign, opts: { name: string; status: "ENABLED" | "PAUSED"; experiment?: GoogleCampaign["experiment"]; startDate?: string; endDate?: string | null; trial?: boolean }): GoogleCampaign {
  const g = draft.google;
  const srcBudget = getBudget(draft, src.budgetId);
  let budgetId = src.budgetId;
  if (!srcBudget.explicitlyShared) budgetId = newBudget(draft, ctx, { customerId: src.customerId, name: opts.name, period: srcBudget.period, amount: srcBudget.amount, totalAmount: srcBudget.totalAmount, shared: false }).id;
  const id = googleId(ctx, "campaign");
  const c: GoogleCampaign = { ...structuredClone(src), id, name: opts.name, status: opts.status, isDraft: false, budgetId, experiment: opts.experiment ?? null, createdAt: ctx.now, updatedAt: ctx.now, serving: defaultCampaignServing(), startDate: opts.startDate ?? (src.startDate < today(ctx, draft, src.customerId) ? today(ctx, draft, src.customerId) : src.startDate), endDate: opts.endDate !== undefined ? opts.endDate : src.endDate };
  g.campaigns[id] = c;
  if (BID_STRATEGIES[c.bidding.type].automated) triggerLearning(c, "LEARNING_NEW", ctx.now);
  for (const cc of Object.values(g.campaignCriteria)) if (cc.campaignId === src.id && cc.status !== "REMOVED") {
    const nid = googleId(ctx, "campaignCriterion");
    g.campaignCriteria[nid] = { ...structuredClone(cc), id: nid, campaignId: id, createdAt: ctx.now };
  }
  for (const l of assetLinksOf(draft, "CAMPAIGN", src.id)) newAssetLink(draft, ctx, g.assets[l.assetId]!, "CAMPAIGN", id, l.fieldType, l.status);
  for (const ag of adGroupsOf(draft, src.id)) {
    const nid = googleId(ctx, "adGroup");
    const ng: GoogleAdGroup = { ...structuredClone(ag), id: nid, campaignId: id, createdAt: ctx.now, updatedAt: ctx.now, serving: { lastServedAt: null } };
    g.adGroups[nid] = ng;
    for (const k of Object.values(g.adGroupCriteria)) if (k.adGroupId === ag.id && k.status !== "REMOVED") {
      const kid = googleId(ctx, "criterion");
      g.adGroupCriteria[kid] = { ...structuredClone(k), id: kid, campaignId: id, adGroupId: nid, quality: null, servingStatus: null, lastImpressionAt: null, createdAt: ctx.now, updatedAt: ctx.now };
    }
    for (const l of assetLinksOf(draft, "AD_GROUP", ag.id)) newAssetLink(draft, ctx, g.assets[l.assetId]!, "AD_GROUP", nid, l.fieldType, l.status);
    copyListingTree(draft, ctx, "AD_GROUP", ag.id, nid, id);
    adsOf(draft, ag.id).forEach((ad) => {
      if (ad.type === "EXPANDED_TEXT_AD") return;
      createAdInternal(draft, ctx, ng, c, adToInput(ad), { status: ad.status === "PAUSED" ? "PAUSED" : "ENABLED", exempt: ad.policy.review?.findings.filter((f) => f.policyId.startsWith("google.editorial")).map((f) => f.topic) });
    });
  }
  for (const ag of assetGroupsOf(draft, src.id)) {
    const nid = googleId(ctx, "assetGroup");
    g.assetGroups[nid] = { ...structuredClone(ag), id: nid, campaignId: id, createdAt: ctx.now, updatedAt: ctx.now };
    for (const l of assetLinksOf(draft, "ASSET_GROUP", ag.id)) newAssetLink(draft, ctx, g.assets[l.assetId]!, "ASSET_GROUP", nid, l.fieldType, l.status);
    for (const s of signalsOf(draft, ag.id)) {
      const sid = googleId(ctx, "assetGroupSignal");
      g.assetGroupSignals[sid] = { ...structuredClone(s), id: sid, campaignId: id, assetGroupId: nid, createdAt: ctx.now };
    }
    copyListingTree(draft, ctx, "ASSET_GROUP", ag.id, nid, id);
  }
  return c;
}

function copyListingTree(draft: SimState, ctx: Ctx, kind: GoogleListingGroup["ownerKind"], fromOwner: string, toOwner: string, campaignId: string) {
  const nodes = listingGroupsOf(draft, kind, fromOwner);
  const map = new Map<string, string>();
  for (const n of nodes) map.set(n.id, googleId(ctx, "listingGroup"));
  for (const n of nodes) draft.google.listingGroups[map.get(n.id)!] = { ...structuredClone(n), id: map.get(n.id)!, ownerId: toOwner, campaignId, parentId: n.parentId ? (map.get(n.parentId) ?? null) : null };
}

// ---------------------------------------------------------------------------------------------
// Update helpers
// ---------------------------------------------------------------------------------------------

const UPDATE_FIELDS = ["name", "startDate", "endDate", "networkSettings", "geoTargetTypeSetting", "trackingTemplate", "finalUrlSuffix", "customParameters", "frequencyCaps", "inventoryType", "adRotation", "conversionGoals", "search", "performanceMax", "demandGen", "shopping", "video", "display", "app"] as const;

function describeUpdate(before: GoogleCampaign, after: GoogleCampaign, fields: string[]): string {
  const parts: string[] = [];
  for (const f of fields) {
    if (f === "name") parts.push(`Name changed from "${before.name}" to "${after.name}"`);
    else if (f === "endDate") parts.push(`End date changed from ${before.endDate ?? "None"} to ${after.endDate ?? "None"}`);
    else if (f === "startDate") parts.push(`Start date changed from ${before.startDate} to ${after.startDate}`);
    else if (f === "networkSettings") {
      const n = after.networkSettings;
      parts.push(`Networks changed: Search partners ${n.targetSearchNetwork ? "on" : "off"}, Display Network ${n.targetContentNetwork ? "on" : "off"}`);
    } else if (f === "geoTargetTypeSetting") parts.push(`Location options changed to ${after.geoTargetTypeSetting.positiveGeoTargetType === "PRESENCE" ? "Presence" : "Presence or interest"}`);
    else if (f === "search" && JSON.stringify(before.search?.aiMax) !== JSON.stringify(after.search?.aiMax)) parts.push(`AI Max ${after.search?.aiMax.enabled ? "on" : "off"} (text customization ${after.search?.aiMax.textCustomization ? "on" : "off"}, Final URL expansion ${after.search?.aiMax.finalUrlExpansion ? "on" : "off"})`);
    else if (f === "conversionGoals") parts.push(`Conversion goals changed to ${after.conversionGoals.useAccountDefault ? "account-default goals" : after.conversionGoals.customGoalId ? "a custom goal" : "campaign-specific goals"}`);
    else parts.push(`${f.replace(/([A-Z])/g, " $1").toLowerCase()} changed`);
  }
  return parts.join("; ");
}

/** Apply a settings update to one campaign (used by campaign.update, experiments and sync). */
export function updateCampaignInternal(draft: SimState, ctx: Ctx, c: GoogleCampaign, p: CampaignSettingsInput): string[] {
  const before = structuredClone(c);
  const t0 = today(ctx, draft, c.customerId);
  if (p.name !== undefined) {
    const name = checkName(p.name, FIELD_LIMITS.campaignName);
    if (campaignsOf(draft, c.customerId).some((o) => o.id !== c.id && o.name.toLowerCase() === name.toLowerCase())) googleFail("CAMPAIGN_DUPLICATE_NAME", { field: "name" });
    c.name = name;
  }
  const budget = getBudget(draft, c.budgetId);
  if (p.startDate !== undefined && p.startDate !== c.startDate) {
    checkDate(p.startDate, "startDate");
    if (!c.isDraft && c.startDate <= t0) googleFail("START_DATE_IMMUTABLE", { field: "startDate" });
    if (p.startDate < t0) googleFail("DATE_IN_PAST", { field: "startDate" });
    c.startDate = p.startDate;
  }
  if (p.endDate !== undefined) {
    if (p.endDate !== null) {
      checkDate(p.endDate, "endDate");
      if (p.endDate < t0 && p.endDate !== c.endDate) googleFail("DATE_IN_PAST", { field: "endDate", message: "End date can't be in the past" });
    } else if (budget.period === "CUSTOM_PERIOD") googleFail("TOTAL_BUDGET_NEEDS_END_DATE", { field: "endDate" });
    c.endDate = p.endDate;
  }
  if (c.endDate && c.endDate < c.startDate) googleFail("END_BEFORE_START", { field: "endDate" });
  if (budget.period === "CUSTOM_PERIOD" && c.endDate) {
    const days = flightDays(c.startDate, c.endDate);
    if (days < TOTAL_BUDGET.minRecommendedDays || days > TOTAL_BUDGET.maxDays) googleFail("TOTAL_BUDGET_DURATION", { field: "endDate", params: { min: TOTAL_BUDGET.minRecommendedDays, max: TOTAL_BUDGET.maxDays } });
  }
  applySettings(draft, ctx, c, p, false);
  c.updatedAt = ctx.now;
  const changed = UPDATE_FIELDS.filter((f) => JSON.stringify(before[f]) !== JSON.stringify(c[f]));
  if (changed.includes("conversionGoals")) triggerLearning(c, "LEARNING_CONVERSION_TYPE_CHANGE", ctx.now, { smartOnly: true });
  if (changed.length)
    logChange(draft, ctx, {
      customerId: c.customerId,
      resourceType: "CAMPAIGN",
      resourceId: c.id,
      operation: "UPDATE",
      campaignId: c.id,
      adGroupId: null,
      changedFields: [...changed],
      oldValue: Object.fromEntries(changed.map((f) => [f, before[f]])),
      newValue: Object.fromEntries(changed.map((f) => [f, c[f]])),
      summary: describeUpdate(before, c, [...changed]),
    });
  return [...changed];
}

/** Last time the campaign was paused (from change history). */
function pausedSince(draft: SimState, c: GoogleCampaign): string | null {
  for (let i = draft.google.changeHistory.length - 1; i >= 0; i--) {
    const e = draft.google.changeHistory[i]!;
    if (e.resourceId === c.id && e.resourceType === "CAMPAIGN" && e.changedFields.includes("status") && (e.newValue as { status?: string } | null)?.status === "PAUSED") return e.at;
  }
  return c.createdAt;
}

const statusLabel = (s: string) => (s === "ENABLED" ? "Enabled" : s === "PAUSED" ? "Paused" : "Removed");

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

export const campaignCommands = [
  defineCommand({
    type: "google.campaign.create",
    description:
      "Create (publish) a Google Ads campaign of any type in one atomic step, like the 'Publish campaign' button: objective, type/subtype, name, budget (average daily, campaign total budget or shared), bidding, dates, networks, locations (default United States) & location options, languages (default English), ad schedule, devices, audiences, AI Max / PMax / Demand Gen / Shopping / Video / App settings, and nested ad groups (keywords, ads...), Performance Max asset groups, campaign assets and negative keywords. Any error rejects everything, with the child path in `field` (e.g. adGroups.0.ads.0.headlines.2.text). draft=true saves a campaign draft instead. Returns {id, budgetId, adGroupIds, adIds, keywordIds, assetGroupIds, assetIds, warnings}.",
    schema: zCampaignCreate,
    handler(draft, p, ctx) {
      if ((RETIRED_CAMPAIGN_TYPE_IDS as readonly string[]).includes(p.type)) {
        const r = RETIRED_CAMPAIGN_TYPES[p.type as RetiredCampaignType];
        if (p.type === "SMART") googleFail("SMART_CAMPAIGN_CREATION_FAILED", { field: "type", message: r.message });
        googleFail("CAMPAIGN_TYPE_NOT_CREATABLE", { field: "type", params: { type: r.label }, message: r.message });
      }
      const input = { ...p, type: p.type as GoogleCampaignType };
      if (input.localServices?.weeklyBudget !== undefined) {
        if (input.type !== "LOCAL_SERVICES") googleFail("VALUE_MUST_BE_UNSET", { field: "localServices", message: `These settings aren't available for ${CAMPAIGN_TYPE_LABEL[input.type]} campaigns` });
        if (input.budget?.amount !== undefined || input.budget?.budgetId !== undefined || input.budget?.totalAmount !== undefined) googleFail("INVALID_VALUE", { field: "localServices.weeklyBudget", message: "Enter a weekly budget or an average daily budget, not both" });
        input.budget = { amount: Math.round((input.localServices.weeklyBudget / 7) * 100) / 100 };
      }
      return createCampaignInternal(draft, ctx, input);
    },
  }),
  defineCommand({
    type: "google.campaign.publishDraft",
    description: "Publish a campaign draft. Needs a budget, a payment method and (Performance Max) at least one asset group. Optionally set the daily budget now.",
    schema: z.object({ campaignId: zId, budgetAmount: z.number().optional(), status: zStatusEP.optional() }),
    handler(draft, p, ctx) {
      const c = editableCampaign(draft, ctx, p.campaignId);
      if (!c.isDraft) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "campaignId", params: { entity: "campaign" }, message: "This campaign has already been published" });
      const customer = draft.google.customers[c.customerId]!;
      const b = getBudget(draft, c.budgetId);
      if (p.budgetAmount !== undefined) {
        if (b.period !== "DAILY") googleFail("TOTAL_BUDGET_TYPE_IMMUTABLE", { field: "budgetAmount" });
        b.amount = checkBudgetAmount(p.budgetAmount, "budgetAmount");
      }
      if (b.period === "DAILY" ? b.amount === null : b.totalAmount === null) googleFail("REQUIRED", { field: "budgetAmount", message: "Enter a budget" });
      if (!customer.billing.paymentMethod) googleFail("BILLING_NO_PAYMENT_METHOD");
      if (c.type === "PERFORMANCE_MAX" && assetGroupsOf(draft, c.id).length === 0) googleFail("REQUIRED_NONEMPTY_LIST", { field: "campaignId", params: { thing: "asset group" } });
      if (c.startDate < today(ctx, draft, c.customerId)) c.startDate = today(ctx, draft, c.customerId);
      c.isDraft = false;
      if (p.status) c.status = p.status;
      c.updatedAt = ctx.now;
      customer.onboarding.completed = true;
      if (BID_STRATEGIES[c.bidding.type].automated) triggerLearning(c, "LEARNING_NEW", ctx.now);
      logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: c.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, changedFields: ["isDraft"], oldValue: { isDraft: true }, newValue: { isDraft: false }, summary: `Campaign draft "${c.name}" published` });
      ctx.ref(c.id);
      return { id: c.id };
    },
  }),
  defineCommand({
    type: "google.campaign.update",
    description:
      "Edit campaign settings: name, start date (only before the campaign starts), end date, networks (Search partners / Display Network), location options, tracking template, final URL suffix, custom parameters, frequency caps, inventory type, ad rotation, conversion goals (triggers learning for Smart Bidding), and type settings (AI Max, DSA, Performance Max controls, Demand Gen, Shopping priority, Video, App). Campaign type/subtype can't change. Trial campaigns of running experiments are edited via google.experiment.updateTrial.",
    schema: zCampaignSettings.extend({ campaignId: zId, type: z.string().optional(), subtype: z.string().optional() }),
    handler(draft, p, ctx) {
      const c = editableCampaign(draft, ctx, p.campaignId);
      if ((p.type !== undefined && p.type !== c.type) || (p.subtype !== undefined && p.subtype !== c.subtype)) googleFail("CAMPAIGN_TYPE_IMMUTABLE", { field: p.type !== undefined && p.type !== c.type ? "type" : "subtype" });
      const { campaignId: _id, type: _t, subtype: _s, ...settings } = p;
      void _id;
      void _t;
      void _s;
      const changed = updateCampaignInternal(draft, ctx, c, settings);
      // Experiment sync: base-campaign changes are copied to the trial (if sync is on).
      if (c.experiment?.role === "BASE") {
        const ex = draft.google.experiments[c.experiment.experimentId];
        const trial = ex?.trialCampaignId ? draft.google.campaigns[ex.trialCampaignId] : undefined;
        if (ex && trial && ex.syncEnabled && ["SETUP", "SCHEDULED", "ENABLED"].includes(ex.status)) {
          const { name: _n, ...rest } = settings;
          void _n;
          inPath("sync", () => updateCampaignInternal(draft, ctx, trial, rest));
        }
      }
      ctx.ref(c.id);
      return { id: c.id, changedFields: changed };
    },
  }),
  defineCommand({
    type: "google.campaign.setStatus",
    description: "Enable or pause campaigns (bulk). Re-enabling a campaign paused for more than 7 days restarts the bid strategy learning period. Drafts must be published first.",
    schema: z.object({ ids: zIds, status: zStatusEP }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const c = inPath(`ids.${i}`, () => editableCampaign(draft, ctx, id));
        if (c.status === p.status) return;
        if (p.status === "ENABLED" && c.isDraft) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: `ids.${i}`, params: { entity: "campaign" }, message: "Publish this campaign draft to enable it" });
        const old = c.status;
        if (p.status === "ENABLED") {
          const since = pausedSince(draft, c);
          if (since && daysBetween(accountDate(draft, c.customerId, since), today(ctx, draft, c.customerId)) > 7) triggerLearning(c, "LEARNING_NEW", ctx.now);
        }
        c.status = p.status;
        c.updatedAt = ctx.now;
        out.push(id);
        logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: id, operation: "UPDATE", campaignId: id, adGroupId: null, changedFields: ["status"], oldValue: { status: old }, newValue: { status: p.status }, summary: `Campaign "${c.name}" status changed from ${statusLabel(old)} to ${statusLabel(p.status)}` });
        ctx.ref(id);
      });
      return { ids: out };
    },
  }),
  defineCommand({
    type: "google.campaign.remove",
    description: "Remove campaigns (bulk). This can't be undone: removed campaigns stay visible under 'All' but can't be enabled or edited.",
    schema: z.object({ ids: zIds }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const c = draft.google.campaigns[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "campaign" }, field: `ids.${i}` });
        inPath(`ids.${i}`, () => customerFor(draft, ctx, c.customerId));
        if (c.status === "REMOVED") return;
        if (c.experiment?.role === "TRIAL") {
          const ex = draft.google.experiments[c.experiment.experimentId];
          if (ex && ["ENABLED", "SCHEDULED"].includes(ex.status)) googleFail("EXPERIMENT_CAMPAIGN_LOCKED", { field: `ids.${i}` });
        }
        const old = c.status;
        c.status = "REMOVED";
        c.updatedAt = ctx.now;
        const b = draft.google.budgets[c.budgetId];
        if (b && !b.explicitlyShared) b.status = "REMOVED";
        out.push(id);
        logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: id, operation: "REMOVE", campaignId: id, adGroupId: null, changedFields: ["status"], oldValue: { status: old }, newValue: { status: "REMOVED" }, summary: `Campaign "${c.name}" removed` });
        ctx.ref(id);
      });
      return { ids: out };
    },
  }),
  defineCommand({
    type: "google.campaign.copy",
    description: "Copy a campaign with all its ad groups, keywords, ads, assets, asset groups, targeting and settings ('Copy' + 'Paste'). New ids; stats aren't copied; ads go through review again. The copy is paused by default and named '<name> #2'. Returns {id}.",
    schema: z.object({ campaignId: zId, name: z.string().optional(), status: zStatusEP.default("PAUSED") }),
    handler(draft, p, ctx) {
      const src = editableCampaign(draft, ctx, p.campaignId, { allowTrial: true });
      const existing = campaignsOf(draft, src.customerId);
      if (existing.length >= ACCOUNT_LIMITS.campaignsPerAccount) googleFail("ACCOUNT_LIMIT", { params: { max: ACCOUNT_LIMITS.campaignsPerAccount.toLocaleString("en-US"), thing: "active and paused campaigns" } });
      if (src.type === "PERFORMANCE_MAX" && existing.filter((c) => c.type === "PERFORMANCE_MAX").length >= ACCOUNT_LIMITS.performanceMaxCampaignsPerAccount) googleFail("PMAX_LIMIT");
      const name = p.name ? checkName(p.name, FIELD_LIMITS.campaignName) : uniqueCopyName(draft, src.customerId, src.name);
      if (existing.some((c) => c.name.toLowerCase() === name.toLowerCase())) googleFail("CAMPAIGN_DUPLICATE_NAME", { field: "name" });
      const b = getBudget(draft, src.budgetId);
      let endDate = src.endDate;
      if (b.period === "CUSTOM_PERIOD" && src.endDate && src.startDate < today(ctx, draft, src.customerId)) endDate = addDays(today(ctx, draft, src.customerId), Math.max(TOTAL_BUDGET.minRecommendedDays, flightDays(src.startDate, src.endDate)) - 1);
      if (endDate && endDate < today(ctx, draft, src.customerId)) endDate = null;
      if (b.period === "CUSTOM_PERIOD" && !endDate) endDate = addDays(today(ctx, draft, src.customerId), TOTAL_BUDGET.minRecommendedDays - 1);
      const c = deepCopyCampaign(draft, ctx, src, { name, status: p.status, endDate });
      logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: c.id, operation: "CREATE", campaignId: c.id, adGroupId: null, changedFields: ["name", "status"], oldValue: null, newValue: { name, status: c.status, copiedFrom: src.id }, summary: `Campaign "${name}" created as a copy of "${src.name}"` });
      ctx.ref(c.id);
      return { id: c.id, adGroupIds: adGroupsOf(draft, c.id).map((g) => g.id), assetGroupIds: assetGroupsOf(draft, c.id).map((a) => a.id) };
    },
  }),
  defineCommand({
    type: "google.campaign.setTargeting",
    description:
      "Replace campaign-level targeting (replace-set semantics per key you pass): locations [{geoTargetConstantId}|{proximity:{lat,lng,radius,radiusUnits}}] with optional bid adjustments, excludedLocations, languages (ids, [] = all), deviceModifiers (ratio; 0 = exclude), adSchedule (≤6 periods/day, 15-minute steps, not for App), audiences (segments, excluded, Observation/Targeting), demographics, content (placements/topics; Display, Video, Demand Gen, PMax exclusions).",
    schema: z.object({
      campaignId: zId,
      locations: z.array(zLocation).optional(),
      excludedLocations: z.array(zLocation).optional(),
      languages: z.array(z.number().int()).optional(),
      deviceModifiers: zDeviceModifiers.optional(),
      adSchedule: z.array(zSchedule).optional(),
      audiences: zAudiences.optional(),
      demographics: zDemographics.optional(),
      content: zContent.optional(),
    }),
    handler(draft, p, ctx) {
      const c = editableCampaign(draft, ctx, p.campaignId);
      const { campaignId: _c, ...t } = p;
      void _c;
      const summaries = applyCampaignTargeting(draft, ctx, c, Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) as CampaignTargetingInput);
      c.updatedAt = ctx.now;
      if (summaries.length) logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN_CRITERION", resourceId: c.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, changedFields: Object.keys(t).filter((k) => (t as Record<string, unknown>)[k] !== undefined), oldValue: null, newValue: null, summary: summaries.join("; ") });
      ctx.ref(c.id);
      return { id: c.id, changes: summaries };
    },
  }),
  defineCommand({
    type: "google.label.create",
    description: "Create a label (Tools > Shared library > Labels) to organize campaigns, ad groups, ads and keywords. Name ≤80 characters; background color as hex.",
    schema: z.object({ customerId: zId, name: z.string(), backgroundColor: z.string().default("#CF6A0C"), description: z.string().max(200).default("") }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, FIELD_LIMITS.labelName);
      if (Object.values(draft.google.labels).some((l) => l.customerId === p.customerId && l.status !== "REMOVED" && l.name.toLowerCase() === name.toLowerCase())) googleFail("LABEL_DUPLICATE_NAME", { field: "name" });
      if (!/^#[0-9A-Fa-f]{6}$/.test(p.backgroundColor)) googleFail("INVALID_VALUE", { field: "backgroundColor", message: "Enter a hex color like #CF6A0C" });
      const id = googleId(ctx, "label");
      const label: GoogleLabel = { id, customerId: p.customerId, name, description: p.description, backgroundColor: p.backgroundColor.toUpperCase(), status: "ENABLED" };
      draft.google.labels[id] = label;
      logChange(draft, ctx, { customerId: p.customerId, resourceType: "LABEL", resourceId: id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name"], oldValue: null, newValue: { name }, summary: `Label "${name}" created` });
      ctx.ref(id);
      return { id };
    },
  }),
  defineCommand({
    type: "google.label.update",
    description: "Rename a label or change its color/description.",
    schema: z.object({ labelId: zId, name: z.string().optional(), backgroundColor: z.string().optional(), description: z.string().max(200).optional() }),
    handler(draft, p, ctx) {
      const l = draft.google.labels[p.labelId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "label" }, field: "labelId" });
      customerFor(draft, ctx, l.customerId);
      if (l.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "label" }, field: "labelId" });
      const before = { ...l };
      if (p.name !== undefined) {
        const name = checkName(p.name, FIELD_LIMITS.labelName);
        if (Object.values(draft.google.labels).some((o) => o.id !== l.id && o.customerId === l.customerId && o.status !== "REMOVED" && o.name.toLowerCase() === name.toLowerCase())) googleFail("LABEL_DUPLICATE_NAME", { field: "name" });
        l.name = name;
      }
      if (p.backgroundColor !== undefined) {
        if (!/^#[0-9A-Fa-f]{6}$/.test(p.backgroundColor)) googleFail("INVALID_VALUE", { field: "backgroundColor", message: "Enter a hex color like #CF6A0C" });
        l.backgroundColor = p.backgroundColor.toUpperCase();
      }
      if (p.description !== undefined) l.description = p.description;
      logChange(draft, ctx, { customerId: l.customerId, resourceType: "LABEL", resourceId: l.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["name", "backgroundColor", "description"], oldValue: before as unknown as Record<string, unknown>, newValue: { ...l }, summary: before.name !== l.name ? `Label renamed from "${before.name}" to "${l.name}"` : `Label "${l.name}" edited` });
      ctx.ref(l.id);
      return { id: l.id };
    },
  }),
  defineCommand({
    type: "google.label.remove",
    description: "Remove a label; it's taken off every campaign, ad group, ad and keyword.",
    schema: z.object({ labelId: zId }),
    handler(draft, p, ctx) {
      const l = draft.google.labels[p.labelId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "label" }, field: "labelId" });
      customerFor(draft, ctx, l.customerId);
      l.status = "REMOVED";
      const strip = (o: { labelIds: string[] }) => {
        if (o.labelIds.includes(l.id)) o.labelIds = o.labelIds.filter((x) => x !== l.id);
      };
      Object.values(draft.google.campaigns).forEach(strip);
      Object.values(draft.google.adGroups).forEach(strip);
      Object.values(draft.google.ads).forEach(strip);
      Object.values(draft.google.adGroupCriteria).forEach(strip);
      logChange(draft, ctx, { customerId: l.customerId, resourceType: "LABEL", resourceId: l.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `Label "${l.name}" removed` });
      ctx.ref(l.id);
      return { id: l.id };
    },
  }),
  defineCommand({
    type: "google.label.apply",
    description: "Apply a label to (or with remove=true, take it off) campaigns, ad groups, ads or keywords in bulk. Up to 50 labels per item.",
    schema: z.object({ entity: z.enum(["campaign", "adGroup", "ad", "keyword"]), ids: zIds, labelId: zId, remove: z.boolean().default(false) }),
    handler(draft, p, ctx) {
      const l = draft.google.labels[p.labelId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "label" }, field: "labelId" });
      customerFor(draft, ctx, l.customerId);
      if (l.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "label" }, field: "labelId" });
      const table = { campaign: draft.google.campaigns, adGroup: draft.google.adGroups, ad: draft.google.ads, keyword: draft.google.adGroupCriteria }[p.entity] as Record<string, { labelIds: string[]; customerId: string; status: string }>;
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const o = table[id];
        if (!o || o.customerId !== l.customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: p.entity === "adGroup" ? "ad group" : p.entity }, field: `ids.${i}` });
        if (p.remove) {
          if (!o.labelIds.includes(l.id)) return;
          o.labelIds = o.labelIds.filter((x) => x !== l.id);
        } else {
          if (o.labelIds.includes(l.id)) return;
          if (o.labelIds.length >= ACCOUNT_LIMITS.labelsPerEntity) googleFail("TOO_MANY", { field: `ids.${i}`, params: { max: ACCOUNT_LIMITS.labelsPerEntity, thing: "labels" } });
          o.labelIds.push(l.id);
        }
        out.push(id);
      });
      if (out.length) logChange(draft, ctx, { customerId: l.customerId, resourceType: "LABEL", resourceId: l.id, operation: "UPDATE", campaignId: p.entity === "campaign" && out.length === 1 ? out[0]! : null, adGroupId: null, changedFields: ["labelIds"], oldValue: null, newValue: { entity: p.entity, ids: out.slice(0, 50), removed: p.remove }, summary: `Label "${l.name}" ${p.remove ? "removed from" : "applied to"} ${out.length} ${p.entity === "adGroup" ? "ad group" : p.entity}${out.length === 1 ? "" : "s"}` });
      return { ids: out };
    },
  }),
];

export { campaignFlight };
