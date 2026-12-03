// Access control for the local HTTP surfaces (REST API under /api/v1, the MCP endpoint at /api/mcp,
// the compat endpoints under /api/compat, and `paperbid mcp --http`). Local mode binds to
// 127.0.0.1, but a local server is still reachable from web pages the user visits (CSRF, DNS
// rebinding), and anything sent by a non-browser client can be forged. So:
//   0. Bind address (when the transport knows it): without a token, a server listening on anything
//      but loopback (0.0.0.0, ::, a LAN IP) refuses every request. `paperbid serve` and
//      `paperbid mcp --http` also refuse to start that way (assertSafeBind).
//   1. Host check (always): only loopback Host names, plus PAPERBID_ALLOWED_HOSTS when a token is
//      set. This stays on when a token is set, so DNS rebinding (attacker.example -> 127.0.0.1)
//      never works. ("*" in PAPERBID_ALLOWED_HOSTS disables it, and is only honored with a token.)
//   2. Remote address: without a token only loopback peers are served, whatever Host header they
//      send. The socket address (node:http, or the web app's per-request stamp) is the only source
//      that can admit a request. X-Forwarded-For, X-Real-IP and Forwarded are client-controlled, so
//      unless PAPERBID_TRUST_PROXY is set they can only refuse one (any non-loopback entry means a
//      proxy on this machine may be relaying another device), never admit it. With
//      PAPERBID_TRUST_PROXY=<hops> (1 = "true") the client address is the entry your proxy appended
//      (that many from the right of X-Forwarded-For), and entries to its left are ignored.
//   3. Origin check: a request carrying an Origin must be same-origin, a loopback origin, or listed
//      in PAPERBID_CORS_ORIGINS ("*" allows any). A browser request marked
//      `Sec-Fetch-Site: cross-site` / `same-site` without an allowed Origin is refused too
//      (blocks <img>/link/navigation CSRF, which sends no Origin).
//   4. Optional token: set PAPERBID_API_TOKEN and every request needs `Authorization: Bearer
//      <token>`, `X-API-Key: <token>`, or the HttpOnly SameSite=Strict session cookie that
//      GET /api/v1/session?token=... sets for the local web UI (Jupyter-style sign-in link printed
//      by `paperbid serve`). Sec-Fetch-Site is never treated as proof of anything: any client can
//      send it. Only routes that opt out (health, openapi.json, the sign-in route) skip the token.
// Env: PAPERBID_API_TOKEN, PAPERBID_CORS_ORIGINS (comma list), PAPERBID_ALLOWED_HOSTS (comma list),
// PAPERBID_TRUST_PROXY (hops of reverse proxies you run in front of Paperbid; unset = trust none).

import { createHmac, timingSafeEqual } from "node:crypto";
import type { SimError } from "@paperbid/engine";

export interface AccessConfig {
  token: string | null;
  /** Extra allowed origins, or "*" for any. Loopback origins are always allowed. */
  origins: string[] | "*";
  /** Extra allowed Host names (without port), e.g. a LAN or tunnel name. Only honored with a token.
   * "*" = any (token required). */
  hosts: string[];
  /** Reverse proxy hops whose forwarding headers are trusted (PAPERBID_TRUST_PROXY). 0 / absent = none. */
  trustProxy?: number;
}

/** PAPERBID_TRUST_PROXY: unset, "", "0", "false", "no", "off" -> 0; "1", "true", "yes", "on" -> 1; "2" -> 2.
 * Anything else trusts nothing (fail closed); `strict` throws instead (used at server start). */
export function parseTrustProxy(v: string | undefined, strict = false): number {
  const t = (v ?? "").trim().toLowerCase();
  if (!t || ["0", "false", "no", "off"].includes(t)) return 0;
  if (["true", "yes", "on"].includes(t)) return 1;
  const n = Number(t);
  if (Number.isInteger(n) && n > 0 && n <= 10) return n;
  if (strict) throw new Error(`PAPERBID_TRUST_PROXY must be the number of reverse proxies in front of Paperbid (1-10) or true/false, not "${v}".`);
  return 0;
}

const list = (v: string | undefined) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);

export function accessConfigFromEnv(env: Record<string, string | undefined> = process.env): AccessConfig {
  const origins = list(env.PAPERBID_CORS_ORIGINS);
  return {
    token: env.PAPERBID_API_TOKEN?.trim() || null,
    origins: origins.includes("*") ? "*" : origins.map((o) => o.replace(/\/$/, "")),
    hosts: list(env.PAPERBID_ALLOWED_HOSTS).map((h) => hostnameOf(h)),
    trustProxy: parseTrustProxy(env.PAPERBID_TRUST_PROXY),
  };
}

