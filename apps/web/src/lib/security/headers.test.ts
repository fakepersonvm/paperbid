// Security headers. Pages get a per-request nonce CSP from src/proxy.ts; next.config.ts gives every response
// Referrer-Policy and nosniff, gives non-document responses (API JSON, /.well-known, public files) a fixed
// no-load CSP, and leaves /api/oauth/* to set its own CSP (the consent form must be able to post its redirect
// to an external redirect_uri). Browsers enforce every CSP header they receive, so a page must get exactly one.
import { test } from "node:test";
import assert from "node:assert/strict";
import nextConfig from "../../../next.config.ts";
import { readFileSync } from "node:fs";
import { contentSecurityPolicy, makeNonce } from "./csp.ts";

// proxy.ts imports next/server (not loadable under node --test) and its matcher must stay a literal there,
// so the matcher is read from the source. The proxy wiring itself is covered by tests/e2e/browser/csp.spec.ts.
const PROXY_SRC = readFileSync(new URL("../../proxy.ts", import.meta.url), "utf8");

const directive = (csp: string, name: string) => new RegExp(`(?:^|;\\s*)${name} ([^;]*)`).exec(csp)?.[1] ?? null;

/** next.config `source` patterns as anchored regexes (enough for the patterns this config uses). */
function sourceRegex(source: string): RegExp {
  const body = source
    .replace(/\/:path\*$/, "(?:/.*)?")
    .replace(/:path\((.*)\)$/, "($1)")
    .replace(/\/\.well-known/, "/\\.well-known");
  return new RegExp(`^${body}$`);
}

test("page CSP: nonce plus 'strict-dynamic', no script 'unsafe-inline', no eval outside next dev", () => {
  const csp = contentSecurityPolicy("abc123==");
  const script = directive(csp, "script-src")!;
  assert.match(script, /'nonce-abc123=='/);
  assert.match(script, /'strict-dynamic'/);
  assert.doesNotMatch(script, /'unsafe-inline'|'unsafe-eval'|https?:/);
  for (const d of ["default-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "frame-src 'none'"]) assert.ok(csp.includes(d), d);
  assert.equal(directive(csp, "connect-src"), "'self' https://api.dataforseo.com");
  assert.match(directive(csp, "worker-src")!, /blob:/);
  // style-src can't use a nonce: React style attributes can't carry one, and a listed nonce disables 'unsafe-inline'.
  assert.equal(directive(csp, "style-src"), "'self' 'unsafe-inline'");
  const dev = contentSecurityPolicy("n", { dev: true });
  assert.match(directive(dev, "script-src")!, /'unsafe-eval'/);
  assert.match(directive(dev, "connect-src")!, /ws:/);
});

test("nonces are fresh, 128-bit and base64", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const n = makeNonce();
    assert.match(n, /^[A-Za-z0-9+/]{22}==$/);
    seen.add(n);
  }
  assert.equal(seen.size, 200);
});

test("proxy runs on pages only; API, /.well-known, static files and prefetches skip it", () => {
  const literal = /source:\s*"((?:[^"\\]|\\.)*)"/.exec(PROXY_SRC)![1];
  const re = new RegExp(`^${JSON.parse(`"${literal}"`)}$`);
  for (const p of ["/", "/home", "/meta", "/google/aw/overview", "/meta/adsmanager/manage/campaigns", "/learn/abc", "/apiary", "/no-such-page"]) assert.ok(re.test(p), p);
  for (const p of ["/api", "/api/v1/state", "/api/oauth/authorize", "/_next/static/chunks/a.js", "/_next/image", "/.well-known/oauth-authorization-server", "/favicon.ico", "/icon.svg", "/brands/x.png", "/manifest.webmanifest"]) assert.ok(!re.test(p), p);
  assert.match(PROXY_SRC, /key: "next-router-prefetch"/);
  assert.match(PROXY_SRC, /key: "purpose", value: "prefetch"/);
});

test("next.config: no CSP on pages (the proxy's is the only one), fixed no-load CSP on non-documents, OAuth sets its own", async () => {
  const rules = await nextConfig.headers!();
  const cspRules = rules.filter((r) => r.headers.some((h) => h.key === "Content-Security-Policy"));
  const cspFor = (path: string) => cspRules.filter((r) => sourceRegex(r.source).test(path));
  for (const page of ["/", "/meta", "/google/aw/overview", "/settings"]) assert.deepEqual(cspFor(page), [], page);
  for (const p of ["/api/v1/state", "/api/market/dataforseo", "/.well-known/oauth-protected-resource", "/icon.svg", "/manifest.webmanifest"]) {
    const hit = cspFor(p);
    assert.equal(hit.length, 1, p);
    const v = hit[0].headers.find((h) => h.key === "Content-Security-Policy")!.value;
    assert.match(v, /default-src 'none'/);
    assert.match(v, /frame-ancestors 'none'/);
  }
  assert.deepEqual(cspFor("/api/oauth/authorize"), [], "OAuth routes set their own CSP");
  const all = rules.find((r) => r.source === "/:path*")!;
  assert.ok(all.headers.some((h) => h.key === "Referrer-Policy" && h.value === "no-referrer"));
  assert.ok(all.headers.some((h) => h.key === "X-Content-Type-Options" && h.value === "nosniff"));
});
