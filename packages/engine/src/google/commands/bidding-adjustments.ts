// OWNER: google-features. Smart Bidding advanced controls (Tools > Bid strategies > Advanced controls):
// seasonality adjustments and data exclusions, as customer-level resources with CAMPAIGN or CHANNEL scope
// (API BiddingSeasonalityAdjustment / BiddingDataExclusion). Delivery reads them in delivery/bidding-adjustments.ts.
// Rules: spec/bidding-adjustments.ts. Sources: SOURCES.seasonalityAdjustments, SOURCES.seasonalityAdjustmentsApi,
// SOURCES.dataExclusions, SOURCES.dataExclusionsApi. Verified 2026-11-30.

import { z } from "zod";
import { defineCommand, defineQuery, type Ctx, type SimState } from "../../core/types.ts";
import type { ISODateTime } from "../../core/time.ts";
import { googleFail } from "../model.ts";
import type { Device, GoogleBiddingAdjustment, GoogleCampaignType } from "../types.ts";
import { BIDDING_ADJUSTMENTS, type BiddingAdjustmentUiStatus } from "../spec/bidding-adjustments.ts";
import { CAMPAIGN_TYPE_IDS, CAMPAIGN_TYPE_LABEL } from "../spec/campaign-types.ts";
import { checkName, checkText, customerFor, inPath, logChange, uniq, zId } from "./shared.ts";
import { accountZone } from "../../core/clock.ts";
import { addDays, zonedInstant, zonedStartOfDay } from "../../core/time.ts";

const KIND_LABEL = { SEASONALITY_ADJUSTMENT: "Seasonality adjustment", DATA_EXCLUSION: "Data exclusion" } as const;

const zDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z?)?$/, "Use YYYY-MM-DD, YYYY-MM-DD HH:mm or an ISO date-time")
  .describe("Account time. Date-only end dates mean the end of that day.");

const zCommon = {
  name: z.string(),
  description: z.string().optional(),
  scope: z.enum(["CAMPAIGN", "CHANNEL"]).describe("CAMPAIGN: the listed campaigns. CHANNEL: every campaign of the listed campaign types, including ones created later."),
  campaignIds: z.array(zId).optional(),
  channelTypes: z.array(z.enum(CAMPAIGN_TYPE_IDS)).optional(),
  devices: z.array(z.enum(["MOBILE", "DESKTOP", "TABLET"])).optional().describe("Leave empty for all devices."),
  start: zDateTime,
  end: zDateTime,
};

/** Normalize to an hour-precision UTC instant. Values without an offset are account time ("yyyy-MM-dd HH:mm:ss"
 * in the account time zone, like the API's start_date_time / end_date_time); date-only `end` values mean the end of
 * that day. An explicit "Z" or offset is honored as given. */
