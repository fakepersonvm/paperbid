// UI sign-in for local mode when PAPERBID_API_TOKEN is set (Jupyter-style). `paperbid serve` prints
//   http://localhost:4100/api/v1/session?token=<PAPERBID_API_TOKEN>
// Opening it swaps the token for an HttpOnly, SameSite=Strict session cookie and redirects to the
// app, so the browser UI can call /api/v1, /api/mcp and /api/compat without the token living in
// page JavaScript. The cookie holds an HMAC of the token, never the token itself.
//   GET    /api/v1/session?token=...&next=/home   -> 303 to `next` (same-origin path) + Set-Cookie
//   POST   /api/v1/session {token}                -> {ok, authenticated} + Set-Cookie
//   GET    /api/v1/session                        -> {authRequired, authenticated}
//   DELETE /api/v1/session                        -> clears the cookie (sign out)
// Host / Origin / Sec-Fetch-Site checks still apply (route()), so a cross-site page can't plant
// or probe a session. Without a token configured there is nothing to sign in to.
import { accessConfigFromEnv, OpError, requestAuthenticated, sessionClearCookie, sessionSetCookie, trustedForwardedProto } from "@paperbid/store";
import { timingSafeEqual } from "node:crypto";
import { apiError, json, preflight, readJsonObject, route } from "../_lib/local";

const matches = (given: string, expected: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Only same-origin absolute paths ("/home"), never "//evil" or "https://...". */
function safeNext(v: string | null): string {
  if (!v || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return "/";
  return v;
}

// X-Forwarded-Proto only counts behind a trusted proxy (PAPERBID_TRUST_PROXY); Next fills it in itself otherwise.
const isHttps = (req: Request) => (trustedForwardedProto(req.headers) ?? new URL(req.url).protocol.replace(":", "")) === "https";

export const GET = route(
  (req) => {
    const cfg = accessConfigFromEnv();
    const url = new URL(req.url);
    const token = url.searchParams.get("token");
    if (token === null) return json({ ok: true, authRequired: !!cfg.token, authenticated: requestAuthenticated(req.headers, cfg) }, 200, { "cache-control": "no-store" });
    if (!cfg.token) return Response.redirect(new URL(safeNext(url.searchParams.get("next")), url), 303);
    if (!matches(token, cfg.token)) return apiError(401, { code: "unauthorized", message: "Invalid API token. Copy the sign-in link `paperbid serve` printed, or check PAPERBID_API_TOKEN." }, { "cache-control": "no-store" });
    return new Response(null, {
      status: 303,
      headers: {
        location: safeNext(url.searchParams.get("next")),
        "set-cookie": sessionSetCookie(cfg.token, { secure: isHttps(req) }),
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
      },
    });
  },
  { auth: false },
);

export const POST = route(
  async (req) => {
    const cfg = accessConfigFromEnv();
    const body = await readJsonObject(req, 16 * 1024);
    if (!cfg.token) return json({ ok: true, authRequired: false, authenticated: true });
    if (typeof body.token !== "string" || !body.token) throw new OpError("invalid_parameter", "Invalid parameter: token is required.", 400, "token");
    if (!matches(body.token, cfg.token)) return apiError(401, { code: "unauthorized", message: "Invalid API token." });
    return json({ ok: true, authRequired: true, authenticated: true }, 200, { "set-cookie": sessionSetCookie(cfg.token, { secure: isHttps(req) }), "cache-control": "no-store" });
  },
  { auth: false },
);

export const DELETE = route(() => json({ ok: true, authenticated: false }, 200, { "set-cookie": sessionClearCookie(), "cache-control": "no-store" }), { auth: false });

export const OPTIONS = preflight;
