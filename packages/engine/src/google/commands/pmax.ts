// OWNER: google-commands. Performance Max asset groups (text, image, logo and video assets with Google's minimums),
// Ad Strength, search themes and audience signals, and listing group trees (PMax listing group filters and Shopping
// product groups). Asset links are created for every asset (level ASSET_GROUP).
// Rules: spec/ads.ts PMAX_ASSET_GROUP_LIMITS, spec/pmax.ts LISTING_GROUP_RULES. Sources: SOURCES.pmaxText,
// SOURCES.pmaxImages, SOURCES.pmaxControls, SOURCES.searchThemes, SOURCES.apiSystemLimits. Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { assetGroupsOf, assetLinksOf, googleFail, googleId, listingGroupsOf, pmaxAdStrength, signalsOf, textLength, type AssetGroupCounts } from "../model.ts";
import type { GoogleAsset, GoogleAssetFieldType, GoogleAssetGroup, GoogleAssetLink, GoogleCampaign, GoogleListingDimensionKind, GoogleListingGroup } from "../types.ts";
import { CALLS_TO_ACTION, PMAX_ASSET_GROUP_LIMITS } from "../spec/ads.ts";
import { LISTING_DIMENSIONS, LISTING_GROUP_RULES } from "../spec/pmax.ts";
import { ACCOUNT_LIMITS, FIELD_LIMITS } from "../spec/limits.ts";
import { resolveImages, resolveVideos, zImageRef, zVideoRef } from "./ads.ts";
import {
  checkBid,
  checkName,
  checkText,
  checkUrls,
  editableCampaign,
  inPath,
  logChange,
  policyForAssetResult,
  runReview,
  upsertTextAsset,
  zExempt,
  zId,
  zIds,
  zStatusEP,
  assertNoSubmitTimeFindings,
  customerFor,
} from "./shared.ts";

// ---------------------------------------------------------------------------------------------
// Listing groups
// ---------------------------------------------------------------------------------------------

const DIM_KINDS = LISTING_DIMENSIONS.map((d) => d.kind) as [GoogleListingDimensionKind, ...GoogleListingDimensionKind[]];

export interface ListingNodeInput {
  type: "SUBDIVISION" | "UNIT_INCLUDED" | "UNIT_EXCLUDED";
  dimension?: { kind: GoogleListingDimensionKind; value: string | null } | null;
  cpcBid?: number | null;
  children?: ListingNodeInput[];
}

export const zListingNode: z.ZodType<ListingNodeInput> = z.lazy(() =>
  z.object({
    type: z.enum(["SUBDIVISION", "UNIT_INCLUDED", "UNIT_EXCLUDED"]),
    dimension: z.object({ kind: z.enum(DIM_KINDS), value: z.string().nullable().describe("null = 'Everything else'") }).nullable().optional(),
    cpcBid: z.number().nullable().optional().describe("Shopping product group max CPC (units only)"),
    children: z.array(zListingNode).optional(),
  }),
);

