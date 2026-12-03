// OWNER: google-commands. Shared helpers for every Google Ads command handler: customer/entity access with
// Google-shaped errors, field-path scoping for nested payloads, validation primitives (money, bids, URLs, text,
// dates), change-history recording, policy review via the shared src/policy library, text-asset dedupe and
// learning-period triggers.
//
// Conventions (docs/platforms/google.md §3):
//   * Validate with googleFail(KEY, {field, params}) so errors carry `CATEGORY.ENUM` platform codes.
//   * `field` paths are relative to the payload; nested validators run inside inPath("adGroups.0", ...) so the
//     final path reads "adGroups.0.ads.0.headlines.2.text".
//   * Every mutation records a change event through logChange() (wraps model.recordChange).

import { z } from "zod";
import { SimFailure, type Ctx, type SimState } from "../../core/types.ts";
import { addDays, addHours, dateOf, daysBetween, localDateOf, type ISODate } from "../../core/time.ts";
import { accountDate, accountZone } from "../../core/clock.ts";
import { reviewAd, accountPolicyHistory } from "../../policy/index.ts";
import type { AdReviewInput, ReviewOutcome, TextField, CreativeInput } from "../../policy/types.ts";
import { reviewDelayMultiplier } from "../../chaos/index.ts";
import type { Brand } from "../../market/types.ts";
import {
  assertCustomerWritable,
  ensureCustomer,
  formatMoney,
  googleFail,
  googleId,
  isCurrencyUnit,
  pendingPolicy,
  recordChange,
  textLength,
  type ChangeInput,
} from "../model.ts";
import type {
  GoogleAdGroup,
  GoogleAsset,
  GoogleAssetFieldType,
  GoogleCampaign,
  GoogleChangeEvent,
  GoogleCustomer,
  GooglePolicyApprovalStatus,
  GooglePolicySummary,
  GooglePolicyTopicEntry,
  GoogleUserList,
  SimImage,
} from "../types.ts";
import { BID_LIMITS, BID_STRATEGIES } from "../spec/bidding.ts";
import { FIELD_LIMITS } from "../spec/limits.ts";
import { IMAGE_FILE_RULES, IMAGE_SPECS, type ImageSpec } from "../spec/ads.ts";
import { DAILY_BUDGET } from "../spec/budgets.ts";
import { LEARNING } from "../spec/bidding.ts";
import { USER_LIST_RULES } from "../spec/targeting.ts";
import { SIM_USER } from "../spec/account.ts";
import type { GoogleErrorKey } from "../spec/errors.ts";

// ---------------------------------------------------------------------------------------------
// Field paths
// ---------------------------------------------------------------------------------------------

/** Run fn; any Google error thrown inside gets `prefix` prepended to its field path. */
export function inPath<T>(prefix: string | number, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof SimFailure) {
      const p = String(prefix);
      const field = e.error.field ? `${p}.${e.error.field}` : p;
      throw new SimFailure({ ...e.error, field });
    }
    throw e;
  }
}

/** "headlines[2]" -> "headlines.2.text"; "sitelinks[1].description1" -> "sitelinks.1.description1". */
export function policyFieldToPath(field: string): string {
  const m = /^(headlines|descriptions|longHeadlines)\[(\d+)\]$/.exec(field);
  if (m) return `${m[1]}.${m[2]}.text`;
  return field.replace(/\[(\d+)\]/g, ".$1");
}

// ---------------------------------------------------------------------------------------------
// Customer / entity access
// ---------------------------------------------------------------------------------------------

/** Ensure the Google customer exists and accepts edits. Also seeds the system-defined remarketing lists. */
export function customerFor(draft: SimState, ctx: Ctx, customerId: string): GoogleCustomer {
  const c = ensureCustomer(draft, customerId);
  assertCustomerWritable(c);
  ensureSystemUserLists(draft, ctx, c.id);
  return c;
}

