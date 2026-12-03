// OWNER: api-compat. Graph API plumbing shared by the Meta compat layer: versions, the `fields`
// parameter grammar (nested edges + modifiers), parameter decoding, cursor paging and the error
// envelope. Sources (verified 2026-11):
//   - Graph API changelog / versions: https://developers.facebook.com/docs/graph-api/changelog
//     (v27.0 released 2026-11-04; Marketing API v24.0 available until 2026-10-06)
//   - Field expansion & modifiers: https://developers.facebook.com/docs/graph-api/guides/field-expansion
//   - Paging: https://developers.facebook.com/docs/graph-api/results
//   - Errors: https://developers.facebook.com/docs/graph-api/guides/error-handling

import { hash } from "../../core/rng.ts";
import type { SimError } from "../../core/types.ts";
import { UTC_ZONE, wallTime, zoneOffsetMinutes } from "../../core/time.ts";

export const META_GRAPH_VERSION = "v27.0";
/** Marketing API versions that still answer (v24.0 expired 2026-10-06). */
export const META_ACCEPTED_VERSIONS = ["v25.0", "v26.0", "v27.0"] as const;
/** Versions that answer with error #2635 (deprecated Ads API version). */
export const META_EXPIRED_VERSIONS = ["v18.0", "v19.0", "v20.0", "v21.0", "v22.0", "v23.0", "v24.0"] as const;
export const META_VERSION_SOURCE = "https://developers.facebook.com/docs/graph-api/changelog";
/** Default page size for edges and insights. */
export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 5000;

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export interface GraphErrorBody {
  error: {
    message: string;
    type: string;
    code: number;
    error_subcode?: number;
    is_transient?: boolean;
    error_user_title?: string;
    error_user_msg?: string;
    fbtrace_id: string;
  };
}

export class GraphError extends Error {
  readonly status: number;
  readonly code: number;
  readonly subcode?: number;
  readonly type: string;
  readonly userTitle?: string;
  readonly userMsg?: string;
  readonly transient: boolean;
  constructor(opts: { message: string; code?: number; subcode?: number; status?: number; type?: string; userTitle?: string; userMsg?: string; transient?: boolean }) {
    super(opts.message);
    this.code = opts.code ?? 100;
    this.subcode = opts.subcode;
    this.status = opts.status ?? 400;
    this.type = opts.type ?? "OAuthException";
    this.userTitle = opts.userTitle;
    this.userMsg = opts.userMsg;
    this.transient = opts.transient ?? false;
  }
}

/** "(#100) Invalid parameter" helper. */
export const invalidParam = (message: string, userTitle?: string, userMsg?: string, subcode?: number) =>
  new GraphError({ message: message.startsWith("(#") ? message : `(#100) ${message}`, code: 100, subcode, userTitle, userMsg });

export const fbtraceId = (...parts: Array<string | number>) => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  let h = hash("fbtrace", ...parts);
  let s = "A";
  for (let i = 0; i < 22; i++) {
    h = hash(h, i);
    s += alphabet[h % alphabet.length];
  }
  return s;
};

export function graphErrorBody(e: GraphError, trace: string): GraphErrorBody {
  return {
    error: {
      message: e.message,
      type: e.type,
      code: e.code,
      ...(e.subcode !== undefined ? { error_subcode: e.subcode } : {}),
      is_transient: e.transient,
      ...(e.userTitle ? { error_user_title: e.userTitle } : {}),
      ...(e.userMsg ? { error_user_msg: e.userMsg } : {}),
      fbtrace_id: trace,
    },
  };
}

