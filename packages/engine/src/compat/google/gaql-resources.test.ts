// OWNER: api-compat. GAQL resources beyond the core nine (bidding_strategy, asset, conversion_action,
// campaign_criterion, label, geographic_view, user_location_view, landing_page_view) and queries that
// combine several non-date segments.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";
import { compatWorld } from "../testkit.ts";
import { runGaql } from "./search.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON shapes from compat responses
type Obj = Record<string, any>;
const w = compatWorld();

function build(): { state: SimState; strategyId: string; labelId: string; assetId: string } {
  let s = w.state;
  const ok = <T = Obj>(type: string, payload: unknown): T => {
    const r = apply<T>(s, { type, payload, actor: "api" });
    if (!r.ok) throw new Error(`${type}: ${JSON.stringify(r.error)}`);
    s = r.state;
    return r.data as T;
  };
  const strategyId = ok<{ id: string }>("google.bidStrategy.create", { customerId: w.googleId, name: "Portfolio clicks", settings: { type: "MAXIMIZE_CLICKS", maxCpcBidLimit: 3 } }).id;
  ok("google.campaign.setBidding", { campaignId: w.google.campaignId, bidding: { type: "MAXIMIZE_CLICKS", portfolioId: strategyId } });
  const labelId = ok<{ id: string }>("google.label.create", { customerId: w.googleId, name: "Q4 push", backgroundColor: "#3B49B8" }).id;
  const assetId = ok<{ id: string }>("google.asset.create", { customerId: w.googleId, data: { type: "CALLOUT", calloutText: "Free returns" } }).id;
  ok("google.campaign.setTargeting", { campaignId: w.google.campaignId, locations: [{ geoTargetConstantId: 21137 }, { geoTargetConstantId: 21176 }] });
  s = advance(s, 48);
  return { state: s, strategyId, labelId, assetId };
}
const world = build();
const q = (query: string) => runGaql(world.state, w.googleId, query).results as Obj[];

test("bidding_strategy: portfolio attributes and metrics summed over the campaigns using it", () => {
  const attrs = q("SELECT bidding_strategy.id, bidding_strategy.name, bidding_strategy.type, bidding_strategy.status, bidding_strategy.campaign_count, bidding_strategy.target_spend.cpc_bid_ceiling_micros FROM bidding_strategy");
  assert.equal(attrs.length, 1);
  const b = attrs[0]!.biddingStrategy;
  assert.equal(b.id, world.strategyId);
  assert.equal(b.type, "TARGET_SPEND");
  assert.equal(b.campaignCount, "1");
  assert.equal(b.targetSpend.cpcBidCeilingMicros, "3000000");
  assert.match(b.resourceName, /\/biddingStrategies\/\d+$/);
  const m = q("SELECT bidding_strategy.id, metrics.clicks FROM bidding_strategy WHERE segments.date DURING YESTERDAY");
  const c = q("SELECT campaign.id, metrics.clicks FROM campaign WHERE segments.date DURING YESTERDAY");
  assert.equal(m[0]?.metrics.clicks, c[0]?.metrics.clicks);
});

test("asset, label, conversion_action and campaign_criterion read straight from the account", () => {
  const assets = q("SELECT asset.id, asset.type, asset.callout_asset.callout_text FROM asset WHERE asset.type = 'CALLOUT'");
  const a = assets.find((x) => x.asset.id === world.assetId);
  assert.equal(a?.asset.calloutAsset.calloutText, "Free returns");
  const labels = q("SELECT label.name, label.text_label.background_color FROM label");
  assert.deepEqual(labels.map((x) => x.label.textLabel.backgroundColor), ["#3B49B8"]);
  const ca = q("SELECT conversion_action.name, conversion_action.category, conversion_action.type, conversion_action.primary_for_goal, conversion_action.attribution_model_settings.attribution_model FROM conversion_action WHERE conversion_action.name = 'Purchase'");
  assert.equal(ca[0]?.conversionAction.category, "PURCHASE");
  assert.equal(ca[0]?.conversionAction.type, "WEBPAGE");
  const crit = q("SELECT campaign_criterion.type, campaign_criterion.location.geo_target_constant, campaign.id FROM campaign_criterion WHERE campaign_criterion.type = 'LOCATION'");
  assert.deepEqual(crit.map((x) => x.campaignCriterion.location.geoTargetConstant).sort(), ["geoTargetConstants/21137", "geoTargetConstants/21176"]);
});

