// Entry point: `paperbid mcp` / `paperbid-mcp`. Flags: --http [--port 4101] [--host 127.0.0.1],
// --tools core|all. Env: PAPERBID_DATA_DIR, PAPERBID_MCP_TOOLS, PAPERBID_API_TOKEN (HTTP only; required
// to bind anything but loopback), PAPERBID_ALLOWED_HOSTS, PAPERBID_MCP_FILE_ROOTS (stdio file access).
import { createPaperbidMcpServer } from "./server.ts";
import { serveStdio } from "./stdio.ts";
import { modeFromEnv, type ToolMode } from "./tools/registry.ts";

export interface McpMainOptions {
  http?: boolean;
  port?: number;
  host?: string;
  tools?: ToolMode;
}

export async function runMcp(opts: McpMainOptions = {}): Promise<void> {
  const mode = opts.tools ?? modeFromEnv();
  if (opts.http) {
    const { startMcpHttpServer } = await import("./node-http.ts");
    const { url } = await startMcpHttpServer({ port: opts.port, host: opts.host, mode });
    process.stderr.write(`Paperbid MCP server (Streamable HTTP) listening on ${url}\n`);
    const { accessConfigFromEnv, isLoopbackBindHost } = await import("@paperbid/store");
    const cfg = accessConfigFromEnv();
    if (cfg.token) process.stderr.write("Clients must send Authorization: Bearer <PAPERBID_API_TOKEN>.\n");
    if (opts.host && !isLoopbackBindHost(opts.host) && !cfg.hosts.length)
      process.stderr.write(`Note: only loopback Host names are accepted. Add the name clients use (e.g. this machine's LAN IP) to PAPERBID_ALLOWED_HOSTS.\n`);
    return new Promise(() => {}); // run until killed
  }
  await serveStdio(createPaperbidMcpServer({ transport: "stdio", mode }));
}

export function parseMcpArgs(argv: string[]): McpMainOptions {
  const o: McpMainOptions = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i];
      if (v === undefined) throw new Error(`Missing value for ${a}`);
      return v;
    };
    if (a === "--http") o.http = true;
    else if (a.startsWith("--port")) o.port = Number(val());
    else if (a.startsWith("--host")) o.host = val();
    else if (a.startsWith("--tools")) {
      const t = val();
      if (t !== "core" && t !== "all") throw new Error("--tools must be core or all");
      o.tools = t;
    } else throw new Error(`Unknown option ${a}`);
  }
  return o;
}
