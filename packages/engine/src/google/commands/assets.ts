// OWNER: google-commands. Asset library and asset links (formerly "extensions"): text, image, YouTube video, sitelink,
// callout, structured snippet, call, lead form, price, promotion, location, app, page feed, call to action, HTML5.
// Linking at account (CUSTOMER), campaign and ad group level with per-type/per-level rules; each asset is reviewed.
// Rules: spec/assets.ts (ASSET_TYPES, SITELINK_LIMITS, CALLOUT_LIMITS, STRUCTURED_SNIPPET_LIMITS, PRICE_LIMITS,
// PROMOTION_LIMITS, LEAD_FORM_LIMITS), spec/ads.ts (IMAGE_SPECS). Sources: SOURCES.sitelinks, SOURCES.callouts,
// SOURCES.structuredSnippets, SOURCES.imageAssets, SOURCES.callAssets, SOURCES.leadForms, SOURCES.priceAssets,
// SOURCES.promotionAssets. Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { googleFail, googleId, pendingPolicy } from "../model.ts";
import type { GoogleAsset, GoogleAssetData, GoogleAssetFieldType, GoogleAssetLink, GoogleAssetType } from "../types.ts";
import { ASSET_TYPES, CALLOUT_LIMITS, LEAD_FORM_LIMITS, PRICE_LIMITS, PROMOTION_LIMITS, SITELINK_LIMITS, STRUCTURED_SNIPPET_LIMITS } from "../spec/assets.ts";
import { CALLS_TO_ACTION } from "../spec/ads.ts";
import { CAMPAIGN_TYPE_LABEL } from "../spec/campaign-types.ts";
import { ACCOUNT_LIMITS } from "../spec/limits.ts";
import { newAssetLink } from "./pmax.ts";
import {
  assertNoSubmitTimeFindings,
  checkBudgetAmount,
  checkDate,
  checkImage,
  checkText,
  checkUrl,
  checkUrls,
  customerFor,
  editableAdGroup,
  editableCampaign,
  FIELD_IMAGE_SPECS,
  inPath,
  logChange,
  policyFromOutcome,
  runReview,
  type ReviewSubject,
  zDate,
  zExempt,
  zId,
  zIds,
  zSimImage,
  zStatusEP,
} from "./shared.ts";

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

const zDays = z.enum(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]);

export const zAssetData = z.discriminatedUnion("type", [
  z.object({ type: z.literal("TEXT"), text: z.string() }),
  z.object({ type: z.literal("IMAGE"), image: zSimImage }),
  z.object({ type: z.literal("YOUTUBE_VIDEO"), youtubeVideoId: z.string(), title: z.string().default(""), durationSeconds: z.number().positive(), orientation: z.enum(["LANDSCAPE", "SQUARE", "VERTICAL"]).default("LANDSCAPE") }),
  z.object({ type: z.literal("SITELINK"), linkText: z.string(), description1: z.string().nullable().default(null), description2: z.string().nullable().default(null), finalUrls: z.array(z.string()), startDate: zDate.nullable().default(null), endDate: zDate.nullable().default(null) }),
  z.object({ type: z.literal("CALLOUT"), calloutText: z.string(), startDate: zDate.nullable().default(null), endDate: zDate.nullable().default(null) }),
  z.object({ type: z.literal("STRUCTURED_SNIPPET"), header: z.string(), values: z.array(z.string()) }),
  z.object({
    type: z.literal("CALL"),
    countryCode: z.string().default("US"),
    phoneNumber: z.string(),
    callConversionReportingState: z.enum(["DISABLED", "USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION", "USE_RESOURCE_LEVEL_CALL_CONVERSION_ACTION"]).default("USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION"),
    callConversionActionId: z.string().nullable().default(null),
    adScheduleTargets: z.array(z.object({ dayOfWeek: zDays, startHour: z.number().int().min(0).max(23), endHour: z.number().int().min(1).max(24) })).default([]),
  }),
  z.object({
    type: z.literal("LEAD_FORM"),
    businessName: z.string(),
    headline: z.string(),
    description: z.string(),
    callToActionType: z.enum(["LEARN_MORE", "GET_QUOTE", "APPLY_NOW", "SIGN_UP", "CONTACT_US", "SUBSCRIBE", "DOWNLOAD", "BOOK_NOW", "GET_OFFER", "REGISTER", "GET_INFO", "REQUEST_DEMO", "JOIN_NOW", "GET_STARTED"]),
    callToActionDescription: z.string(),
    fields: z.array(z.enum(["FULL_NAME", "FIRST_NAME", "LAST_NAME", "EMAIL", "PHONE_NUMBER", "POSTAL_CODE", "CITY", "REGION", "COUNTRY", "WORK_EMAIL", "COMPANY_NAME", "WORK_PHONE", "JOB_TITLE"])),
    customQuestions: z.array(z.object({ question: z.string(), answers: z.array(z.string()).default([]) })).default([]),
    privacyPolicyUrl: z.string(),
    postSubmitHeadline: z.string().nullable().default(null),
    postSubmitDescription: z.string().nullable().default(null),
    desiredIntent: z.enum(["LOW_INTENT", "HIGH_INTENT"]).default("HIGH_INTENT"),
    deliveryMethod: z.enum(["DOWNLOAD_ONLY", "WEBHOOK", "CRM"]).default("DOWNLOAD_ONLY"),
  }),
  z.object({
    type: z.literal("PRICE"),
    priceType: z.enum(PRICE_LIMITS.types),
    priceQualifier: z.enum(PRICE_LIMITS.qualifiers).nullable().default(null),
    languageCode: z.string().default("en"),
    offerings: z.array(z.object({ header: z.string(), description: z.string(), price: z.number(), unit: z.enum(["PER_HOUR", "PER_DAY", "PER_WEEK", "PER_MONTH", "PER_YEAR", "PER_NIGHT"]).nullable().default(null), finalUrl: z.string() })),
  }),
  z.object({
    type: z.literal("PROMOTION"),
    occasion: z.string().nullable().default(null),
    promotionTarget: z.string(),
    discountModifier: z.enum(["UP_TO"]).nullable().default(null),
    percentOff: z.number().nullable().default(null),
    moneyAmountOff: z.number().nullable().default(null),
    promotionCode: z.string().nullable().default(null),
    ordersOverAmount: z.number().nullable().default(null),
    startDate: zDate.nullable().default(null),
    endDate: zDate.nullable().default(null),
    finalUrls: z.array(z.string()),
    languageCode: z.string().default("en"),
  }),
  z.object({ type: z.literal("LOCATION"), businessProfileLocationId: z.string(), businessName: z.string(), address: z.string(), placeId: z.string().default("") }),
  z.object({ type: z.literal("MOBILE_APP"), appId: z.string(), appStore: z.enum(["GOOGLE_PLAY", "APPLE_APP_STORE"]), linkText: z.string() }),
  z.object({ type: z.literal("PAGE_FEED"), pageUrl: z.string(), labels: z.array(z.string()).default([]) }),
  z.object({ type: z.literal("CALL_TO_ACTION"), callToAction: z.string() }),
  z.object({ type: z.literal("MEDIA_BUNDLE"), fileName: z.string(), sizeBytes: z.number().int().positive() }),
]);
export type AssetDataInput = z.infer<typeof zAssetData>;

