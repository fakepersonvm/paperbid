// Tool definitions for the Paperbid MCP server. Transport-agnostic: the same ToolDef list is
// served over stdio (`paperbid mcp`) and Streamable HTTP (/api/mcp, `paperbid mcp --http`).

import { z } from "zod";

export interface ToolContext {
  transport: "stdio" | "http";
  /** Absolute paths may be read/written only on stdio (the user launched the process). */
  allowFileAccess: boolean;
}

export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface ToolDef {
  /** [A-Za-z0-9_-], max 64 chars. Platform tools should be prefixed: meta_*, google_*. */
  name: string;
  title?: string;
  description: string;
  /** Either a zod schema (validated before the handler runs) ... */
  schema?: z.ZodType;
  /** ... or a raw JSON Schema (e.g. from the engine catalog; the engine validates it). */
  inputSchema?: Record<string, unknown>;
  annotations?: ToolAnnotations;
  /** Return any JSON value. Return {ok:false, error} (or throw) to signal a tool error. */
  handler(args: Record<string, unknown>, ctx: ToolContext): unknown | Promise<unknown>;
}

/** Typed helper: args are inferred from the zod schema. */
export function defineTool<S extends z.ZodType>(def: Omit<ToolDef, "schema" | "handler" | "inputSchema"> & {
  schema: S;
  handler(args: z.infer<S>, ctx: ToolContext): unknown | Promise<unknown>;
}): ToolDef {
  return def as unknown as ToolDef;
}

const NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const isValidToolName = (n: string): boolean => NAME_RE.test(n);

/** JSON Schema advertised in tools/list (always an object schema, no $schema key). */
export function toolInputSchema(t: ToolDef): Record<string, unknown> {
  let s: Record<string, unknown>;
  if (t.schema) {
    try {
      s = z.toJSONSchema(t.schema, { unrepresentable: "any", io: "input" }) as Record<string, unknown>;
    } catch {
      s = { type: "object" };
    }
  } else s = structuredClone(t.inputSchema ?? { type: "object" });
  delete s.$schema;
  if (s.type === undefined) s.type = "object";
  else if (s.type !== "object") s = { type: "object", properties: {} };
  return s;
}