/** Validate and replace a listing group tree for an asset group (PMax) or ad group (Shopping). */
export function setListingTreeInternal(draft: SimState, ctx: Ctx, ownerKind: "ASSET_GROUP" | "AD_GROUP", ownerId: string, c: GoogleCampaign, tree: ListingNodeInput, opts: { quiet?: boolean } = {}): { ids: string[] } {
  if (ownerKind === "ASSET_GROUP" && !c.performanceMax?.merchant) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { params: { entity: "asset group" }, message: "Link a Merchant Center account to this campaign to filter products with listing groups" });
  if (tree.dimension) googleFail("INVALID_VALUE", { field: "dimension", message: `The root listing group ("${LISTING_GROUP_RULES.rootLabel}") can't have a dimension` });
  const max = ownerKind === "ASSET_GROUP" ? LISTING_GROUP_RULES.maxPerAssetGroup : LISTING_GROUP_RULES.maxPerShoppingAdGroup;
  let count = 0;
  const walk = (n: ListingNodeInput, path: string, depth: number) => {
    count++;
    if (count > max) googleFail("TOO_MANY", { params: { max: max.toLocaleString("en-US"), thing: "listing groups" } });
    const f = (k: string) => (path ? `${path}.${k}` : k);
    if (n.type === "SUBDIVISION") {
      if (depth >= LISTING_GROUP_RULES.maxDepth) googleFail("LISTING_GROUP_DEPTH", { field: path || undefined });
      if (n.cpcBid !== undefined && n.cpcBid !== null) googleFail("VALUE_MUST_BE_UNSET", { field: f("cpcBid"), message: "Bids are set on product groups that aren't subdivided" });
      const kids = n.children ?? [];
      if (!kids.length) googleFail("LISTING_GROUP_INVALID_TREE", { field: f("children") });
      const kinds = new Set(kids.map((k) => k.dimension?.kind));
      if (kids.some((k) => !k.dimension)) googleFail("INVALID_VALUE", { field: f("children"), message: "Every subdivided product group needs a dimension" });
      if (kinds.size > 1) googleFail("LISTING_GROUP_DUPLICATE", { field: f("children") });
      const others = kids.filter((k) => k.dimension!.value === null);
      if (others.length !== 1) googleFail("LISTING_GROUP_INVALID_TREE", { field: f("children") });
      const vals = new Set<string>();
      kids.forEach((k, i) => {
        const v = k.dimension!.value;
        if (v !== null) {
          const key = v.trim().toLowerCase();
          if (!key) googleFail("EMPTY", { field: f(`children.${i}.dimension.value`) });
          if (vals.has(key)) googleFail("DUPLICATE_ELEMENT", { field: f(`children.${i}.dimension.value`), params: { thing: "product groups" } });
          vals.add(key);
        }
        walk(k, f(`children.${i}`), depth + 1);
      });
    } else {
      if (n.children?.length) googleFail("INVALID_VALUE", { field: f("children"), message: "Only subdivisions can have child product groups" });
      if (n.cpcBid !== undefined && n.cpcBid !== null) {
        if (ownerKind === "ASSET_GROUP") googleFail("VALUE_MUST_BE_UNSET", { field: f("cpcBid"), message: "Performance Max listing groups don't have bids" });
        if (n.type === "UNIT_EXCLUDED") googleFail("VALUE_MUST_BE_UNSET", { field: f("cpcBid"), message: "Excluded product groups don't have bids" });
        checkBid(n.cpcBid, f("cpcBid"));
      }
    }
  };
  walk(tree, "", 0);
  for (const lg of listingGroupsOf(draft, ownerKind, ownerId)) delete draft.google.listingGroups[lg.id];
  const ids: string[] = [];
  const write = (n: ListingNodeInput, parentId: string | null) => {
    const id = googleId(ctx, "listingGroup");
    const node: GoogleListingGroup = { id, customerId: c.customerId, campaignId: c.id, ownerKind, ownerId, parentId, type: n.type, dimension: n.dimension ? { kind: n.dimension.kind, value: n.dimension.value === null ? null : n.dimension.value.trim() } : null, cpcBid: n.type === "UNIT_INCLUDED" && ownerKind === "AD_GROUP" ? (n.cpcBid ?? null) : null };
    draft.google.listingGroups[id] = node;
    ids.push(id);
    for (const k of n.children ?? []) write(k, id);
  };
  write(tree, null);
  if (!opts.quiet)
    logChange(draft, ctx, {
      customerId: c.customerId,
      resourceType: "LISTING_GROUP",
      resourceId: ids[0]!,
      operation: "UPDATE",
      campaignId: c.id,
      adGroupId: ownerKind === "AD_GROUP" ? ownerId : null,
      changedFields: ["tree"],
      oldValue: null,
      newValue: { nodes: ids.length },
      summary: `${ownerKind === "AD_GROUP" ? "Product groups" : "Listing groups"} updated (${ids.length} group${ids.length === 1 ? "" : "s"})`,
    });
  return { ids };
}

// ---------------------------------------------------------------------------------------------
// Asset links
// ---------------------------------------------------------------------------------------------

export function newAssetLink(draft: SimState, ctx: Ctx, asset: GoogleAsset, level: GoogleAssetLink["level"], ownerId: string, fieldType: GoogleAssetFieldType, status: GoogleAssetLink["status"] = "ENABLED"): GoogleAssetLink {
  const existing = Object.values(draft.google.assetLinks).find((l) => l.assetId === asset.id && l.level === level && l.ownerId === ownerId && l.fieldType === fieldType);
  if (existing) {
    if (existing.status === "REMOVED") {
      existing.status = status;
      existing.createdAt = ctx.now;
    }
    return existing;
  }
  const id = googleId(ctx, "assetLink");
  const link: GoogleAssetLink = { id, customerId: asset.customerId, assetId: asset.id, level, ownerId, fieldType, status, source: "ADVERTISER", performanceLabel: "PENDING", createdAt: ctx.now };
  draft.google.assetLinks[id] = link;
  return link;
}

// ---------------------------------------------------------------------------------------------
// Asset groups
// ---------------------------------------------------------------------------------------------

export const zAssetGroupAssets = z.object({
  headlines: z.array(z.string()).default([]).describe("3-15 headlines, 30 characters (one of 15 or fewer recommended)"),
  longHeadlines: z.array(z.string()).default([]).describe("1-5 long headlines, 90 characters"),
  descriptions: z.array(z.string()).default([]).describe("2-5 descriptions, 90 characters; one must be 60 or fewer"),
  businessName: z.string().optional().describe("25 characters; must match your domain or verified business name"),
  callToAction: z.string().optional(),
  images: z.array(zImageRef).default([]).describe("Landscape (MARKETING_IMAGE 1.91:1), square (SQUARE_MARKETING_IMAGE), portrait (PORTRAIT_MARKETING_IMAGE 4:5); up to 20"),
  logos: z.array(zImageRef.partial({ fieldType: true })).default([]).describe("Square logos (LOGO 1:1, at least 1) and LANDSCAPE_LOGO (4:1)"),
  videos: z.array(zVideoRef).default([]).describe("Up to 15 YouTube videos, at least 10 seconds"),
});
export type AssetGroupAssetsInput = z.infer<typeof zAssetGroupAssets>;

