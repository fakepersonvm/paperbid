// OAuth 2.0 token endpoint. OWNER: api-compat.
//   POST /api/oauth/token  grant_type=authorization_code&code=...&redirect_uri=...&client_id=...&code_verifier=...
//                          grant_type=refresh_token&refresh_token=...
//                          grant_type=client_credentials&client_id=...&client_secret=<PAPERBID_API_TOKEN>
// Form or JSON body; client credentials may also come as HTTP Basic auth. Responses follow RFC 6749
// ({access_token, token_type, expires_in, refresh_token?, scope} or {error, error_description}).
// Access tokens work everywhere the API token does: REST, MCP over HTTP and the compat endpoints.
import { preflight, route } from "../../v1/_lib/local";
import { clientCredentials, tokenGrant } from "../_lib/oauth";
import { oauthError, readForm } from "../_lib/http";

export const POST = route(
  async (req) => {
    try {
      const form = await readForm(req);
      const body = tokenGrant(form, clientCredentials(req.headers, form));
      return Response.json(body, { headers: { "cache-control": "no-store", pragma: "no-cache" } });
    } catch (e) {
      return oauthError(e);
    }
  },
  { auth: false },
);

export const OPTIONS = preflight;
