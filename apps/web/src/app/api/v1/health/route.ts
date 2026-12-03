// GET /api/v1/health: lets the CLI, MCP clients and tools detect a running local server. Public
// (no token needed): ok / mode / api / authRequired / catalog counts / endpoints. The data
// directory (an absolute path that reveals the OS user name) and the current workspace id are
// only included for authenticated requests (always the case when no token is set, since then
// only loopback hosts are served).
import { catalog } from "@paperbid/engine";
import { accessConfigFromEnv, currentWorkspaceId, dataDir, requestAuthenticated } from "@paperbid/store";
import { json, preflight, route } from "../_lib/local";

export const GET = route(
  (req) => {
    const cfg = accessConfigFromEnv();
    const entries = catalog();
    const body: Record<string, unknown> = {
      ok: true,
      name: "paperbid",
      mode: "local",
      api: "v1",
      catalog: { commands: entries.filter((e) => e.kind === "command").length, queries: entries.filter((e) => e.kind === "query").length },
      authRequired: !!cfg.token,
      endpoints: { openapi: "/api/v1/openapi.json", mcp: "/api/mcp", session: "/api/v1/session" },
    };
    if (requestAuthenticated(req.headers, cfg)) {
      body.currentWorkspace = currentWorkspaceId();
      body.dataDir = dataDir();
    }
    return json(body, 200, { "cache-control": "no-store" });
  },
  { auth: false },
);
export const OPTIONS = preflight;
