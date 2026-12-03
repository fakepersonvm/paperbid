// OWNER: api-compat. Marketing API surfaces beyond campaigns / ad sets / ads (pure, over SimState):
//   - Batch requests:        POST /  batch=[{method, relative_url, body, name, depends_on, omit_response_on_success}]
//   - Conversions API:       POST /{dataset_id}/events  data=[...] test_event_code=...
//   - Lead retrieval:        GET  /{form_id}/leads, /{ad_id}/leads, /{lead_id}, /{page_id}/leadgen_forms
//   - Custom audiences:      POST /act_{id}/customaudiences, POST|DELETE /{audience_id}, POST|DELETE /{audience_id}/users,
//                            POST /{audience_id}/usersreplace
//   - Ad creatives:          POST /act_{id}/adcreatives
// Shapes follow the Graph API v27.0 reference (verified 2026-11):
//   https://developers.facebook.com/docs/graph-api/batch-requests
//   https://developers.facebook.com/docs/marketing-api/conversions-api/using-the-api
//   https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/server-event
//   https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving
//   https://developers.facebook.com/docs/marketing-api/audiences/guides/custom-audiences
//   https://developers.facebook.com/docs/marketing-api/reference/ad-creative
// Writes run engine commands (logged, deterministic); personal data sent to /users or /events is
// never stored: only counts, identifier types and event parameters the sim models.

import { catalog } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";
import type { MetaLead, MetaLeadForm, MetaLeadFormQuestion } from "../../meta/types.ts";
import { GraphError, graphTime, invalidParam, jsonParam, type Params } from "./graph.ts";
import { actId } from "./objects.ts";

type Obj = Record<string, unknown>;

/** Minimal transaction interface (api.ts Tx). */
export interface CommandRunner {
  state: SimState;
  run(type: string, payload: unknown): Obj;
}

/** First engine command (by name) that exists in this build, or null. Lets the compat layer pick up
 * engine commands added later without a hard dependency. */
