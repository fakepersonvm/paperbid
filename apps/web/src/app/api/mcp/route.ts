// /api/mcp: Streamable HTTP MCP endpoint (local mode only), same tools as `paperbid mcp`.
//   claude mcp add --transport http paperbid http://localhost:4100/api/mcp
// Stateless JSON responses; GET/DELETE -> 405. Access control: see _lib/local.ts.
import { createPaperbidMcpServer, handleMcpHttp, modeFromEnv, type McpServer } from "@paperbid/mcp";
import { preflight, route } from "../v1/_lib/local";

let server: McpServer | null = null;
const mcp = () => (server ??= createPaperbidMcpServer({ transport: "http", mode: modeFromEnv() }));

const handle = route((req) => handleMcpHttp(req, mcp()), { errors: "jsonrpc" });

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
export const OPTIONS = preflight;
