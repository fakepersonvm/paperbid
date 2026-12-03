// The engine: pure functions over SimState.
//   createWorkspace(opts)     -> SimState
//   apply(state, command)     -> CommandResult (new state; input never mutated)
//   advance(state, hours)     -> SimState (runs every system's tick hour by hour)
//   query(state, name, params)-> data
// Every client (web, API, CLI, MCP) goes through these four functions.

import { SCHEMA_VERSION } from "./migrate.ts";
import { z } from "zod";
import { createRng, hash } from "./rng.ts";
import { addHours, hourOf, type ISODateTime } from "./time.ts";
import {
  SimFailure,
  type Actor,
  type Command,
  type CommandDef,
  type CommandResult,
  type Ctx,
  type QueryDef,
  type SimError,
  type SimState,
  type SimSystem,
} from "./types.ts";
import { SYSTEMS } from "../systems.ts";
import { setCommandLookup } from "./registry.ts";
import { sanitizeLogEntry } from "./sanitize.ts";

const MAX_ADVANCE_HOURS = 24 * 120;
const MAX_LOG = 5000;
const MAX_NOTIFICATIONS = 300;

function buildIndex() {
  const commands = new Map<string, CommandDef>();
  const queries = new Map<string, QueryDef>();
  for (const sys of SYSTEMS) {
    for (const c of sys.commands ?? []) {
      if (commands.has(c.type)) throw new Error(`Duplicate command type: ${c.type}`);
      commands.set(c.type, c);
    }
    for (const q of sys.queries ?? []) {
      if (queries.has(q.name)) throw new Error(`Duplicate query name: ${q.name}`);
      queries.set(q.name, q);
    }
  }
  return { commands, queries };
}

let index: ReturnType<typeof buildIndex> | null = null;
const idx = () => (index ??= buildIndex());
setCommandLookup((type) => idx().commands.get(type));

function makeCtx(draft: SimState, actor: Actor, streamKey: string | number, refs?: string[]): Ctx {
  return {
    now: draft.now,
    rng: createRng(hash(draft.seed, streamKey)),
    actor,
    nextId(key) {
      const n = (draft.counters[key] ?? 0) + 1;
      draft.counters[key] = n;
      return n;
    },
    notify(n) {
      const id = `ntf_${this.nextId("notification")}`;
      draft.notifications.unshift({ ...n, id, at: draft.now, read: false });
      if (draft.notifications.length > MAX_NOTIFICATIONS) draft.notifications.length = MAX_NOTIFICATIONS;
    },
    ref(id) {
      refs?.push(id);
    },
  };
}

export interface CreateWorkspaceOptions {
  name?: string;
  seed?: number;
  /** Sim start, e.g. "2026-11-29T09:00:00.000Z". Defaults to a fixed date for determinism. */
  start?: ISODateTime;
  id?: string;
}

export function createWorkspace(opts: CreateWorkspaceOptions = {}): SimState {
  const seed = opts.seed ?? 1;
  const start = new Date(opts.start ?? "2026-11-30T09:00:00.000Z");
  start.setUTCMinutes(0, 0, 0);
  const now = start.toISOString();
  const state: SimState = {
    schemaVersion: SCHEMA_VERSION,
    id: opts.id ?? `ws_${hash(seed, now).toString(36)}`,
    name: opts.name ?? "My workspace",
    seed,
    now,
    startedAt: now,
    accounts: {},
    brands: {},
    meta: {} as SimState["meta"],
    google: {} as SimState["google"],
    chaos: {} as SimState["chaos"],
    stats: [],
    log: [],
    notifications: [],
    scenario: null,
    settings: { chaosLevel: 1, reportingDelay: true, coaching: true },
    counters: {},
  };
  for (const sys of SYSTEMS) sys.init?.(state, makeCtx(state, "system", `init:${sys.id}`));
  return state;
}

function formatZodError(err: z.ZodError): SimError {
  const issue = err.issues[0];
  if (issue?.code === "unrecognized_keys" && issue.keys.length) {
    const field = [...issue.path, issue.keys[0]!].join(".");
    return { code: "invalid_parameter", title: "Invalid parameter", message: `Invalid parameter: ${field}: unknown field`, field };
  }
  const field = issue?.path.join(".") || undefined;
  return {
    code: "invalid_parameter",
    title: "Invalid parameter",
    message: field ? `Invalid parameter: ${field}: ${issue?.message}` : `Invalid parameter: ${issue?.message ?? "unknown"}`,
    field,
  };
}

