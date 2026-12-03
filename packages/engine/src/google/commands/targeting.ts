// OWNER: google-commands. Targeting criteria (campaign & ad group): locations + proximity, languages, devices,
// ad schedule, demographics, audience segments, placements/topics/content keywords. Payload schemas, Google
// validation (AD_SCHEDULE_*, PROXIMITY_RADIUS, BID_MODIFIER_RANGE, TARGET_AND_EXCLUDE, CRITERION_NOT_ALLOWED) and
// replace-set writers. Sources: SOURCES.locationOptions, SOURCES.adSchedule, SOURCES.audienceSegments,
// SOURCES.bidAdjustments (spec/sources.ts). Verified 2026-11.

import { z } from "zod";
import type { Ctx, SimState } from "../../core/types.ts";
import { googleFail, googleId } from "../model.ts";
import type {
  DayOfWeek,
  Device,
  GoogleAdGroup,
  GoogleAdGroupCriterion,
  GoogleCampaign,
  GoogleCampaignCriterion,
  GoogleCriterionTarget,
} from "../types.ts";
import { ACCOUNT_LIMITS, FIELD_LIMITS } from "../spec/limits.ts";
import { AD_SCHEDULE_RULES, AGE_RANGES, AUDIENCE_SEGMENTS, GENDERS, GEO_TARGETS, INCOME_RANGES, LANGUAGES, PARENTAL_STATUSES } from "../spec/targeting.ts";
import { CAMPAIGN_TYPES, CAMPAIGN_TYPE_LABEL } from "../spec/campaign-types.ts";
import { checkBidModifier, checkBid } from "./shared.ts";

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

const zDay = z.enum(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]);
export const zDevice = z.enum(["MOBILE", "DESKTOP", "TABLET", "CONNECTED_TV"]);
export const zAgeRange = z.enum(["AGE_RANGE_18_24", "AGE_RANGE_25_34", "AGE_RANGE_35_44", "AGE_RANGE_45_54", "AGE_RANGE_55_64", "AGE_RANGE_65_UP", "AGE_RANGE_UNDETERMINED"]);
export const zGender = z.enum(["MALE", "FEMALE", "UNDETERMINED"]);
export const zParental = z.enum(["PARENT", "NOT_A_PARENT", "UNDETERMINED"]);
export const zIncome = z.enum(["INCOME_RANGE_0_50", "INCOME_RANGE_50_60", "INCOME_RANGE_60_70", "INCOME_RANGE_70_80", "INCOME_RANGE_80_90", "INCOME_RANGE_90_UP", "INCOME_RANGE_UNDETERMINED"]);

const zProximity = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radius: z.number(),
  radiusUnits: z.enum(["MILES", "KILOMETERS"]).default("MILES"),
  address: z.string().max(500).nullable().optional(),
});

export const zLocation = z.union([
  z.object({ geoTargetConstantId: z.number().int(), bidModifier: z.number().nullable().optional() }),
  z.object({ proximity: zProximity, bidModifier: z.number().nullable().optional() }),
]);
export type LocationInput = z.infer<typeof zLocation>;

export const zSchedule = z.object({
  dayOfWeek: zDay,
  startHour: z.number().int().min(0).max(23),
  startMinute: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(45)]).default(0),
  endHour: z.number().int().min(0).max(24),
  endMinute: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(45)]).default(0),
  bidModifier: z.number().nullable().optional(),
});
export type ScheduleInput = z.infer<typeof zSchedule>;

export const zDeviceModifiers = z
  .object({ MOBILE: z.number().nullable().optional(), DESKTOP: z.number().nullable().optional(), TABLET: z.number().nullable().optional(), CONNECTED_TV: z.number().nullable().optional() })
  .describe("Bid adjustment per device as a ratio: 1 = none, 1.2 = +20%, 0 = -100% (exclude the device).");

export const zSegmentType = z.enum(["USER_LIST", "AFFINITY", "IN_MARKET", "LIFE_EVENT", "DETAILED_DEMOGRAPHIC", "CUSTOM_SEGMENT"]);
export const zSegment = z.object({ segmentType: zSegmentType, segmentId: z.string().min(1), bidModifier: z.number().nullable().optional() });
export type SegmentInput = z.infer<typeof zSegment>;

