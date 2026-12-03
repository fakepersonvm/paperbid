// Shared helpers for the local REST API and the HTTP MCP endpoint. OWNER: api team.
//
// Every route is wrapped with `route()`, which:
//   1. never prerenders (connection()), and 404s outside local mode (hosted site has no server state);
//   2. applies access control from @paperbid/store (without a token: refuse a non-loopback bind
//      address, non-loopback Host names and non-loopback peers; Host allow-list: loopback, plus
//      PAPERBID_ALLOWED_HOSTS with a token; Origin / Sec-Fetch-Site checks against CSRF; optional
//      token or UI session cookie). The peer and bind address come from the socket (peer.ts), never
//      from X-Forwarded-For / X-Real-IP / Forwarded, which only count with PAPERBID_TRUST_PROXY;
//   3. adds CORS headers for allowed local tools and answers preflights (export OPTIONS = preflight);
//   4. converts thrown errors into the error envelope {ok:false, error:{code,message,field?,...,status}}.
// Bodies are read with a size limit (413 payload_too_large) counted while streaming.
import { connection, NextResponse } from "next/server";
import { accessConfigFromEnv, checkAccess, corsHeaders, MAX_JSON_BODY, OpError, readTextLimited, toErrorInfo, type AccessResult } from "@paperbid/store";
import type { SimError } from "@paperbid/engine";
import { oauthAuthenticated } from "../../oauth/_lib/oauth";
import { installPeerStamp, readPeerStamp, type PeerInfo } from "./peer";

// instrumentation.ts installs this at server start; this covers servers started without it.
if (isLocalMode()) installPeerStamp();

function isLocalMode() {
  return process.env.NEXT_PUBLIC_PAPERBID_MODE === "local" || process.env.PAPERBID_MODE === "local";
}

/** The stateful API only runs in local mode (npx paperbid / npm run local). On the hosted
 * site the engine runs in the browser and there is no server-side state. */
export const isLocal = () => isLocalMode();

const LOCAL_ONLY: SimError = {
  code: "local_only",
  message: "The Paperbid API runs on your machine. Install with `npx paperbid serve` (see docs/api.md).",
};

/** Kept for compatibility with early routes: local-mode check only. Prefer route(). */
export async function guard(): Promise<NextResponse | null> {
  await connection();
  if (!isLocal()) return apiError(404, LOCAL_ONLY);
  return null;
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(data, { status, headers });

export function apiError(status: number, error: SimError, headers: Record<string, string> = {}) {
  // Transient (chaos) errors: Retry-After mirrors error.retryAfterSeconds (same command, unchanged).
  if (error.transient && !headers["retry-after"]) headers = { ...headers, "retry-after": String(Math.max(1, Math.round(error.retryAfterSeconds ?? 1))) };
  return NextResponse.json({ ok: false, error: { ...error, status } }, { status, headers });
}

type ErrorFormat = "envelope" | "jsonrpc";

function errorResponse(status: number, error: SimError, format: ErrorFormat, headers: Record<string, string>) {
  if (format === "jsonrpc")
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: error.message, data: { code: error.code } } }, { status, headers });
  return apiError(status, error, headers);
}

