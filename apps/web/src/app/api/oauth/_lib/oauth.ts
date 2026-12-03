// Local OAuth 2.0 authorization server for tools that only know how to connect through OAuth
// (Windsor-style connectors, Composio, MCP clients, Graph or Google Ads SDK samples). OWNER: api-compat.
//
// It is OAuth-shaped, not a real identity provider: there is one local user (you), "client_id" is any
// label the tool picks, and the issued tokens are stateless and signed (HMAC-SHA256):
//   - with PAPERBID_API_TOKEN set, the signing key is derived from that token, so tokens survive
//     restarts and rotating the API token revokes every OAuth token;
//   - without it (the localhost default, where any token is accepted anyway) the key is random per
//     server process.
// Flows: authorization code (+ PKCE S256/plain, RFC 7636), refresh token, client credentials
// (client_secret = PAPERBID_API_TOKEN), and Meta's token exchange (fb_exchange_token).
// Endpoints live in app/api/oauth/* and app/api/compat/meta/... (Graph aliases). See docs/integrations.md.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export type TokenKind = "code" | "access" | "refresh";
const PREFIX: Record<TokenKind, string> = { code: "psac_", access: "psat_", refresh: "psrt_" };

export const ACCESS_TOKEN_TTL_S = 3600;
/** Meta long-lived user tokens last about 60 days. */
export const LONG_LIVED_TTL_S = 60 * 86_400;
export const REFRESH_TOKEN_TTL_S = 365 * 86_400;
export const CODE_TTL_S = 600;

export const SCOPES = ["ads_read", "ads_management", "business_management", "leads_retrieval", "adwords", "paperbid"] as const;

export interface TokenClaims {
  /** Client id the tool registered with (free text label, shown in Activity / consent). */
  cid: string;
  scope: string;
  /** Expiry, unix seconds. */
  exp: number;
  /** Issued at, unix seconds. */
  iat: number;
  /** Authorization codes only: redirect URI and PKCE challenge they were issued for. */
  ru?: string;
  cc?: string;
  ccm?: "S256" | "plain";
  /** Random id so two tokens issued in the same second differ. */
  jti: string;
}

const g = globalThis as unknown as { __paperbidOauthKey?: Buffer; __paperbidUsedCodes?: Map<string, number> };

/** Authorization codes already exchanged (jti -> expiry, unix seconds), for this server process.
 * RFC 6749 section 4.1.2: a code must not be used more than once. Codes are stateless and signed,
 * so a replay is only caught here; entries are dropped once the code would have expired anyway. */
const usedCodes = (g.__paperbidUsedCodes ??= new Map<string, number>());

/** Record a code as used. Returns false when it was already used. */
export function consumeCode(c: TokenClaims): boolean {
  const t = now();
  for (const [k, exp] of usedCodes) if (exp < t) usedCodes.delete(k);
  if (usedCodes.has(c.jti)) return false;
  usedCodes.set(c.jti, c.exp);
  return true;
}

function signingKey(env: Record<string, string | undefined> = process.env): Buffer {
  const token = env.PAPERBID_API_TOKEN?.trim();
  if (token) return createHmac("sha256", token).update("paperbid-oauth-v1").digest();
  return (g.__paperbidOauthKey ??= randomBytes(32));
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);

export function issue(kind: TokenKind, claims: Omit<TokenClaims, "iat" | "jti" | "exp"> & { ttl: number }, env?: Record<string, string | undefined>): { token: string; claims: TokenClaims } {
  const { ttl, ...rest } = claims;
  const iat = now();
  const full: TokenClaims = { ...rest, iat, exp: iat + ttl, jti: randomBytes(9).toString("base64url") };
  const body = `${PREFIX[kind]}${b64(JSON.stringify(full))}`;
  const sig = createHmac("sha256", signingKey(env)).update(body).digest("base64url");
  return { token: `${body}.${sig}`, claims: full };
}

/** Verify a token of the given kind. Returns its claims, or null (bad signature, wrong kind, expired). */
export function verify(token: string | null | undefined, kind: TokenKind, env?: Record<string, string | undefined>): TokenClaims | null {
  if (!token || !token.startsWith(PREFIX[kind])) return null;
  const dot = token.lastIndexOf(".");
  if (dot < 0) return null;
  const body = token.slice(0, dot);
  const sig = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(createHmac("sha256", signingKey(env)).update(body).digest("base64url"));
  if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body.slice(PREFIX[kind].length), "base64url").toString("utf8")) as TokenClaims;
    if (typeof claims.exp !== "number" || claims.exp < now()) return null;
    return claims;
  } catch {
    return null;
  }
}

