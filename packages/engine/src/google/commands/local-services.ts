// OWNER: google-features. Local Services (pay per lead) campaigns, the 2026 successor of the Local Services Ads
// dashboard inside Google Ads: setup inside google.campaign.create (type LOCAL_SERVICES), settings edits, the Leads
// inbox and the (removed) dispute flow. Delivery: delivery/local-services.ts. Rules: spec/local-services.ts.
// Source: SOURCES.lsaToPmax. Verified 2026-11-30.

import { z } from "zod";
import { defineCommand, defineQuery, type Ctx, type SimState } from "../../core/types.ts";
import { googleFail, googleId } from "../model.ts";
import type { GoogleCampaign, GoogleConversionAction, GoogleCustomer } from "../types.ts";
import { LOCAL_SERVICES } from "../spec/local-services.ts";
import { GEO_TARGETS } from "../spec/targeting.ts";
import { brandOf, customerFor, editableCampaign, logChange, uniq, zId } from "./shared.ts";
import { accountDate } from "../../core/clock.ts";

export const zLocalServicesSettings = z.object({
  jobTypes: z.array(z.string()).optional().describe("Job types to get leads for (empty = all job types in the category)."),
  messageLeads: z.boolean().optional().describe("Accept message leads (default on)."),
  bookingLeads: z.boolean().optional().describe("Accept booking leads (default off)."),
  weeklyBudget: z.number().optional().describe("Weekly budget; Google divides it by 7 into the average daily budget. Use instead of budget.amount."),
});
export type LocalServicesInput = z.infer<typeof zLocalServicesSettings>;

const LEAD_ACTION_NAME = "Local Services leads";

function categoryFor(draft: SimState, customerId: string): string {
  const brand = brandOf(draft, customerId);
  const model = (brand as { businessModel?: string } | undefined)?.businessModel;
  if (!brand || !model || !LOCAL_SERVICES.eligibleBusinessModels.includes(model))
    googleFail("CAMPAIGN_TYPE_NOT_CREATABLE", {
      field: "type",
      params: { type: "Local Services" },
      message: "Local Services campaigns are for local service businesses in eligible categories, such as plumbers, HVAC technicians, electricians, cleaners and movers.",
    });
  return LOCAL_SERVICES.categoryByVertical[brand.vertical] ?? "Home services";
}

function checkJobTypes(category: string, list: string[] | undefined, field: string): string[] {
  const allowed = LOCAL_SERVICES.jobTypes[category] ?? [];
  const out = uniq(list ?? []);
  out.forEach((j, i) => {
    if (!allowed.includes(j)) googleFail("INVALID_VALUE", { field: `${field}.${i}`, message: `"${j}" isn't a job type for ${category}. Choose from: ${allowed.join(", ")}` });
  });
  return out;
}

/** The auto-created conversion action that counts charged leads (Conversions = charged leads). */
function ensureLeadAction(draft: SimState, ctx: Ctx, cust: GoogleCustomer): GoogleConversionAction {
  const found = Object.values(draft.google.conversionActions).find((a) => a.customerId === cust.id && a.name === LEAD_ACTION_NAME && a.status !== "REMOVED");
  if (found) return found;
  const id = googleId(ctx, "conversionAction");
  const a: GoogleConversionAction = {
    id,
    customerId: cust.id,
    name: LEAD_ACTION_NAME,
    category: "QUALIFIED_LEAD",
    origin: "GOOGLE_HOSTED",
    source: "GOOGLE_HOSTED",
    status: "ENABLED",
    primaryForGoal: true,
    countingType: "MANY_PER_CLICK",
    value: { mode: "SAME_VALUE", defaultValue: 1, currencyCode: "USD", alwaysUseDefault: false },
    clickThroughLookbackWindowDays: 30,
    engagedViewLookbackWindowDays: 3,
    viewThroughLookbackWindowDays: 1,
    attributionModel: "LAST_CLICK",
    enhancedConversions: false,
    reportsNewCustomers: false,
    phoneCallDurationSeconds: null,
    tagSnippetLabel: null,
    trackingStatus: "NO_RECENT_CONVERSIONS",
    lastConversionAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
  draft.google.conversionActions[id] = a;
  // Listed under Goals but not an account-default goal: only Local Services campaigns bid on it.
  if (!cust.conversionGoals.some((g) => g.category === a.category && g.origin === a.origin)) cust.conversionGoals.push({ category: a.category, origin: a.origin, biddable: false });
  logChange(draft, ctx, { customerId: cust.id, resourceType: "CONVERSION_ACTION", resourceId: id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name", "category", "source"], oldValue: null, newValue: { name: a.name, category: a.category, source: a.source }, summary: `Conversion action "${LEAD_ACTION_NAME}" created automatically for Local Services (charged leads)` });
  return a;
}

/**
 * Called by google.campaign.create for type LOCAL_SERVICES after the campaign record exists: eligibility (business
 * model, linked Business Profile, US service area), settings, lead conversion action and campaign goals.
 */
export function setupLocalServicesCampaign(draft: SimState, ctx: Ctx, c: GoogleCampaign, input: LocalServicesInput | undefined, p: { locations?: Array<object>; adGroups?: unknown[] }): string[] {
  const cust = customerFor(draft, ctx, c.customerId);
  const category = categoryFor(draft, c.customerId);
  if (!cust.links.businessProfileId)
    googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "type", params: { entity: "account" }, message: "Link your Business Profile first (Admin > Linked accounts). Local Services campaigns use its business name, address and hours." });
  if (p.adGroups?.length) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "adGroups", params: { entity: "campaign" }, message: "Local Services campaigns are keywordless and don't use ad groups" });
  for (const [i, l] of (p.locations ?? []).entries()) {
    const geoId = (l as { geoTargetConstantId?: number }).geoTargetConstantId;
    const geo = geoId === undefined ? undefined : GEO_TARGETS.find((g) => g.id === geoId);
    if (geo && !LOCAL_SERVICES.countries.includes(geo.countryCode)) googleFail("INVALID_VALUE", { field: `locations.${i}`, message: "Local Services campaigns are available in the United States first (other countries in 2027)" });
  }
  c.localServices = {
    category,
    jobTypes: checkJobTypes(category, input?.jobTypes, "localServices.jobTypes"),
    messageLeads: input?.messageLeads ?? true,
    bookingLeads: input?.bookingLeads ?? false,
    businessProfileId: cust.links.businessProfileId,
  };
  const action = ensureLeadAction(draft, ctx, cust);
  c.conversionGoals = { useAccountDefault: false, goals: [{ category: action.category, origin: action.origin, biddable: true }], customGoalId: null, customerAcquisition: null };
  return [LOCAL_SERVICES.disputeMessage];
}

