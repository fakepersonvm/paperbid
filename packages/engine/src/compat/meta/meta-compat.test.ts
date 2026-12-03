import { test } from "node:test";
import assert from "node:assert/strict";
import type { SimState } from "../../core/types.ts";
import { query } from "../../core/engine.ts";
import { compatWorld } from "../testkit.ts";
import { metaGraphRequest, imageSize, type ReportRun } from "./api.ts";
import { decodeCursor, encodeCursor, parseFields } from "./graph.ts";
import { graphPresetRange } from "./insights.ts";
import { targetingFrom, targetingObject } from "./objects.ts";
import { defaultAudience, defaultPlacements } from "../../meta/model.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON shapes from compat responses
type Obj = Record<string, any>;
const w = compatWorld();
const A = w.metaId;

function call(state: SimState, method: string, path: string, params: Obj = {}, version: string | null = "v27.0", reportRuns?: Map<string, ReportRun>) {
  return metaGraphRequest(state, { method, version, path: path.split("/"), params, url: `http://localhost:4100/api/compat/meta/v27.0/${path}` }, { reportRuns });
}

test("fields parser: nested edges, modifiers and JSON arguments", () => {
  const f = parseFields("id,name,insights.date_preset(last_7d).time_range({'since':'2026-11-01','until':'2026-11-30'}){spend,impressions},adsets.limit(2){name,targeting}");
  assert.equal(f.length, 4);
  assert.deepEqual(f[0], { name: "id", modifiers: {}, children: null });
  assert.equal(f[2]!.name, "insights");
  assert.equal(f[2]!.modifiers.date_preset, "last_7d");
  assert.equal(f[2]!.modifiers.time_range, "{'since':'2026-11-01','until':'2026-11-30'}");
  assert.deepEqual(f[2]!.children!.map((c) => c.name), ["spend", "impressions"]);
  assert.equal(f[3]!.modifiers.limit, "2");
  assert.throws(() => parseFields("id,adsets{name"), /Expected "}"/);
  assert.throws(() => parseFields("id,,{x}"), /Expected name/);
});

test("cursors round-trip and invalid cursors are rejected", () => {
  assert.equal(decodeCursor(encodeCursor(25)), 25);
  assert.throws(() => decodeCursor("garbage!"), /Invalid cursor/);
});

test("GET /me/adaccounts returns Graph-shaped ad accounts", () => {
  const r = call(w.state, "GET", "me/adaccounts", { fields: "id,account_id,name,account_status,currency,amount_spent,spend_cap,business" });
  assert.equal(r.status, 200);
  const acct = (r.body as Obj).data[0];
  assert.equal(acct.id, A);
  assert.equal(acct.account_id, A.replace("act_", ""));
  assert.equal(acct.account_status, 1);
  assert.equal(acct.currency, "USD");
  assert.equal(acct.amount_spent, String(Math.round(w.state.accounts[A]!.amountSpent * 100)), "amount_spent is in cents");
  assert.equal(acct.spend_cap, "0");
  assert.ok(acct.business.id);
  const me = call(w.state, "GET", "me");
  assert.deepEqual(Object.keys(me.body as Obj).sort(), ["id", "name"]);
  const dflt = call(w.state, "GET", A);
  assert.deepEqual(Object.keys(dflt.body as Obj).sort(), ["account_id", "id"]);
});

test("edges with nested field expansion and default status filter", () => {
  const r = call(w.state, "GET", `${A}/campaigns`, { fields: "name,objective,effective_status,special_ad_categories,adsets{name,daily_budget,optimization_goal,targeting,promoted_object}" });
  assert.equal(r.status, 200);
  const c = (r.body as Obj).data[0];
  assert.equal(c.id, w.meta.campaignId);
  assert.equal(c.objective, "OUTCOME_SALES");
  assert.deepEqual(c.special_ad_categories, ["NONE"]);
  const s = c.adsets.data[0];
  assert.equal(s.daily_budget, "5000", "budgets are minor units");
  assert.equal(s.optimization_goal, "OFFSITE_CONVERSIONS");
  assert.deepEqual(s.targeting.geo_locations.countries, ["US"]);
  assert.equal(s.targeting.targeting_automation.advantage_audience, 1);
  assert.equal(s.promoted_object.custom_event_type, "PURCHASE");
  assert.equal(s.promoted_object.pixel_id, w.meta.datasetId);
  const ad = call(w.state, "GET", w.meta.adId, { fields: "name,adset{name},creative{object_story_spec,call_to_action_type}" });
  assert.equal((ad.body as Obj).adset.name, "US broad");
  assert.equal((ad.body as Obj).creative.object_story_spec.link_data.image_hash, w.meta.imageHash);
});

