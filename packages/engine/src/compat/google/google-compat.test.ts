import { test } from "node:test";
import assert from "node:assert/strict";
import type { SimState } from "../../core/types.ts";
import { compatWorld } from "../testkit.ts";
import { googleAdsRequest } from "./api.ts";
import { runGaql } from "./search.ts";
import type { GaqlError } from "./gaql.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON shapes from compat responses
type Obj = Record<string, any>;
const w = compatWorld();
const C = w.googleId.replace(/-/g, "");

function call(state: SimState, method: string, path: string, body: unknown = {}) {
  return googleAdsRequest(state, { method, version: "v26", path: path.split("/"), body });
}
const search = (state: SimState, query: string, extra: Obj = {}) => call(state, "POST", `customers/${C}/googleAds:search`, { query, ...extra });
const failure = (r: { body: unknown }) => (r.body as Obj).error.details[0].errors[0];

test("listAccessibleCustomers returns resource names of simulated Google Ads accounts", () => {
  const r = call(w.state, "GET", "customers:listAccessibleCustomers");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { resourceNames: [`customers/${C}`] });
  assert.ok(r.headers["request-id"]);
});

test("search returns REST-shaped rows: camelCase, resource names, int64 as strings, micros", () => {
  const r = search(w.state, "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign_budget.amount_micros, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.ctr, metrics.average_cpc FROM campaign WHERE segments.date DURING LAST_7_DAYS");
  assert.equal(r.status, 200);
  const b = r.body as Obj;
  assert.equal(b.fieldMask, "campaign.id,campaign.name,campaign.status,campaign.advertisingChannelType,campaign.biddingStrategyType,campaignBudget.amountMicros,metrics.impressions,metrics.clicks,metrics.costMicros,metrics.ctr,metrics.averageCpc");
  const row = b.results[0];
  assert.equal(row.campaign.resourceName, `customers/${C}/campaigns/${w.google.campaignId}`);
  assert.equal(row.campaign.id, w.google.campaignId);
  assert.equal(row.campaign.advertisingChannelType, "SEARCH");
  assert.equal(row.campaign.biddingStrategyType, "TARGET_SPEND", "Maximize clicks is TARGET_SPEND in the API");
  assert.equal(row.campaignBudget.amountMicros, "60000000");
  assert.equal(typeof row.metrics.impressions, "string");
  assert.equal(typeof row.metrics.costMicros, "string");
  assert.equal(typeof row.metrics.ctr, "number");
  assert.ok(Number(row.metrics.clicks) > 0);
  const ctr = Number(row.metrics.clicks) / Number(row.metrics.impressions);
  assert.ok(Math.abs(row.metrics.ctr - ctr) < 1e-9);
  assert.ok(Math.abs(row.metrics.averageCpc - Number(row.metrics.costMicros) / Number(row.metrics.clicks)) < 1);
  assert.equal(b.nextPageToken, undefined);
});

test("metrics match the engine's google.report numbers", () => {
  const r = runGaql(w.state, w.googleId, "SELECT customer.id, metrics.clicks, metrics.cost_micros FROM customer WHERE segments.date BETWEEN '2026-12-01' AND '2026-12-05'");
  let clicks = 0;
  for (const d of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]) {
    const day = runGaql(w.state, w.googleId, `SELECT segments.date, metrics.clicks FROM customer WHERE segments.date = '${d}'`);
    clicks += Number((day.results[0] as Obj | undefined)?.metrics?.clicks ?? 0);
  }
  assert.equal(Number((r.results[0] as Obj).metrics.clicks), clicks);
});

test("segments: date x device rows, ordering, LIMIT and summary row", () => {
  const r = runGaql(w.state, w.googleId, "SELECT segments.date, segments.device, metrics.clicks FROM campaign WHERE segments.date DURING LAST_7_DAYS ORDER BY metrics.clicks DESC LIMIT 4", { summaryRowSetting: "SUMMARY_ROW_WITH_RESULTS" });
  assert.equal(r.results.length, 4);
  const clicks = r.results.map((x) => Number((x as Obj).metrics.clicks));
  assert.deepEqual([...clicks].sort((a, b) => b - a), clicks);
  for (const x of r.results as Obj[]) assert.ok(["MOBILE", "DESKTOP", "TABLET", "CONNECTED_TV"].includes(x.segments.device));
  assert.ok(Number((r.summaryRow as Obj).metrics.clicks) >= clicks.reduce((a, b) => a + b, 0));
  assert.ok(r.totalResultsCount > 4);
});