// 0.0.0.0 is deliberately NOT loopback: it is the "any interface" bind address, and browsers
// historically routed requests for it to local services ("0.0.0.0 day").
const LOOPBACK_NAMES = new Set(["localhost", "[::1]", "::1"]);
const isIpv4Loopback = (h: string) => /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);

/** Host names that always resolve to this machine (localhost, *.localhost, 127.0.0.0/8, ::1). */
export const isLoopbackHost = (hostname: string): boolean => {
  const h = hostname.trim().toLowerCase();
  return LOOPBACK_NAMES.has(h) || h.endsWith(".localhost") || isIpv4Loopback(h);
};

/** Socket peer addresses on the loopback interface (127.0.0.0/8, ::1, IPv4-mapped ::ffff:127.x). */
export function isLoopbackAddress(addr: string | null | undefined): boolean {
  if (!addr) return false;
  const a = addr.trim().toLowerCase();
  if (a === "::1" || a === "0:0:0:0:0:0:0:1") return true;
  const v4 = a.startsWith("::ffff:") ? a.slice(7) : a;
  return isIpv4Loopback(v4);
}

/** Interfaces that are safe to bind without a token (loopback only; never 0.0.0.0 or ::). */
export const isLoopbackBindHost = (host: string): boolean => {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "::1" || isIpv4Loopback(h);
};

/** Throws when binding `host` would expose the API without a token. Used by `paperbid serve` and
 * `paperbid mcp --http`. */
export function assertSafeBind(host: string, env: Record<string, string | undefined> = process.env): void {
  parseTrustProxy(env.PAPERBID_TRUST_PROXY, true);
  if (isLoopbackBindHost(host)) return;
  if (env.PAPERBID_API_TOKEN?.trim()) return;
  throw new Error(
    `Set PAPERBID_API_TOKEN to bind ${host}. Without a token Paperbid only listens on 127.0.0.1, because anyone who can reach the port could change your workspace. Example: PAPERBID_API_TOKEN=$(openssl rand -hex 24) and add the name clients use to PAPERBID_ALLOWED_HOSTS.`,
  );
}

// ---------------------------------------------------------------- forwarding headers

/** Strip brackets, quotes and a port from one forwarded address ("[::1]:443", "\"1.2.3.4:80\""). */
function bareAddress(v: string): string {
  let a = v.trim().replace(/^"|"$/g, "").trim();
  if (a.startsWith("[")) return a.slice(1, a.indexOf("]") > 0 ? a.indexOf("]") : undefined);
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(a)) a = a.slice(0, a.lastIndexOf(":"));
  return a;
}

/** Client addresses claimed by forwarding headers, left (original client) to right (nearest proxy):
 * X-Forwarded-For, then Forwarded `for=`, then X-Real-IP. Unknown / obfuscated entries ("unknown",
 * "_hidden") come back as written, so they never count as loopback. */
export function forwardedAddresses(headers: HeaderBag): { xff: string[]; forwarded: string[]; realIp: string | null } {
  const xff = (headers.get("x-forwarded-for") ?? "").split(",").map(bareAddress).filter(Boolean);
  const forwarded: string[] = [];
  for (const element of (headers.get("forwarded") ?? "").split(","))
    for (const pair of element.split(";")) {
      const i = pair.indexOf("=");
      if (i > 0 && pair.slice(0, i).trim().toLowerCase() === "for") forwarded.push(bareAddress(pair.slice(i + 1)));
    }
  const realIp = headers.get("x-real-ip");
  return { xff, forwarded: forwarded.filter(Boolean), realIp: realIp ? bareAddress(realIp) || null : null };
}

/** The client address a trusted proxy chain reports: the entry `hops` from the right of the list
 * (what the outermost proxy you run appended), or null without forwarding headers. */
export function trustedForwardedClient(headers: HeaderBag, hops: number): string | null {
  if (hops <= 0) return null;
  const { xff, forwarded, realIp } = forwardedAddresses(headers);
  const chain = xff.length ? xff : forwarded;
  if (chain.length) return chain[Math.max(0, chain.length - hops)]!;
  return realIp;
}

/** Forwarded proto / host, only when PAPERBID_TRUST_PROXY is set (otherwise any client could claim
 * https or another host). */
export function trustedForwardedProto(headers: HeaderBag, cfg: AccessConfig = accessConfigFromEnv()): string | null {
  if (!cfg.trustProxy) return null;
  const v = headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  return v === "https" || v === "http" ? v : null;
}

export function trustedForwardedHost(headers: HeaderBag, cfg: AccessConfig = accessConfigFromEnv()): string | null {
  if (!cfg.trustProxy) return null;
  return headers.get("x-forwarded-host")?.split(",")[0]?.trim() || null;
}