test("insights: strings, actions with attribution windows, ROAS, levels and time_increment", () => {
  const r = call(w.state, "GET", `${A}/insights`, { level: "campaign", fields: "campaign_id,campaign_name,impressions,reach,frequency,spend,clicks,ctr,cpm,actions,action_values,purchase_roas,cost_per_action_type", date_preset: "last_7d", action_attribution_windows: '["1d_click","7d_click","1d_view"]' });
  assert.equal(r.status, 200);
  const row = (r.body as Obj).data[0];
  assert.equal(row.campaign_id, w.meta.campaignId);
  for (const k of ["impressions", "reach", "spend", "clicks", "ctr", "cpm"]) assert.equal(typeof row[k], "string", k);
  assert.equal(row.date_start, graphPresetRange(w.state, A, "last_7d").since);
  const engine = query<{ rows: Array<{ values: Obj }> }>(w.state, "meta.insights", { accountId: A, level: "campaign", timeRange: graphPresetRange(w.state, A, "last_7d"), fields: ["impressions", "spend"] });
  assert.equal(row.impressions, String(engine.rows[0]!.values.impressions));
  const purchase = row.actions?.find((a: Obj) => a.action_type === "omni_purchase");
  if (purchase) {
    assert.ok("1d_click" in purchase && "7d_click" in purchase && "1d_view" in purchase);
    assert.ok(Number(purchase["1d_click"]) <= Number(purchase["7d_click"]));
    assert.ok(row.purchase_roas[0].action_type === "omni_purchase");
  }
  assert.ok(row.actions.some((a: Obj) => a.action_type === "link_click"));
  const daily = call(w.state, "GET", `${A}/insights`, { level: "adset", fields: "adset_name,spend", time_increment: "1", date_preset: "last_7d", limit: "3" });
  const d = daily.body as Obj;
  assert.equal(d.data.length, 3);
  assert.equal(d.data[0].date_start, d.data[0].date_stop);
  assert.ok(d.paging.cursors.after);
  assert.match(d.paging.next, /after=/);
  const page2 = call(w.state, "GET", `${A}/insights`, { level: "adset", fields: "adset_name,spend", time_increment: "1", date_preset: "last_7d", limit: "3", after: d.paging.cursors.after });
  assert.notEqual((page2.body as Obj).data[0].date_start, d.data[0].date_start);
  const weekly = call(w.state, "GET", `${A}/insights`, { fields: "spend", time_range: '{"since":"2026-11-30","until":"2026-12-07"}', time_increment: "3" });
  assert.deepEqual((weekly.body as Obj).data.map((x: Obj) => [x.date_start, x.date_stop]), [
    ["2026-11-30", "2026-12-02"],
    ["2026-12-03", "2026-12-05"],
    ["2026-12-06", "2026-12-07"],
  ]);
  const node = call(w.state, "GET", `${w.meta.adSetId}/insights`, { fields: "adset_id,impressions", date_preset: "last_7d" });
  assert.equal((node.body as Obj).data[0].adset_id, w.meta.adSetId);
});

test("insights breakdowns and validation errors", () => {
  const r = call(w.state, "GET", `${A}/insights`, { breakdowns: "age,gender", fields: "impressions", date_preset: "last_7d", limit: "100" });
  const rows = (r.body as Obj).data as Obj[];
  assert.ok(rows.length > 2);
  assert.ok(rows.every((x) => x.age && x.gender));
  const total = rows.reduce((a, x) => a + Number(x.impressions), 0);
  const all = call(w.state, "GET", `${A}/insights`, { fields: "impressions", date_preset: "last_7d" });
  assert.equal(total, Number((all.body as Obj).data[0].impressions));
  const placement = call(w.state, "GET", `${A}/insights`, { breakdowns: '["publisher_platform","platform_position"]', fields: "impressions", date_preset: "last_7d" });
  assert.ok(((placement.body as Obj).data as Obj[]).every((x) => x.publisher_platform && x.platform_position));
  const bad = call(w.state, "GET", `${A}/insights`, { fields: "spend,not_a_field" });
  assert.equal(bad.status, 400);
  assert.equal((bad.body as Obj).error.code, 100);
  assert.equal(call(w.state, "GET", `${A}/insights`, { date_preset: "last_9d" }).status, 400);
  assert.equal(call(w.state, "GET", `${A}/insights`, { breakdowns: "dma" }).status, 400);
  assert.equal(call(w.state, "GET", `${w.meta.adId}/insights`, { level: "campaign" }).status, 400);
  const removed = call(w.state, "GET", `${A}/insights`, { fields: "actions", action_attribution_windows: '["7d_view"]', date_preset: "last_7d" });
  assert.equal(removed.status, 200, "removed windows are accepted but return nothing");
});

