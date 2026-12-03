// OWNER: api-compat. Platform-compatible API mappers (pure functions over SimState).
//
//   meta/    Marketing API (Graph v27.0) objects, insights, writes, batch, Conversions API, leads,
//            custom audiences, ad creatives -> metaGraphRequest()
//   google/  Google Ads API v26 REST: GAQL search/searchStream, mutates -> googleAdsRequest()
//   export   Daily performance CSV/JSON for data platforms -> exportDaily(), toCsv()
// HTTP lives in apps/web/src/app/api/compat/**, MCP tools in packages/mcp/src/tools/platform/**.
// See docs/compat.md.

export { metaGraphRequest, metaAccountIds, imageSize, type GraphRequest, type GraphResponse, type GraphOptions, type ReportRun } from "./meta/api.ts";
export { graphInsights, graphPresetRange, ACTION_TYPES, INSIGHTS_FIELDS, GRAPH_DATE_PRESETS } from "./meta/insights.ts";
export { META_GRAPH_VERSION, META_ACCEPTED_VERSIONS, META_EXPIRED_VERSIONS, parseFields, paginate, GraphError, graphErrorBody, fbtraceId, type FieldSpec } from "./meta/graph.ts";
export { googleAdsRequest, googleCustomerIds, resolveCustomer, type GoogleCompatRequest, type GoogleCompatResponse } from "./google/api.ts";
export { parseGaql, tokenize, likeToRegExp, GaqlError, DURING_LITERALS, type GaqlQuery, type GaqlCondition } from "./google/gaql.ts";
export { runGaql, duringRange, camelPath, type GaqlResult, type SummaryRowSetting } from "./google/search.ts";
export { googleServiceMutate, googleAdsMutate, camelKeys, MUTATE_SERVICES, type MutateService, type MutateOutcome } from "./google/mutate.ts";
export { FROM_RESOURCES, RESOURCE_FIELDS, SEGMENT_FIELDS, METRIC_FIELDS, CONVERSION_METRICS, fieldDef } from "./google/resources.ts";
export { GOOGLE_ADS_API_VERSION, GOOGLE_ADS_API_MINOR, GOOGLE_ADS_ACCEPTED_VERSIONS } from "./google/version.ts";
export { rpcStatus, requestIdFor } from "./google/errors.ts";
export {
  findCommand,
  leadFieldKey,
  parseServerEvent,
  summarizeUsersPayload,
  BATCH_MAX,
  CAPI_MAX_EVENTS,
  CAPI_ACTION_SOURCES,
} from "./meta/extended.ts";
export { MAX_COMBINED_SEGMENTS } from "./google/search.ts";
export { exportDaily, toCsv, ExportError, COMMON_COLUMNS, type ExportParams, type ExportResult } from "./export.ts";