const TEXT_FIELDS = [
  ["headlines", "HEADLINE"],
  ["longHeadlines", "LONG_HEADLINE"],
  ["descriptions", "DESCRIPTION"],
] as const;

export function assetGroupCounts(draft: SimState, assetGroupId: string): AssetGroupCounts & { shortHeadline: boolean; shortDescription: boolean; landscapeLogos: number; images: number } {
  const links = assetLinksOf(draft, "ASSET_GROUP", assetGroupId).filter((l) => l.status !== "REMOVED");
  const by = (f: GoogleAssetFieldType) => links.filter((l) => l.fieldType === f);
  const text = (f: GoogleAssetFieldType) => by(f).map((l) => draft.google.assets[l.assetId]?.data).map((d) => (d?.type === "TEXT" ? d.text : ""));
  const signals = signalsOf(draft, assetGroupId);
  const landscape = by("MARKETING_IMAGE").length;
  const square = by("SQUARE_MARKETING_IMAGE").length;
  const portrait = by("PORTRAIT_MARKETING_IMAGE").length;
  return {
    headlines: by("HEADLINE").length,
    longHeadlines: by("LONG_HEADLINE").length,
    descriptions: by("DESCRIPTION").length,
    businessName: by("BUSINESS_NAME").length > 0,
    landscapeImages: landscape,
    squareImages: square,
    portraitImages: portrait,
    logos: by("LOGO").length,
    landscapeLogos: by("LANDSCAPE_LOGO").length,
    videos: by("YOUTUBE_VIDEO").length,
    searchThemes: signals.filter((s) => s.signal.kind === "SEARCH_THEME").length,
    hasAudienceSignal: signals.some((s) => s.signal.kind === "AUDIENCE"),
    shortHeadline: text("HEADLINE").some((t) => textLength(t) <= PMAX_ASSET_GROUP_LIMITS.shortHeadlineMaxChars),
    shortDescription: text("DESCRIPTION").some((t) => textLength(t) <= PMAX_ASSET_GROUP_LIMITS.shortDescriptionMaxChars),
    images: landscape + square + portrait,
  };
}

const isFeedOnly = (n: ReturnType<typeof assetGroupCounts>) => n.headlines + n.longHeadlines + n.descriptions + n.images + n.logos + n.videos === 0 && !n.businessName;

/** Google's minimums, in the order the API reports them. */
export function validateAssetGroupCounts(c: GoogleCampaign, n: ReturnType<typeof assetGroupCounts>): string[] {
  const L = PMAX_ASSET_GROUP_LIMITS;
  if (isFeedOnly(n)) {
    if (!c.performanceMax?.merchant) googleFail("ASSET_GROUP_HEADLINES", { field: "assets.headlines" });
    return ["This asset group has no creative assets, so it will only show Shopping ads from your product feed."];
  }
  const brandFromCampaign = !!c.performanceMax?.brandGuidelines.enabled;
  if (n.headlines < L.headlines.min) googleFail("ASSET_GROUP_HEADLINES", { field: "assets.headlines" });
  if (n.headlines > L.headlines.max) googleFail("TOO_MANY", { field: "assets.headlines", params: { max: L.headlines.max, thing: "headlines" } });
  if (n.longHeadlines < L.longHeadlines.min) googleFail("ASSET_GROUP_LONG_HEADLINES", { field: "assets.longHeadlines" });
  if (n.longHeadlines > L.longHeadlines.max) googleFail("TOO_MANY", { field: "assets.longHeadlines", params: { max: L.longHeadlines.max, thing: "long headlines" } });
  if (n.descriptions < L.descriptions.min) googleFail("ASSET_GROUP_DESCRIPTIONS", { field: "assets.descriptions" });
  if (n.descriptions > L.descriptions.max) googleFail("TOO_MANY", { field: "assets.descriptions", params: { max: L.descriptions.max, thing: "descriptions" } });
  if (!n.shortDescription) googleFail("ASSET_GROUP_SHORT_DESCRIPTION", { field: "assets.descriptions" });
  if (!n.businessName && !brandFromCampaign) googleFail("ASSET_GROUP_BUSINESS_NAME", { field: "assets.businessName" });
  if (n.landscapeImages < L.landscapeImages.min) googleFail("ASSET_GROUP_MARKETING_IMAGE", { field: "assets.images" });
  if (n.squareImages < L.squareImages.min) googleFail("ASSET_GROUP_SQUARE_IMAGE", { field: "assets.images" });
  if (n.images > L.imagesMax) googleFail("TOO_MANY", { field: "assets.images", params: { max: L.imagesMax, thing: "images" } });
  if (n.logos < L.squareLogos.min && !brandFromCampaign) googleFail("ASSET_GROUP_LOGO", { field: "assets.logos" });
  if (n.logos > L.squareLogos.max) googleFail("TOO_MANY", { field: "assets.logos", params: { max: L.squareLogos.max, thing: "logos" } });
  if (n.landscapeLogos > L.landscapeLogos.max) googleFail("TOO_MANY", { field: "assets.logos", params: { max: L.landscapeLogos.max, thing: "landscape logos" } });
  if (n.videos > L.videos.max) googleFail("TOO_MANY", { field: "assets.videos", params: { max: L.videos.max, thing: "videos" } });
  const warnings: string[] = [];
  if (!n.shortHeadline) warnings.push(`Add a headline of ${L.shortHeadlineMaxChars} characters or fewer so your ads can show in more places.`);
  if (n.videos === 0 && c.performanceMax?.assetAutomation.autoGeneratedVideos) warnings.push("You haven't added a video. Google may automatically create videos from your assets.");
  return warnings;
}

