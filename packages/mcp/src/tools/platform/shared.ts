// Shared plumbing for the curated platform MCP tools (api-compat team). The tools speak the same
// Graph API / Google Ads API shapes as /api/compat/** by calling the pure compat mappers in
// packages/engine/src/compat, with actor "mcp" so changes show up in Activity as made by MCP.

import { z } from "zod";
import type { SimState } from "@paperbid/engine";
import { getState, OpError, update } from "@paperbid/store";
import {
  META_GRAPH_VERSION,
  GOOGLE_ADS_API_VERSION,
  googleAdsRequest,
  metaGraphRequest,
  type GoogleCompatResponse,
  type GraphResponse,
  type ReportRun,
} from "../../../../engine/src/compat/index.ts";

export const workspaceId = z.string().optional().describe("Workspace id. Omit to use the current workspace.");

const g = globalThis as unknown as { __paperbidMcpReportRuns?: Map<string, ReportRun> };
const reportRuns = (g.__paperbidMcpReportRuns ??= new Map<string, ReportRun>());

type Obj = Record<string, unknown>;

/** Run a Graph API call (GET reads the workspace; anything else saves the result). */
export function graph(method: "GET" | "POST" | "DELETE", path: string, params: Obj, ws?: string): { ok: boolean; status: number; body: Obj } {
  const req = { method, version: META_GRAPH_VERSION, path: path.split("/").filter(Boolean), params: stringifyParams(params), url: null };
  let r: GraphResponse;
  if (method === "GET") r = metaGraphRequest(getState({ workspaceId: ws }), req, { reportRuns, actor: "mcp" });
  else {
    getState({ workspaceId: ws });
    let out: GraphResponse | null = null;
    update((s) => {
      out = metaGraphRequest(s, req, { reportRuns, actor: "mcp" });
      return out.state ?? s;
    }, ws);
    r = out as unknown as GraphResponse;
  }
  return { ok: r.status < 400, status: r.status, body: r.body as Obj };
}

/** Graph params are strings or JSON-encoded values; keep plain values, JSON-encode objects/arrays. */
function stringifyParams(p: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined) continue;
    out[k] = v !== null && typeof v === "object" ? JSON.stringify(v) : v;
  }
  return out;
}

/** Run a Google Ads API REST call. */
export function googleAds(method: "GET" | "POST", path: string, body: unknown, ws?: string): { ok: boolean; status: number; body: unknown } {
  const req = { method, version: GOOGLE_ADS_API_VERSION, path: path.split("/").filter(Boolean), body };
  let r: GoogleCompatResponse;
  if (!path.endsWith(":mutate")) r = googleAdsRequest(getState({ workspaceId: ws }), req, { actor: "mcp" });
  else {
    getState({ workspaceId: ws });
    let out: GoogleCompatResponse | null = null;
    update((s) => {
      out = googleAdsRequest(s, req, { actor: "mcp" });
      return out.state ?? s;
    }, ws);
    r = out as unknown as GoogleCompatResponse;
  }
  return { ok: r.status < 400, status: r.status, body: r.body };
}

/** MCP result: Graph/Google errors become {ok:false, error} (rendered as isError by the server). */
export function result(r: { ok: boolean; body: unknown }, extra: Obj = {}): Obj {
  if (r.ok) return { ok: true, ...(Array.isArray(r.body) ? { batches: r.body } : (r.body as Obj)), ...extra };
  const b = r.body as { error?: Obj };
  const e = b.error ?? {};
  const failure = (e.details as Array<{ errors?: Array<{ message?: string; errorCode?: Obj }> }> | undefined)?.[0]?.errors?.[0];
  const message = failure ? `${Object.entries(failure.errorCode ?? {}).map(([k, v]) => `${k}.${String(v)}`).join(", ")}: ${failure.message ?? ""}` : String(e.error_user_msg ? `${e.message} ${e.error_user_msg}` : e.message ?? "Request failed");
  return { ok: false, error: { message, platformError: b.error } };
}

/** "123-456-7890" or "1234567890" -> "1234567890". */
export const customerDigits = (id: string) => id.replace(/-/g, "").trim();

export const state = (ws?: string): SimState => getState({ workspaceId: ws });

/** Dollars (account currency) -> Graph minor units (cents) string. */
export const cents = (v: number | undefined) => (v === undefined ? undefined : String(Math.round(v * 100)));
/** Dollars -> Google micros string. */
export const micros = (v: number | undefined) => (v === undefined ? undefined : String(Math.round(v * 100) * 10_000));

/** A Graph money field: minor units of the account currency as a string or integer, exactly like
 * the Marketing API ("5000" = $50.00 in a USD account). */
export const graphMinor = (what: string) =>
  z
    .union([z.string().regex(/^\d+$/, "must be a whole number of cents, e.g. \"5000\" for $50.00"), z.number().int().nonnegative()])
    .optional()
    .describe(`${what} in Graph minor units (cents in a USD account): "5000" = $50.00, like the Marketing API and /api/compat/meta.`);

/** Optional dollars alternative to a Graph money field. */
export const dollars = (what: string, graphField: string) =>
  z.number().positive().optional().describe(`${what} in dollars (account currency), e.g. 50 = $50.00. Alternative to ${graphField}; pass one, not both.`);

/** Graph minor-units string from either a minor-unit value or a dollars value (not both). */
export function minorUnits(field: string, minor: string | number | undefined, dollarsValue: number | undefined): string | undefined {
  if (minor !== undefined && dollarsValue !== undefined)
    throw new OpError("invalid_parameter", `(#100) Pass either ${field} (minor units, "5000" = $50.00) or ${field}_dollars, not both.`, 400, field);
  if (minor !== undefined) return String(minor);
  return cents(dollarsValue);
}
