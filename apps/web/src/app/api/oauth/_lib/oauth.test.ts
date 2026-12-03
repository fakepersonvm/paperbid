import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { approve, clientCredentials, consentPage, issue, metadata, oauthAuthenticated, OAuthError, parseAuthorize, registerClient, tokenGrant, verify } from "./oauth.ts";
import { compatAuth } from "../../compat/_lib/compat.ts";
import { metaOAuthAlias } from "../../compat/_lib/meta-oauth.ts";

const ENV = { PAPERBID_API_TOKEN: "s3cret-token" };
const codeFrom = (url: string) => new URL(url).searchParams.get("code")!;
const verifier = "a".repeat(20) + "-verifier-" + "b".repeat(20);
const challenge = createHash("sha256").update(verifier).digest("base64url");

test("authorization code + PKCE (S256) -> access and refresh tokens", () => {
  const a = parseAuthorize(new URLSearchParams({ response_type: "code", client_id: "windsor-local", redirect_uri: "https://tool.example/callback", state: "xyz", scope: "ads_read ads_management", code_challenge: challenge, code_challenge_method: "S256" }));
  const back = approve(a, ENV);
  assert.equal(new URL(back).searchParams.get("state"), "xyz");
  const code = codeFrom(back);
  assert.ok(code.startsWith("psac_"));
  assert.throws(() => tokenGrant({ grant_type: "authorization_code", code, redirect_uri: "https://tool.example/callback", code_verifier: "wrong".repeat(10) }, { clientId: "windsor-local", clientSecret: null }, ENV), (e: OAuthError) => e.error === "invalid_grant");
  assert.throws(() => tokenGrant({ grant_type: "authorization_code", code, redirect_uri: "https://evil.example/cb", code_verifier: verifier }, { clientId: "windsor-local", clientSecret: null }, ENV), /redirect_uri/);
  const t = tokenGrant({ grant_type: "authorization_code", code, redirect_uri: "https://tool.example/callback", code_verifier: verifier }, { clientId: "windsor-local", clientSecret: null }, ENV);
  assert.equal(t.token_type, "Bearer");
  assert.equal(t.scope, "ads_read ads_management");
  assert.ok(t.access_token.startsWith("psat_") && t.refresh_token!.startsWith("psrt_"));
  assert.equal(verify(t.access_token, "access", ENV)!.cid, "windsor-local");
  assert.equal(verify(t.access_token, "refresh", ENV), null, "kinds don't mix");
  assert.equal(verify(t.access_token, "access", { PAPERBID_API_TOKEN: "rotated" }), null, "rotating the API token revokes OAuth tokens");
  const r = tokenGrant({ grant_type: "refresh_token", refresh_token: t.refresh_token }, { clientId: null, clientSecret: null }, ENV);
  assert.ok(verify(r.access_token, "access", ENV));
});

test("without PKCE the client must send the API token as client_secret; client_credentials too", () => {
  const a = parseAuthorize(new URLSearchParams({ client_id: "composio", redirect_uri: "https://backend.composio.dev/api/v1/auth-apps/add" }));
  const code = codeFrom(approve(a, ENV));
  assert.throws(() => tokenGrant({ code }, { clientId: "composio", clientSecret: "nope" }, ENV), (e: OAuthError) => e.error === "invalid_client" && e.status === 401);
  assert.ok(tokenGrant({ code }, { clientId: "composio", clientSecret: ENV.PAPERBID_API_TOKEN }, ENV).access_token);
  assert.throws(() => tokenGrant({ grant_type: "client_credentials" }, { clientId: "x", clientSecret: "bad" }, ENV), /client_secret/);
  const basic = clientCredentials(new Headers({ authorization: `Basic ${Buffer.from(`svc:${ENV.PAPERBID_API_TOKEN}`).toString("base64")}` }), {});
  assert.deepEqual(basic, { clientId: "svc", clientSecret: ENV.PAPERBID_API_TOKEN });
  assert.ok(tokenGrant({ grant_type: "client_credentials", scope: "adwords" }, basic, ENV).access_token);
  assert.throws(() => tokenGrant({ grant_type: "password" }, basic, ENV), (e: OAuthError) => e.error === "unsupported_grant_type");
});

test("authorize validation, expiry and metadata", () => {
  assert.throws(() => parseAuthorize(new URLSearchParams({ client_id: "x", redirect_uri: "javascript:alert(1)" })), /redirect_uri/);
  assert.throws(() => parseAuthorize(new URLSearchParams({ client_id: "x", redirect_uri: "https://a.example/cb", response_type: "token" })), (e: OAuthError) => e.error === "unsupported_response_type");
  const expired = issue("access", { cid: "x", scope: "paperbid", ttl: -10 }, ENV).token;
  assert.equal(verify(expired, "access", ENV), null);
  const m = metadata("http://localhost:4100");
  assert.equal(m.token_endpoint, "http://localhost:4100/api/oauth/token");
  assert.deepEqual(m.code_challenge_methods_supported, ["S256", "plain"]);
});

