// Tools > Bid strategies > Advanced controls: form model for seasonality adjustments and data exclusions, with the
// same checks the engine applies (spec BIDDING_ADJUSTMENTS) and the google.seasonalityAdjustment.* /
// google.dataExclusion.* payloads. Pure TypeScript, unit tested in lib.test.ts. OWNER: google ui-create.
//
// Sources (verified 2026-11-30): seasonality adjustments https://support.google.com/google-ads/answer/10369906 ,
// data exclusions https://support.google.com/google-ads/answer/10370710 . The UI shows the conversion rate change as a
// percent (-90% to +900%); the API field is a multiplier (conversion_rate_modifier 0.1-10).

import { BIDDING_ADJUSTMENTS, type Device, type GoogleBiddingAdjustment, type GoogleCampaignType } from "./engine.ts";
import { toZonedInput } from "../../../../lib/sim/display-zone.ts";

export type AdjustmentKind = GoogleBiddingAdjustment["kind"];

export interface AdjustmentForm {
  kind: AdjustmentKind;
  name: string;
  description: string;
  scope: "CAMPAIGN" | "CHANNEL";
  campaignIds: string[];
  channelTypes: GoogleCampaignType[];
  devices: Device[];
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  /** Seasonality only: expected conversion rate change in percent ("30" = +30%). */
  changePct: string;
}

/** Row shape returned by the engine query google.biddingAdjustments.list. */
export type AdjustmentRow = GoogleBiddingAdjustment & {
  uiStatus: "Upcoming" | "Active" | "Ended" | "Removed";
  campaigns: Array<{ id: string; name: string }>;
  channelTypeLabels: string[];
  conversionRateChangePercent: number | null;
};

export const kindLabel = (k: AdjustmentKind): string => (k === "SEASONALITY_ADJUSTMENT" ? "Seasonality adjustment" : "Data exclusion");

/** Campaign types each control supports. */
export const supportedTypes = (k: AdjustmentKind): readonly GoogleCampaignType[] => (k === "SEASONALITY_ADJUSTMENT" ? BIDDING_ADJUSTMENTS.seasonality.campaignTypes : BIDDING_ADJUSTMENTS.exclusions.campaignTypes);

export function emptyAdjustment(kind: AdjustmentKind, today: string): AdjustmentForm {
  return { kind, name: "", description: "", scope: "CAMPAIGN", campaignIds: [], channelTypes: [], devices: [], startDate: today, startTime: "00:00", endDate: today, endTime: "23:59", changePct: kind === "SEASONALITY_ADJUSTMENT" ? "30" : "" };
}

