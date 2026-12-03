// Graph-style OAuth aliases on the Meta compat endpoint, so Facebook Login flows written for
// graph.facebook.com work against Paperbid unchanged. OWNER: api-compat.
//   GET /api/compat/meta/v27.0/dialog/oauth?client_id=...&redirect_uri=...&state=...&scope=...
//       -> 302 to the local consent page (/api/oauth/authorize)
//   GET /api/compat/meta/v27.0/oauth/access_token?client_id=...&redirect_uri=...&client_secret=...&code=...
//       -> {access_token, token_type: "bearer", expires_in}
//   GET /api/compat/meta/v27.0/oauth/access_token?grant_type=fb_exchange_token&fb_exchange_token=...
//       -> long-lived token (60 days), like Meta
//   GET /api/compat/meta/v27.0/debug_token?input_token=...
// Reference: https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow (verified 2026-11).
import { graphErrorBody, GraphError } from "./compat.ts";
import { OAuthError, tokenGrant, verify } from "../../oauth/_lib/oauth.ts";

type Params = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** Handle an OAuth alias path, or return null when `segments` isn't one. */
export function metaOAuthAlias(req: Request, segments: string[], params: Params, trace: string): Response | null {
  const path = segments.join("/");
  if (path === "dialog/oauth") {
    const u = new URL("/api/oauth/authorize", req.url);
    for (const k of ["client_id", "redirect_uri", "state", "scope", "code_challenge", "code_challenge_method"]) {
      const v = str(params[k]);
      if (v !== undefined) u.searchParams.set(k, v);
    }
    u.searchParams.set("response_type", "code");
    return new Response(null, { status: 302, headers: { location: u.pathname + u.search, "cache-control": "no-store" } });
  }
  if (path === "oauth/access_token") {
    try {
      const grant = str(params.grant_type) ?? (params.code !== undefined ? "authorization_code" : "client_credentials");
      const t = tokenGrant({ ...params, grant_type: grant }, { clientId: str(params.client_id) ?? null, clientSecret: str(params.client_secret) ?? null });
      return Response.json({ access_token: t.access_token, token_type: "bearer", expires_in: t.expires_in }, { headers: { "cache-control": "no-store", "x-fb-trace-id": trace } });
    } catch (e) {
      const o = e instanceof OAuthError ? e : new OAuthError("server_error", (e as Error).message, 500);
      const err = new GraphError({ message: o.error === "invalid_grant" ? `Error validating verification code. ${o.message}` : o.message, code: o.error === "invalid_client" ? 1 : 100, subcode: o.error === "invalid_grant" ? 36007 : undefined, type: "OAuthException" });
      return Response.json(graphErrorBody(err, trace), { status: 400, headers: { "x-fb-trace-id": trace } });
    }
  }
  if (path === "debug_token") {
    const input = str(params.input_token);
    const c = verify(input, "access");
    return Response.json(
      {
        data: c
          ? { app_id: c.cid, type: "USER", application: c.cid, is_valid: true, issued_at: c.iat, expires_at: c.exp, data_access_expires_at: c.exp, scopes: c.scope.split(" "), user_id: "paperbid-local-user" }
          : { is_valid: false, error: { code: 190, message: "Invalid OAuth access token - Cannot parse access token" }, scopes: [] },
      },
      { headers: { "x-fb-trace-id": trace } },
    );
  }
  return null;
}