test("async insights report runs", () => {
  const runs = new Map<string, ReportRun>();
  const r = call(w.state, "POST", `${A}/insights`, { level: "campaign", fields: "campaign_name,spend", date_preset: "last_7d" }, "v27.0", runs);
  const id = (r.body as Obj).report_run_id;
  assert.ok(/^\d+$/.test(id));
  const status = call(w.state, "GET", id, { fields: "async_status,async_percent_completion" }, "v27.0", runs);
  assert.deepEqual({ ...(status.body as Obj), id: undefined }, { id: undefined, async_status: "Job Completed", async_percent_completion: 100 });
  const res = call(w.state, "GET", `${id}/insights`, {}, "v27.0", runs);
  assert.equal((res.body as Obj).data[0].campaign_name, "Sales test");
});

test("errors: unknown objects, fields, paths and deprecated versions", () => {
  const nf = call(w.state, "GET", "123456789");
  assert.equal(nf.status, 400);
  assert.equal((nf.body as Obj).error.code, 100);
  assert.equal((nf.body as Obj).error.error_subcode, 33);
  assert.equal((nf.body as Obj).error.type, "GraphMethodException");
  assert.match((nf.body as Obj).error.fbtrace_id, /^A[\w-]{22}$/);
  assert.match((call(w.state, "GET", A, { fields: "nam" }).body as Obj).error.message, /Tried accessing nonexisting field \(nam\) on node type \(AdAccount\)/);
  assert.equal((call(w.state, "GET", `${A}/campaigns`, {}, "v24.0").body as Obj).error.code, 2635);
  assert.equal(call(w.state, "GET", `${A}/campaigns`, {}, null).status, 200, "unversioned calls use the latest version");
});

test("create campaign -> ad set -> ad, update, copy and delete through Graph writes", () => {
  let s = w.state;
  const post = (path: string, params: Obj) => {
    const r = call(s, "POST", path, params);
    if (r.state) s = r.state;
    return r;
  };
  const legacy = post(`${A}/campaigns`, { name: "x", objective: "CONVERSIONS", special_ad_categories: "[]" });
  assert.equal((legacy.body as Obj).error.error_subcode, 2490408);
  assert.match((post(`${A}/campaigns`, { name: "x", objective: "OUTCOME_TRAFFIC" }).body as Obj).error.message, /special_ad_categories is required/);
  const c = post(`${A}/campaigns`, { name: "API Traffic", objective: "OUTCOME_TRAFFIC", special_ad_categories: "[]", status: "PAUSED" });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const campaignId = (c.body as Obj).id;
  assert.equal(s.log.at(-1)!.actor, "api");
  const as = post(`${A}/adsets`, {
    name: "API set",
    campaign_id: campaignId,
    daily_budget: "2500",
    billing_event: "IMPRESSIONS",
    optimization_goal: "LINK_CLICKS",
    destination_type: "WEBSITE",
    targeting: JSON.stringify({ geo_locations: { countries: ["US"], regions: [{ key: "US-TX" }] }, age_min: 21, genders: [2], publisher_platforms: ["facebook", "instagram"], facebook_positions: ["feed"], instagram_positions: ["stream", "story"], targeting_automation: { advantage_audience: 0 } }),
    status: "PAUSED",
  });
  assert.equal(as.status, 200, JSON.stringify(as.body));
  const adSetId = (as.body as Obj).id;
  const set = s.meta.adSets[adSetId]!;
  assert.equal(set.budget!.amount, 25);
  assert.equal(set.audience.gender, "women");
  assert.equal(set.placements.mode, "manual");
  assert.deepEqual([...set.placements.positions].sort(), ["facebook:feed", "instagram:story", "instagram:stream"]);
  const ad = post(`${A}/ads`, {
    name: "API ad",
    adset_id: adSetId,
    creative: JSON.stringify({ object_story_spec: { page_id: w.meta.pageId, link_data: { link: "https://northloop.example.com/jackets", message: "Packable warmth.", name: "Shop jackets", image_hash: w.meta.imageHash, call_to_action: { type: "SHOP_NOW" } } } }),
    status: "PAUSED",
  });
  assert.equal(ad.status, 200, JSON.stringify(ad.body));
  const adId = (ad.body as Obj).id;
  assert.equal(s.meta.ads[adId]!.creative.callToAction, "SHOP_NOW");
  assert.deepEqual(s.meta.ads[adId]!.creative.headlines, ["Shop jackets"]);
  const reuse = post(`${A}/ads`, { name: "Reuse", adset_id: adSetId, creative: JSON.stringify({ creative_id: s.meta.ads[w.meta.adId]!.creativeId }) });
  assert.equal(reuse.status, 200, JSON.stringify(reuse.body));
  assert.equal(post(campaignId, { status: "ACTIVE", name: "API Traffic v2" }).status, 200);
  assert.equal(s.meta.campaigns[campaignId]!.status, "ACTIVE");
  assert.equal(s.meta.campaigns[campaignId]!.name, "API Traffic v2");
  const low = post(adSetId, { daily_budget: "50" });
  assert.equal(low.status, 400);
  assert.equal((low.body as Obj).error.code, 100);
  assert.equal(post(adSetId, { bogus_param: "1" }).status, 400);
  const copy = post(`${campaignId}/copies`, { deep_copy: "true" });
  assert.ok((copy.body as Obj).copied_campaign_id);
  const del = call(s, "DELETE", adId);
  s = del.state!;
  assert.deepEqual(del.body, { success: true });
  assert.equal(s.meta.ads[adId]!.status, "DELETED");
  const listed = call(s, "GET", `${A}/ads`, { fields: "effective_status" });
  assert.ok(!((listed.body as Obj).data as Obj[]).some((x) => x.id === adId), "deleted ads are hidden by default");
  const withDeleted = call(s, "GET", `${A}/ads`, { fields: "effective_status", effective_status: '["DELETED"]' });
  assert.ok(((withDeleted.body as Obj).data as Obj[]).some((x) => x.id === adId));
  const validate = call(s, "POST", `${A}/campaigns`, { name: "dry", objective: "OUTCOME_SALES", special_ad_categories: "[]", execution_options: '["validate_only"]' });
  assert.deepEqual(validate.body, { success: true });
  assert.equal(validate.state, undefined);
  assert.equal((call(s, "POST", `${A}/adcreatives`, { name: "x" }).body as Obj).error.code, 100);
});

