// OWNER: api-compat. Google Ads API REST surface over SimState (pure). The web route
// (apps/web/src/app/api/compat/google/[version]/[...path]) only parses HTTP and saves state.
//
//   GET  customers:listAccessibleCustomers
//   POST customers/{customerId}/googleAds:search        {query, pageToken?, returnTotalResultsCount?, summaryRowSetting?}
//   POST customers/{customerId}/googleAds:searchStream  {query, summaryRowSetting?}
//   POST customers/{customerId}/googleAds:mutate        {mutateOperations, partialFailure?, validateOnly?, responseContentType?}
//   POST customers/{customerId}/{campaignBudgets|campaigns|adGroups|adGroupCriteria|adGroupAds}:mutate
// Reference: https://developers.google.com/google-ads/api/rest/reference/rest/v26 (verified 2026-11).

import { hash } from "../../core/rng.ts";
import { SimFailure, type SimState } from "../../core/types.ts";
import { customerIdDigits } from "../../google/model.ts";
import { GaqlError } from "./gaql.ts";
import { GoogleAdsApiError, fromGaqlError, fromSimError, requestIdFor, rpcStatus, type GoogleAdsError } from "./errors.ts";
import { googleAdsMutate, googleServiceMutate, MUTATE_SERVICES, type MutateService } from "./mutate.ts";
import { runGaql, type SummaryRowSetting } from "./search.ts";
import { GOOGLE_ADS_ACCEPTED_VERSIONS, GOOGLE_ADS_API_VERSION, GOOGLE_ADS_SEARCH_PAGE_SIZE, GOOGLE_ADS_SUNSET_VERSIONS } from "./version.ts";

export interface GoogleCompatRequest {
  method: string;
  version: string;
  /** Path after the version, split on "/": ["customers", "1234567890", "googleAds:search"]. */
  path: string[];
  body: unknown;
}

export interface GoogleCompatResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
  /** New state when the request changed the workspace (save it). */
  state?: SimState;
}

type Obj = Record<string, unknown>;

/** All simulated Google Ads customers, "123-456-7890". */
export const googleCustomerIds = (state: SimState): string[] => Object.values(state.accounts).filter((a) => a.platform === "google").map((a) => a.id);

/** "1234567890" or "123-456-7890" -> the sim customer id, or null. */
export function resolveCustomer(state: SimState, raw: string): string | null {
  const digits = raw.replace(/-/g, "");
  if (!/^\d{10}$/.test(digits)) return null;
  return googleCustomerIds(state).find((id) => customerIdDigits(id) === digits) ?? null;
}

function errorResponse(status: number, errors: GoogleAdsError[], requestId: string): GoogleCompatResponse {
  return { status, body: { error: rpcStatus(status, errors, requestId) }, headers: { "request-id": requestId } };
}

interface PageToken {
  o: number;
  h: number;
}
const encodeToken = (t: PageToken) => btoa(JSON.stringify(t)).replace(/=+$/, "");
function decodeToken(s: string): PageToken | null {
  try {
    const t = JSON.parse(atob(s)) as PageToken;
    return typeof t.o === "number" && typeof t.h === "number" ? t : null;
  } catch {
    return null;
  }
}

const SUMMARY_SETTINGS = ["NO_SUMMARY_ROW", "SUMMARY_ROW_WITH_RESULTS", "SUMMARY_ROW_ONLY"];

function search(state: SimState, customerId: string, body: Obj, stream: boolean, requestId: string): GoogleCompatResponse {
  const queryText = typeof body.query === "string" ? body.query : "";
  if (!queryText.trim()) return errorResponse(400, [{ errorCode: { queryError: "EXPECTED_SELECT" }, message: "The required field was not present: query." }], requestId);
  if (body.pageSize !== undefined || body.page_size !== undefined)
    return errorResponse(400, [{ errorCode: { requestError: "PAGE_SIZE_NOT_SUPPORTED" }, message: "Setting the page size is not supported. Search responses have a fixed page size of 10000 rows." }], requestId);
  const summary = (body.summaryRowSetting ?? body.summary_row_setting ?? "NO_SUMMARY_ROW") as SummaryRowSetting;
  if (!SUMMARY_SETTINGS.includes(summary)) return errorResponse(400, [{ errorCode: { fieldError: "INVALID_VALUE" }, message: `Invalid summary_row_setting '${String(summary)}'.` }], requestId);
  const r = runGaql(state, customerId, queryText, { summaryRowSetting: summary });
  const consumption = String(Math.max(1, Math.ceil(r.totalResultsCount / 100)));
  if (stream) {
    const batches: Obj[] = [];
    for (let i = 0; i < Math.max(1, r.results.length); i += GOOGLE_ADS_SEARCH_PAGE_SIZE) {
      const chunk = r.results.slice(i, i + GOOGLE_ADS_SEARCH_PAGE_SIZE);
      const b: Obj = {};
      if (chunk.length) b.results = chunk;
      b.fieldMask = r.fieldMask;
      b.requestId = requestId;
      b.queryResourceConsumption = consumption;
      batches.push(b);
    }
    if (r.summaryRow) batches.at(-1)!.summaryRow = r.summaryRow;
    return { status: 200, body: batches, headers: { "request-id": requestId } };
  }
  const h = hash(queryText, summary);
  let offset = 0;
  const tokenRaw = body.pageToken ?? body.page_token;
  if (typeof tokenRaw === "string" && tokenRaw) {
    const t = decodeToken(tokenRaw);
    if (!t || t.h !== h || t.o < 0) return errorResponse(400, [{ errorCode: { requestError: "INVALID_PAGE_TOKEN" }, message: "Page token is invalid, or was created for a different query." }], requestId);
    offset = t.o;
  }
  const page = r.results.slice(offset, offset + GOOGLE_ADS_SEARCH_PAGE_SIZE);
  const out: Obj = {};
  if (page.length) out.results = page;
  out.fieldMask = r.fieldMask;
  if (offset + GOOGLE_ADS_SEARCH_PAGE_SIZE < r.results.length) out.nextPageToken = encodeToken({ o: offset + GOOGLE_ADS_SEARCH_PAGE_SIZE, h });
  if (body.returnTotalResultsCount === true || body.return_total_results_count === true) out.totalResultsCount = String(r.totalResultsCount);
  if (r.summaryRow) out.summaryRow = r.summaryRow;
  out.queryResourceConsumption = consumption;
  return { status: 200, body: out, headers: { "request-id": requestId } };
}

