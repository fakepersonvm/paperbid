// OWNER: meta commands team. Shared helpers for Meta command handlers: zod building blocks,
// draft semantics, error helpers, normalization of partial inputs, brand lookups.
//
// Field paths in SimError.field are ENTITY-RELATIVE dot paths (e.g. "budget.amount",
// "audience.ageMin", "creative.primaryTexts.0") for create/update/publish, so the edit panel can map
// them to inputs regardless of which command produced them. meta.campaign.createWithChildren prefixes
// them with "campaign.", "adSet." or "ad.".

import { z } from "zod";
import type { Actor, Ctx, SimError, SimState } from "../../core/types.ts";
import { SimFailure } from "../../core/types.ts";
import type { ISODateTime } from "../../core/time.ts";
import { ensureMetaAccount, getMetaAdAccount, metaError, findLocation, defaultAudience, defaultPlacements } from "../model.ts";
import type { MetaErrorKey } from "../spec/errors.ts";
import type {
  MetaAdAccountSettings,
  MetaAudienceTargeting,
  MetaBusiness,
  MetaCreativeSpec,
  MetaGeoLocation,
  MetaPlacementSettings,
  MetaAttributionSetting,
  MetaDraft,
} from "../types.ts";
import { META_BUDGET_TYPES, META_BID_STRATEGIES } from "../spec/bidding.ts";
import { META_PLACEMENT_POSITIONS, META_PUBLISHER_PLATFORMS, META_DEVICES } from "../spec/placements.ts";
import { META_ATTRIBUTION_MODELS } from "../spec/attribution.ts";
import { GENDERS, LOCATION_TYPES } from "../spec/audiences.ts";
import { META_AD_FORMATS, META_CTA_TYPES, META_AD_DESTINATIONS, CREATIVE_ENHANCEMENTS } from "../spec/creative.ts";
import { META_STANDARD_EVENTS, META_APP_EVENTS } from "../spec/events.ts";

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

const API_ACTORS: Actor[] = ["api", "mcp", "cli"];

/** Template error (spec/errors.ts) as a value, for collecting validation errors. */
export function err(ctx: Pick<Ctx, "actor"> | null, key: MetaErrorKey, vars: Record<string, string | number> = {}, field?: string): SimError {
  return metaError(key, vars, { field, actor: ctx?.actor });
}

/** Error with Meta-style copy that has no template in spec/errors.ts. Same "(#code) " prefix rule. */
export function customErr(ctx: Pick<Ctx, "actor"> | null, o: { code?: string; title: string; message: string; field?: string; platformCode?: number }): SimError {
  const platformCode = o.platformCode ?? 100;
  const prefix = ctx && API_ACTORS.includes(ctx.actor) ? `(#${platformCode}) ` : "";
  return { code: o.code ?? "invalid_parameter", title: o.title, message: prefix + o.message, platformCode, field: o.field };
}

export function raise(e: SimError): never {
  throw new SimFailure(e);
}

export function failCustom(ctx: Pick<Ctx, "actor"> | null, o: { code?: string; title: string; message: string; field?: string; platformCode?: number }): never {
  raise(customErr(ctx, o));
}

/** Prefix the field of an error (createWithChildren: "adSet." etc). */
export function prefixField(e: SimError, prefix: string): SimError {
  return { ...e, field: e.field ? `${prefix}.${e.field}` : prefix };
}

// ---------------------------------------------------------------------------------------------
// Account helpers
// ---------------------------------------------------------------------------------------------

/** getMetaAdAccount + ensureMetaAccount. Every account-scoped command calls this first. */
export function metaAccount(draft: SimState, ctx: Ctx, accountId: string): { settings: MetaAdAccountSettings; business: MetaBusiness } {
  getMetaAdAccount(draft, accountId, ctx);
  const settings = ensureMetaAccount(draft, ctx, accountId);
  const business = draft.meta.businesses[settings.businessId]!;
  return { settings, business };
}

export function getBusiness(state: SimState, businessId: string, ctx: Pick<Ctx, "actor">, field = "businessId"): MetaBusiness {
  const b = state.meta.businesses[businessId];
  if (!b) raise(err(ctx, "notFound", { id: businessId }, field));
  return b;
}

export function brandOf(state: SimState, accountId: string) {
  const acct = state.accounts[accountId];
  return acct ? state.brands[acct.brandId] : undefined;
}