export function findCommand(...names: string[]): string | null {
  const have = new Set(catalog().filter((c) => c.kind === "command").map((c) => c.name));
  return names.find((n) => have.has(n)) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Lead ads: forms and leads
// ---------------------------------------------------------------------------------------------

const PREFILL_FIELD: Record<string, string> = {
  EMAIL: "email",
  FULL_NAME: "full_name",
  FIRST_NAME: "first_name",
  LAST_NAME: "last_name",
  PHONE: "phone_number",
  STREET_ADDRESS: "street_address",
  CITY: "city",
  STATE: "state",
  ZIP: "zip_code",
  COUNTRY: "country",
  DATE_OF_BIRTH: "date_of_birth",
  GENDER: "gender",
  JOB_TITLE: "job_title",
  COMPANY_NAME: "company_name",
  WORK_EMAIL: "work_email",
  WORK_PHONE_NUMBER: "work_phone_number",
};

/** Graph field name for a form question: prefill keys, or a snake_case key from the custom label. */
export function leadFieldKey(q: MetaLeadFormQuestion): string {
  if (q.kind === "prefill" && q.prefillType) return PREFILL_FIELD[q.prefillType] ?? q.prefillType.toLowerCase();
  const slug = q.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return slug.slice(0, 64) || q.id;
}

const FORM_STATUS: Record<MetaLeadForm["status"], string> = { draft: "DRAFT", published: "ACTIVE", archived: "ARCHIVED" };

export function leadFormObject(state: SimState, id: string): Obj | undefined {
  const f = state.meta.leadForms[id];
  if (!f) return undefined;
  const leads = Object.values(state.meta.leads).filter((l) => l.formId === id).length;
  return {
    id: f.id,
    name: f.name,
    status: FORM_STATUS[f.status],
    locale: f.language.replace("-", "_"),
    created_time: graphTime(f.createdAt),
    page: { id: f.pageId },
    leads_count: leads,
    expired_leads_count: 0,
    organic_leads_count: Object.values(state.meta.leads).filter((l) => l.formId === id && l.isOrganic).length,
    privacy_policy_url: f.privacyPolicy.url,
    follow_up_action_url: f.completion.url ?? undefined,
    is_optimized_for_quality: f.formType === "HIGHER_INTENT",
    questions: f.questions.map((q) => ({
      key: leadFieldKey(q),
      label: q.label,
      type: q.kind === "prefill" ? (q.prefillType ?? "CUSTOM") : "CUSTOM",
      id: q.id,
      ...(q.choices.length ? { options: q.choices.map((c) => ({ key: c.toLowerCase().replace(/[^a-z0-9]+/g, "_"), value: c })) } : {}),
    })),
  };
}

export function leadObject(state: SimState, l: MetaLead): Obj {
  const m = state.meta;
  const form = m.leadForms[l.formId];
  const field_data = (form?.questions ?? []).filter((q) => l.answers[q.id] !== undefined).map((q) => ({ name: leadFieldKey(q), values: [l.answers[q.id]!] }));
  return {
    id: l.id,
    created_time: graphTime(l.createdAt),
    form_id: l.formId,
    ad_id: l.adId ?? undefined,
    ad_name: l.adId ? m.ads[l.adId]?.name : undefined,
    adset_id: l.adSetId ?? undefined,
    adset_name: l.adSetId ? m.adSets[l.adSetId]?.name : undefined,
    campaign_id: l.campaignId ?? undefined,
    campaign_name: l.campaignId ? m.campaigns[l.campaignId]?.name : undefined,
    is_organic: l.isOrganic,
    platform: l.platform,
    field_data,
    custom_disclaimer_responses: [],
    partner_name: undefined,
  };
}

/** time_created filtering on /leads: [{"field":"time_created","operator":"GREATER_THAN","value":<unix>}]. */
export function leadTimeFilter(params: Params): (iso: string) => boolean {
  const f = jsonParam(params.filtering);
  if (!Array.isArray(f)) return () => true;
  const tests = (f as Obj[])
    .filter((x) => String(x.field) === "time_created")
    .map((x) => {
      const v = Number(x.value) * 1000;
      if (!Number.isFinite(v)) throw invalidParam("(#100) Filtering value for time_created must be a unix timestamp in seconds");
      const op = String(x.operator).toUpperCase();
      return (t: number) => (op === "GREATER_THAN" ? t > v : op === "LESS_THAN" ? t < v : op === "GREATER_THAN_OR_EQUAL" ? t >= v : op === "LESS_THAN_OR_EQUAL" ? t <= v : true);
    });
  return (iso) => tests.every((t) => t(Date.parse(iso)));
}

// ---------------------------------------------------------------------------------------------
// Custom audiences
// ---------------------------------------------------------------------------------------------

/** Customer-list schema keys (POST /{audience_id}/users payload.schema) -> sim identifier types. */
const SCHEMA_IDENTIFIER: Record<string, string> = {
  EMAIL: "email",
  EMAIL_SHA256: "email",
  PHONE: "phone",
  PHONE_SHA256: "phone",
  FN: "first_name",
  FN_SHA256: "first_name",
  LN: "last_name",
  LN_SHA256: "last_name",
  CT: "city",
  CT_SHA256: "city",
  ST: "state",
  ST_SHA256: "state",
  ZIP: "zip",
  ZIP_SHA256: "zip",
  COUNTRY: "country",
  COUNTRY_SHA256: "country",
  DOBY: "date_of_birth",
  DOBM: "date_of_birth",
  DOBD: "date_of_birth",
  GEN: "gender",
  GEN_SHA256: "gender",
  MADID: "mobile_advertiser_id",
  EXTERN_ID: "external_id",
};
/** Keys sent in plain text (everything else must be SHA-256 hashed). */
const UNHASHED_KEYS = new Set(["MADID", "EXTERN_ID"]);
const SHA256_HEX = /^[0-9a-f]{64}$/;

export interface UsersPayloadSummary {
  rows: number;
  identifiers: string[];
  invalid: number;
  samples: Obj;
}

/** Validate a /users payload. Values are only inspected for format and are never stored. */
export function summarizeUsersPayload(raw: unknown): UsersPayloadSummary {
  const payload = jsonParam(raw) as Obj | undefined;
  if (!payload || typeof payload !== "object") throw invalidParam("(#100) The parameter payload is required", "Payload required", 'Send payload={"schema":["EMAIL_SHA256"],"data":[["<sha256 of the normalized email>"]]}.');
  const schemaRaw = payload.schema;
  const schema = (Array.isArray(schemaRaw) ? schemaRaw : [schemaRaw]).map((s) => String(s).toUpperCase());
  if (!schema.length || schema.some((s) => !SCHEMA_IDENTIFIER[s])) {
    const bad = schema.find((s) => !SCHEMA_IDENTIFIER[s]) ?? "";
    throw new GraphError({ message: `(#100) Invalid schema field: ${bad || "(empty)"}`, code: 100, userTitle: "Invalid schema", userMsg: `Use customer list keys such as EMAIL_SHA256, PHONE_SHA256, FN_SHA256, LN_SHA256, MADID or EXTERN_ID. Got ${bad || "an empty schema"}.` });
  }
  const data = payload.data;
  if (!Array.isArray(data) || !data.length) throw invalidParam("(#100) payload.data must be a non-empty array of rows");
  if (data.length > 10_000) throw new GraphError({ message: "(#100) Too many users in this request: send at most 10,000 rows per call.", code: 100 });
  let invalid = 0;
  const samples: Obj = {};
  for (const row of data) {
    const cells = schema.length === 1 && !Array.isArray(row) ? [row] : Array.isArray(row) ? row : null;
    if (!cells || cells.length !== schema.length) {
      invalid++;
      continue;
    }
    const bad = schema.some((k, i) => {
      const v = String(cells[i] ?? "").trim();
      if (!v) return false; // empty cells are allowed for multi-key rows
      return !UNHASHED_KEYS.has(k) && !SHA256_HEX.test(v.toLowerCase());
    });
    if (bad) {
      invalid++;
      if (Object.keys(samples).length < 3) samples[String(Object.keys(samples).length)] = "Value doesn't look like a SHA-256 hash (hash normalized values before sending).";
    }
  }
  return { rows: data.length, identifiers: [...new Set(schema.map((s) => SCHEMA_IDENTIFIER[s]!))], invalid, samples };
}

const RETENTION_MAX_DAYS = 180;

/** Website audience rule (Graph JSON rule) -> engine rule input. */
function websiteRule(rule: Obj | undefined, params: Params): Obj {
  const out: Obj = { option: "all_website_visitors", sourceIds: [] as string[], urlRules: [] as Obj[] };
  const inc = (rule?.inclusions as Obj | undefined)?.rules as Obj[] | undefined;
  const first = inc?.[0];
  if (first) {
    const src = (first.event_sources as Obj[] | undefined)?.[0];
    if (src?.id) (out.sourceIds as string[]).push(String(src.id));
    if (first.retention_seconds !== undefined) out.retentionDays = Math.min(RETENTION_MAX_DAYS, Math.max(1, Math.round(Number(first.retention_seconds) / 86_400)));
    const filters = ((first.filter as Obj | undefined)?.filters as Obj[] | undefined) ?? [];
    for (const f of filters) {
      if (String(f.field) === "url") {
        const op = String(f.operator);
        (out.urlRules as Obj[]).push({ operator: op.includes("not") ? "not_contains" : op.endsWith("eq") || op === "eq" ? "equals" : "contains", value: String(f.value) });
      } else if (String(f.field) === "event") (out.events = [...((out.events as string[]) ?? []), String(f.value)]);
    }
    if ((out.urlRules as Obj[]).length) out.option = "people_who_visited_specific_pages";
    if (out.events) out.option = "events";
  }
  if (params.pixel_id !== undefined && !(out.sourceIds as string[]).length) (out.sourceIds as string[]).push(String(params.pixel_id));
  if (params.retention_days !== undefined && out.retentionDays === undefined) out.retentionDays = Math.min(RETENTION_MAX_DAYS, Math.max(1, Number(params.retention_days)));
  return out;
}

/** Graph engagement events -> engine source + rule option. Event names follow the Marketing API engagement audience
 * rules (https://developers.facebook.com/docs/marketing-api/audiences/guides/engagement-custom-audiences, read 2026-11):
 * event_sources of type "page" (Page and lead form events), "ig_business" (Instagram professional account) and
 * "video" (video viewers). */
const ENGAGEMENT_EVENTS: Record<string, { source: string; option: string }> = {
  page_engaged: { source: "FACEBOOK_PAGE", option: "everyone_who_engaged" },
  page_visited: { source: "FACEBOOK_PAGE", option: "visited_page" },
  page_post_interaction: { source: "FACEBOOK_PAGE", option: "engaged_with_post_or_ad" },
  page_cta_clicked: { source: "FACEBOOK_PAGE", option: "clicked_cta" },
  page_messaged: { source: "FACEBOOK_PAGE", option: "sent_message" },
  page_or_post_save: { source: "FACEBOOK_PAGE", option: "saved_page_or_post" },
  page_liked: { source: "FACEBOOK_PAGE", option: "liked_or_followed" },
  ig_business_profile_all: { source: "INSTAGRAM_ACCOUNT", option: "everyone_who_engaged" },
  ig_business_profile_visit: { source: "INSTAGRAM_ACCOUNT", option: "visited_profile" },
  ig_user_interacted_ad_or_organic: { source: "INSTAGRAM_ACCOUNT", option: "engaged_with_post_or_ad" },
  ig_user_messaged_business: { source: "INSTAGRAM_ACCOUNT", option: "sent_message" },
  ig_user_saved_media: { source: "INSTAGRAM_ACCOUNT", option: "saved_post_or_ad" },
  ig_business_profile_follow: { source: "INSTAGRAM_ACCOUNT", option: "followed" },
  lead_generation_opened: { source: "LEAD_FORM", option: "opened" },
  lead_generation_dropoff: { source: "LEAD_FORM", option: "opened_not_submitted" },
  lead_generation_submitted: { source: "LEAD_FORM", option: "submitted" },
  video_watched: { source: "VIDEO", option: "watched_3s" },
  video_view_10s: { source: "VIDEO", option: "watched_thruplay" },
  video_completed: { source: "VIDEO", option: "watched_95pct" },
  video_view_25_percent: { source: "VIDEO", option: "watched_25pct" },
  video_view_50_percent: { source: "VIDEO", option: "watched_50pct" },
  video_view_75_percent: { source: "VIDEO", option: "watched_75pct" },
  video_view_95_percent: { source: "VIDEO", option: "watched_95pct" },
};
const ENGAGEMENT_DEFAULT: Record<string, string> = { page: "page_engaged", ig_business: "ig_business_profile_all", video: "video_watched" };

/** Engagement audience rule (Graph JSON rule) -> engine source + rule input. */
function engagementRule(tx: CommandRunner, acct: string, rule: Obj | undefined): { source: string; rule: Obj } {
  const first = ((rule?.inclusions as Obj | undefined)?.rules as Obj[] | undefined)?.[0];
  const sources = ((first?.event_sources as Obj[] | undefined) ?? []).filter((x) => x && x.id !== undefined);
  if (!first || !sources.length) throw invalidParam("(#100) Engagement audiences need a rule with inclusions.rules[0].event_sources [{\"id\":\"<page, Instagram account or video id>\",\"type\":\"page|ig_business|video\"}]");
  const type = String(sources[0]!.type ?? "page");
  const filters = ((first.filter as Obj | undefined)?.filters as Obj[] | undefined) ?? [];
  const event = String(filters.find((f) => String(f.field) === "event")?.value ?? ENGAGEMENT_DEFAULT[type] ?? "");
  const m = ENGAGEMENT_EVENTS[event];
  if (!m) throw invalidParam(`(#100) Unsupported engagement event "${event}" for event source type ${type} in Paperbid (simulated)`, "Unsupported engagement event", `Use one of: ${Object.keys(ENGAGEMENT_EVENTS).join(", ")}.`);
  let sourceIds = sources.map((x) => String(x.id));
  // Lead form audiences are built from the Page's forms (Graph filters by the Page); the engine keys them by form id.
  if (m.source === "LEAD_FORM") {
    const formIds = filters.filter((f) => String(f.field) === "lead_gen_form_id").map((f) => String(f.value));
    sourceIds = formIds.length ? formIds : Object.values(tx.state.meta.leadForms).filter((f) => sourceIds.includes(f.pageId)).map((f) => f.id);
    if (!sourceIds.length) throw invalidParam("(#100) This Page has no lead forms to build a lead form audience from", "No lead forms", "Create and publish an instant form on this Page first.");
  }
  void acct;
  const out: Obj = { option: m.option, sourceIds };
  if (first.retention_seconds !== undefined) out.retentionDays = Math.max(1, Math.round(Number(first.retention_seconds) / 86_400));
  return { source: m.source, rule: out };
}

export function createCustomAudience(tx: CommandRunner, acct: string, p: Params): Obj {
  const name = p.name !== undefined ? String(p.name) : "";
  const subtype = String(p.subtype ?? (p.lookalike_spec !== undefined || p.origin_audience_id !== undefined ? "LOOKALIKE" : p.rule !== undefined ? "WEBSITE" : "CUSTOM")).toUpperCase();
  if (subtype === "LOOKALIKE") {
    const spec = (jsonParam(p.lookalike_spec) ?? {}) as Obj;
    const origin = String(p.origin_audience_id ?? spec.origin_audience_id ?? ((spec.origin as Obj[] | undefined)?.[0]?.id ?? ""));
    if (!origin) throw invalidParam("(#100) origin_audience_id is required for lookalike audiences", "Source audience required", "Pass origin_audience_id (a ready custom audience with at least 100 people in one country).");
    // Older clients send lookalike_spec.country; new lookalikes use the ad set's locations, so it's optional.
    const countries = String(spec.country ?? "")
      .split(",")
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
    const ratio = Number(spec.ratio ?? 0.01);
    const start = Number(spec.starting_ratio ?? 0);
    if (!(ratio > 0 && ratio <= 0.2)) throw invalidParam("(#100) lookalike_spec.ratio must be between 0.01 and 0.20");
    const data = tx.run("meta.audience.createLookalike", { accountId: acct, sourceAudienceId: origin, ...(countries.length ? { countries } : {}), percentRanges: [[Math.round(start * 100), Math.max(1, Math.min(10, Math.round(ratio * 100)))]] });
    const ids = (data.ids as string[] | undefined) ?? (data.id ? [String(data.id)] : []);
    if (name && ids[0]) tx.run("meta.audience.update", { audienceId: ids[0], name });
    return { id: String(ids[0] ?? data.id) };
  }
  if (!name) throw invalidParam("(#100) The parameter name is required");
  const description = p.description !== undefined ? String(p.description) : undefined;
  if (subtype === "WEBSITE") {
    const rule = websiteRule(jsonParam(p.rule) as Obj | undefined, p);
    if (!(rule.sourceIds as string[]).length) throw invalidParam("(#100) Website custom audiences need a pixel: add event_sources [{\"id\":\"<dataset_id>\",\"type\":\"pixel\"}] to the rule");
    const data = tx.run("meta.audience.createCustom", { accountId: acct, name, ...(description ? { description } : {}), source: "WEBSITE", rule });
    return { id: String(data.id) };
  }
  if (subtype === "ENGAGEMENT") {
    const { source, rule } = engagementRule(tx, acct, jsonParam(p.rule) as Obj | undefined);
    const data = tx.run("meta.audience.createCustom", { accountId: acct, name, ...(description ? { description } : {}), source, rule });
    return { id: String(data.id) };
  }
  if (subtype !== "CUSTOM") throw invalidParam(`(#100) Param subtype must be one of {CUSTOM, WEBSITE, ENGAGEMENT, LOOKALIKE} in Paperbid (simulated), got ${subtype}`);
  // Customer list: the API creates an empty list, then rows arrive through POST /{id}/users. The sim
  // needs a list summary at creation, so it starts with one placeholder row that the first upload
  // replaces. The audience reports "too small" until real rows arrive, as on Meta.
  const data = tx.run("meta.audience.createCustom", {
    accountId: acct,
    name,
    ...(description ? { description } : {}),
    source: "CUSTOMER_LIST",
    rule: { customerList: { rows: 1, identifiers: ["email"] } },
    acceptTerms: true,
  });
  return { id: String(data.id) };
}

/** POST /{audience_id}/users (add), DELETE /{audience_id}/users (remove), POST /usersreplace. */
export function audienceUsers(tx: CommandRunner, audienceId: string, p: Params, mode: "add" | "remove" | "replace"): Obj {
  const a = tx.state.meta.customAudiences[audienceId]!;
  if (a.source !== "CUSTOMER_LIST") throw new GraphError({ message: "(#100) Users can only be added to customer list custom audiences (subtype CUSTOM)", code: 100 });
  const sum = summarizeUsersPayload(p.payload);
  const valid = Math.max(0, sum.rows - sum.invalid);
  const current = a.rule?.customerList?.rows ?? 0;
  const placeholder = current === 1 && a.createdAt === a.updatedAt;
  const sessionId = String(p.session !== undefined ? ((jsonParam(p.session) as Obj | undefined)?.session_id ?? "1") : String(Date.parse(tx.state.now) / 1000));
  if (valid > 0) {
    if (mode === "remove") {
      const left = Math.max(1, current - valid);
      tx.run("meta.audience.addCustomerList", { audienceId, rows: left, identifiers: a.rule?.customerList?.identifiers ?? sum.identifiers, mode: "replace" });
    } else {
      tx.run("meta.audience.addCustomerList", { audienceId, rows: valid, identifiers: sum.identifiers, mode: mode === "replace" || placeholder ? "replace" : "add" });
    }
  }
  return { audience_id: audienceId, session_id: sessionId, num_received: sum.rows, num_invalid_entries: sum.invalid, invalid_entry_samples: sum.samples };
}

export function updateCustomAudience(tx: CommandRunner, audienceId: string, p: Params): Obj {
  const allowed = new Set(["name", "description", "retention_days", "rule", "access_token", "appsecret_proof", "fields", "pretty", "suppress_http_code", "method", "format", "locale"]);
  const unknown = Object.keys(p).filter((k) => !allowed.has(k));
  if (unknown.length) throw invalidParam(`(#100) Param ${unknown[0]} is not supported for custom audience updates in Paperbid (simulated)`);
  const a = tx.state.meta.customAudiences[audienceId]!;
  const payload: Obj = { audienceId };
  if (p.name !== undefined) payload.name = String(p.name);
  if (p.description !== undefined) payload.description = String(p.description);
  if (p.rule !== undefined || p.retention_days !== undefined) {
    if (a.source !== "WEBSITE") throw invalidParam("(#100) rule and retention_days can only be changed on website custom audiences");
    payload.rule = websiteRule(jsonParam(p.rule) as Obj | undefined, { ...p, pixel_id: a.rule?.sourceIds[0] });
  }
  if (Object.keys(payload).length > 1) tx.run("meta.audience.update", payload);
  return { success: true };
}

// ---------------------------------------------------------------------------------------------
// Ad creatives
// ---------------------------------------------------------------------------------------------

/** POST /act_{id}/adcreatives -> engine creative command (when this engine build has one). */
export function createAdCreative(tx: CommandRunner, acct: string, p: Params, spec: { creative: Obj; identity?: Obj; urlParameters?: string }): Obj {
  const cmd = findCommand("meta.creative.create", "meta.adCreative.create");
  if (!cmd) {
    throw invalidParam(
      "(#100) Paperbid (simulated) doesn't create standalone ad creatives in this build",
      "Create the creative with the ad",
      'Pass the creative inline when you create the ad: POST /act_{id}/ads with creative={"object_story_spec":{...}}. Existing creatives can be reused with creative={"creative_id":"..."}.',
    );
  }
  const payload: Obj = { accountId: acct, creative: spec.creative };
  if (p.name !== undefined) payload.name = String(p.name);
  if (spec.identity && Object.keys(spec.identity).length) payload.identity = spec.identity;
  const data = tx.run(cmd, payload);
  return { id: String(data.id) };
}

// ---------------------------------------------------------------------------------------------
// Conversions API
// ---------------------------------------------------------------------------------------------

export const CAPI_ACTION_SOURCES = ["website", "app", "email", "phone_call", "chat", "physical_store", "system_generated", "business_messaging", "other"] as const;
const OFFLINE_SOURCES = new Set(["physical_store", "phone_call", "system_generated", "email", "chat", "other"]);
const STANDARD_EVENTS = new Set(["PageView", "ViewContent", "Search", "AddToCart", "AddToWishlist", "InitiateCheckout", "AddPaymentInfo", "Purchase", "Lead", "CompleteRegistration", "Contact", "CustomizeProduct", "Donate", "FindLocation", "Schedule", "StartTrial", "SubmitApplication", "Subscribe"]);
const MATCH_KEYS = new Set(["em", "ph", "fn", "ln", "ct", "st", "zp", "country", "external_id", "client_ip_address", "client_user_agent", "fbc", "fbp"]);
/** Events older than this are rejected: event_time up to 7 days in the past, 62 days for physical_store
 * (Conversions API "Using the API", checked 2026-11-30). */
const MAX_EVENT_AGE_S = 7 * 86_400;
const MAX_EVENT_AGE_PHYSICAL_STORE_S = 62 * 86_400;
/** A request carries at most 1,000 events. */
export const CAPI_MAX_EVENTS = 1000;

export interface ParsedServerEvent {
  eventName: string;
  eventTime: number;
  actionSource: string;
  eventSourceUrl: string | null;
  matchKeys: string[];
  value: number;
  parameters: Record<string, string | number>;
  eventId: string | null;
}

const capiError = (msg: string, userMsg: string, subcode = 2804050) => new GraphError({ message: `(#100) ${msg}`, code: 100, subcode, userTitle: msg, userMsg });

/** Validate one server event like the Conversions API does. Personal data is reduced to key names. */
export function parseServerEvent(raw: unknown, i: number, nowS: number): ParsedServerEvent {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw capiError("Invalid parameter", `data[${i}] must be an event object.`);
  const e = raw as Obj;
  const eventName = typeof e.event_name === "string" ? e.event_name.trim() : "";
  if (!eventName) throw capiError("Invalid parameter", `data[${i}].event_name is required.`);
  if (eventName.length > 50) throw capiError("Invalid parameter", `data[${i}].event_name must be at most 50 characters.`);
  const t = Number(e.event_time);
  if (!Number.isInteger(t)) throw capiError("Invalid parameter", `data[${i}].event_time must be a Unix timestamp in seconds.`);
  if (t > nowS + 60) throw capiError("Event Timestamp In The Future", `data[${i}].event_time is in the future. Send the time the event actually happened, in seconds.`, 2804004);
  const actionSource = typeof e.action_source === "string" ? e.action_source : "";
  const maxAge = actionSource === "physical_store" ? MAX_EVENT_AGE_PHYSICAL_STORE_S : MAX_EVENT_AGE_S;
  if (t < nowS - maxAge) throw capiError("Event Timestamp Too Old", `data[${i}].event_time is more than ${maxAge / 86_400} days old. Server events must be sent within ${maxAge / 86_400} days of when they happened.`, 2804003);
  if (!(CAPI_ACTION_SOURCES as readonly string[]).includes(actionSource)) throw capiError("Invalid parameter", `data[${i}].action_source is required and must be one of ${CAPI_ACTION_SOURCES.join(", ")}.`);
  const ud = e.user_data;
  if (!ud || typeof ud !== "object" || Array.isArray(ud)) throw capiError("Invalid parameter", `data[${i}].user_data is required: send at least one customer information parameter (for example em, ph, fbp or client_ip_address with client_user_agent).`);
  const keys = Object.keys(ud as Obj).filter((k) => MATCH_KEYS.has(k) && (ud as Obj)[k] !== "" && (ud as Obj)[k] !== null);
  if (!keys.length) throw capiError("Invalid parameter", `data[${i}].user_data has no customer information parameters Meta can match on.`);
  const eventSourceUrl = typeof e.event_source_url === "string" ? e.event_source_url : null;
  if (actionSource === "website") {
    if (!eventSourceUrl) throw capiError("Invalid parameter", `data[${i}].event_source_url is required for website events.`);
    if (!keys.includes("client_user_agent")) throw capiError("Invalid parameter", `data[${i}].user_data.client_user_agent is required for website events.`);
  }
  if (actionSource === "app" && (!e.app_data || typeof e.app_data !== "object" || !(e.app_data as Obj).extinfo))
    throw capiError("Invalid parameter", `data[${i}].app_data with extinfo is required for app events.`);
  for (const k of ["em", "ph", "fn", "ln", "ct", "st", "zp", "country"]) {
    const v = (ud as Obj)[k];
    const vals = (Array.isArray(v) ? v : v === undefined ? [] : [v]).map(String);
    if (vals.some((x) => !SHA256_HEX.test(x.toLowerCase()))) throw capiError("Invalid parameter", `data[${i}].user_data.${k} must be SHA-256 hashed (normalize, then hash).`, 2804019);
  }
  const cd = (e.custom_data && typeof e.custom_data === "object" ? e.custom_data : {}) as Obj;
  const parameters: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(cd)) if (typeof v === "string" || typeof v === "number") parameters[k] = v;
  if (Array.isArray(cd.content_ids)) parameters.content_ids = (cd.content_ids as unknown[]).map(String).slice(0, 20).join(",");
  const value = Number(cd.value ?? 0);
  if (eventName === "Purchase" && (cd.value === undefined || cd.currency === undefined)) throw capiError("Invalid parameter", `data[${i}]: Purchase events need custom_data.value and custom_data.currency.`, 2804008);
  return { eventName, eventTime: t, actionSource, eventSourceUrl, matchKeys: keys, value: Number.isFinite(value) ? value : 0, parameters, eventId: e.event_id !== undefined ? String(e.event_id) : null };
}