export function apply<T = unknown>(state: SimState, cmd: Command): CommandResult<T> {
  const actor = cmd.actor ?? "user";
  const def = idx().commands.get(cmd.type);
  const seq = (state.log.at(-1)?.seq ?? 0) + 1;
  const reject = (error: SimError): CommandResult<T> => {
    // Failed attempts are recorded too (activity history + scenario grading). Only the log changes, so
    // the new state shares every other slice with the input (states are immutable values: never mutate
    // a state you passed to or got from apply/advance).
    const next: SimState = { ...state, log: state.log.slice() };
    pushLog(next, { seq, at: state.now, actor, type: cmd.type, payload: safePayload(cmd.payload), ok: false, error });
    return { ok: false, state: next, error };
  };
  if (!def) return reject({ code: "unknown_command", message: `Unknown command: ${cmd.type}` });
  const parsed = def.schema.safeParse(cmd.payload ?? {});
  if (!parsed.success) return reject(formatZodError(parsed.error));
  // API strictness: the real Graph API and Google Ads API reject unknown fields instead of ignoring
  // them. Zod's plain objects strip unknown keys, so diff the raw input against the parsed output.
  // Only external callers (REST / CLI / MCP) are checked; looseObject schemas keep pass-through.
  if (STRICT_ACTORS.has(actor)) {
    const unknown = findUnknownKey(cmd.payload ?? {}, parsed.data, []);
    if (unknown) return reject(unknownFieldError(cmd.type, unknown));
  }
  // Ids are used as keys into state records (`draft.accounts[p.accountId] ?? fail(...)`). An id like
  // "__proto__" or "toString" would find a built-in instead of failing, and the handler would then
  // write to Object.prototype for the whole process. No real id ever has one of these names.
  const reserved = findReservedId(parsed.data, []);
  if (reserved) return reject({ code: "not_found", title: "Not found", field: reserved.join("."), message: `No object with that id exists (${reserved.join(".")}).` });
  // Control characters never belong in names or ad text (both platforms reject them). Engine-internal
  // actors are trusted.
  if (actor !== "system" && actor !== "scenario") {
    const bad = findControlChar(parsed.data, []);
    if (bad) return reject(controlCharError(cmd.type, bad));
  }

  if (actor !== "system" && actor !== "scenario") {
    // injectFailure is read-only on state; its ctx only supplies the command's rng stream (forked, so
    // it doesn't shift the handler's sequence) and is discarded.
    const probe = makeCtx(state, actor, `cmd:${seq}`);
    for (const sys of SYSTEMS) {
      const injected = sys.injectFailure?.(state, cmd, probe);
      if (injected) return reject(injected);
    }
  }
  const draft = structuredClone(state);
  const refs: string[] = [];
  const ctx = makeCtx(draft, actor, `cmd:${seq}`, refs);
  try {
    const data = def.handler(draft, parsed.data, ctx) as T;
    if (cmd.type === "account.create") {
      const id = (data as { id?: string } | undefined)?.id;
      if (id) for (const sys of SYSTEMS) sys.onAccountCreated?.(draft, ctx, id);
    }
    if (cmd.type === "account.addFunds") {
      const p = parsed.data as { accountId?: string; amount?: number };
      if (p.accountId && p.amount) for (const sys of SYSTEMS) sys.onFundsAdded?.(draft, ctx, p.accountId, p.amount);
    }
    pushLog(draft, { seq, at: draft.now, actor, type: cmd.type, payload: parsed.data, ok: true, refs });
    return { ok: true, state: draft, data };
  } catch (e) {
    if (e instanceof SimFailure) return reject(e.error);
    return reject({ code: "internal", message: `An unexpected error occurred. Please retry your request later. (${(e as Error).message})`, transient: false });
  }
}

const STRICT_ACTORS = new Set<Actor>(["api", "mcp", "cli"]);

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** First input key path that the parsed output doesn't contain (i.e. zod stripped it), or null. */
export function findUnknownKey(input: unknown, output: unknown, path: string[]): string[] | null {
  if (isPlain(input) && isPlain(output)) {
    for (const [k, v] of Object.entries(input)) {
      if (v === undefined) continue;
      if (!(k in output)) return [...path, k];
      const deeper = findUnknownKey(v, output[k], [...path, k]);
      if (deeper) return deeper;
    }
    return null;
  }
  if (Array.isArray(input) && Array.isArray(output)) {
    for (let i = 0; i < Math.min(input.length, output.length); i++) {
      const deeper = findUnknownKey(input[i], output[i], [...path, String(i)]);
      if (deeper) return deeper;
    }
  }
  return null;
}

