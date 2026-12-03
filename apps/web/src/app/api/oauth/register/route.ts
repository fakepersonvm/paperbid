// OAuth 2.0 dynamic client registration (RFC 7591), advertised as registration_endpoint in the
// authorization server metadata. MCP clients without a preconfigured client_id register here before
// starting the authorization code flow. OWNER: api-compat.
//   POST /api/oauth/register  {"client_name":"My MCP client","redirect_uris":["http://127.0.0.1:33418/callback"]}
//        -> 201 {client_id, client_id_issued_at, redirect_uris, grant_types, response_types, token_endpoint_auth_method: "none"}
import { preflight, readJson, route } from "../../v1/_lib/local";
import { OAuthError, registerClient } from "../_lib/oauth";
import { oauthError } from "../_lib/http";

export const POST = route(
  async (req) => {
    try {
      const body = await readJson<Record<string, unknown>>(req, {}, 64 * 1024).catch(() => {
        throw new OAuthError("invalid_client_metadata", "Request body must be a JSON object.");
      });
      return Response.json(registerClient(body), { status: 201, headers: { "cache-control": "no-store", pragma: "no-cache" } });
    } catch (e) {
      return oauthError(e);
    }
  },
  { auth: false },
);

export const OPTIONS = preflight;
