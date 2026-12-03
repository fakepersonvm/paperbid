// OWNER: google-commands. Ads: responsive search ads (headlines/descriptions/paths/pins/Ad Strength), dynamic search
// ads, responsive display ads, Demand Gen (image, carousel, video, product), Video (responsive, skippable,
// non-skippable, bumper, in-feed), App ads and Shopping product ads. Ads are immutable in Google Ads: editing creates a
// new ad and removes the old one. Every ad is pre-reviewed with the shared policy library.
// Limits: spec/ads.ts (RSA_LIMITS, RDA_LIMITS, DEMAND_GEN_LIMITS, VIDEO_AD_LIMITS, APP_AD_LIMITS, IMAGE_SPECS).
// Sources: SOURCES.rsa, SOURCES.adStrength, SOURCES.rda, SOURCES.demandGen, SOURCES.videoFormats, SOURCES.appCampaigns.
// Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { adsOf, displayTextLength, googleFail, googleId, keywordsOf, rsaAdStrength, textLength } from "../model.ts";
import type {
  AdTextAsset,
  GoogleAd,
  GoogleAdGroup,
  GoogleAdStrength,
  GoogleAdType,
  GoogleAsset,
  GoogleAssetFieldType,
  GoogleCampaign,
  GoogleResponsiveSearchAd,
  RsaDescriptionPin,
  RsaHeadlinePin,
} from "../types.ts";
import { APP_AD_LIMITS, CALLS_TO_ACTION, DEMAND_GEN_LIMITS, IMAGE_FILE_RULES, PMAX_AD_STRENGTH_MODEL, RDA_LIMITS, RSA_LIMITS, VIDEO_AD_LIMITS, type CountLimit } from "../spec/ads.ts";
import { subtypeSpec } from "../spec/campaign-types.ts";
import {
  assertNoSubmitTimeFindings,
  checkFinalUrlSuffix,
  checkImage,
  checkImageAsset,
  checkText,
  checkTrackingTemplate,
  checkUrl,
  checkUrls,
  checkVideoAsset,
  createImageAsset,
  editableAdGroup,
  FIELD_IMAGE_SPECS,
  inPath,
  logChange,
  policyForAssetResult,
  policyFromOutcome,
  q,
  runReview,
  upsertTextAsset,
  upsertVideoAsset,
  zExempt,
  zId,
  zIds,
  zSimImage,
  zStatusEP,
  customerFor,
} from "./shared.ts";

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

export const zTextItem = z.union([z.string(), z.object({ text: z.string(), pinnedField: z.string().nullable().optional() })]);
export type TextItem = z.infer<typeof zTextItem>;