/** "All visitors (Google Ads)" and "All converters" exist in every account (Audience manager > Your data segments). */
export function ensureSystemUserLists(draft: SimState, ctx: Ctx, customerId: string): void {
  const lists = Object.values(draft.google.userLists).filter((u) => u.customerId === customerId && u.systemDefined);
  const want: Array<{ type: GoogleUserList["type"]; name: string; description: string }> = [
    { type: "ALL_VISITORS", name: "All visitors (Google Ads)", description: "People who visited pages that have the Google tag" },
    { type: "ALL_CONVERTERS", name: "All converters", description: "People who converted on any of your conversion actions" },
  ];
  for (const w of want) {
    if (lists.some((l) => l.type === w.type)) continue;
    const id = googleId(ctx, "userList");
    draft.google.userLists[id] = {
      id,
      customerId,
      name: w.name,
      description: w.description,
      type: w.type,
      crm: null,
      rule: null,
      lookalike: null,
      membershipLifeSpanDays: USER_LIST_RULES.defaultMembershipDays,
      membershipStatus: "OPEN",
      sizeForSearch: 0,
      sizeForDisplay: 0,
      sizeForYouTube: 0,
      sizeForGmail: 0,
      eligibleForSearch: false,
      eligibleForDisplay: false,
      systemDefined: true,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
  }
}

/** Campaign for editing: exists, customer writable, not removed; optionally not a locked experiment trial. */
export function editableCampaign(draft: SimState, ctx: Ctx, campaignId: string, opts: { allowTrial?: boolean } = {}): GoogleCampaign {
  const c = draft.google.campaigns[campaignId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "campaign" }, field: "campaignId" });
  customerFor(draft, ctx, c.customerId);
  if (c.status === "REMOVED") googleFail("CAMPAIGN_REMOVED_IMMUTABLE", { field: "campaignId" });
  if (!opts.allowTrial && c.experiment?.role === "TRIAL") {
    const ex = draft.google.experiments[c.experiment.experimentId];
    if (ex && (ex.status === "ENABLED" || ex.status === "SCHEDULED" || ex.status === "INITIATED")) googleFail("EXPERIMENT_CAMPAIGN_LOCKED", { field: "campaignId" });
  }
  return c;
}

/** Ad group for editing (parent campaign editable, ad group not removed). */
export function editableAdGroup(draft: SimState, ctx: Ctx, adGroupId: string, field = "adGroupId"): { adGroup: GoogleAdGroup; campaign: GoogleCampaign } {
  const g = draft.google.adGroups[adGroupId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "ad group" }, field });
  const campaign = inPath(field, () => editableCampaign(draft, ctx, g.campaignId));
  if (g.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "ad group" }, field });
  return { adGroup: g, campaign };
}

export function brandOf(draft: SimState, customerId: string): Brand | undefined {
  const acct = draft.accounts[customerId];
  return acct ? draft.brands[acct.brandId] : undefined;
}

/** Brand website (https://...) or null. */
export function brandWebsite(draft: SimState, customerId: string): string | null {
  const b = brandOf(draft, customerId);
  const url = b?.landingPage?.url ?? b?.website;
  return url ? (/^https?:\/\//i.test(url) ? url : `https://${url}`) : null;
}

/** Today in the account's time zone (core/clock.ts): campaign start/end dates are account-local dates. */
export function today(ctx: Pick<Ctx, "now">, state: Pick<SimState, "accounts">, customerId: string): ISODate {
  return localDateOf(ctx.now, accountZone(state, customerId));
}

// ---------------------------------------------------------------------------------------------
// Change history
// ---------------------------------------------------------------------------------------------

const clientTypeOverride = new WeakMap<object, GoogleChangeEvent["clientType"]>();

/** Mark every change recorded with this ctx as coming from e.g. recommendations (GOOGLE_ADS_RECOMMENDATIONS). */
export function withClientType<T>(ctx: Ctx, clientType: GoogleChangeEvent["clientType"], fn: () => T): T {
  const prev = clientTypeOverride.get(ctx);
  clientTypeOverride.set(ctx, clientType);
  try {
    return fn();
  } finally {
    if (prev) clientTypeOverride.set(ctx, prev);
    else clientTypeOverride.delete(ctx);
  }
}

/** Record a change event (honours withClientType). */
export function logChange(draft: SimState, ctx: Ctx, ev: ChangeInput): GoogleChangeEvent {
  const ct = clientTypeOverride.get(ctx);
  const full: ChangeInput = { ...ev };
  if (ct && full.clientType === undefined) full.clientType = ct;
  return recordChange(draft, ctx, full);
}

export const money = (v: number | null | undefined): string => (v === null || v === undefined ? "None" : formatMoney(v));
export const pct = (v: number | null | undefined): string => (v === null || v === undefined ? "None" : `${Math.round(v * 10000) / 100}%`);
export const q = (s: string): string => `"${s}"`;

/** Diff selected top-level fields of two objects into a change event payload. Returns null when nothing changed. */
export function diff<T extends object>(before: T, after: T, fields: Array<keyof T>): { changedFields: string[]; oldValue: Record<string, unknown>; newValue: Record<string, unknown> } | null {
  const changedFields: string[] = [];
  const oldValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};
  for (const f of fields) {
    if (JSON.stringify(before[f]) !== JSON.stringify(after[f])) {
      changedFields.push(String(f));
      oldValue[String(f)] = before[f];
      newValue[String(f)] = after[f];
    }
  }
  return changedFields.length ? { changedFields, oldValue, newValue } : null;
}