const zLevel = z.enum(["CUSTOMER", "CAMPAIGN", "AD_GROUP"]);
const FIELD_TYPES = ["HEADLINE", "LONG_HEADLINE", "DESCRIPTION", "BUSINESS_NAME", "MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "PORTRAIT_MARKETING_IMAGE", "TALL_PORTRAIT_MARKETING_IMAGE", "LOGO", "LANDSCAPE_LOGO", "BUSINESS_LOGO", "YOUTUBE_VIDEO", "CALL_TO_ACTION_SELECTION", "SITELINK", "CALLOUT", "STRUCTURED_SNIPPET", "CALL", "LEAD_FORM", "PRICE", "PROMOTION", "AD_IMAGE", "LOCATION", "MOBILE_APP"] as const;
const zFieldType = z.enum(FIELD_TYPES);
export const zLinkInput = z.object({ level: zLevel, ownerId: zId.describe("Customer id, campaign id or ad group id"), fieldType: zFieldType.optional() });

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

function checkDateRange(start: string | null, end: string | null, base: string) {
  if (start) checkDate(start, `${base}startDate`);
  if (end) checkDate(end, `${base}endDate`);
  if (start && end && end < start) googleFail("END_BEFORE_START", { field: `${base}endDate` });
}

/** Validate asset data. Paths are relative to `data`. Returns the normalized data. */
export function validateAssetData(d: AssetDataInput, field = "data"): GoogleAssetData {
  const f = (k: string) => `${field}.${k}`;
  switch (d.type) {
    case "TEXT":
      return { type: "TEXT", text: checkText(d.text, 90, f("text"), "ASSET_TEXT_TOO_LONG") };
    case "IMAGE":
      checkImage(d.image as never, f("image"), undefined, true);
      return { type: "IMAGE", image: d.image as never };
    case "YOUTUBE_VIDEO": {
      const id = d.youtubeVideoId.trim().replace(/^https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)/, "").slice(0, 11);
      if (!/^[A-Za-z0-9_-]{11}$/.test(id)) googleFail("INVALID_VALUE", { field: f("youtubeVideoId"), message: "Enter a valid YouTube video URL or ID" });
      return { type: "YOUTUBE_VIDEO", youtubeVideoId: id, title: d.title || `YouTube video ${id}`, durationSeconds: d.durationSeconds, orientation: d.orientation };
    }
    case "SITELINK": {
      const linkText = checkText(d.linkText, SITELINK_LIMITS.linkTextMaxChars, f("linkText"), "ASSET_TEXT_TOO_LONG");
      const d1 = d.description1?.trim() || null;
      const d2 = d.description2?.trim() || null;
      if ((d1 === null) !== (d2 === null)) googleFail("SITELINK_DESCRIPTIONS_PAIR", { field: f(d1 === null ? "description1" : "description2") });
      if (d1) checkText(d1, SITELINK_LIMITS.descriptionLineMaxChars, f("description1"), "ASSET_TEXT_TOO_LONG");
      if (d2) checkText(d2, SITELINK_LIMITS.descriptionLineMaxChars, f("description2"), "ASSET_TEXT_TOO_LONG");
      const finalUrls = checkUrls(d.finalUrls, f("finalUrls"), true);
      checkDateRange(d.startDate, d.endDate, `${field}.`);
      return { type: "SITELINK", linkText, description1: d1, description2: d2, finalUrls, startDate: d.startDate, endDate: d.endDate };
    }
    case "CALLOUT":
      checkDateRange(d.startDate, d.endDate, `${field}.`);
      return { type: "CALLOUT", calloutText: checkText(d.calloutText, CALLOUT_LIMITS.textMaxChars, f("calloutText"), "ASSET_TEXT_TOO_LONG"), startDate: d.startDate, endDate: d.endDate };
    case "STRUCTURED_SNIPPET": {
      if (!(STRUCTURED_SNIPPET_LIMITS.headers as readonly string[]).includes(d.header)) googleFail("INVALID_VALUE", { field: f("header"), message: `Choose a header: ${STRUCTURED_SNIPPET_LIMITS.headers.join(", ")}` });
      if (d.values.length < STRUCTURED_SNIPPET_LIMITS.minValues) googleFail("SNIPPET_VALUES", { field: f("values") });
      if (d.values.length > STRUCTURED_SNIPPET_LIMITS.maxValues) googleFail("TOO_MANY", { field: f("values"), params: { max: STRUCTURED_SNIPPET_LIMITS.maxValues, thing: "values" } });
      const seen = new Set<string>();
      const values = d.values.map((v, i) => {
        const t = checkText(v, STRUCTURED_SNIPPET_LIMITS.valueMaxChars, f(`values.${i}`), "ASSET_TEXT_TOO_LONG");
        if (seen.has(t.toLowerCase())) googleFail("DUPLICATE_ELEMENT", { field: f(`values.${i}`), params: { thing: "values" } });
        seen.add(t.toLowerCase());
        return t;
      });
      return { type: "STRUCTURED_SNIPPET", header: d.header, values };
    }
    case "CALL": {
      if (!/^[A-Z]{2}$/.test(d.countryCode)) googleFail("INVALID_VALUE", { field: f("countryCode"), message: "Enter a 2-letter country code" });
      const digits = d.phoneNumber.replace(/[\s().+-]/g, "");
      if (!/^\d{7,15}$/.test(digits)) googleFail("INVALID_VALUE", { field: f("phoneNumber"), message: "Enter a valid phone number" });
      if (d.countryCode === "US" && !/^1?\d{10}$/.test(digits)) googleFail("INVALID_VALUE", { field: f("phoneNumber"), message: "Enter a valid US phone number, like (555) 123-4567" });
      if (d.callConversionReportingState === "USE_RESOURCE_LEVEL_CALL_CONVERSION_ACTION" && !d.callConversionActionId) googleFail("REQUIRED", { field: f("callConversionActionId"), message: "Select a conversion action for calls" });
      d.adScheduleTargets.forEach((t, i) => {
        if (t.endHour <= t.startHour) googleFail("AD_SCHEDULE_INVALID", { field: f(`adScheduleTargets.${i}.endHour`) });
      });
      return { type: "CALL", countryCode: d.countryCode, phoneNumber: d.phoneNumber.trim(), callConversionReportingState: d.callConversionReportingState, callConversionActionId: d.callConversionActionId, adScheduleTargets: d.adScheduleTargets };
    }
    case "LEAD_FORM": {
      const L = LEAD_FORM_LIMITS;
      const out = {
        type: "LEAD_FORM" as const,
        businessName: checkText(d.businessName, L.businessNameMaxChars, f("businessName"), "ASSET_TEXT_TOO_LONG"),
        headline: checkText(d.headline, L.headlineMaxChars, f("headline"), "ASSET_TEXT_TOO_LONG"),
        description: checkText(d.description, L.descriptionMaxChars, f("description"), "ASSET_TEXT_TOO_LONG"),
        callToActionType: d.callToActionType,
        callToActionDescription: checkText(d.callToActionDescription, L.callToActionDescriptionMaxChars, f("callToActionDescription"), "ASSET_TEXT_TOO_LONG"),
        fields: d.fields,
        customQuestions: d.customQuestions,
        privacyPolicyUrl: d.privacyPolicyUrl.trim() ? checkUrl(d.privacyPolicyUrl, f("privacyPolicyUrl")) : googleFail("LEAD_FORM_PRIVACY", { field: f("privacyPolicyUrl") }),
        postSubmitHeadline: d.postSubmitHeadline ? checkText(d.postSubmitHeadline, L.postSubmitHeadlineMaxChars, f("postSubmitHeadline"), "ASSET_TEXT_TOO_LONG") : null,
        postSubmitDescription: d.postSubmitDescription ? checkText(d.postSubmitDescription, L.postSubmitDescriptionMaxChars, f("postSubmitDescription"), "ASSET_TEXT_TOO_LONG") : null,
        desiredIntent: d.desiredIntent,
        deliveryMethod: d.deliveryMethod,
      };
      if (!d.fields.length && !d.customQuestions.length) googleFail("REQUIRED_NONEMPTY_LIST", { field: f("fields"), params: { thing: "question" } });
      if (new Set(d.fields).size !== d.fields.length) googleFail("DUPLICATE_ELEMENT", { field: f("fields"), params: { thing: "questions" } });
      if (d.customQuestions.length > L.customQuestionsMax) googleFail("TOO_MANY", { field: f("customQuestions"), params: { max: L.customQuestionsMax, thing: "custom questions" } });
      d.customQuestions.forEach((cq, i) => checkText(cq.question, 300, f(`customQuestions.${i}.question`)));
      return out;
    }
    case "PRICE": {
      if (d.offerings.length < PRICE_LIMITS.minItems || d.offerings.length > PRICE_LIMITS.maxItems) googleFail("PRICE_ITEMS", { field: f("offerings") });
      const seen = new Set<string>();
      const offerings = d.offerings.map((o, i) => {
        const header = checkText(o.header, PRICE_LIMITS.headerMaxChars, f(`offerings.${i}.header`), "ASSET_TEXT_TOO_LONG");
        if (seen.has(header.toLowerCase())) googleFail("DUPLICATE_ELEMENT", { field: f(`offerings.${i}.header`), params: { thing: "price item headers" } });
        seen.add(header.toLowerCase());
        if (!(o.price >= 0) || Math.round(o.price * 100) !== Math.round(o.price * 100 + 1e-9)) googleFail("INVALID_VALUE", { field: f(`offerings.${i}.price`), message: "Enter a valid price" });
        return { header, description: checkText(o.description, PRICE_LIMITS.descriptionMaxChars, f(`offerings.${i}.description`), "ASSET_TEXT_TOO_LONG"), price: Math.round(o.price * 100) / 100, unit: o.unit, finalUrl: checkUrl(o.finalUrl, f(`offerings.${i}.finalUrl`)) };
      });
      return { type: "PRICE", priceType: d.priceType, priceQualifier: d.priceQualifier, languageCode: d.languageCode, offerings };
    }
    case "PROMOTION": {
      const L = PROMOTION_LIMITS;
      if (d.occasion !== null && !(L.occasions as readonly string[]).includes(d.occasion)) googleFail("INVALID_VALUE", { field: f("occasion"), message: "Choose an occasion from the list" });
      const promotionTarget = checkText(d.promotionTarget, L.itemMaxChars, f("promotionTarget"), "ASSET_TEXT_TOO_LONG");
      if ((d.percentOff === null) === (d.moneyAmountOff === null)) googleFail("PROMOTION_DISCOUNT", { field: f("percentOff") });
      if (d.percentOff !== null && !(d.percentOff > 0 && d.percentOff <= 100)) googleFail("INVALID_VALUE", { field: f("percentOff"), message: "Enter a percent between 1 and 100" });
      if (d.moneyAmountOff !== null) checkBudgetAmount(d.moneyAmountOff, f("moneyAmountOff"));
      if (d.promotionCode !== null && d.ordersOverAmount !== null) googleFail("INVALID_VALUE", { field: f("ordersOverAmount"), message: "Choose either a promo code or an orders-over amount, not both" });
      const promotionCode = d.promotionCode ? checkText(d.promotionCode, L.promoCodeMaxChars, f("promotionCode"), "ASSET_TEXT_TOO_LONG") : null;
      checkDateRange(d.startDate, d.endDate, `${field}.`);
      return { type: "PROMOTION", occasion: d.occasion, promotionTarget, discountModifier: d.discountModifier, percentOff: d.percentOff, moneyAmountOff: d.moneyAmountOff, promotionCode, ordersOverAmount: d.ordersOverAmount, startDate: d.startDate, endDate: d.endDate, finalUrls: checkUrls(d.finalUrls, f("finalUrls"), true), languageCode: d.languageCode };
    }
    case "LOCATION":
      return { type: "LOCATION", businessProfileLocationId: checkText(d.businessProfileLocationId, 100, f("businessProfileLocationId")), businessName: checkText(d.businessName, 100, f("businessName")), address: checkText(d.address, 500, f("address")), placeId: d.placeId };
    case "MOBILE_APP":
      if (d.appStore === "GOOGLE_PLAY" ? !/^[a-zA-Z][\w]*(\.[\w]+)+$/.test(d.appId) : !/^(id)?\d{6,12}$/.test(d.appId)) googleFail("INVALID_VALUE", { field: f("appId"), message: d.appStore === "GOOGLE_PLAY" ? "Enter a package name like com.example.app" : "Enter an App Store id like id123456789" });
      return { type: "MOBILE_APP", appId: d.appId, appStore: d.appStore, linkText: checkText(d.linkText, SITELINK_LIMITS.linkTextMaxChars, f("linkText"), "ASSET_TEXT_TOO_LONG") };
    case "PAGE_FEED":
      return { type: "PAGE_FEED", pageUrl: checkUrl(d.pageUrl, f("pageUrl")), labels: d.labels.map((l) => l.trim()).filter(Boolean) };
    case "CALL_TO_ACTION":
      if (!(CALLS_TO_ACTION as readonly string[]).includes(d.callToAction)) googleFail("INVALID_VALUE", { field: f("callToAction"), message: `Choose a call to action: ${CALLS_TO_ACTION.join(", ")}` });
      return { type: "CALL_TO_ACTION", callToAction: d.callToAction };
    case "MEDIA_BUNDLE":
      if (!/\.zip$/i.test(d.fileName)) googleFail("INVALID_VALUE", { field: f("fileName"), message: "Upload a .zip file with your HTML5 ad" });
      if (d.sizeBytes > 5 * 1024 * 1024) googleFail("IMAGE_FILE_TOO_LARGE", { field: f("sizeBytes"), message: "HTML5 files must be 5 MB or smaller" });
      return { type: "MEDIA_BUNDLE", fileName: d.fileName, sizeBytes: d.sizeBytes };
  }
}

