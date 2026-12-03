// GET /api/v1/openapi.json: OpenAPI 3.1 generated from the engine catalog (import into Composio
// custom tools, Postman, Insomnia, openapi-generator...). No auth so tools can fetch it.
import { catalog } from "@paperbid/engine";
import { buildOpenApi, trustedForwardedHost, trustedForwardedProto } from "@paperbid/store";
import { json, preflight, route } from "../_lib/local";

export const GET = route(
  (req) => {
    const url = new URL(req.url);
    // Forwarded host / proto only behind a trusted proxy (PAPERBID_TRUST_PROXY); the Host header was already checked.
    const host = trustedForwardedHost(req.headers) ?? req.headers.get("host") ?? url.host;
    const proto = trustedForwardedProto(req.headers) ?? url.protocol.replace(":", "");
    const doc = buildOpenApi(catalog(), { serverUrl: `${proto}://${host}`, tokenRequired: !!process.env.PAPERBID_API_TOKEN });
    return json(doc, 200, { "cache-control": "no-store" });
  },
  { auth: false },
);
export const OPTIONS = preflight;