// ---------------------------------------------------------------------------------------------
// Zod primitives (lenient: Google-shaped checks happen in handlers so errors carry platform codes)
// ---------------------------------------------------------------------------------------------

export const zId = z.string().min(1);
export const zIds = z.array(z.string().min(1)).min(1).max(10_000);
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const zStatusEP = z.enum(["ENABLED", "PAUSED"]);
export const zMatchType = z.enum(["BROAD", "PHRASE", "EXACT"]);
export const zExempt = z.array(z.string()).optional().describe("Policy topics to request an exemption for (e.g. TRADEMARKS_IN_AD_TEXT), like 'Submit for review' in the UI.");
export const zSimImage = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fileSizeBytes: z.number().int().nonnegative().default(150_000),
  mimeType: z.enum(["image/jpeg", "image/png", "image/gif"]).default("image/jpeg"),
  alt: z.string().max(200).default(""),
  placeholder: z.object({ background: z.string(), foreground: z.string(), glyph: z.string() }).default({ background: "#E8EAED", foreground: "#3C4043", glyph: "🖼" }),
  dataUrl: z.string().max(400_000).optional(),
});

/** Like .partial() but without inner .default()s, so omitted keys stay undefined (update payloads). */
export function partialNoDefaults<T extends z.ZodRawShape>(obj: z.ZodObject<T>): z.ZodObject<{ [K in keyof T]: z.ZodOptional<z.ZodType<z.output<T[K]>>> }> {
  const shape: Record<string, z.ZodType> = {};
  for (const [k, v] of Object.entries(obj.shape)) shape[k] = (v instanceof z.ZodDefault ? (v.unwrap() as z.ZodType) : (v as z.ZodType)).optional();
  return z.object(shape) as never;
}

// ---------------------------------------------------------------------------------------------
// Validation primitives
// ---------------------------------------------------------------------------------------------

export function checkName(name: string, max: number, field = "name"): string {
  const t = name.trim();
  if (!t) googleFail("EMPTY", { field });
  if (textLength(t) > max) googleFail("TOO_LONG", { field, params: { max } });
  return t;
}

export function checkText(text: string, max: number, field: string, key: GoogleErrorKey = "TOO_LONG", opts: { allowEmpty?: boolean; length?: (s: string) => number } = {}): string {
  const t = text.trim();
  if (!t && !opts.allowEmpty) googleFail("EMPTY", { field });
  if ((opts.length ?? textLength)(t) > max) googleFail(key, { field, params: { max, field: humanField(field) } });
  return t;
}

function humanField(field: string): string {
  const last = field.split(".").filter((p) => !/^\d+$/.test(p) && p !== "text").pop() ?? field;
  return last.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).trim();
}