/** Prefill the form from an existing row (for Edit). */
export function formFromRow(a: AdjustmentRow): AdjustmentForm {
  // Stored instants are UTC; the form shows (and sends back) account time, which the engine reads as account time.
  const split = (iso: string) => {
    const v = toZonedInput(iso);
    return [v.slice(0, 10), v.slice(11, 16)] as const;
  };
  const [sd, st] = split(a.start);
  const [ed, et] = split(a.end);
  return {
    kind: a.kind,
    name: a.name,
    description: a.description,
    scope: a.scope,
    campaignIds: [...a.campaignIds],
    channelTypes: [...a.channelTypes],
    devices: [...a.devices],
    startDate: sd,
    startTime: st,
    endDate: ed,
    endTime: et,
    changePct: a.conversionRateModifier === null ? "" : String(Math.round((a.conversionRateModifier - 1) * 100)),
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function adjustmentErrors(f: AdjustmentForm, now: string): Partial<Record<keyof AdjustmentForm, string>> {
  const out: Partial<Record<keyof AdjustmentForm, string>> = {};
  if (!f.name.trim()) out.name = "Enter a name";
  else if (f.name.trim().length > BIDDING_ADJUSTMENTS.maxNameLength) out.name = `Use ${BIDDING_ADJUSTMENTS.maxNameLength} characters or fewer`;
  if (f.description.length > BIDDING_ADJUSTMENTS.maxDescriptionLength) out.description = `Use ${BIDDING_ADJUSTMENTS.maxDescriptionLength} characters or fewer`;
  if (f.scope === "CAMPAIGN" && !f.campaignIds.length) out.campaignIds = "Select at least one campaign";
  if (f.scope === "CAMPAIGN" && f.campaignIds.length > BIDDING_ADJUSTMENTS.maxCampaignsPerItem) out.campaignIds = `Select up to ${BIDDING_ADJUSTMENTS.maxCampaignsPerItem.toLocaleString("en-US")} campaigns`;
  if (f.scope === "CHANNEL" && !f.channelTypes.length) out.channelTypes = "Select at least one campaign type";
  if (!DATE.test(f.startDate) || !TIME.test(f.startTime)) out.startDate = "Enter a start date and time";
  if (!DATE.test(f.endDate) || !TIME.test(f.endTime)) out.endDate = "Enter an end date and time";
  if (!out.startDate && !out.endDate) {
    const start = `${f.startDate} ${f.startTime}`;
    const end = `${f.endDate} ${f.endTime}`;
    if (end <= start) out.endDate = "End date must be after the start date";
    else if (f.kind === "SEASONALITY_ADJUSTMENT" && end.replace(" ", "T") <= now.slice(0, 16)) out.endDate = "Seasonality adjustments are for upcoming events. Choose an end date in the future.";
  }
  if (f.kind === "SEASONALITY_ADJUSTMENT") {
    const pct = Number(f.changePct);
    if (f.changePct.trim() === "" || !Number.isFinite(pct)) out.changePct = "Enter the expected conversion rate change";
    else if (pct < -90 || pct > 900) out.changePct = "Enter a conversion rate change between -90% and +900%";
  }
  return out;
}

/** Days between start and end, for the "works best for 1-7 days" / 14-day guidance shown before saving. */
export function adjustmentDays(f: Pick<AdjustmentForm, "startDate" | "startTime" | "endDate" | "endTime">): number {
  const t = (d: string, h: string) => Date.parse(`${d}T${h}:00Z`);
  return Math.max(0, (t(f.endDate, f.endTime) - t(f.startDate, f.startTime)) / 86_400_000);
}

/** Payload for google.seasonalityAdjustment.create / google.dataExclusion.create (dates as "YYYY-MM-DD HH:mm"). */
export function adjustmentCreatePayload(customerId: string, f: AdjustmentForm): Record<string, unknown> {
  return { customerId, ...adjustmentFields(f) };
}

/** Payload for google.seasonalityAdjustment.update / google.dataExclusion.update. */
export function adjustmentUpdatePayload(id: string, f: AdjustmentForm): Record<string, unknown> {
  return { [f.kind === "SEASONALITY_ADJUSTMENT" ? "seasonalityAdjustmentId" : "dataExclusionId"]: id, ...adjustmentFields(f) };
}

function adjustmentFields(f: AdjustmentForm): Record<string, unknown> {
  const p: Record<string, unknown> = {
    name: f.name.trim(),
    description: f.description.trim(),
    scope: f.scope,
    ...(f.scope === "CAMPAIGN" ? { campaignIds: f.campaignIds } : { channelTypes: f.channelTypes }),
    devices: f.devices,
    start: `${f.startDate} ${f.startTime}`,
    end: `${f.endDate} ${f.endTime}`,
  };
  if (f.kind === "SEASONALITY_ADJUSTMENT") p.conversionRateModifier = Math.round((1 + Number(f.changePct) / 100) * 100) / 100;
  return p;
}

export const commandFor = (k: AdjustmentKind, op: "create" | "update" | "remove"): string => `${k === "SEASONALITY_ADJUSTMENT" ? "google.seasonalityAdjustment" : "google.dataExclusion"}.${op}`;

export const removePayload = (a: Pick<GoogleBiddingAdjustment, "id" | "kind">): Record<string, string> => ({ [a.kind === "SEASONALITY_ADJUSTMENT" ? "seasonalityAdjustmentId" : "dataExclusionId"]: a.id });