export const zAudiences = z.object({
  segments: z.array(zSegment).max(5000).default([]),
  excluded: z.array(zSegment.omit({ bidModifier: true })).max(5000).default([]),
  mode: z.enum(["OBSERVATION", "TARGETING"]).optional().describe("Targeting narrows reach to these segments; Observation (recommended for Search) only reports and allows bid adjustments."),
  audienceId: z.string().nullable().optional().describe("Demand Gen: a saved audience from Audience manager (one per ad group)."),
});
export type AudiencesInput = z.infer<typeof zAudiences>;

export const zDemographics = z.object({
  excluded: z
    .object({ ageRanges: z.array(zAgeRange).default([]), genders: z.array(zGender).default([]), parentalStatuses: z.array(zParental).default([]), incomeRanges: z.array(zIncome).default([]) })
    .default({ ageRanges: [], genders: [], parentalStatuses: [], incomeRanges: [] })
    .describe("Demographic groups to exclude (unchecked boxes in the Demographics table)."),
  bidModifiers: z
    .array(z.object({ kind: z.enum(["AGE_RANGE", "GENDER", "PARENTAL_STATUS", "INCOME_RANGE"]), value: z.string(), bidModifier: z.number() }))
    .default([])
    .describe("Bid adjustments for included groups (ratio, 1.2 = +20%)."),
});
export type DemographicsInput = z.infer<typeof zDemographics>;

export const zContent = z.object({
  placements: z.array(z.string().min(1)).max(5000).optional().describe("Websites, YouTube channels/videos or apps: 'example.com', 'youtube.com/channel/UC...', 'youtube.com/watch?v=...', 'mobileapp::2-com.example'."),
  topics: z.array(z.object({ topicId: z.number().int().positive(), path: z.array(z.string()).default([]) })).max(500).optional(),
  contentKeywords: z.array(z.string().min(1)).max(5000).optional().describe("Display/Video content keywords (no match types)."),
  youtubeChannels: z.array(z.string().min(1)).max(5000).optional(),
  youtubeVideos: z.array(z.string().min(1)).max(5000).optional(),
  excludedPlacements: z.array(z.string().min(1)).max(65_000).optional(),
});
export type ContentInput = z.infer<typeof zContent>;

// ---------------------------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------------------------

const KNOWN_GEO = new Set(GEO_TARGETS.map((g) => g.id));
const KNOWN_LANG = new Set(LANGUAGES.map((l) => l.id));

/** Real geo target constant ids are 4–8 digits (countries 2xxx, states 21xxx, cities 10xxxxx, DMAs 200xxx). */
export function checkGeoId(id: number, field: string): number {
  if (!KNOWN_GEO.has(id) && !(id >= 2000 && id <= 99_999_999)) googleFail("INVALID_VALUE", { field, message: "Location not found. Search for a country, region, city or postal code." });
  return id;
}

export function checkLanguageId(id: number, field: string): number {
  if (!KNOWN_LANG.has(id) && !(id >= 1000 && id <= 1100)) googleFail("INVALID_VALUE", { field, message: "Language not found" });
  return id;
}

function checkProximity(p: z.infer<typeof zProximity>, field: string) {
  const maxR = p.radiusUnits === "KILOMETERS" ? FIELD_LIMITS.maxProximityRadiusKm : FIELD_LIMITS.maxProximityRadiusMiles;
  const minR = p.radiusUnits === "KILOMETERS" ? 1 : 1;
  if (!(p.radius >= minR && p.radius <= maxR)) googleFail("PROXIMITY_RADIUS", { field: `${field}.radius` });
}

export function locationTarget(l: LocationInput, field: string): GoogleCriterionTarget {
  if ("geoTargetConstantId" in l) return { kind: "LOCATION", geoTargetConstantId: checkGeoId(l.geoTargetConstantId, `${field}.geoTargetConstantId`) };
  checkProximity(l.proximity, `${field}.proximity`);
  return { kind: "PROXIMITY", lat: l.proximity.lat, lng: l.proximity.lng, radius: l.proximity.radius, radiusUnits: l.proximity.radiusUnits, address: l.proximity.address ?? null };
}

const locKey = (t: GoogleCriterionTarget): string =>
  t.kind === "LOCATION" ? `geo:${t.geoTargetConstantId}` : t.kind === "PROXIMITY" ? `prox:${t.lat.toFixed(5)},${t.lng.toFixed(5)},${t.radius}${t.radiusUnits}` : JSON.stringify(t);