/** Budget amount: ≥ $0.01, a multiple of $0.01, ≤ max. */
export function checkBudgetAmount(v: number, field: string): number {
  if (!Number.isFinite(v) || v < DAILY_BUDGET.minAmount) googleFail("BUDGET_TOO_SMALL", { field, params: { min: formatMoney(DAILY_BUDGET.minAmount) } });
  if (!isCurrencyUnit(v)) googleFail("BUDGET_NOT_MULTIPLE", { field });
  if (v > DAILY_BUDGET.maxAmount) googleFail("BUDGET_TOO_LARGE", { field });
  return Math.round(v * 100) / 100;
}

/** CPC / CPM / CPV bid. */
export function checkBid(v: number, field: string, max: number = BID_LIMITS.maxCpc): number {
  if (!Number.isFinite(v) || v < BID_LIMITS.minCpc) googleFail("BID_TOO_SMALL", { field });
  if (v > max) googleFail("BID_TOO_BIG", { field });
  if (!isCurrencyUnit(v)) googleFail("BID_FRACTIONAL", { field });
  return Math.round(v * 100) / 100;
}

export function checkRange(v: number, min: number, max: number, field: string, fmt: (n: number) => string = String): number {
  if (!Number.isFinite(v) || v < min) googleFail("TOO_LOW", { field, params: { min: fmt(min) } });
  if (v > max) googleFail("TOO_HIGH", { field, params: { max: fmt(max) } });
  return v;
}

/** Bid modifier ratio (1 = none). Devices allow 0 (-100%). */
export function checkBidModifier(v: number | null | undefined, field: string, device = false): number | null {
  if (v === null || v === undefined) return null;
  const min = device ? 0 : 0.1;
  if (!Number.isFinite(v) || v < min || v > 10) googleFail("BID_MODIFIER_RANGE", { field, message: device ? "Enter a bid adjustment between -100% and +900%" : undefined });
  return Math.round(v * 10000) / 10000;
}

const utf8Bytes = (s: string): number => new TextEncoder().encode(s).length;

/** Final URL rules: http(s) protocol, valid host with a TLD, ≤ 2,084 bytes. */
export function checkUrl(raw: string, field: string, maxBytes: number = FIELD_LIMITS.finalUrlBytes): string {
  const url = raw.trim();
  if (!url) googleFail("REQUIRED", { field });
  if (!/^https?:\/\//i.test(url)) googleFail("MISSING_PROTOCOL", { field });
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    googleFail("INVALID_URL", { field });
  }
  if (!host.includes(".") || /\s/.test(url) || host.endsWith(".")) googleFail("INVALID_URL", { field });
  if (utf8Bytes(url) > maxBytes) googleFail("TOO_LONG", { field, params: { max: maxBytes } });
  return url;
}

export function checkUrls(urls: string[] | undefined, field: string, required: boolean, thing = "final URL"): string[] {
  const list = (urls ?? []).map((u) => u.trim()).filter(Boolean);
  if (required && list.length === 0) googleFail("REQUIRED_NONEMPTY_LIST", { field, params: { thing } });
  if (list.length > 10) googleFail("TOO_MANY", { field, params: { max: 10, thing: "URLs" } });
  return list.map((u, i) => checkUrl(u, `${field}.${i}`));
}

/** Tracking template: must contain a landing-page ValueTrack parameter ({lpurl} family) or be a full URL with it. */
export function checkTrackingTemplate(v: string | null | undefined, field = "trackingTemplate"): string | null {
  if (v === null || v === undefined || v.trim() === "") return null;
  const t = v.trim();
  if (textLength(t) > FIELD_LIMITS.trackingTemplate) googleFail("TOO_LONG", { field, params: { max: FIELD_LIMITS.trackingTemplate } });
  if (!/\{(lpurl|lpurl\+\d|unescapedlpurl|escapedlpurl|escapedlpurl\+\d)\}/i.test(t))
    googleFail("INVALID_VALUE", { field, message: "Tracking template must include {lpurl} or another landing page ValueTrack parameter" });
  return t;
}

