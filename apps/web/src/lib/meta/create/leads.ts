// OWNER: meta ui-create. Leads download for the Leads Center and Instant forms library, built from the
// engine's lead retrieval query (meta.form.leads, the Marketing API's GET /<form_id>/leads with
// field_data) so the file has the same columns a real download does: lead and ad ids, names, form,
// platform, organic flag, one column per form question (field_data name), then the lead's stage.
// Sources (checked 2026-11-30): lead retrieval fields
// https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving ; "Download or retrieve
// your leads data from Meta" https://www.facebook.com/business/help/734933888443065 (read through
// Meta's Help Center search): the Instant forms library downloads a form's leads as CSV or XLS, either
// "Download new leads" (since your last download) or "Download by date range"; leads can be downloaded
// for 90 days after they're submitted; Leads Center's own download is limited to date, name, email,
// phone number, stage, source and owner.

import { query, type SimState } from "@paperbid/engine";

export interface RetrievedLead {
  id: string;
  created_time: string;
  ad_id: string | null;
  adset_id: string | null;
  campaign_id: string | null;
  form_id: string;
  form_name: string | null;
  platform: string;
  is_organic: boolean;
  stage: string;
  field_data: { name: string; label: string; values: string[] }[];
}

export type LeadDateRange = { preset: "all" } | { preset: "new"; lastDownloadAt: string | null } | { preset: "last_7d" | "last_30d" | "last_90d" } | { preset: "custom"; since: string; until: string };

/** Leads can be downloaded for this many days after they're submitted. */
export const LEAD_DOWNLOAD_DAYS = 90;

/** ISO since/until bounds for a date range, never earlier than the 90-day download window. */
export function leadRangeBounds(range: LeadDateRange, now: string): { since?: string; until?: string } {
  const b = rawBounds(range, now);
  const floor = new Date(Date.parse(now) - LEAD_DOWNLOAD_DAYS * 86_400_000).toISOString();
  return { ...b, since: !b.since || b.since < floor ? floor : b.since };
}

function rawBounds(range: LeadDateRange, now: string): { since?: string; until?: string } {
  if (range.preset === "all") return {};
  if (range.preset === "new") return range.lastDownloadAt ? { since: new Date(Date.parse(range.lastDownloadAt) + 1).toISOString() } : {};
  if (range.preset === "custom") return { since: `${range.since}T00:00:00.000Z`, until: `${range.until}T23:59:59.999Z` };
  const days = range.preset === "last_7d" ? 7 : range.preset === "last_30d" ? 30 : 90;
  return { since: new Date(Date.parse(now) - days * 86_400_000).toISOString(), until: now };
}

/** Leads for the given forms through meta.form.leads, newest first. */
export function retrieveLeads(state: SimState, formIds: string[], range: LeadDateRange = { preset: "all" }): RetrievedLead[] {
  const bounds = leadRangeBounds(range, state.now);
  const out: RetrievedLead[] = [];
  for (const formId of formIds) {
    if (!state.meta.leadForms[formId]) continue;
    const r = query<{ total: number; data: RetrievedLead[] }>(state, "meta.form.leads", { formId, ...bounds, limit: 2000 });
    out.push(...r.data);
  }
  return out.sort((a, b) => b.created_time.localeCompare(a.created_time) || b.id.localeCompare(a.id));
}

const BASE = ["id", "created_time", "ad_id", "ad_name", "adset_id", "adset_name", "campaign_id", "campaign_name", "form_id", "form_name", "is_organic", "platform"] as const;

/** CSV rows (header first) for downloaded leads: fixed columns, one per question in form order, lead_status. */
export function leadsCsvRows(state: SimState, leads: RetrievedLead[]): string[][] {
  const fields: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    fields.push(name);
  };
  // Question columns in each form's question order, then any extra field names the leads carry.
  const formIds = [...new Set(leads.map((l) => l.form_id))];
  for (const fid of formIds) {
    const sample = leads.find((l) => l.form_id === fid);
    for (const f of sample?.field_data ?? []) add(f.name);
  }
  for (const l of leads) for (const f of l.field_data) add(f.name);
  const name = (kind: "ads" | "adSets" | "campaigns", id: string | null) => (id ? (state.meta[kind] as Record<string, { name: string } | undefined>)[id]?.name ?? "" : "");
  const rows: string[][] = [[...BASE, ...fields, "lead_status"]];
  for (const l of leads) {
    const byName = new Map(l.field_data.map((f) => [f.name, f.values.join(", ")]));
    rows.push([
      l.id,
      l.created_time,
      l.ad_id ?? "",
      name("ads", l.ad_id),
      l.adset_id ?? "",
      name("adSets", l.adset_id),
      l.campaign_id ?? "",
      name("campaigns", l.campaign_id),
      l.form_id,
      l.form_name ?? "",
      l.is_organic ? "true" : "false",
      l.platform,
      ...fields.map((f) => byName.get(f) ?? ""),
      l.stage,
    ]);
  }
  return rows;
}

/** Leads Center download (the current filter): date, name, email, phone number, stage, source, owner. */
export function leadsCenterCsvRows(leads: RetrievedLead[], stageLabel: (s: string) => string): string[][] {
  const pick = (l: RetrievedLead, ...names: string[]) => l.field_data.find((f) => names.includes(f.name))?.values.join(", ") ?? "";
  const source = (l: RetrievedLead) => (l.is_organic ? "Organic" : "Paid") + " · " + (l.platform === "ig" ? "Instagram" : l.platform === "msgr" ? "Messenger" : "Facebook");
  return [
    ["Date", "Name", "Email", "Phone number", "Stage", "Source", "Owner"],
    ...leads.map((l) => [l.created_time, pick(l, "full_name") || [pick(l, "first_name"), pick(l, "last_name")].filter(Boolean).join(" "), pick(l, "email", "work_email"), pick(l, "phone_number", "work_phone_number"), stageLabel(l.stage), source(l), ""]),
  ];
}
