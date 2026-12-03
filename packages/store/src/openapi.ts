// OpenAPI 3.1 document for the local REST API, generated from the engine catalog so every
// command and query is an importable operation (Composio custom tools, Postman, any OpenAPI
// client or code generator). Served at GET /api/v1/openapi.json; `paperbid openapi` prints it.
//
// Every command gets   POST /api/v1/commands/{type}   (body = the command payload)
// Every query gets     POST /api/v1/query/{name}      (body = the query params)
// plus the generic workspace / clock / batch endpoints.

import type { CatalogEntry } from "@paperbid/engine";
import { toInputSchema } from "./schema.ts";

export interface OpenApiOptions {
  /** Base URL clients should call, e.g. "http://localhost:4100". */
  serverUrl?: string;
  version?: string;
  /** Mark bearer auth as required (PAPERBID_API_TOKEN is set). */
  tokenRequired?: boolean;
}

type Json = Record<string, unknown>;

/** Turn a catalog name into an OpenAPI operationId / tool name: "meta.campaign.create" -> "meta_campaign_create". */
export const operationIdFor = (name: string, kind: "command" | "query"): string =>
  (kind === "query" ? "query_" : "") + name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** Embed a standalone JSON Schema inside the document: drop $schema, hoist $defs into
 * components.schemas and rewrite local $refs so they resolve from the document root. */
function embedSchema(schema: unknown, prefix: string, components: Json): Json {
  if (!schema || typeof schema !== "object") return { type: "object" };
  const s = structuredClone(schema) as Json;
  delete s.$schema;
  const defs = (s.$defs ?? s.definitions) as Json | undefined;
  delete s.$defs;
  delete s.definitions;
  const rootName = `${prefix}Input`;
  let rootReferenced = false;
  const rewrite = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(rewrite);
    if (!node || typeof node !== "object") return node;
    const o = node as Json;
    const out: Json = {};
    for (const [k, v] of Object.entries(o)) {
      if (k === "$ref" && typeof v === "string") {
        if (v === "#") {
          rootReferenced = true;
          out[k] = `#/components/schemas/${rootName}`;
        } else {
          const m = /^#\/(?:\$defs|definitions)\/(.+)$/.exec(v);
          out[k] = m ? `#/components/schemas/${prefix}__${m[1].replace(/[^A-Za-z0-9._-]/g, "_")}` : v;
        }
      } else out[k] = rewrite(v);
    }
    return out;
  };
  if (defs) for (const [k, v] of Object.entries(defs)) components[`${prefix}__${k.replace(/[^A-Za-z0-9._-]/g, "_")}`] = rewrite(v);
  const body = rewrite(s) as Json;
  if (rootReferenced) {
    components[rootName] = body;
    return { $ref: `#/components/schemas/${rootName}` };
  }
  return body;
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const jsonContent = (schema: unknown, example?: unknown) => ({ "application/json": example === undefined ? { schema } : { schema, example } });
const errorResponses = (...codes: number[]) => {
  const desc: Record<number, string> = {
    400: "Invalid input (error envelope).",
    401: "Missing or invalid API token.",
    403: "Origin or Host not allowed.",
    404: "Not found / not in local mode.",
    409: "Conflict.",
    413: "Request body too large.",
    422: "The simulated platform rejected the request (error envelope with platform-shaped message).",
    423: "The local data directory is locked by another process; retry.",
    503: "Transient simulated platform error; retry (see Retry-After).",
  };
  return Object.fromEntries(codes.map((c) => [String(c), { description: desc[c] ?? "Error", content: jsonContent(ref("ErrorEnvelope")) }]));
};

const workspaceParam = {
  name: "X-Paperbid-Workspace",
  in: "header",
  required: false,
  description: "Target a specific workspace id instead of the current one. `?workspace=<id>` works too.",
  schema: { type: "string" },
};

