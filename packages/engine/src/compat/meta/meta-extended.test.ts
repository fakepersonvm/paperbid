// OWNER: api-compat. Batch API, Conversions API, lead retrieval, custom audiences and ad creatives over
// the Graph-style compat router.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { SimState } from "../../core/types.ts";
import { apply } from "../../core/engine.ts";
import { compatWorld } from "../testkit.ts";
import { metaGraphRequest } from "./api.ts";
import { findCommand, parseServerEvent, resolveReferences, summarizeUsersPayload } from "./extended.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON shapes from compat responses
type Obj = Record<string, any>;
const w = compatWorld();
const A = w.metaId;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function call(state: SimState, method: string, path: string, params: Obj = {}) {
  return metaGraphRequest(state, { method, version: "v27.0", path: path ? path.split("/") : [], params, url: null });
}

test("batch: sequential sub-requests share one workspace and resolve {result=...} references", () => {
  const batch = [
    { method: "POST", relative_url: `${A}/campaigns`, body: "name=Batch%20camp&objective=OUTCOME_TRAFFIC&special_ad_categories=[]&status=PAUSED", name: "camp" },
    { method: "GET", relative_url: "{result=camp:$.id}?fields=id,name,objective", depends_on: "camp" },
    { method: "GET", relative_url: "v27.0/me?fields=id" },
    { method: "GET", relative_url: "999999999999" },
  ];
  const r = call(w.state, "POST", "", { batch: JSON.stringify(batch) });
  assert.equal(r.status, 200);
  const out = r.body as Array<Obj | null>;
  assert.equal(out.length, 4);
  assert.equal(out[0], null, "a named request others depend on is omitted on success by default");
  assert.equal(out[1]!.code, 200);
  const camp = JSON.parse(out[1]!.body);
  assert.equal(camp.name, "Batch camp");
  assert.equal(camp.objective, "OUTCOME_TRAFFIC");
  assert.ok(r.state!.meta.campaigns[camp.id], "the write is saved");
  assert.equal(out[2]!.code, 200);
  assert.equal(out[3]!.code, 400);
  assert.equal(JSON.parse(out[3]!.body).error.code, 100);
});

test("batch: limits, dependency failures and reference parsing", () => {
  const tooMany = call(w.state, "POST", "", { batch: JSON.stringify(Array.from({ length: 51 }, () => ({ method: "GET", relative_url: "me" }))) });
  assert.equal(tooMany.status, 400);
  assert.match((tooMany.body as Obj).error.message, /Maximum batch size is 50/);
  const dep = call(w.state, "POST", "", { batch: JSON.stringify([{ method: "GET", relative_url: "nope_404", name: "a" }, { method: "GET", relative_url: "{result=a:$.id}", depends_on: "a" }]) });
  const body = dep.body as Obj[];
  assert.equal(body[0]!.code, 400);
  assert.match(JSON.parse(body[1]!.body).error.message, /depends on 'a'/);
  assert.equal(resolveReferences("ids={result=x:$.data[*].id}", new Map([["x", { data: [{ id: 1 }, { id: 2 }] }]])), "ids=1,2");
});

test("Conversions API: validation mirrors Meta's server event rules", () => {
  const now = Math.floor(Date.parse(w.state.now) / 1000);
  const good = { event_name: "Purchase", event_time: now - 60, action_source: "website", event_source_url: "https://shop.example.com/thanks", user_data: { em: [sha("a@example.com")], client_user_agent: "Mozilla/5.0" }, custom_data: { value: 42.5, currency: "USD" } };
  const e = parseServerEvent(good, 0, now);
  const msg = (re: RegExp) => (err: unknown) => re.test(`${(err as Error).message} ${(err as { userTitle?: string }).userTitle ?? ""} ${(err as { userMsg?: string }).userMsg ?? ""}`);
  assert.deepEqual(e.matchKeys.sort(), ["client_user_agent", "em"]);
  assert.throws(() => parseServerEvent({ ...good, event_time: now - 8 * 86_400 }, 0, now), msg(/Too Old/));
  assert.throws(() => parseServerEvent({ ...good, action_source: "physical_store", event_time: now - 63 * 86_400 }, 0, now), msg(/62 days/));
  assert.throws(() => parseServerEvent({ ...good, user_data: { em: "a@example.com", client_user_agent: "x" } }, 0, now), msg(/SHA-256/));
  assert.throws(() => parseServerEvent({ ...good, action_source: "web" }, 0, now), msg(/action_source/));
  assert.throws(() => parseServerEvent({ ...good, event_source_url: undefined }, 0, now), msg(/event_source_url/));
  assert.throws(() => parseServerEvent({ ...good, action_source: "app" }, 0, now), msg(/app_data/));
  assert.throws(() => parseServerEvent({ ...good, custom_data: {} }, 0, now), msg(/value and custom_data.currency/));
});