/** Default field type for linking an asset at account/campaign/ad group level. */
export function defaultFieldType(t: GoogleAssetType): GoogleAssetFieldType {
  const m: Partial<Record<GoogleAssetType, GoogleAssetFieldType>> = {
    SITELINK: "SITELINK",
    CALLOUT: "CALLOUT",
    STRUCTURED_SNIPPET: "STRUCTURED_SNIPPET",
    CALL: "CALL",
    LEAD_FORM: "LEAD_FORM",
    PRICE: "PRICE",
    PROMOTION: "PROMOTION",
    LOCATION: "LOCATION",
    MOBILE_APP: "MOBILE_APP",
    IMAGE: "AD_IMAGE",
    TEXT: "BUSINESS_NAME",
    YOUTUBE_VIDEO: "YOUTUBE_VIDEO",
    CALL_TO_ACTION: "CALL_TO_ACTION_SELECTION",
  };
  return m[t] ?? googleFail("INVALID_VALUE", { field: "fieldType", message: "This asset type can't be linked here" });
}

function reviewSubjectFor(data: GoogleAssetData): ReviewSubject {
  switch (data.type) {
    case "TEXT":
      return { entity: "asset", fields: [{ field: "text", value: data.text, kind: "headline" }] };
    case "SITELINK":
      return { entity: "sitelink", adFormat: "sitelink", sitelinks: [{ text: data.linkText, description1: data.description1 ?? undefined, description2: data.description2 ?? undefined }], finalUrl: data.finalUrls[0] ?? null };
    case "CALLOUT":
      return { entity: "callout_asset", adFormat: "callout", callouts: [data.calloutText] };
    case "STRUCTURED_SNIPPET":
      return { entity: "structured_snippet_asset", structuredSnippets: data.values };
    case "LEAD_FORM":
      return { entity: "asset", businessName: data.businessName, headlines: [data.headline], descriptions: [data.description], finalUrl: data.privacyPolicyUrl };
    case "PRICE":
      return { entity: "asset", fields: data.offerings.flatMap((o, i) => [{ field: `offerings[${i}].header`, value: o.header, kind: "headline" as const }, { field: `offerings[${i}].description`, value: o.description, kind: "description" as const }]), finalUrl: data.offerings[0]?.finalUrl ?? null };
    case "PROMOTION":
      return { entity: "asset", fields: [{ field: "promotionTarget", value: data.promotionTarget, kind: "headline" }], finalUrl: data.finalUrls[0] ?? null };
    case "IMAGE":
      return { entity: "image_asset", creatives: [{ id: "image", type: "image" }] };
    case "YOUTUBE_VIDEO":
      return { entity: "asset", creatives: [{ id: "video", type: "video" }] };
    case "MOBILE_APP":
      return { entity: "asset", fields: [{ field: "linkText", value: data.linkText, kind: "sitelink_text" }] };
    case "CALL":
      return { entity: "asset" };
    default:
      return { entity: "asset" };
  }
}