export function validateLocations(targets: LocationInput[], excluded: LocationInput[], fieldT = "locations", fieldE = "excludedLocations") {
  const pos = targets.map((l, i) => ({ target: locationTarget(l, `${fieldT}.${i}`), bidModifier: checkBidModifier(l.bidModifier, `${fieldT}.${i}.bidModifier`) }));
  const neg = excluded.map((l, i) => ({ target: locationTarget(l, `${fieldE}.${i}`), bidModifier: null }));
  const prox = pos.filter((p) => p.target.kind === "PROXIMITY").length;
  if (prox > ACCOUNT_LIMITS.proximityTargetsPerCampaign) googleFail("TOO_MANY", { field: fieldT, params: { max: ACCOUNT_LIMITS.proximityTargetsPerCampaign, thing: "radius targets" } });
  if (pos.length + neg.length > ACCOUNT_LIMITS.locationTargetsPerCampaign) googleFail("TOO_MANY", { field: fieldT, params: { max: ACCOUNT_LIMITS.locationTargetsPerCampaign, thing: "locations" } });
  const seen = new Set<string>();
  pos.forEach((p, i) => {
    const k = locKey(p.target);
    if (seen.has(k)) googleFail("DUPLICATE_ELEMENT", { field: `${fieldT}.${i}`, params: { thing: "locations" } });
    seen.add(k);
  });
  neg.forEach((n, i) => {
    if (seen.has(locKey(n.target))) googleFail("TARGET_AND_EXCLUDE", { field: `${fieldE}.${i}`, params: { thing: "location" } });
  });
  return { pos, neg };
}

const minutesOf = (h: number, m: number) => h * 60 + m;

export function validateSchedule(campaignType: GoogleCampaign["type"], periods: ScheduleInput[], field = "adSchedule") {
  if (periods.length && (AD_SCHEDULE_RULES.unsupportedCampaignTypes as readonly string[]).includes(campaignType)) googleFail("APP_SCHEDULE_NOT_ALLOWED", { field });
  const byDay = new Map<DayOfWeek, Array<{ s: number; e: number; i: number }>>();
  periods.forEach((p, i) => {
    const f = `${field}.${i}`;
    if (p.endHour === 24 && p.endMinute !== 0) googleFail("AD_SCHEDULE_INVALID", { field: `${f}.endMinute` });
    const s = minutesOf(p.startHour, p.startMinute);
    const e = minutesOf(p.endHour, p.endMinute);
    if (e <= s) googleFail("AD_SCHEDULE_INVALID", { field: `${f}.endHour` });
    checkBidModifier(p.bidModifier, `${f}.bidModifier`);
    const list = byDay.get(p.dayOfWeek) ?? [];
    for (const o of list) if (s < o.e && o.s < e) googleFail("AD_SCHEDULE_OVERLAP", { field: f });
    list.push({ s, e, i });
    if (list.length > AD_SCHEDULE_RULES.maxPeriodsPerDay) googleFail("AD_SCHEDULE_TOO_MANY", { field: f });
    byDay.set(p.dayOfWeek, list);
  });
  return periods.map((p) => ({
    target: { kind: "AD_SCHEDULE" as const, dayOfWeek: p.dayOfWeek, startHour: p.startHour, startMinute: p.startMinute, endHour: p.endHour, endMinute: p.endMinute },
    bidModifier: p.bidModifier ?? null,
  }));
}

export function validateDevices(mods: z.infer<typeof zDeviceModifiers>, field = "deviceModifiers") {
  const out: Array<{ device: Device; bidModifier: number | null }> = [];
  for (const d of ["MOBILE", "DESKTOP", "TABLET", "CONNECTED_TV"] as const) {
    const v = mods[d];
    if (v === undefined) continue;
    out.push({ device: d, bidModifier: checkBidModifier(v, `${field}.${d}`, true) });
  }
  if (out.length === 4 && out.every((o) => o.bidModifier === 0)) googleFail("INVALID_VALUE", { field, message: "You can't exclude every device" });
  return out;
}

export function validateLanguages(ids: number[], field = "languages"): number[] {
  const seen = new Set<number>();
  return ids.map((id, i) => {
    checkLanguageId(id, `${field}.${i}`);
    if (seen.has(id)) googleFail("DUPLICATE_ELEMENT", { field: `${field}.${i}`, params: { thing: "languages" } });
    seen.add(id);
    return id;
  });
}

