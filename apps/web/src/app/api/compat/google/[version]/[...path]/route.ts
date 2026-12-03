// Google Ads API-compatible REST endpoint (v26 shapes) over the local Paperbid workspace.
//   GET  /api/compat/google/v26/customers:listAccessibleCustomers
//   POST /api/compat/google/v26/customers/{customerId}/googleAds:search        {query, pageToken?}
//   POST /api/compat/google/v26/customers/{customerId}/googleAds:searchStream  {query}
//   POST /api/compat/google/v26/customers/{customerId}/googleAds:mutate        {mutateOperations}
//   POST /api/compat/google/v26/customers/{customerId}/{campaignBudgets|campaigns|adGroups|adGroupCriteria|adGroupAds}:mutate
// Headers like developer-token and login-customer-id are accepted and ignored. Errors use the
// google.rpc.Status envelope with GoogleAdsFailure details. Local mode only. See docs/compat.md.
// OWNER: api-compat.
import { getState, update } from "@paperbid/store";
import { json, preflight, route } from "../../../../v1/_lib/local";
import { compatAuth, googleAdsRequest, readJsonBody, requestIdFor, rpcStatus, workspaceFrom, type GoogleCompatResponse } from "../../../_lib/compat";

type Ctx = { params: Promise<{ version: string; path: string[] }> };

async function handle(req: Request, ctx: Ctx): Promise<Response> {
  const { version, path } = await ctx.params;
  const segments = path.flatMap((s) => decodeURIComponent(s).split("/")).filter(Boolean);
  const auth = compatAuth(req);
  if (auth) {
    const rid = requestIdFor(Date.now() % 100_000, req.url);
    const status = rpcStatus(401, [{ errorCode: { authenticationError: auth === "missing" ? "NOT_ADS_USER" : "OAUTH_TOKEN_INVALID" }, message: auth === "missing" ? "Authentication failed: send Authorization: Bearer <PAPERBID_API_TOKEN>." : "Oauth token is invalid." }], rid);
    return json({ error: status }, 401, { "request-id": rid, "www-authenticate": 'Bearer realm="paperbid"' });
  }
  const body = await readJsonBody(req);
  if (body === null) {
    const rid = requestIdFor(Date.now() % 100_000, req.url, "json");
    return json({ error: rpcStatus(400, [{ errorCode: { requestError: "UNKNOWN" }, message: "Invalid JSON payload received." }], rid) }, 400, { "request-id": rid });
  }
  const ws = workspaceFrom(req);
  const greq = { method: req.method, version, path: segments, body };
  const send = (r: GoogleCompatResponse, id: string) => json(r.body, r.status, { ...r.headers, "x-paperbid-workspace": id });
  const action = segments.at(-1) ?? "";
  const writes = req.method === "POST" && action.endsWith(":mutate");
  if (!writes) {
    const state = getState(ws);
    return send(googleAdsRequest(state, greq), state.id);
  }
  getState(ws);
  let result: GoogleCompatResponse | null = null;
  const saved = update((s) => {
    result = googleAdsRequest(s, greq);
    return result.state ?? s;
  }, ws.workspaceId);
  return send(result as unknown as GoogleCompatResponse, saved.id);
}

export const GET = route<Ctx>(handle, { auth: false });
export const POST = route<Ctx>(handle, { auth: false });
export const OPTIONS = preflight;