/** Create a library asset (reviewed). TEXT assets are deduped like Google does (returns the existing asset). */
export function createAssetInternal(draft: SimState, ctx: Ctx, customerId: string, name: string | null, data: AssetDataInput, opts: { exempt?: string[]; field?: string } = {}): { asset: GoogleAsset; reused: boolean } {
  const clean = validateAssetData(data, opts.field ?? "data");
  if (clean.type === "TEXT") {
    const existing = Object.values(draft.google.assets).find((a) => a.customerId === customerId && a.data.type === "TEXT" && a.data.text === clean.text);
    if (existing) return { asset: existing, reused: true };
  }
  if (clean.type === "LOCATION" && !draft.google.customers[customerId]?.links.businessProfileId)
    googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: opts.field ?? "data", params: { entity: "account" }, message: "Link a Business Profile in Linked accounts to use location assets" });
  const id = googleId(ctx, "asset");
  const asset: GoogleAsset = { id, customerId, name: name?.trim() || null, type: clean.type, data: clean, source: "ADVERTISER", policy: pendingPolicy(ctx.now), createdAt: ctx.now, updatedAt: ctx.now };
  const outcome = runReview(draft, ctx, customerId, id, reviewSubjectFor(clean));
  inPath(opts.field ?? "data", () => assertNoSubmitTimeFindings(outcome, opts.exempt));
  asset.policy = policyFromOutcome(outcome, ctx.now);
  draft.google.assets[id] = asset;
  ctx.ref(id);
  return { asset, reused: false };
}