export function recomputeAssetGroupStrength(draft: SimState, ag: GoogleAssetGroup): void {
  const n = assetGroupCounts(draft, ag.id);
  const c = draft.google.campaigns[ag.campaignId];
  if (isFeedOnly(n)) {
    ag.adStrength = "UNSPECIFIED";
    ag.adStrengthActionItems = [];
    return;
  }
  const r = pmaxAdStrength({ ...n, businessName: n.businessName || !!c?.performanceMax?.brandGuidelines.enabled, logos: n.logos || (c?.performanceMax?.brandGuidelines.enabled ? 1 : 0) });
  ag.adStrength = r.strength;
  ag.adStrengthActionItems = r.actionItems;
}

/** Add assets (text deduped, images/videos created or reused) as ASSET_GROUP links, review them. */
function addAssetGroupAssets(draft: SimState, ctx: Ctx, ag: GoogleAssetGroup, c: GoogleCampaign, a: Partial<AssetGroupAssetsInput>, exempt: string[] | undefined, mode: "create" | "edit"): string[] {
  const L = PMAX_ASSET_GROUP_LIMITS;
  const cid = c.customerId;
  const lim: Record<string, number> = { headlines: L.headlines.maxChars, longHeadlines: L.longHeadlines.maxChars, descriptions: L.descriptions.maxChars };
  const labels: Record<string, string> = { headlines: "Headline", longHeadlines: "Long headline", descriptions: "Description" };
  const existingTexts = new Map<string, Set<string>>();
  for (const l of assetLinksOf(draft, "ASSET_GROUP", ag.id)) {
    const d = draft.google.assets[l.assetId]?.data;
    if (d?.type === "TEXT") existingTexts.set(l.fieldType, (existingTexts.get(l.fieldType) ?? new Set()).add(d.text.toLowerCase()));
  }
  const textAssets: Record<string, GoogleAsset[]> = { headlines: [], longHeadlines: [], descriptions: [] };
  for (const [k, fieldType] of TEXT_FIELDS) {
    const seen = existingTexts.get(fieldType) ?? new Set<string>();
    (a[k] ?? []).forEach((raw, i) => {
      const f = `assets.${k}.${i}`;
      const t = checkText(raw, lim[k]!, f, "ASSET_TEXT_TOO_LONG");
      if (seen.has(t.toLowerCase())) googleFail("DUPLICATE_HEADLINE", { field: f, message: `${labels[k]}s must be unique` });
      seen.add(t.toLowerCase());
      textAssets[k]!.push(upsertTextAsset(draft, ctx, cid, t));
    });
  }
  let businessAsset: GoogleAsset | null = null;
  if (a.businessName !== undefined && a.businessName.trim()) {
    const bn = checkText(a.businessName, L.businessNameMaxChars, "assets.businessName", "ASSET_TEXT_TOO_LONG");
    businessAsset = upsertTextAsset(draft, ctx, cid, bn);
  }
  let ctaAsset: GoogleAsset | null = null;
  if (a.callToAction !== undefined && a.callToAction !== "Automated") {
    if (!(CALLS_TO_ACTION as readonly string[]).includes(a.callToAction)) googleFail("INVALID_VALUE", { field: "assets.callToAction", message: `Choose a call to action: ${CALLS_TO_ACTION.join(", ")}` });
    const id = googleId(ctx, "asset");
    ctaAsset = { id, customerId: cid, name: null, type: "CALL_TO_ACTION", data: { type: "CALL_TO_ACTION", callToAction: a.callToAction }, source: "ADVERTISER", policy: { reviewStatus: "REVIEWED", approvalStatus: "APPROVED", topics: [], reviewStartedAt: null, reviewCompletesAt: null, pendingOutcome: null, appeal: null }, createdAt: ctx.now, updatedAt: ctx.now };
    draft.google.assets[id] = ctaAsset;
  }
  const imgs = resolveImages(draft, ctx, cid, a.images, "assets.images", false);
  for (const ft of imgs.byField.keys()) if (!["MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "PORTRAIT_MARKETING_IMAGE"].includes(ft)) googleFail("INVALID_VALUE", { field: "assets.images", message: "Use landscape, square or portrait marketing images here; add logos under logos" });
  const logos = resolveImages(draft, ctx, cid, (a.logos ?? []).map((l) => ({ ...l, fieldType: l.fieldType ?? "LOGO" })), "assets.logos", false);
  for (const ft of logos.byField.keys()) if (ft !== "LOGO" && ft !== "LANDSCAPE_LOGO") googleFail("INVALID_VALUE", { field: "assets.logos", message: "Logos must be square (1:1) or landscape (4:1)" });
  const videos = resolveVideos(draft, ctx, cid, a.videos, "assets.videos");
  videos.forEach((v, i) => {
    if (v.data.durationSeconds < L.videos.minDurationSeconds) googleFail("INVALID_VALUE", { field: `assets.videos.${i}`, message: `Videos must be at least ${L.videos.minDurationSeconds} seconds long` });
  });

  // Review: one asset group review, verdicts per asset.
  const outcome = runReview(
    draft,
    ctx,
    cid,
    ag.id,
    {
      entity: "asset_group",
      adFormat: "performance_max",
      headlines: textAssets.headlines!.map((x) => (x.data.type === "TEXT" ? x.data.text : "")),
      longHeadlines: textAssets.longHeadlines!.map((x) => (x.data.type === "TEXT" ? x.data.text : "")),
      descriptions: textAssets.descriptions!.map((x) => (x.data.type === "TEXT" ? x.data.text : "")),
      businessName: businessAsset?.data.type === "TEXT" ? businessAsset.data.text : undefined,
      finalUrl: ag.finalUrls[0] ?? null,
      creatives: [...[...imgs.byField.values()].flat().map((id) => ({ id, type: "image" as const })), ...[...logos.byField.values()].flat().map((id) => ({ id, type: "image" as const })), ...videos.map((v) => ({ id: v.id, type: "video" as const }))],
    },
    mode,
  );
  assertNoSubmitTimeFindings(outcome, exempt);
  const linked: string[] = [];
  const link = (asset: GoogleAsset, ft: GoogleAssetFieldType, result: (typeof outcome.assetResults)[number] | undefined) => {
    linked.push(newAssetLink(draft, ctx, asset, "ASSET_GROUP", ag.id, ft).id);
    if (!(asset.policy.reviewStatus === "REVIEWED" && asset.policy.approvalStatus === "APPROVED" && (!result || result.decision === "approved"))) asset.policy = policyForAssetResult(outcome, result, ctx.now);
  };
  for (const [k, ft] of TEXT_FIELDS) textAssets[k]!.forEach((asset, i) => link(asset, ft, outcome.assetResults.find((r) => r.field === `${k}[${i}]`)));
  if (businessAsset) {
    for (const l of assetLinksOf(draft, "ASSET_GROUP", ag.id)) if (l.fieldType === "BUSINESS_NAME" && l.assetId !== businessAsset.id) l.status = "REMOVED";
    link(businessAsset, "BUSINESS_NAME", outcome.assetResults.find((r) => r.field === "businessName"));
  }
  if (ctaAsset) {
    for (const l of assetLinksOf(draft, "ASSET_GROUP", ag.id)) if (l.fieldType === "CALL_TO_ACTION_SELECTION") l.status = "REMOVED";
    linked.push(newAssetLink(draft, ctx, ctaAsset, "ASSET_GROUP", ag.id, "CALL_TO_ACTION_SELECTION").id);
  }
  for (const [ft, ids] of [...imgs.byField.entries(), ...logos.byField.entries()]) for (const id of ids) link(draft.google.assets[id]!, ft, outcome.assetResults.find((r) => r.assetId === id));
  for (const v of videos) link(v, "YOUTUBE_VIDEO", outcome.assetResults.find((r) => r.assetId === v.id));
  return linked;
}

function checkPaths(path1: string | null | undefined, path2: string | null | undefined): { path1: string | null; path2: string | null } {
  const p1 = path1?.trim() || null;
  const p2 = path2?.trim() || null;
  if (p1 && textLength(p1) > PMAX_ASSET_GROUP_LIMITS.displayPaths.maxChars) googleFail("PATH_TOO_LONG", { field: "path1" });
  if (p2 && textLength(p2) > PMAX_ASSET_GROUP_LIMITS.displayPaths.maxChars) googleFail("PATH_TOO_LONG", { field: "path2" });
  if (p2 && !p1) googleFail("PATH2_WITHOUT_PATH1", { field: "path2" });
  return { path1: p1, path2: p2 };
}

function setSearchThemesInternal(draft: SimState, ctx: Ctx, ag: GoogleAssetGroup, themes: string[], base = "themes"): number {
  const L = PMAX_ASSET_GROUP_LIMITS.searchThemes;
  const clean: string[] = [];
  const seen = new Set<string>();
  themes.forEach((t, i) => {
    const v = checkText(t, L.maxChars, `${base}.${i}`);
    const k = v.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    clean.push(v);
  });
  if (clean.length > L.max) googleFail("SEARCH_THEME_LIMIT", { field: base });
  for (const s of signalsOf(draft, ag.id)) if (s.signal.kind === "SEARCH_THEME") delete draft.google.assetGroupSignals[s.id];
  for (const text of clean) {
    const id = googleId(ctx, "assetGroupSignal");
    draft.google.assetGroupSignals[id] = { id, customerId: ag.customerId, campaignId: ag.campaignId, assetGroupId: ag.id, signal: { kind: "SEARCH_THEME", text }, approvalStatus: "APPROVED", createdAt: ctx.now };
  }
  return clean.length;
}

function setAudienceSignalInternal(draft: SimState, ctx: Ctx, ag: GoogleAssetGroup, audienceId: string | null, field = "audienceId") {
  if (audienceId !== null) {
    const a = draft.google.audiences[audienceId];
    if (!a || a.customerId !== ag.customerId || a.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience" }, field });
  }
  for (const s of signalsOf(draft, ag.id)) if (s.signal.kind === "AUDIENCE") delete draft.google.assetGroupSignals[s.id];
  if (audienceId !== null) {
    const id = googleId(ctx, "assetGroupSignal");
    draft.google.assetGroupSignals[id] = { id, customerId: ag.customerId, campaignId: ag.campaignId, assetGroupId: ag.id, signal: { kind: "AUDIENCE", audienceId }, approvalStatus: "APPROVED", createdAt: ctx.now };
  }
}

export const zAssetGroupInput = z.object({
  name: z.string(),
  status: zStatusEP.optional(),
  finalUrls: z.array(z.string()),
  finalMobileUrls: z.array(z.string()).optional(),
  path1: z.string().nullable().optional(),
  path2: z.string().nullable().optional(),
  assets: zAssetGroupAssets.default({ headlines: [], longHeadlines: [], descriptions: [], images: [], logos: [], videos: [] }),
  searchThemes: z.array(z.string()).optional().describe("Up to 50 search themes (80 characters each)"),
  audienceId: z.string().nullable().optional().describe("Audience signal (one saved audience per asset group)"),
  listingGroups: zListingNode.optional().describe("Retail: which products this asset group can show; default All products"),
  exemptPolicyTopics: zExempt,
});
export type AssetGroupInput = z.infer<typeof zAssetGroupInput>;

export function createAssetGroupInternal(draft: SimState, ctx: Ctx, c: GoogleCampaign, p: AssetGroupInput): { id: string; adStrength: string; warnings: string[] } {
  if (c.type !== "PERFORMANCE_MAX") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { params: { entity: "campaign" }, message: "Asset groups are only used by Performance Max campaigns" });
  const name = checkName(p.name, FIELD_LIMITS.assetGroupName);
  const siblings = assetGroupsOf(draft, c.id);
  if (siblings.some((g) => g.name.toLowerCase() === name.toLowerCase())) googleFail("ASSET_GROUP_DUPLICATE_NAME", { field: "name" });
  if (siblings.length >= ACCOUNT_LIMITS.pmaxAssetGroupsPerCampaign) googleFail("ASSET_GROUP_LIMIT");
  const finalUrls = checkUrls(p.finalUrls, "finalUrls", true);
  const finalMobileUrls = checkUrls(p.finalMobileUrls, "finalMobileUrls", false);
  const paths = checkPaths(p.path1, p.path2);
  const id = googleId(ctx, "assetGroup");
  const ag: GoogleAssetGroup = { id, customerId: c.customerId, campaignId: c.id, name, status: p.status ?? "ENABLED", finalUrls, finalMobileUrls, ...paths, adStrength: "PENDING", adStrengthActionItems: [], createdAt: ctx.now, updatedAt: ctx.now };
  draft.google.assetGroups[id] = ag;
  addAssetGroupAssets(draft, ctx, ag, c, p.assets, p.exemptPolicyTopics, "create");
  const warnings = validateAssetGroupCounts(c, assetGroupCounts(draft, id));
  if (p.searchThemes) setSearchThemesInternal(draft, ctx, ag, p.searchThemes, "searchThemes");
  if (p.audienceId !== undefined && p.audienceId !== null) setAudienceSignalInternal(draft, ctx, ag, p.audienceId);
  if (c.performanceMax?.merchant) inPath("listingGroups", () => setListingTreeInternal(draft, ctx, "ASSET_GROUP", id, c, p.listingGroups ?? { type: "UNIT_INCLUDED" }, { quiet: true }));
  else if (p.listingGroups) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "listingGroups", params: { entity: "asset group" }, message: "Link a Merchant Center account to this campaign to filter products with listing groups" });
  recomputeAssetGroupStrength(draft, ag);
  logChange(draft, ctx, { customerId: c.customerId, resourceType: "ASSET_GROUP", resourceId: id, operation: "CREATE", campaignId: c.id, adGroupId: null, changedFields: ["name", "status", "finalUrls"], oldValue: null, newValue: { name, status: ag.status, finalUrls }, summary: `Asset group "${name}" created (Ad Strength: ${ag.adStrength.charAt(0) + ag.adStrength.slice(1).toLowerCase()})` });
  ctx.ref(id);
  return { id, adStrength: ag.adStrength, warnings };
}

