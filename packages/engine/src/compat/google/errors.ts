// OWNER: api-compat. Google Ads API (REST) error envelopes.
//
// Shape (https://developers.google.com/google-ads/api/docs/best-practices/error-types and
// https://developers.google.com/google-ads/api/rest/common/errors, verified 2026-11):
//   HTTP 400 {"error":{"code":400,"message":"Request contains an invalid argument.","status":"INVALID_ARGUMENT",
//     "details":[{"@type":"type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure",
//       "errors":[{"errorCode":{"campaignBudgetError":"MONEY_AMOUNT_TOO_SMALL"},"message":"...",
//                  "location":{"fieldPathElements":[{"fieldName":"operations","index":0},{"fieldName":"create"}]}}],
//       "requestId":"..."}]}}
// Partial failure: the same GoogleAdsFailure travels in response.partialFailureError (google.rpc.Status, code 3).

import { hash } from "../../core/rng.ts";
import type { SimError } from "../../core/types.ts";
import type { GaqlError } from "./gaql.ts";
import { GOOGLE_ADS_API_VERSION } from "./version.ts";

export interface FieldPathElement {
  fieldName: string;
  index?: number;
}

export interface GoogleAdsError {
  errorCode: Record<string, string>;
  message: string;
  trigger?: { stringValue?: string; int64Value?: string };
  location?: { fieldPathElements: FieldPathElement[] };
  details?: Record<string, unknown>;
}

export interface GoogleRpcStatus {
  code: number;
  message: string;
  status: string;
  details: Array<{ "@type": string; errors: GoogleAdsError[]; requestId: string }>;
}

const STATUS_TEXT: Record<number, { status: string; message: string; rpc: number }> = {
  400: { status: "INVALID_ARGUMENT", message: "Request contains an invalid argument.", rpc: 3 },
  401: { status: "UNAUTHENTICATED", message: "Request is missing required authentication credential. Expected OAuth 2 access token, login cookie or other valid authentication credential.", rpc: 16 },
  403: { status: "PERMISSION_DENIED", message: "The caller does not have permission", rpc: 7 },
  404: { status: "NOT_FOUND", message: "Requested entity was not found.", rpc: 5 },
  409: { status: "ABORTED", message: "The operation was aborted.", rpc: 10 },
  429: { status: "RESOURCE_EXHAUSTED", message: "Resource has been exhausted (e.g. check quota).", rpc: 8 },
  500: { status: "INTERNAL", message: "Internal error encountered.", rpc: 13 },
  501: { status: "UNIMPLEMENTED", message: "Operation is not implemented, or supported, or enabled.", rpc: 12 },
  503: { status: "UNAVAILABLE", message: "The service is currently unavailable.", rpc: 14 },
  504: { status: "DEADLINE_EXCEEDED", message: "The request deadline was exceeded.", rpc: 4 },
};

/** Deterministic request id (real ones are opaque 22-char strings). */
export function requestIdFor(...parts: Array<string | number>): string {
  const a = hash("gads-req", ...parts).toString(36);
  const b = hash("gads-req-b", ...parts).toString(36);
  const c = hash("gads-req-c", ...parts).toString(36);
  return (a + b + c).replace(/[^a-z0-9]/g, "").padEnd(22, "x").slice(0, 22);
}