/** True when the request presents a valid Paperbid OAuth access token (Bearer, X-API-Key or Graph access_token). */
export function oauthAuthenticated(headers: { get(name: string): string | null }, extraToken?: string | null): boolean {
  const auth = headers.get("authorization");
  const bearer = auth && /^bearer\s+/i.test(auth) ? auth.replace(/^bearer\s+/i, "").trim() : null;
  const candidate = bearer || headers.get("x-api-key")?.trim() || extraToken || null;
  return !!verify(candidate, "access");
}

export function pkceMatches(verifier: string, challenge: string, method: "S256" | "plain"): boolean {
  const got = method === "S256" ? createHash("sha256").update(verifier).digest("base64url") : verifier;
  const a = Buffer.from(got);
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

export class OAuthError extends Error {
  readonly error: string;
  readonly status: number;
  constructor(error: string, description: string, status = 400) {
    super(description);
    this.error = error;
    this.status = status;
  }
}

const secretMatches = (given: unknown, env: Record<string, string | undefined>) => {
  const token = env.PAPERBID_API_TOKEN?.trim();
  if (!token) return true;
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Redirect URIs we hand codes to: http(s) only, no fragments. Loopback http is fine (RFC 8252). */
export function validRedirectUri(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 2000) return false;
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.hash;
  } catch {
    return false;
  }
}

export function normalizeScope(v: unknown): string {
  const list = String(v ?? "").split(/[\s,]+/).filter(Boolean);
  return [...new Set(list.length ? list : ["paperbid"])].join(" ");
}

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  state: string | null;
  scope: string;
  codeChallenge: string | null;
  codeChallengeMethod: "S256" | "plain";
}

/** Validate authorize parameters (query of GET /authorize, or the consent form). */
export function parseAuthorize(p: URLSearchParams): AuthorizeRequest {
  const responseType = p.get("response_type") ?? "code";
  if (responseType !== "code") throw new OAuthError("unsupported_response_type", "Only response_type=code is supported.");
  const clientId = p.get("client_id")?.trim();
  if (!clientId || clientId.length > 200) throw new OAuthError("invalid_request", "client_id is required (any name for the tool, at most 200 characters).");
  const redirectUri = p.get("redirect_uri");
  if (!validRedirectUri(redirectUri)) throw new OAuthError("invalid_request", "redirect_uri must be an http(s) URL without a fragment.");
  const method = (p.get("code_challenge_method") ?? "plain") as "S256" | "plain";
  if (method !== "S256" && method !== "plain") throw new OAuthError("invalid_request", "code_challenge_method must be S256 or plain.");
  const cc = p.get("code_challenge");
  if (cc !== null && !/^[A-Za-z0-9._~-]{43,128}$/.test(cc)) throw new OAuthError("invalid_request", "code_challenge must be 43-128 characters (RFC 7636).");
  return { clientId, redirectUri, state: p.get("state"), scope: normalizeScope(p.get("scope")), codeChallenge: cc, codeChallengeMethod: method };
}

/** Approve: the URL to send the browser back to, with a one-time code. */
export function approve(a: AuthorizeRequest, env: Record<string, string | undefined> = process.env): string {
  const { token } = issue("code", { cid: a.clientId, scope: a.scope, ru: a.redirectUri, ...(a.codeChallenge ? { cc: a.codeChallenge, ccm: a.codeChallengeMethod } : {}), ttl: CODE_TTL_S }, env);
  const u = new URL(a.redirectUri);
  u.searchParams.set("code", token);
  if (a.state !== null) u.searchParams.set("state", a.state);
  return u.toString();
}

export function denyRedirect(a: AuthorizeRequest): string {
  const u = new URL(a.redirectUri);
  u.searchParams.set("error", "access_denied");
  u.searchParams.set("error_description", "The Paperbid user declined access.");
  if (a.state !== null) u.searchParams.set("state", a.state);
  return u.toString();
}

export interface TokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token?: string;
  scope: string;
}

function tokens(cid: string, scope: string, env: Record<string, string | undefined>, opts: { refresh: boolean; ttl?: number }): TokenResponse {
  const ttl = opts.ttl ?? ACCESS_TOKEN_TTL_S;
  const access = issue("access", { cid, scope, ttl }, env).token;
  const out: TokenResponse = { access_token: access, token_type: "Bearer", expires_in: ttl, scope };
  if (opts.refresh) out.refresh_token = issue("refresh", { cid, scope, ttl: REFRESH_TOKEN_TTL_S }, env).token;
  return out;
}

