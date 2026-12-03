// Catalog JSON Schemas as *input* schemas. The engine renders zod schemas with z.toJSONSchema's
// default "output" mode, which lists every field that has a .default() under `required` (after
// parsing they are always present). Callers (OpenAPI codegen, Composio, MCP clients, LLMs) need
// the input view: a field with a default is optional. This module normalizes any catalog schema
// to that view, so GET /api/v1/catalog, openapi.json, MCP `catalog {name}` and `--tools all`
// agree with the MCP core tools (which already use io:"input"). Idempotent: safe to apply to a
// schema the engine already rendered in input mode.

import { catalog, type CatalogEntry } from "@paperbid/engine";

type Json = Record<string, unknown>;

const isObj = (x: unknown): x is Json => !!x && typeof x === "object" && !Array.isArray(x);

function walk(node: unknown, depth: number): unknown {
  if (depth > 64) return node;
  if (Array.isArray(node)) return node.map((x) => walk(x, depth + 1));
  if (!isObj(node)) return node;
  const out: Json = {};
  for (const [k, v] of Object.entries(node)) {
    if ((k === "properties" || k === "$defs" || k === "definitions" || k === "patternProperties") && isObj(v)) {
      // Maps of name -> schema (a property may itself be called "default" or "enum").
      out[k] = Object.fromEntries(Object.entries(v).map(([name, sub]) => [name, walk(sub, depth + 1)]));
      continue;
    }
    // `default`, `const`, `enum` and `examples` hold data, not schemas.
    out[k] = k === "default" || k === "const" || k === "enum" || k === "examples" ? v : walk(v, depth + 1);
  }
  if (isObj(out.properties) && Array.isArray(out.required)) {
    const props = out.properties;
    const required = (out.required as unknown[]).filter((name) => {
      if (typeof name !== "string") return true;
      const p = props[name];
      return !(isObj(p) && "default" in p);
    });
    if (required.length) out.required = required;
    else delete out.required;
  }
  return out;
}

/** Input view of a JSON Schema: properties that have a `default` are not required. */
export function toInputSchema(schema: unknown): unknown {
  return walk(schema, 0);
}

let cached: CatalogEntry[] | null = null;

/** The engine catalog with input-mode JSON Schemas (computed once per process). */
export function catalogEntries(): CatalogEntry[] {
  if (!cached) cached = catalog().map((e) => ({ ...e, inputSchema: toInputSchema(e.inputSchema) }));
  return cached;
}