/** "AD_GROUP_CRITERION_ERROR" -> "adGroupCriterionError" (JSON oneof field of ErrorCode). */
export function errorCodeKey(category: string): string {
  const special: Record<string, string> = {
    BUDGET_ERROR: "campaignBudgetError",
    MERCHANT_CENTER: "merchantCenterError",
    INTERNAL_ERROR: "internalError",
    QUOTA_ERROR: "quotaError",
    DATABASE_ERROR: "databaseError",
  };
  if (special[category]) return special[category]!;
  return category.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

export function rpcStatus(httpStatus: number, errors: GoogleAdsError[], requestId: string): GoogleRpcStatus {
  const s = STATUS_TEXT[httpStatus] ?? STATUS_TEXT[400]!;
  return {
    code: httpStatus,
    message: s.message,
    status: s.status,
    details: [{ "@type": `type.googleapis.com/google.ads.googleads.${GOOGLE_ADS_API_VERSION}.errors.GoogleAdsFailure`, errors, requestId }],
  };
}

/** Partial failure status (google.rpc.Status with numeric code 3 and a summary message). */
export function partialFailureStatus(errors: GoogleAdsError[], requestId: string) {
  const first = errors[0];
  const idx = first?.location?.fieldPathElements.find((e) => e.fieldName === "operations")?.index;
  return {
    code: 3,
    message: first ? `${first.message}${idx !== undefined ? `, at operations[${idx}]` : ""}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ""}` : "Partial failure",
    details: [{ "@type": `type.googleapis.com/google.ads.googleads.${GOOGLE_ADS_API_VERSION}.errors.GoogleAdsFailure`, errors, requestId }],
  };
}

export interface MappedError {
  httpStatus: number;
  error: GoogleAdsError;
}

/** Engine SimError -> GoogleAdsError (+ HTTP status). */
export function fromSimError(e: SimError, location?: FieldPathElement[]): MappedError {
  const code = typeof e.platformCode === "string" ? e.platformCode : "";
  let errorCode: Record<string, string>;
  let httpStatus = 400;
  const transient: Record<string, [string, string, number]> = {
    TRANSIENT_ERROR: ["internalError", "TRANSIENT_ERROR", 500],
    INTERNAL_ERROR: ["internalError", "INTERNAL_ERROR", 500],
    CONCURRENT_MODIFICATION: ["databaseError", "CONCURRENT_MODIFICATION", 409],
    DEADLINE_EXCEEDED: ["internalError", "DEADLINE_EXCEEDED", 504],
    RESOURCE_EXHAUSTED: ["quotaError", "RESOURCE_EXHAUSTED", 429],
  };
  if (code.includes(".")) {
    const [cat, en] = code.split(".") as [string, string];
    errorCode = { [errorCodeKey(cat)]: en };
    if (cat === "INTERNAL_ERROR") httpStatus = 500;
    else if (cat === "QUOTA_ERROR") httpStatus = 429;
    else if (cat === "AUTHORIZATION_ERROR") httpStatus = 403;
    else if (cat === "DATABASE_ERROR") httpStatus = 409;
  } else if (transient[code]) {
    const [k, v, s] = transient[code]!;
    errorCode = { [k]: v };
    httpStatus = s;
  } else if (e.transient) {
    errorCode = { internalError: "TRANSIENT_ERROR" };
    httpStatus = 500;
  } else if (e.code === "not_found") errorCode = { mutateError: "RESOURCE_NOT_FOUND" };
  else if (e.code === "invalid_parameter") errorCode = { fieldError: "INVALID_VALUE" };
  else if (e.code === "internal") {
    errorCode = { internalError: "INTERNAL_ERROR" };
    httpStatus = 500;
  } else errorCode = { requestError: "UNKNOWN" };
  const message = e.message.replace(/^[A-Z_]+(\.[A-Z_]+)?: /, "");
  const error: GoogleAdsError = { errorCode, message };
  const path = location ? [...location] : [];
  if (e.field) for (const part of e.field.split(".")) path.push(/^\d+$/.test(part) ? { fieldName: "index", index: Number(part) } : { fieldName: part });
  if (path.length) error.location = { fieldPathElements: path.filter((p) => p.fieldName !== "index") };
  return { httpStatus, error };
}

/** A GAQL parse/validation error as a GoogleAdsError. */
export function fromGaqlError(e: GaqlError): GoogleAdsError {
  const out: GoogleAdsError = { errorCode: { [e.kind]: e.code }, message: e.message };
  if (e.position !== null) out.details = { queryErrorDetails: { position: e.position } };
  return out;
}

/** Thrown inside the compat layer; the route turns it into the REST envelope. */
export class GoogleAdsApiError extends Error {
  readonly httpStatus: number;
  readonly errors: GoogleAdsError[];
  constructor(httpStatus: number, errors: GoogleAdsError[]) {
    super(errors[0]?.message ?? "Google Ads API error");
    this.httpStatus = httpStatus;
    this.errors = errors;
  }
}

export const apiError = (httpStatus: number, errorCode: Record<string, string>, message: string, location?: FieldPathElement[]): GoogleAdsApiError =>
  new GoogleAdsApiError(httpStatus, [{ errorCode, message, ...(location ? { location: { fieldPathElements: location } } : {}) }]);