/** Client credentials from HTTP Basic auth (RFC 6749 2.3.1) merged with body params. */
export function clientCredentials(headers: { get(name: string): string | null }, p: Record<string, unknown>): { clientId: string | null; clientSecret: string | null } {
  const auth = headers.get("authorization");
  if (auth && /^basic\s+/i.test(auth)) {
    try {
      const raw = Buffer.from(auth.replace(/^basic\s+/i, ""), "base64").toString("utf8");
      const i = raw.indexOf(":");
      if (i >= 0) return { clientId: decodeURIComponent(raw.slice(0, i)), clientSecret: decodeURIComponent(raw.slice(i + 1)) };
    } catch {
      // fall through to body params
    }
  }
  return { clientId: typeof p.client_id === "string" ? p.client_id : null, clientSecret: typeof p.client_secret === "string" ? p.client_secret : null };
}

/** POST /token: authorization_code, refresh_token, client_credentials, or Meta's fb_exchange_token. */
export function tokenGrant(p: Record<string, unknown>, creds: { clientId: string | null; clientSecret: string | null }, env: Record<string, string | undefined> = process.env): TokenResponse {
  const grant = typeof p.grant_type === "string" ? p.grant_type : p.code !== undefined ? "authorization_code" : "";
  switch (grant) {
    case "authorization_code": {
      const c = verify(typeof p.code === "string" ? p.code : null, "code", env);
      if (!c) throw new OAuthError("invalid_grant", "The authorization code is invalid or expired (codes last 10 minutes).");
      if (creds.clientId && creds.clientId !== c.cid) throw new OAuthError("invalid_grant", "The code was issued to a different client_id.");
      if (p.redirect_uri !== undefined && p.redirect_uri !== c.ru) throw new OAuthError("invalid_grant", "redirect_uri doesn't match the one used to get the code.");
      if (c.cc) {
        if (typeof p.code_verifier !== "string") throw new OAuthError("invalid_grant", "code_verifier is required (PKCE).");
        if (!pkceMatches(p.code_verifier, c.cc, c.ccm ?? "plain")) throw new OAuthError("invalid_grant", "code_verifier doesn't match the code_challenge.");
      } else if (!secretMatches(creds.clientSecret, env)) {
        // Without PKCE the client must authenticate; the only secret Paperbid knows is the API token.
        throw new OAuthError("invalid_client", "Without PKCE, send client_secret = your PAPERBID_API_TOKEN.", 401);
      }
      if (!consumeCode(c)) throw new OAuthError("invalid_grant", "The authorization code has already been used. Start the authorization again.");
      return tokens(c.cid, c.scope, env, { refresh: true });
    }
    case "refresh_token": {
      const r = verify(typeof p.refresh_token === "string" ? p.refresh_token : null, "refresh", env);
      if (!r) throw new OAuthError("invalid_grant", "The refresh token is invalid or expired.");
      if (creds.clientId && creds.clientId !== r.cid) throw new OAuthError("invalid_grant", "The refresh token was issued to a different client_id.");
      return tokens(r.cid, r.scope, env, { refresh: false });
    }
    case "client_credentials": {
      if (!env.PAPERBID_API_TOKEN?.trim()) {
        return tokens(creds.clientId ?? "client", normalizeScope(p.scope), env, { refresh: false });
      }
      if (!secretMatches(creds.clientSecret, env)) throw new OAuthError("invalid_client", "client_secret must be your PAPERBID_API_TOKEN.", 401);
      return tokens(creds.clientId ?? "client", normalizeScope(p.scope), env, { refresh: false });
    }
    case "fb_exchange_token": {
      const a = verify(typeof p.fb_exchange_token === "string" ? p.fb_exchange_token : null, "access", env);
      if (!a) throw new OAuthError("invalid_grant", "fb_exchange_token must be a valid Paperbid access token.");
      return tokens(a.cid, a.scope, env, { refresh: false, ttl: LONG_LIVED_TTL_S });
    }
  }
  throw new OAuthError("unsupported_grant_type", "grant_type must be authorization_code, refresh_token, client_credentials or fb_exchange_token.");
}

/** RFC 8414 authorization server metadata, for tools that discover endpoints. It is served at
 * /.well-known/oauth-authorization-server (and /api/oauth/metadata), and the protected resource
 * document lists the bare origin as the authorization server, so the issuer is the origin: RFC 8414
 * section 3.3 requires it to equal the identifier the client used to build the well-known URL. */
