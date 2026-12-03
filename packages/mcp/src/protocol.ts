// Dependency-free, dual-era MCP server core (JSON-RPC 2.0), shared by the stdio and Streamable
// HTTP transports. Implements the tools feature only.
//
// Spec, verified 2026-11:
//   https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
//   https://modelcontextprotocol.io/specification/2026-07-28/basic/index (per-request _meta)
//   https://modelcontextprotocol.io/specification/2026-07-28/server/discover
//   https://modelcontextprotocol.io/specification/2025-11-25 (legacy initialize handshake)
// Modern clients (2026-07-28+) send protocol version + capabilities in every request's
// params._meta and may call server/discover; legacy clients (2025-11-25 and earlier) start
// with `initialize`. We serve both ("dual-era"). The server is stateless either way: every
// tool call reads/writes the shared ~/.paperbid store.

import { toErrorInfo } from "@paperbid/store";
import { toolInputSchema, type ToolContext, type ToolDef } from "./tools/types.ts";

export const MODERN_VERSIONS = ["2026-07-28"] as const;
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const SUPPORTED_VERSIONS: string[] = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];
/** Versions that allow JSON-RPC batches. Batching was added in 2025-03-26 and removed in 2025-06-18
 * (https://modelcontextprotocol.io/specification/2025-06-18/changelog, verified 2026-11). */
export const BATCH_VERSIONS: readonly string[] = ["2025-03-26", "2024-11-05"];
/** Most messages accepted in one legacy batch. */
export const MAX_BATCH_MESSAGES = 100;

/** Why a batch must be refused, or null when it may be processed. `version` is the negotiated or
 * header protocol version, when known. */
export function batchRefusal(batch: unknown[], version: string | null | undefined): string | null {
  if (batch.length === 0) return "Invalid Request: empty batch";
  if (version && !BATCH_VERSIONS.includes(version)) return `Invalid Request: JSON-RPC batching is not supported in protocol version ${version} (removed in 2025-06-18); send one message per request`;
  const modern = batch.some((m) => isRequestLike(m) && typeof (m.params?._meta as Record<string, unknown> | undefined)?.[META_VERSION] === "string");
  if (modern) return "Invalid Request: JSON-RPC batching is not supported by this protocol version; send one message per request";
  if (batch.length > MAX_BATCH_MESSAGES) return `Invalid Request: a batch can hold at most ${MAX_BATCH_MESSAGES} messages`;
  return null;
}

export const META_VERSION = "io.modelcontextprotocol/protocolVersion";
export const META_CLIENT_CAPS = "io.modelcontextprotocol/clientCapabilities";
export const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

export const ERR = {
  PARSE: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL: -32603,
  HEADER_MISMATCH: -32020,
  MISSING_CLIENT_CAPABILITY: -32021,
  UNSUPPORTED_VERSION: -32022,
} as const;

export type JsonRpcId = string | number;
export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}
export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

export interface ServerInfo {
  name: string;
  version: string;
  title?: string;
}

export interface McpServerOptions {
  info: ServerInfo;
  instructions?: string;
  tools: ToolDef[];
  context: ToolContext;
}

export interface HandleOutcome {
  /** null for notifications / ignored messages. */
  response: JsonRpcResponse | null;
  /** Suggested HTTP status for the Streamable HTTP transport. */
  httpStatus: number;
  /** "modern" when the request carried per-request _meta. */
  era: "modern" | "legacy";
}

const MAX_TEXT = 120_000;

export interface McpServer {
  readonly info: ServerInfo;
  listTools(): Array<Record<string, unknown>>;
  handle(message: unknown): Promise<HandleOutcome>;
}

export const isRequestLike = (m: unknown): m is JsonRpcRequest =>
  !!m && typeof m === "object" && (m as JsonRpcRequest).jsonrpc === "2.0" && typeof (m as JsonRpcRequest).method === "string";