export function checkFinalUrlSuffix(v: string | null | undefined, field = "finalUrlSuffix"): string | null {
  if (v === null || v === undefined || v.trim() === "") return null;
  const t = v.trim().replace(/^[?&]/, "");
  if (/\s/.test(t) || !/^[^=&]+=[^&]*(&[^=&]+=[^&]*)*$/.test(t)) googleFail("INVALID_VALUE", { field, message: "Enter parameters like param1=value1&param2=value2" });
  if (textLength(t) > FIELD_LIMITS.finalUrlSuffix) googleFail("TOO_LONG", { field, params: { max: FIELD_LIMITS.finalUrlSuffix } });
  return t;
}

export function checkCustomParameters(list: Array<{ key: string; value: string }> | undefined, field = "customParameters"): Array<{ key: string; value: string }> {
  const out = list ?? [];
  if (out.length > FIELD_LIMITS.customParametersPerEntity) googleFail("TOO_MANY", { field, params: { max: FIELD_LIMITS.customParametersPerEntity, thing: "custom parameters" } });
  const seen = new Set<string>();
  out.forEach((p, i) => {
    if (!/^[A-Za-z0-9]+$/.test(p.key)) googleFail("INVALID_VALUE", { field: `${field}.${i}.key`, message: "Custom parameter names can only contain letters and numbers" });
    if (p.key.length > FIELD_LIMITS.customParameterKey) googleFail("TOO_LONG", { field: `${field}.${i}.key`, params: { max: FIELD_LIMITS.customParameterKey } });
    if (p.value.length > FIELD_LIMITS.customParameterValue) googleFail("TOO_LONG", { field: `${field}.${i}.value`, params: { max: FIELD_LIMITS.customParameterValue } });
    if (seen.has(p.key)) googleFail("DUPLICATE_ELEMENT", { field: `${field}.${i}.key`, params: { thing: "custom parameter names" } });
    seen.add(p.key);
  });
  return out;
}

export function checkDate(d: string, field: string): ISODate {
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(d + "T00:00:00Z").getTime()) && new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;
  if (!ok) googleFail("INVALID_DATE", { field });
  return d;
}

/** Image metadata checks. `spec` narrows to one ratio; otherwise any IMAGE_SPECS ratio is accepted. Returns matched spec id. */
export function checkImage(img: SimImage, field: string, spec?: ImageSpec["id"] | Array<ImageSpec["id"]>, allowGif = false): ImageSpec["id"] {
  const formats: readonly string[] = allowGif ? [...IMAGE_FILE_RULES.formats, "image/gif"] : IMAGE_FILE_RULES.formats;
  if (!formats.includes(img.mimeType)) googleFail("IMAGE_FORMAT", { field });
  if (img.fileSizeBytes > IMAGE_FILE_RULES.maxFileSizeBytes) googleFail("IMAGE_FILE_TOO_LARGE", { field });
  const candidates = spec === undefined ? (Object.keys(IMAGE_SPECS) as Array<ImageSpec["id"]>) : Array.isArray(spec) ? spec : [spec];
  const ratio = img.width / img.height;
  const match = candidates.find((id) => {
    const s = IMAGE_SPECS[id];
    const want = s.ratio[0] / s.ratio[1];
    return Math.abs(ratio - want) / want <= s.ratioTolerance;
  });
  if (!match) {
    const labels = candidates.map((id) => IMAGE_SPECS[id].ratio.join(":")).join(" or ");
    googleFail("IMAGE_ASPECT_RATIO", { field, params: { ratio: labels } });
  }
  const s = IMAGE_SPECS[match];
  if (img.width < s.minimum[0] || img.height < s.minimum[1]) googleFail("IMAGE_TOO_SMALL", { field, params: { min: `${s.minimum[0]} x ${s.minimum[1]}` } });
  return match;
}

/** Asset field type -> required image spec(s). */
export const FIELD_IMAGE_SPECS: Partial<Record<GoogleAssetFieldType, Array<ImageSpec["id"]>>> = {
  MARKETING_IMAGE: ["LANDSCAPE"],
  SQUARE_MARKETING_IMAGE: ["SQUARE"],
  PORTRAIT_MARKETING_IMAGE: ["PORTRAIT"],
  TALL_PORTRAIT_MARKETING_IMAGE: ["TALL_PORTRAIT"],
  LOGO: ["LOGO_SQUARE"],
  LANDSCAPE_LOGO: ["LOGO_LANDSCAPE"],
  BUSINESS_LOGO: ["LOGO_SQUARE"],
  AD_IMAGE: ["SQUARE", "LANDSCAPE"],
};

