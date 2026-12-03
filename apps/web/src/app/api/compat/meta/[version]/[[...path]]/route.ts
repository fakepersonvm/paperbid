// Meta Marketing API-compatible endpoint (Graph API v27.0 shapes) over the local Paperbid workspace.
//   GET    /api/compat/meta/v27.0/me/adaccounts?fields=id,name,account_status
//   GET    /api/compat/meta/v27.0/act_{id}/insights?level=campaign&fields=spend,actions&date_preset=last_7d
//   POST   /api/compat/meta/v27.0/act_{id}/campaigns   (form, multipart or JSON params)
//   POST   /api/compat/meta/v27.0/{object-id}          (update)
//   DELETE /api/compat/meta/v27.0/{object-id}     (or POST ?method=DELETE)
//   POST   /api/compat/meta/v27.0                      batch=[...] (Graph batch requests, also at /api/compat/meta)
//   POST   /api/compat/meta/v27.0/{dataset_id}/events  (Conversions API)
//   GET    /api/compat/meta/v27.0/{form_id}/leads      (lead retrieval)
//   POST   /api/compat/meta/v27.0/act_{id}/{adcreatives|customaudiences}, /{audience_id}/users
//   GET    /api/compat/meta/v27.0/{dialog/oauth|oauth/access_token|debug_token}  (local OAuth aliases)
// Unversioned calls (/api/compat/meta/act_{id}/...) are served as the latest version, like Graph.
// Errors use the Graph error envelope {error:{message,type,code,error_subcode,fbtrace_id}}.
// Local mode only. See docs/compat.md. OWNER: api-compat.
import { getState, update } from "@paperbid/store";
import { json, preflight, route } from "../../../../v1/_lib/local";
import { compatAuth, fbtraceId, GraphError, graphErrorBody, metaGraphRequest, readParams, workspaceFrom, type ReportRun } from "../../../_lib/compat";
import { metaOAuthAlias } from "../../../_lib/meta-oauth";

type Ctx = { params: Promise<{ version: string; path?: string[] }> };

/** Async insights report runs (POST /act_{id}/insights), kept in memory for this server process. */
const g = globalThis as unknown as { __paperbidReportRuns?: Map<string, ReportRun> };
const reportRuns = (g.__paperbidReportRuns ??= new Map<string, ReportRun>());

const STRIP = ["access_token", "appsecret_proof", "workspace", "pretty", "suppress_http_code", "method", "format"];

async function handle(req: Request, ctx: Ctx): Promise<Response> {
  const { version, path = [] } = await ctx.params;
  const params = await readParams(req);
  const token = typeof params.access_token === "string" ? params.access_token : null;
  const trace = fbtraceId(Date.now() % 100_000, req.url);
  // OAuth endpoints (dialog/oauth, oauth/access_token, debug_token) check their own credentials.
  const early = (/^v\d+\.\d+$/.test(version) ? path : [version, ...path]).map((s) => decodeURIComponent(s));
  const alias = metaOAuthAlias(req, early, params, trace);
  if (alias) return alias;
  const auth = compatAuth(req, token);
  if (auth) {
    const err = new GraphError({ message: auth === "missing" ? "An active access token must be used to query information about the current user." : "Invalid OAuth access token - Cannot parse access token", code: auth === "missing" ? 2500 : 190 });
    return json(graphErrorBody(err, trace), 400, { "www-authenticate": 'OAuth "Facebook Platform" "invalid_token"' });
  }
  const versioned = /^v\d+\.\d+$/.test(version);
  const segments = (versioned ? path : [version, ...path]).map((s) => decodeURIComponent(s));
  // Graph lets clients tunnel DELETE through POST ?method=DELETE (batch-friendly SDKs use it).
  // GET ?method=POST is deliberately NOT supported: a cross-site <img> or link could otherwise
  // write to the local workspace (CSRF). Writes always need a real POST or DELETE.
  const tunneled = typeof params.method === "string" ? params.method.toUpperCase() : null;
  if (req.method === "GET" && tunneled && tunneled !== "GET") {
    const err = new GraphError({ message: "Unsupported request - method type: get. Writes need an HTTP POST (or DELETE); Paperbid doesn't tunnel writes through GET ?method=.", code: 100 });
    return json(graphErrorBody(err, trace), 400, { "x-fb-trace-id": trace });
  }
  const method = req.method === "POST" && tunneled === "DELETE" ? "DELETE" : req.method;
  for (const k of STRIP) delete params[k];
  const ws = workspaceFrom(req, Object.fromEntries(new URL(req.url).searchParams));
  const graphReq = { method, version: versioned ? version : null, path: segments, params, url: req.url };
  const suppress = new URL(req.url).searchParams.get("suppress_http_code") === "1";
  const send = (status: number, body: unknown, state?: { id: string }) => json(body, suppress ? 200 : status, { "x-fb-trace-id": trace, ...(state ? { "x-paperbid-workspace": state.id } : {}) });

  if (method === "GET") {
    const state = getState(ws);
    const r = metaGraphRequest(state, graphReq, { reportRuns });
    return send(r.status, r.body, state);
  }
  getState(ws); // 404 for an unknown workspace before taking the write lock
  let result: ReturnType<typeof metaGraphRequest> | null = null;
  const saved = update((s) => {
    result = metaGraphRequest(s, graphReq, { reportRuns });
    return result.state ?? s;
  }, ws.workspaceId);
  const r = result as unknown as ReturnType<typeof metaGraphRequest>;
  return send(r.status, r.body, saved);
}

// dialog/oauth is opened by a cross-site browser navigation (Facebook Login flows); nothing else is.
export const GET = route<Ctx>(handle, { auth: false, navigation: (req) => /\/dialog\/oauth\/?$/.test(new URL(req.url).pathname) });
export const POST = route<Ctx>(handle, { auth: false });
export const DELETE = route<Ctx>(handle, { auth: false });
export const OPTIONS = preflight;
