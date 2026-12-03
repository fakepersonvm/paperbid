// Assembles the tool list: core tools + curated platform tools (curated.ts) + runtime
// registrations + (optionally) one tool per engine command/query ("expanded" mode).

import { catalogEntries, operationIdFor, runCommand, runQuery } from "@paperbid/store";
import { coreTools } from "./core.ts";
import { CURATED_TOOLS } from "./curated.ts";
import { isValidToolName, type ToolDef } from "./types.ts";

/** "core": generic tools + curated (default). "all": also one tool per command and query,
 * each with the exact catalog input schema (many tools; best for clients with tool search). */
export type ToolMode = "core" | "all";

const runtime: ToolDef[] = [];

/** Register a tool at runtime (e.g. from a plugin). Prefer adding to curated.ts. */
export function registerTool(t: ToolDef): void {
  if (!isValidToolName(t.name)) throw new Error(`Invalid MCP tool name: ${t.name}`);
  const i = runtime.findIndex((x) => x.name === t.name);
  if (i >= 0) runtime[i] = t;
  else runtime.push(t);
}

const WS_DESC = "Workspace id. Omit to use the current workspace.";

/** Unique tool name of at most 64 chars: truncated names that collide get a numeric suffix. */
function uniqueName(base: string, taken: Set<string>): string {
  let name = base.slice(0, 64);
  for (let n = 2; taken.has(name); n++) {
    const suffix = `_${n}`;
    name = base.slice(0, 64 - suffix.length) + suffix;
  }
  taken.add(name);
  return name;
}

/** Catalog schema plus an optional workspace selector (named `workspaceId`, or `_workspaceId` if
 * the command itself has a workspaceId field). */
function withWorkspaceParam(schema: unknown): { schema: Record<string, unknown>; key: string } {
  const s = (schema && typeof schema === "object" ? structuredClone(schema) : { type: "object" }) as Record<string, unknown>;
  const props = (s.properties && typeof s.properties === "object" ? s.properties : {}) as Record<string, unknown>;
  const key = Object.hasOwn(props, "workspaceId") ? "_workspaceId" : "workspaceId";
  s.properties = { ...props, [key]: { type: "string", description: WS_DESC } };
  if (s.type === undefined) s.type = "object";
  return { schema: s, key };
}

/** One tool per catalog entry: meta.campaign.create -> meta_campaign_create, queries get a query_
 * prefix. Each accepts an optional workspaceId like the core tools. Names already in `reserved`
 * (core / curated tools) are never reused, so every catalog entry gets a tool. */
export function expandedTools(reserved: Iterable<string> = []): ToolDef[] {
  const taken = new Set(reserved);
  return catalogEntries().map((e): ToolDef => {
    const name = uniqueName(operationIdFor(e.name, e.kind), taken);
    const { schema, key } = withWorkspaceParam(e.inputSchema);
    const split = (args: Record<string, unknown>) => {
      const { [key]: ws, ...rest } = args;
      return { payload: rest, workspaceId: typeof ws === "string" && ws ? ws : undefined };
    };
    if (e.kind === "command")
      return {
        name,
        title: e.name,
        description: `${e.description} (engine command ${e.name}. Unknown fields are rejected; an error with transient:true means retry unchanged.)`,
        inputSchema: schema,
        annotations: { readOnlyHint: false, openWorldHint: false },
        handler(args) {
          const { payload, workspaceId } = split(args);
          const r = runCommand({ type: e.name, payload }, { actor: "mcp", workspaceId });
          if (r.ok) return { ok: true, data: r.data ?? null, now: r.state.now, workspaceId: r.state.id };
          return { ok: false, error: r.error, now: r.state.now, retry: r.error?.transient ? `transient:true means retry: call this tool again unchanged${r.error.retryAfterSeconds ? ` after about ${r.error.retryAfterSeconds}s` : ""}.` : undefined };
        },
      };
    return {
      name,
      title: e.name,
      description: `${e.description} (engine query ${e.name}, read-only)`,
      inputSchema: schema,
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(args) {
        const { payload, workspaceId } = split(args);
        return runQuery(e.name, payload, { workspaceId });
      },
    };
  });
}

export function modeFromEnv(env: Record<string, string | undefined> = process.env): ToolMode {
  return env.PAPERBID_MCP_TOOLS === "all" ? "all" : "core";
}

/** All tools for a mode, de-duplicated by name (first wins: core, curated, runtime, expanded). */
export function getTools(mode: ToolMode = "core"): ToolDef[] {
  const out: ToolDef[] = [];
  const seen = new Set<string>();
  const add = (list: ToolDef[]) => {
    for (const t of list) {
      if (!isValidToolName(t.name) || seen.has(t.name)) continue;
      seen.add(t.name);
      out.push(t);
    }
  };
  add(coreTools());
  add(CURATED_TOOLS);
  add(runtime);
  if (mode === "all") add(expandedTools(seen));
  return out;
}