test("Conversions API: test events land in Events Manager and offline events are recorded", () => {
  let s = w.state;
  const start = metaGraphRequest(s, { method: "GET", version: "v27.0", path: [w.meta.datasetId], params: { fields: "id,name" }, url: null });
  assert.equal(start.status, 200);
  const now = Math.floor(Date.parse(s.now) / 1000);
  const ev = (over: Obj = {}) => ({ event_name: "Purchase", event_time: now - 30, action_source: "website", event_source_url: "https://shop.example.com/thanks", user_data: { em: sha("b@example.com"), client_user_agent: "Mozilla/5.0" }, custom_data: { value: 10, currency: "USD" }, ...over });
  // No Test events code and a website event: not ingested (delivery owns website events) unless the engine has an ingestion command.
  const live = call(s, "POST", `${w.meta.datasetId}/events`, { data: JSON.stringify([ev({ event_id: "order-1" })]) });
  if (findCommand("meta.dataset.sendEvents")) {
    assert.equal(live.status, 200, JSON.stringify(live.body));
    const stats = live.state!.meta.datasets[w.meta.datasetId]!.eventStats;
    assert.ok(stats.some((r) => r.eventName === "Purchase" && r.server >= 1), "website server events land in Events Manager");
    assert.ok(!JSON.stringify(live.state!.log.at(-1)).includes("b@example.com"));
  } else assert.equal(live.status, 400);
  // Test events tool: open it, then send with its test_event_code.
  const opened = apply<{ testEventCode?: string }>(s, { type: "meta.dataset.testEvents.start", payload: { datasetId: w.meta.datasetId }, actor: "api" });
  assert.ok(opened.ok, JSON.stringify(opened.error));
  const code = opened.data?.testEventCode ?? opened.state.meta.datasets[w.meta.datasetId]!.testEvents.testEventCode ?? undefined;
  const tested = call(opened.state, "POST", `${w.meta.datasetId}/events`, { data: JSON.stringify([ev()]), test_event_code: code });
  assert.equal(tested.status, 200, JSON.stringify(tested.body));
  assert.equal((tested.body as Obj).events_received, 1);
  const offline = call(s, "POST", `${w.meta.datasetId}/events`, { data: JSON.stringify([ev({ action_source: "physical_store", event_source_url: undefined, user_data: { ph: sha("15555550100") } }), ev({ action_source: "phone_call", event_source_url: undefined, user_data: { em: sha("c@example.com") } })]) });
  assert.equal(offline.status, 200, JSON.stringify(offline.body));
  assert.equal((offline.body as Obj).events_received, 2);
  assert.ok((offline.body as Obj).fbtrace_id);
  s = offline.state!;
  const recorded = s.log.filter((l) => l.type === "meta.dataset.uploadOfflineEvents" || l.type === "meta.dataset.sendEvents");
  assert.equal(recorded.length, 1, "one engine command records the request");
  const old = call(w.state, "POST", `${w.meta.datasetId}/events`, { data: JSON.stringify([ev({ action_source: "physical_store", event_source_url: undefined, event_time: now - 30 * 86_400, user_data: { ph: sha("1") } })]) });
  assert.equal(old.status, 200, "physical_store events may be up to 62 days old");
  const tooMany = call(w.state, "POST", `${w.meta.datasetId}/events`, { data: JSON.stringify(Array.from({ length: 1001 }, () => ev())) });
  assert.equal(tooMany.status, 400);
});