const IMAGE_FIELDS = ["MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "PORTRAIT_MARKETING_IMAGE", "TALL_PORTRAIT_MARKETING_IMAGE", "LOGO", "LANDSCAPE_LOGO", "BUSINESS_LOGO", "AD_IMAGE"] as const;
export const zImageRef = z.object({
  fieldType: z.enum(IMAGE_FIELDS),
  assetId: z.string().optional().describe("Existing image asset id"),
  image: zSimImage.optional().describe("Or upload a new image (metadata only; the sim renders a placeholder)"),
  name: z.string().max(255).optional(),
});
export type ImageRef = z.infer<typeof zImageRef>;
export const zVideoRef = z.object({
  assetId: z.string().optional(),
  youtubeVideoId: z.string().optional().describe("11-character YouTube video id"),
  title: z.string().max(200).optional(),
  durationSeconds: z.number().positive().optional(),
  orientation: z.enum(["LANDSCAPE", "SQUARE", "VERTICAL"]).optional(),
});
export type VideoRef = z.infer<typeof zVideoRef>;

const AD_TYPES = [
  "RESPONSIVE_SEARCH_AD",
  "EXPANDED_TEXT_AD",
  "CALL_AD",
  "DYNAMIC_SEARCH_AD",
  "RESPONSIVE_DISPLAY_AD",
  "SHOPPING_PRODUCT_AD",
  "VIDEO_RESPONSIVE_AD",
  "IN_STREAM_VIDEO_AD",
  "NON_SKIPPABLE_VIDEO_AD",
  "BUMPER_AD",
  "IN_FEED_VIDEO_AD",
  "DEMAND_GEN_MULTI_ASSET_AD",
  "DEMAND_GEN_CAROUSEL_AD",
  "DEMAND_GEN_VIDEO_RESPONSIVE_AD",
  "DEMAND_GEN_PRODUCT_AD",
  "APP_AD",
  "APP_ENGAGEMENT_AD",
  "APP_PRE_REGISTRATION_AD",
] as const;

export const zAdInput = z.object({
  type: z.enum(AD_TYPES),
  name: z.string().max(255).nullable().optional().describe("Ad name (Display, Video, Demand Gen)"),
  finalUrls: z.array(z.string()).optional(),
  finalMobileUrls: z.array(z.string()).optional(),
  trackingTemplate: z.string().nullable().optional(),
  finalUrlSuffix: z.string().nullable().optional(),
  // RSA / RDA / Demand Gen / Video / App text
  headlines: z.array(zTextItem).optional().describe("RSA: 3-15 headlines, 30 characters each; pin with pinnedField HEADLINE_1..3"),
  descriptions: z.array(zTextItem).optional().describe("RSA: 2-4 descriptions, 90 characters each; pin with DESCRIPTION_1..2"),
  longHeadlines: z.array(zTextItem).optional(),
  longHeadline: zTextItem.optional().describe("Responsive display ad long headline (90)"),
  path1: z.string().nullable().optional(),
  path2: z.string().nullable().optional(),
  // DSA
  description: z.string().optional(),
  description2: z.string().nullable().optional(),
  // In-feed / carousel
  headline: z.string().optional(),
  description1: z.string().optional(),
  thumbnail: z.enum(["DEFAULT", "THUMBNAIL_1", "THUMBNAIL_2", "THUMBNAIL_3"]).optional(),
  // Brand / CTA
  businessName: z.string().optional(),
  callToActionText: z.string().nullable().optional(),
  callToAction: z.string().nullable().optional(),
  callToActions: z.array(z.string()).optional(),
  displayUrl: z.string().nullable().optional(),
  breadcrumb1: z.string().nullable().optional(),
  breadcrumb2: z.string().nullable().optional(),
  mainColor: z.string().nullable().optional(),
  accentColor: z.string().nullable().optional(),
  allowFlexibleColor: z.boolean().optional(),
  formatSetting: z.enum(["ALL_FORMATS", "NON_NATIVE", "NATIVE"]).optional(),
  // Creative references
  images: z.array(zImageRef).optional().describe("Images by field type (landscape MARKETING_IMAGE, SQUARE_MARKETING_IMAGE, PORTRAIT..., LOGO, LANDSCAPE_LOGO)"),
  videos: z.array(zVideoRef).optional(),
  html5AssetIds: z.array(z.string()).optional(),
  companionBannerAssetId: z.string().nullable().optional(),
  cards: z
    .array(z.object({ headline: z.string(), finalUrl: z.string(), callToActionText: z.string().nullable().optional(), image: zImageRef.optional() }))
    .optional()
    .describe("Demand Gen carousel: 2-10 cards"),
  // Legacy ETA fields: only to reject clearly.
  headlinePart1: z.string().optional(),
  headlinePart2: z.string().optional(),
  // Legacy call-only ad field: only to reject clearly (call ads were retired, use a call asset).
  phoneNumber: z.string().optional(),
});
export type AdInput = z.infer<typeof zAdInput>;

// ---------------------------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------------------------

const toText = (t: TextItem): { text: string; pinnedField: string | null } => (typeof t === "string" ? { text: t, pinnedField: null } : { text: t.text, pinnedField: t.pinnedField ?? null });

/** Dynamic syntax ({KeyWord:Default}, {LOCATION(City)}, {COUNTDOWN(...)}) must be well formed. */
function checkDynamicSyntax(text: string, field: string) {
  const opens = (text.match(/\{/g) ?? []).length;
  const closes = (text.match(/\}/g) ?? []).length;
  if (opens !== closes) googleFail("INVALID_VALUE", { field, message: "Check the brackets in your ad text: every { needs a matching }" });
  for (const m of text.matchAll(/\{([^}]*)\}/g)) {
    const inner = m[1]!;
    if (/^keyword:/i.test(inner)) {
      if (!inner.slice(8).trim()) googleFail("INVALID_VALUE", { field, message: "Keyword insertion needs default text, like {KeyWord:Running Shoes}" });
      continue;
    }
    if (/^(LOCATION\(|COUNTDOWN\(|GLOBAL_COUNTDOWN\(|CUSTOMIZER\.)/.test(inner)) continue;
    googleFail("INVALID_VALUE", { field, message: `Unsupported ad customizer "{${inner}}"` });
  }
}

function textList(items: TextItem[] | undefined, lim: CountLimit, base: string, labels: { one: string; many: string }, opts: { dynamic?: boolean; pins?: readonly string[]; unique?: boolean } = {}): Array<{ text: string; pinnedField: string | null }> {
  const list = (items ?? []).map(toText);
  if (list.length < lim.min) googleFail("TOO_FEW", { field: base, params: { min: lim.min, thing: lim.min === 1 ? labels.one : labels.many } });
  if (list.length > lim.max) googleFail("TOO_MANY", { field: base, params: { max: lim.max, thing: labels.many } });
  const seen = new Map<string, number>();
  list.forEach((t, i) => {
    const f = `${base}.${i}.text`;
    const text = t.text.trim();
    if (!text) googleFail("EMPTY", { field: f });
    if (opts.dynamic) checkDynamicSyntax(text, f);
    const len = opts.dynamic ? displayTextLength(text) : textLength(text);
    if (len > lim.maxChars) googleFail("ASSET_TEXT_TOO_LONG", { field: f, params: { field: labels.one.replace(/^./, (c) => c.toUpperCase()), max: lim.maxChars } });
    if (t.pinnedField !== null) {
      if (!opts.pins?.includes(t.pinnedField)) googleFail("PIN_INVALID", { field: `${base}.${i}.pinnedField` });
    }
    if (opts.unique !== false) {
      const k = text.toLowerCase().replace(/\s+/g, " ");
      if (seen.has(k)) googleFail("DUPLICATE_HEADLINE", { field: f, message: `${labels.many.replace(/^./, (c) => c.toUpperCase())} must be unique` });
      seen.set(k, i);
    }
    t.text = text;
  });
  return list;
}

const optText = (v: string | null | undefined, max: number, field: string): string | null => (v === null || v === undefined || v.trim() === "" ? null : checkText(v, max, field));

function checkColor(v: string | null | undefined, field: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (!/^#[0-9A-Fa-f]{6}$/.test(v)) googleFail("INVALID_VALUE", { field, message: "Enter a hex color like #3B49B8" });
  return v.toUpperCase();
}

function checkCta(v: string | null | undefined, field: string, maxChars?: number): string | null {
  if (v === null || v === undefined || v === "" || v === "Automated") return null;
  if (maxChars !== undefined) return checkText(v, maxChars, field);
  if (!(CALLS_TO_ACTION as readonly string[]).includes(v)) googleFail("INVALID_VALUE", { field, message: `Choose a call to action: ${CALLS_TO_ACTION.join(", ")}` });
  return v;
}

// ---------------------------------------------------------------------------------------------
// Creative references
// ---------------------------------------------------------------------------------------------

interface ResolvedImages {
  byField: Map<GoogleAssetFieldType, string[]>;
  created: GoogleAsset[];
}

export function resolveImages(draft: SimState, ctx: Ctx, customerId: string, refs: ImageRef[] | undefined, base: string, allowGif: boolean): ResolvedImages {
  const byField = new Map<GoogleAssetFieldType, string[]>();
  const created: GoogleAsset[] = [];
  (refs ?? []).forEach((r, i) => {
    const f = `${base}.${i}`;
    let id: string;
    if (r.assetId) id = checkImageAsset(draft, customerId, r.assetId, r.fieldType, `${f}.assetId`, allowGif).id;
    else if (r.image) {
      checkImage(r.image as never, `${f}.image`, FIELD_IMAGE_SPECS[r.fieldType], allowGif);
      const a = createImageAsset(draft, ctx, customerId, r.image as never, r.name ?? null);
      created.push(a);
      id = a.id;
    } else return googleFail("REQUIRED", { field: `${f}.assetId`, message: "Select an image or upload one" });
    const list = byField.get(r.fieldType) ?? [];
    if (!list.includes(id)) list.push(id);
    byField.set(r.fieldType, list);
  });
  return { byField, created };
}

export function resolveVideos(draft: SimState, ctx: Ctx, customerId: string, refs: VideoRef[] | undefined, base: string): Array<GoogleAsset & { data: { type: "YOUTUBE_VIDEO" } }> {
  return (refs ?? []).map((r, i) => {
    const f = `${base}.${i}`;
    if (r.assetId) return checkVideoAsset(draft, customerId, r.assetId, `${f}.assetId`);
    if (!r.youtubeVideoId) return googleFail("REQUIRED", { field: `${f}.youtubeVideoId`, message: "Enter a YouTube video URL" });
    return upsertVideoAsset(draft, ctx, customerId, { youtubeVideoId: r.youtubeVideoId, title: r.title, durationSeconds: r.durationSeconds ?? 30, orientation: r.orientation }, f) as GoogleAsset & { data: { type: "YOUTUBE_VIDEO" } };
  });
}

// ---------------------------------------------------------------------------------------------
// Ad Strength
// ---------------------------------------------------------------------------------------------

/** Count-based Ad Strength for non-RSA formats (RDA, Demand Gen, Video responsive, App). Sim model. */
function countStrength(parts: Array<{ have: number; want: number; item: string; weight: number }>): { strength: GoogleAdStrength; actionItems: string[] } {
  let score = 0;
  let total = 0;
  const items: string[] = [];
  for (const p of parts) {
    total += p.weight;
    score += p.weight * Math.min(1, p.have / p.want);
    if (p.have < p.want) items.push(p.item);
  }
  const s = total ? score / total : 0;
  const t = PMAX_AD_STRENGTH_MODEL.thresholds;
  const strength: GoogleAdStrength = s >= t.EXCELLENT ? "EXCELLENT" : s >= t.GOOD ? "GOOD" : s >= t.AVERAGE ? "AVERAGE" : "POOR";
  return { strength, actionItems: items };
}

/** Recompute Ad Strength of the RSAs in an ad group (keyword changes affect "Include popular keywords"). */
export function recomputeRsaStrength(draft: SimState, adGroupId: string): void {
  const kws = keywordsOf(draft, adGroupId).filter((k) => k.status === "ENABLED").map((k) => (k.target.kind === "KEYWORD" ? k.target.text : ""));
  for (const a of adsOf(draft, adGroupId)) {
    if (a.type !== "RESPONSIVE_SEARCH_AD") continue;
    const r = rsaAdStrength(a, kws);
    a.adStrength = r.strength;
    a.adStrengthActionItems = r.actionItems;
  }
}

// ---------------------------------------------------------------------------------------------
// Ad building
// ---------------------------------------------------------------------------------------------

export interface BuildAdOptions {
  exempt?: string[];
  replacedAdId?: string | null;
  status?: "ENABLED" | "PAUSED";
  mode?: "create" | "edit";
}

export interface BuiltAd {
  ad: GoogleAd;
  warnings: string[];
}

const allowedAdTypes = (g: GoogleAdGroup, c: GoogleCampaign): GoogleAdType[] => {
  if (g.type === "SEARCH_DYNAMIC_ADS") return ["DYNAMIC_SEARCH_AD"];
  if (g.type === "SHOPPING_PRODUCT_ADS") return ["SHOPPING_PRODUCT_AD"];
  return subtypeSpec(c.type, c.subtype)?.adTypes ?? [];
};

const AD_FORMAT: Partial<Record<GoogleAdType, string>> = {
  RESPONSIVE_SEARCH_AD: "responsive_search_ad",
  DYNAMIC_SEARCH_AD: "dynamic_search_ad",
  RESPONSIVE_DISPLAY_AD: "responsive_display_ad",
  DEMAND_GEN_MULTI_ASSET_AD: "demand_gen",
  DEMAND_GEN_CAROUSEL_AD: "demand_gen",
  DEMAND_GEN_VIDEO_RESPONSIVE_AD: "demand_gen",
  DEMAND_GEN_PRODUCT_AD: "demand_gen",
  SHOPPING_PRODUCT_AD: "shopping",
};

/** Validate, review and store a new ad in an ad group. Field errors are relative to the ad payload. */
export function buildAd(draft: SimState, ctx: Ctx, g: GoogleAdGroup, c: GoogleCampaign, input: AdInput, opts: BuildAdOptions = {}): BuiltAd {
  const warnings: string[] = [];
  if (input.type === "EXPANDED_TEXT_AD" || input.headlinePart1 !== undefined || input.headlinePart2 !== undefined) googleFail("EXPANDED_TEXT_AD_DEPRECATED", { field: "type" });
  if (input.type === "CALL_AD" || input.phoneNumber !== undefined) googleFail("CALL_AD_DEPRECATED", { field: input.type === "CALL_AD" ? "type" : "phoneNumber" });
  const type = input.type as Exclude<GoogleAdType, "EXPANDED_TEXT_AD" | "CALL_AD">;
  if (!allowedAdTypes(g, c).includes(type)) googleFail("AD_TYPE_NOT_ALLOWED", { field: "type" });
  const cid = c.customerId;
  const status = opts.status ?? "ENABLED";

  // RSA limit: up to 3 enabled RSAs per ad group.
  if (type === "RESPONSIVE_SEARCH_AD" && status === "ENABLED") {
    const enabled = adsOf(draft, g.id).filter((a) => a.type === "RESPONSIVE_SEARCH_AD" && a.status === "ENABLED" && a.id !== opts.replacedAdId);
    if (enabled.length >= RSA_LIMITS.enabledPerAdGroup) googleFail("RSA_LIMIT");
  }

  const needsUrl = !["DYNAMIC_SEARCH_AD", "SHOPPING_PRODUCT_AD", "APP_AD", "APP_ENGAGEMENT_AD", "APP_PRE_REGISTRATION_AD", "IN_FEED_VIDEO_AD"].includes(type);
  const finalUrls = type === "DYNAMIC_SEARCH_AD" || type === "SHOPPING_PRODUCT_AD" ? [] : checkUrls(input.finalUrls, "finalUrls", needsUrl);
  if (finalUrls.length > 1) googleFail("TOO_MANY", { field: "finalUrls", params: { max: 1, thing: "final URL" } });
  const finalMobileUrls = checkUrls(input.finalMobileUrls, "finalMobileUrls", false);
  const trackingTemplate = checkTrackingTemplate(input.trackingTemplate);
  const finalUrlSuffix = checkFinalUrlSuffix(input.finalUrlSuffix);
  const allowGif = (IMAGE_FILE_RULES.gifAllowedFor as readonly string[]).includes(type);

  const id = googleId(ctx, "ad");
  const base = {
    id,
    customerId: cid,
    campaignId: c.id,
    adGroupId: g.id,
    status,
    name: input.name?.trim() || null,
    finalUrls,
    finalMobileUrls,
    trackingTemplate,
    finalUrlSuffix,
    policy: null as never,
    adStrength: "UNSPECIFIED" as GoogleAdStrength,
    adStrengthActionItems: [] as string[],
    labelIds: [] as string[],
    replacedAdId: opts.replacedAdId ?? null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };

  let ad: GoogleAd;
  const review: Parameters<typeof runReview>[4] = { entity: "ad", adFormat: AD_FORMAT[type] ?? "video", finalUrl: finalUrls[0] ?? null };
  const creatives: Array<{ id: string; type: "image" | "video" }> = [];
  const textAssetIds: { headlines: string[]; descriptions: string[]; longHeadlines: string[] } = { headlines: [], descriptions: [], longHeadlines: [] };
  const asText = (list: Array<{ text: string; pinnedField: string | null }>): AdTextAsset[] => list.map((t) => ({ text: t.text, pinnedField: null }));
  const imagesOf = (r: ResolvedImages, ...fields: GoogleAssetFieldType[]) => fields.flatMap((f) => r.byField.get(f) ?? []);

  switch (type) {
    case "RESPONSIVE_SEARCH_AD": {
      const h = textList(input.headlines, RSA_LIMITS.headlines, "headlines", { one: "headline", many: "headlines" }, { dynamic: true, pins: RSA_LIMITS.headlinePins });
      const d = textList(input.descriptions, RSA_LIMITS.descriptions, "descriptions", { one: "description", many: "descriptions" }, { dynamic: true, pins: RSA_LIMITS.descriptionPins });
      const path1 = input.path1?.trim() || null;
      const path2 = input.path2?.trim() || null;
      for (const [k, v] of [["path1", path1], ["path2", path2]] as const) {
        if (v === null) continue;
        if (displayTextLength(v) > RSA_LIMITS.pathMaxChars) googleFail("PATH_TOO_LONG", { field: k });
        if (/[/\s]/.test(v)) googleFail("INVALID_VALUE", { field: k, message: "Paths can't contain spaces or slashes" });
        checkDynamicSyntax(v, k);
      }
      if (path2 && !path1) googleFail("PATH2_WITHOUT_PATH1", { field: "path2" });
      const pinnedPositions = new Set(h.map((x) => x.pinnedField).filter(Boolean));
      if (RSA_LIMITS.headlinePins.every((p) => pinnedPositions.has(p)) && h.some((x) => !x.pinnedField)) warnings.push("Unpinned headlines won't show because every headline position is pinned.");
      if ((pinnedPositions.size || d.some((x) => x.pinnedField)) && c.search?.aiMax.enabled && c.search.aiMax.finalUrlExpansion) warnings.push("Pinned assets are ignored when Final URL expansion is on.");
      const headlines: AdTextAsset<RsaHeadlinePin>[] = h.map((x) => ({ text: x.text, pinnedField: x.pinnedField as RsaHeadlinePin | null, assetId: upsertTextAsset(draft, ctx, cid, x.text).id, performanceLabel: "PENDING" }));
      const descriptions: AdTextAsset<RsaDescriptionPin>[] = d.map((x) => ({ text: x.text, pinnedField: x.pinnedField as RsaDescriptionPin | null, assetId: upsertTextAsset(draft, ctx, cid, x.text).id, performanceLabel: "PENDING" }));
      textAssetIds.headlines = headlines.map((x) => x.assetId!);
      textAssetIds.descriptions = descriptions.map((x) => x.assetId!);
      const rsa: GoogleResponsiveSearchAd = { ...base, type, headlines, descriptions, path1, path2, generatedHeadlines: [], generatedDescriptions: [] };
      const kws = keywordsOf(draft, g.id).filter((k) => k.status === "ENABLED").map((k) => (k.target.kind === "KEYWORD" ? k.target.text : ""));
      const st = rsaAdStrength(rsa, kws);
      rsa.adStrength = st.strength;
      rsa.adStrengthActionItems = st.actionItems;
      Object.assign(review, { headlines: h.map((x) => x.text), descriptions: d.map((x) => x.text), displayPaths: [path1 ?? "", path2 ?? ""].filter(Boolean) });
      ad = rsa;
      break;
    }
    case "DYNAMIC_SEARCH_AD": {
      if (!c.search?.dynamicSearchAds) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "type", params: { entity: "campaign" }, message: "Add a website domain in Dynamic Search Ads settings to create dynamic search ads" });
      const description = checkText(input.description ?? "", 90, "description", "DESCRIPTION_TOO_LONG");
      const description2 = optText(input.description2, 90, "description2");
      Object.assign(review, { descriptions: [description, ...(description2 ? [description2] : [])] });
      ad = { ...base, type, description, description2 };
      break;
    }
    case "SHOPPING_PRODUCT_AD":
      ad = { ...base, type };
      break;
    case "RESPONSIVE_DISPLAY_AD": {
      const headlines = textList(input.headlines, RDA_LIMITS.headlines, "headlines", { one: "headline", many: "headlines" });
      if (!input.longHeadline) googleFail("REQUIRED", { field: "longHeadline", message: "Add a long headline" });
      const longHeadline = toText(input.longHeadline);
      longHeadline.text = checkText(longHeadline.text, RDA_LIMITS.longHeadline.maxChars, "longHeadline.text", "ASSET_TEXT_TOO_LONG");
      const descriptions = textList(input.descriptions, RDA_LIMITS.descriptions, "descriptions", { one: "description", many: "descriptions" });
      const businessName = checkText(input.businessName ?? "", RDA_LIMITS.businessNameMaxChars, "businessName", "ASSET_TEXT_TOO_LONG");
      const imgs = resolveImages(draft, ctx, cid, input.images, "images", true);
      const landscape = imagesOf(imgs, "MARKETING_IMAGE");
      const square = imagesOf(imgs, "SQUARE_MARKETING_IMAGE");
      const portrait = imagesOf(imgs, "PORTRAIT_MARKETING_IMAGE");
      if (landscape.length < 1) googleFail("TOO_FEW", { field: "images", params: { min: 1, thing: "landscape image (1.91:1)" } });
      if (square.length < 1) googleFail("TOO_FEW", { field: "images", params: { min: 1, thing: "square image (1:1)" } });
      if (landscape.length + square.length + portrait.length > RDA_LIMITS.images.max) googleFail("TOO_MANY", { field: "images", params: { max: RDA_LIMITS.images.max, thing: "images" } });
      const logos = imagesOf(imgs, "LOGO");
      const landscapeLogos = imagesOf(imgs, "LANDSCAPE_LOGO");
      if (logos.length + landscapeLogos.length > RDA_LIMITS.logos.max) googleFail("TOO_MANY", { field: "images", params: { max: RDA_LIMITS.logos.max, thing: "logos" } });
      const vids = resolveVideos(draft, ctx, cid, input.videos, "videos");
      if (vids.length > RDA_LIMITS.videos.max) googleFail("TOO_MANY", { field: "videos", params: { max: RDA_LIMITS.videos.max, thing: "videos" } });
      const mainColor = checkColor(input.mainColor, "mainColor");
      const accentColor = checkColor(input.accentColor, "accentColor");
      if ((mainColor === null) !== (accentColor === null)) googleFail("REQUIRED", { field: mainColor === null ? "mainColor" : "accentColor", message: "Set both a main color and an accent color" });
      const st = countStrength([
        { have: headlines.length, want: 5, item: "Add more headlines", weight: 0.25 },
        { have: descriptions.length, want: 5, item: "Add more descriptions", weight: 0.2 },
        { have: landscape.length + square.length + portrait.length, want: 5, item: "Add more images", weight: 0.35 },
        { have: logos.length, want: 1, item: "Add a logo", weight: 0.1 },
        { have: vids.length, want: 1, item: "Add a video", weight: 0.1 },
      ]);
      ad = {
        ...base,
        type,
        marketingImageAssetIds: landscape,
        squareMarketingImageAssetIds: square,
        portraitMarketingImageAssetIds: portrait,
        logoImageAssetIds: landscapeLogos,
        squareLogoImageAssetIds: logos,
        youtubeVideoAssetIds: vids.map((v) => v.id),
        headlines: asText(headlines),
        longHeadline: { text: longHeadline.text, pinnedField: null },
        descriptions: asText(descriptions),
        businessName,
        callToActionText: checkCta(input.callToActionText, "callToActionText"),
        mainColor,
        accentColor,
        allowFlexibleColor: input.allowFlexibleColor ?? true,
        formatSetting: input.formatSetting ?? "ALL_FORMATS",
        adStrength: st.strength,
        adStrengthActionItems: st.actionItems,
      };
      creatives.push(...[...landscape, ...square, ...portrait, ...logos, ...landscapeLogos].map((i) => ({ id: i, type: "image" as const })), ...vids.map((v) => ({ id: v.id, type: "video" as const })));
      Object.assign(review, { headlines: headlines.map((x) => x.text), longHeadlines: [longHeadline.text], descriptions: descriptions.map((x) => x.text), businessName });
      break;
    }
    case "VIDEO_RESPONSIVE_AD": {
      const L = VIDEO_AD_LIMITS.responsive;
      const vids = resolveVideos(draft, ctx, cid, input.videos, "videos");
      if (vids.length < 1) googleFail("TOO_FEW", { field: "videos", params: { min: 1, thing: "video" } });
      if (vids.length > 5) googleFail("TOO_MANY", { field: "videos", params: { max: 5, thing: "videos" } });
      const headlines = textList(input.headlines, L.headlines, "headlines", { one: "headline", many: "headlines" });
      const longHeadlines = textList(input.longHeadlines, L.longHeadlines, "longHeadlines", { one: "long headline", many: "long headlines" });
      const descriptions = textList(input.descriptions, L.descriptions, "descriptions", { one: "description", many: "descriptions" });
      const ctas = (input.callToActions ?? []).map((x, i) => checkText(x, L.callToActionMaxChars, `callToActions.${i}`));
      const st = countStrength([
        { have: headlines.length, want: 5, item: "Add more headlines", weight: 0.3 },
        { have: longHeadlines.length, want: 5, item: "Add more long headlines", weight: 0.2 },
        { have: descriptions.length, want: 5, item: "Add more descriptions", weight: 0.2 },
        { have: vids.length, want: 3, item: "Add more videos", weight: 0.3 },
      ]);
      ad = {
        ...base,
        type,
        youtubeVideoAssetIds: vids.map((v) => v.id),
        companionBannerAssetId: input.companionBannerAssetId ?? null,
        callToAction: ctas[0] ?? null,
        displayUrl: input.displayUrl ?? null,
        headlines: asText(headlines),
        longHeadlines: asText(longHeadlines),
        descriptions: asText(descriptions),
        callToActions: ctas,
        adStrength: st.strength,
        adStrengthActionItems: st.actionItems,
      };
      creatives.push(...vids.map((v) => ({ id: v.id, type: "video" as const })));
      Object.assign(review, { headlines: headlines.map((x) => x.text), longHeadlines: longHeadlines.map((x) => x.text), descriptions: descriptions.map((x) => x.text) });
      break;
    }
    case "IN_STREAM_VIDEO_AD":
    case "NON_SKIPPABLE_VIDEO_AD":
    case "BUMPER_AD":
    case "IN_FEED_VIDEO_AD": {
      const vids = resolveVideos(draft, ctx, cid, input.videos, "videos");
      if (vids.length !== 1) googleFail(vids.length ? "TOO_MANY" : "TOO_FEW", { field: "videos", params: { min: 1, max: 1, thing: "video" } });
      const v = vids[0]!;
      const dur = v.data.durationSeconds;
      if (type === "BUMPER_AD" && dur > VIDEO_AD_LIMITS.bumperMaxSeconds) googleFail("INVALID_VALUE", { field: "videos.0", message: `Bumper ads use videos of ${VIDEO_AD_LIMITS.bumperMaxSeconds} seconds or less` });
      if (type === "NON_SKIPPABLE_VIDEO_AD") {
        if (dur > VIDEO_AD_LIMITS.nonSkippableMaxSecondsCtv) googleFail("INVALID_VALUE", { field: "videos.0", message: `Non-skippable in-stream ads use videos of ${VIDEO_AD_LIMITS.nonSkippableMaxSeconds} seconds or less (${VIDEO_AD_LIMITS.nonSkippableMaxSecondsCtv} on TV screens)` });
        if (dur > VIDEO_AD_LIMITS.nonSkippableMaxSeconds) warnings.push(`Videos longer than ${VIDEO_AD_LIMITS.nonSkippableMaxSeconds} seconds can only show on TV screens.`);
      }
      const common = { ...base, youtubeVideoAssetIds: [v.id], companionBannerAssetId: input.companionBannerAssetId ?? null, callToAction: type === "IN_FEED_VIDEO_AD" ? null : optText(input.callToAction, VIDEO_AD_LIMITS.responsive.callToActionMaxChars, "callToAction"), displayUrl: input.displayUrl ?? null };
      if (type === "IN_FEED_VIDEO_AD") {
        const headline = checkText(input.headline ?? "", VIDEO_AD_LIMITS.inFeed.headlineMaxChars, "headline", "ASSET_TEXT_TOO_LONG");
        const description1 = checkText(input.description1 ?? "", VIDEO_AD_LIMITS.inFeed.descriptionLineMaxChars, "description1", "ASSET_TEXT_TOO_LONG");
        const description2 = optText(input.description2, VIDEO_AD_LIMITS.inFeed.descriptionLineMaxChars, "description2");
        ad = { ...common, type, headline, description1, description2, thumbnail: input.thumbnail ?? "DEFAULT" };
        Object.assign(review, { headlines: [headline], descriptions: [description1, ...(description2 ? [description2] : [])] });
      } else ad = { ...common, type } as GoogleAd;
      creatives.push({ id: v.id, type: "video" });
      break;
    }
    case "DEMAND_GEN_MULTI_ASSET_AD":
    case "DEMAND_GEN_VIDEO_RESPONSIVE_AD":
    case "DEMAND_GEN_PRODUCT_AD": {
      const L = DEMAND_GEN_LIMITS;
      if (type === "DEMAND_GEN_PRODUCT_AD" && !c.demandGen?.merchant) googleFail("MISSING_SHOPPING_SETTING", { field: "type", message: "Link a Merchant Center product feed in campaign settings to create product ads" });
      const headlines = textList(input.headlines, type === "DEMAND_GEN_PRODUCT_AD" ? { ...L.headlines, min: 0 } : L.headlines, "headlines", { one: "headline", many: "headlines" });
      const descriptions = textList(input.descriptions, type === "DEMAND_GEN_PRODUCT_AD" ? { ...L.descriptions, min: 0 } : L.descriptions, "descriptions", { one: "description", many: "descriptions" });
      const businessName = checkText(input.businessName ?? "", L.businessNameMaxChars, "businessName", "ASSET_TEXT_TOO_LONG");
      const imgs = resolveImages(draft, ctx, cid, input.images, "images", allowGif);
      const logos = imagesOf(imgs, "LOGO");
      if (logos.length < L.logos.min) googleFail("TOO_FEW", { field: "images", params: { min: 1, thing: "logo" } });
      if (logos.length > L.logos.max) googleFail("TOO_MANY", { field: "images", params: { max: L.logos.max, thing: "logos" } });
      const breadcrumb1 = optText(input.breadcrumb1, L.breadcrumbMaxChars, "breadcrumb1");
      const breadcrumb2 = optText(input.breadcrumb2, L.breadcrumbMaxChars, "breadcrumb2");
      const dg = { ...base, businessName, logoImageAssetIds: logos, callToActionText: checkCta(input.callToActionText, "callToActionText"), headlines: asText(headlines), descriptions: asText(descriptions), breadcrumb1, breadcrumb2 };
      if (type === "DEMAND_GEN_MULTI_ASSET_AD") {
        const landscape = imagesOf(imgs, "MARKETING_IMAGE");
        const square = imagesOf(imgs, "SQUARE_MARKETING_IMAGE");
        const portrait = imagesOf(imgs, "PORTRAIT_MARKETING_IMAGE");
        const tall = imagesOf(imgs, "TALL_PORTRAIT_MARKETING_IMAGE");
        const n = landscape.length + square.length + portrait.length + tall.length;
        if (n < L.images.min) googleFail("TOO_FEW", { field: "images", params: { min: 1, thing: "image" } });
        if (n > L.images.max) googleFail("TOO_MANY", { field: "images", params: { max: L.images.max, thing: "images" } });
        const st = countStrength([
          { have: headlines.length, want: 5, item: "Add more headlines", weight: 0.25 },
          { have: descriptions.length, want: 5, item: "Add more descriptions", weight: 0.2 },
          { have: n, want: 6, item: "Add more images", weight: 0.4 },
          { have: Math.min(1, landscape.length) + Math.min(1, square.length) + Math.min(1, portrait.length), want: 3, item: "Add images in more aspect ratios", weight: 0.15 },
        ]);
        ad = { ...dg, type, marketingImageAssetIds: landscape, squareMarketingImageAssetIds: square, portraitMarketingImageAssetIds: portrait, tallPortraitMarketingImageAssetIds: tall, adStrength: st.strength, adStrengthActionItems: st.actionItems };
        creatives.push(...[...landscape, ...square, ...portrait, ...tall, ...logos].map((i) => ({ id: i, type: "image" as const })));
      } else if (type === "DEMAND_GEN_VIDEO_RESPONSIVE_AD") {
        const vids = resolveVideos(draft, ctx, cid, input.videos, "videos");
        if (vids.length < L.videos.min) googleFail("TOO_FEW", { field: "videos", params: { min: 1, thing: "video" } });
        if (vids.length > L.videos.max) googleFail("TOO_MANY", { field: "videos", params: { max: L.videos.max, thing: "videos" } });
        const longHeadlines = textList(input.longHeadlines, L.longHeadlines, "longHeadlines", { one: "long headline", many: "long headlines" });
        const st = countStrength([
          { have: headlines.length, want: 5, item: "Add more headlines", weight: 0.25 },
          { have: longHeadlines.length, want: 5, item: "Add more long headlines", weight: 0.15 },
          { have: descriptions.length, want: 5, item: "Add more descriptions", weight: 0.2 },
          { have: vids.length, want: 3, item: "Add more videos", weight: 0.4 },
        ]);
        ad = { ...dg, type, youtubeVideoAssetIds: vids.map((v) => v.id), longHeadlines: asText(longHeadlines), adStrength: st.strength, adStrengthActionItems: st.actionItems };
        creatives.push(...vids.map((v) => ({ id: v.id, type: "video" as const })));
        Object.assign(review, { longHeadlines: longHeadlines.map((x) => x.text) });
      } else {
        ad = { ...dg, type };
      }
      Object.assign(review, { headlines: headlines.map((x) => x.text), descriptions: descriptions.map((x) => x.text), businessName });
      break;
    }
    case "DEMAND_GEN_CAROUSEL_AD": {
      const L = DEMAND_GEN_LIMITS;
      const headline = checkText(input.headline ?? "", L.headlines.maxChars, "headline", "ASSET_TEXT_TOO_LONG");
      const description = checkText(input.description ?? "", L.descriptions.maxChars, "description", "ASSET_TEXT_TOO_LONG");
      const businessName = checkText(input.businessName ?? "", L.businessNameMaxChars, "businessName", "ASSET_TEXT_TOO_LONG");
      const imgs = resolveImages(draft, ctx, cid, input.images, "images", false);
      const logo = imagesOf(imgs, "LOGO")[0] ?? null;
      if (!logo) googleFail("TOO_FEW", { field: "images", params: { min: 1, thing: "logo" } });
      const cardsIn = input.cards ?? [];
      if (cardsIn.length < L.carouselCards.min) googleFail("TOO_FEW", { field: "cards", params: { min: L.carouselCards.min, thing: "cards" } });
      if (cardsIn.length > L.carouselCards.max) googleFail("TOO_MANY", { field: "cards", params: { max: L.carouselCards.max, thing: "cards" } });
      const cards = cardsIn.map((card, i) => {
        const f = `cards.${i}`;
        const h = checkText(card.headline, L.carouselCards.headlineMaxChars, `${f}.headline`, "ASSET_TEXT_TOO_LONG");
        const url = checkUrl(card.finalUrl, `${f}.finalUrl`);
        if (!card.image) googleFail("REQUIRED", { field: `${f}.image`, message: "Add an image to each card" });
        const r = resolveImages(draft, ctx, cid, [card.image], `${f}.image`, false);
        const one = (k: GoogleAssetFieldType) => r.byField.get(k)?.[0] ?? null;
        const ids = [one("MARKETING_IMAGE"), one("SQUARE_MARKETING_IMAGE"), one("PORTRAIT_MARKETING_IMAGE")];
        if (ids.every((x) => x === null)) googleFail("INVALID_VALUE", { field: `${f}.image.fieldType`, message: "Carousel cards use landscape, square or portrait images" });
        creatives.push(...ids.filter((x): x is string => !!x).map((x) => ({ id: x, type: "image" as const })));
        return { headline: h, marketingImageAssetId: ids[0]!, squareMarketingImageAssetId: ids[1]!, portraitMarketingImageAssetId: ids[2]!, finalUrl: url, callToActionText: checkCta(card.callToActionText, `${f}.callToActionText`) };
      });
      ad = { ...base, type, businessName, logoImageAssetId: logo, headline, description, callToActionText: checkCta(input.callToActionText, "callToActionText"), cards, adStrength: cards.length >= 5 ? "GOOD" : "AVERAGE", adStrengthActionItems: cards.length >= 5 ? [] : ["Add more cards"] };
      Object.assign(review, { headlines: [headline, ...cards.map((x) => x.headline)], descriptions: [description], businessName });
      break;
    }
    case "APP_AD":
    case "APP_ENGAGEMENT_AD":
    case "APP_PRE_REGISTRATION_AD": {
      const L = APP_AD_LIMITS;
      const headlines = textList(input.headlines, L.headlines, "headlines", { one: "headline", many: "headlines" });
      const descriptions = textList(input.descriptions, L.descriptions, "descriptions", { one: "description", many: "descriptions" });
      const imgs = resolveImages(draft, ctx, cid, input.images, "images", false);
      const images = [...imgs.byField.values()].flat();
      if (images.length > L.images.max) googleFail("TOO_MANY", { field: "images", params: { max: L.images.max, thing: "images" } });
      const vids = resolveVideos(draft, ctx, cid, input.videos, "videos");
      if (vids.length > L.videos.max) googleFail("TOO_MANY", { field: "videos", params: { max: L.videos.max, thing: "videos" } });
      const html5 = (input.html5AssetIds ?? []).map((aid, i) => {
        const a = draft.google.assets[aid];
        if (!a || a.customerId !== cid || a.type !== "MEDIA_BUNDLE") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "HTML5 asset" }, field: `html5AssetIds.${i}` });
        return aid;
      });
      if (html5.length > L.html5.max) googleFail("TOO_MANY", { field: "html5AssetIds", params: { max: L.html5.max, thing: "HTML5 assets" } });
      const st = countStrength([
        { have: headlines.length, want: 5, item: "Add more headlines", weight: 0.25 },
        { have: descriptions.length, want: 5, item: "Add more descriptions", weight: 0.2 },
        { have: images.length, want: 4, item: "Add more images", weight: 0.25 },
        { have: vids.length, want: 2, item: "Add more videos", weight: 0.3 },
      ]);
      ad = { ...base, type, headlines: asText(headlines), descriptions: asText(descriptions), imageAssetIds: images, youtubeVideoAssetIds: vids.map((v) => v.id), html5AssetIds: html5, adStrength: st.strength, adStrengthActionItems: st.actionItems };
      creatives.push(...images.map((i) => ({ id: i, type: "image" as const })), ...vids.map((v) => ({ id: v.id, type: "video" as const })));
      Object.assign(review, { headlines: headlines.map((x) => x.text), descriptions: descriptions.map((x) => x.text) });
      break;
    }
  }

  // Policy: editorial issues are caught at submit; everything else is reviewed asynchronously.
  review.creatives = creatives.map((cr) => ({ id: cr.id, type: cr.type }));
  // Ad customizer tokens go to review as typed: the Google policy rules read their default text (policy/rules-google.ts).
  const outcome = runReview(draft, ctx, cid, id, review, opts.mode ?? "create");
  assertNoSubmitTimeFindings(outcome, opts.exempt);
  ad.policy = policyFromOutcome(outcome, ctx.now);
  // Per-asset verdicts for RSA text assets (Assets table shows Approved / Disapproved per headline).
  for (const [kind, ids] of Object.entries(textAssetIds) as Array<[string, string[]]>) {
    ids.forEach((assetId, i) => {
      const asset = draft.google.assets[assetId];
      if (!asset) return;
      const r = outcome.assetResults.find((x) => x.field === `${kind}[${i}]`);
      if (asset.policy.reviewStatus === "REVIEWED" && asset.policy.approvalStatus === "APPROVED" && (!r || r.decision === "approved")) return;
      asset.policy = policyForAssetResult(outcome, r, ctx.now);
    });
  }
  for (const cr of creatives) {
    const asset = draft.google.assets[cr.id];
    if (asset && asset.policy.reviewCompletesAt === null && asset.policy.reviewStatus === "REVIEW_IN_PROGRESS") asset.policy = policyForAssetResult(outcome, outcome.assetResults.find((x) => x.assetId === cr.id), ctx.now);
  }
  draft.google.ads[id] = ad;
  return { ad, warnings };
}

