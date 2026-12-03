// Streamable HTTP transport (web-standard Request -> Response), used by the Next route
// /api/mcp and by `paperbid mcp --http`. Stateless JSON responses (no SSE, no sessions):
//   POST  one JSON-RPC message -> 200 application/json, or 202 for notifications
//   GET / DELETE               -> 405 (no standalone SSE stream, no sessions)
// Modern (2026-07-28) requests must mirror MCP-Protocol-Version / Mcp-Method / Mcp-Name headers
// and are rejected with 400 HeaderMismatch (-32020) when they don't match the body.
// Spec: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
// (verified 2026-11). Access control (Origin, Host, token) is the caller's job: see
// @paperbid/store access.ts.

import { BodyTooLargeError, MAX_JSON_BODY, readTextLimited } from "@paperbid/store";
import { batchRefusal, ERR, isRequestLike, META_VERSION, rpcError, SUPPORTED_VERSIONS, type JsonRpcResponse, type McpServer } from "./protocol.ts";

const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function decodeHeader(v: string): string {
  const m = /^=\?base64\?(.*)\?=$/.exec(v);
  return m ? Buffer.from(m[1], "base64").toString("utf8") : v;
}

/** Header/body consistency for modern requests. Returns an error response or null. */
function validateModernHeaders(req: Request, msg: { id?: unknown; method: string; params?: Record<string, unknown> }): JsonRpcResponse | null {
  const id = (msg.id as string | number | undefined) ?? null;
  const meta = (msg.params?._meta ?? {}) as Record<string, unknown>;
  const pv = req.headers.get("mcp-protocol-version");
  if (!pv) return rpcError(id, ERR.HEADER_MISMATCH, "Header mismatch: MCP-Protocol-Version header is required");
  if (pv !== meta[META_VERSION]) return rpcError(id, ERR.HEADER_MISMATCH, `Header mismatch: MCP-Protocol-Version header value '${pv}' does not match body value '${String(meta[META_VERSION])}'`);
  const method = req.headers.get("mcp-method");
  if (!method) return rpcError(id, ERR.HEADER_MISMATCH, "Header mismatch: Mcp-Method header is required");
  if (method !== msg.method) return rpcError(id, ERR.HEADER_MISMATCH, `Header mismatch: Mcp-Method header value '${method}' does not match body value '${msg.method}'`);
  if (msg.method === "tools/call" || msg.method === "resources/read" || msg.method === "prompts/get") {
    const bodyName = String(msg.params?.name ?? msg.params?.uri ?? "");
    const raw = req.headers.get("mcp-name");
    if (!raw) return rpcError(id, ERR.HEADER_MISMATCH, "Header mismatch: Mcp-Name header is required");
    const name = decodeHeader(raw);
    if (name !== bodyName) return rpcError(id, ERR.HEADER_MISMATCH, `Header mismatch: Mcp-Name header value '${name}' does not match body value '${bodyName}'`);
  }
  return null;
}

export async function handleMcpHttp(req: Request, server: McpServer, extraHeaders: Record<string, string> = {}): Promise<Response> {
  if (req.method === "GET" || req.method === "DELETE")
    return new Response(null, { status: 405, headers: { allow: "POST, OPTIONS", ...extraHeaders } });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST, OPTIONS", ...extraHeaders } });

  let body: unknown;
  try {
    body = JSON.parse(await readTextLimited(req, MAX_JSON_BODY));
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json(rpcError(null, ERR.INVALID_REQUEST, `Invalid Request: ${e.message}`), 413, extraHeaders);
    return json(rpcError(null, ERR.PARSE, "Parse error: body must be one JSON-RPC message"), 400, extraHeaders);
  }

  // Legacy clients may send a protocol version header; refuse ones we don't know.
  const pvHeader = req.headers.get("mcp-protocol-version");
  if (pvHeader && !SUPPORTED_VERSIONS.includes(pvHeader))
    return json(rpcError(null, ERR.UNSUPPORTED_VERSION, "Unsupported protocol version", { supported: SUPPORTED_VERSIONS, requested: pvHeader }), 400, extraHeaders);

  // 2025-03-26 allowed JSON-RPC batches; answer them as an array. Later versions removed batching,
  // so a client that sends a newer MCP-Protocol-Version (or modern per-request _meta) gets
  // -32600 Invalid Request. No header means 2025-03-26 (spec backwards-compatibility rule).
  if (Array.isArray(body)) {
    const refusal = batchRefusal(body, pvHeader);
    if (refusal) return json(rpcError(null, ERR.INVALID_REQUEST, refusal), 400, extraHeaders);
    const out: JsonRpcResponse[] = [];
    for (const m of body) {
      const r = await server.handle(m);
      if (r.response) out.push(r.response);
    }
    return out.length ? json(out, 200, extraHeaders) : new Response(null, { status: 202, headers: extraHeaders });
  }

  if (isRequestLike(body)) {
    const meta = (body.params?._meta ?? {}) as Record<string, unknown>;
    const isModern = typeof meta[META_VERSION] === "string";
    if (isModern && body.id !== undefined && body.id !== null) {
      const mismatch = validateModernHeaders(req, body);
      if (mismatch) return json(mismatch, 400, extraHeaders);
    }
  }

  const r = await server.handle(body);
  if (!r.response) return new Response(null, { status: 202, headers: extraHeaders });
  const headers: Record<string, string> = { ...extraHeaders };
  const result = r.response.result as { protocolVersion?: string } | undefined;
  if (result?.protocolVersion) headers["mcp-protocol-version"] = result.protocolVersion;
  return json(r.response, r.httpStatus, headers);
}
