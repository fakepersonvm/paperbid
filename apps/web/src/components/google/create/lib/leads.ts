// Local Services Leads inbox helpers: labels and the summary cards. Pure TypeScript, unit tested in lib.test.ts.
// Data comes from the engine query google.localServices.leads (newest first). Source: SOURCES.lsaToPmax (Local Services
// moved into Google Ads in 2026; manual lead disputes are no longer supported), verified 2026-11-30. OWNER: google ui-create.

import type { GoogleLocalServicesLead } from "./engine.ts";

export type LeadRow = GoogleLocalServicesLead & { campaignName: string };

export const LEAD_TYPE_LABEL: Record<GoogleLocalServicesLead["type"], string> = { PHONE_CALL: "Phone call", MESSAGE: "Message", BOOKING: "Booking" };

export const LEAD_STATUS_LABEL: Record<GoogleLocalServicesLead["status"], string> = { NEW: "New", ACTIVE: "Active", BOOKED: "Booked", COMPLETED: "Completed", ARCHIVED: "Archived" };

/** Statuses an advertiser can set (google.localServices.lead.update); "New" is only the initial state. */
export const SETTABLE_LEAD_STATUSES = ["ACTIVE", "BOOKED", "COMPLETED", "ARCHIVED"] as const;

export interface LeadSummary {
  leads: number;
  charged: number;
  notCharged: number;
  cost: number;
  costPerLead: number | null;
  booked: number;
}

/** Totals for the cards above the inbox. Cost per lead = cost / charged leads (invalid leads are never charged). */
export function leadSummary(rows: readonly LeadRow[]): LeadSummary {
  let charged = 0;
  let cost = 0;
  let booked = 0;
  for (const r of rows) {
    if (r.charged) charged++;
    cost += r.cost;
    if (r.status === "BOOKED" || r.status === "COMPLETED") booked++;
  }
  cost = Math.round(cost * 100) / 100;
  return { leads: rows.length, charged, notCharged: rows.length - charged, cost, costPerLead: charged ? Math.round((cost / charged) * 100) / 100 : null, booked };
}