test("keyword_view joins ad_group_criterion fields with metrics; WHERE on enums and metrics", () => {
  const r = runGaql(w.state, w.googleId, "SELECT ad_group.name, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.quality_info.quality_score, metrics.clicks FROM keyword_view WHERE segments.date DURING LAST_30_DAYS AND ad_group_criterion.keyword.match_type IN (EXACT, PHRASE) AND metrics.clicks > 0");
  assert.ok(r.results.length >= 1);
  for (const x of r.results as Obj[]) {
    assert.ok(["EXACT", "PHRASE"].includes(x.adGroupCriterion.keyword.matchType));
    assert.match(x.adGroupCriterion.resourceName, new RegExp(`^customers/${C}/adGroupCriteria/\\d+~\\d+$`));
    assert.equal(x.adGroup.name, "Rain jackets");
  }
});

test("attribute-only queries list entities, including LIKE filters and repeated message fields", () => {
  const ads = runGaql(w.state, w.googleId, "SELECT ad_group_ad.ad.id, ad_group_ad.ad.type, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.status FROM ad_group_ad");
  const ad = (ads.results[0] as Obj).adGroupAd;
  assert.equal(ad.ad.type, "RESPONSIVE_SEARCH_AD");
  assert.equal(ad.ad.responsiveSearchAd.headlines[0].text, "Recycled Rain Jackets");
  const kws = runGaql(w.state, w.googleId, "SELECT ad_group_criterion.keyword.text FROM ad_group_criterion WHERE ad_group_criterion.keyword.text LIKE '%rain%'");
  assert.deepEqual((kws.results as Obj[]).map((x) => x.adGroupCriterion.keyword.text).sort(), ["rain jacket", "womens rain jacket"]);
  const none = runGaql(w.state, w.googleId, "SELECT campaign.id FROM campaign WHERE campaign.status = 'REMOVED'");
  assert.equal(none.results.length, 0);
});

test("search_term_view reports search terms with status and match type", () => {
  const r = runGaql(w.state, w.googleId, "SELECT search_term_view.search_term, search_term_view.status, segments.search_term_match_type, segments.keyword.info.text, metrics.clicks FROM search_term_view WHERE segments.date DURING LAST_7_DAYS ORDER BY metrics.clicks DESC");
  assert.ok(r.results.length > 0);
  const top = r.results[0] as Obj;
  assert.ok(top.searchTermView.searchTerm);
  assert.ok(["ADDED", "EXCLUDED", "ADDED_EXCLUDED", "NONE"].includes(top.searchTermView.status));
  assert.match(top.searchTermView.resourceName, new RegExp(`^customers/${C}/searchTermViews/\\d+~\\d+~[A-Za-z0-9_-]+$`));
});

test("validation errors match the API's QueryError reasons", () => {
  const err = (q: string) => {
    try {
      runGaql(w.state, w.googleId, q);
    } catch (e) {
      return (e as GaqlError).code;
    }
    return "NO_ERROR";
  };
  assert.equal(err("SELECT campaign.nam FROM campaign"), "UNRECOGNIZED_FIELD");
  assert.equal(err("SELECT campaign.id FROM campaigns"), "BAD_RESOURCE_TYPE_IN_FROM_CLAUSE");
  assert.equal(err("SELECT ad_group_asset.resource_name FROM ad_group_asset"), "PROHIBITED_RESOURCE_TYPE_IN_FROM_CLAUSE");
  assert.equal(err("SELECT campaign.id FROM change_status"), "PROHIBITED_RESOURCE_TYPE_IN_FROM_CLAUSE");
  assert.equal(err("SELECT ad_group_ad.ad.id FROM geographic_view"), "PROHIBITED_RESOURCE_TYPE_IN_SELECT_CLAUSE");
  assert.equal(err("SELECT conversion_action.name, metrics.clicks FROM conversion_action"), "PROHIBITED_METRIC_IN_SELECT_OR_WHERE_CLAUSE");
  assert.equal(err("SELECT ad_group.name FROM campaign"), "PROHIBITED_RESOURCE_TYPE_IN_SELECT_CLAUSE");
  assert.equal(err("SELECT segments.date, metrics.clicks FROM campaign"), "EXPECTED_FILTERS_ON_DATE_RANGE");
  assert.equal(err("SELECT ad_group_criterion.criterion_id, metrics.clicks FROM ad_group_criterion"), "PROHIBITED_METRIC_IN_SELECT_OR_WHERE_CLAUSE");
  assert.equal(err("SELECT campaign.id FROM campaign WHERE segments.device = 'MOBILE'"), "EXPECTED_REFERENCED_FIELD_IN_SELECT_CLAUSE");
  assert.equal(err("SELECT campaign.id FROM campaign WHERE campaign.status = 'ON'"), "BAD_ENUM_CONSTANT");
  assert.equal(err("SELECT campaign.id FROM campaign WHERE campaign.name = Jackets"), "INVALID_STRING_VALUE");
  assert.equal(err("SELECT segments.conversion_action, metrics.clicks FROM campaign"), "PROHIBITED_SEGMENT_WITH_METRIC_IN_SELECT_OR_WHERE_CLAUSE");
  assert.equal(err("SELECT campaign.id FROM campaign ORDER BY campaign.labels"), "PROHIBITED_FIELD_IN_ORDER_BY_CLAUSE");
  assert.equal(err("SELECT segments.date FROM campaign WHERE segments.date DURING LAST_7_DAYS"), "EXPECTED_DIMENSION_FIELD_IN_SELECT_CLAUSE");
  assert.equal(err("SELECT campaign.id FROM campaign WHERE campaign.name DURING LAST_7_DAYS"), "OPERATOR_FIELD_MISMATCH");
});

