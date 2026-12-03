// HTTP helpers shared by the OAuth routes. OWNER: api-compat.
import { readTextLimited } from "@paperbid/store";
import { OAuthError } from "./oauth";

/** Form (application/x-www-form-urlencoded) or JSON body as a flat string map, at most 64 KB. */
export async function readForm(req: Request): Promise<Record<string, string>> {
  const text = await readTextLimited(req, 64 * 1024);
  const out: Record<string, string> = {};
  const put = (k: string, v: unknown) => {
    if (["__proto__", "prototype", "constructor"].includes(k)) return;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  };
  if (!text.trim()) return out;
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    try {
      const body = JSON.parse(text) as unknown;
      if (body && typeof body === "object" && !Array.isArray(body)) for (const [k, v] of Object.entries(body)) put(k, v);
    } catch {
      throw new OAuthError("invalid_request", "Request body is not valid JSON.");
    }
    return out;
  }
  for (const [k, v] of new URLSearchParams(text)) put(k, v);
  return out;
}

/** RFC 6749 section 5.2 error response. */
export function oauthError(e: unknown): Response {
  const err = e instanceof OAuthError ? e : new OAuthError("server_error", (e as Error)?.message ?? "Unexpected error", 500);
  return Response.json({ error: err.error, error_description: err.message }, { status: err.status, headers: { "cache-control": "no-store", pragma: "no-cache", ...(err.status === 401 ? { "www-authenticate": 'Basic realm="paperbid"' } : {}) } });
}