function toInstant(v: string, field: string, isEnd: boolean, tz: string): ISODateTime {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(v);
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(v);
  let t: number;
  if (dateOnly) t = Date.parse(zonedStartOfDay(isEnd ? addDays(v, 1) : v, tz));
  else if (m) t = Date.parse(zonedInstant(m[1]!, tz, Number(m[2]), 0));
  else t = Date.parse(v.replace(" ", "T"));
  if (!Number.isFinite(t)) googleFail("INVALID_VALUE", { field, message: "Enter a valid date and time" });
  const d = new Date(t);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

function adjustments(draft: SimState): Record<string, GoogleBiddingAdjustment> {
  return (draft.google.biddingAdjustments ??= {});
}

function newId(ctx: Ctx): string {
  return String(11_000_000 + ctx.nextId("google:biddingAdjustment") * 7_919);
}

export function biddingAdjustmentStatus(a: GoogleBiddingAdjustment, now: ISODateTime): BiddingAdjustmentUiStatus {
  if (a.status === "REMOVED") return "Removed";
  if (now < a.start) return "Upcoming";
  return now < a.end ? "Active" : "Ended";
}

interface Resolved {
  scope: "CAMPAIGN" | "CHANNEL";
  campaignIds: string[];
  channelTypes: GoogleCampaignType[];
  devices: Device[];
  start: ISODateTime;
  end: ISODateTime;
}

function resolveScope(
  draft: SimState,
  customerId: string,
  kind: GoogleBiddingAdjustment["kind"],
  p: { scope: "CAMPAIGN" | "CHANNEL"; campaignIds?: string[]; channelTypes?: GoogleCampaignType[]; devices?: Device[]; start: string; end: string },
): Resolved {
  const types = kind === "SEASONALITY_ADJUSTMENT" ? BIDDING_ADJUSTMENTS.seasonality.campaignTypes : BIDDING_ADJUSTMENTS.exclusions.campaignTypes;
  const what = kind === "SEASONALITY_ADJUSTMENT" ? "Seasonality adjustments" : "Data exclusions";
  let campaignIds: string[] = [];
  let channelTypes: GoogleCampaignType[] = [];
  if (p.scope === "CAMPAIGN") {
    if (p.channelTypes?.length) googleFail("VALUE_MUST_BE_UNSET", { field: "channelTypes", message: "Campaign types are only used with the campaign type scope" });
    campaignIds = uniq(p.campaignIds ?? []);
    if (!campaignIds.length) googleFail("REQUIRED_NONEMPTY_LIST", { field: "campaignIds", params: { thing: "campaign" } });
    if (campaignIds.length > BIDDING_ADJUSTMENTS.maxCampaignsPerItem) googleFail("TOO_MANY", { field: "campaignIds", params: { max: BIDDING_ADJUSTMENTS.maxCampaignsPerItem.toLocaleString("en-US"), thing: "campaigns" }, message: `Select up to ${BIDDING_ADJUSTMENTS.maxCampaignsPerItem.toLocaleString("en-US")} campaigns` });
    campaignIds.forEach((id, i) =>
      inPath(`campaignIds.${i}`, () => {
        const c = draft.google.campaigns[id];
        if (!c || c.customerId !== customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "campaign" } });
        if (c.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "campaign" } });
        if (!types.includes(c.type)) googleFail("INVALID_VALUE", { message: `${what} aren't available for ${CAMPAIGN_TYPE_LABEL[c.type]} campaigns` });
      }),
    );
  } else {
    if (p.campaignIds?.length) googleFail("VALUE_MUST_BE_UNSET", { field: "campaignIds", message: "Campaigns are only used with the campaign scope" });
    channelTypes = uniq(p.channelTypes ?? []);
    if (!channelTypes.length) googleFail("REQUIRED_NONEMPTY_LIST", { field: "channelTypes", params: { thing: "campaign type" } });
    channelTypes.forEach((t, i) => {
      if (!types.includes(t)) googleFail("INVALID_VALUE", { field: `channelTypes.${i}`, message: `${what} aren't available for ${CAMPAIGN_TYPE_LABEL[t]} campaigns` });
    });
  }
  const tz = accountZone(draft, customerId);
  const start = toInstant(p.start, "start", false, tz);
  const end = toInstant(p.end, "end", true, tz);
  if (end <= start) googleFail("INVALID_VALUE", { field: "end", message: "End date must be after the start date" });
  return { scope: p.scope, campaignIds, channelTypes, devices: uniq(p.devices ?? []), start, end };
}

function checkModifier(v: number, field: string): number {
  const S = BIDDING_ADJUSTMENTS.seasonality;
  if (!Number.isFinite(v) || v < S.minModifier || v > S.maxModifier)
    googleFail("INVALID_VALUE", { field, message: `Enter a conversion rate change between -90% and +900% (a modifier from ${S.minModifier} to ${S.maxModifier})` });
  return Math.round(v * 100) / 100;
}