/** Image asset id exists, belongs to the customer, is an IMAGE and fits the field type. */
export function checkImageAsset(draft: SimState, customerId: string, assetId: string, fieldType: GoogleAssetFieldType, field: string, allowGif = false): GoogleAsset {
  const a = draft.google.assets[assetId];
  if (!a || a.customerId !== customerId) return googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset" }, field });
  if (a.data.type !== "IMAGE") return googleFail("INVALID_VALUE", { field, message: "Select an image asset" });
  checkImage(a.data.image, field, FIELD_IMAGE_SPECS[fieldType], allowGif);
  return a;
}

export function checkVideoAsset(draft: SimState, customerId: string, assetId: string, field: string): GoogleAsset & { data: { type: "YOUTUBE_VIDEO" } } {
  const a = draft.google.assets[assetId];
  if (!a || a.customerId !== customerId) return googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset" }, field });
  if (a.data.type !== "YOUTUBE_VIDEO") return googleFail("INVALID_VALUE", { field, message: "Select a YouTube video" });
  return a as GoogleAsset & { data: { type: "YOUTUBE_VIDEO" } };
}

// ---------------------------------------------------------------------------------------------
// Assets created implicitly (RSA text, PMax text/images/videos)
// ---------------------------------------------------------------------------------------------

/** Reuse an identical TEXT asset (Google dedupes text assets) or create one. */
export function upsertTextAsset(draft: SimState, ctx: Ctx, customerId: string, text: string): GoogleAsset {
  const existing = Object.values(draft.google.assets).find((a) => a.customerId === customerId && a.data.type === "TEXT" && a.data.text === text);
  if (existing) return existing;
  const id = googleId(ctx, "asset");
  const asset: GoogleAsset = { id, customerId, name: null, type: "TEXT", data: { type: "TEXT", text }, source: "ADVERTISER", policy: pendingPolicy(ctx.now), createdAt: ctx.now, updatedAt: ctx.now };
  draft.google.assets[id] = asset;
  return asset;
}

export function createImageAsset(draft: SimState, ctx: Ctx, customerId: string, image: SimImage, name: string | null): GoogleAsset {
  const id = googleId(ctx, "asset");
  const asset: GoogleAsset = { id, customerId, name, type: "IMAGE", data: { type: "IMAGE", image }, source: "ADVERTISER", policy: pendingPolicy(ctx.now), createdAt: ctx.now, updatedAt: ctx.now };
  draft.google.assets[id] = asset;
  return asset;
}