test("lead retrieval: /{form_id}/leads, /{ad_id}/leads and /{lead_id} with field_data", () => {
  const s = structuredClone(w.state);
  const formId = "1234567890123456";
  s.meta.leadForms[formId] = {
    id: formId,
    pageId: w.meta.pageId,
    accountId: A,
    name: "Quote form",
    status: "published",
    formType: "MORE_VOLUME",
    language: "en-US",
    intro: { headline: "Get a quote", description: "", imageMode: "none", imageHash: null, layout: "paragraph" },
    questions: [
      { id: "q1", kind: "prefill", prefillType: "EMAIL", customType: null, label: "Email", choices: [], required: true, dependsOn: null },
      { id: "q2", kind: "custom", prefillType: null, customType: "MULTIPLE_CHOICE", label: "When do you want to start?", choices: ["This week", "Later"], required: true, dependsOn: null },
    ],
    questionsDescription: "",
    privacyPolicy: { url: "https://example.com/privacy", linkText: "Privacy", customDisclaimer: null },
    completion: { headline: "Thanks", description: "", ctaType: "NONE", ctaText: "", url: null, phone: null },
    sharing: "restricted",
    createdAt: "2026-11-30T00:00:00.000Z",
    publishedAt: "2026-11-30T00:00:00.000Z",
    stats: { opens: 10, submissions: 2, lastLeadAt: null },
    crmConnected: false,
  } as never;
  for (const [id, at] of [["900000000000001", "2026-12-01T10:00:00.000Z"], ["900000000000002", "2026-12-03T10:00:00.000Z"]] as const)
    s.meta.leads[id] = { id, formId, pageId: w.meta.pageId, campaignId: w.meta.campaignId, adSetId: w.meta.adSetId, adId: w.meta.adId, createdAt: at, platform: "fb", isOrganic: false, answers: { q1: "jordan.r@example.com", q2: "This week" }, stage: "new", quality: 0.5, notes: [] } as never;
  const r = call(s, "GET", `${formId}/leads`, { fields: "id,created_time,field_data,ad_id,campaign_name,form_id" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const data = (r.body as Obj).data as Obj[];
  assert.equal(data.length, 2);
  assert.equal(data[0]!.id, "900000000000002", "newest first");
  assert.deepEqual(data[0]!.field_data, [{ name: "email", values: ["jordan.r@example.com"] }, { name: "when_do_you_want_to_start", values: ["This week"] }]);
  assert.equal(data[0]!.ad_id, w.meta.adId);
  const since = call(s, "GET", `${formId}/leads`, { filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: Date.parse("2026-12-02T00:00:00Z") / 1000 }]) });
  assert.equal(((since.body as Obj).data as Obj[]).length, 1);
  const byAd = call(s, "GET", `${w.meta.adId}/leads`);
  assert.equal(((byAd.body as Obj).data as Obj[]).length, 2);
  const one = call(s, "GET", "900000000000001", { fields: "id,form_id,platform,is_organic" });
  assert.deepEqual(one.body, { id: "900000000000001", form_id: formId, platform: "fb", is_organic: false });
  const forms = call(s, "GET", `${w.meta.pageId}/leadgen_forms`, { fields: "id,name,status,leads_count,questions" });
  const f = ((forms.body as Obj).data as Obj[])[0]!;
  assert.equal(f.status, "ACTIVE");
  assert.equal(f.leads_count, 2);
  assert.equal(f.questions[1].key, "when_do_you_want_to_start");
});