test("conversion_action metrics come from the conversion action segment and match the account total", () => {
  const per = q("SELECT conversion_action.id, metrics.all_conversions FROM conversion_action");
  const acct = runGaql(world.state, w.googleId, "SELECT segments.conversion_action, metrics.all_conversions FROM customer").results as Obj[];
  const sum = (rows: Obj[]) => rows.reduce((t, r) => t + Number(r.metrics?.allConversions ?? 0), 0);
  assert.ok(Math.abs(sum(per) - sum(acct)) < 0.05);
});

test("geographic_view and user_location_view split campaign traffic over targeted locations", () => {
  const camp = q("SELECT campaign.id, metrics.impressions, metrics.clicks FROM campaign WHERE segments.date DURING LAST_7_DAYS");
  const geo = q("SELECT geographic_view.country_criterion_id, geographic_view.location_type, segments.geo_target_region, campaign.id, metrics.impressions, metrics.clicks FROM geographic_view WHERE segments.date DURING LAST_7_DAYS");
  assert.ok(geo.length >= 2);
  assert.ok(geo.every((r) => r.geographicView.countryCriterionId === "2840"));
  assert.ok(geo.some((r) => r.segments.geoTargetRegion === "geoTargetConstants/21137"));
  assert.ok(new Set(geo.map((r) => r.geographicView.locationType)).has("LOCATION_OF_PRESENCE"));
  const clicks = geo.reduce((t, r) => t + Number(r.metrics.clicks), 0);
  assert.ok(Math.abs(clicks - Number(camp[0]!.metrics.clicks)) <= geo.length, "location rows add up to the campaign (up to rounding)");
  const ulv = q("SELECT user_location_view.country_criterion_id, user_location_view.targeting_location, metrics.clicks FROM user_location_view WHERE segments.date DURING LAST_7_DAYS");
  assert.equal(ulv.length, 1, "one row per country without other segments");
  assert.ok(ulv.every((r) => r.userLocationView.targetingLocation === true));
  const daily = q("SELECT segments.date, geographic_view.location_type, metrics.clicks FROM geographic_view WHERE segments.date DURING LAST_7_DAYS");
  assert.ok(new Set(daily.map((r) => r.segments.date)).size > 1, "date segments work on location views");
});