test("REST errors: GoogleAdsFailure envelope, permission denied, page size, page tokens, versions", () => {
  const bad = search(w.state, "SELECT campaign.nam FROM campaign");
  assert.equal(bad.status, 400);
  const env = (bad.body as Obj).error;
  assert.equal(env.status, "INVALID_ARGUMENT");
  assert.equal(env.details[0]["@type"], "type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure");
  assert.deepEqual(failure(bad).errorCode, { queryError: "UNRECOGNIZED_FIELD" });
  assert.equal(call(w.state, "POST", "customers/9999999999/googleAds:search", { query: "SELECT campaign.id FROM campaign" }).status, 403);
  assert.deepEqual(failure(search(w.state, "SELECT campaign.id FROM campaign", { pageSize: 100 })).errorCode, { requestError: "PAGE_SIZE_NOT_SUPPORTED" });
  assert.deepEqual(failure(search(w.state, "SELECT campaign.id FROM campaign", { pageToken: "nope" })).errorCode, { requestError: "INVALID_PAGE_TOKEN" });
  assert.equal(googleAdsRequest(w.state, { method: "GET", version: "v19", path: ["customers:listAccessibleCustomers"], body: {} }).status, 501);
  const total = search(w.state, "SELECT campaign.id FROM campaign", { returnTotalResultsCount: true });
  assert.equal((total.body as Obj).totalResultsCount, "1");
});

test("searchStream returns an array of batches with fieldMask and requestId", () => {
  const r = call(w.state, "POST", `customers/${C}/googleAds:searchStream`, { query: "SELECT segments.date, metrics.clicks FROM customer WHERE segments.date DURING LAST_7_DAYS", summaryRowSetting: "SUMMARY_ROW_WITH_RESULTS" });
  assert.equal(r.status, 200);
  const batches = r.body as Obj[];
  assert.ok(Array.isArray(batches) && batches.length === 1);
  assert.equal(batches[0]!.fieldMask, "segments.date,metrics.clicks");
  assert.ok(batches[0]!.requestId);
  assert.equal(batches[0]!.results.length, 7);
  assert.ok(batches[0]!.summaryRow.metrics.clicks);
});