const AD_TYPE_LABEL: Record<GoogleAdType, string> = {
  RESPONSIVE_SEARCH_AD: "Responsive search ad",
  EXPANDED_TEXT_AD: "Expanded text ad",
  CALL_AD: "Call ad",
  DYNAMIC_SEARCH_AD: "Dynamic search ad",
  RESPONSIVE_DISPLAY_AD: "Responsive display ad",
  SHOPPING_PRODUCT_AD: "Product shopping ad",
  VIDEO_RESPONSIVE_AD: "Video responsive ad",
  IN_STREAM_VIDEO_AD: "Skippable in-stream ad",
  NON_SKIPPABLE_VIDEO_AD: "Non-skippable in-stream ad",
  BUMPER_AD: "Bumper ad",
  IN_FEED_VIDEO_AD: "In-feed video ad",
  DEMAND_GEN_MULTI_ASSET_AD: "Demand Gen image ad",
  DEMAND_GEN_CAROUSEL_AD: "Demand Gen carousel ad",
  DEMAND_GEN_VIDEO_RESPONSIVE_AD: "Demand Gen video ad",
  DEMAND_GEN_PRODUCT_AD: "Demand Gen product ad",
  APP_AD: "App ad",
  APP_ENGAGEMENT_AD: "App engagement ad",
  APP_PRE_REGISTRATION_AD: "App pre-registration ad",
};
export const adTypeLabel = (t: GoogleAdType): string => AD_TYPE_LABEL[t];