function checkUniqueName(draft: SimState, customerId: string, kind: GoogleBiddingAdjustment["kind"], name: string, selfId: string | null) {
  const dup = Object.values(adjustments(draft)).some((a) => a.id !== selfId && a.customerId === customerId && a.kind === kind && a.status !== "REMOVED" && a.name.toLowerCase() === name.toLowerCase());
  if (dup) googleFail("DUPLICATE_NAME", { field: "name", params: { thing: KIND_LABEL[kind].toLowerCase() }, message: `A ${KIND_LABEL[kind].toLowerCase()} with this name already exists` });
}

function warningsFor(kind: GoogleBiddingAdjustment["kind"], r: { start: string; end: string }): string[] {
  const days = (Date.parse(r.end) - Date.parse(r.start)) / 86_400_000;
  if (kind === "SEASONALITY_ADJUSTMENT" && days > BIDDING_ADJUSTMENTS.seasonality.warnDays) return [BIDDING_ADJUSTMENTS.seasonality.longWarning];
  if (kind === "DATA_EXCLUSION" && days > BIDDING_ADJUSTMENTS.exclusions.warnDays) return [BIDDING_ADJUSTMENTS.exclusions.longWarning];
  return [];
}

const fmtWhen = (a: Pick<GoogleBiddingAdjustment, "start" | "end">) => `${a.start.slice(0, 16).replace("T", " ")} to ${a.end.slice(0, 16).replace("T", " ")}`;

function existing(draft: SimState, ctx: Ctx, id: string, kind: GoogleBiddingAdjustment["kind"], field: string): GoogleBiddingAdjustment {
  const a = draft.google.biddingAdjustments?.[id];
  if (!a || a.kind !== kind) googleFail("RESOURCE_NOT_FOUND", { field, params: { entity: KIND_LABEL[kind].toLowerCase() } });
  customerFor(draft, ctx, a.customerId);
  if (a.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { field, params: { entity: KIND_LABEL[kind].toLowerCase() } });
  return a;
}