function leadsOf(draft: SimState) {
  return (draft.google.localServicesLeads ??= []);
}

export const localServicesCommands = [
  defineCommand({
    type: "google.localServices.update",
    description: "Edit a Local Services campaign's job types and lead types (messages, bookings; phone calls are always on). Business name, address and hours come from the linked Business Profile.",
    schema: z.object({ campaignId: zId, jobTypes: z.array(z.string()).optional(), messageLeads: z.boolean().optional(), bookingLeads: z.boolean().optional() }),
    handler(draft, p, ctx) {
      const c = editableCampaign(draft, ctx, p.campaignId);
      if (c.type !== "LOCAL_SERVICES" || !c.localServices) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "campaignId", params: { entity: "campaign" }, message: "This isn't a Local Services campaign" });
      const ls = c.localServices;
      const before = structuredClone(ls);
      if (p.jobTypes !== undefined) ls.jobTypes = checkJobTypes(ls.category, p.jobTypes, "jobTypes");
      if (p.messageLeads !== undefined) ls.messageLeads = p.messageLeads;
      if (p.bookingLeads !== undefined) ls.bookingLeads = p.bookingLeads;
      const fields = (["jobTypes", "messageLeads", "bookingLeads"] as const).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(ls[k]));
      if (fields.length) {
        c.updatedAt = ctx.now;
        logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: c.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, changedFields: [...fields], oldValue: Object.fromEntries(fields.map((k) => [k, before[k]])), newValue: Object.fromEntries(fields.map((k) => [k, ls[k]])), summary: `Local Services settings changed: ${fields.join(", ")}` });
      }
      ctx.ref(c.id);
      return { id: c.id, localServices: ls };
    },
  }),
  defineCommand({
    type: "google.localServices.lead.update",
    description: "Leads inbox: set a Local Services lead's status (Active, Booked, Completed, Archived).",
    schema: z.object({ leadId: zId, status: z.enum(["ACTIVE", "BOOKED", "COMPLETED", "ARCHIVED"]) }),
    handler(draft, p, ctx) {
      const lead = leadsOf(draft).find((l) => l.id === p.leadId) ?? googleFail("RESOURCE_NOT_FOUND", { field: "leadId", params: { entity: "lead" } });
      customerFor(draft, ctx, lead.customerId);
      lead.status = p.status;
      return { id: lead.id, status: lead.status };
    },
  }),
  defineCommand({
    type: "google.localServices.lead.dispute",
    description: "Dispute a Local Services lead. Since Local Services moved into Google Ads (2026), manual lead disputes are no longer supported: this always fails. Leads Google identifies as invalid are never charged.",
    schema: z.object({ leadId: zId, reason: z.string().optional() }),
    handler(draft, p, ctx) {
      const lead = leadsOf(draft).find((l) => l.id === p.leadId) ?? googleFail("RESOURCE_NOT_FOUND", { field: "leadId", params: { entity: "lead" } });
      customerFor(draft, ctx, lead.customerId);
      return googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "leadId", params: { entity: "lead" }, message: LOCAL_SERVICES.disputeMessage });
    },
  }),
];

export const localServicesQueries = [
  defineQuery({
    name: "google.localServices.leads",
    description: "Local Services Leads inbox, newest first: lead type (phone call, message, booking), job type, charged or not (invalid leads aren't charged), cost and status. Filter by campaign, status or date range (YYYY-MM-DD).",
    schema: z.object({ customerId: zId, campaignId: zId.optional(), status: z.enum(["NEW", "ACTIVE", "BOOKED", "COMPLETED", "ARCHIVED"]).optional(), from: z.string().optional(), to: z.string().optional(), limit: z.number().int().min(1).max(300).default(100) }),
    handler(state, p) {
      const rows = (state.google.localServicesLeads ?? []).filter(
        (l) => l.customerId === p.customerId && (!p.campaignId || l.campaignId === p.campaignId) && (!p.status || l.status === p.status) && (!p.from || accountDate(state, l.customerId, l.at) >= p.from) && (!p.to || accountDate(state, l.customerId, l.at) <= p.to),
      );
      return rows
        .slice()
        .reverse()
        .slice(0, p.limit)
        .map((l) => ({ ...l, campaignName: state.google.campaigns[l.campaignId]?.name ?? l.campaignId }));
    },
  }),
];