/** Turn a stored ad back into an editable payload (for ad.update merges). */
export function adToInput(a: GoogleAd): AdInput {
  const src = a as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { type: a.type, name: a.name, finalUrls: a.finalUrls, finalMobileUrls: a.finalMobileUrls, trackingTemplate: a.trackingTemplate, finalUrlSuffix: a.finalUrlSuffix };
  const textArr = (k: string) => (Array.isArray(src[k]) ? (src[k] as AdTextAsset<string>[]).map((x) => ({ text: x.text, pinnedField: x.pinnedField })) : undefined);
  for (const k of ["headlines", "descriptions", "longHeadlines"]) if (src[k] !== undefined) out[k] = textArr(k);
  if (src.longHeadline) out.longHeadline = { text: (src.longHeadline as AdTextAsset).text };
  for (const k of ["path1", "path2", "description", "description2", "headline", "description1", "thumbnail", "businessName", "callToActionText", "callToAction", "callToActions", "displayUrl", "breadcrumb1", "breadcrumb2", "mainColor", "accentColor", "allowFlexibleColor", "formatSetting", "companionBannerAssetId", "html5AssetIds"])
    if (src[k] !== undefined) out[k] = src[k];
  const images: ImageRef[] = [];
  const push = (k: string, fieldType: ImageRef["fieldType"]) => {
    const v = src[k];
    if (Array.isArray(v)) for (const id of v as string[]) images.push({ fieldType, assetId: id });
    else if (typeof v === "string") images.push({ fieldType, assetId: v });
  };
  push("marketingImageAssetIds", "MARKETING_IMAGE");
  push("squareMarketingImageAssetIds", "SQUARE_MARKETING_IMAGE");
  push("portraitMarketingImageAssetIds", "PORTRAIT_MARKETING_IMAGE");
  push("tallPortraitMarketingImageAssetIds", "TALL_PORTRAIT_MARKETING_IMAGE");
  push("squareLogoImageAssetIds", "LOGO");
  push("logoImageAssetIds", a.type === "RESPONSIVE_DISPLAY_AD" ? "LANDSCAPE_LOGO" : "LOGO");
  push("logoImageAssetId", "LOGO");
  if (a.type === "APP_AD" || a.type === "APP_ENGAGEMENT_AD" || a.type === "APP_PRE_REGISTRATION_AD") push("imageAssetIds", "SQUARE_MARKETING_IMAGE");
  if (images.length) out.images = images;
  if (Array.isArray(src.youtubeVideoAssetIds)) out.videos = (src.youtubeVideoAssetIds as string[]).map((id) => ({ assetId: id }));
  if (a.type === "DEMAND_GEN_CAROUSEL_AD")
    out.cards = a.cards.map((c) => ({
      headline: c.headline,
      finalUrl: c.finalUrl,
      callToActionText: c.callToActionText,
      image: c.marketingImageAssetId ? { fieldType: "MARKETING_IMAGE", assetId: c.marketingImageAssetId } : c.squareMarketingImageAssetId ? { fieldType: "SQUARE_MARKETING_IMAGE", assetId: c.squareMarketingImageAssetId } : { fieldType: "PORTRAIT_MARKETING_IMAGE", assetId: c.portraitMarketingImageAssetId ?? "" },
    }));
  return out as AdInput;
}