export function brandCountry(state: SimState, accountId: string): string {
  const b = brandOf(state, accountId);
  return b?.identity?.address?.country ?? "US";
}

/** Default "asDraft": Ads Manager (user) saves drafts; Marketing API actors write live. */
export function resolveAsDraft(ctx: Ctx, asDraft: boolean | undefined): boolean {
  return asDraft ?? ctx.actor === "user";
}

// ---------------------------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------------------------

export const isoNorm = (s: string): ISODateTime => new Date(s).toISOString();
export const round2 = (n: number) => Math.round(n * 100) / 100;

export function isValidUrl(s: string | null | undefined): boolean {
  if (!s) return false;
  try {
    const u = new URL(s);
    return (u.protocol === "http:" || u.protocol === "https:") && /\.[a-z]{2,}$/i.test(u.hostname);
  } catch {
    return false;
  }
}

export const DOMAIN_RE = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*\.[a-z]{2,24}$/i;
export function normalizeDomain(s: string): string {
  return s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
}

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Deep merge of plain objects (arrays and primitives replace). Used to apply partial nested changes. */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (patch === undefined) return base;
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch as T;
  if (base === null || typeof base !== "object" || Array.isArray(base)) return structuredClone(patch) as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v === undefined) continue;
    out[k] = deepMerge(out[k], v);
  }
  return out as T;
}

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Drop undefined keys (zod partials). */
export function defined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Stage `changes` as an unpublished draft on a published entity (Ads Manager "In draft"). Keys
 * whose value equals the published value are dropped; an empty draft is cleared. */
export function stageDraft<T extends object>(entity: { draft: MetaDraft<T> | null; updatedAt: string } & object, changes: Partial<T>, ctx: Ctx): void {
  const merged: Record<string, unknown> = { ...((entity.draft?.changes as Record<string, unknown>) ?? {}) };
  for (const [k, v] of Object.entries(changes)) {
    if (v === undefined) continue;
    if (same((entity as Record<string, unknown>)[k], v)) delete merged[k];
    else merged[k] = v;
  }
  if (Object.keys(merged).length === 0) {
    entity.draft = null;
  } else {
    entity.draft = {
      changes: merged as Partial<T>,
      createdAt: entity.draft?.createdAt ?? ctx.now,
      updatedAt: ctx.now,
      actor: ctx.actor,
    };
  }
  entity.updatedAt = ctx.now;
}

// ---------------------------------------------------------------------------------------------
// zod building blocks
// ---------------------------------------------------------------------------------------------

export const zId = z.string().min(1);
export const zDateTime = z.iso.datetime({ offset: true });
export const zAsDraft = z
  .boolean()
  .optional()
  .describe("Save as an unpublished draft (Ads Manager behavior). Defaults to true for the UI and false for API/MCP/CLI actors (the Marketing API writes live).");
export const zLevel = z.enum(["campaign", "adset", "ad"]);
export const zBudget = z.object({ type: z.enum(META_BUDGET_TYPES), amount: z.number().finite().positive().max(100_000_000) });
export const zBidStrategy = z.enum(META_BID_STRATEGIES);
export const zMoney = z.number().finite().nonnegative().max(100_000_000);

export const zBudgetScheduleInput = z.object({
  startTime: zDateTime,
  endTime: zDateTime,
  increaseType: z.enum(["PERCENT", "AMOUNT"]),
  value: z.number().finite().positive(),
});
export const zBudgetSchedule = zBudgetScheduleInput.extend({ id: z.string().optional() });

export const zSchedule = z.object({ startTime: zDateTime.optional(), endTime: zDateTime.nullable().optional() });

export const zDaypart = z.object({
  days: z.array(z.number().int().min(0).max(6)).min(1),
  startMinute: z.number().int().min(0).max(1440),
  endMinute: z.number().int().min(0).max(1440),
});

export const zAttribution = z.object({
  model: z.enum(META_ATTRIBUTION_MODELS).optional(),
  clickThroughDays: z.union([z.literal(1), z.literal(7)]).optional(),
  engageThroughDays: z.union([z.literal(0), z.literal(1)]).optional(),
  viewThroughDays: z.union([z.literal(0), z.literal(1)]).optional(),
});