/** Audience segment exists (Google taxonomy, custom segment or your data list of this customer). */
export function segmentTarget(draft: SimState, customerId: string, s: { segmentType: SegmentInput["segmentType"]; segmentId: string }, field: string): GoogleCriterionTarget {
  if (s.segmentType === "USER_LIST") {
    const u = draft.google.userLists[s.segmentId];
    if (!u || u.customerId !== customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience segment" }, field: `${field}.segmentId` });
  } else if (s.segmentType === "CUSTOM_SEGMENT") {
    const c = draft.google.customSegments[s.segmentId];
    if (!c || c.customerId !== customerId || c.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "custom segment" }, field: `${field}.segmentId` });
  } else {
    const spec = AUDIENCE_SEGMENTS.find((a) => a.id === s.segmentId);
    if (!spec || spec.type !== s.segmentType) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience segment" }, field: `${field}.segmentId` });
  }
  return { kind: "AUDIENCE_SEGMENT", segmentType: s.segmentType, segmentId: s.segmentId };
}

const DEMO_VALUES = {
  AGE_RANGE: new Set<string>(AGE_RANGES.map((a) => a.id)),
  GENDER: new Set<string>(GENDERS.map((a) => a.id)),
  PARENTAL_STATUS: new Set<string>(PARENTAL_STATUSES.map((a) => a.id)),
  INCOME_RANGE: new Set<string>(INCOME_RANGES.map((a) => a.id)),
} as const;

export function demographicTarget(kind: keyof typeof DEMO_VALUES, value: string, field: string): GoogleCriterionTarget {
  if (!DEMO_VALUES[kind].has(value)) googleFail("INVALID_VALUE", { field });
  switch (kind) {
    case "AGE_RANGE":
      return { kind, ageRange: value as never };
    case "GENDER":
      return { kind, gender: value as never };
    case "PARENTAL_STATUS":
      return { kind, parentalStatus: value as never };
    case "INCOME_RANGE":
      return { kind, incomeRange: value as never };
  }
}

/** Placement string -> criterion target. Accepts domains, YouTube channel/video URLs, and app ids. */
export function placementTarget(raw: string, field: string): GoogleCriterionTarget {
  const p = raw.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");
  if (p.length > FIELD_LIMITS.placementUrl) googleFail("TOO_LONG", { field, params: { max: FIELD_LIMITS.placementUrl } });
  const ch = /^(?:www\.)?youtube\.com\/channel\/(UC[\w-]{10,})$/i.exec(p);
  if (ch) return { kind: "YOUTUBE_CHANNEL", channelId: ch[1]! };
  const vid = /^(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})$/i.exec(p);
  if (vid) return { kind: "YOUTUBE_VIDEO", videoId: vid[1]! };
  if (/^mobileapp::[12]-[\w.]+$/i.test(p)) return { kind: "PLACEMENT", url: p };
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?$/i.test(p)) googleFail("INVALID_PLACEMENT", { field });
  return { kind: "PLACEMENT", url: p.toLowerCase() };
}

// ---------------------------------------------------------------------------------------------
// Writers (replace-set semantics)
// ---------------------------------------------------------------------------------------------

export function newCampaignCriterion(draft: SimState, ctx: Ctx, c: GoogleCampaign, target: GoogleCriterionTarget, negative: boolean, bidModifier: number | null): GoogleCampaignCriterion {
  const id = googleId(ctx, "campaignCriterion");
  const cc: GoogleCampaignCriterion = { id, customerId: c.customerId, campaignId: c.id, negative, status: "ENABLED", target, bidModifier, createdAt: ctx.now };
  draft.google.campaignCriteria[id] = cc;
  return cc;
}

