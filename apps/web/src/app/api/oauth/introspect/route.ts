// OAuth 2.0 token introspection (RFC 7662), for tools that check a token before using it. OWNER: api-compat.
//   POST /api/oauth/introspect  token=...  -> {active, client_id, scope, exp, iat, token_type}
import { preflight, route } from "../../v1/_lib/local";
import { verify } from "../_lib/oauth";
import { oauthError, readForm } from "../_lib/http";

export const POST = route(async (req) => {
  try {
    const form = await readForm(req);
    const c = verify(form.token, "access") ?? verify(form.token, "refresh");
    if (!c) return Response.json({ active: false }, { headers: { "cache-control": "no-store" } });
    return Response.json({ active: true, client_id: c.cid, scope: c.scope, exp: c.exp, iat: c.iat, token_type: form.token?.startsWith("psrt_") ? "refresh_token" : "Bearer" }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return oauthError(e);
  }
});

export const OPTIONS = preflight;