/** Create an ad inside an ad group with change history. Used by ad.create, campaign.create, recommendations. */
export function createAdInternal(draft: SimState, ctx: Ctx, g: GoogleAdGroup, c: GoogleCampaign, input: AdInput, opts: BuildAdOptions = {}): BuiltAd {
  const built = buildAd(draft, ctx, g, c, input, opts);
  const a = built.ad;
  logChange(draft, ctx, {
    customerId: c.customerId,
    resourceType: "AD",
    resourceId: a.id,
    operation: "CREATE",
    campaignId: c.id,
    adGroupId: g.id,
    changedFields: ["type", "status", "finalUrls"],
    oldValue: null,
    newValue: { type: a.type, status: a.status, finalUrls: a.finalUrls },
    summary: opts.replacedAdId ? `${adTypeLabel(a.type)} edited (replaces ad ${opts.replacedAdId})` : `${adTypeLabel(a.type)} created${"headlines" in a && a.headlines.length ? `: ${q(a.headlines[0]!.text)}` : ""}`,
  });
  ctx.ref(a.id);
  g.updatedAt = ctx.now;
  return built;
}

function editableAd(draft: SimState, ctx: Ctx, adId: string, field = "adId"): { ad: GoogleAd; adGroup: GoogleAdGroup; campaign: GoogleCampaign } {
  const ad = draft.google.ads[adId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "ad" }, field });
  const { adGroup, campaign } = editableAdGroup(draft, ctx, ad.adGroupId, field);
  return { ad, adGroup, campaign };
}