test("googleAds:mutate builds a whole campaign with temporary ids, atomically", () => {
  const ops = [
    { campaignBudgetOperation: { create: { resourceName: `customers/${C}/campaignBudgets/-1`, name: "API budget", amountMicros: "25000000", deliveryMethod: "STANDARD", explicitlyShared: false } } },
    { campaignOperation: { create: { resourceName: `customers/${C}/campaigns/-2`, name: "API Search", advertisingChannelType: "SEARCH", status: "PAUSED", campaignBudget: `customers/${C}/campaignBudgets/-1`, manualCpc: {}, networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false } } } },
    { adGroupOperation: { create: { resourceName: `customers/${C}/adGroups/-3`, name: "AG 1", campaign: `customers/${C}/campaigns/-2`, cpcBidMicros: "1500000" } } },
    { adGroupCriterionOperation: { create: { adGroup: `customers/${C}/adGroups/-3`, keyword: { text: "rain jacket sale", matchType: "PHRASE" } } } },
    {
      adGroupAdOperation: {
        create: {
          adGroup: `customers/${C}/adGroups/-3`,
          ad: { finalUrls: ["https://northloopwear.com"], responsiveSearchAd: { headlines: [{ text: "Rain Jackets On Sale" }, { text: "Shop Northloop Today" }, { text: "Free Returns" }], descriptions: [{ text: "Recycled rain jackets built to last." }, { text: "Shop rain shells and puffers today." }] } },
        },
      },
    },
  ];
  const r = call(w.state, "POST", `customers/${C}/googleAds:mutate`, { mutateOperations: ops });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const res = (r.body as Obj).mutateOperationResponses;
  assert.equal(res.length, 5);
  assert.match(res[1].campaignResult.resourceName, new RegExp(`^customers/${C}/campaigns/\\d+$`));
  const s = r.state!;
  const campId = res[1].campaignResult.resourceName.split("/").pop();
  const camp = s.google.campaigns[campId]!;
  assert.equal(camp.status, "PAUSED");
  assert.equal(camp.bidding.type, "MANUAL_CPC");
  assert.equal(s.google.budgets[camp.budgetId]!.amount, 25);
  assert.equal(s.google.budgets[camp.budgetId]!.explicitlyShared, false, "a non-shared temp budget folds into the campaign's own budget");
  assert.equal(res[0].campaignBudgetResult.resourceName, `customers/${C}/campaignBudgets/${camp.budgetId}`);
  assert.equal(s.log.at(-1)!.actor, "api");
  // Atomic: a failing op rolls back everything.
  const broken = call(w.state, "POST", `customers/${C}/googleAds:mutate`, { mutateOperations: [ops[0], { ...ops[1], campaignOperation: { create: { ...ops[1]!.campaignOperation!.create, manualCpc: undefined } } }] });
  assert.equal(broken.status, 400);
  assert.equal(broken.state, undefined);
  assert.deepEqual(failure(broken).errorCode, { fieldError: "REQUIRED" });
  assert.deepEqual(failure(broken).location.fieldPathElements[0], { fieldName: "mutate_operations", index: 1 });
});

test("service mutates: micros validation, update masks, partial failure, validateOnly, MUTABLE_RESOURCE", () => {
  const tiny = call(w.state, "POST", `customers/${C}/campaignBudgets:mutate`, { operations: [{ create: { name: "Tiny", amountMicros: "1234567" } }] });
  assert.deepEqual(failure(tiny).errorCode, { campaignBudgetError: "NON_MULTIPLE_OF_MINIMUM_CURRENCY_UNIT" });
  const noMask = call(w.state, "POST", `customers/${C}/campaigns:mutate`, { operations: [{ update: { resourceName: `customers/${C}/campaigns/${w.google.campaignId}`, status: "PAUSED" } }] });
  assert.deepEqual(failure(noMask).errorCode, { fieldMaskError: "FIELD_MASK_MISSING" });
  const pause = call(w.state, "POST", `customers/${C}/campaigns:mutate`, { operations: [{ update: { resourceName: `customers/${C}/campaigns/${w.google.campaignId}`, status: "PAUSED" }, updateMask: "status" }], responseContentType: "MUTABLE_RESOURCE" });
  assert.equal(pause.status, 200);
  assert.equal((pause.body as Obj).results[0].campaign.status, "PAUSED");
  assert.equal(pause.state!.google.campaigns[w.google.campaignId]!.status, "PAUSED");
  const dry = call(w.state, "POST", `customers/${C}/campaigns:mutate`, { validateOnly: true, operations: [{ update: { resourceName: `customers/${C}/campaigns/${w.google.campaignId}`, status: "PAUSED" }, update_mask: "status" }] });
  assert.equal(dry.status, 200);
  assert.equal(dry.state, undefined, "validateOnly never saves");
  const partial = call(w.state, "POST", `customers/${C}/adGroupCriteria:mutate`, {
    partialFailure: true,
    operations: [
      { create: { adGroup: `customers/${C}/adGroups/${w.google.adGroupId}`, keyword: { text: "rain jacket", matchType: "EXACT" } } },
      { create: { adGroup: `customers/${C}/adGroups/${w.google.adGroupId}`, keyword: { text: "waterproof jacket", matchType: "BROAD" } } },
    ],
  });
  assert.equal(partial.status, 200);
  const pb = partial.body as Obj;
  assert.deepEqual(pb.results[0], {});
  assert.match(pb.results[1].resourceName, /adGroupCriteria\/\d+~\d+$/);
  assert.equal(pb.partialFailureError.code, 3);
  assert.deepEqual(pb.partialFailureError.details[0].errors[0].location.fieldPathElements[0], { fieldName: "operations", index: 0 });
  const removed = call(w.state, "POST", `customers/${C}/campaigns:mutate`, { operations: [{ update: { resourceName: `customers/${C}/campaigns/${w.google.campaignId}`, status: "REMOVED" }, updateMask: "status" }] });
  assert.equal(removed.status, 400);
  const other = call(w.state, "POST", `customers/${C}/campaigns:mutate`, { operations: [{ remove: "customers/1111111111/campaigns/1" }] });
  assert.equal(other.status, 403);
});