/** Engine SimError (already Graph-shaped for API actors) -> GraphError. */
export function fromSimError(err: SimError): GraphError {
  const code = typeof err.platformCode === "number" ? err.platformCode : err.code === "not_found" ? 100 : err.transient ? 2 : 100;
  const bare = err.message.replace(/^\(#\d+\)\s*/, "");
  const message = `(#${code}) ${bare}`;
  const status = err.transient ? (code === 17 || code === 80004 || code === 613 ? 400 : 500) : 400;
  return new GraphError({
    message,
    code,
    subcode: err.code === "not_found" ? 33 : undefined,
    status,
    userTitle: err.title,
    userMsg: err.title && err.title !== bare ? bare : undefined,
    transient: !!err.transient,
  });
}

export const unknownObject = (id: string) =>
  new GraphError({
    message: `Unsupported get request. Object with ID '${id}' does not exist, cannot be loaded due to missing permissions, or does not support this operation. Please read the Graph API documentation at https://developers.facebook.com/docs/graph-api`,
    code: 100,
    subcode: 33,
    type: "GraphMethodException",
  });

export const unknownPath = (path: string) => new GraphError({ message: `Unknown path components: /${path}`, code: 2500, type: "OAuthException" });

export const nonexistingField = (field: string, nodeType: string) => invalidParam(`Tried accessing nonexisting field (${field}) on node type (${nodeType})`);

// ---------------------------------------------------------------------------------------------
// fields=... parsing
// ---------------------------------------------------------------------------------------------

export interface FieldSpec {
  name: string;
  /** .limit(5).date_preset(last_7d) -> {limit:"5", date_preset:"last_7d"} */
  modifiers: Record<string, string>;
  /** Sub-fields in braces (null = default fields). */
  children: FieldSpec[] | null;
}

/** Parse "id,name,insights.date_preset(last_7d){spend,impressions},adsets.limit(2){name}". */
export function parseFields(input: string | undefined | null): FieldSpec[] {
  if (!input) return [];
  let i = 0;
  const s = input;
  const list = (close: string | null): FieldSpec[] => {
    const out: FieldSpec[] = [];
    while (i < s.length) {
      while (s[i] === " " || s[i] === ",") i++;
      if (close && s[i] === close) {
        i++;
        return out;
      }
      if (i >= s.length) break;
      let name = "";
      while (i < s.length && /[A-Za-z0-9_]/.test(s[i]!)) name += s[i++];
      if (!name) throw invalidParam(`Syntax error "Expected name." at character ${i}: ${s}`);
      const spec: FieldSpec = { name, modifiers: {}, children: null };
      while (s[i] === ".") {
        i++;
        let mod = "";
        while (i < s.length && /[A-Za-z0-9_]/.test(s[i]!)) mod += s[i++];
        if (s[i] !== "(") throw invalidParam(`Syntax error "Expected "("." at character ${i}: ${s}`);
        i++;
        let depth = 1;
        let arg = "";
        while (i < s.length && depth > 0) {
          const c = s[i]!;
          if (c === "(" || c === "{" || c === "[") depth++;
          if (c === ")" || c === "}" || c === "]") depth--;
          if (depth > 0) arg += c;
          i++;
        }
        if (depth > 0) throw invalidParam(`Syntax error "Expected ")"." at character ${i}: ${s}`);
        spec.modifiers[mod] = arg;
      }
      if (s[i] === "{") {
        i++;
        spec.children = list("}");
      }
      out.push(spec);
      while (s[i] === " ") i++;
      if (s[i] === ",") i++;
      else if (close && s[i] === close) {
        i++;
        return out;
      } else if (i < s.length && s[i] !== ",") throw invalidParam(`Syntax error "Expected end of string instead of "${s[i]}"." at character ${i}: ${s}`);
    }
    if (close) throw invalidParam(`Syntax error "Expected "${close}"." at character ${i}: ${s}`);
    return out;
  };
  return list(null);
}

// ---------------------------------------------------------------------------------------------
// Parameters
// ---------------------------------------------------------------------------------------------

export type Params = Record<string, unknown>;

/** Graph params arrive as strings (query string / form) or JSON; decode JSON-looking values. */
export function jsonParam(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
    try {
      return JSON.parse(t);
    } catch {
      // Graph accepts the PHP-ish single-quoted form too: {'since':'2026-11-01'}
      try {
        return JSON.parse(t.replace(/'/g, '"'));
      } catch {
        throw invalidParam(`Invalid parameter: could not parse JSON value ${t.slice(0, 80)}`);
      }
    }
  }
  return v;
}

/** List params: JSON array, or comma separated. */
export function listParam(v: unknown): string[] | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const x = jsonParam(v);
  if (Array.isArray(x)) return x.map(String);
  return String(x)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export const boolParam = (v: unknown): boolean | undefined => (v === undefined ? undefined : v === true || v === "true" || v === "1" || v === 1);

/** Minor units (cents) -> dollars, validating like the Marketing API. */
export function centsParam(v: unknown, name: string): number {
  const n = typeof v === "number" ? v : Number(String(v));
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) throw invalidParam(`Invalid parameter`, "Invalid budget", `${name} must be a whole number in your account currency's minor unit (cents for USD), e.g. 5000 for $50.00.`);
  return n / 100;
}

export const toCents = (dollars: number | null | undefined): string | undefined => (dollars === null || dollars === undefined ? undefined : String(Math.round(dollars * 100)));

/** "2026-11-30T09:00:00.000Z" -> "2026-11-30T03:00:00-0600" (Graph datetime format). Ad-account objects
 * report times in the ad account's time zone (pass `tz`); others in UTC ("+0000"). */
export function graphTime(iso: string | null | undefined, tz: string = UTC_ZONE): string | undefined {
  if (!iso) return undefined;
  const off = zoneOffsetMinutes(Date.parse(iso), tz);
  const sign = off < 0 ? "-" : "+";
  const a = Math.abs(off);
  return wallTime(iso, tz).replace(/\.\d{3}Z$/, "").replace(/Z$/, "") + sign + String(Math.floor(a / 60)).padStart(2, "0") + String(a % 60).padStart(2, "0");
}

/** Graph datetime (ISO 8601 with offset, or unix seconds) -> sim ISO. */
export function parseGraphTime(v: unknown, name: string): string {
  if (typeof v === "number" || (typeof v === "string" && /^\d{9,11}$/.test(v))) return new Date(Number(v) * 1000).toISOString();
  const s = String(v);
  const norm = s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const ms = Date.parse(norm);
  if (Number.isNaN(ms)) throw invalidParam(`Invalid parameter`, "Invalid date", `${name} must be an ISO 8601 date-time like 2026-12-01T09:00:00-0600, or a UNIX timestamp.`);
  const d = new Date(ms);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

/** Decimal metric as Graph formats it: strings, at most 6 decimals, no trailing zeros. */
export function num(v: number | null | undefined, decimals = 6): string | undefined {
  if (v === null || v === undefined || !Number.isFinite(v)) return undefined;
  const r = Number(v.toFixed(decimals));
  return String(r);
}
export const int = (v: number | null | undefined): string => String(Math.round(v ?? 0));
export const money = (v: number | null | undefined): string => String(Math.round((v ?? 0) * 100) / 100);

// ---------------------------------------------------------------------------------------------
// Paging
// ---------------------------------------------------------------------------------------------

export const encodeCursor = (offset: number) => btoa(`paperbid:${offset}`).replace(/=+$/, "");
export function decodeCursor(c: unknown): number {
  if (typeof c !== "string" || !c) return 0;
  try {
    const s = atob(c);
    const m = /^paperbid:(\d+)$/.exec(s);
    if (m) return Number(m[1]);
  } catch {
    // fallthrough
  }
  throw invalidParam("(#100) Invalid cursor", "Invalid cursor", "The paging cursor is invalid or has expired. Start again without `after`.");
}

export interface Page<T> {
  data: T[];
  paging?: { cursors: { before: string; after: string }; next?: string; previous?: string };
}

/** Slice a list with Graph-style cursor paging. `baseUrl` is the request URL without paging params. */
export function paginate<T>(items: T[], params: Params, baseUrl: string | null, limitDefault = DEFAULT_LIMIT): Page<T> {
  const rawLimit = params.limit === undefined ? limitDefault : Number(params.limit);
  if (!Number.isInteger(rawLimit) || rawLimit < 1) throw invalidParam("(#100) The parameter limit must be a positive integer");
  const limit = Math.min(MAX_LIMIT, rawLimit);
  let offset = params.after !== undefined ? decodeCursor(params.after) : 0;
  if (params.before !== undefined) offset = Math.max(0, decodeCursor(params.before) - limit);
  if (params.offset !== undefined) offset = Math.max(0, Number(params.offset) || 0);
  const data = items.slice(offset, offset + limit);
  if (!items.length || !data.length) return { data };
  const page: Page<T> = { data, paging: { cursors: { before: encodeCursor(offset), after: encodeCursor(offset + data.length) } } };
  if (baseUrl) {
    const u = (extra: Record<string, string>) => {
      const url = new URL(baseUrl);
      url.searchParams.delete("after");
      url.searchParams.delete("before");
      url.searchParams.delete("offset");
      url.searchParams.set("limit", String(limit));
      for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
      return url.toString();
    };
    if (offset + data.length < items.length) page.paging!.next = u({ after: encodeCursor(offset + data.length) });
    if (offset > 0) page.paging!.previous = u({ before: encodeCursor(offset) });
  }
  return page;
}
