// Shared helpers for the platform-compatible endpoints (/api/compat/**). OWNER: api-compat.
//
// These endpoints imitate the real Meta Marketing API and Google Ads API on top of the local Paperbid
// workspace, so they authenticate like those APIs do: a bearer token, `x-api-key`, or (Meta only)
// `access_token` in the query/body; the local web UI's session cookie works too. When
// PAPERBID_API_TOKEN is unset (the default on localhost) any token, or none, is accepted. Host /
// Origin / Sec-Fetch-Site protection comes from route() in ../../v1/_lib/local. Headers such as
// Sec-Fetch-Site are never taken as proof of who is calling.
import { accessConfigFromEnv, MAX_COMPAT_BODY, readBodyLimited, requestAuthenticated, tokenPresented } from "@paperbid/store";
import { oauthAuthenticated } from "../../oauth/_lib/oauth.ts";

export * from "@paperbid/engine/compat";

export { MAX_COMPAT_BODY };

/** Token check for compat routes. Returns null when OK, or a short reason. */
export function compatAuth(req: Request, extraToken?: string | null): "missing" | "invalid" | null {
  const cfg = accessConfigFromEnv();
  if (requestAuthenticated(req.headers, cfg, extraToken) || oauthAuthenticated(req.headers, extraToken)) return null;
  return tokenPresented(req.headers, extraToken) ? "invalid" : "missing";
}

/** Keys that could reach Object.prototype when copied with plain assignment. */
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const put = (out: Record<string, unknown>, k: string, v: unknown) => {
  if (!UNSAFE_KEYS.has(k)) out[k] = v;
};

/** Query string + body (JSON, form or multipart) as one flat param object. Body wins. Bodies are
 * limited to MAX_COMPAT_BODY (8 MB), counted while streaming (413 payload_too_large). */
export async function readParams(req: Request): Promise<Record<string, unknown>> {
  const url = new URL(req.url);
  const out: Record<string, unknown> = {};
  for (const [k, v] of url.searchParams) put(out, k, v);
  if (req.method === "GET" || req.method === "HEAD") return out;
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  const bytes = await readBodyLimited(req, MAX_COMPAT_BODY);
  if (type.includes("multipart/form-data")) {
    const form = await new Response(bytes, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
    for (const [k, v] of form) {
      if (typeof v === "string") put(out, k, v);
      else {
        const buf = Buffer.from(await v.arrayBuffer());
        // Graph image uploads: any file field becomes base64 `bytes` + `name`.
        out.bytes = buf.toString("base64");
        if (out.name === undefined) out.name = v.name || k;
      }
    }
    return out;
  }
  const text = new TextDecoder().decode(bytes);
  if (!text.trim()) return out;
  if (type.includes("application/x-www-form-urlencoded")) {
    for (const [k, v] of new URLSearchParams(text)) put(out, k, v);
    return out;
  }
  try {
    const body = JSON.parse(text) as unknown;
    if (body && typeof body === "object" && !Array.isArray(body)) for (const [k, v] of Object.entries(body as Record<string, unknown>)) put(out, k, v);
  } catch {
    // Graph SDKs sometimes send form bodies without a content type.
    for (const [k, v] of new URLSearchParams(text)) put(out, k, v);
  }
  return out;
}

/** Body as JSON (Google Ads REST), at most MAX_COMPAT_BODY. Empty -> {}. Invalid JSON -> null. */
export async function readJsonBody(req: Request): Promise<unknown> {
  if (req.method === "GET") return {};
  const text = new TextDecoder().decode(await readBodyLimited(req, MAX_COMPAT_BODY));
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function workspaceFrom(req: Request, params?: Record<string, unknown>): { workspaceId?: string } {
  const id = req.headers.get("x-paperbid-workspace") ?? (typeof params?.workspace === "string" ? params.workspace : null) ?? new URL(req.url).searchParams.get("workspace");
  return id ? { workspaceId: id } : {};
}

// ---------------------------------------------------------------- CSV safety

const FORMULA_START = /^[=+\-@\t\r]/;
const NUMERIC = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?%?$/i;

/** Neutralize spreadsheet formulas in text cells (numbers, and numeric strings such as "-12.5", stay raw). */
export function csvSafeRows<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.map((r) => {
    let copy: Record<string, unknown> | null = null;
    for (const [k, v] of Object.entries(r)) {
      if (typeof v === "string" && FORMULA_START.test(v) && !NUMERIC.test(v.trim())) {
        copy ??= { ...r };
        copy[k] = `'${v}`;
      }
    }
    return (copy ?? r) as T;
  });
}