export function upsertVideoAsset(draft: SimState, ctx: Ctx, customerId: string, v: { youtubeVideoId: string; title?: string; durationSeconds: number; orientation?: "LANDSCAPE" | "SQUARE" | "VERTICAL" }, field: string): GoogleAsset {
  if (!/^[A-Za-z0-9_-]{11}$/.test(v.youtubeVideoId)) googleFail("INVALID_VALUE", { field: `${field}.youtubeVideoId`, message: "Enter a valid YouTube video URL or ID" });
  const existing = Object.values(draft.google.assets).find((a) => a.customerId === customerId && a.data.type === "YOUTUBE_VIDEO" && a.data.youtubeVideoId === v.youtubeVideoId);
  if (existing) return existing;
  const id = googleId(ctx, "asset");
  const asset: GoogleAsset = {
    id,
    customerId,
    name: v.title ?? null,
    type: "YOUTUBE_VIDEO",
    data: { type: "YOUTUBE_VIDEO", youtubeVideoId: v.youtubeVideoId, title: v.title ?? `YouTube video ${v.youtubeVideoId}`, durationSeconds: v.durationSeconds, orientation: v.orientation ?? "LANDSCAPE" },
    source: "ADVERTISER",
    policy: pendingPolicy(ctx.now),
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
  draft.google.assets[id] = asset;
  return asset;
}

// ---------------------------------------------------------------------------------------------
// Policy review (src/policy reviewAd -> GooglePolicySummary)
// ---------------------------------------------------------------------------------------------

export interface ReviewSubject {
  entity: string;
  adFormat?: string;
  headlines?: string[];
  longHeadlines?: string[];
  descriptions?: string[];
  displayPaths?: string[];
  sitelinks?: AdReviewInput["sitelinks"];
  callouts?: string[];
  structuredSnippets?: string[];
  businessName?: string;
  cta?: string;
  finalUrl?: string | null;
  fields?: TextField[];
  creatives?: CreativeInput[];
  locations?: string[];
}

/** Sim crawl result for a final URL: URLs whose path contains "404" / "not-found" return HTTP 404 (teaching hook). */
export function landingStatus(url: string): "ok" | "not_found" {
  try {
    const u = new URL(url);
    return /(^|[/_-])(404|not-found|notfound|broken)([/_.-]|$)/i.test(u.pathname) ? "not_found" : "ok";
  } catch {
    return "ok";
  }
}

/** Run the shared policy library for a Google entity. Consumes exactly one draw from ctx.rng. */
export function runReview(draft: SimState, ctx: Ctx, customerId: string, subjectId: string, s: ReviewSubject, mode: "create" | "edit" = "create"): ReviewOutcome {
  const brand = brandOf(draft, customerId);
  const customer = draft.google.customers[customerId];
  let displayUrl: string | undefined;
  if (s.finalUrl) {
    try {
      displayUrl = new URL(s.finalUrl).hostname.replace(/^www\./, "");
    } catch {
      displayUrl = undefined;
    }
  }
  const input: AdReviewInput = {
    platform: "google",
    entity: s.entity,
    adFormat: s.adFormat,
    headlines: s.headlines,
    longHeadlines: s.longHeadlines,
    descriptions: s.descriptions,
    displayPaths: s.displayPaths,
    sitelinks: s.sitelinks,
    callouts: s.callouts,
    structuredSnippets: s.structuredSnippets,
    businessName: s.businessName,
    cta: s.cta,
    fields: s.fields,
    creatives: s.creatives,
    landingPage: s.finalUrl ? { finalUrl: s.finalUrl, displayUrl, status: landingStatus(s.finalUrl) } : undefined,
    brand: brand as AdReviewInput["brand"],
    targeting: { locations: s.locations ?? ["US"] },
    verification: {
      identity: customer?.advertiserVerification.status === "VERIFIED",
      financialServices: customer?.financialServicesVerification?.status === "VERIFIED",
      trademarks: brand ? [brand.name.toLowerCase(), ...(brand.identity?.businessName ? [brand.identity.businessName.toLowerCase()] : [])] : [],
    },
    accountHistory: { ...accountPolicyHistory(draft, customerId), accountAgeDays: Math.max(0, daysBetween(accountDate(draft, customerId, draft.accounts[customerId]?.createdAt ?? draft.now), accountDate(draft, customerId))) },
    subjectId,
  };
  return reviewAd(input, ctx.rng, { now: ctx.now, backlogMultiplier: reviewDelayMultiplier(draft, "google"), mode });
}

const DECISION_STATUS: Record<ReviewOutcome["decision"], GooglePolicyApprovalStatus> = { approved: "APPROVED", approved_limited: "APPROVED_LIMITED", rejected: "DISAPPROVED" };

export function topicsFromFindings(findings: ReviewOutcome["findings"], filter?: (f: ReviewOutcome["findings"][number]) => boolean): GooglePolicyTopicEntry[] {
  return findings
    .filter((f) => f.severity !== "warning" && (!filter || filter(f)))
    .map((f) => ({
      topic: f.topic,
      type: f.severity === "disapproved" ? "PROHIBITED" : "LIMITED",
      evidences: f.triggers.map((t) => t.excerpt ?? t.field).filter(Boolean),
      constraints: f.limitedIn ?? [],
    }));
}

/** Policy summary for a freshly submitted entity: under review until reviewCompletesAt, outcome pre-decided. */
export function policyFromOutcome(outcome: ReviewOutcome, now: string): GooglePolicySummary {
  return {
    reviewStatus: "REVIEW_IN_PROGRESS",
    approvalStatus: "UNKNOWN",
    topics: [],
    reviewStartedAt: now,
    reviewCompletesAt: outcome.reviewCompleteAt ?? addHours(now, Math.max(1, outcome.reviewMinutes / 60)),
    pendingOutcome: { approvalStatus: DECISION_STATUS[outcome.decision], topics: topicsFromFindings(outcome.findings) },
    review: outcome,
    appeal: null,
  };
}

/** Per-asset verdict -> policy summary sharing the parent's review timing and outcome. */
export function policyForAssetResult(outcome: ReviewOutcome, result: ReviewOutcome["assetResults"][number] | undefined, now: string): GooglePolicySummary {
  const base = policyFromOutcome(outcome, now);
  if (!result) return { ...base, pendingOutcome: { approvalStatus: "APPROVED", topics: [] } };
  const ids = new Set(result.policyIds);
  return {
    ...base,
    pendingOutcome: { approvalStatus: DECISION_STATUS[result.decision], topics: topicsFromFindings(outcome.findings, (f) => ids.has(f.policyId)) },
  };
}

/**
 * Google reports editorial findings at submit time (POLICY_FINDING_ERROR) and editorial issues can't be exempted:
 * they must be edited. Other findings go into the pending review. `exempt` lists topics the user chose to submit anyway.
 */
export function assertNoSubmitTimeFindings(outcome: ReviewOutcome, exempt: string[] = []): void {
  for (const f of outcome.findings) {
    if (f.severity !== "disapproved" || f.falsePositive || !f.policyId.startsWith("google.editorial")) continue;
    if (exempt.includes(f.topic)) continue;
    const trig = f.triggers[0];
    const field = trig ? policyFieldToPath(trig.field) : undefined;
    const isHeadline = !!trig && /^(headlines|longHeadlines)\[/.test(trig.field);
    let key: GoogleErrorKey = "POLICY_FINDING";
    if (f.topic === "CAPITALIZATION") key = "EXCESSIVE_CAPITALIZATION";
    else if (f.topic === "PUNCTUATION") key = isHeadline && trig?.excerpt?.includes("!") && !/!{2,}/.test(trig.excerpt) ? "EXCLAMATION_IN_HEADLINE" : "EXCESSIVE_PUNCTUATION";
    googleFail(key, {
      field,
      params: { policy: f.policyName },
      message: key === "POLICY_FINDING" ? `${f.policyName}: ${f.explanation.split(/(?<=\.)\s/)[0]} (Editorial)` : undefined,
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Bidding / learning helpers
// ---------------------------------------------------------------------------------------------

export const isAutomated = (type: GoogleCampaign["bidding"]["type"]): boolean => BID_STRATEGIES[type].automated;
export const isSmartBidding = (type: GoogleCampaign["bidding"]["type"]): boolean => BID_STRATEGIES[type].smartBidding;

/** Put a campaign's bid strategy into a learning period (≤ 7 days). Only automated strategies learn. */
export function triggerLearning(c: GoogleCampaign, status: "LEARNING_NEW" | "LEARNING_SETTING_CHANGE" | "LEARNING_COMPOSITION_CHANGE" | "LEARNING_CONVERSION_TYPE_CHANGE" | "LEARNING_CONVERSION_SETTING_CHANGE", now: string, opts: { smartOnly?: boolean } = {}): void {
  if (!isAutomated(c.bidding.type)) return;
  if (opts.smartOnly && !isSmartBidding(c.bidding.type)) return;
  const bs = c.serving.bidStrategy;
  bs.status = status;
  bs.reasons = [status];
  bs.learningStartedAt = now;
  bs.learningEndsAt = addDays(dateOf(now), LEARNING.maxDays) + now.slice(10);
}

/** User email shown in Access & security for the simulated learner. */
export const YOU = SIM_USER.email;

/** Days from a to b inclusive. */
export const flightDays = (start: ISODate, end: ISODate): number => daysBetween(start, end) + 1;

/** Sorted unique strings. */
export const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];