export const zGeoLocation = z.object({
  key: z.string().min(1).describe('Location key: "US", "US-TX", "city:2424766", "zip:77479" or "pin:<lat>,<lng>".'),
  name: z.string().optional(),
  type: z.enum(["country", "region", "city", "zip", "dma", "pin"]).optional(),
  countryCode: z.string().length(2).optional(),
  radius: z.number().positive().nullable().optional(),
  radiusUnit: z.enum(["mile", "kilometer"]).nullable().optional(),
});

export const zTargetingItem = z.object({ id: z.string(), name: z.string().optional(), type: z.enum(["interests", "behaviors", "demographics"]).optional() });

export const zAudience = z.object({
  advantageAudience: z.boolean().optional(),
  locations: z
    .object({
      include: z.array(zGeoLocation).optional(),
      exclude: z.array(zGeoLocation).optional(),
      locationType: z.enum(LOCATION_TYPES).optional(),
    })
    .optional(),
  minAgeControl: z.number().int().min(18).max(65).optional(),
  languages: z.array(z.number().int()).optional(),
  excludedCustomAudienceIds: z.array(z.string()).optional(),
  ageMin: z.number().int().min(13).max(65).optional(),
  ageMax: z.number().int().min(13).max(65).optional(),
  gender: z.enum(GENDERS).optional(),
  customAudienceIds: z.array(z.string()).optional(),
  detailedTargeting: z.array(z.array(zTargetingItem)).optional(),
  detailedTargetingExclusions: z.array(zTargetingItem).optional(),
  advantageDetailedTargeting: z.boolean().optional(),
  advantageLookalike: z.boolean().optional(),
  advantageCustomAudience: z.boolean().optional(),
  savedAudienceId: z.string().nullable().optional(),
  connections: z.object({ pageIds: z.array(z.string()).optional(), excludePageIds: z.array(z.string()).optional() }).optional(),
});
export type AudienceInput = z.infer<typeof zAudience>;

export const zPlacements = z.object({
  mode: z.enum(["advantage", "manual"]).optional(),
  devices: z.enum(META_DEVICES).optional(),
  platforms: z.array(z.enum(META_PUBLISHER_PLATFORMS)).optional(),
  positions: z.array(z.enum(META_PLACEMENT_POSITIONS)).optional(),
  mobileOs: z.enum(["all", "ios", "android"]).optional(),
  wifiOnly: z.boolean().optional(),
  limitedSpend: z
    .array(z.enum(META_PLACEMENT_POSITIONS))
    .optional()
    .describe("\"Allow limited spending to excluded placements\" (Sales, Leads, Traffic, Engagement and App promotion): excluded positions that may still get up to 5% of the budget in total when that's likely to improve performance. Ads Manager turns it on by default when you exclude placements; the API (like Meta's placement_soft_opt_out) only when you list positions here. Empty list = fully excluded."),
});

export const zConversionEvent = z.object({
  datasetId: z.string().nullable().optional(),
  appId: z.string().nullable().optional(),
  eventName: z.union([z.enum(META_STANDARD_EVENTS), z.enum(META_APP_EVENTS), z.literal("custom_conversion")]),
  customConversionId: z.string().nullable().optional(),
});

export const zMediaRef = z.object({
  kind: z.enum(["image", "video"]),
  id: z.string().min(1).describe("Image hash or video id from the media library."),
  crops: z.record(z.string(), z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })).optional(),
  thumbnailImageHash: z.string().nullable().optional(),
});

export const zCarouselCard = z.object({
  id: z.string().optional(),
  media: zMediaRef,
  headline: z.string().optional(),
  description: z.string().optional(),
  url: z.string().optional(),
  callToAction: z.enum(META_CTA_TYPES).nullable().optional(),
});

const enhancementIds = CREATIVE_ENHANCEMENTS.map((e) => e.id) as [string, ...string[]];

