// OWNER: engine-meta. Marketing API objects that tools create directly (what the compat layer
// exposes Graph-style): ad creatives (POST /act_<id>/adcreatives), Conversions API events
// (POST /<dataset_id>/events) and lead retrieval (GET /<form_id>/leads, GET /<lead_id>).
//
// Sources (checked 2026-11-30):
// - Ad creative: https://developers.facebook.com/docs/marketing-api/reference/ad-creative/ (create an
//   AdCreative on the ad account, then create ads with creative: {creative_id}).
// - Conversions API, "Using the API": up to 1,000 events per request; event_time can be up to 7 days
//   before sending (62 days for physical_store); one event older than that fails the whole request;
//   test_event_code routes events to the Test events tool and they still count.
//   https://developers.facebook.com/docs/marketing-api/conversions-api/using-the-api
// - Conversions API parameters: event_name, event_time (Unix seconds), action_source, event_source_url
//   and client_user_agent required for website events, user_data with at least one customer
//   information parameter, custom_data (value, currency), event_id for deduplication.
//   https://developers.facebook.com/docs/marketing-api/conversions-api/parameters
// - Lead retrieval: https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving
//   (lead fields: id, created_time, ad_id, adset_id, campaign_id, form_id, platform, is_organic,
//   field_data [{name, values}]).
import { z } from "zod";
import { defineCommand, defineQuery, SimFailure, type CommandDef, type Ctx, type QueryDef, type SimState } from "../../core/types.ts";
import { accountDate } from "../../core/clock.ts";
import { emptyCreativeSpec, metaError, newMetaId } from "../model.ts";
import { META_STANDARD_EVENTS, MATCH_KEYS, DATASET_STORAGE, type MetaMatchKey } from "../spec/events.ts";
import { AD_FORMAT_INFO } from "../spec/creative.ts";
import type { MetaAdCreative, MetaDataset, MetaTestEvent } from "../types.ts";
import { zId, zCreative, zIdentity, applyCreativeInput, failCustom, metaAccount, isValidUrl } from "./shared.ts";
import { metaReviewOutcome } from "./review.ts";

const notFound = (id: string, field: string) => new SimFailure(metaError("notFound", { id }, { field }));

/** Public shape of an ad creative (also used by the compat layer). */
export function creativeView(c: MetaAdCreative) {
  return { id: c.id, accountId: c.accountId, name: c.name, createdAt: c.createdAt, identity: c.identity, spec: c.spec, adIds: c.adIds, inUse: c.adIds.length > 0 };
}

export function createCreative(draft: SimState, ctx: Ctx, p: { accountId: string; name?: string; creative: z.infer<typeof zCreative>; identity?: z.infer<typeof zIdentity> }): MetaAdCreative {
  const { settings } = metaAccount(draft, ctx, p.accountId);
  const spec = applyCreativeInput(emptyCreativeSpec(), p.creative, ctx);
  if ((spec.format === "SINGLE_IMAGE" || spec.format === "SINGLE_VIDEO") && spec.media[0]) spec.format = spec.media[0].kind === "video" ? "SINGLE_VIDEO" : "SINGLE_IMAGE";
  if (spec.format === "CAROUSEL" && !spec.carousel) spec.carousel = { cards: [], autoOrderByPerformance: true, endCard: true };
  const refs = [...spec.media, ...(spec.carousel?.cards.map((c) => c.media) ?? [])];
  refs.forEach((m, i) => {
    const asset = m.kind === "image" ? draft.meta.images[m.id] : draft.meta.videos[m.id];
    if (!asset || asset.accountId !== p.accountId)
      failCustom(ctx, { code: "invalid_parameter", title: "Invalid parameter", message: m.kind === "image" ? `Invalid parameter: image_hash ${m.id} isn't in this ad account's media library.` : `Invalid parameter: video_id ${m.id} isn't in this ad account's media library.`, field: `creative.media.${i}` });
  });
  if (spec.format !== "EXISTING_POST" && spec.format !== "CATALOG" && refs.length === 0)
    failCustom(ctx, { code: "invalid_parameter", title: "Missing media", message: "Invalid parameter: object_story_spec needs an image or video for this format.", field: "creative.media" });
  if (spec.destination.url && !isValidUrl(spec.destination.url)) failCustom(ctx, { code: "invalid_parameter", title: "Invalid URL", message: "Invalid parameter: link must be a valid URL.", field: "creative.destination.url" });
  const pageId = p.identity?.pageId ?? settings.defaultPageId;
  if (!pageId || !draft.meta.pages[pageId]) failCustom(ctx, { code: "invalid_parameter", title: "Facebook Page required", message: "Invalid parameter: object_story_spec requires a valid page_id.", field: "identity.pageId" });
  const igId = p.identity?.instagramAccountId === undefined ? settings.defaultInstagramAccountId : p.identity.instagramAccountId;
  const identity = { pageId, instagramAccountId: igId ?? null, useFacebookPageForInstagram: p.identity?.useFacebookPageForInstagram ?? !igId };
  const id = newMetaId(draft, ctx, "creative");
  const name = p.name?.trim() || `${AD_FORMAT_INFO[spec.format]?.label ?? "Ad"} creative ${ctx.now.slice(0, 10)}`;
  const c: MetaAdCreative = { id, accountId: p.accountId, name, spec, identity, createdAt: ctx.now, adIds: [] };
  draft.meta.creatives[id] = c;
  ctx.ref(id);
  return c;
}

