// OAuth 2.0 authorization endpoint (local, single user). OWNER: api-compat.
//   GET  /api/oauth/authorize?response_type=code&client_id=...&redirect_uri=...&state=...&scope=...
//        [&code_challenge=...&code_challenge_method=S256]   -> consent page
//   POST /api/oauth/authorize (the consent form)              -> 303 to redirect_uri?code=...&state=...
// With PAPERBID_API_TOKEN set, approving needs the UI session (sign-in link) or the token typed into
// the form. route() still applies the Host / Origin / Sec-Fetch-Site checks, so another site can't
// submit the form for you. Codes last 10 minutes; exchange them at /api/oauth/token.
import { accessConfigFromEnv, requestAuthenticated } from "@paperbid/store";
import { timingSafeEqual } from "node:crypto";
import { preflight, route } from "../../v1/_lib/local";
import { approve, consentPage, denyRedirect, OAuthError, parseAuthorize } from "../_lib/oauth";
import { oauthError, readForm } from "../_lib/http";

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' http: https:; frame-ancestors 'none'", "referrer-policy": "same-origin" } });

const redirect = (location: string) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export const GET = route(
  (req) => {
    try {
      const a = parseAuthorize(new URL(req.url).searchParams);
      const cfg = accessConfigFromEnv();
      return html(consentPage(a, { needsToken: !!cfg.token && !requestAuthenticated(req.headers, cfg) }));
    } catch (e) {
      if (e instanceof OAuthError) return html(`<!doctype html><meta charset="utf-8"><title>Paperbid OAuth error</title><p>${e.error}: ${e.message.replace(/</g, "&lt;")}</p>`, 400);
      return oauthError(e);
    }
  },
  // OAuth clients send the user's browser here from their own site (or another localhost port), so
  // the consent page must load on a cross-site navigation. The POST below stays same-origin only.
  { auth: false, navigation: true },
);

export const POST = route(
  async (req) => {
    try {
      const form = await readForm(req);
      const a = parseAuthorize(new URLSearchParams(form));
      if (form.decision !== "allow") return redirect(denyRedirect(a));
      const cfg = accessConfigFromEnv();
      if (cfg.token && !requestAuthenticated(req.headers, cfg)) {
        if (!form.api_token || !same(form.api_token, cfg.token)) return html(consentPage(a, { needsToken: true, error: "That API token doesn't match PAPERBID_API_TOKEN." }), 401);
      }
      return redirect(approve(a));
    } catch (e) {
      return oauthError(e);
    }
  },
  { auth: false },
);

export const OPTIONS = preflight;