export const zCreative = z.object({
  format: z.enum(META_AD_FORMATS).optional(),
  media: z.array(zMediaRef).optional(),
  primaryTexts: z.array(z.string()).optional(),
  headlines: z.array(z.string()).optional(),
  descriptions: z.array(z.string()).optional(),
  callToAction: z.enum(META_CTA_TYPES).optional(),
  destination: z
    .object({
      type: z.enum(META_AD_DESTINATIONS).optional(),
      url: z.string().nullable().optional(),
      displayLink: z.string().nullable().optional(),
      deepLink: z.string().nullable().optional(),
      phoneNumber: z.string().nullable().optional(),
      leadFormId: z.string().nullable().optional(),
      appId: z.string().nullable().optional(),
      messageTemplate: z.string().nullable().optional(),
      instantExperienceId: z.string().nullable().optional(),
    })
    .optional(),
  carousel: z.object({ cards: z.array(zCarouselCard), autoOrderByPerformance: z.boolean().optional(), endCard: z.boolean().optional() }).nullable().optional(),
  collection: z.object({ coverMedia: zMediaRef, productSetId: z.string().nullable().optional(), catalogId: z.string().nullable().optional() }).nullable().optional(),
  catalog: z.object({ catalogId: z.string(), productSetId: z.string().nullable().optional(), mediaStyle: z.enum(["carousel", "collection", "single"]).optional() }).nullable().optional(),
  existingPost: z.object({ postId: z.string() }).nullable().optional(),
  // partialRecord: zod 4 treats enum-keyed z.record as exhaustive; any subset of keys is valid here.
  placementCustomizations: z.partialRecord(z.enum(["feeds", "stories_status_reels", "instream", "search", "apps_and_sites"]), zMediaRef).optional(),
  enhancements: z.partialRecord(z.enum(enhancementIds), z.boolean()).optional(),
  multiAdvertiserAds: z.boolean().optional(),
  partnership: z.object({ creatorUsername: z.string().min(1) }).nullable().optional(),
  translations: z.record(z.string(), z.object({ primaryText: z.string(), headline: z.string(), description: z.string() })).optional(),
});
export type CreativeInput = z.infer<typeof zCreative>;

export const zIdentity = z.object({
  pageId: z.string().nullable().optional(),
  instagramAccountId: z.string().nullable().optional(),
  useFacebookPageForInstagram: z.boolean().optional(),
});

export const zTracking = z.object({
  websiteEvents: z.boolean().optional(),
  datasetId: z.string().nullable().optional(),
  appEvents: z.boolean().optional(),
  offlineEvents: z.boolean().optional(),
  urlParameters: z.string().optional(),
});

// ---------------------------------------------------------------------------------------------
// Normalizers (partial input -> full shapes)
// ---------------------------------------------------------------------------------------------

export function normalizeGeo(g: z.infer<typeof zGeoLocation>): MetaGeoLocation {
  const known = findLocation(g.key);
  let type: MetaGeoLocation["type"] = g.type ?? (known?.type as MetaGeoLocation["type"]) ?? "country";
  let countryCode = g.countryCode ?? known?.countryCode ?? "US";
  let name = g.name ?? known?.name ?? g.key;
  if (g.key.startsWith("zip:")) {
    type = "zip";
    name = g.name ?? g.key.slice(4);
    countryCode = g.countryCode ?? "US";
  } else if (g.key.startsWith("pin:")) {
    type = "pin";
    name = g.name ?? `Dropped pin (${g.key.slice(4)})`;
  }
  const radiusAllowed = type === "city" || type === "pin" || type === "zip";
  const radius = radiusAllowed ? (g.radius ?? (type === "city" || type === "pin" ? 25 : null)) : null;
  return { key: g.key, name, type, countryCode, radius, radiusUnit: radius !== null ? (g.radiusUnit ?? "mile") : null };
}

export function applyAudienceInput(base: MetaAudienceTargeting, input: AudienceInput | undefined): MetaAudienceTargeting {
  if (!input) return base;
  const out: MetaAudienceTargeting = deepMerge(base, { ...input, locations: undefined, connections: undefined });
  if (input.locations) {
    out.locations = {
      include: input.locations.include ? input.locations.include.map(normalizeGeo) : base.locations.include,
      exclude: input.locations.exclude ? input.locations.exclude.map(normalizeGeo) : base.locations.exclude,
      locationType: input.locations.locationType ?? base.locations.locationType,
    };
  }
  if (input.connections) out.connections = { pageIds: input.connections.pageIds ?? base.connections.pageIds, excludePageIds: input.connections.excludePageIds ?? base.connections.excludePageIds };
  if (input.detailedTargeting) out.detailedTargeting = input.detailedTargeting.map((g) => g.map((i) => ({ id: i.id, name: i.name ?? i.id, type: i.type ?? "interests" })));
  if (input.detailedTargetingExclusions) out.detailedTargetingExclusions = input.detailedTargetingExclusions.map((i) => ({ id: i.id, name: i.name ?? i.id, type: i.type ?? "interests" }));
  return out;
}

