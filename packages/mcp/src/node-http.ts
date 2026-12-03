// Standalone Streamable HTTP MCP server on node:http (`paperbid mcp --http`), for MCP clients
// that want a URL without running the web app. Same tools and access rules as /api/mcp, plus:
//   - binding anything but loopback requires PAPERBID_API_TOKEN (refused at startup otherwise);
//   - without a token, connections from non-loopback peers are refused whatever Host they send
//     (the socket address decides; X-Forwarded-For & co. only count with PAPERBID_TRUST_PROXY);
//   - request bodies are capped (MAX_JSON_BODY, counted while streaming) -> 413.

import { createServer, type IncomingMessage, type Server } from "node:http";
import { accessConfigFromEnv, assertSafeBind, checkAccess, corsHeaders, formatBytes, MAX_JSON_BODY } from "@paperbid/store";
import { handleMcpHttp } from "./http.ts";
import { createPaperbidMcpServer } from "./server.ts";
import type { ToolMode } from "./tools/registry.ts";

export interface HttpServerOptions {
  port?: number;
  host?: string;
  /** Endpoint path (default /mcp). */
  path?: string;
  mode?: ToolMode;
  /** Max request body in bytes (default MAX_JSON_BODY). */
  maxBody?: number;
}

class TooLarge extends Error {}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const declared = Number(req.headers["content-length"] ?? NaN);
  if (Number.isFinite(declared) && declared > limit) throw new TooLarge();
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const c of req) {
    total += (c as Buffer).length;
    if (total > limit) throw new TooLarge();
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

function toRequest(req: IncomingMessage, base: string, body: Buffer): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(new URL(req.url ?? "/", base), { method: req.method, headers, body: hasBody ? new Uint8Array(body) : undefined });
}

/** The address the server listens on ("127.0.0.1", "0.0.0.0", "::"). */
function boundAddress(server: Server): string | null {
  const a = server.address();
  return a && typeof a === "object" ? a.address : null;
}

export function startMcpHttpServer(opts: HttpServerOptions = {}): Promise<{ server: Server; url: string }> {
  const port = opts.port ?? 4101;
  const host = opts.host ?? "127.0.0.1";
  const path = opts.path ?? "/mcp";
  const maxBody = opts.maxBody ?? MAX_JSON_BODY;
  try {
    assertSafeBind(host);
  } catch (e) {
    return Promise.reject(e);
  }
  const mcp = createPaperbidMcpServer({ transport: "http", mode: opts.mode });
  const cfg = accessConfigFromEnv();
  const server = createServer(async (req, res) => {
    const rpcFail = (status: number, message: string, headers: Record<string, string> = {}) => {
      if (res.headersSent) return res.end();
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: status === 500 ? -32603 : -32600, message } }));
    };
    try {
      const url = new URL(req.url ?? "/", `http://${host.includes(":") ? `[${host}]` : host}:${port}`);
      const access = checkAccess({ get: (k) => (req.headers[k.toLowerCase()] as string | undefined) ?? null }, cfg, {
        requireAuth: req.method !== "OPTIONS",
        remoteAddress: req.socket.remoteAddress ?? null,
        bindAddress: boundAddress(server),
      });
      const cors = corsHeaders(access.corsOrigin);
      const send = (status: number, body?: string, headers: Record<string, string> = {}) => {
        res.writeHead(status, { ...cors, ...headers });
        res.end(body);
      };
      if (!access.ok) {
        req.resume();
        return send(access.status, JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: access.error.message } }), {
          "content-type": "application/json",
          ...(access.status === 401 ? { "www-authenticate": 'Bearer realm="paperbid"' } : {}),
        });
      }
      if (url.pathname !== path) {
        req.resume();
        return send(404, JSON.stringify({ error: `MCP endpoint is ${path}` }), { "content-type": "application/json" });
      }
      if (req.method === "OPTIONS") return send(204);
      let body: Buffer;
      try {
        body = await readBody(req, maxBody);
      } catch (e) {
        if (e instanceof TooLarge) {
          req.resume();
          return rpcFail(413, `Invalid Request: request body is larger than ${formatBytes(maxBody)}`, { ...cors, connection: "close" });
        }
        throw e;
      }
      const response = await handleMcpHttp(toRequest(req, url.origin, body), mcp, cors);
      const headers: Record<string, string> = {};
      response.headers.forEach((v, k) => (headers[k] = v));
      res.writeHead(response.status, headers);
      res.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
    } catch (e) {
      rpcFail(500, (e as Error).message);
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : port;
      resolve({ server, url: `http://${host.includes(":") ? `[${host}]` : host}:${actualPort}${path}` });
    });
  });
}