/** POST /{dataset_id}/events. Returns the Conversions API response body. */
export function conversionsApiEvents(tx: CommandRunner, datasetId: string, p: Params, trace: string): Obj {
  const data = jsonParam(p.data);
  if (!Array.isArray(data) || !data.length) throw capiError("Invalid parameter", "data must be a non-empty JSON array of server events.");
  if (data.length > CAPI_MAX_EVENTS) throw capiError("Invalid parameter", `Send at most ${CAPI_MAX_EVENTS} events per request (got ${data.length}).`);
  const nowS = Math.floor(Date.parse(tx.state.now) / 1000);
  const events = data.map((e, i) => parseServerEvent(e, i, nowS));
  const testCode = typeof p.test_event_code === "string" && p.test_event_code ? p.test_event_code : null;
  const send = findCommand("meta.dataset.sendEvents");
  if (send) {
    // The engine records every action source (website, app, offline...) in Events Manager, and the
    // Test events tool when test_event_code is set. Only the fields its event schema knows are sent
    // (app_data / extinfo were validated above).
    const KEEP = ["event_name", "event_time", "action_source", "event_source_url", "event_id", "user_data", "custom_data", "opt_out"];
    const raw = (data as Obj[]).map((e) => {
      const o: Obj = {};
      for (const k of KEEP) if (e[k] !== undefined) o[k] = e[k];
      if (o.user_data && typeof o.user_data === "object") {
        const ud: Obj = {};
        for (const [k, v] of Object.entries(o.user_data as Obj)) if (typeof v === "string" || typeof v === "number" || (Array.isArray(v) && v.every((x) => typeof x === "string"))) ud[k] = v;
        o.user_data = ud;
      }
      if (o.event_id !== undefined) o.event_id = String(o.event_id);
      return o;
    });
    const out = tx.run(send, { datasetId, data: raw, ...(testCode ? { testEventCode: testCode } : {}) });
    return { events_received: Number(out.events_received ?? events.length), messages: (out.messages as unknown[]) ?? [], fbtrace_id: trace };
  }
  if (testCode) {
    for (const e of events)
      tx.run("meta.dataset.testEvents.send", {
        datasetId,
        eventName: e.eventName,
        source: "server",
        ...(e.eventSourceUrl ? { url: e.eventSourceUrl } : {}),
        parameters: e.parameters,
        matchKeys: e.matchKeys,
        testEventCode: testCode,
      });
    return { events_received: events.length, messages: [], fbtrace_id: trace };
  }
  const ingest = findCommand("meta.dataset.ingestEvents", "meta.dataset.receiveEvents", "meta.dataset.sendServerEvents");
  const offline = events.filter((e) => OFFLINE_SOURCES.has(e.actionSource) && STANDARD_EVENTS.has(e.eventName));
  const online = events.filter((e) => !offline.includes(e));
  if (online.length && !ingest)
    throw new GraphError({
      message: "(#100) Paperbid (simulated) records website and app server events itself while your ads deliver",
      code: 100,
      userTitle: "Use Test events to check your setup",
      userMsg: "Send these events with test_event_code (from Events Manager > Test events) to see them arrive. Offline events (action_source physical_store, phone_call, system_generated, email, chat or other) are accepted without a code.",
    });
  if (online.length && ingest) {
    tx.run(ingest, {
      datasetId,
      events: online.map((e) => ({ eventName: e.eventName, eventTime: new Date(e.eventTime * 1000).toISOString(), actionSource: e.actionSource, url: e.eventSourceUrl, matchKeys: e.matchKeys, value: e.value, parameters: e.parameters, eventId: e.eventId })),
    });
  }
  const byName = new Map<string, { rows: number; value: number; keys: Set<string> }>();
  for (const e of offline) {
    const g = byName.get(e.eventName) ?? { rows: 0, value: 0, keys: new Set<string>() };
    g.rows++;
    g.value += e.value;
    for (const k of e.matchKeys) g.keys.add(k);
    byName.set(e.eventName, g);
  }
  for (const [eventName, g] of byName) tx.run("meta.dataset.uploadOfflineEvents", { datasetId, eventName, rows: g.rows, totalValue: Math.round(g.value * 100) / 100, matchKeys: [...g.keys] });
  return { events_received: events.length, messages: [], fbtrace_id: trace };
}