function editableAssetGroup(draft: SimState, ctx: Ctx, id: string, field = "assetGroupId"): { ag: GoogleAssetGroup; campaign: GoogleCampaign } {
  const ag = draft.google.assetGroups[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset group" }, field });
  const campaign = inPath(field, () => editableCampaign(draft, ctx, ag.campaignId));
  if (ag.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "asset group" }, field });
  return { ag, campaign };
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

export const pmaxCommands = [
  defineCommand({
    type: "google.assetGroup.create",
    description:
      "Create a Performance Max asset group: final URL, display paths, and assets — 3-15 headlines (30), 1-5 long headlines (90), 2-5 descriptions (90, one ≤60), business name (25), landscape + square images (≤20), square logo (1-5), up to 15 videos (≥10s). Feed-only asset groups (no assets) are allowed when a Merchant Center feed is linked. Optional search themes (≤50), audience signal and listing groups. Max 100 per campaign. Returns {id, adStrength, warnings}.",
    schema: zAssetGroupInput.extend({ campaignId: zId }),
    handler(draft, p, ctx) {
      const c = editableCampaign(draft, ctx, p.campaignId);
            return createAssetGroupInternal(draft, ctx, c, p);
    },
  }),
  defineCommand({
    type: "google.assetGroup.update",
    description: "Edit an asset group: name, final URLs, display paths, add assets (same shape as create) and remove asset links. Google's minimum asset counts still apply after the change; Ad Strength is recalculated and new assets are reviewed.",
    schema: z.object({
      assetGroupId: zId,
      name: z.string().optional(),
      finalUrls: z.array(z.string()).optional(),
      finalMobileUrls: z.array(z.string()).optional(),
      path1: z.string().nullable().optional(),
      path2: z.string().nullable().optional(),
      addAssets: zAssetGroupAssets.partial().optional(),
      removeAssetLinkIds: z.array(z.string()).default([]),
      exemptPolicyTopics: zExempt,
    }),
    handler(draft, p, ctx) {
      const { ag, campaign: c } = editableAssetGroup(draft, ctx, p.assetGroupId);
      const before = structuredClone(ag);
      if (p.name !== undefined) {
        const name = checkName(p.name, FIELD_LIMITS.assetGroupName);
        if (assetGroupsOf(draft, c.id).some((g) => g.id !== ag.id && g.name.toLowerCase() === name.toLowerCase())) googleFail("ASSET_GROUP_DUPLICATE_NAME", { field: "name" });
        ag.name = name;
      }
      if (p.finalUrls !== undefined) ag.finalUrls = checkUrls(p.finalUrls, "finalUrls", true);
      if (p.finalMobileUrls !== undefined) ag.finalMobileUrls = checkUrls(p.finalMobileUrls, "finalMobileUrls", false);
      if (p.path1 !== undefined || p.path2 !== undefined) Object.assign(ag, checkPaths(p.path1 !== undefined ? p.path1 : ag.path1, p.path2 !== undefined ? p.path2 : ag.path2));
      p.removeAssetLinkIds.forEach((lid, i) => {
        const l = draft.google.assetLinks[lid];
        if (!l || l.level !== "ASSET_GROUP" || l.ownerId !== ag.id) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset" }, field: `removeAssetLinkIds.${i}` });
        l.status = "REMOVED";
      });
      const added = p.addAssets ? addAssetGroupAssets(draft, ctx, ag, c, p.addAssets, p.exemptPolicyTopics, "edit") : [];
      const warnings = validateAssetGroupCounts(c, assetGroupCounts(draft, ag.id));
      recomputeAssetGroupStrength(draft, ag);
      ag.updatedAt = ctx.now;
      const fields = (["name", "finalUrls", "finalMobileUrls", "path1", "path2"] as const).filter((f) => JSON.stringify(before[f]) !== JSON.stringify(ag[f]));
      logChange(draft, ctx, {
        customerId: ag.customerId,
        resourceType: "ASSET_GROUP",
        resourceId: ag.id,
        operation: "UPDATE",
        campaignId: c.id,
        adGroupId: null,
        changedFields: [...fields, ...(added.length ? ["assets"] : []), ...(p.removeAssetLinkIds.length ? ["removedAssets"] : [])],
        oldValue: Object.fromEntries(fields.map((f) => [f, before[f]])),
        newValue: { ...Object.fromEntries(fields.map((f) => [f, ag[f]])), addedAssets: added.length, removedAssets: p.removeAssetLinkIds.length },
        summary: `Asset group "${ag.name}" edited${added.length ? `: ${added.length} assets added` : ""}${p.removeAssetLinkIds.length ? `, ${p.removeAssetLinkIds.length} removed` : ""}`,
      });
      ctx.ref(ag.id);
      return { id: ag.id, adStrength: ag.adStrength, adStrengthActionItems: ag.adStrengthActionItems, addedLinkIds: added, warnings };
    },
  }),
  defineCommand({
    type: "google.assetGroup.setStatus",
    description: "Enable or pause asset groups (bulk).",
    schema: z.object({ ids: zIds, status: zStatusEP }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const { ag } = editableAssetGroup(draft, ctx, id, `ids.${i}`);
        if (ag.status === p.status) return;
        const old = ag.status;
        ag.status = p.status;
        ag.updatedAt = ctx.now;
        out.push(id);
        logChange(draft, ctx, { customerId: ag.customerId, resourceType: "ASSET_GROUP", resourceId: id, operation: "UPDATE", campaignId: ag.campaignId, adGroupId: null, changedFields: ["status"], oldValue: { status: old }, newValue: { status: p.status }, summary: `Asset group "${ag.name}" ${p.status === "PAUSED" ? "paused" : "enabled"}` });
        ctx.ref(id);
      });
      return { ids: out };
    },
  }),
  defineCommand({
    type: "google.assetGroup.remove",
    description: "Remove asset groups (bulk).",
    schema: z.object({ ids: zIds }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const ag = draft.google.assetGroups[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset group" }, field: `ids.${i}` });
        if (ag.status === "REMOVED") return;
        inPath(`ids.${i}`, () => editableCampaign(draft, ctx, ag.campaignId));
        const old = ag.status;
        ag.status = "REMOVED";
        ag.updatedAt = ctx.now;
        out.push(id);
        logChange(draft, ctx, { customerId: ag.customerId, resourceType: "ASSET_GROUP", resourceId: id, operation: "REMOVE", campaignId: ag.campaignId, adGroupId: null, changedFields: ["status"], oldValue: { status: old }, newValue: { status: "REMOVED" }, summary: `Asset group "${ag.name}" removed` });
        ctx.ref(id);
      });
      return { ids: out };
    },
  }),
  defineCommand({
    type: "google.assetGroup.setSearchThemes",
    description: "Replace an asset group's search themes (up to 50, 80 characters each). Search themes help Performance Max find search queries; exact-match keywords in Search campaigns still take priority.",
    schema: z.object({ assetGroupId: zId, themes: z.array(z.string()).max(200) }),
    handler(draft, p, ctx) {
      const { ag, campaign: c } = editableAssetGroup(draft, ctx, p.assetGroupId);
      const n = setSearchThemesInternal(draft, ctx, ag, p.themes);
      recomputeAssetGroupStrength(draft, ag);
      logChange(draft, ctx, { customerId: ag.customerId, resourceType: "ASSET_GROUP_SIGNAL", resourceId: ag.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, changedFields: ["searchThemes"], oldValue: null, newValue: { searchThemes: n }, summary: `Search themes updated for "${ag.name}" (${n})` });
      ctx.ref(ag.id);
      return { id: ag.id, searchThemes: n };
    },
  }),
  defineCommand({
    type: "google.assetGroup.setAudienceSignal",
    description: "Set or clear (null) the audience signal of an asset group: one saved audience from Audience manager.",
    schema: z.object({ assetGroupId: zId, audienceId: z.string().nullable() }),
    handler(draft, p, ctx) {
      const { ag, campaign: c } = editableAssetGroup(draft, ctx, p.assetGroupId);
      setAudienceSignalInternal(draft, ctx, ag, p.audienceId);
      recomputeAssetGroupStrength(draft, ag);
      logChange(draft, ctx, { customerId: ag.customerId, resourceType: "ASSET_GROUP_SIGNAL", resourceId: ag.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, changedFields: ["audienceSignal"], oldValue: null, newValue: { audienceId: p.audienceId }, summary: p.audienceId ? `Audience signal "${draft.google.audiences[p.audienceId]!.name}" added to "${ag.name}"` : `Audience signal removed from "${ag.name}"` });
      ctx.ref(ag.id);
      return { id: ag.id };
    },
  }),
  defineCommand({
    type: "google.listingGroup.setTree",
    description:
      "Replace a listing group tree: PMax asset group listing group filters (ownerKind ASSET_GROUP) or Shopping product groups (ownerKind AD_GROUP, with per-unit max CPC). Root has no dimension ('All products'); every SUBDIVISION needs children of one dimension kind and exactly one 'Everything else' child (value null); depth ≤ 7.",
    schema: z.object({ ownerKind: z.enum(["ASSET_GROUP", "AD_GROUP"]), ownerId: zId, tree: zListingNode }),
    handler(draft, p, ctx) {
      let c: GoogleCampaign;
      if (p.ownerKind === "ASSET_GROUP") c = editableAssetGroup(draft, ctx, p.ownerId, "ownerId").campaign;
      else {
        const g = draft.google.adGroups[p.ownerId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "ad group" }, field: "ownerId" });
        c = inPath("ownerId", () => editableCampaign(draft, ctx, g.campaignId));
        if (g.type !== "SHOPPING_PRODUCT_ADS") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "ownerId", params: { entity: "ad group" }, message: "Product groups are only available in Shopping ad groups" });
      }
      customerFor(draft, ctx, c.customerId);
      return inPath("tree", () => setListingTreeInternal(draft, ctx, p.ownerKind, p.ownerId, c, p.tree));
    },
  }),
];