export function buildOpenApi(entries: CatalogEntry[], opts: OpenApiOptions = {}): Json {
  const components: Json = {
    SimError: {
      type: "object",
      description: "Errors are shaped like the real platforms' errors so learners see familiar messages.",
      properties: {
        code: { type: "string", description: "Stable machine code, e.g. invalid_parameter, budget_too_low, policy_rejected, transient." },
        message: { type: "string", description: "Message as the platform would show it." },
        title: { type: "string" },
        field: { type: "string", description: "Payload field the error is about." },
        platformCode: { type: ["string", "number"], description: "Real-platform error code (Meta error_subcode, Google Ads error enum)." },
        transient: { type: "boolean", description: "Retrying may succeed." },
        status: { type: "integer", description: "HTTP status (error envelope only)." },
      },
      required: ["code", "message"],
    },
    ErrorEnvelope: {
      type: "object",
      properties: { ok: { const: false }, error: ref("SimError") },
      required: ["ok", "error"],
    },
    CommandResponse: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        data: { description: "Command-specific result, e.g. {id} of the created object." },
        error: ref("SimError"),
        now: { type: "string", format: "date-time", description: "Sim clock after the command." },
        workspaceId: { type: "string" },
        seq: { type: "integer", description: "Activity log sequence number." },
        state: { type: "object", description: "Full workspace state (only with ?includeState=true)." },
      },
      required: ["ok"],
    },
    QueryResponse: {
      type: "object",
      properties: { ok: { const: true }, data: {}, now: { type: "string", format: "date-time" }, workspaceId: { type: "string" } },
      required: ["ok", "data"],
    },
    Command: {
      type: "object",
      properties: {
        type: { type: "string", enum: entries.filter((e) => e.kind === "command").map((e) => e.name) },
        payload: { type: "object" },
      },
      required: ["type"],
    },
    BatchRequest: {
      type: "object",
      properties: {
        commands: { type: "array", items: ref("Command"), minItems: 1, maxItems: 500 },
        atomic: { type: "boolean", default: false, description: "All-or-nothing: stop at the first rejection and save nothing." },
        includeState: { type: "boolean", default: false },
      },
      required: ["commands"],
    },
    BatchResponse: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        atomic: { type: "boolean" },
        committed: { type: "boolean" },
        applied: { type: "integer" },
        failed: { type: "integer" },
        results: {
          type: "array",
          items: {
            type: "object",
            properties: { index: { type: "integer" }, type: { type: "string" }, ok: { type: "boolean" }, data: {}, error: ref("SimError"), skipped: { type: "boolean" } },
          },
        },
        now: { type: "string", format: "date-time" },
      },
    },
    CatalogEntry: {
      type: "object",
      properties: {
        kind: { enum: ["command", "query"] },
        name: { type: "string" },
        description: { type: "string" },
        system: { type: "string" },
        inputSchema: { type: "object" },
      },
    },
    WorkspaceInfo: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        now: { type: "string" },
        startedAt: { type: "string" },
        seed: { type: "integer" },
        accounts: { type: "integer" },
        current: { type: "boolean" },
      },
    },
    SimState: { type: "object", description: "Full workspace state (see packages/engine/src/core/types.ts SimState)." },
    Notification: {
      type: "object",
      properties: {
        id: { type: "string" },
        at: { type: "string" },
        platform: { enum: ["meta", "google", "system"] },
        severity: { enum: ["info", "success", "warning", "error"] },
        title: { type: "string" },
        body: { type: "string" },
        read: { type: "boolean" },
      },
    },
  };
  const schemas = components;

  const paths: Json = {
    "/api/v1/health": {
      get: {
        operationId: "health",
        tags: ["workspace"],
        summary: "Health check (no auth). Confirms local mode is running.",
        security: [],
        responses: { "200": { description: "OK", content: jsonContent({ type: "object" }) } },
      },
    },
    "/api/v1/state": {
      get: {
        operationId: "get_state",
        tags: ["workspace"],
        summary: "Full state of the current workspace (created if none exists).",
        parameters: [workspaceParam],
        responses: { "200": { description: "SimState", content: jsonContent(ref("SimState")) } },
      },
    },
    "/api/v1/catalog": {
      get: {
        operationId: "get_catalog",
        tags: ["catalog"],
        summary: "Every engine command and query with JSON Schemas.",
        parameters: [
          { name: "search", in: "query", schema: { type: "string" }, description: "Words to match in name/description." },
          { name: "kind", in: "query", schema: { enum: ["command", "query"] } },
          { name: "system", in: "query", schema: { type: "string" }, description: "meta, google, workspace, market, chaos, scenarios" },
          { name: "schemas", in: "query", schema: { type: "boolean", default: true }, description: "Include inputSchema." },
        ],
        responses: { "200": { description: "Catalog", content: jsonContent({ type: "object", properties: { entries: { type: "array", items: ref("CatalogEntry") } } }) } },
      },
    },
    "/api/v1/commands": {
      post: {
        operationId: "run_command",
        tags: ["commands"],
        summary: "Run any command by type. Always HTTP 200; check `ok` (web UI contract). Returns the full state.",
        parameters: [workspaceParam],
        requestBody: { required: true, content: jsonContent(ref("Command"), { type: "account.addFunds", payload: { accountId: "act_...", amount: 500 } }) },
        responses: { "200": { description: "CommandResult", content: jsonContent(ref("CommandResponse")) }, ...errorResponses(400, 401, 403) },
      },
    },
    "/api/v1/commands/batch": {
      post: {
        operationId: "run_batch",
        tags: ["commands"],
        summary: "Run several commands in order under one lock (optionally all-or-nothing).",
        parameters: [workspaceParam],
        requestBody: { required: true, content: jsonContent(ref("BatchRequest")) },
        responses: { "200": { description: "Per-command results", content: jsonContent(ref("BatchResponse")) }, ...errorResponses(400, 401, 403) },
      },
    },
    "/api/v1/query/{name}": {
      get: {
        operationId: "run_query",
        tags: ["queries"],
        summary: "Run any query by name. Params via ?params=<json> or plain ?key=value (coerced by schema).",
        parameters: [
          { name: "name", in: "path", required: true, schema: { type: "string", enum: entries.filter((e) => e.kind === "query").map((e) => e.name) } },
          { name: "params", in: "query", schema: { type: "string" }, description: "JSON object of query params." },
          workspaceParam,
        ],
        responses: { "200": { description: "Query result", content: jsonContent(ref("QueryResponse")) }, ...errorResponses(400, 404) },
      },
    },
    "/api/v1/advance": {
      post: {
        operationId: "advance_time",
        tags: ["workspace"],
        summary: "Fast-forward the sim clock. Delivery, learning, billing and reporting run hour by hour.",
        parameters: [workspaceParam],
        requestBody: {
          required: true,
          content: jsonContent(
            {
              type: "object",
              properties: {
                hours: { type: "integer", minimum: 1, maximum: 2880 },
                duration: { type: "string", description: "Alternative to hours: 6h, 1d, 1w, 2d12h." },
                includeState: { type: "boolean", default: true },
              },
            },
            { duration: "1d" },
          ),
        },
        responses: { "200": { description: "New clock and notifications raised", content: jsonContent({ type: "object" }) }, ...errorResponses(400) },
      },
    },
    "/api/v1/activity": {
      get: {
        operationId: "get_activity",
        tags: ["workspace"],
        summary: "Activity history (command log), newest first.",
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", default: 100, maximum: 1000 } },
          { name: "platform", in: "query", schema: { enum: ["meta", "google"] } },
          { name: "actor", in: "query", schema: { enum: ["user", "api", "mcp", "cli", "system", "scenario"] } },
          { name: "failedOnly", in: "query", schema: { type: "boolean" } },
          workspaceParam,
        ],
        responses: { "200": { description: "Log entries", content: jsonContent({ type: "object" }) } },
      },
    },
    "/api/v1/notifications": {
      get: {
        operationId: "get_notifications",
        tags: ["workspace"],
        summary: "Platform notifications (ad rejected, learning limited, payment failed, ...), newest first.",
        parameters: [
          { name: "unread", in: "query", schema: { type: "boolean" } },
          { name: "limit", in: "query", schema: { type: "integer", default: 50 } },
          { name: "platform", in: "query", schema: { enum: ["meta", "google", "system"] } },
          workspaceParam,
        ],
        responses: { "200": { description: "Notifications", content: jsonContent({ type: "object", properties: { notifications: { type: "array", items: ref("Notification") } } }) } },
      },
    },
    "/api/v1/workspaces": {
      get: { operationId: "list_workspaces", tags: ["workspaces"], summary: "List workspaces.", responses: { "200": { description: "Workspaces", content: jsonContent({ type: "array", items: ref("WorkspaceInfo") }) } } },
      post: {
        operationId: "create_workspace",
        tags: ["workspaces"],
        summary: "Create a workspace and make it current.",
        requestBody: {
          content: jsonContent({
            type: "object",
            properties: {
              name: { type: "string", minLength: 1, maxLength: 100 },
              seed: { type: "integer", minimum: 1, maximum: 2147483647 },
              start: { type: "string", format: "date-time" },
              id: { type: "string", pattern: "^[A-Za-z0-9_-]{1,80}$" },
              activate: { type: "boolean", default: true },
            },
          }),
        },
        responses: { "200": { description: "{state}", content: jsonContent({ type: "object" }) }, ...errorResponses(400, 409) },
      },
      put: {
        operationId: "import_workspace",
        tags: ["workspaces"],
        summary: "Import a workspace export and make it current. When the id is taken it is imported under a fresh id, unless overwrite is set.",
        parameters: [{ name: "overwrite", in: "query", schema: { type: "boolean", default: false }, description: "Replace an existing workspace with the same id." }],
        requestBody: {
          required: true,
          description: "An export envelope {paperbid:'workspace', exportedAt, state} or {state: SimState}.",
          content: jsonContent({ type: "object", properties: { paperbid: { const: "workspace" }, state: ref("SimState"), overwrite: { type: "boolean", default: false } }, required: ["state"] }),
        },
        responses: { "200": { description: "{state, renamedFrom?}", content: jsonContent({ type: "object" }) }, ...errorResponses(400, 409, 413) },
      },
    },
    "/api/v1/workspaces/{id}": {
      get: {
        operationId: "export_workspace",
        tags: ["workspaces"],
        summary: "Export a workspace as a portable JSON envelope.",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "{paperbid:'workspace', exportedAt, state}", content: jsonContent({ type: "object" }) }, ...errorResponses(404) },
      },
      delete: {
        operationId: "delete_workspace",
        tags: ["workspaces"],
        summary: "Delete a workspace.",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "OK", content: jsonContent({ type: "object" }) } },
      },
    },
    "/api/v1/workspaces/{id}/activate": {
      post: {
        operationId: "switch_workspace",
        tags: ["workspaces"],
        summary: "Make a workspace current.",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "{state}", content: jsonContent({ type: "object" }) }, ...errorResponses(404) },
      },
    },
  };

  const seen = new Set<string>();
  for (const e of entries) {
    let opId = operationIdFor(e.name, e.kind);
    while (seen.has(opId)) opId += "_";
    seen.add(opId);
    const body = embedSchema(toInputSchema(e.inputSchema), opId, schemas);
    const [firstLine] = e.description.split(/(?<=\.)\s/);
    if (e.kind === "command") {
      paths[`/api/v1/commands/${e.name}`] = {
        post: {
          operationId: opId,
          tags: [e.system],
          summary: firstLine,
          description: `${e.description}\n\nCommand \`${e.name}\`. Rejections use the error envelope with the platform-shaped message (422 unless noted).`,
          parameters: [workspaceParam, { name: "includeState", in: "query", schema: { type: "boolean", default: false } }],
          requestBody: { required: true, content: jsonContent(body) },
          responses: { "200": { description: "Applied", content: jsonContent(ref("CommandResponse")) }, ...errorResponses(400, 401, 404, 422, 503) },
          "x-paperbid-kind": "command",
        },
      };
    } else {
      paths[`/api/v1/query/${e.name}`] = {
        post: {
          operationId: opId,
          tags: [e.system],
          summary: firstLine,
          description: `${e.description}\n\nQuery \`${e.name}\` (read-only).`,
          parameters: [workspaceParam],
          requestBody: { required: false, content: jsonContent(body) },
          responses: { "200": { description: "Result", content: jsonContent(ref("QueryResponse")) }, ...errorResponses(400, 401, 404) },
          "x-paperbid-kind": "query",
        },
      };
    }
  }

  const systems = [...new Set(entries.map((e) => e.system))];
  return {
    openapi: "3.1.0",
    jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
    info: {
      title: "Paperbid local API",
      version: opts.version ?? "1.0.0",
      summary: "Paper-trading simulator for Meta Ads and Google Ads (simulated). Not affiliated with Meta or Google.",
      description:
        "Drive simulated Meta Ads and Google Ads accounts with paper money. Runs only on your machine (`npx paperbid serve`). " +
        "Every engine command is `POST /api/v1/commands/{type}` and every query `POST /api/v1/query/{name}`. " +
        "Use `POST /api/v1/advance` to fast-forward time so delivery and reporting happen.",
      license: { name: "AGPL-3.0-only", identifier: "AGPL-3.0-only" },
    },
    servers: [{ url: opts.serverUrl ?? "http://localhost:4100", description: "Local Paperbid" }],
    security: opts.tokenRequired ? [{ bearerAuth: [] }] : [{}, { bearerAuth: [] }],
    tags: [
      { name: "workspace", description: "Clock, state, activity, notifications" },
      { name: "workspaces", description: "Create, switch, import, export" },
      { name: "catalog", description: "Discover commands and queries" },
      { name: "commands", description: "Generic command endpoints" },
      { name: "queries", description: "Generic query endpoint" },
      ...systems.filter((s) => !["workspace"].includes(s)).map((s) => ({ name: s, description: `${s} commands and queries` })),
    ],
    paths,
    components: {
      schemas,
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", description: "Value of PAPERBID_API_TOKEN (only when set)." },
      },
    },
  };
}
