// OWNER: google-delivery. Reporting queries over StatRows: performance reports by level and segment, search terms,
// auction insights, channel performance, landing pages, Keyword Planner ideas & forecasts, recommendations,
// optimization score, experiment results, budget pacing and Ad Preview and Diagnosis.
// See docs/platforms/google.md "Query catalog" (delivery-owned rows) and ../delivery/README.md.
import { defineQuery, type QueryDef } from "../../core/types.ts";
import { adPreviewSchema, experimentResultsSchema, optScoreSchema, pacingSchema, recsSchema, runAdPreview, runBudgetPacing, runExperimentResults, runOptimizationScore, runRecommendations } from "./misc.ts";
import { forecastSchema, historicalSchema, ideasSchema, runForecast, runHistorical, runIdeas } from "./planner.ts";
import { overviewSchema, reportSchema, runOverview, runReport, runTimeseries, timeseriesSchema } from "./report.ts";
import { auctionInsightsSchema, channelPerformanceSchema, landingPagesSchema, runAuctionInsights, runChannelPerformance, runLandingPages, runSearchTerms, searchTermsSchema } from "./terms.ts";

export { visibleMetrics, reportedConversionShare, resolveRange, compileFormula, metricColumns } from "./metrics.ts";
export { runReport, type ReportRow } from "./report.ts";

export const googleQueries: QueryDef[] = [
  defineQuery({
    name: "google.report",
    description:
      "Google Ads performance table at any level (account, campaign, adGroup, ad, assetGroup, keyword, product, asset, placement, audience, demographic, landingPage, location, adSchedule, device) with up to 2 segments, compare range, columns (spec COLUMNS ids), filters, sort, totals row and data freshness. Conversions are reported by click date and keep arriving for days; impression share data arrives ~2 days later.",
    schema: reportSchema,
    handler: (state, p) => runReport(state, p),
  }),
  defineQuery({ name: "google.timeseries", description: "Chart points (up to 4 metrics) by day/week/month/hour for the Overview and table charts, with an optional comparison series.", schema: timeseriesSchema, handler: (state, p) => runTimeseries(state, p) }),
  defineQuery({ name: "google.overview", description: "Overview page cards: summary metrics vs previous period, biggest changes, top campaigns, devices, top recommendations and optimization score.", schema: overviewSchema, handler: (state, p) => runOverview(state, p) }),
  defineQuery({ name: "google.searchTerms", description: "Search terms report: search term, match type (incl. close variants, AI Max, Performance Max), Added/Excluded, source, triggering keyword and metrics. Low-volume terms are grouped into Other search terms.", schema: searchTermsSchema, handler: (state, p) => runSearchTerms(state, p) }),
  defineQuery({ name: "google.auctionInsights", description: "Auction insights: impression share, overlap rate, position above rate, top / abs. top of page rate and outranking share for you and competing domains.", schema: auctionInsightsSchema, handler: (state, p) => runAuctionInsights(state, p) }),
  defineQuery({ name: "google.channelPerformance", description: "Performance Max channel performance report (beta): Search, Shopping, YouTube, Display, Discover, Gmail and Maps with cost share.", schema: channelPerformanceSchema, handler: (state, p) => runChannelPerformance(state, p) }),
  defineQuery({ name: "google.landingPages", description: "Landing pages report incl. pages chosen by Final URL expansion (AI Max / Performance Max), mobile-friendly click rate and mobile speed score.", schema: landingPagesSchema, handler: (state, p) => runLandingPages(state, p) }),
  defineQuery({ name: "google.keywordPlanner.ideas", description: "Keyword Planner: Discover new keywords from seed keywords or a website, with avg. monthly searches (ranges for low-spend accounts), 3-month and YoY change, competition, top of page bid range and account status.", schema: ideasSchema, handler: (state, p) => runIdeas(state, p) }),
  defineQuery({ name: "google.keywordPlanner.historicalMetrics", description: "Keyword Planner: Get search volume and forecasts — historical monthly searches (up to 48 months), competition and bids for keywords.", schema: historicalSchema, handler: (state, p) => runHistorical(state, p) }),
  defineQuery({ name: "google.keywordPlanner.forecast", description: "Keyword Planner forecast for a saved plan (planId) or an inline plan: clicks, impressions, cost, CTR, avg. CPC, conversions and value for the forecast period, per ad group and keyword, plus a bid curve.", schema: forecastSchema, handler: (state, p) => runForecast(state, p) }),
  defineQuery({ name: "google.recommendations.list", description: "Recommendations page: active recommendations with copy, category, optimization score uplift, estimated weekly impact and auto-apply status.", schema: recsSchema, handler: (state, p) => runRecommendations(state, p) }),
  defineQuery({ name: "google.optimizationScore", description: "Optimization score for the account or a campaign, with uplift available per recommendation category.", schema: optScoreSchema, handler: (state, p) => runOptimizationScore(state, p) }),
  defineQuery({ name: "google.experiment.results", description: "Experiment results: relative change of the trial vs base for each goal metric with confidence interval and significance (directional vs statistically significant).", schema: experimentResultsSchema, handler: (state, p) => runExperimentResults(state, p) }),
  defineQuery({ name: "google.budget.pacing", description: "Budget pacing: spent today vs the 2x daily maximum, spent this month vs the monthly charging limit, projected month spend, days limited by budget and recommended budget.", schema: pacingSchema, handler: (state, p) => runBudgetPacing(state, p) }),
  defineQuery({ name: "google.adPreview", description: "Ad Preview and Diagnosis: whether your ad shows for a search term (and where), or why not (no matching keyword, negative keyword, low Ad Rank, budget, ad schedule, location, device, disapproved ads, account issues).", schema: adPreviewSchema, handler: (state, p) => runAdPreview(state, p) }),
];
