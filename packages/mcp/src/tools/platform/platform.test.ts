import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { advanceTime, runCommand, getState } from "@paperbid/store";
import { expandedTools, getTools } from "../registry.ts";
import { coreTools } from "../core.ts";
import { platformTools } from "./index.ts";

let dir = "";
before(() => {
  dir = mkdtempSync(join(tmpdir(), "paperbid-platform-"));
  process.env.PAPERBID_DATA_DIR = dir;
});
after(() => rmSync(dir, { recursive: true, force: true }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON shapes from compat responses
type Obj = Record<string, any>;
const tool = (name: string) => platformTools().find((t) => t.name === name)!;
// Validate + apply defaults like the MCP server does before calling a handler.
const call = async (name: string, args: Obj) => {
  const t = tool(name);
  const parsed = t.schema ? (t.schema.parse(args) as Obj) : args;
  return (await t.handler(parsed, { transport: "stdio", allowFileAccess: true })) as Obj;
};
const ok = (type: string, payload: unknown) => {
  const r = runCommand({ type, payload }, { actor: "mcp" });
  assert.ok(r.ok, `${type}: ${JSON.stringify(r.error)}`);
  return r.data as Obj;
};

test("platform tools are prefixed, unique and don't collide with core or expanded tools", () => {
  const names = platformTools().map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const n of names) assert.match(n, /^(meta|google)_[a-z_]+$/);
  const taken = new Set([...coreTools(), ...expandedTools()].map((t) => t.name));
  for (const n of names) assert.ok(!taken.has(n), `${n} collides`);
  const core = getTools("core").map((t) => t.name);
  for (const n of ["meta_get_ad_accounts", "meta_get_insights", "meta_create_campaign", "google_search", "google_list_accessible_customers", "google_create_campaign"]) assert.ok(core.includes(n), n);
});

test("Google tools: create a campaign, ad group, keywords and ad, then report with GAQL", async () => {
  ok("settings.update", { chaosLevel: 0 });
  ok("brand.addFictional", { templateId: "northloop" });
  const cid = ok("account.create", { platform: "google", name: "Northloop Ads", brandId: "northloop", startingFunds: 2000 }).id as string;
  const list = await call("google_list_accessible_customers", {});
  assert.deepEqual(list.resourceNames, [`customers/${cid.replace(/-/g, "")}`]);
  const camp = await call("google_create_campaign", { customer_id: cid, name: "MCP Search", daily_budget: 30, bidding: "MAXIMIZE_CLICKS", status: "ENABLED" });
  assert.ok(camp.ok, JSON.stringify(camp));
  const campaignId = camp.mutateOperationResponses[1].campaignResult.resourceName.split("/").pop();
  const ag = await call("google_create_ad_group", { customer_id: cid, campaign_id: campaignId, name: "Jackets" });
  assert.ok(ag.ok, JSON.stringify(ag));
  const adGroupId = ag.results[0].resourceName.split("/").pop();
  const kw = await call("google_add_keywords", { customer_id: cid, ad_group_id: adGroupId, keywords: [{ text: "rain jacket", match_type: "EXACT" }, { text: "rain jacket", match_type: "EXACT" }] });
  assert.ok(kw.ok);
  assert.ok(kw.partialFailureError, "the duplicate is reported as a partial failure");
  const ad = await call("google_create_responsive_search_ad", { customer_id: cid, ad_group_id: adGroupId, final_url: "https://northloopwear.com", headlines: ["Rain Jackets On Sale", "Shop Northloop Today", "Free Returns On Orders"], descriptions: ["Recycled rain jackets built to last.", "Free returns on every order."] });
  assert.ok(ad.ok, JSON.stringify(ad));
  const s = getState();
  assert.equal(s.log.at(-1)!.actor, "mcp");
  advanceTime("3d");
  const perf = await call("google_get_performance", { customer_id: cid, level: "campaign", date_range: "LAST_7_DAYS" });
  assert.ok(perf.ok, JSON.stringify(perf));
  assert.match(perf.query, /FROM campaign WHERE segments\.date DURING LAST_7_DAYS/);
  const bad = await call("google_search", { customer_id: cid, query: "SELECT campaign.nam FROM campaign" });
  assert.equal(bad.ok, false);
  assert.match(bad.error.message, /queryError\.UNRECOGNIZED_FIELD/);
  const meta = await call("google_get_resource_metadata", { resource: "keyword_view" });
  assert.ok(meta.attributes.some((f: Obj) => f.name === "ad_group_criterion.keyword.text"));
  const budget = await call("google_update_budget", { customer_id: cid, campaign_id: campaignId, daily_budget: 45 });
  assert.ok(budget.ok, JSON.stringify(budget));
  const paused = await call("google_update_status", { customer_id: cid, entity: "campaign", id: campaignId, status: "PAUSED" });
  assert.ok(paused.ok, JSON.stringify(paused));
  assert.equal(getState().google.campaigns[campaignId]!.status, "PAUSED");
});

test("Meta tools: create a campaign, ad set and ad, then read insights", async () => {
  const act = ok("account.create", { platform: "meta", name: "Northloop Meta", brandId: "northloop", startingFunds: 2000 }).id as string;
  ok("meta.adAccount.updateSettings", { accountId: act });
  const hash = ok("meta.media.uploadImage", { accountId: act, name: "hero", src: "/brands/test/hero.svg", width: 1080, height: 1080, bytes: 40000 }).hash as string;
  const accounts = await call("meta_get_ad_accounts", {});
  assert.ok(accounts.data.some((a: Obj) => a.id === act));
  const assets = await call("meta_get_account_assets", { account_id: act });
  assert.ok(assets.pages.length >= 1);
  const c = await call("meta_create_campaign", { account_id: act, name: "MCP Traffic", objective: "OUTCOME_TRAFFIC", status: "ACTIVE" });
  assert.ok(c.ok, JSON.stringify(c));
  const s1 = await call("meta_create_ad_set", { campaign_id: c.id, name: "US", optimization_goal: "LINK_CLICKS", daily_budget: "2000", countries: ["US"], status: "ACTIVE" });
  assert.ok(s1.ok, JSON.stringify(s1));
  const ad = await call("meta_create_ad", { adset_id: s1.id, name: "Ad", image_hash: hash, link: "https://northloop.example.com", message: "Warm jackets.", headline: "Shop now", call_to_action: "SHOP_NOW", status: "ACTIVE" });
  assert.ok(ad.ok, JSON.stringify(ad));
  const entities = await call("meta_get_ad_entities", { account_id: act, level: "adset" });
  assert.equal(entities.data[0].daily_budget, "2000");
  advanceTime("3d");
  const ins = await call("meta_get_insights", { object_id: act, level: "campaign", date_preset: "last_3d" });
  assert.ok(ins.ok, JSON.stringify(ins));
  const legacy = await call("meta_create_campaign", { account_id: act, name: "x", objective: "OUTCOME_SALES", special_ad_categories: ["CREDIT"] });
  assert.equal(legacy.ok, false);
  const up = await call("meta_update_entity", { id: s1.id, daily_budget_dollars: 25, status: "PAUSED" });
  assert.ok(up.ok, JSON.stringify(up));
  assert.equal(getState().meta.adSets[s1.id]!.budget!.amount, 25);
  // Graph minor units, like the Marketing API: "3000" = $30.00.
  const up2 = await call("meta_update_entity", { id: s1.id, daily_budget: "3000" });
  assert.ok(up2.ok, JSON.stringify(up2));
  assert.equal(getState().meta.adSets[s1.id]!.budget!.amount, 30);
  await assert.rejects(call("meta_update_entity", { id: s1.id, daily_budget: "3000", daily_budget_dollars: 30 }), /not both/);
});

test("Meta extended tools: batch, custom audience + users, Conversions API offline events", async () => {
  ok("settings.update", { chaosLevel: 0 });
  const brand = getState({}).brands.northloop ? "northloop" : (ok("brand.addFictional", { templateId: "northloop" }), "northloop");
  const acct = ok("account.create", { platform: "meta", name: "MCP Meta", brandId: brand, startingFunds: 1000 }).id as string;
  ok("meta.adAccount.updateSettings", { accountId: acct });
  const s = getState({});
  const businessId = s.meta.accounts[acct]!.businessId;
  const datasetId = ok("meta.dataset.create", { businessId, name: "MCP dataset", websiteUrl: "https://shop.example.com", accountIds: [acct] }).id as string;
  ok("meta.dataset.setupConnection", { datasetId, method: "conversions_api" });

  const b = await call("meta_batch", { batch: [{ method: "GET", relative_url: `${acct}?fields=id,name` }, { method: "GET", relative_url: "me/adaccounts?fields=id" }] });
  assert.ok(b.ok, JSON.stringify(b));
  assert.equal(b.responses[0].code, 200);
  assert.equal(b.responses[0].body.name, "MCP Meta");

  const ca = await call("meta_create_custom_audience", { account_id: acct, name: "MCP buyers", subtype: "CUSTOM" });
  assert.ok(ca.ok, JSON.stringify(ca));
  const hash = "a".repeat(64);
  const up = await call("meta_add_audience_users", { audience_id: ca.id, schema: ["EMAIL_SHA256"], data: [[hash], ["b".repeat(64)]] });
  assert.equal(up.num_received, 2);
  assert.equal(up.num_invalid_entries, 0);

  const now = Math.floor(Date.parse(getState({}).now) / 1000);
  const ev = await call("meta_send_conversion_events", { dataset_id: datasetId, data: [{ event_name: "Purchase", event_time: now - 120, action_source: "physical_store", user_data: { ph: "c".repeat(64) }, custom_data: { value: 25, currency: "USD" } }] });
  assert.ok(ev.ok, JSON.stringify(ev));
  assert.equal(ev.events_received, 1);
  const bad = await call("meta_send_conversion_events", { dataset_id: datasetId, data: [{ event_name: "Purchase", event_time: now - 70 * 86_400, action_source: "physical_store", user_data: { ph: "c".repeat(64) }, custom_data: { value: 25, currency: "USD" } }] });
  assert.equal(bad.ok, false);
  assert.match(bad.error.message, /62 days/);
});
