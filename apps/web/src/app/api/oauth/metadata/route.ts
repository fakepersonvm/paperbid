// OAuth 2.0 authorization server metadata (RFC 8414 document), served at /api/oauth/metadata.
// OWNER: api-compat.
import { json, preflight, route } from "../../v1/_lib/local";
import { metadata } from "../_lib/oauth";

export const GET = route((req) => json(metadata(new URL(req.url).origin)), { auth: false });
export const OPTIONS = preflight;