// ---------------------------------------------------------------------------------------------
// Conversions API
// ---------------------------------------------------------------------------------------------

export const CAPI_LIMITS = { maxEventsPerRequest: 1000, maxAgeDays: 7, maxAgeDaysPhysicalStore: 62 } as const;
export const CAPI_ACTION_SOURCES = ["website", "app", "email", "phone_call", "chat", "physical_store", "system_generated", "business_messaging", "other"] as const;
const CUSTOM_EVENT_RE = /^[A-Za-z][A-Za-z0-9_ ]{0,49}$/;
const IDENTIFIERS: MetaMatchKey[] = ["em", "ph", "external_id", "fbc", "fbp", "client_ip_address"];
const MATCH_IDS = new Set<string>(MATCH_KEYS.map((m) => m.id));

const zCapiEvent = z.object({
  event_name: z.string().min(1).max(50),
  event_time: z.number().int().describe("Unix timestamp in seconds (sim time)."),
  action_source: z.enum(CAPI_ACTION_SOURCES),
  event_source_url: z.string().optional(),
  event_id: z.string().max(100).optional(),
  user_data: z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string())])).default({}),
  custom_data: z.record(z.string(), z.unknown()).optional(),
  opt_out: z.boolean().optional(),
});
export type CapiEvent = z.infer<typeof zCapiEvent>;

function capiFail(ctx: Ctx, message: string, field: string): never {
  failCustom(ctx, { code: "invalid_parameter", title: "Invalid parameter", message: `Invalid parameter: ${message}`, field, platformCode: 100 });
}

