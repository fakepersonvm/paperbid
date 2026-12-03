// OWNER: google-commands. Recommendations page actions: apply (with optional edits), dismiss (one, several or "Dismiss
// all" of a type) and auto-apply opt-in. Applying runs the same mutations as the matching commands and records them in
// change history with client type GOOGLE_ADS_RECOMMENDATIONS. Delivery generates recommendations and their uplift.
// Sources: SOURCES.recommendationTypesApi, SOURCES.optimizationScore. Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { adsOf, getAdGroup, getBudget, googleFail } from "../model.ts";
import type { GoogleRecommendation, GoogleRecommendationType } from "../types.ts";
import { RECOMMENDATION_TYPES } from "../spec/recommendations.ts";
import { createAdInternal, updateAdInternal } from "./ads.ts";
import { createAssetInternal, linkAssetInternal } from "./assets.ts";
import { budgetLabel, setCampaignBidding } from "./budgets.ts";
import { addKeywordsInternal, addNegativesInternal } from "./keywords.ts";
import { updateCampaignInternal } from "./campaigns.ts";
import { brandWebsite, checkBudgetAmount, customerFor, editableAdGroup, editableCampaign, inPath, logChange, withClientType, zId } from "./shared.ts";
import { recomputeRsaStrength } from "./ads.ts";

const REC_TYPES = Object.keys(RECOMMENDATION_TYPES) as [GoogleRecommendationType, ...GoogleRecommendationType[]];

const zOverrides = z
  .object({
    amount: z.number().optional().describe("Budget recommendations: the daily budget to set instead of the recommended one"),
    targetCpa: z.number().nullable().optional(),
    targetRoas: z.number().nullable().optional(),
    keywords: z.array(z.object({ text: z.string(), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]), cpcBid: z.number().nullable().optional() })).optional().describe("Edit the suggested keywords before applying"),
    headlines: z.array(z.string()).optional(),
    descriptions: z.array(z.string()).optional(),
    finalUrl: z.string().optional(),
  })
  .optional();
type Overrides = z.infer<typeof zOverrides>;

function getRec(draft: SimState, ctx: Ctx, id: string, field: string): GoogleRecommendation {
  const r = draft.google.recommendations[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "recommendation" }, field });
  customerFor(draft, ctx, r.customerId);
  if (r.status !== "ACTIVE") googleFail("RECOMMENDATION_NOT_ACTIVE", { field });
  return r;
}

function cannotAutoApply(field: string): never {
  return googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field, params: { entity: "recommendation" }, message: "This recommendation can't be applied automatically. View it to make the changes yourself." });
}