// ---------------------------------------------------------------------------------------------
// Batch requests
// ---------------------------------------------------------------------------------------------

export const BATCH_MAX = 50;

export interface BatchItem {
  method: string;
  relativeUrl: string;
  body: string | null;
  name: string | null;
  dependsOn: string | null;
  omitResponseOnSuccess: boolean;
}

export function parseBatch(raw: unknown): BatchItem[] {
  const list = jsonParam(raw);
  if (!Array.isArray(list)) throw invalidParam("(#100) The parameter batch must be a JSON array of requests");
  if (!list.length) throw invalidParam("(#100) The batch must contain at least one request");
  if (list.length > BATCH_MAX) throw new GraphError({ message: `(#100) Too many requests in batch message. Maximum batch size is ${BATCH_MAX}`, code: 100 });
  return list.map((x, i) => {
    if (!x || typeof x !== "object") throw invalidParam(`(#100) batch[${i}] must be an object with method and relative_url`);
    const o = x as Obj;
    if (typeof o.relative_url !== "string" || !o.relative_url) throw invalidParam(`(#100) batch[${i}].relative_url is required`);
    const body = o.body === undefined || o.body === null ? null : typeof o.body === "string" ? o.body : new URLSearchParams(Object.entries(o.body as Obj).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])).toString();
    return {
      method: String(o.method ?? "GET").toUpperCase(),
      relativeUrl: o.relative_url,
      body,
      name: typeof o.name === "string" ? o.name : null,
      dependsOn: typeof o.depends_on === "string" ? o.depends_on : null,
      omitResponseOnSuccess: o.omit_response_on_success !== false,
    };
  });
}