export function ingestCapiEvents(draft: SimState, ctx: Ctx, d: MetaDataset, events: CapiEvent[], testEventCode?: string) {
  if (events.length > CAPI_LIMITS.maxEventsPerRequest) capiFail(ctx, `data can contain at most ${CAPI_LIMITS.maxEventsPerRequest} events per request.`, "data");
  if (testEventCode !== undefined && testEventCode !== d.testEvents.testEventCode) capiFail(ctx, "test_event_code doesn't match this dataset's current test code. Open the Test events tool to get it.", "testEventCode");
  const nowSec = Math.floor(Date.parse(ctx.now) / 1000);
  const messages: string[] = [];
  events.forEach((e, i) => {
    const f = (k: string) => `data.${i}.${k}`;
    const standard = (META_STANDARD_EVENTS as readonly string[]).includes(e.event_name);
    if (!standard && !CUSTOM_EVENT_RE.test(e.event_name)) capiFail(ctx, "event_name can only contain letters, numbers, spaces and underscores.", f("event_name"));
    const maxAge = (e.action_source === "physical_store" ? CAPI_LIMITS.maxAgeDaysPhysicalStore : CAPI_LIMITS.maxAgeDays) * 86_400;
    if (e.event_time < nowSec - maxAge) capiFail(ctx, `event_time is more than ${maxAge / 86_400} days in the past. Events must be sent within ${maxAge / 86_400} days of when they happened.`, f("event_time"));
    if (e.event_time > nowSec + 60) capiFail(ctx, "event_time can't be in the future.", f("event_time"));
    if (e.action_source === "website") {
      if (!e.event_source_url || !isValidUrl(e.event_source_url)) capiFail(ctx, "event_source_url is required for website events and must be a valid URL.", f("event_source_url"));
      if (e.user_data.client_user_agent === undefined) capiFail(ctx, "client_user_agent is required for website events.", f("user_data.client_user_agent"));
    }
    if (!IDENTIFIERS.some((k) => e.user_data[k] !== undefined)) capiFail(ctx, "user_data must include at least one customer information parameter (em, ph, external_id, fbc, fbp or client_ip_address).", f("user_data"));
    const cd = e.custom_data ?? {};
    if (cd.value !== undefined && (typeof cd.value !== "number" || cd.value < 0)) capiFail(ctx, "custom_data.value must be a positive number.", f("custom_data.value"));
    if (cd.currency !== undefined && !/^[A-Za-z]{3}$/.test(String(cd.currency))) capiFail(ctx, "custom_data.currency must be a 3-letter ISO 4217 code, like USD.", f("custom_data.currency"));
    if (e.event_name === "Purchase" && (cd.value === undefined || cd.currency === undefined)) messages.push(`data.${i}: Purchase events should include custom_data.value and custom_data.currency.`);
  });
  // Accepted: record in Events Manager (server events; event_id + a browser twin = deduplicated).
  if (!d.connections.some((c) => c.method === "conversions_api" || c.method === "conversions_api_gateway")) d.connections.push({ method: "conversions_api", status: "active", setUpAt: ctx.now, detail: null });
  d.capiTokenGenerated = true;
  const notTracked = new Set<string>();
  for (const e of events) {
    const date = accountDate(draft, d.accountIds[0], new Date(e.event_time * 1000).toISOString());
    const tracked = d.trackedEvents.find((t) => t.eventName === e.event_name);
    if (!tracked) notTracked.add(e.event_name);
    const dedup = !!e.event_id && !!tracked?.browser;
    const value = typeof e.custom_data?.value === "number" ? e.custom_data.value : 0;
    const row = d.eventStats.find((r) => r.date === date && r.eventName === e.event_name);
    if (row) {
      row.server += 1;
      row.deduplicated += dedup ? 1 : 0;
      row.value = Math.round((row.value + value) * 100) / 100;
    } else d.eventStats.push({ date, eventName: e.event_name, browser: 0, server: 1, deduplicated: dedup ? 1 : 0, fromAds: 0, value });
    if (testEventCode !== undefined) {
      const params: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(e.custom_data ?? {})) if (typeof v === "string" || typeof v === "number") params[k] = v;
      if (e.event_id) params.event_id = e.event_id;
      const ev: MetaTestEvent = { id: `tev_${ctx.nextId("meta:id:testEvent")}`, at: ctx.now, eventName: e.event_name, source: "server", url: e.event_source_url ?? null, parameters: params, matchKeys: Object.keys(e.user_data).filter((k) => MATCH_IDS.has(k)) as MetaMatchKey[], deduplicated: false };
      d.testEvents.received.unshift(ev);
    }
  }
  if (d.testEvents.received.length > DATASET_STORAGE.testEventsKept) d.testEvents.received.length = DATASET_STORAGE.testEventsKept;
  d.eventStats.sort((a, b) => (a.date === b.date ? a.eventName.localeCompare(b.eventName) : a.date.localeCompare(b.date)));
  for (const n of notTracked) messages.push(`${n} isn't set up on this dataset yet. Add it with event setup (meta.dataset.setTrackedEvents) so your ads can optimize for it.`);
  d.lastReceivedAt = ctx.now;
  ctx.ref(d.id);
  return { events_received: events.length, messages, fbtrace_id: `A${String(ctx.nextId("meta:fbtrace")).padStart(10, "0")}sim` };
}