test("landing_page_view lists final URLs with traffic", () => {
  const rows = q("SELECT landing_page_view.unexpanded_final_url, metrics.clicks FROM landing_page_view WHERE segments.date DURING LAST_7_DAYS");
  assert.ok(rows.length >= 1);
  assert.ok(rows.every((r) => /^https?:\/\//.test(r.landingPageView.unexpandedFinalUrl)));
});

test("several non-date segments in one query: device x network keeps each segment's totals", () => {
  const both = q("SELECT campaign.id, segments.device, segments.ad_network_type, metrics.clicks, metrics.impressions FROM campaign WHERE segments.date DURING LAST_7_DAYS");
  const dev = q("SELECT campaign.id, segments.device, metrics.clicks FROM campaign WHERE segments.date DURING LAST_7_DAYS");
  const net = q("SELECT campaign.id, segments.ad_network_type, metrics.clicks FROM campaign WHERE segments.date DURING LAST_7_DAYS");
  assert.ok(both.length > dev.length, "cross rows exist");
  assert.ok(both.every((r) => r.segments.device && r.segments.adNetworkType));
  for (const d of dev) {
    const s = both.filter((r) => r.segments.device === d.segments.device).reduce((t, r) => t + Number(r.metrics.clicks), 0);
    assert.ok(Math.abs(s - Number(d.metrics.clicks)) <= net.length, `device ${d.segments.device} total preserved`);
  }
  const withDay = q("SELECT segments.date, segments.device, segments.hour, metrics.clicks FROM customer WHERE segments.date DURING YESTERDAY");
  assert.ok(withDay.every((r) => r.segments.date && r.segments.device && typeof r.segments.hour === "number"));
});

test("geographic_view rules match Google: one row per country, campaign and ad_group segment, device / network / conversion segments, no hour", () => {
  const err = (query: string) => {
    try {
      runGaql(world.state, w.googleId, query);
      return "NO_ERROR";
    } catch (e) {
      return (e as { code: string }).code;
    }
  };
  const range = "WHERE segments.date DURING LAST_7_DAYS";
  const camp = q(`SELECT campaign.id, metrics.clicks, metrics.impressions FROM campaign ${range}`);
  const total = (rows: Obj[], k = "clicks") => rows.reduce((t, r) => t + Number(r.metrics?.[k] ?? 0), 0);
  // Without segments: aggregated per country and location type, even though two states are targeted.
  const countryRows = q(`SELECT geographic_view.resource_name, geographic_view.country_criterion_id, geographic_view.location_type, metrics.clicks FROM geographic_view ${range}`);
  const keys = countryRows.map((r) => `${r.geographicView.countryCriterionId}|${r.geographicView.locationType}`);
  assert.equal(new Set(keys).size, keys.length, "no duplicate country rows");
  assert.ok(countryRows.every((r) => r.geographicView.resourceName.endsWith(`/geographicViews/2840~${r.geographicView.locationType}`)));
  // geo_target_* segments split the country into locations; totals stay the same.
  const states = q(`SELECT geographic_view.country_criterion_id, segments.geo_target_state, metrics.clicks FROM geographic_view ${range}`);
  assert.ok(states.length > countryRows.length);
  assert.ok(Math.abs(total(states) - total(countryRows)) < 0.5);
  // ad_group is a segmenting resource (selectable), and so is campaign.
  const byGroup = q(`SELECT ad_group.id, campaign.id, geographic_view.country_criterion_id, metrics.clicks FROM geographic_view ${range}`);
  assert.ok(byGroup.length >= 1 && byGroup.every((r) => r.adGroup?.id && r.campaign?.id));
  assert.ok(Math.abs(total(byGroup) - total(camp)) < 0.5, `ad group rows add up (${total(byGroup)} vs ${total(camp)})`);
  // Device and network segments are allowed and keep the totals.
  const dev = q(`SELECT geographic_view.country_criterion_id, segments.device, metrics.impressions FROM geographic_view ${range}`);
  assert.ok(new Set(dev.map((r) => r.segments.device)).size >= 2);
  assert.ok(Math.abs(total(dev, "impressions") - total(camp, "impressions")) < 1);
  assert.equal(err(`SELECT geographic_view.country_criterion_id, segments.ad_network_type, metrics.clicks FROM geographic_view ${range}`), "NO_ERROR");
  assert.equal(err(`SELECT geographic_view.country_criterion_id, segments.conversion_action, metrics.conversions FROM geographic_view ${range}`), "NO_ERROR");
  // Not selectable on the location views.
  assert.equal(err(`SELECT geographic_view.country_criterion_id, segments.hour, metrics.clicks FROM geographic_view ${range}`), "PROHIBITED_SEGMENT_IN_SELECT_OR_WHERE_CLAUSE");
  assert.equal(err(`SELECT ad_group_ad.ad.id FROM geographic_view`), "PROHIBITED_RESOURCE_TYPE_IN_SELECT_CLAUSE");
  assert.equal(err(`SELECT campaign_budget.amount_micros, geographic_view.country_criterion_id FROM geographic_view`), "PROHIBITED_RESOURCE_TYPE_IN_SELECT_CLAUSE");
});

test("change_event lists Change history with the real API's date-range and LIMIT rules", () => {
  const err = (query: string) => {
    try {
      runGaql(world.state, w.googleId, query);
      return "NO_ERROR";
    } catch (e) {
      return `${(e as { kind: string }).kind}.${(e as { code: string }).code}`;
    }
  };
  const sel = "SELECT change_event.resource_name, change_event.change_date_time, change_event.change_resource_type, change_event.change_resource_name, change_event.client_type, change_event.user_email, change_event.resource_change_operation, change_event.changed_fields, campaign.id FROM change_event";
  const rows = q(`${sel} WHERE change_event.change_date_time DURING LAST_14_DAYS ORDER BY change_event.change_date_time DESC LIMIT 50`);
  assert.ok(rows.length > 0, "the label, bidding and targeting changes show up");
  assert.ok(rows.every((r) => /^customers\/\d+\/changeEvents\/\d+~\d+~0$/.test(r.changeEvent.resourceName)));
  assert.ok(rows.every((r) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/.test(r.changeEvent.changeDateTime)));
  assert.ok(rows.some((r) => r.changeEvent.changeResourceType === "CAMPAIGN" && r.changeEvent.clientType === "GOOGLE_ADS_API" && r.campaign?.id));
  const stamps = rows.map((r) => r.changeEvent.changeDateTime);
  assert.deepEqual(stamps, [...stamps].sort().reverse(), "ORDER BY change_date_time DESC");
  const today = world.state.now.slice(0, 10);
  const back = (n: number) => new Date(Date.parse(today) - n * 86_400_000).toISOString().slice(0, 10);
  assert.ok(q(`${sel} WHERE change_event.change_date_time >= '${back(10)}' AND change_event.change_date_time <= '${today} 23:59:59' LIMIT 5`).length <= 5);
  assert.equal(err(`${sel} LIMIT 10`), "changeEventError.CHANGE_DATE_RANGE_INFINITE");
  assert.equal(err(`${sel} WHERE change_event.change_date_time >= '${back(10)}' LIMIT 10`), "changeEventError.CHANGE_DATE_RANGE_INFINITE");
  assert.equal(err(`${sel} WHERE change_event.change_date_time DURING LAST_14_DAYS`), "changeEventError.LIMIT_NOT_SPECIFIED");
  assert.equal(err(`${sel} WHERE change_event.change_date_time DURING LAST_14_DAYS LIMIT 10001`), "changeEventError.INVALID_LIMIT_CLAUSE");
  assert.equal(err(`${sel} WHERE change_event.change_date_time >= '${back(45)}' AND change_event.change_date_time <= '${today}' LIMIT 10`), "changeEventError.START_DATE_TOO_OLD");
  assert.equal(err(`${sel} WHERE change_event.change_date_time >= '${today}' AND change_event.change_date_time <= '${back(5)}' LIMIT 10`), "changeEventError.CHANGE_DATE_RANGE_NEGATIVE");
  assert.equal(err("SELECT change_event.user_email, metrics.clicks FROM change_event WHERE change_event.change_date_time DURING LAST_7_DAYS LIMIT 5"), "queryError.PROHIBITED_METRIC_IN_SELECT_OR_WHERE_CLAUSE");
});

test("segments.month_of_year works like the other date-derived segments", () => {
  const rows = q("SELECT campaign.id, segments.month_of_year, metrics.clicks FROM campaign WHERE segments.date DURING LAST_7_DAYS");
  assert.ok(rows.length >= 1);
  const months = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
  assert.ok(rows.every((r) => months.includes(r.segments.monthOfYear)));
  assert.ok(rows.some((r) => r.segments.monthOfYear === months[Number(world.state.now.slice(5, 7)) - 1] || r.segments.monthOfYear === months[(Number(world.state.now.slice(5, 7)) + 10) % 12]));
});