const assetLabel = (a: GoogleAsset): string => {
  const d = a.data;
  const t = ASSET_TYPES[a.type]?.label ?? a.type.charAt(0) + a.type.slice(1).toLowerCase().replace(/_/g, " ");
  const text = d.type === "SITELINK" ? d.linkText : d.type === "CALLOUT" ? d.calloutText : d.type === "TEXT" ? d.text : d.type === "STRUCTURED_SNIPPET" ? `${d.header}: ${d.values.join(", ")}` : d.type === "CALL" ? d.phoneNumber : a.name;
  return text ? `${t} "${text}"` : t;
};

/** Link a library asset to an account, campaign or ad group, enforcing type/level/count rules. */
export function linkAssetInternal(draft: SimState, ctx: Ctx, asset: GoogleAsset, level: "CUSTOMER" | "CAMPAIGN" | "AD_GROUP", ownerId: string, fieldType?: GoogleAssetFieldType): GoogleAssetLink {
  const spec = ASSET_TYPES[asset.type];
  const ft = fieldType ?? defaultFieldType(asset.type);
  let campaignType: string | null = null;
  let campaignId: string | null = null;
  let adGroupId: string | null = null;
  if (level === "CUSTOMER") {
    if (ownerId !== asset.customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "account" }, field: "ownerId" });
  } else if (level === "CAMPAIGN") {
    const c = inPath("ownerId", () => editableCampaign(draft, ctx, ownerId));
    if (c.customerId !== asset.customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "campaign" }, field: "ownerId" });
    campaignType = c.type;
    campaignId = c.id;
  } else {
    const { adGroup, campaign } = editableAdGroup(draft, ctx, ownerId, "ownerId");
    if (campaign.customerId !== asset.customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "ad group" }, field: "ownerId" });
    campaignType = campaign.type;
    campaignId = campaign.id;
    adGroupId = adGroup.id;
  }
  const typeLabel = spec?.label ?? asset.type;
  const isBrand = (ft === "BUSINESS_NAME" && asset.type === "TEXT") || (ft === "BUSINESS_LOGO" && asset.type === "IMAGE");
  if (!isBrand) {
    if (!spec) googleFail("ASSET_TYPE_NOT_ALLOWED", { field: "fieldType", params: { assetType: typeLabel, type: campaignType ? CAMPAIGN_TYPE_LABEL[campaignType as keyof typeof CAMPAIGN_TYPE_LABEL] : "these" } });
    if (!spec.levels.includes(level)) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "level", params: { entity: level === "AD_GROUP" ? "ad group" : level === "CUSTOMER" ? "account" : "campaign" }, message: `${typeLabel} assets can't be added at the ${level === "AD_GROUP" ? "ad group" : level === "CUSTOMER" ? "account" : "campaign"} level` });
    if (campaignType && !spec.campaignTypes.includes(campaignType as never)) googleFail("ASSET_TYPE_NOT_ALLOWED", { field: "ownerId", params: { assetType: typeLabel, type: CAMPAIGN_TYPE_LABEL[campaignType as keyof typeof CAMPAIGN_TYPE_LABEL] } });
    if (asset.type === "IMAGE" && asset.data.type === "IMAGE") checkImage(asset.data.image, "assetId", FIELD_IMAGE_SPECS[ft] ?? FIELD_IMAGE_SPECS.AD_IMAGE);
  } else if (asset.type === "IMAGE" && asset.data.type === "IMAGE") checkImage(asset.data.image, "assetId", FIELD_IMAGE_SPECS.BUSINESS_LOGO);
  const sameType = Object.values(draft.google.assetLinks).filter((l) => l.level === level && l.ownerId === ownerId && l.status !== "REMOVED" && l.fieldType === ft && l.assetId !== asset.id);
  const max = isBrand ? 1 : (spec?.maxPerLevel ?? null);
  if (max !== null && sameType.length >= max) {
    if (max === 1 && (asset.type === "LEAD_FORM" || isBrand || asset.type === "CALL" || asset.type === "MOBILE_APP")) googleFail("TOO_MANY", { field: "assetId", params: { max: 1, thing: typeLabel.toLowerCase() } });
    googleFail("TOO_MANY", { field: "assetId", params: { max, thing: `${typeLabel.toLowerCase()}s` } });
  }
  if (level === "CAMPAIGN") {
    const total = Object.values(draft.google.assetLinks).filter((l) => l.level === "CAMPAIGN" && l.customerId === asset.customerId && l.status !== "REMOVED").length;
    if (total >= ACCOUNT_LIMITS.campaignLevelAssetsPerAccount) googleFail("ACCOUNT_LIMIT", { params: { max: ACCOUNT_LIMITS.campaignLevelAssetsPerAccount.toLocaleString("en-US"), thing: "campaign assets" } });
  }
  const existing = Object.values(draft.google.assetLinks).find((l) => l.assetId === asset.id && l.level === level && l.ownerId === ownerId && l.fieldType === ft && l.status !== "REMOVED");
  if (existing) googleFail("ASSET_DUPLICATE", { field: "assetId", message: "This asset is already added here" });
  const link = newAssetLink(draft, ctx, asset, level, ownerId, ft);
  logChange(draft, ctx, { customerId: asset.customerId, resourceType: "ASSET_LINK", resourceId: link.id, operation: "CREATE", campaignId, adGroupId, changedFields: ["assetId", "fieldType"], oldValue: null, newValue: { assetId: asset.id, level, fieldType: ft }, summary: `${assetLabel(asset)} added to ${level === "CUSTOMER" ? "account" : level === "CAMPAIGN" ? "campaign" : "ad group"}` });
  ctx.ref(link.id);
  return link;
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