/** Platform-shaped "unknown field" error. */
export function unknownFieldError(type: string, path: string[]): SimError {
  const field = path.join(".");
  const name = path.at(-1)!;
  if (type.startsWith("meta.")) {
    return { code: "invalid_parameter", title: "Invalid parameter", platformCode: 100, field, message: `(#100) Param ${field} is not a valid parameter. Check the field name and try again.` };
  }
  if (type.startsWith("google.")) {
    const at = path.slice(0, -1).join(".") || "request";
    return { code: "invalid_parameter", title: "Invalid argument", platformCode: "INVALID_ARGUMENT", field, message: `Invalid JSON payload received. Unknown name "${name}" at '${at}': Cannot find field.` };
  }
  return { code: "invalid_parameter", title: "Invalid parameter", field, message: `Invalid parameter: ${field}: unknown field` };
}

// C0 / C1 control characters. Tab, LF and CR are allowed in free text (ad body copy, CSV uploads)
// but not in names.
// eslint-disable-next-line no-control-regex
const CONTROL_ANY = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_NAME = /[\u0000-\u001f\u007f-\u009f]/;
const isNameKey = (k: string | undefined) => !!k && (k === "name" || k === "title" || /Name$/.test(k));

const RESERVED_KEYS = new Set(Object.getOwnPropertyNames(Object.prototype).concat("prototype"));
const isIdKey = (k: string | undefined) => !!k && /(?:^|[a-z])(?:id|Id|ID|ids|Ids|IDs|key|Key|keys|Keys)$/.test(k);

/** Path of the first id-like field (key ending in Id / Ids / Key / Keys, or `id` / `ids` / `key`) whose value is the name of
 * an Object.prototype property, or null. Arrays inherit their key from the field that holds them. */
export function findReservedId(v: unknown, path: string[], idField = false, depth = 0): string[] | null {
  if (typeof v === "string") return idField && RESERVED_KEYS.has(v) ? path : null;
  if (!v || typeof v !== "object" || depth > 32) return null;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const hit = findReservedId(v[i], [...path, String(i)], idField, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const hit = findReservedId(x, [...path, k], isIdKey(k), depth + 1);
    if (hit) return hit;
  }
  return null;
}

/** Path of the first string in a parsed payload that holds a disallowed control character, or null. */
export function findControlChar(v: unknown, path: string[], depth = 0): string[] | null {
  if (typeof v === "string") return (isNameKey(path.at(-1)) ? CONTROL_NAME : CONTROL_ANY).test(v) ? path : null;
  if (!v || typeof v !== "object" || depth > 32) return null;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const hit = findControlChar(v[i], [...path, String(i)], depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const hit = findControlChar(x, [...path, k], depth + 1);
    if (hit) return hit;
  }
  return null;
}

/** Platform-shaped "illegal characters" error. Google Ads: StringFormatError.ILLEGAL_CHARS
 * ("The input string value contains disallowed characters."); Meta: (#100) Invalid parameter. */
export function controlCharError(type: string, path: string[]): SimError {
  const field = path.join(".") || "payload";
  if (type.startsWith("google.")) {
    return { code: "invalid_parameter", title: "Illegal characters", platformCode: "STRING_FORMAT_ERROR.ILLEGAL_CHARS", field, message: `The input string value contains disallowed characters. (${field})` };
  }
  if (type.startsWith("meta.")) {
    return { code: "invalid_parameter", title: "Invalid parameter", platformCode: 100, field, message: `(#100) Invalid parameter: ${field} contains characters that aren't allowed. Remove control characters and try again.` };
  }
  return { code: "invalid_parameter", title: "Invalid parameter", field, message: `Invalid parameter: ${field} can't contain control characters.` };
}

/** Payloads are logged as given; clone so a caller mutating its object later can't change history. */
function safePayload(p: unknown): unknown {
  try {
    return p === undefined ? undefined : structuredClone(p);
  } catch {
    return String(p);
  }
}

/** Append a log entry. Payloads are sanitized first (blobs described, long strings cut; see
 * sanitize.ts), so one image upload or a burst of failed retries can't bloat the saved state in any
 * client. sanitizeLogEntry copies on change, so the handler's parsed payload is never mutated. */
function pushLog(s: SimState, entry: SimState["log"][number]) {
  sanitizeLogEntry(entry);
  s.log.push(entry);
  if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG);
}

/** Run one simulated hour on `draft` (mutates it). A system whose tick throws is skipped for that
 * hour with one "Simulation error" notification per system per day, so one bad brand/account can't
 * stop the clock for the whole workspace. */