export function normalizeAudience(input: AudienceInput | undefined, countryCode: string): MetaAudienceTargeting {
  return applyAudienceInput(defaultAudience(countryCode), input);
}

export function normalizePlacements(input: z.infer<typeof zPlacements> | undefined, base: MetaPlacementSettings = defaultPlacements()): MetaPlacementSettings {
  const out = deepMerge(base, input ?? {});
  if (out.mode === "advantage") {
    out.platforms = [];
    out.positions = [];
  } else if (input?.positions && !input.platforms) {
    out.platforms = [...new Set(out.positions.map((p) => p.split(":")[0] as MetaPlacementSettings["platforms"][number]))];
  }
  return out;
}

export function normalizeAttribution(input: z.infer<typeof zAttribution> | undefined, base: MetaAttributionSetting): MetaAttributionSetting {
  return deepMerge(base, input ?? {});
}

export function applyCreativeInput(base: MetaCreativeSpec, input: CreativeInput | undefined, ctx: Ctx): MetaCreativeSpec {
  if (!input) return base;
  const out: MetaCreativeSpec = deepMerge(base, { ...input, carousel: undefined, collection: undefined, catalog: undefined, enhancements: undefined, placementCustomizations: undefined });
  if (input.carousel !== undefined) {
    out.carousel = input.carousel
      ? {
          cards: input.carousel.cards.map((c) => ({
            id: c.id ?? `card_${ctx.nextId("meta:id:card")}`,
            media: { ...c.media, crops: c.media.crops as never, thumbnailImageHash: c.media.thumbnailImageHash ?? null },
            headline: c.headline ?? "",
            description: c.description ?? "",
            url: c.url ?? "",
            callToAction: c.callToAction ?? null,
          })),
          autoOrderByPerformance: input.carousel.autoOrderByPerformance ?? base.carousel?.autoOrderByPerformance ?? true,
          endCard: input.carousel.endCard ?? base.carousel?.endCard ?? true,
        }
      : null;
  }
  if (input.collection !== undefined)
    out.collection = input.collection ? { coverMedia: input.collection.coverMedia as never, productSetId: input.collection.productSetId ?? null, catalogId: input.collection.catalogId ?? null } : null;
  if (input.catalog !== undefined) out.catalog = input.catalog ? { catalogId: input.catalog.catalogId, productSetId: input.catalog.productSetId ?? null, mediaStyle: input.catalog.mediaStyle ?? "carousel" } : null;
  if (input.enhancements) out.enhancements = { ...base.enhancements, ...input.enhancements } as MetaCreativeSpec["enhancements"];
  if (input.placementCustomizations) out.placementCustomizations = { ...input.placementCustomizations } as MetaCreativeSpec["placementCustomizations"];
  if (input.media) out.media = input.media as MetaCreativeSpec["media"];
  return out;
}

/** Default Advantage+ creative enhancements Ads Manager pre-checks (API callers opt in explicitly). */
export function defaultEnhancements(): MetaCreativeSpec["enhancements"] {
  const out: MetaCreativeSpec["enhancements"] = {};
  for (const e of CREATIVE_ENHANCEMENTS) if (e.defaultOn) out[e.id] = true;
  return out;
}

/** "<name> - Copy", "<name> - Copy 2", ... (Ads Manager duplicate naming). */
export function copyName(name: string, taken: Set<string>): string {
  const base = name.replace(/ - Copy( \d+)?$/, "");
  let candidate = `${base} - Copy`;
  for (let i = 2; taken.has(candidate); i++) candidate = `${base} - Copy ${i}`;
  taken.add(candidate);
  return candidate.slice(0, 400);
}

/** Simulated, deterministic number string of `len` digits. */
export function fakeDigits(seed: number, key: string, len: number): string {
  let s = "";
  let i = 0;
  while (s.length < len) {
    let h = 0x811c9dc5;
    for (const ch of `${seed}:${key}:${i++}`) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 0x01000193);
    }
    s += String(h >>> 0);
  }
  return s.slice(0, len);
}