export function createMcpServer(opts: McpServerOptions): McpServer {
  const byName = new Map(opts.tools.map((t) => [t.name, t]));
  const descriptors = opts.tools.map((t) => {
    const d: Record<string, unknown> = { name: t.name, description: t.description, inputSchema: toolInputSchema(t) };
    if (t.title) d.title = t.title;
    if (t.annotations) d.annotations = { ...(t.title ? { title: t.title } : {}), ...t.annotations };
    return d;
  });
  const capabilities = { tools: { listChanged: false } };

  async function callTool(params: Record<string, unknown>): Promise<{ result: Record<string, unknown> } | { rpcError: NonNullable<JsonRpcResponse["error"]> }> {
    const name = params.name;
    if (typeof name !== "string") return { rpcError: { code: ERR.INVALID_PARAMS, message: "tools/call requires params.name" } };
    const tool = byName.get(name);
    if (!tool) return { rpcError: { code: ERR.INVALID_PARAMS, message: `Unknown tool: ${name}`, data: { available: [...byName.keys()].slice(0, 50) } } };
    let args = (params.arguments ?? {}) as Record<string, unknown>;
    if (typeof args !== "object" || Array.isArray(args)) return { rpcError: { code: ERR.INVALID_PARAMS, message: "arguments must be an object" } };
    if (tool.schema) {
      const parsed = tool.schema.safeParse(args);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const field = issue?.path.join(".");
        return { result: toolResult({ ok: false, error: { code: "invalid_parameter", field, message: `Invalid parameter${field ? `: ${field}` : ""}: ${issue?.message}` } }, true) };
      }
      args = parsed.data as Record<string, unknown>;
    }
    try {
      const value = await tool.handler(args, opts.context);
      const failed = !!value && typeof value === "object" && (value as { ok?: unknown }).ok === false;
      return { result: toolResult(value, failed) };
    } catch (e) {
      const { error } = toErrorInfo(e);
      return { result: toolResult({ ok: false, error }, true) };
    }
  }

  function toolResult(value: unknown, isError: boolean): Record<string, unknown> {
    let text = JSON.stringify(value ?? null, null, 2) ?? "null";
    if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}\n... (truncated; ${text.length} chars total. Narrow the query or use the REST API for full data.)`;
    if (isError) {
      const err = (value as { error?: { message?: string } })?.error;
      if (err?.message) text = `Error: ${err.message}\n\n${text}`;
    }
    const out: Record<string, unknown> = { content: [{ type: "text", text }], isError };
    if (value && typeof value === "object" && !Array.isArray(value)) out.structuredContent = value;
    return out;
  }

  async function handle(message: unknown): Promise<HandleOutcome> {
    if (!message || typeof message !== "object" || Array.isArray(message))
      return { response: rpcError(null, ERR.INVALID_REQUEST, "Invalid Request"), httpStatus: 400, era: "legacy" };
    const m = message as Record<string, unknown>;
    // Responses from the client (we never send requests) and malformed messages.
    if (!("method" in m)) return { response: null, httpStatus: 202, era: "legacy" };
    if (!isRequestLike(m)) return { response: rpcError((m.id as JsonRpcId) ?? null, ERR.INVALID_REQUEST, "Invalid Request"), httpStatus: 400, era: "legacy" };
    const isNotification = m.id === undefined || m.id === null;
    const params = (m.params ?? {}) as Record<string, unknown>;
    const meta = (params._meta ?? {}) as Record<string, unknown>;
    const modern = typeof meta[META_VERSION] === "string";
    const era = modern ? "modern" : "legacy";
    if (isNotification) return { response: null, httpStatus: 202, era };
    const id = m.id as JsonRpcId;

    if (modern) {
      const v = meta[META_VERSION] as string;
      if (!SUPPORTED_VERSIONS.includes(v) || (LEGACY_VERSIONS as readonly string[]).includes(v))
        return {
          response: rpcError(id, ERR.UNSUPPORTED_VERSION, "Unsupported protocol version", { supported: [...MODERN_VERSIONS], requested: v }),
          httpStatus: 400,
          era,
        };
      if (!meta[META_CLIENT_CAPS] || typeof meta[META_CLIENT_CAPS] !== "object")
        return { response: rpcError(id, ERR.INVALID_PARAMS, `Missing required _meta field ${META_CLIENT_CAPS}`), httpStatus: 400, era };
    }

    const ok = (result: Record<string, unknown>): HandleOutcome => ({
      response: {
        jsonrpc: "2.0",
        id,
        result: modern ? { resultType: "complete", ...result, _meta: { ...((result._meta as object) ?? {}), [META_SERVER_INFO]: opts.info } } : result,
      },
      httpStatus: 200,
      era,
    });

    try {
      switch (m.method) {
        case "initialize": {
          const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : LEGACY_VERSIONS[0];
          const protocolVersion = (LEGACY_VERSIONS as readonly string[]).includes(requested) ? requested : LEGACY_VERSIONS[0];
          return ok({ protocolVersion, capabilities, serverInfo: opts.info, ...(opts.instructions ? { instructions: opts.instructions } : {}) });
        }
        case "server/discover":
          return ok({
            supportedVersions: SUPPORTED_VERSIONS,
            capabilities,
            ...(opts.instructions ? { instructions: opts.instructions } : {}),
            ...(modern ? {} : { serverInfo: opts.info }),
            _meta: { [META_SERVER_INFO]: opts.info },
          });
        case "ping":
          return ok({});
        case "tools/list":
          return ok({ tools: descriptors });
        case "tools/call": {
          const r = await callTool(params);
          if ("rpcError" in r) return { response: { jsonrpc: "2.0", id, error: r.rpcError }, httpStatus: 400, era };
          return ok(r.result);
        }
        // Not offered, but some clients probe them regardless: answer politely and empty.
        case "resources/list":
          return ok({ resources: [] });
        case "resources/templates/list":
          return ok({ resourceTemplates: [] });
        case "prompts/list":
          return ok({ prompts: [] });
        case "logging/setLevel":
          return ok({});
        default:
          return { response: rpcError(id, ERR.METHOD_NOT_FOUND, `Method not found: ${m.method}`), httpStatus: modern ? 404 : 200, era };
      }
    } catch (e) {
      return { response: rpcError(id, ERR.INTERNAL, (e as Error).message ?? "Internal error"), httpStatus: 500, era };
    }
  }

  return { info: opts.info, listTools: () => descriptors, handle };
}

export function rpcError(id: JsonRpcId | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: data === undefined ? { code, message } : { code, message, data } };
}