test("budget and bidding updates map to engine commands", () => {
  const r = call(w.state, "POST", `customers/${C}/campaignBudgets:mutate`, { operations: [{ update: { resourceName: `customers/${C}/campaignBudgets/${w.google.budgetId}`, amountMicros: "80000000" }, updateMask: "amount_micros" }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.state!.google.budgets[w.google.budgetId]!.amount, 80);
  const b = call(w.state, "POST", `customers/${C}/campaigns:mutate`, { operations: [{ update: { resourceName: `customers/${C}/campaigns/${w.google.campaignId}`, maximizeConversions: { targetCpaMicros: "20000000" } }, updateMask: "maximize_conversions.target_cpa_micros" }] });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.equal(b.state!.google.campaigns[w.google.campaignId]!.bidding.type, "MAXIMIZE_CONVERSIONS");
  assert.equal(b.state!.google.campaigns[w.google.campaignId]!.bidding.targetCpa, 20);
});

test("campaignBudgets:mutate with explicitly_shared=false creates a standalone budget that a campaign then uses", () => {
  const made = call(w.state, "POST", `customers/${C}/campaignBudgets:mutate`, { operations: [{ create: { name: "Standalone API budget", amountMicros: "30000000", explicitlyShared: false } }] });
  assert.equal(made.status, 200);
  const rnBudget = (made.body as Obj).results[0].resourceName as string;
  const budgetId = rnBudget.split("/").pop()!;
  assert.equal(made.state!.google.budgets[budgetId]!.explicitlyShared, false);
  const camp = call(made.state!, "POST", `customers/${C}/campaigns:mutate`, { operations: [{ create: { name: "Uses standalone", advertisingChannelType: "SEARCH", status: "PAUSED", campaignBudget: rnBudget, manualCpc: {}, networkSettings: { targetGoogleSearch: true } } }] });
  assert.equal(camp.status, 200, JSON.stringify(camp.body));
  const id = ((camp.body as Obj).results[0].resourceName as string).split("/").pop()!;
  assert.equal(camp.state!.google.campaigns[id]!.budgetId, budgetId);
});

test("GAQL: keyword x device, ad x device and ad group x hour (split by the parent's shares, totals exact)", () => {
  const sum = (rows: Obj[], k: string) => rows.reduce((a, r) => a + Number(r.metrics[k] ?? 0), 0);
  const kwTotal = runGaql(w.state, w.googleId, "SELECT ad_group_criterion.criterion_id, metrics.impressions FROM keyword_view WHERE segments.date DURING LAST_30_DAYS", {}).results as Obj[];
  const kwDev = runGaql(w.state, w.googleId, "SELECT ad_group_criterion.criterion_id, segments.device, metrics.impressions FROM keyword_view WHERE segments.date DURING LAST_30_DAYS", {}).results as Obj[];
  assert.ok(kwDev.length > kwTotal.length, "one row per keyword and device");
  assert.ok(kwDev.every((r) => ["MOBILE", "DESKTOP", "TABLET", "CONNECTED_TV"].includes(r.segments.device)));
  assert.ok(Math.abs(sum(kwDev, "impressions") - sum(kwTotal, "impressions")) <= kwDev.length, "keyword totals are kept");
  const adDev = runGaql(w.state, w.googleId, "SELECT ad_group_ad.ad.id, segments.device, metrics.clicks FROM ad_group_ad WHERE segments.date DURING LAST_30_DAYS", {}).results as Obj[];
  assert.ok(adDev.length > 0);
  const agHour = runGaql(w.state, w.googleId, "SELECT ad_group.id, segments.hour, metrics.clicks FROM ad_group WHERE segments.date DURING LAST_30_DAYS", {}).results as Obj[];
  assert.ok(agHour.length >= 12 && agHour.every((r) => Number.isInteger(r.segments.hour) && r.segments.hour >= 0 && r.segments.hour <= 23));
});