function withHeaders(res: Response, headers: Record<string, string>): Response {
  if (!Object.keys(headers).length) return res;
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(headers)) if (!h.has(k)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export interface RouteOptions {
  /** Require the API token / UI session when PAPERBID_API_TOKEN is set (default true). Only public,
   * read-only discovery routes (health, openapi.json) and routes that check credentials
   * themselves (session sign-in, compat) turn this off. */
  auth?: boolean;
  errors?: ErrorFormat;
  /** Accept top-level GET navigations from other sites (Sec-Fetch-Mode: navigate, no Origin): only
   * for pages an OAuth client sends the user's browser to (the consent page, Graph's dialog/oauth).
   * A function decides per request. */
  navigation?: boolean | ((req: Request) => boolean);
}

export interface RouteHelpers {
  access: AccessResult;
  cors: Record<string, string>;
}

/** Wrap a route handler with local-mode, access, CORS and error handling. */
export function route<C = unknown>(
  fn: (req: Request, ctx: C, h: RouteHelpers) => Promise<Response> | Response,
  opts: RouteOptions = {},
): (req: Request, ctx: C) => Promise<Response> {
  return async (req, ctx) => {
    await connection();
    const format = opts.errors ?? "envelope";
    if (!isLocal()) return errorResponse(404, LOCAL_ONLY, format, {});
    // A Paperbid OAuth access token (/api/oauth/token) counts as the API token.
    const oauth = opts.auth !== false && oauthAuthenticated(req.headers);
    const nav = typeof opts.navigation === "function" ? opts.navigation(req) : !!opts.navigation;
    const access = checkAccess(req.headers, accessConfigFromEnv(), { requireAuth: opts.auth !== false && !oauth, ...socketOf(req), allowNavigation: nav && req.method === "GET" });
    const cors = corsHeaders(access.corsOrigin);
    if (!access.ok) {
      const h: Record<string, string> = { ...cors };
      if (access.status === 401) h["www-authenticate"] = 'Bearer realm="paperbid"';
      return errorResponse(access.status, access.error, format, h);
    }
    try {
      return withHeaders(await fn(req, ctx, { access, cors }), cors);
    } catch (e) {
      const { status, error } = toErrorInfo(e);
      return errorResponse(status, error, format, cors);
    }
  };
}

/**
 * Socket peer and bind address for access checks, from the per-request stamp (peer.ts). Never read
 * from X-Forwarded-For: any client can send it. Without a stamp (the first request before the
 * lazy install) both are unknown and checkAccess falls back to the Host and forwarding-header checks.
 */
export function socketOf(req: Request): PeerInfo {
  return readPeerStamp(req.headers) ?? { remoteAddress: null, bindAddress: null };
}

/** CORS preflight handler: `export const OPTIONS = preflight;` */
export async function preflight(req: Request): Promise<Response> {
  await connection();
  const access = checkAccess(req.headers, accessConfigFromEnv(), { requireAuth: false, ...socketOf(req) });
  if (!access.ok) return new Response(null, { status: access.status });
  return new Response(null, { status: 204, headers: corsHeaders(access.corsOrigin) });
}

/** Parse a JSON body (at most `limit` bytes, default 8 MB). Empty body -> fallback. Invalid JSON
 * -> 400 invalid_json. Too large -> 413 payload_too_large. */
export async function readJson<T = Record<string, unknown>>(req: Request, fallback?: T, limit = MAX_JSON_BODY): Promise<T> {
  const text = await readTextLimited(req, limit);
  if (!text.trim()) {
    if (fallback !== undefined) return fallback;
    throw new OpError("invalid_json", "Request body must be JSON.", 400);
  }
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    throw new OpError("invalid_json", `Request body is not valid JSON: ${(e as Error).message}`, 400);
  }
}

export async function readJsonObject(req: Request, limit = MAX_JSON_BODY): Promise<Record<string, unknown>> {
  const v = await readJson<unknown>(req, {}, limit);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new OpError("invalid_json", "Request body must be a JSON object.", 400);
  return v as Record<string, unknown>;
}

/** Target workspace from `X-Paperbid-Workspace` or `?workspace=` (undefined = current). */
export function workspaceOf(req: Request): { workspaceId?: string } {
  const id = req.headers.get("x-paperbid-workspace") ?? new URL(req.url).searchParams.get("workspace");
  return id ? { workspaceId: id } : {};
}

/** Boolean query flag: ?x, ?x=1, ?x=true -> true; ?x=0/false -> false; absent -> fallback. */
export function flag(req: Request, name: string, fallback: boolean): boolean {
  const v = new URL(req.url).searchParams.get(name);
  if (v === null) return fallback;
  return !["0", "false", "no", "off"].includes(v.toLowerCase());
}

/** Clamp an integer query param. */
export function intParam(req: Request, name: string, fallback: number, max: number): number {
  const v = Number(new URL(req.url).searchParams.get(name));
  return Number.isInteger(v) && v > 0 ? Math.min(v, max) : fallback;
}