test("OAuth access tokens authenticate REST/MCP (route) and compat calls", () => {
  const prev = process.env.PAPERBID_API_TOKEN;
  process.env.PAPERBID_API_TOKEN = ENV.PAPERBID_API_TOKEN;
  try {
    const t = tokenGrant({ grant_type: "client_credentials" }, { clientId: "svc", clientSecret: ENV.PAPERBID_API_TOKEN }).access_token;
    assert.equal(oauthAuthenticated(new Headers({ authorization: `Bearer ${t}` })), true);
    assert.equal(oauthAuthenticated(new Headers({ authorization: "Bearer psat_forged.sig" })), false);
    assert.equal(compatAuth(new Request("http://localhost/x", { headers: { authorization: `Bearer ${t}` } })), null);
    assert.equal(compatAuth(new Request("http://localhost/x"), t), null, "Graph access_token param");
    assert.equal(compatAuth(new Request("http://localhost/x", { headers: { authorization: "Bearer psat_x.y" } })), "invalid");
  } finally {
    if (prev === undefined) delete process.env.PAPERBID_API_TOKEN;
    else process.env.PAPERBID_API_TOKEN = prev;
  }
});

test("Graph aliases: dialog/oauth redirects, oauth/access_token exchanges, fb_exchange_token is long-lived", async () => {
  const prev = process.env.PAPERBID_API_TOKEN;
  process.env.PAPERBID_API_TOKEN = ENV.PAPERBID_API_TOKEN;
  try {
    const req = new Request("http://localhost:4100/api/compat/meta/v27.0/dialog/oauth?client_id=app&redirect_uri=https://a.example/cb");
    const d = metaOAuthAlias(req, ["dialog", "oauth"], { client_id: "app", redirect_uri: "https://a.example/cb", state: "s1" }, "T")!;
    assert.equal(d.status, 302);
    assert.match(d.headers.get("location")!, /^\/api\/oauth\/authorize\?client_id=app&redirect_uri=.*&state=s1&response_type=code$/);
    const code = codeFrom(approve(parseAuthorize(new URLSearchParams({ client_id: "app", redirect_uri: "https://a.example/cb" }))));
    const ex = metaOAuthAlias(req, ["oauth", "access_token"], { client_id: "app", redirect_uri: "https://a.example/cb", client_secret: ENV.PAPERBID_API_TOKEN, code }, "T")!;
    const body = (await ex.json()) as { access_token: string; token_type: string; expires_in: number };
    assert.equal(body.token_type, "bearer");
    const long = metaOAuthAlias(req, ["oauth", "access_token"], { grant_type: "fb_exchange_token", fb_exchange_token: body.access_token, client_id: "app" }, "T")!;
    assert.equal(((await long.json()) as { expires_in: number }).expires_in, 60 * 86_400);
    const bad = metaOAuthAlias(req, ["oauth", "access_token"], { client_id: "app", code: "psac_bad.sig" }, "T")!;
    assert.equal(bad.status, 400);
    assert.equal(((await bad.json()) as { error: { error_subcode: number } }).error.error_subcode, 36007);
    const dbg = metaOAuthAlias(req, ["debug_token"], { input_token: body.access_token }, "T")!;
    assert.equal(((await dbg.json()) as { data: { is_valid: boolean } }).data.is_valid, true);
    assert.equal(metaOAuthAlias(req, ["me"], {}, "T"), null);
  } finally {
    if (prev === undefined) delete process.env.PAPERBID_API_TOKEN;
    else process.env.PAPERBID_API_TOKEN = prev;
  }
});

test("an authorization code works once (RFC 6749 4.1.2)", () => {
  const a = parseAuthorize(new URLSearchParams({ client_id: "mcp", redirect_uri: "http://127.0.0.1:5000/cb", code_challenge: challenge, code_challenge_method: "S256" }));
  const code = codeFrom(approve(a, ENV));
  const grant = () => tokenGrant({ grant_type: "authorization_code", code, redirect_uri: "http://127.0.0.1:5000/cb", code_verifier: verifier }, { clientId: "mcp", clientSecret: null }, ENV);
  assert.ok(grant().access_token);
  assert.throws(grant, (e: OAuthError) => e.error === "invalid_grant" && /already been used/.test(e.message));
});

test("metadata issuer is the origin the client discovered it from (RFC 8414 3.3), with dynamic registration", () => {
  const m = metadata("http://localhost:4100");
  assert.equal(m.issuer, "http://localhost:4100");
  assert.equal(m.registration_endpoint, "http://localhost:4100/api/oauth/register");
  const r = registerClient({ client_name: "Claude Desktop", redirect_uris: ["http://127.0.0.1:33418/callback"] });
  assert.match(r.client_id, /^claude-desktop-[0-9a-f]{12}$/);
  assert.equal(r.token_endpoint_auth_method, "none");
  assert.deepEqual(r.redirect_uris, ["http://127.0.0.1:33418/callback"]);
  assert.throws(() => registerClient({ redirect_uris: [] }), (e: OAuthError) => e.error === "invalid_redirect_uri");
  assert.throws(() => registerClient({ redirect_uris: ["javascript:alert(1)"] }), (e: OAuthError) => e.error === "invalid_redirect_uri");
  assert.throws(() => registerClient({ redirect_uris: ["https://a.example/cb"], token_endpoint_auth_method: "client_secret_basic" }), (e: OAuthError) => e.error === "invalid_client_metadata");
});

test("the consent page keeps the Origin header on its own form POST (no no-referrer policy)", () => {
  // Under Referrer-Policy no-referrer, browsers send "Origin: null" on the Allow POST and the Origin check refuses it.
  const html = consentPage(parseAuthorize(new URLSearchParams({ client_id: "tool", redirect_uri: "https://tool.example/cb" })), { needsToken: false });
  assert.match(html, /<meta name="referrer" content="same-origin">/);
  assert.doesNotMatch(html, /no-referrer/);
  assert.match(html, /<form method="post"/i);
});