// ---------------------------------------------------------------------------------------------
// Lead retrieval
// ---------------------------------------------------------------------------------------------

function leadView(state: SimState, leadId: string) {
  const l = state.meta.leads[leadId];
  if (!l) return null;
  const form = state.meta.leadForms[l.formId];
  const field = (qid: string) => {
    const q = form?.questions.find((x) => x.id === qid);
    const pre: Record<string, string> = { FULL_NAME: "full_name", EMAIL: "email", PHONE: "phone_number", FIRST_NAME: "first_name", LAST_NAME: "last_name", STREET_ADDRESS: "street_address", CITY: "city", STATE: "state", ZIP: "zip_code", COUNTRY: "country", DATE_OF_BIRTH: "date_of_birth", GENDER: "gender", COMPANY_NAME: "company_name", JOB_TITLE: "job_title", WORK_EMAIL: "work_email", WORK_PHONE_NUMBER: "work_phone_number" };
    return q?.prefillType ? (pre[q.prefillType] ?? q.prefillType.toLowerCase()) : (q?.label ?? qid).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  };
  return {
    id: l.id,
    created_time: l.createdAt,
    ad_id: l.adId,
    adset_id: l.adSetId,
    campaign_id: l.campaignId,
    form_id: l.formId,
    form_name: form?.name ?? null,
    platform: l.platform,
    is_organic: l.isOrganic,
    stage: l.stage,
    field_data: Object.entries(l.answers).map(([qid, value]) => ({ name: field(qid), label: form?.questions.find((q) => q.id === qid)?.label ?? qid, values: [value] })),
  };
}

export const apiObjectCommands: CommandDef[] = [
  defineCommand({
    type: "meta.creative.create",
    description:
      "Create an ad creative in the ad account (Marketing API POST /act_<id>/adcreatives) without an ad: format, media from the media library, primary texts / headlines / descriptions, call to action and destination, plus identity (Facebook Page, Instagram account; defaults to the account's). Use it later with meta.ad.create {creativeId} (the API's creative: {creative_id}). Returns {id, name}.",
    schema: z.object({ accountId: zId, name: z.string().max(1000).optional(), creative: zCreative, identity: zIdentity.optional() }),
    handler(draft, p, ctx) {
      const c = createCreative(draft, ctx, p);
      return { id: c.id, name: c.name };
    },
  }),
  defineCommand({
    type: "meta.dataset.sendEvents",
    description:
      "Conversions API: send server events to a dataset (POST /<dataset_id>/events). Up to 1,000 events per request, each with event_name, event_time (Unix seconds, up to 7 days old; 62 for physical_store), action_source, event_source_url and user_data.client_user_agent for website events, user_data with at least one customer information parameter (em, ph, external_id, fbc, fbp, client_ip_address; hash em/ph as SHA-256 like the real API), custom_data (value, currency) and event_id for deduplication with the Pixel. One invalid event rejects the whole request. Pass testEventCode to also show them in the Test events tool. Returns {events_received, messages, fbtrace_id}.",
    schema: z.object({ datasetId: zId, data: z.array(zCapiEvent).min(1), testEventCode: z.string().optional() }),
    handler(draft, p, ctx) {
      const d = draft.meta.datasets[p.datasetId];
      if (!d) failCustom(ctx, { code: "not_found", title: "Dataset not found", message: `Unsupported post request. Object with ID '${p.datasetId}' does not exist, cannot be loaded due to missing permissions, or does not support this operation.`, field: "datasetId", platformCode: 100 });
      return ingestCapiEvents(draft, ctx, d, p.data, p.testEventCode);
    },
  }),
];