/** Handle one Google Ads API REST call against a workspace. Never throws for API-level errors. */
export function googleAdsRequest(state: SimState, req: GoogleCompatRequest, opts: { actor?: "api" | "mcp" | "cli" } = {}): GoogleCompatResponse {
  const requestId = requestIdFor(state.seed, state.now, state.log.length, req.path.join("/"));
  const method = req.method.toUpperCase();
  if (!(GOOGLE_ADS_ACCEPTED_VERSIONS as readonly string[]).includes(req.version)) {
    const sunset = (GOOGLE_ADS_SUNSET_VERSIONS as readonly string[]).includes(req.version);
    return errorResponse(sunset ? 501 : 404, [{ errorCode: { requestError: "UNKNOWN" }, message: sunset ? `Google Ads API ${req.version} has been sunset. Use ${GOOGLE_ADS_API_VERSION}.` : `Unknown Google Ads API version '${req.version}'. Use ${GOOGLE_ADS_API_VERSION}.` }], requestId);
  }
  const p = req.path;
  try {
    if (p.length === 1 && p[0] === "customers:listAccessibleCustomers") {
      if (method !== "GET") return errorResponse(404, [{ errorCode: { requestError: "UNKNOWN" }, message: "customers:listAccessibleCustomers is a GET method." }], requestId);
      return { status: 200, body: { resourceNames: googleCustomerIds(state).map((id) => `customers/${customerIdDigits(id)}`) }, headers: { "request-id": requestId } };
    }
    if (p[0] !== "customers" || p.length !== 3) return errorResponse(404, [{ errorCode: { requestError: "UNKNOWN" }, message: `Paperbid (simulated) doesn't serve ${method} /${p.join("/")}. See docs/compat.md for the supported Google Ads API methods.` }], requestId);
    const customerId = resolveCustomer(state, p[1]!);
    if (!customerId)
      return errorResponse(403, [{ errorCode: { authorizationError: "USER_PERMISSION_DENIED" }, message: "User doesn't have permission to access customer. Note: If you're accessing a client customer, the manager's customer id must be set in the 'login-customer-id' header. See https://developers.google.com/google-ads/api/docs/concepts/call-structure#cid" }], requestId);
    if (method !== "POST") return errorResponse(404, [{ errorCode: { requestError: "UNKNOWN" }, message: `${p[2]} only supports POST.` }], requestId);
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Obj;
    const action = p[2]!;
    if (action === "googleAds:search") return search(state, customerId, body, false, requestId);
    if (action === "googleAds:searchStream") return search(state, customerId, body, true, requestId);
    const finish = (o: { state: SimState; httpStatus: number; body: unknown; changed: boolean }): GoogleCompatResponse => ({ status: o.httpStatus, body: o.body, headers: { "request-id": requestId }, ...(o.changed ? { state: o.state } : {}) });
    if (action === "googleAds:mutate") return finish(googleAdsMutate(state, customerId, body, opts));
    const m = /^([A-Za-z]+):mutate$/.exec(action);
    if (m && (MUTATE_SERVICES as readonly string[]).includes(m[1]!)) return finish(googleServiceMutate(state, customerId, m[1] as MutateService, body, opts));
    return errorResponse(404, [{ errorCode: { requestError: "UNKNOWN" }, message: `Paperbid (simulated) doesn't serve ${action}. Supported: googleAds:search, googleAds:searchStream, googleAds:mutate, ${MUTATE_SERVICES.map((s) => `${s}:mutate`).join(", ")}.` }], requestId);
  } catch (e) {
    if (e instanceof GaqlError) return errorResponse(400, [fromGaqlError(e)], requestId);
    if (e instanceof GoogleAdsApiError) return errorResponse(e.httpStatus, e.errors, requestId);
    if (e instanceof SimFailure) {
      const m = fromSimError(e.error);
      return errorResponse(m.httpStatus, [m.error], requestId);
    }
    return errorResponse(500, [{ errorCode: { internalError: "INTERNAL_ERROR" }, message: `An internal error has occurred. (${(e as Error).message})` }], requestId);
  }
}