export function metadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    introspection_endpoint: `${origin}/api/oauth/introspect`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token", "client_credentials", "fb_exchange_token"],
    code_challenge_methods_supported: ["S256", "plain"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: [...SCOPES],
    service_documentation: "https://github.com/fakepersonvm/paperbid/blob/main/docs/integrations.md#oauth",
  };
}

export interface ClientRegistration {
  client_id: string;
  client_id_issued_at: number;
  client_name?: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: "none";
}

/** RFC 7591 dynamic client registration, for MCP clients without a preconfigured client_id.
 * Paperbid has one local user and client_id is a free label, so nothing is stored: the client gets a
 * public client id (PKCE, no secret) derived from its name plus a random suffix. */
export function registerClient(p: Record<string, unknown>): ClientRegistration {
  const uris = Array.isArray(p.redirect_uris) ? p.redirect_uris : [];
  if (!uris.length) throw new OAuthError("invalid_redirect_uri", "redirect_uris must list at least one http(s) URL.");
  for (const u of uris) if (!validRedirectUri(u)) throw new OAuthError("invalid_redirect_uri", `Redirect URI ${String(u).slice(0, 200)} must be an http(s) URL without a fragment.`);
  const method = p.token_endpoint_auth_method ?? "none";
  if (method !== "none") throw new OAuthError("invalid_client_metadata", "Only public clients are registered (token_endpoint_auth_method none, with PKCE). For a confidential client, use client_secret = PAPERBID_API_TOKEN without registering.");
  const name = typeof p.client_name === "string" ? p.client_name.trim().slice(0, 120) : "";
  const slug = (name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "client").slice(0, 60);
  return {
    client_id: `${slug}-${randomBytes(6).toString("hex")}`,
    client_id_issued_at: now(),
    ...(name ? { client_name: name } : {}),
    redirect_uris: uris as string[],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Consent page. `needsToken`: an API token is configured and the browser isn't signed in.
 * Referrer policy is same-origin, not no-referrer: under no-referrer a browser serializes the form POST's Origin as
 * "null" (Fetch, "serializing a request origin"), and the Origin check then refuses the user's own Allow click.
 * same-origin still sends no Referer to the tool's site. */
export function consentPage(a: AuthorizeRequest, opts: { needsToken: boolean; error?: string }): string {
  const host = new URL(a.redirectUri).host;
  const hidden = (n: string, v: string | null) => (v === null ? "" : `<input type="hidden" name="${n}" value="${esc(v)}">`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="same-origin"><title>Connect to Paperbid</title>
<style>:root{color-scheme:light dark}body{font:15px/1.5 system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 16px;background:Canvas;color:CanvasText}
.card{border:1px solid GrayText;border-radius:12px;padding:1.25rem}code{word-break:break-all}button{font:inherit;padding:.5rem 1rem;border-radius:8px;border:1px solid GrayText;cursor:pointer}
.primary{background:#1a56db;color:#fff;border-color:#1a56db}.err{color:#b91c1c}input[type=password]{width:100%;font:inherit;padding:.4rem;box-sizing:border-box}</style></head>
<body><div class="card"><h1 style="font-size:1.2rem;margin-top:0">Connect a tool to Paperbid</h1>
<p><strong>${esc(a.clientId)}</strong> wants access to your local Paperbid workspaces (paper money only).</p>
<p>Scopes: <code>${esc(a.scope)}</code><br>It will be sent back to <code>${esc(host)}</code>.</p>
${opts.error ? `<p class="err">${esc(opts.error)}</p>` : ""}
<form method="post" action="/api/oauth/authorize">
${hidden("response_type", "code")}${hidden("client_id", a.clientId)}${hidden("redirect_uri", a.redirectUri)}${hidden("state", a.state)}${hidden("scope", a.scope)}${hidden("code_challenge", a.codeChallenge)}${a.codeChallenge ? hidden("code_challenge_method", a.codeChallengeMethod) : ""}
${opts.needsToken ? `<p><label>Paperbid API token (PAPERBID_API_TOKEN)<br><input type="password" name="api_token" autocomplete="off" required></label></p>` : ""}
<p style="display:flex;gap:.5rem"><button class="primary" type="submit" name="decision" value="allow">Allow</button><button type="submit" name="decision" value="deny">Deny</button></p>
</form><p style="font-size:.85rem">Simulated platform. Not affiliated with Meta or Google.</p></div></body></html>`;
}
