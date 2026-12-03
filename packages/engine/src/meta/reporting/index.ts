// OWNER: meta delivery team. Reporting queries (insights with levels, breakdowns and attribution
// windows, estimates, account overview, recommendations, experiment results, dataset overview,
// delivery insights, billing forecast). See docs/platforms/meta.md, "Query catalog" 4.2.
import type { QueryDef } from "../../core/types.ts";
import { defineQuery } from "../../core/types.ts";
import { insightsSchema, runInsights } from "./insights.ts";
import {
  accountOverview,
  billingForecast,
  billingForecastSchema,
  dailyResultsSchema,
  datasetOverview,
  datasetOverviewSchema,
  deliveryInsights,
  deliveryInsightsSchema,
  estimateAudience,
  estimateAudienceSchema,
  estimateDailyResults,
  experimentResults,
  experimentResultsSchema,
  learningStatus,
  learningStatusSchema,
  listRecommendations,
  overviewSchema,
  recommendationsSchema,
  timeseries,
  timeseriesSchema,
} from "./queries.ts";
import { getMetaAdAccount } from "../model.ts";

export { runInsights, insightsSchema, type InsightsParams, type InsightsResult, type InsightsRow } from "./insights.ts";
export { visibleMetrics } from "./visible.ts";
export { aggregate } from "./aggregate.ts";
export { Acc, columnValue, rowResults } from "./columns.ts";
export { BREAKDOWN_KEYS } from "./breakdowns.ts";

export const metaQueries: QueryDef[] = [
  defineQuery({
    name: "meta.insights",
    description:
      "Meta Ads Manager / Insights API reporting. Rows per account, campaign, ad set or ad with Ads Manager columns (results, cost per result, reach, frequency, impressions, amount spent, CPM, CTR, purchases, ROAS, ...). Supports date presets or time ranges, time increments (daily/weekly/monthly), delivery breakdowns (age, gender, country, region, placement, platform, device, time of day), Compare attribution settings windows (1d_click, 7d_click, 28d_click, 1d_ev, 1d_view), the account attribution setting, impression vs conversion time, filtering and sorting. Conversions are reported by impression date and keep arriving for days (reporting delay).",
    schema: insightsSchema,
    handler(state, p) {
      getMetaAdAccount(state, p.accountId);
      return runInsights(state, p);
    },
  }),
  defineQuery({
    name: "meta.insights.timeseries",
    description: "Daily values of one or more Ads Manager metrics for charts (View charts, Account overview), with the same filters as meta.insights.",
    schema: timeseriesSchema,
    handler(state, p) {
      getMetaAdAccount(state, p.accountId);
      return timeseries(state, p);
    },
  }),
  defineQuery({
    name: "meta.account.overview",
    description: "Account overview page: performance cards vs the previous period, daily chart, top campaigns, opportunity score, recommendations, learning status counts, issues and account spending limit progress.",
    schema: overviewSchema,
    handler: accountOverview,
  }),
  defineQuery({
    name: "meta.estimate.audience",
    description: "Estimated audience size range and audience definition (specific / defined / broad) for ad set targeting, as shown in the ad set's Audience section.",
    schema: estimateAudienceSchema,
    handler: estimateAudience,
  }),
  defineQuery({
    name: "meta.estimate.dailyResults",
    description: "Estimated daily results for an ad set (saved, or unsaved campaign/ad set values from the creation flow): reach and results ranges for the budget, goal and audience, or why the estimate isn't available.",
    schema: dailyResultsSchema,
    handler: estimateDailyResults,
  }),
  defineQuery({
    name: "meta.recommendations.list",
    description: "Opportunity score and recommendations for an ad account (optionally for one campaign, ad set or ad), with points, estimated impact and one-click apply commands.",
    schema: recommendationsSchema,
    handler: listRecommendations,
  }),
  defineQuery({
    name: "meta.learning.status",
    description: "Learning phase detail for an ad set: optimization events since the last significant edit (of ~50 needed within 7 days), time left, Learning limited reason, last significant edit.",
    schema: learningStatusSchema,
    handler: learningStatus,
  }),
  defineQuery({
    name: "meta.experiment.results",
    description: "A/B test or lift study results: per-version spend, results and key metric, chance each version would win again, winner, and lift with confidence.",
    schema: experimentResultsSchema,
    handler: experimentResults,
  }),
  defineQuery({
    name: "meta.dataset.overview",
    description: "Events Manager dataset overview: daily events chart, per-event table (browser / server / deduplicated, from ads, value), event match quality, diagnostics and test events.",
    schema: datasetOverviewSchema,
    handler: datasetOverview,
  }),
  defineQuery({
    name: "meta.deliveryInsights",
    description: "Delivery insights for an ad set: audience saturation (7-day frequency trend, share of audience reached), auction competition (CPM vs benchmark, market events), auction overlap with your other ad sets, and creative fatigue per ad.",
    schema: deliveryInsightsSchema,
    handler: deliveryInsights,
  }),
  defineQuery({
    name: "meta.billing.forecast",
    description: "Billing forecast: average daily spend, days of paper money left, amount to the next billing threshold, next bill date and projected bill, spending limit runway.",
    schema: billingForecastSchema,
    handler: billingForecast,
  }),
];