function hostnameOf(hostHeader: string): string {
  const h = hostHeader.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0];
}

export interface HeaderBag {
  get(name: string): string | null;
}

export type AccessResult =
  | { ok: true; corsOrigin: string | null; authenticated: boolean }
  | { ok: false; status: number; error: SimError; corsOrigin: string | null };

function originAllowed(origin: string, host: string | null, cfg: AccessConfig): boolean {
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (host && u.host.toLowerCase() === host.toLowerCase()) return true; // same-origin (Host already checked)
  if (isLoopbackHost(u.hostname)) return true;
  if (cfg.origins === "*") return true;
  return cfg.origins.includes(origin.replace(/\/$/, ""));
}

function tokenMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function presentedToken(headers: HeaderBag): string | null {
  const auth = headers.get("authorization");
  if (auth && /^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim() || null;
  return headers.get("x-api-key")?.trim() || null;
}

// ---------------------------------------------------------------- UI session cookie

/** HttpOnly cookie the local web UI authenticates with when PAPERBID_API_TOKEN is set. */
export const SESSION_COOKIE = "paperbid_session";

/** Cookie value for a token: an HMAC, so the cookie never contains the token itself, and a new
 * token invalidates every old session. Stateless, so sessions survive server restarts. */
export const sessionCookieValue = (token: string): string => createHmac("sha256", token).update("paperbid-ui-session-v1").digest("base64url");

/** Set-Cookie header value for a UI session (SameSite=Strict: never sent on cross-site requests). */
export function sessionSetCookie(token: string, opts: { secure?: boolean; maxAgeDays?: number } = {}): string {
  const maxAge = Math.round((opts.maxAgeDays ?? 30) * 86_400);
  return `${SESSION_COOKIE}=${sessionCookieValue(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${opts.secure ? "; Secure" : ""}`;
}

/** Set-Cookie header value that clears the UI session. */
export const sessionClearCookie = (): string => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;

function cookieValue(headers: HeaderBag, name: string): string | null {
  const raw = headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** True when the request carries the token (header, extra token such as Graph's access_token, or
 * the UI session cookie). Always true when no token is configured. */
export function requestAuthenticated(headers: HeaderBag, cfg: AccessConfig = accessConfigFromEnv(), extraToken?: string | null): boolean {
  if (!cfg.token) return true;
  const given = presentedToken(headers) ?? (extraToken || null);
  if (given && tokenMatches(given, cfg.token)) return true;
  const cookie = cookieValue(headers, SESSION_COOKIE);
  return !!cookie && tokenMatches(cookie, sessionCookieValue(cfg.token));
}

/** Token presented but wrong (vs missing), for error messages. */
export const tokenPresented = (headers: HeaderBag, extraToken?: string | null): boolean =>
  !!(presentedToken(headers) ?? extraToken) || !!cookieValue(headers, SESSION_COOKIE);

export interface CheckOptions {
  /** false skips the token (health checks, OpenAPI document, CORS preflight, sign-in route). */
  requireAuth?: boolean;
  /** Socket peer address, when the transport knows it (node:http, or the web app's stamp). Never
   * pass a value read from a request header here. */
  remoteAddress?: string | null;
  /** Address the server socket is bound to, when the transport knows it ("0.0.0.0", "::", "127.0.0.1"). */
  bindAddress?: string | null;
  /** Let a top-level browser navigation through the cross-site Fetch Metadata check (a GET with
   * Sec-Fetch-Mode: navigate, Sec-Fetch-Dest: document and no Origin header). Only for pages a
   * tool sends the user's browser to, such as the OAuth consent page. The caller must only set it
   * for GET requests: a cross-site form POST is also a navigation, and stays refused. */
  allowNavigation?: boolean;
}

/** True for a top-level document navigation (a link, a redirect, a typed URL) without an Origin. */
export function isTopLevelNavigation(headers: HeaderBag): boolean {
  if (headers.get("origin")) return false;
  const mode = headers.get("sec-fetch-mode")?.toLowerCase();
  const dest = headers.get("sec-fetch-dest")?.toLowerCase();
  return mode === "navigate" && (dest === undefined || dest === "document");
}

const UNAUTHORIZED_HINT =
  "Send `Authorization: Bearer <PAPERBID_API_TOKEN>`. In the web UI, open the sign-in link `paperbid serve` printed (http://localhost:4100/api/v1/session?token=...).";

/** Check one request. */
export function checkAccess(headers: HeaderBag, cfg: AccessConfig = accessConfigFromEnv(), opts: CheckOptions = {}): AccessResult {
  const host = headers.get("host");
  const origin = headers.get("origin");
  const anyHost = cfg.hosts.includes("*") && !!cfg.token;

  // 0. Bind address: without a token, a server reachable from other devices serves nothing.
  if (!cfg.token && opts.bindAddress && !isLoopbackAddress(opts.bindAddress) && opts.bindAddress.toLowerCase() !== "localhost")
    return {
      ok: false,
      status: 403,
      corsOrigin: null,
      error: {
        code: "unsafe_bind",
        message: `Paperbid is listening on ${opts.bindAddress} without PAPERBID_API_TOKEN, so it refuses every request: anyone who can reach the port could change your workspace. Restart with \`paperbid serve\` (or \`npm start\`, both bind 127.0.0.1), or set PAPERBID_API_TOKEN to serve other devices.`,
      },
    };

  // 1. Host allow-list (DNS rebinding). Applies with and without a token; extra names need a token.
  if (!anyHost) {
    const hn = host ? hostnameOf(host) : "";
    if (!hn || (!isLoopbackHost(hn) && !(cfg.token && cfg.hosts.includes(hn))))
      return {
        ok: false,
        status: 403,
        corsOrigin: null,
        error: {
          code: "forbidden_host",
          message: !hn
            ? "Requests without a Host header are refused."
            : cfg.hosts.includes(hn)
              ? `Requests for host "${hn}" are refused: PAPERBID_ALLOWED_HOSTS lists it, but names other than localhost are only served when PAPERBID_API_TOKEN is set.`
              : `Requests for host "${hn}" are refused. Paperbid's local API answers on localhost; to use another name (LAN, tunnel), set PAPERBID_API_TOKEN and add the name to PAPERBID_ALLOWED_HOSTS.`,
        },
      };
  }

  // 2. Peer address: without a token, only this machine may talk to the server.
  if (!cfg.token) {
    const refuse: AccessResult = {
      ok: false,
      status: 403,
      corsOrigin: null,
      error: { code: "forbidden_host", message: "Paperbid's local API only serves this machine. Set PAPERBID_API_TOKEN to accept connections from other devices." },
    };
    if (opts.remoteAddress && !isLoopbackAddress(opts.remoteAddress)) return refuse;
    if (cfg.trustProxy) {
      const client = trustedForwardedClient(headers, cfg.trustProxy);
      if (client && !isLoopbackAddress(client)) return refuse;
    } else {
      // Untrusted forwarding headers can only refuse: a loopback proxy may be relaying another device.
      const { xff, forwarded, realIp } = forwardedAddresses(headers);
      if ([...xff, ...forwarded, ...(realIp ? [realIp] : [])].some((a) => !isLoopbackAddress(a))) return refuse;
    }
  }

  // 3. Origin / Fetch Metadata (CSRF).
  const corsOrigin = origin && origin !== "null" && originAllowed(origin, host, cfg) ? origin : null;
  if (origin && !corsOrigin)
    return {
      ok: false,
      status: 403,
      corsOrigin: null,
      error: { code: "forbidden_origin", message: `Origin ${origin} is not allowed. Add it to PAPERBID_CORS_ORIGINS to call the local API from that site.` },
    };
  const site = headers.get("sec-fetch-site")?.toLowerCase();
  if ((site === "cross-site" || site === "same-site") && !corsOrigin && !(opts.allowNavigation && isTopLevelNavigation(headers)))
    return {
      ok: false,
      status: 403,
      corsOrigin: null,
      error: { code: "forbidden_origin", message: "Cross-site requests to the local Paperbid API are refused. Call it from a tool, or add your site's origin to PAPERBID_CORS_ORIGINS." },
    };

  // 4. Token.
  const authenticated = requestAuthenticated(headers, cfg);
  if (cfg.token && opts.requireAuth !== false && !authenticated) {
    const presented = tokenPresented(headers);
    return {
      ok: false,
      status: 401,
      corsOrigin,
      error: { code: "unauthorized", message: presented ? `Invalid API token or expired session. ${UNAUTHORIZED_HINT}` : `Missing API token. ${UNAUTHORIZED_HINT}` },
    };
  }
  return { ok: true, corsOrigin, authenticated };
}

/** CORS response headers for an allowed origin (none when the request had no allowed Origin). */
export function corsHeaders(corsOrigin: string | null): Record<string, string> {
  if (!corsOrigin) return {};
  return {
    "access-control-allow-origin": corsOrigin,
    vary: "Origin",
    "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
    "access-control-allow-headers":
      "authorization, content-type, x-api-key, x-paperbid-workspace, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id, last-event-id",
    "access-control-expose-headers": "mcp-protocol-version, x-paperbid-workspace, retry-after",
    "access-control-max-age": "600",
  };
}