/** Edit = create a new ad with the merged fields and remove the old one (Google ads are immutable). */
export function updateAdInternal(draft: SimState, ctx: Ctx, adId: string, patch: Partial<AdInput>, exempt?: string[]): { id: string; replacedAdId: string; warnings: string[]; unchanged?: boolean } {
  const { ad, adGroup, campaign } = editableAd(draft, ctx, adId);
  if (ad.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "ad" }, field: "adId" });
  if (ad.type === "EXPANDED_TEXT_AD") googleFail("EXPANDED_TEXT_AD_DEPRECATED", { field: "adId" });
  if (patch.type !== undefined && patch.type !== ad.type) googleFail("IMMUTABLE_FIELD", { field: "ad.type", params: { entity: "ad" } });
  const current = adToInput(ad);
  const merged = { ...current, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), type: ad.type } as AdInput;
  if (JSON.stringify(normalizeForCompare(current)) === JSON.stringify(normalizeForCompare(merged))) return { id: ad.id, replacedAdId: ad.id, warnings: [], unchanged: true };
  const built = inPath("ad", () => createAdInternal(draft, ctx, adGroup, campaign, merged, { exempt, replacedAdId: ad.id, status: ad.status === "PAUSED" ? "PAUSED" : "ENABLED", mode: "edit" }));
  ad.status = "REMOVED";
  ad.updatedAt = ctx.now;
  built.ad.labelIds = [...ad.labelIds];
  logChange(draft, ctx, { customerId: ad.customerId, resourceType: "AD", resourceId: ad.id, operation: "REMOVE", campaignId: ad.campaignId, adGroupId: ad.adGroupId, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `${adTypeLabel(ad.type)} removed (edited into ad ${built.ad.id})` });
  if (built.ad.type === "RESPONSIVE_SEARCH_AD") recomputeRsaStrength(draft, adGroup.id);
  return { id: built.ad.id, replacedAdId: ad.id, warnings: built.warnings };
}