export const assetCommands = [
  defineCommand({
    type: "google.asset.create",
    description:
      "Create an asset in the asset library (sitelink, callout, structured snippet, image, YouTube video, call, lead form, price, promotion, location, app, page feed, text, call to action, HTML5) and optionally link it ({level: CUSTOMER|CAMPAIGN|AD_GROUP, ownerId, fieldType?}). Limits: sitelink text 25 / descriptions 35 (both or none), callouts 25, snippets 3-10 values of 25, price 3-8 items, promotion item 20 / code 15, lead form privacy policy required. Identical text assets are reused. Returns {id, linkId?, reused}.",
    schema: z.object({ customerId: zId, name: z.string().max(255).nullable().optional(), data: zAssetData, link: zLinkInput.optional(), exemptPolicyTopics: zExempt }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const { asset, reused } = createAssetInternal(draft, ctx, p.customerId, p.name ?? null, p.data, { exempt: p.exemptPolicyTopics });
      if (!reused) logChange(draft, ctx, { customerId: p.customerId, resourceType: "ASSET", resourceId: asset.id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["type"], oldValue: null, newValue: { type: asset.type }, summary: `${assetLabel(asset)} created` });
      const link = p.link ? inPath("link", () => linkAssetInternal(draft, ctx, asset, p.link!.level, p.link!.ownerId, p.link!.fieldType)) : null;
      return { id: asset.id, linkId: link?.id ?? null, reused };
    },
  }),
  defineCommand({
    type: "google.asset.update",
    description: "Edit an asset. Sitelinks, callouts, snippets, calls, lead forms, prices, promotions and similar can be edited (re-reviewed). Text, image and video assets can't be changed: create a new asset instead. The asset type can't change.",
    schema: z.object({ assetId: zId, name: z.string().max(255).nullable().optional(), data: zAssetData.optional(), exemptPolicyTopics: zExempt }),
    handler(draft, p, ctx) {
      const a = draft.google.assets[p.assetId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset" }, field: "assetId" });
      customerFor(draft, ctx, a.customerId);
      const before = structuredClone(a);
      if (p.name !== undefined) a.name = p.name?.trim() || null;
      if (p.data) {
        if (p.data.type !== a.type) googleFail("IMMUTABLE_FIELD", { field: "data.type", params: { entity: "asset" } });
        if (a.type === "TEXT" || a.type === "IMAGE" || a.type === "YOUTUBE_VIDEO" || a.type === "MEDIA_BUNDLE") googleFail("IMMUTABLE_FIELD", { field: "data", params: { entity: "asset" }, message: "Text, image and video assets can't be edited. Create a new asset instead." });
        const clean = validateAssetData(p.data);
        if (JSON.stringify(clean) !== JSON.stringify(a.data)) {
          a.data = clean;
          const outcome = runReview(draft, ctx, a.customerId, a.id, reviewSubjectFor(clean), "edit");
          inPath("data", () => assertNoSubmitTimeFindings(outcome, p.exemptPolicyTopics));
          a.policy = policyFromOutcome(outcome, ctx.now);
        }
      }
      a.updatedAt = ctx.now;
      if (JSON.stringify(before) !== JSON.stringify(a))
        logChange(draft, ctx, { customerId: a.customerId, resourceType: "ASSET", resourceId: a.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["data"], oldValue: { data: before.data, name: before.name }, newValue: { data: a.data, name: a.name }, summary: `${assetLabel(a)} edited` });
      ctx.ref(a.id);
      return { id: a.id, reviewCompletesAt: a.policy.reviewCompletesAt };
    },
  }),
  defineCommand({
    type: "google.asset.link",
    description: "Add a library asset to the account (CUSTOMER), a campaign or an ad group. Checks that the asset type is available for the campaign type and level, and per-level maximums (e.g. 20 sitelinks, 1 call, 1 lead form per campaign). Returns {linkId}.",
    schema: z.object({ assetId: zId }).extend(zLinkInput.shape),
    handler(draft, p, ctx) {
      const a = draft.google.assets[p.assetId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset" }, field: "assetId" });
      customerFor(draft, ctx, a.customerId);
      const link = linkAssetInternal(draft, ctx, a, p.level, p.ownerId, p.fieldType);
      return { linkId: link.id };
    },
  }),
  defineCommand({
    type: "google.asset.unlink",
    description: "Remove assets from where they're used: by linkIds, or by {assetId, level, ownerId, fieldType?}. The asset stays in the library.",
    schema: z.object({ linkIds: z.array(z.string()).optional(), assetId: z.string().optional(), level: z.enum(["CUSTOMER", "CAMPAIGN", "AD_GROUP", "ASSET_GROUP"]).optional(), ownerId: z.string().optional(), fieldType: zFieldType.optional() }),
    handler(draft, p, ctx) {
      let links: GoogleAssetLink[];
      if (p.linkIds?.length) links = p.linkIds.map((id, i) => draft.google.assetLinks[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset link" }, field: `linkIds.${i}` }));
      else {
        if (!p.assetId || !p.level || !p.ownerId) googleFail("REQUIRED", { field: "assetId", message: "Pass linkIds, or assetId with level and ownerId" });
        links = Object.values(draft.google.assetLinks).filter((l) => l.assetId === p.assetId && l.level === p.level && l.ownerId === p.ownerId && (!p.fieldType || l.fieldType === p.fieldType) && l.status !== "REMOVED");
        if (!links.length) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset link" }, field: "assetId" });
      }
      const out: string[] = [];
      for (const l of links) {
        customerFor(draft, ctx, l.customerId);
        if (l.status === "REMOVED") continue;
        if (l.level === "CAMPAIGN") inPath("ownerId", () => editableCampaign(draft, ctx, l.ownerId));
        l.status = "REMOVED";
        out.push(l.id);
        const a = draft.google.assets[l.assetId];
        const camp = l.level === "CAMPAIGN" ? l.ownerId : l.level === "AD_GROUP" ? (draft.google.adGroups[l.ownerId]?.campaignId ?? null) : l.level === "ASSET_GROUP" ? (draft.google.assetGroups[l.ownerId]?.campaignId ?? null) : null;
        logChange(draft, ctx, { customerId: l.customerId, resourceType: "ASSET_LINK", resourceId: l.id, operation: "REMOVE", campaignId: camp, adGroupId: l.level === "AD_GROUP" ? l.ownerId : null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `${a ? assetLabel(a) : "Asset"} removed from ${l.level === "CUSTOMER" ? "account" : l.level === "CAMPAIGN" ? "campaign" : l.level === "AD_GROUP" ? "ad group" : "asset group"}` });
        ctx.ref(l.id);
      }
      return { linkIds: out };
    },
  }),
  defineCommand({
    type: "google.asset.setLinkStatus",
    description: "Pause or enable asset links (bulk), e.g. pause a sitelink in one campaign without removing it.",
    schema: z.object({ linkIds: zIds, status: zStatusEP }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.linkIds.forEach((id, i) => {
        const l = draft.google.assetLinks[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset link" }, field: `linkIds.${i}` });
        customerFor(draft, ctx, l.customerId);
        if (l.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "asset" }, field: `linkIds.${i}` });
        if (l.status === p.status) return;
        const old = l.status;
        l.status = p.status;
        out.push(id);
        logChange(draft, ctx, { customerId: l.customerId, resourceType: "ASSET_LINK", resourceId: id, operation: "UPDATE", campaignId: l.level === "CAMPAIGN" ? l.ownerId : null, adGroupId: l.level === "AD_GROUP" ? l.ownerId : null, changedFields: ["status"], oldValue: { status: old }, newValue: { status: p.status }, summary: `Asset ${p.status === "PAUSED" ? "paused" : "enabled"}` });
        ctx.ref(id);
      });
      return { linkIds: out };
    },
  }),
  defineCommand({
    type: "google.asset.remove",
    description: "Remove assets from everywhere they're used (all links are removed). Google keeps the asset itself for reporting history.",
    schema: z.object({ ids: zIds }),
    handler(draft, p, ctx) {
      let n = 0;
      p.ids.forEach((id, i) => {
        const a = draft.google.assets[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset" }, field: `ids.${i}` });
        customerFor(draft, ctx, a.customerId);
        for (const l of Object.values(draft.google.assetLinks)) {
          if (l.assetId !== id || l.status === "REMOVED") continue;
          l.status = "REMOVED";
          n++;
        }
        logChange(draft, ctx, { customerId: a.customerId, resourceType: "ASSET", resourceId: id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["links"], oldValue: null, newValue: { removedLinks: n }, summary: `${assetLabel(a)} removed from all campaigns and ad groups` });
        ctx.ref(id);
      });
      return { removedLinks: n };
    },
  }),
];