/** Perform the mutation behind a recommendation. */
export function applyRecommendationInternal(draft: SimState, ctx: Ctx, r: GoogleRecommendation, o: Overrides, field: string): Record<string, unknown> {
  const p = r.payload;
  const campaign = r.campaignId ? inPath(field, () => editableCampaign(draft, ctx, r.campaignId!)) : null;
  switch (p.kind) {
    case "BUDGET": {
      const b = getBudget(draft, p.budgetId);
      if (b.period !== "DAILY") cannotAutoApply(field);
      const before = budgetLabel(b);
      b.amount = checkBudgetAmount(o?.amount ?? p.recommendedAmount, `${field}.overrides.amount`);
      logChange(draft, ctx, { customerId: b.customerId, resourceType: "CAMPAIGN_BUDGET", resourceId: b.id, operation: "UPDATE", campaignId: r.campaignId, adGroupId: null, changedFields: ["amount"], oldValue: { amount: p.currentAmount }, newValue: { amount: b.amount }, summary: `Budget changed from ${before} to ${budgetLabel(b)}` });
      return { budgetId: b.id, amount: b.amount };
    }
    case "MOVE_BUDGET": {
      const from = getBudget(draft, p.fromBudgetId);
      const to = getBudget(draft, p.toBudgetId);
      if (from.period !== "DAILY" || to.period !== "DAILY" || from.amount === null || to.amount === null) cannotAutoApply(field);
      const amt = Math.min(p.amount, Math.max(0, from.amount - 0.01));
      const f0 = budgetLabel(from);
      const t0 = budgetLabel(to);
      from.amount = Math.round((from.amount - amt) * 100) / 100;
      to.amount = Math.round((to.amount + amt) * 100) / 100;
      logChange(draft, ctx, { customerId: from.customerId, resourceType: "CAMPAIGN_BUDGET", resourceId: from.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["amount"], oldValue: null, newValue: { amount: from.amount }, summary: `Budget changed from ${f0} to ${budgetLabel(from)}` });
      logChange(draft, ctx, { customerId: to.customerId, resourceType: "CAMPAIGN_BUDGET", resourceId: to.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["amount"], oldValue: null, newValue: { amount: to.amount }, summary: `Budget changed from ${t0} to ${budgetLabel(to)}` });
      return { moved: amt };
    }
    case "KEYWORDS": {
      if (!r.adGroupId) cannotAutoApply(field);
      const { adGroup, campaign: c } = editableAdGroup(draft, ctx, r.adGroupId!, field);
      const items = (o?.keywords ?? p.keywords).map((k) => ({ text: k.text, matchType: k.matchType, cpcBid: k.cpcBid ?? null }));
      const res = addKeywordsInternal(draft, ctx, adGroup, c, items, { partialFailure: true, source: "RECOMMENDATION", base: `${field}.keywords` });
      return { keywordIds: res.ids, errors: res.errors };
    }
    case "MATCH_TYPE": {
      const out: string[] = [];
      for (const id of p.criterionIds) {
        const k = draft.google.adGroupCriteria[id];
        if (!k || k.status === "REMOVED" || k.target.kind !== "KEYWORD") continue;
        const { adGroup, campaign: c } = editableAdGroup(draft, ctx, k.adGroupId, field);
        const res = addKeywordsInternal(draft, ctx, adGroup, c, [{ text: k.target.text, matchType: p.to, cpcBid: k.cpcBid, finalUrls: k.finalUrls }], { partialFailure: true, source: "RECOMMENDATION" });
        out.push(...res.ids);
        if (r.type === "KEYWORD_MATCH_TYPE" && res.ids.length) {
          k.status = "REMOVED";
          k.updatedAt = ctx.now;
          logChange(draft, ctx, { customerId: k.customerId, resourceType: "AD_GROUP_CRITERION", resourceId: k.id, operation: "REMOVE", campaignId: k.campaignId, adGroupId: k.adGroupId, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `Keyword replaced by its ${p.to.toLowerCase()} match version` });
        }
      }
      return { keywordIds: out };
    }
    case "NEGATIVE_KEYWORDS": {
      if (!campaign) cannotAutoApply(field);
      const res = addNegativesInternal(draft, ctx, r.adGroupId ? "AD_GROUP" : "CAMPAIGN", r.adGroupId ?? campaign!.id, p.keywords, `${field}.keywords`);
      return { negativeKeywordIds: res.ids };
    }
    case "REMOVE_CRITERIA": {
      const out: string[] = [];
      for (const id of p.criterionIds) {
        const k = draft.google.adGroupCriteria[id];
        const cc = draft.google.campaignCriteria[id];
        if (k && k.status !== "REMOVED") {
          editableAdGroup(draft, ctx, k.adGroupId, field);
          k.status = "REMOVED";
          k.updatedAt = ctx.now;
          out.push(id);
          logChange(draft, ctx, { customerId: k.customerId, resourceType: "AD_GROUP_CRITERION", resourceId: id, operation: "REMOVE", campaignId: k.campaignId, adGroupId: k.adGroupId, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `${k.negative ? "Negative keyword" : "Keyword"} removed` });
          recomputeRsaStrength(draft, k.adGroupId);
        } else if (cc) {
          delete draft.google.campaignCriteria[id];
          out.push(id);
          logChange(draft, ctx, { customerId: cc.customerId, resourceType: "CAMPAIGN_CRITERION", resourceId: id, operation: "REMOVE", campaignId: cc.campaignId, adGroupId: null, changedFields: ["criterion"], oldValue: { target: cc.target }, newValue: null, summary: "Campaign negative keyword removed" });
        }
      }
      return { removed: out };
    }
    case "BID_STRATEGY": {
      if (!campaign) cannotAutoApply(field);
      return setCampaignBidding(draft, ctx, campaign!, { type: p.to, targetCpa: o?.targetCpa !== undefined ? o.targetCpa : p.targetCpa, targetRoas: o?.targetRoas !== undefined ? o.targetRoas : p.targetRoas });
    }
    case "TARGET": {
      if (!campaign) cannotAutoApply(field);
      const b = campaign!.bidding;
      const v = p.field === "targetCpa" ? (o?.targetCpa ?? p.recommended) : (o?.targetRoas ?? p.recommended);
      if (b.portfolioId) {
        const s = draft.google.biddingStrategies[b.portfolioId]!;
        const before = s.settings[p.field];
        s.settings[p.field] = v;
        for (const c of Object.values(draft.google.campaigns)) if (c.bidding.portfolioId === s.id) c.bidding[p.field] = v;
        logChange(draft, ctx, { customerId: s.customerId, resourceType: "BIDDING_STRATEGY", resourceId: s.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: [p.field], oldValue: { [p.field]: before }, newValue: { [p.field]: v }, summary: `Bid strategy "${s.name}" ${p.field === "targetCpa" ? "target CPA" : "target ROAS"} changed` });
        return { strategyId: s.id };
      }
      const type = p.field === "targetCpa" ? (b.type === "TARGET_CPA" ? "TARGET_CPA" : "MAXIMIZE_CONVERSIONS") : b.type === "TARGET_ROAS" ? "TARGET_ROAS" : "MAXIMIZE_CONVERSION_VALUE";
      return setCampaignBidding(draft, ctx, campaign!, { type, targetCpa: p.field === "targetCpa" ? v : b.targetCpa, targetRoas: p.field === "targetRoas" ? v : b.targetRoas, maxCpcBidLimit: b.maxCpcBidLimit });
    }
    case "RSA": {
      const headlines = o?.headlines ?? p.headlines;
      const descriptions = o?.descriptions ?? p.descriptions;
      if (p.adId) {
        const ad = draft.google.ads[p.adId];
        if (!ad || ad.type !== "RESPONSIVE_SEARCH_AD" || ad.status === "REMOVED") cannotAutoApply(field);
        const h = [...ad.headlines.map((x) => ({ text: x.text, pinnedField: x.pinnedField })), ...headlines.filter((t) => !ad.headlines.some((x) => x.text.toLowerCase() === t.toLowerCase())).map((text) => ({ text, pinnedField: null }))].slice(0, 15);
        const d = [...ad.descriptions.map((x) => ({ text: x.text, pinnedField: x.pinnedField })), ...descriptions.filter((t) => !ad.descriptions.some((x) => x.text.toLowerCase() === t.toLowerCase())).map((text) => ({ text, pinnedField: null }))].slice(0, 4);
        return inPath(field, () => updateAdInternal(draft, ctx, ad.id, { headlines: h, descriptions: d }));
      }
      if (!r.adGroupId) cannotAutoApply(field);
      const { adGroup, campaign: c } = editableAdGroup(draft, ctx, r.adGroupId!, field);
      const sibling = adsOf(draft, adGroup.id).find((a) => a.finalUrls.length);
      const url = o?.finalUrl ?? sibling?.finalUrls[0] ?? brandWebsite(draft, c.customerId);
      if (!url) googleFail("REQUIRED", { field: `${field}.overrides.finalUrl`, message: "Enter a final URL" });
      const built = inPath(field, () => createAdInternal(draft, ctx, adGroup, c, { type: "RESPONSIVE_SEARCH_AD", headlines, descriptions, finalUrls: [url] }));
      return { adId: built.ad.id };
    }
    case "ASSETS": {
      const level = campaign ? "CAMPAIGN" : "CUSTOMER";
      const owner = campaign?.id ?? r.customerId;
      const ids: string[] = [];
      p.suggestions.forEach((s, i) =>
        inPath(`${field}.suggestions.${i}`, () => {
          const { asset } = createAssetInternal(draft, ctx, r.customerId, null, s as never);
          linkAssetInternal(draft, ctx, asset, level, owner);
          ids.push(asset.id);
        }),
      );
      return { assetIds: ids };
    }
    case "SETTING": {
      if (!campaign) {
        if (p.setting === "autoTagging") {
          const c = customerFor(draft, ctx, r.customerId);
          c.autoTaggingEnabled = p.value === true;
          return { setting: p.setting };
        }
        cannotAutoApply(field);
      }
      const c = campaign!;
      const map: Record<string, () => void> = {
        searchPartners: () => updateCampaignInternal(draft, ctx, c, { networkSettings: { targetSearchNetwork: p.value === true } }),
        displayExpansion: () => updateCampaignInternal(draft, ctx, c, { networkSettings: { targetContentNetwork: p.value === true } }),
        adRotation: () => updateCampaignInternal(draft, ctx, c, { adRotation: p.value === "ROTATE_FOREVER" ? "ROTATE_FOREVER" : "OPTIMIZE" }),
        aiMax: () => updateCampaignInternal(draft, ctx, c, { search: { aiMax: { enabled: p.value === true, textCustomization: p.value === true, finalUrlExpansion: p.value === true } } }),
        finalUrlExpansion: () => updateCampaignInternal(draft, ctx, c, { performanceMax: { finalUrlExpansion: p.value === true } }),
        broadMatch: () => updateCampaignInternal(draft, ctx, c, { search: { broadMatchForAllKeywords: p.value === true } }),
      };
      const fn = map[p.setting] ?? cannotAutoApply(field);
      fn();
      if (p.setting === "adRotation") for (const g of Object.values(draft.google.adGroups)) if (g.campaignId === c.id) g.adRotation = c.adRotation;
      return { setting: p.setting };
    }
    case "PRODUCTS":
    case "NONE":
      return cannotAutoApply(field);
  }
}

