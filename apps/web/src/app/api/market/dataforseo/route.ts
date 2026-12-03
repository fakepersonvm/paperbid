// OWNER: market team. Stateless pass-through to DataForSEO for bring-your-own brands.
//
// The browser normally calls DataForSEO directly (it allows CORS). This route is the fallback when a
// direct call is blocked. It:
//   - forwards only allow-listed endpoints (see src/lib/market/dataforseo.ts),
//   - forwards the caller's own Authorization header and never stores, caches or logs it,
//   - only accepts same-origin browser requests: `Sec-Fetch-Site: same-origin` AND an Origin equal to
//     the request host (browsers send both on every same-origin POST; requests missing either are
//     refused, so plain scripts can't use it as a relay without forging two headers),
//   - reads at most 64 KB (counted while streaming, chunked bodies included), at most 5 tasks, each a
//     plain JSON object,
//   - rate-limits per client IP in memory (best effort per server instance; on Vercel also add a
//     Firewall rate-limit rule for /api/market/dataforseo, see docs/integrations.md),
//   - works on the hosted site (it doesn't depend on local mode).
import { connection } from "next/server";
import { ALLOWED_ENDPOINTS, DATAFORSEO_BASE, isAllowedEndpoint } from "@/lib/market/dataforseo";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_TASKS = 5;
const TIMEOUT_MS = 45_000;

const NO_STORE = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

function error(status: number, status_code: number, status_message: string) {
  return Response.json({ status_code, status_message, cost: 0, tasks_count: 0, tasks_error: 0, tasks: [] }, { status, headers: NO_STORE });
}

function sameOrigin(req: Request): boolean {
  if (req.headers.get("sec-fetch-site") !== "same-origin") return false;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.split(",")[0].trim().toLowerCase();
  } catch {
    return false;
  }
}

// ---- per-IP rate limit (fixed window, in memory) ----
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;
const g = globalThis as unknown as { __paperbidDfsRate?: Map<string, { start: number; count: number }> };
const hits = (g.__paperbidDfsRate ??= new Map());

function clientIp(req: Request): string {
  // Vercel sets x-real-ip / x-forwarded-for itself; locally these may be absent.
  return req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
}

function rateLimited(req: Request): boolean {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start > RATE_WINDOW_MS) hits.delete(k);
  const key = clientIp(req);
  const h = hits.get(key);
  if (!h || now - h.start > RATE_WINDOW_MS) {
    hits.set(key, { start: now, count: 1 });
    return false;
  }
  h.count++;
  return h.count > RATE_MAX;
}

/** Read at most `limit` bytes of the body (null when it is larger). */
async function readLimited(req: Request, limit: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}

const isPlainObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

export async function POST(req: Request) {
  await connection();
  if (!sameOrigin(req)) return error(403, 40300, "Cross-origin requests to the Paperbid DataForSEO proxy are not allowed.");
  if (rateLimited(req)) return Response.json({ status_code: 40202, status_message: "Too many requests. Try again in a minute.", cost: 0, tasks_count: 0, tasks_error: 0, tasks: [] }, { status: 429, headers: { ...NO_STORE, "retry-after": "60" } });
  const auth = req.headers.get("authorization");
  if (!auth || !/^Basic [A-Za-z0-9+/=]+$/.test(auth)) return error(401, 40100, "Missing DataForSEO credentials.");

  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY_BYTES) return error(413, 40501, "Request too large.");
  let text: string | null;
  try {
    text = await readLimited(req, MAX_BODY_BYTES);
  } catch {
    return error(400, 40501, "Invalid request body.");
  }
  if (text === null) return error(413, 40501, "Request too large.");
  let body: { endpoint?: unknown; tasks?: unknown };
  try {
    body = JSON.parse(text) as { endpoint?: unknown; tasks?: unknown };
  } catch {
    return error(400, 40501, "Invalid JSON.");
  }
  if (!isPlainObject(body)) return error(400, 40501, "Invalid JSON.");
  const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
  if (!isAllowedEndpoint(endpoint)) return error(400, 40400, `Endpoint not allowed. Allowed: ${Object.keys(ALLOWED_ENDPOINTS).join(", ")}`);
  if (body.tasks !== undefined && !Array.isArray(body.tasks)) return error(400, 40501, "tasks must be an array.");
  const tasks = (body.tasks ?? []) as unknown[];
  if (tasks.length > MAX_TASKS) return error(400, 40501, `At most ${MAX_TASKS} tasks per request.`);
  if (!tasks.every(isPlainObject)) return error(400, 40501, "Each task must be a JSON object.");

  const isGet = endpoint === "appendix/user_data";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const upstream = await fetch(DATAFORSEO_BASE + endpoint, {
      method: isGet ? "GET" : "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: isGet ? undefined : JSON.stringify(tasks),
      cache: "no-store",
      signal: ctrl.signal,
    });
    const payload = await upstream.text();
    return new Response(payload, { status: upstream.status, headers: { ...NO_STORE, "content-type": "application/json" } });
  } catch (e) {
    const aborted = (e as Error).name === "AbortError";
    return error(aborted ? 504 : 502, aborted ? 50400 : 50200, aborted ? "DataForSEO took too long to respond." : "Couldn't reach DataForSEO.");
  } finally {
    clearTimeout(timer);
  }
}

export function GET() {
  return error(405, 40500, "Use POST.");
}