/** Resolve {result=name:$.path} references against earlier named results. */
export function resolveReferences(text: string, results: Map<string, unknown>): string {
  return text.replace(/\{result=([^:}]+):\$\.([^}]+)\}/g, (_m, name: string, path: string) => {
    if (!results.has(name)) throw invalidParam(`(#100) Batch reference to unknown or failed request '${name}'`);
    let cur: unknown = results.get(name);
    for (const seg of path.split(".")) {
      const m = /^([^[\]]+)?(?:\[(\d+|\*)\])?$/.exec(seg);
      if (!m) return "";
      if (m[1]) cur = Array.isArray(cur) ? cur.map((x) => (x as Obj | undefined)?.[m[1]!]) : (cur as Obj | undefined)?.[m[1]];
      if (m[2] === "*") cur = Array.isArray(cur) ? cur : [];
      else if (m[2] !== undefined) cur = Array.isArray(cur) ? cur[Number(m[2])] : undefined;
    }
    if (Array.isArray(cur)) return cur.map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v))).join(",");
    return cur === undefined || cur === null ? "" : typeof cur === "object" ? JSON.stringify(cur) : String(cur);
  });
}

/** One sub-request's URL split into version, path segments and query params. */
export function splitRelativeUrl(relativeUrl: string): { version: string | null; path: string[]; query: Params } {
  const url = new URL(relativeUrl.replace(/^\/+/, ""), "http://graph.local/");
  const segs = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  let version: string | null = null;
  if (segs[0] && /^v\d+\.\d+$/.test(segs[0])) version = segs.shift()!;
  const query: Params = {};
  for (const [k, v] of url.searchParams) if (!["__proto__", "prototype", "constructor"].includes(k)) query[k] = v;
  return { version, path: segs, query };
}

export { actId };