export const recommendationCommands = [
  defineCommand({
    type: "google.recommendation.apply",
    description:
      "Apply recommendations (bulk). Budget, keyword, match type, negative keyword, bid strategy, target, responsive search ad, asset and setting recommendations perform the change (overrides let you edit the suggestion first, like the UI's edit option). 'View' recommendations (e.g. fix disapproved products, improve Ad Strength) can't be applied automatically. Applying raises the optimization score; changes appear in Change history as Recommendations.",
    schema: z.object({ ids: z.array(zId).min(1).max(1000), overrides: zOverrides }),
    handler(draft, p, ctx) {
      const results: Array<{ id: string; result: Record<string, unknown> }> = [];
      p.ids.forEach((id, i) => {
        const r = getRec(draft, ctx, id, `ids.${i}`);
        const result = withClientType(ctx, "GOOGLE_ADS_RECOMMENDATIONS", () => applyRecommendationInternal(draft, ctx, r, p.ids.length === 1 ? p.overrides : undefined, `ids.${i}`));
        r.status = "APPLIED";
        r.resolvedAt = ctx.now;
        withClientType(ctx, "GOOGLE_ADS_RECOMMENDATIONS", () =>
          logChange(draft, ctx, { customerId: r.customerId, resourceType: "RECOMMENDATION", resourceId: r.id, operation: "UPDATE", campaignId: r.campaignId, adGroupId: r.adGroupId, changedFields: ["status"], oldValue: { status: "ACTIVE" }, newValue: { status: "APPLIED" }, summary: `Applied recommendation: ${RECOMMENDATION_TYPES[r.type].title}` }),
        );
        ctx.ref(r.id);
        results.push({ id: r.id, result });
      });
      return { applied: results };
    },
  }),
  defineCommand({
    type: "google.recommendation.dismiss",
    description: "Dismiss recommendations by id, or every active recommendation of a type for an account ('Dismiss all'). Dismissing also raises the optimization score; dismissed recommendations may come back later if still relevant.",
    schema: z.object({ ids: z.array(zId).optional(), customerId: zId.optional(), type: z.enum(REC_TYPES).optional(), campaignId: zId.optional() }),
    handler(draft, p, ctx) {
      let recs: GoogleRecommendation[];
      if (p.ids?.length) recs = p.ids.map((id, i) => getRec(draft, ctx, id, `ids.${i}`));
      else {
        if (!p.customerId || !p.type) googleFail("REQUIRED", { field: p.customerId ? "type" : "customerId", message: "Pass ids, or customerId and type to dismiss all" });
        customerFor(draft, ctx, p.customerId);
        recs = Object.values(draft.google.recommendations).filter((r) => r.customerId === p.customerId && r.type === p.type && r.status === "ACTIVE" && (!p.campaignId || r.campaignId === p.campaignId));
      }
      for (const r of recs) {
        r.status = "DISMISSED";
        r.resolvedAt = ctx.now;
        ctx.ref(r.id);
      }
      if (recs.length) logChange(draft, ctx, { customerId: recs[0]!.customerId, resourceType: "RECOMMENDATION", resourceId: recs[0]!.id, operation: "UPDATE", campaignId: recs.length === 1 ? recs[0]!.campaignId : null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ACTIVE" }, newValue: { status: "DISMISSED", count: recs.length }, summary: `Dismissed ${recs.length} recommendation${recs.length === 1 ? "" : "s"}${p.type ? `: ${RECOMMENDATION_TYPES[p.type].title}` : ""}` });
      return { dismissed: recs.map((r) => r.id) };
    },
  }),
  defineCommand({
    type: "google.recommendation.setAutoApply",
    description: "Recommendations > Auto-apply: choose which recommendation types Google applies automatically (only auto-apply-eligible types, e.g. keywords, broad match, sitelinks, bid strategies). Replaces the current selection.",
    schema: z.object({ customerId: zId, types: z.array(z.enum(REC_TYPES)) }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      p.types.forEach((t, i) => {
        if (!RECOMMENDATION_TYPES[t].autoApplyEligible) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: `types.${i}`, params: { entity: "recommendation" }, message: `"${RECOMMENDATION_TYPES[t].title}" can't be auto-applied` });
      });
      const before = [...c.autoApplyRecommendationTypes];
      c.autoApplyRecommendationTypes = [...new Set(p.types)];
      const added = c.autoApplyRecommendationTypes.filter((t) => !before.includes(t));
      const removed = before.filter((t) => !c.autoApplyRecommendationTypes.includes(t));
      if (added.length || removed.length) logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: c.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["autoApplyRecommendationTypes"], oldValue: { types: before }, newValue: { types: c.autoApplyRecommendationTypes }, summary: `Auto-apply recommendations: ${added.length ? `turned on ${added.map((t) => RECOMMENDATION_TYPES[t].title).join(", ")}` : ""}${added.length && removed.length ? "; " : ""}${removed.length ? `turned off ${removed.map((t) => RECOMMENDATION_TYPES[t].title).join(", ")}` : ""}` });
      return { types: c.autoApplyRecommendationTypes };
    },
  }),
];

export { getAdGroup };