test("targeting round-trips between Graph and the engine", () => {
  const base = { audience: defaultAudience("US"), placements: defaultPlacements() };
  const t = targetingFrom({ geo_locations: { countries: ["US", "CA"], location_types: ["home"] }, age_min: 25, age_max: 54, genders: [1], targeting_automation: { advantage_audience: 0 }, device_platforms: ["mobile"] }, base);
  const out = targetingObject(t.audience, t.placements);
  assert.deepEqual(out.geo_locations, { countries: ["US", "CA"], location_types: ["home"] });
  assert.equal(out.age_min, 25);
  assert.equal(out.age_max, 54);
  assert.deepEqual(out.genders, [1]);
  assert.deepEqual(out.device_platforms, ["mobile"]);
  assert.throws(() => targetingFrom({ geo_locations: { countries: ["ZZ"] } }, base), /Invalid parameter/);
  assert.throws(() => targetingFrom({ geo_locations: { countries: ["US"] }, exclusions: { interests: [{ id: "1" }] } }, base), /Invalid parameter/);
});

test("image dimensions from PNG and JPEG headers", () => {
  const png = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 4, 0x38, 0, 0, 2, 0x76));
  assert.deepEqual(imageSize(png), { width: 1080, height: 630 });
  const jpeg = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x04, 0x38, 0x04, 0x38));
  assert.deepEqual(imageSize(jpeg), { width: 1080, height: 1080 });
  assert.equal(imageSize(btoa("not an image")), null);
});

test("GET /act_<id>/minimum_budgets returns one row per currency in minor units (sim values)", () => {
  const r = call(w.state, "GET", `${A}/minimum_budgets`);
  assert.equal(r.status, 200);
  const rows = (r.body as Obj).data as Obj[];
  const usd = rows.find((x) => x.currency === "USD")!;
  assert.deepEqual(Object.keys(usd).sort(), ["currency", "min_daily_budget_high_freq", "min_daily_budget_imp", "min_daily_budget_low_freq", "min_daily_budget_video_views"]);
  assert.ok(rows.length > 1, "minimums vary by currency");
  assert.ok(rows.some((x) => x.currency === "JPY"));
  const q = query<Obj>(w.state, "meta.adAccount.minimumBudgets", { accountId: A, currency: "usd" });
  assert.equal(q.simValues, true);
  assert.equal(q.accountCurrency, "USD");
  assert.deepEqual(q.data, [usd]);
});