function makeCommands(kind: GoogleBiddingAdjustment["kind"]) {
  const seasonal = kind === "SEASONALITY_ADJUSTMENT";
  const ns = seasonal ? "google.seasonalityAdjustment" : "google.dataExclusion";
  const label = KIND_LABEL[kind];
  const idField = seasonal ? "seasonalityAdjustmentId" : "dataExclusionId";
  const createSchema = seasonal
    ? z.object({ customerId: zId, ...zCommon, conversionRateModifier: z.number().describe("Expected conversion rate multiplier, 0.1-10 (1.3 = +30%, 0.7 = -30%).") })
    : z.object({ customerId: zId, ...zCommon });
  const updateSchema = z.object({
    [idField]: zId,
    name: z.string().optional(),
    description: z.string().optional(),
    scope: zCommon.scope.optional(),
    campaignIds: zCommon.campaignIds,
    channelTypes: zCommon.channelTypes,
    devices: zCommon.devices,
    start: zDateTime.optional(),
    end: zDateTime.optional(),
    ...(seasonal ? { conversionRateModifier: z.number().optional() } : {}),
  });
  return [
    defineCommand({
      type: `${ns}.create`,
      description: seasonal
        ? "Create a seasonality adjustment (Tools > Bid strategies > Advanced controls): tell Smart Bidding to expect a conversion rate change during a short future event such as a flash sale (best for 1-7 days). Applies to the listed campaigns (scope CAMPAIGN) or every campaign of the listed types (scope CHANNEL), optionally only some devices. Search, Shopping, Demand Gen and Display use it with Target CPA / Target ROAS; Performance Max and App with every bid strategy. Returns {id, warnings}."
        : "Create a data exclusion (Tools > Bid strategies > Advanced controls): tell Smart Bidding to ignore data from a period with a conversion tracking problem (past dates, or ahead of a planned outage). Search, Display, Shopping and Performance Max. Reports still show the excluded conversions. Returns {id, warnings}.",
      schema: createSchema,
      handler(draft, p0, ctx) {
        const p = p0 as z.infer<typeof createSchema> & { conversionRateModifier?: number };
        customerFor(draft, ctx, p.customerId);
        const name = checkName(p.name, BIDDING_ADJUSTMENTS.maxNameLength);
        const description = p.description ? checkText(p.description, BIDDING_ADJUSTMENTS.maxDescriptionLength, "description", "TOO_LONG", { allowEmpty: true }) : "";
        checkUniqueName(draft, p.customerId, kind, name, null);
        const r = resolveScope(draft, p.customerId, kind, p);
        if (seasonal && r.end <= ctx.now) googleFail("INVALID_VALUE", { field: "end", message: "Seasonality adjustments are for upcoming events. Choose an end date in the future." });
        if (!seasonal) {
          const active = Object.values(adjustments(draft)).filter((a) => a.customerId === p.customerId && a.kind === "DATA_EXCLUSION" && a.status === "ENABLED").length;
          if (active >= BIDDING_ADJUSTMENTS.exclusions.maxActivePerAccount) googleFail("ACCOUNT_LIMIT", { params: { max: String(BIDDING_ADJUSTMENTS.exclusions.maxActivePerAccount), thing: "active data exclusions" } });
        }
        const a: GoogleBiddingAdjustment = {
          id: newId(ctx),
          customerId: p.customerId,
          kind,
          name,
          description,
          status: "ENABLED",
          ...r,
          conversionRateModifier: seasonal ? checkModifier(p.conversionRateModifier!, "conversionRateModifier") : null,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        };
        adjustments(draft)[a.id] = a;
        logChange(draft, ctx, {
          customerId: a.customerId,
          resourceType: "BIDDING_STRATEGY",
          resourceId: a.id,
          operation: "CREATE",
          campaignId: a.campaignIds.length === 1 ? a.campaignIds[0]! : null,
          adGroupId: null,
          changedFields: ["name", "scope", "start", "end", ...(seasonal ? ["conversionRateModifier"] : [])],
          oldValue: null,
          newValue: { name, scope: a.scope, start: a.start, end: a.end, conversionRateModifier: a.conversionRateModifier },
          summary: `${label} "${name}" created: ${fmtWhen(a)}${seasonal ? `, conversion rate ${a.conversionRateModifier! >= 1 ? "+" : ""}${Math.round((a.conversionRateModifier! - 1) * 100)}%` : ""}`,
        });
        ctx.ref(a.id);
        return { id: a.id, warnings: warningsFor(kind, a) };
      },
    }),
    defineCommand({
      type: `${ns}.update`,
      description: `Edit a ${label.toLowerCase()}'s name, description, scope, campaigns or campaign types, devices, dates${seasonal ? " or conversion rate change" : ""}. Returns {id, warnings}.`,
      schema: updateSchema,
      handler(draft, p0, ctx) {
        const p = p0 as Record<string, unknown> & { name?: string; description?: string; scope?: "CAMPAIGN" | "CHANNEL"; campaignIds?: string[]; channelTypes?: GoogleCampaignType[]; devices?: Device[]; start?: string; end?: string; conversionRateModifier?: number };
        const a = existing(draft, ctx, p[idField] as string, kind, idField);
        const before = structuredClone(a);
        if (p.name !== undefined) {
          a.name = checkName(p.name, BIDDING_ADJUSTMENTS.maxNameLength);
          checkUniqueName(draft, a.customerId, kind, a.name, a.id);
        }
        if (p.description !== undefined) a.description = checkText(p.description, BIDDING_ADJUSTMENTS.maxDescriptionLength, "description", "TOO_LONG", { allowEmpty: true });
        const scope = p.scope ?? a.scope;
        const scopeChanged = p.scope !== undefined && p.scope !== a.scope;
        const r = resolveScope(draft, a.customerId, kind, {
          scope,
          campaignIds: scope === "CAMPAIGN" ? (p.campaignIds ?? (scopeChanged ? [] : a.campaignIds)) : p.campaignIds,
          channelTypes: scope === "CHANNEL" ? (p.channelTypes ?? (scopeChanged ? [] : a.channelTypes)) : p.channelTypes,
          devices: p.devices ?? a.devices,
          start: p.start ?? a.start,
          end: p.end ?? a.end,
        });
        Object.assign(a, r);
        if (seasonal && p.conversionRateModifier !== undefined) a.conversionRateModifier = checkModifier(p.conversionRateModifier, "conversionRateModifier");
        if (seasonal && (p.end !== undefined || p.start !== undefined) && a.end <= ctx.now) googleFail("INVALID_VALUE", { field: "end", message: "Seasonality adjustments are for upcoming events. Choose an end date in the future." });
        const fields = (["name", "description", "scope", "campaignIds", "channelTypes", "devices", "start", "end", "conversionRateModifier"] as const).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(a[k]));
        if (fields.length) {
          a.updatedAt = ctx.now;
          logChange(draft, ctx, {
            customerId: a.customerId,
            resourceType: "BIDDING_STRATEGY",
            resourceId: a.id,
            operation: "UPDATE",
            campaignId: null,
            adGroupId: null,
            changedFields: [...fields],
            oldValue: Object.fromEntries(fields.map((k) => [k, before[k]])),
            newValue: Object.fromEntries(fields.map((k) => [k, a[k]])),
            summary: `${label} "${a.name}" edited`,
          });
        }
        ctx.ref(a.id);
        return { id: a.id, warnings: warningsFor(kind, a) };
      },
    }),
    defineCommand({
      type: `${ns}.remove`,
      description: seasonal
        ? "Remove a seasonality adjustment. Smart Bidding stops using it right away."
        : "Remove a data exclusion. Google advises against removing exclusions that were already applied: Smart Bidding then learns from the broken data again.",
      schema: z.object({ [idField]: zId }),
      handler(draft, p0, ctx) {
        const p = p0 as Record<string, string>;
        const a = existing(draft, ctx, p[idField]!, kind, idField);
        a.status = "REMOVED";
        a.updatedAt = ctx.now;
        logChange(draft, ctx, { customerId: a.customerId, resourceType: "BIDDING_STRATEGY", resourceId: a.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `${label} "${a.name}" removed` });
        ctx.ref(a.id);
        const warnings = !seasonal && a.start <= ctx.now ? ["Removing an exclusion that was already applied lets Smart Bidding learn from the affected data again."] : [];
        return { id: a.id, warnings };
      },
    }),
  ];
}

