// Turn loosely-typed input (CLI `key=value` pairs, REST query strings) into a JSON payload,
// guided by the command/query JSON Schema from the engine catalog. Example:
//   ["name=Spring sale", "dailyBudget=50", "targeting.ageMin=18", "countries=US,CA"]
//   -> { name: "Spring sale", dailyBudget: 50, targeting: { ageMin: 18 }, countries: ["US","CA"] }
// Rules: `key=value` is coerced by the schema type at that path (string stays a string,
// number/integer/boolean are parsed, arrays split on commas unless the value is JSON);
// `key:=json` is always raw JSON (httpie style). Unknown paths fall back to inference.

type Schema = Record<string, unknown>;

function asSchema(x: unknown): Schema | null {
  return x && typeof x === "object" ? (x as Schema) : null;
}

/** Collect the candidate types a schema allows (handles anyOf/oneOf/nullable/const/enum). */
function typesOf(schema: Schema | null): Set<string> {
  const out = new Set<string>();
  if (!schema) return out;
  const t = schema.type;
  if (typeof t === "string") out.add(t);
  else if (Array.isArray(t)) for (const x of t) out.add(String(x));
  for (const k of ["anyOf", "oneOf", "allOf"]) {
    const list = schema[k];
    if (Array.isArray(list)) for (const sub of list) for (const x of typesOf(asSchema(sub))) out.add(x);
  }
  if (schema.const !== undefined) out.add(typeof schema.const);
  if (Array.isArray(schema.enum)) for (const v of schema.enum) out.add(v === null ? "null" : typeof v);
  return out;
}

/** Schema at a property path (follows properties / anyOf branches / additionalProperties). */
export function schemaAt(root: unknown, path: string[]): Schema | null {
  let cur = asSchema(root);
  for (const key of path) {
    if (!cur) return null;
    cur = childSchema(cur, key);
  }
  return cur;
}

function childSchema(s: Schema, key: string): Schema | null {
  const props = asSchema(s.properties);
  if (props && Object.hasOwn(props, key)) return asSchema(props[key]);
  for (const k of ["anyOf", "oneOf", "allOf"]) {
    const list = s[k];
    if (Array.isArray(list))
      for (const sub of list) {
        const found = childSchema(asSchema(sub) ?? {}, key);
        if (found) return found;
      }
  }
  if (/^\d+$/.test(key) && asSchema(s.items)) return asSchema(s.items);
  const ap = asSchema(s.additionalProperties);
  return ap;
}

function infer(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(raw) && raw.length < 16) return Number(raw);
  if (/^[[{"]/.test(raw)) {
    try {
      return JSON.parse(raw);
    } catch {
      /* fall through */
    }
  }
  return raw;
}

/** Coerce one raw string by its schema. */
export function coerceValue(raw: string, schema: Schema | null): unknown {
  const types = typesOf(schema);
  if (types.size === 0) return infer(raw);
  if (raw === "null" && types.has("null")) return null;
  if (types.has("array") && !types.has("string")) {
    if (raw.trim().startsWith("[")) {
      try {
        return JSON.parse(raw);
      } catch {
        /* split below */
      }
    }
    const items = asSchema(schema?.items) ?? null;
    if (raw === "") return [];
    return raw.split(",").map((p) => coerceValue(p.trim(), items));
  }
  if ((types.has("number") || types.has("integer")) && /^-?\d+(\.\d+)?(e-?\d+)?$/i.test(raw)) return Number(raw);
  if (types.has("boolean") && (raw === "true" || raw === "false")) return raw === "true";
  if (types.has("string")) return raw;
  if (types.has("object") && raw.trim().startsWith("{")) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return infer(raw);
}

/** Path segments that would reach Object.prototype (prototype pollution). Always refused. */
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

export function assertSafeKey(key: string, full: string): void {
  if (FORBIDDEN_KEYS.has(key)) throw new Error(`Invalid key "${full}": "${key}" is not allowed.`);
}

function setPath(target: Record<string, unknown>, path: string[], value: unknown) {
  const full = path.join(".");
  for (const k of path) assertSafeKey(k.replace(/\[\]$/, ""), full);
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i];
    // Only descend into own properties: never follow inherited ones.
    const next = Object.hasOwn(cur, k) ? cur[k] : undefined;
    if (!next || typeof next !== "object") cur[k] = /^\d+$/.test(path[i + 1]) ? [] : {};
    cur = cur[k] as Record<string, unknown>;
  }
  const last = path[path.length - 1];
  if (last.endsWith("[]")) {
    const k = last.slice(0, -2);
    const existing = Object.hasOwn(cur, k) ? cur[k] : undefined;
    const arr = Array.isArray(existing) ? (existing as unknown[]) : [];
    arr.push(...(Array.isArray(value) ? value : [value]));
    cur[k] = arr;
  } else cur[last] = value;
}

/** Parse `key=value` / `key:=json` pairs into a payload object using the schema. */
export function pairsToPayload(pairs: string[], schema?: unknown, base: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = structuredClone(base);
  for (const pair of pairs) {
    const rawJson = /^([^=:]+):=([\s\S]*)$/.exec(pair);
    const plain = /^([^=]+)=([\s\S]*)$/.exec(pair);
    if (!rawJson && !plain) throw new Error(`Expected key=value (or key:=json), got "${pair}"`);
    const key = (rawJson ?? plain)![1].trim();
    const raw = (rawJson ?? plain)![2];
    const path = key.split(".").filter(Boolean);
    if (path.length === 0) throw new Error(`Empty key in "${pair}"`);
    for (const k of path) assertSafeKey(k.replace(/\[\]$/, ""), key);
    let value: unknown;
    if (rawJson) {
      try {
        value = JSON.parse(raw);
      } catch (e) {
        throw new Error(`Invalid JSON for ${key}: ${(e as Error).message}`);
      }
    } else {
      const cleanPath = path.map((p) => p.replace(/\[\]$/, ""));
      const s = schemaAt(schema, cleanPath);
      value = key.endsWith("[]") ? coerceValue(raw, asSchema(s?.items) ?? null) : coerceValue(raw, s);
    }
    setPath(out, path, value);
  }
  return out;
}

/** URLSearchParams -> params object. `params` (JSON) is merged first; other keys are coerced. */
export function searchParamsToPayload(sp: URLSearchParams, schema?: unknown, ignore: string[] = []): Record<string, unknown> {
  let base: Record<string, unknown> = {};
  const p = sp.get("params");
  if (p) {
    const parsed = JSON.parse(p) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("params must be a JSON object");
    base = stripForbiddenKeys(parsed) as Record<string, unknown>;
  }
  const pairs: string[] = [];
  for (const [k, v] of sp) if (k !== "params" && !ignore.includes(k)) pairs.push(`${k}=${v}`);
  return pairsToPayload(pairs, schema, base);
}

/** Deep copy without __proto__ / prototype / constructor keys (JSON.parse keeps them as own keys). */
export function stripForbiddenKeys(v: unknown, depth = 0): unknown {
  if (depth > 64 || !v || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x) => stripForbiddenKeys(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (!FORBIDDEN_KEYS.has(k)) out[k] = stripForbiddenKeys(x, depth + 1);
  return out;
}