export const apiObjectQueries: QueryDef[] = [
  defineQuery({
    name: "meta.creatives.list",
    description: "Ad creatives in an ad account (GET /act_<id>/adcreatives), newest first: id, name, identity, creative spec and the ads using each one.",
    schema: z.object({ accountId: zId, unusedOnly: z.boolean().default(false), limit: z.number().int().positive().max(500).default(100) }),
    handler(state, p) {
      const all = Object.values(state.meta.creatives).filter((c) => c.accountId === p.accountId && (!p.unusedOnly || c.adIds.length === 0));
      all.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      return { total: all.length, creatives: all.slice(0, p.limit).map(creativeView) };
    },
  }),
  defineQuery({
    name: "meta.creative.get",
    description: "One ad creative by id (GET /<creative_id>).",
    schema: z.object({ creativeId: zId }),
    handler(state, p) {
      const c = state.meta.creatives[p.creativeId];
      if (!c) throw notFound(p.creativeId, "creativeId");
      return creativeView(c);
    },
  }),
  defineQuery({
    name: "meta.lead.get",
    description: "Lead retrieval for one lead (GET /<lead_id>): id, created_time, ad_id, adset_id, campaign_id, form_id, platform, is_organic and field_data [{name, values}] like the Marketing API.",
    schema: z.object({ leadId: zId }),
    handler(state, p) {
      const v = leadView(state, p.leadId);
      const lead = state.meta.leads[p.leadId];
      // Lead retrieval only serves leads from the last 90 days (Help Center 734933888443065).
      if (!v || !lead || !withinLeadRetention(state.now, lead.createdAt)) throw notFound(p.leadId, "leadId");
      return v;
    },
  }),
  defineQuery({
    name: "meta.ad.reviewOutcome",
    description:
      "The latest ad review of an ad, as Ads Manager and Account quality explain it: status, the policies cited (name, explanation, fix, help link, whether Request review is available). With Settings > coaching on, a rejected ad that hasn't been appealed also gets Paperbid's coachingHint where the cited policy doesn't clearly apply. Null before the first review.",
    schema: z.object({ adId: zId }),
    handler(state, p) {
      const ad = state.meta.ads[p.adId];
      if (!ad) throw notFound(p.adId, "adId");
      const o = metaReviewOutcome(state, p.adId);
      if (!o) return null;
      const coach = state.settings.coaching && ad.review.status === "REJECTED" && (!ad.review.appeal || ad.review.appeal.status === "none");
      return {
        adId: ad.id,
        reviewId: o.reviewId,
        status: ad.review.status,
        statusLabel: o.statusLabel,
        title: o.title,
        message: o.message,
        appealable: o.findings.some((f) => f.appealable),
        // Whether the reviewer was wrong stays hidden (as on Meta); only the coaching hint hints at it.
        findings: o.findings.map((f) => ({
          policyId: f.policyId,
          policyName: f.policyName,
          section: f.section,
          severity: f.severity,
          explanation: f.explanation,
          fix: f.fix,
          helpUrl: f.helpUrl,
          appealable: f.appealable,
          ...(f.limitedIn ? { limitedIn: f.limitedIn } : {}),
          ...(coach && f.coachingHint ? { coachingHint: f.coachingHint.replace(/^Coaching:\s*/, "") } : {}),
        })),
      };
    },
  }),
  defineQuery({
    name: "meta.form.leads",
    description: "Lead retrieval for a form (GET /<form_id>/leads), newest first, in Marketing API shape (field_data). Optional since/until (ISO time) filter on created_time. Only leads from the last 90 days are returned, like Meta's lead retrieval.",
    schema: z.object({ formId: zId, since: z.string().optional(), until: z.string().optional(), limit: z.number().int().positive().max(2000).default(100) }),
    handler(state, p) {
      if (!state.meta.leadForms[p.formId]) throw notFound(p.formId, "formId");
      const ids = Object.values(state.meta.leads)
        .filter((l) => l.formId === p.formId && withinLeadRetention(state.now, l.createdAt) && (!p.since || l.createdAt >= p.since) && (!p.until || l.createdAt <= p.until))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
        .map((l) => l.id);
      return { total: ids.length, data: ids.slice(0, p.limit).map((id) => leadView(state, id)!) };
    },
  }),
];

/** Meta lead retrieval (API, CSV download, Leads Center export) only returns leads up to 90 days old.
 * Source: https://www.facebook.com/business/help/734933888443065 */
export const LEAD_RETENTION_DAYS = 90;
function withinLeadRetention(now: string, createdAt: string): boolean {
  return Date.parse(now) - Date.parse(createdAt) <= LEAD_RETENTION_DAYS * 86_400_000;
}