function stepHour(draft: SimState): void {
  const from = draft.now;
  const to = addHours(from, 1);
  const window = { from, to, dayStart: hourOf(from) === 0 };
  for (const sys of SYSTEMS) {
    if (!sys.tick) continue;
    const ctx = makeCtx(draft, "system", `tick:${sys.id}:${from}`);
    try {
      sys.tick(draft, ctx, window);
    } catch (e) {
      const day = from.slice(0, 10);
      const key = `tick_error:${sys.id}:${day}`;
      if (!draft.counters[key]) {
        draft.counters[key] = 1;
        ctx.notify({
          platform: "system",
          severity: "error",
          title: "Simulation error",
          body: `The ${sys.id} simulation skipped ${from.slice(11, 16)} UTC on ${day} because of an internal error (${(e as Error)?.message ?? String(e)}). Other systems kept running. Check recently added brands or settings.`,
        });
      }
    }
  }
  draft.now = to;
  pruneTickErrorCounters(draft, window.dayStart);
}

/** Drop tick_error:* counters older than a week (they only dedupe notifications). */
function pruneTickErrorCounters(draft: SimState, dayStart: boolean) {
  if (!dayStart) return;
  const cutoff = addHours(draft.now, -24 * 7).slice(0, 10);
  for (const k of Object.keys(draft.counters)) if (k.startsWith("tick_error:") && k.slice(-10) < cutoff) delete draft.counters[k];
}

export function advance(state: SimState, hours: number): SimState {
  const n = Math.max(0, Math.min(MAX_ADVANCE_HOURS, Math.floor(hours)));
  const draft = structuredClone(state);
  for (let i = 0; i < n; i++) stepHour(draft);
  return draft;
}

export interface AdvanceProgress {
  /** The working state. It is the SAME object on every yield (no per-chunk clone): read it, don't
   * mutate it, and structuredClone it if you need to keep a snapshot. The last yield is the result. */
  state: SimState;
  hoursDone: number;
  hoursTotal: number;
  done: boolean;
}

/**
 * Incremental advance for UIs: same result as advance(state, hours) (same determinism), but yields
 * after every `chunkHours` simulated hours (default one day) so a browser can update a progress bar
 * or yield to the event loop / run in a Web Worker between chunks. The input state is never mutated.
 */
export function* advanceIter(state: SimState, hours: number, opts: { chunkHours?: number } = {}): Generator<AdvanceProgress, SimState, void> {
  const n = Math.max(0, Math.min(MAX_ADVANCE_HOURS, Math.floor(hours)));
  const chunk = Math.max(1, Math.floor(opts.chunkHours ?? 24));
  const draft = structuredClone(state);
  let i = 0;
  if (n === 0) yield { state: draft, hoursDone: 0, hoursTotal: 0, done: true };
  while (i < n) {
    const end = Math.min(n, i + chunk);
    for (; i < end; i++) stepHour(draft);
    yield { state: draft, hoursDone: i, hoursTotal: n, done: i >= n };
  }
  return draft;
}

export { MAX_ADVANCE_HOURS };

export function query<T = unknown>(state: SimState, name: string, params: unknown = {}): T {
  const def = idx().queries.get(name);
  if (!def) throw new SimFailure({ code: "unknown_query", message: `Unknown query: ${name}` });
  const parsed = def.schema.safeParse(params ?? {});
  if (!parsed.success) throw new SimFailure(formatZodError(parsed.error));
  const reserved = findReservedId(parsed.data, []);
  if (reserved) throw new SimFailure({ code: "not_found", title: "Not found", field: reserved.join("."), message: `No object with that id exists (${reserved.join(".")}).` });
  return def.handler(state, parsed.data) as T;
}

export interface CatalogEntry {
  kind: "command" | "query";
  name: string;
  description: string;
  system: string;
  /** JSON Schema of the payload/params (for API docs, MCP tools, CLI help). */
  inputSchema: unknown;
}

/** Everything the engine can do, with JSON Schemas. Used by the API, MCP server and CLI. */
export function catalog(): CatalogEntry[] {
  const out: CatalogEntry[] = [];
  for (const sys of SYSTEMS as SimSystem[]) {
    for (const c of sys.commands ?? [])
      out.push({ kind: "command", name: c.type, description: c.description, system: sys.id, inputSchema: safeJsonSchema(c.schema, c.type) });
    for (const q of sys.queries ?? [])
      out.push({ kind: "query", name: q.name, description: q.description, system: sys.id, inputSchema: safeJsonSchema(q.schema, q.name) });
  }
  return out;
}

/** Input-mode JSON Schema (a field with a .default() is optional, as callers see it). A schema
 * that can't be converted is reported once on the console and rendered as {} (accept anything),
 * so one bad schema can't break the catalog for every client. */
function safeJsonSchema(schema: z.ZodType, name = "?"): unknown {
  try {
    return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  } catch (e) {
    if (!schemaWarned.has(name)) {
      schemaWarned.add(name);
      console.warn(`[paperbid] catalog: couldn't render the JSON Schema for ${name}: ${(e as Error)?.message ?? String(e)}`);
    }
    return {};
  }
}
const schemaWarned = new Set<string>();
