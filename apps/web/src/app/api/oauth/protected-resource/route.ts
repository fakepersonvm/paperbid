// OAuth 2.0 protected resource metadata (RFC 9728) for the MCP endpoint, so MCP clients can discover
// the authorization server. Also served at /.well-known/oauth-protected-resource (next.config rewrites).
// OWNER: api-compat.
import { json, preflight, route } from "../../v1/_lib/local";

export const GET = route(
  (req) => {
    const origin = new URL(req.url).origin;
    return json({ resource: `${origin}/api/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"], resource_name: "Paperbid (local)" });
  },
  { auth: false },
);
export const OPTIONS = preflight;