export function newAdGroupCriterion(
  draft: SimState,
  ctx: Ctx,
  g: GoogleAdGroup,
  target: GoogleCriterionTarget,
  opts: Partial<Pick<GoogleAdGroupCriterion, "negative" | "cpcBid" | "bidModifier" | "finalUrls" | "finalMobileUrls" | "trackingTemplate" | "finalUrlSuffix" | "policy" | "source" | "status">> = {},
): GoogleAdGroupCriterion {
  const id = googleId(ctx, "criterion");
  const k: GoogleAdGroupCriterion = {
    id,
    customerId: g.customerId,
    campaignId: g.campaignId,
    adGroupId: g.id,
    negative: opts.negative ?? false,
    status: opts.status ?? "ENABLED",
    target,
    cpcBid: opts.cpcBid ?? null,
    bidModifier: opts.bidModifier ?? null,
    finalUrls: opts.finalUrls ?? [],
    finalMobileUrls: opts.finalMobileUrls ?? [],
    trackingTemplate: opts.trackingTemplate ?? null,
    finalUrlSuffix: opts.finalUrlSuffix ?? null,
    labelIds: [],
    policy: opts.policy ?? null,
    quality: null,
    servingStatus: null,
    lastImpressionAt: null,
    source: opts.source ?? (ctx.actor === "api" || ctx.actor === "mcp" || ctx.actor === "cli" ? "API" : "USER"),
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
  draft.google.adGroupCriteria[id] = k;
  return k;
}

/** Delete campaign criteria of the given kinds (and negativity) — replace-set writes. */
export function clearCampaignCriteria(draft: SimState, campaignId: string, kinds: Array<GoogleCriterionTarget["kind"]>, negative?: boolean): number {
  let n = 0;
  for (const [id, cc] of Object.entries(draft.google.campaignCriteria)) {
    if (cc.campaignId !== campaignId || !kinds.includes(cc.target.kind)) continue;
    if (negative !== undefined && cc.negative !== negative) continue;
    delete draft.google.campaignCriteria[id];
    n++;
  }
  return n;
}

export function clearAdGroupCriteria(draft: SimState, adGroupId: string, kinds: Array<GoogleCriterionTarget["kind"]>, negative?: boolean): number {
  let n = 0;
  for (const [id, k] of Object.entries(draft.google.adGroupCriteria)) {
    if (k.adGroupId !== adGroupId || !kinds.includes(k.target.kind)) continue;
    if (negative !== undefined && k.negative !== negative) continue;
    delete draft.google.adGroupCriteria[id];
    n++;
  }
  return n;
}

export interface CampaignTargetingInput {
  locations?: LocationInput[];
  excludedLocations?: LocationInput[];
  languages?: number[];
  deviceModifiers?: z.infer<typeof zDeviceModifiers>;
  adSchedule?: ScheduleInput[];
  audiences?: AudiencesInput;
  demographics?: DemographicsInput;
  content?: ContentInput;
}

/** Apply campaign-level targeting with replace-set semantics per provided key. Returns a list of change summaries. */
export function applyCampaignTargeting(draft: SimState, ctx: Ctx, c: GoogleCampaign, t: CampaignTargetingInput): string[] {
  const summaries: string[] = [];
  const spec = CAMPAIGN_TYPES[c.type];
  if (t.locations !== undefined || t.excludedLocations !== undefined) {
    const current = Object.values(draft.google.campaignCriteria).filter((x) => x.campaignId === c.id && (x.target.kind === "LOCATION" || x.target.kind === "PROXIMITY"));
    const toInput = (x: GoogleCampaignCriterion): LocationInput =>
      x.target.kind === "LOCATION" ? { geoTargetConstantId: x.target.geoTargetConstantId, bidModifier: x.bidModifier } : x.target.kind === "PROXIMITY" ? { proximity: { lat: x.target.lat, lng: x.target.lng, radius: x.target.radius, radiusUnits: x.target.radiusUnits, address: x.target.address }, bidModifier: x.bidModifier } : ({} as never);
    const pos = t.locations ?? current.filter((x) => !x.negative).map(toInput);
    const neg = t.excludedLocations ?? current.filter((x) => x.negative).map(toInput);
    const v = validateLocations(pos, neg);
    clearCampaignCriteria(draft, c.id, ["LOCATION", "PROXIMITY"]);
    for (const p of v.pos) newCampaignCriterion(draft, ctx, c, p.target, false, p.bidModifier);
    for (const n of v.neg) newCampaignCriterion(draft, ctx, c, n.target, true, null);
    summaries.push(`Locations set: ${v.pos.length ? `${v.pos.length} targeted` : "All countries and territories"}${v.neg.length ? `, ${v.neg.length} excluded` : ""}`);
  }
  if (t.languages !== undefined) {
    const ids = validateLanguages(t.languages);
    clearCampaignCriteria(draft, c.id, ["LANGUAGE"]);
    for (const id of ids) newCampaignCriterion(draft, ctx, c, { kind: "LANGUAGE", languageConstantId: id }, false, null);
    summaries.push(`Languages set: ${ids.length ? ids.map((id) => LANGUAGES.find((l) => l.id === id)?.name ?? id).join(", ") : "All languages"}`);
  }
  if (t.deviceModifiers !== undefined) {
    if (c.type === "PERFORMANCE_MAX") googleFail("CRITERION_NOT_ALLOWED", { field: "deviceModifiers", params: { type: CAMPAIGN_TYPE_LABEL[c.type] }, message: "Performance Max uses device targeting in campaign settings (performanceMax.devices), not bid adjustments" });
    const mods = validateDevices(t.deviceModifiers);
    clearCampaignCriteria(draft, c.id, ["DEVICE"]);
    for (const m of mods) newCampaignCriterion(draft, ctx, c, { kind: "DEVICE", device: m.device }, false, m.bidModifier);
    summaries.push(`Device bid adjustments set (${mods.map((m) => `${m.device.toLowerCase()} ${m.bidModifier === 0 ? "-100%" : `${Math.round(((m.bidModifier ?? 1) - 1) * 100)}%`}`).join(", ") || "none"})`);
  }
  if (t.adSchedule !== undefined) {
    if (!spec.supportsAdSchedule && t.adSchedule.length) googleFail("APP_SCHEDULE_NOT_ALLOWED", { field: "adSchedule" });
    const rows = validateSchedule(c.type, t.adSchedule);
    clearCampaignCriteria(draft, c.id, ["AD_SCHEDULE"]);
    for (const r of rows) newCampaignCriterion(draft, ctx, c, r.target, false, r.bidModifier);
    summaries.push(`Ad schedule set: ${rows.length ? `${rows.length} time periods` : "All day"}`);
  }
  if (t.audiences !== undefined) {
    const a = t.audiences;
    const pos = a.segments.map((s, i) => ({ target: segmentTarget(draft, c.customerId, s, `audiences.segments.${i}`), bidModifier: checkBidModifier(s.bidModifier, `audiences.segments.${i}.bidModifier`) }));
    const neg = a.excluded.map((s, i) => segmentTarget(draft, c.customerId, s, `audiences.excluded.${i}`));
    clearCampaignCriteria(draft, c.id, ["AUDIENCE_SEGMENT", "AUDIENCE"]);
    for (const p of pos) newCampaignCriterion(draft, ctx, c, p.target, false, p.bidModifier);
    for (const n of neg) newCampaignCriterion(draft, ctx, c, n, true, null);
    if (a.mode) for (const g of Object.values(draft.google.adGroups)) if (g.campaignId === c.id) g.audienceTargetingMode = a.mode;
    summaries.push(`Audience segments set: ${pos.length} added${neg.length ? `, ${neg.length} excluded` : ""}${a.mode ? ` (${a.mode === "OBSERVATION" ? "Observation" : "Targeting"})` : ""}`);
  }
  if (t.demographics !== undefined) {
    const rows = demographicRows(t.demographics, "demographics");
    clearCampaignCriteria(draft, c.id, ["AGE_RANGE", "GENDER", "PARENTAL_STATUS", "INCOME_RANGE"]);
    for (const r of rows) newCampaignCriterion(draft, ctx, c, r.target, r.negative, r.bidModifier);
    summaries.push(`Demographics set: ${rows.filter((r) => r.negative).length} excluded`);
  }
  if (t.content !== undefined) {
    if (!["DISPLAY", "VIDEO", "DEMAND_GEN", "PERFORMANCE_MAX"].includes(c.type) && (t.content.placements?.length || t.content.topics?.length || t.content.youtubeChannels?.length || t.content.youtubeVideos?.length))
      googleFail("CRITERION_NOT_ALLOWED", { field: "content", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
    const rows = contentRows(t.content, "content");
    if (t.content.excludedPlacements !== undefined) clearCampaignCriteria(draft, c.id, ["PLACEMENT", "YOUTUBE_CHANNEL", "YOUTUBE_VIDEO"], true);
    if (t.content.placements !== undefined || t.content.youtubeChannels !== undefined || t.content.youtubeVideos !== undefined) clearCampaignCriteria(draft, c.id, ["PLACEMENT", "YOUTUBE_CHANNEL", "YOUTUBE_VIDEO"], false);
    if (t.content.topics !== undefined) clearCampaignCriteria(draft, c.id, ["TOPIC"]);
    for (const r of rows) if (r.target.kind !== "KEYWORD") newCampaignCriterion(draft, ctx, c, r.target, r.negative, null);
    summaries.push(`Content targeting set (${rows.length} items)`);
  }
  return summaries;
}

const j = (a: string, b: string | number): string => (a ? `${a}.${b}` : String(b));

export function demographicRows(d: DemographicsInput, field: string) {
  const rows: Array<{ target: GoogleCriterionTarget; negative: boolean; bidModifier: number | null }> = [];
  const ex = d.excluded;
  const pairs: Array<[keyof typeof DEMO_VALUES, string[]]> = [
    ["AGE_RANGE", ex.ageRanges],
    ["GENDER", ex.genders],
    ["PARENTAL_STATUS", ex.parentalStatuses],
    ["INCOME_RANGE", ex.incomeRanges],
  ];
  for (const [kind, values] of pairs) values.forEach((v, i) => rows.push({ target: demographicTarget(kind, v, j(field, `excluded.${i}`)), negative: true, bidModifier: null }));
  const all = [AGE_RANGES, GENDERS].map((x) => x.length);
  if (ex.ageRanges.length >= all[0]! || ex.genders.length >= all[1]!) googleFail("INVALID_VALUE", { field: j(field, "excluded"), message: "You can't exclude every age range or gender" });
  d.bidModifiers.forEach((b, i) => {
    const key = `${b.kind}:${b.value}`;
    if (rows.some((r) => r.negative && `${r.target.kind}:${Object.values(r.target)[1]}` === key)) googleFail("TARGET_AND_EXCLUDE", { field: j(field, `bidModifiers.${i}`), params: { thing: "demographic" } });
    rows.push({ target: demographicTarget(b.kind, b.value, j(field, `bidModifiers.${i}.value`)), negative: false, bidModifier: checkBidModifier(b.bidModifier, j(field, `bidModifiers.${i}.bidModifier`)) });
  });
  return rows;
}

export function contentRows(c: ContentInput, field: string) {
  const rows: Array<{ target: GoogleCriterionTarget; negative: boolean }> = [];
  (c.placements ?? []).forEach((p, i) => rows.push({ target: placementTarget(p, j(field, `placements.${i}`)), negative: false }));
  (c.excludedPlacements ?? []).forEach((p, i) => rows.push({ target: placementTarget(p, j(field, `excludedPlacements.${i}`)), negative: true }));
  (c.youtubeChannels ?? []).forEach((ch, i) => {
    if (!/^UC[\w-]{10,}$/.test(ch)) googleFail("INVALID_PLACEMENT", { field: j(field, `youtubeChannels.${i}`) });
    rows.push({ target: { kind: "YOUTUBE_CHANNEL", channelId: ch }, negative: false });
  });
  (c.youtubeVideos ?? []).forEach((v, i) => {
    if (!/^[\w-]{11}$/.test(v)) googleFail("INVALID_PLACEMENT", { field: j(field, `youtubeVideos.${i}`) });
    rows.push({ target: { kind: "YOUTUBE_VIDEO", videoId: v }, negative: false });
  });
  (c.topics ?? []).forEach((t) => rows.push({ target: { kind: "TOPIC", topicId: t.topicId, path: t.path }, negative: false }));
  (c.contentKeywords ?? []).forEach((k) => rows.push({ target: { kind: "KEYWORD", text: k.trim().toLowerCase(), matchType: "BROAD" }, negative: false }));
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const k = `${r.negative}:${JSON.stringify(r.target)}`;
    if (seen.has(k)) googleFail("DUPLICATE_ELEMENT", { field: field || undefined, params: { thing: "placements" }, message: `Duplicate targeting item at position ${i + 1}` });
    seen.add(k);
  });
  const posKeys = new Set(rows.filter((r) => !r.negative).map((r) => JSON.stringify(r.target)));
  if (rows.some((r) => r.negative && posKeys.has(JSON.stringify(r.target)))) googleFail("TARGET_AND_EXCLUDE", { field: field || undefined, params: { thing: "placement" } });
  return rows;
}

/** Ad group level audiences / demographics / content writers. */
export function applyAdGroupAudiences(draft: SimState, ctx: Ctx, g: GoogleAdGroup, c: GoogleCampaign, a: AudiencesInput): { added: number; excluded: number } {
  if (c.type === "APP") googleFail("CRITERION_NOT_ALLOWED", { field: "segments", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
  const pos = a.segments.map((s, i) => ({ target: segmentTarget(draft, c.customerId, s, `segments.${i}`), bidModifier: checkBidModifier(s.bidModifier, `segments.${i}.bidModifier`) }));
  const neg = a.excluded.map((s, i) => segmentTarget(draft, c.customerId, s, `excluded.${i}`));
  const posKeys = new Set(pos.map((p) => JSON.stringify(p.target)));
  neg.forEach((n, i) => {
    if (posKeys.has(JSON.stringify(n))) googleFail("TARGET_AND_EXCLUDE", { field: `excluded.${i}`, params: { thing: "audience segment" } });
  });
  if (posKeys.size !== pos.length) googleFail("DUPLICATE_ELEMENT", { field: "segments", params: { thing: "audience segments" } });
  let audienceTarget: GoogleCriterionTarget | null = null;
  if (a.audienceId !== undefined && a.audienceId !== null) {
    if (c.type !== "DEMAND_GEN" && c.type !== "VIDEO" && c.type !== "DISPLAY") googleFail("CRITERION_NOT_ALLOWED", { field: "audienceId", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
    const aud = draft.google.audiences[a.audienceId];
    if (!aud || aud.customerId !== c.customerId || aud.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience" }, field: "audienceId" });
    audienceTarget = { kind: "AUDIENCE", audienceId: a.audienceId };
  }
  clearAdGroupCriteria(draft, g.id, ["AUDIENCE_SEGMENT"]);
  if (a.audienceId !== undefined) clearAdGroupCriteria(draft, g.id, ["AUDIENCE"]);
  for (const p of pos) newAdGroupCriterion(draft, ctx, g, p.target, { bidModifier: p.bidModifier });
  for (const n of neg) newAdGroupCriterion(draft, ctx, g, n, { negative: true });
  if (audienceTarget) newAdGroupCriterion(draft, ctx, g, audienceTarget);
  if (a.mode) g.audienceTargetingMode = a.mode;
  return { added: pos.length + (audienceTarget ? 1 : 0), excluded: neg.length };
}

export function applyAdGroupDemographics(draft: SimState, ctx: Ctx, g: GoogleAdGroup, c: GoogleCampaign, d: DemographicsInput): number {
  if (c.type === "PERFORMANCE_MAX" || c.type === "APP") googleFail("CRITERION_NOT_ALLOWED", { field: "excluded", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
  if (c.type === "SEARCH" && d.excluded.incomeRanges.length + d.excluded.parentalStatuses.length > 0) {
    // Household income and parental status are available on Search too (2026), keep allowed.
  }
  const rows = demographicRows(d, "");
  clearAdGroupCriteria(draft, g.id, ["AGE_RANGE", "GENDER", "PARENTAL_STATUS", "INCOME_RANGE"]);
  for (const r of rows) newAdGroupCriterion(draft, ctx, g, r.target, { negative: r.negative, bidModifier: r.bidModifier });
  return rows.length;
}

export function applyAdGroupContent(draft: SimState, ctx: Ctx, g: GoogleAdGroup, c: GoogleCampaign, content: ContentInput & { placementBids?: Record<string, number> }): number {
  if (!["DISPLAY", "VIDEO", "DEMAND_GEN"].includes(c.type)) googleFail("CRITERION_NOT_ALLOWED", { field: "placements", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
  if (c.type === "DEMAND_GEN" && content.contentKeywords?.length) googleFail("CRITERION_NOT_ALLOWED", { field: "contentKeywords", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
  const rows = contentRows(content, "");
  if (content.placements !== undefined || content.youtubeChannels !== undefined || content.youtubeVideos !== undefined) clearAdGroupCriteria(draft, g.id, ["PLACEMENT", "YOUTUBE_CHANNEL", "YOUTUBE_VIDEO"], false);
  if (content.excludedPlacements !== undefined) clearAdGroupCriteria(draft, g.id, ["PLACEMENT", "YOUTUBE_CHANNEL", "YOUTUBE_VIDEO"], true);
  if (content.topics !== undefined) clearAdGroupCriteria(draft, g.id, ["TOPIC"]);
  if (content.contentKeywords !== undefined) clearAdGroupCriteria(draft, g.id, ["KEYWORD"], false);
  for (const r of rows) {
    const bid = r.target.kind === "PLACEMENT" && content.placementBids?.[r.target.url] !== undefined ? checkBid(content.placementBids[r.target.url]!, "placementBids") : null;
    newAdGroupCriterion(draft, ctx, g, r.target, { negative: r.negative, cpcBid: bid });
  }
  return rows.length;
}