export const biddingAdjustmentCommands = [...makeCommands("SEASONALITY_ADJUSTMENT"), ...makeCommands("DATA_EXCLUSION")];

export const biddingAdjustmentQueries = [
  defineQuery({
    name: "google.biddingAdjustments.list",
    description:
      "Tools > Bid strategies > Advanced controls: seasonality adjustments and data exclusions with a derived status (Upcoming, Active, Ended, Removed). Filter by kind; removed items are hidden unless includeRemoved.",
    schema: z.object({ customerId: zId, kind: z.enum(["SEASONALITY_ADJUSTMENT", "DATA_EXCLUSION"]).optional(), includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.google.biddingAdjustments ?? {})
        .filter((a) => a.customerId === p.customerId && (!p.kind || a.kind === p.kind) && (p.includeRemoved || a.status !== "REMOVED"))
        .sort((x, y) => (x.start < y.start ? 1 : x.start > y.start ? -1 : 0))
        .map((a) => ({
          ...a,
          uiStatus: biddingAdjustmentStatus(a, state.now),
          campaigns: a.campaignIds.map((id) => ({ id, name: state.google.campaigns[id]?.name ?? id })),
          channelTypeLabels: a.channelTypes.map((t) => CAMPAIGN_TYPE_LABEL[t]),
          conversionRateChangePercent: a.conversionRateModifier === null ? null : Math.round((a.conversionRateModifier - 1) * 100),
        }));
    },
  }),
];