test("custom audiences: customer list create + /users upload, website audience, update and delete", () => {
  const created = call(w.state, "POST", `${A}/customaudiences`, { name: "Buyers", subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY" });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const id = (created.body as Obj).id as string;
  let s = created.state!;
  const rows = [[sha("a@example.com")], [sha("b@example.com")], ["not-hashed@example.com"]];
  const up = call(s, "POST", `${id}/users`, { payload: JSON.stringify({ schema: ["EMAIL_SHA256"], data: rows }) });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal((up.body as Obj).num_received, 3);
  assert.equal((up.body as Obj).num_invalid_entries, 1);
  s = up.state!;
  assert.equal(s.meta.customAudiences[id]!.rule!.customerList!.rows, 2, "the placeholder row is replaced by the first upload");
  assert.ok(!JSON.stringify(s).includes(sha("a@example.com")), "hashes are never stored");
  const more = call(s, "POST", `${id}/users`, { payload: JSON.stringify({ schema: "EMAIL_SHA256", data: [sha("c@example.com")] }) });
  s = more.state!;
  assert.equal(s.meta.customAudiences[id]!.rule!.customerList!.rows, 3);
  const rm = call(s, "DELETE", `${id}/users`, { payload: JSON.stringify({ schema: ["EMAIL_SHA256"], data: [[sha("c@example.com")]] }) });
  s = rm.state!;
  assert.equal(s.meta.customAudiences[id]!.rule!.customerList!.rows, 2);
  const ren = call(s, "POST", id, { name: "Past buyers" });
  assert.equal(ren.status, 200);
  s = ren.state!;
  const read = call(s, "GET", id, { fields: "id,name,subtype" });
  assert.deepEqual(read.body, { id, name: "Past buyers", subtype: "CUSTOM" });
  const web = call(s, "POST", `${A}/customaudiences`, {
    name: "Cart visitors",
    rule: JSON.stringify({ inclusions: { operator: "or", rules: [{ event_sources: [{ id: w.meta.datasetId, type: "pixel" }], retention_seconds: 2592000, filter: { operator: "and", filters: [{ field: "url", operator: "i_contains", value: "/cart" }] } }] } }),
  });
  assert.equal(web.status, 200, JSON.stringify(web.body));
  const wa = web.state!.meta.customAudiences[(web.body as Obj).id]!;
  assert.equal(wa.source, "WEBSITE");
  assert.equal(wa.rule!.retentionDays, 30);
  assert.deepEqual(wa.rule!.urlRules, [{ operator: "contains", value: "/cart" }]);
  const del = call(s, "DELETE", id);
  assert.equal(del.status, 200);
  assert.equal(call(del.state!, "GET", id).status, 400);
  assert.throws(() => summarizeUsersPayload({ schema: ["EMAIL_HASH"], data: [["x"]] }), /Invalid schema/);
});

test("ad creatives: POST /act_{id}/adcreatives uses the engine creative command when available", () => {
  const r = call(w.state, "POST", `${A}/adcreatives`, {
    name: "Standalone",
    object_story_spec: JSON.stringify({ page_id: w.meta.pageId, link_data: { image_hash: w.meta.imageHash, link: "https://northloop.example.com", message: "Warm jackets", name: "Shop now", call_to_action: { type: "SHOP_NOW", value: { link: "https://northloop.example.com" } } } }),
  });
  if (!findCommand("meta.creative.create", "meta.adCreative.create")) {
    assert.equal(r.status, 400);
    assert.match((r.body as Obj).error.error_user_msg, /inline/);
    return;
  }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = (r.body as Obj).id;
  const read = call(r.state!, "GET", id, { fields: "id,name,body" });
  assert.equal((read.body as Obj).name, "Standalone");
  const list = call(r.state!, "GET", `${A}/adcreatives`, { fields: "id" });
  assert.ok(((list.body as Obj).data as Obj[]).some((c) => c.id === id));
});

test("custom audiences: Graph ENGAGEMENT audiences (Page, Instagram account) map to engine sources", () => {
  const page = call(w.state, "POST", `${A}/customaudiences`, {
    name: "Page engagers 365d",
    subtype: "ENGAGEMENT",
    rule: JSON.stringify({ inclusions: { operator: "or", rules: [{ event_sources: [{ id: w.meta.pageId, type: "page" }], retention_seconds: 31536000, filter: { operator: "and", filters: [{ field: "event", operator: "eq", value: "page_engaged" }] } }] } }),
  });
  assert.equal(page.status, 200, JSON.stringify(page.body));
  const pa = page.state!.meta.customAudiences[(page.body as Obj).id]!;
  assert.equal(pa.source, "FACEBOOK_PAGE");
  assert.equal(pa.rule!.option, "everyone_who_engaged");
  assert.equal(pa.rule!.retentionDays, 365);
  const igId = Object.values(w.state.meta.businesses)[0]!.instagramAccountIds[0]!;
  const ig = call(w.state, "POST", `${A}/customaudiences`, {
    name: "IG profile visitors",
    subtype: "ENGAGEMENT",
    rule: JSON.stringify({ inclusions: { rules: [{ event_sources: [{ id: igId, type: "ig_business" }], retention_seconds: 7776000, filter: { filters: [{ field: "event", operator: "eq", value: "ig_business_profile_visit" }] } }] } }),
  });
  assert.equal(ig.status, 200, JSON.stringify(ig.body));
  const ia = ig.state!.meta.customAudiences[(ig.body as Obj).id]!;
  assert.deepEqual([ia.source, ia.rule!.option, ia.rule!.retentionDays], ["INSTAGRAM_ACCOUNT", "visited_profile", 90]);
  const bad = call(w.state, "POST", `${A}/customaudiences`, { name: "x", subtype: "ENGAGEMENT", rule: JSON.stringify({ inclusions: { rules: [{ event_sources: [{ id: w.meta.pageId, type: "page" }], filter: { filters: [{ field: "event", operator: "eq", value: "page_teleported" }] } }] } }) });
  assert.equal(bad.status, 400);
  assert.match(JSON.stringify(bad.body), /Unsupported engagement event/);
});

test("custom audiences: a Graph lookalike without lookalike_spec.country uses the ad set's locations and populates in up to 3 days", () => {
  const list = call(w.state, "POST", `${A}/customaudiences`, { name: "Buyers", subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY" });
  const srcId = (list.body as Obj).id as string;
  const s = structuredClone(list.state!);
  s.meta.customAudiences[srcId]!.status = "ready";
  s.meta.customAudiences[srcId]!.size = { lower: 4000, upper: 5000 };
  const r = call(s, "POST", `${A}/customaudiences`, { name: "LAL 2%", subtype: "LOOKALIKE", origin_audience_id: srcId, lookalike_spec: JSON.stringify({ ratio: 0.02, type: "similarity" }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = (r.body as Obj).id as string;
  const a = r.state!.meta.customAudiences[id]!;
  assert.equal(a.name, "LAL 2%");
  assert.deepEqual(a.lookalike!.countries, [], "no country: the ad set's locations size it");
  assert.equal(a.status, "populating");
  const hours = (Date.parse(a.populateCompletesAt!) - Date.parse(r.state!.now)) / 3_600_000;
  assert.ok(hours > 0 && hours <= 72, `populates within 3 days (${hours}h)`);
  const read = call(r.state!, "GET", id, { fields: "id,subtype,lookalike_spec" });
  assert.equal((read.body as Obj).subtype, "LOOKALIKE");
  assert.equal((read.body as Obj).lookalike_spec.ratio, 0.02);
  assert.ok(!("country" in (read.body as Obj).lookalike_spec), "no country on a new lookalike");
  // Legacy clients that still send a country keep it.
  const old = call(s, "POST", `${A}/customaudiences`, { name: "LAL US", subtype: "LOOKALIKE", origin_audience_id: srcId, lookalike_spec: JSON.stringify({ ratio: 0.01, country: "US" }) });
  assert.equal(old.status, 200, JSON.stringify(old.body));
  assert.equal((call(old.state!, "GET", (old.body as Obj).id, { fields: "lookalike_spec" }).body as Obj).lookalike_spec.country, "US");
});