function normalizeForCompare(i: AdInput): unknown {
  return JSON.parse(JSON.stringify(i, (_k, v) => (v === null ? undefined : v)));
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

export const adCommands = [
  defineCommand({
    type: "google.ad.create",
    description:
      "Create an ad in an ad group. Types: RESPONSIVE_SEARCH_AD (3-15 headlines ≤30, 2-4 descriptions ≤90, path1/path2 ≤15, pins, max 3 enabled per ad group), DYNAMIC_SEARCH_AD, RESPONSIVE_DISPLAY_AD, Demand Gen (multi-asset image, carousel, video, product), Video (responsive, skippable in-stream, non-skippable, bumper, in-feed), App ads and SHOPPING_PRODUCT_AD. Editorial issues (capitalization, punctuation, symbols, phone numbers) are rejected at submit with POLICY_FINDING_ERROR; other policies are reviewed asynchronously (status Under review). Expanded text ads can't be created. Returns {id, adStrength, warnings}.",
    schema: z.object({ adGroupId: zId, ad: zAdInput, status: zStatusEP.default("ENABLED"), exemptPolicyTopics: zExempt }),
    handler(draft, p, ctx) {
      const { adGroup, campaign } = editableAdGroup(draft, ctx, p.adGroupId);
      const built = inPath("ad", () => createAdInternal(draft, ctx, adGroup, campaign, p.ad, { exempt: p.exemptPolicyTopics, status: p.status }));
      return { id: built.ad.id, adStrength: built.ad.adStrength, adStrengthActionItems: built.ad.adStrengthActionItems, warnings: built.warnings, reviewCompletesAt: built.ad.policy.reviewCompletesAt };
    },
  }),
  defineCommand({
    type: "google.ad.update",
    description:
      "Edit an ad. Like Google Ads, saving an edited ad creates a NEW ad (new id, stats start over, fresh policy review) and removes the old one; returns {id, replacedAdId}. Ad type can't change.",
    schema: z.object({ adId: zId, ad: zAdInput.partial(), exemptPolicyTopics: zExempt }),
    handler(draft, p, ctx) {
      return updateAdInternal(draft, ctx, p.adId, p.ad, p.exemptPolicyTopics);
    },
  }),
  defineCommand({
    type: "google.ad.setStatus",
    description: "Enable or pause ads (bulk). Enabling a 4th responsive search ad in an ad group fails (max 3 enabled).",
    schema: z.object({ ids: zIds, status: zStatusEP }),
    handler(draft, p, ctx) {
      const changed: string[] = [];
      p.ids.forEach((id, i) => {
        const { ad, adGroup } = editableAd(draft, ctx, id, `ids.${i}`);
        if (ad.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "ad" }, field: `ids.${i}` });
        if (ad.status === p.status) return;
        if (p.status === "ENABLED" && ad.type === "RESPONSIVE_SEARCH_AD") {
          const enabled = adsOf(draft, adGroup.id).filter((a) => a.type === "RESPONSIVE_SEARCH_AD" && a.status === "ENABLED");
          if (enabled.length >= RSA_LIMITS.enabledPerAdGroup) googleFail("RSA_LIMIT", { field: `ids.${i}` });
        }
        const old = ad.status;
        ad.status = p.status;
        ad.updatedAt = ctx.now;
        changed.push(id);
        logChange(draft, ctx, { customerId: ad.customerId, resourceType: "AD", resourceId: id, operation: "UPDATE", campaignId: ad.campaignId, adGroupId: ad.adGroupId, changedFields: ["status"], oldValue: { status: old }, newValue: { status: p.status }, summary: `Ad status changed from ${old === "ENABLED" ? "Enabled" : "Paused"} to ${p.status === "ENABLED" ? "Enabled" : "Paused"}` });
        ctx.ref(id);
      });
      return { ids: changed };
    },
  }),
  defineCommand({
    type: "google.ad.remove",
    description: "Remove ads (bulk). Removed ads stay visible under 'All' with status Removed and can't be re-enabled.",
    schema: z.object({ ids: zIds }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const { ad } = editableAd(draft, ctx, id, `ids.${i}`);
        if (ad.status === "REMOVED") return;
        const old = ad.status;
        ad.status = "REMOVED";
        ad.updatedAt = ctx.now;
        out.push(id);
        logChange(draft, ctx, { customerId: ad.customerId, resourceType: "AD", resourceId: id, operation: "REMOVE", campaignId: ad.campaignId, adGroupId: ad.adGroupId, changedFields: ["status"], oldValue: { status: old }, newValue: { status: "REMOVED" }, summary: `${adTypeLabel(ad.type)} removed` });
        ctx.ref(id);
      });
      return { ids: out };
    },
  }),
];

export { customerFor };
