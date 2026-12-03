// High-level local-mode operations shared by the REST API (apps/web/src/app/api), the CLI
// (packages/cli) and the MCP server (packages/mcp). Each one goes through the four engine
// functions and the lock-protected file store, so every surface behaves identically.

import { randomInt } from "node:crypto";
import {
  advance,
  apply,
  createWorkspace,
  query,
  SimFailure,
  deriveWorkspaceId,
  importedName,
  makeExport,
  readWorkspaceExport,
  unwrapExport as engineUnwrapExport,
  workspaceStateProblems,
  type Actor,
  type CatalogEntry,
  type Command,
  type CommandResult,
  type CreateWorkspaceOptions,
  type Notification,
  type SimError,
  type SimState,
} from "@paperbid/engine";
import {
  currentWorkspaceId,
  deleteWorkspace,
  isValidWorkspaceId,
  keepLockAlive,
  listWorkspaces,
  loadOrCreate,
  loadWorkspace,
  saveWorkspace,
  setCurrentWorkspace,
  update,
  withLock,
  workspaceExists,
} from "./files.ts";
import { MAX_ADVANCE_HOURS, parseDuration } from "./duration.ts";
import { sanitizeLogTail } from "./sanitize.ts";
import { catalogEntries } from "./schema.ts";

/** Actors external callers may claim. "system" and "scenario" skip chaos injection, so they are
 * reserved for the engine itself. */
export const EXTERNAL_ACTORS = ["user", "api", "cli", "mcp"] as const;
export type ExternalActor = (typeof EXTERNAL_ACTORS)[number];
export const toExternalActor = (a: unknown, fallback: ExternalActor): ExternalActor =>
  (EXTERNAL_ACTORS as readonly string[]).includes(a as string) ? (a as ExternalActor) : fallback;

export interface OpOptions {
  /** Target workspace (defaults to the current one, created if missing). */
  workspaceId?: string;
  actor?: ExternalActor;
}

/** A non-engine error with an HTTP status (not found, bad input, ...). */
export class OpError extends Error {
  readonly code: string;
  readonly status: number;
  readonly field?: string;
  constructor(code: string, message: string, status = 400, field?: string) {
    super(message);
    this.code = code;
    this.status = status;
    this.field = field;
  }
}

const STATUS_BY_CODE: Record<string, number> = {
  invalid_parameter: 400,
  invalid_json: 400,
  invalid_state: 400,
  invalid_duration: 400,
  unauthorized: 401,
  forbidden: 403,
  forbidden_origin: 403,
  forbidden_host: 403,
  local_only: 404,
  not_found: 404,
  unknown_command: 404,
  unknown_query: 404,
  conflict: 409,
  payload_too_large: 413,
  store_locked: 423,
  transient: 503,
  rate_limited: 429,
  internal: 500,
};

/** HTTP status for a sim error code (rejections default to 422 Unprocessable). */
export const statusForError = (e: Pick<SimError, "code" | "transient">): number =>
  STATUS_BY_CODE[e.code] ?? (e.transient ? 503 : 422);

/** Normalize anything thrown into {status, error: SimError}. */
export function toErrorInfo(e: unknown): { status: number; error: SimError } {
  if (e instanceof SimFailure) return { status: statusForError(e.error), error: e.error };
  if (e instanceof OpError) {
    const error: SimError = { code: e.code, message: e.message };
    if (e.field) error.field = e.field;
    return { status: e.status, error };
  }
  const err = e as { code?: string; message?: string };
  if (err?.code === "store_locked") return { status: 423, error: { code: "store_locked", message: err.message ?? "Locked", transient: true } };
  return { status: 500, error: { code: "internal", message: err?.message ?? String(e) } };
}

// ---------------------------------------------------------------- workspaces

function resolve(opts?: OpOptions): SimState {
  if (opts?.workspaceId) {
    if (!isValidWorkspaceId(opts.workspaceId)) throw new OpError("invalid_parameter", `Invalid workspace id: ${opts.workspaceId}`, 400, "workspaceId");
    const s = loadWorkspace(opts.workspaceId);
    if (!s) throw new OpError("not_found", `Workspace ${opts.workspaceId} not found.`, 404, "workspaceId");
    return s;
  }
  return loadOrCreate();
}

/** Validated explicit workspace id (throws 404 when missing), or undefined for current. */
function targetId(opts?: OpOptions): string | undefined {
  if (!opts?.workspaceId) return undefined;
  resolve(opts);
  return opts.workspaceId;
}

/** Read the target workspace (no lock needed for a single atomic file read). */
export const getState = (opts?: OpOptions): SimState => resolve(opts);

export interface NewWorkspaceOptions extends CreateWorkspaceOptions {
  /** Make it the current workspace (default true). */
  activate?: boolean;
}

const MAX_SEED = 2 ** 31 - 1;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** Validate loosely-typed workspace options (REST bodies, MCP args, CLI flags). Throws OpError 400. */
export function validateNewWorkspaceOptions(input: unknown): NewWorkspaceOptions {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) throw new OpError("invalid_parameter", "Workspace options must be a JSON object.", 400);
  const o = input as Record<string, unknown>;
  const out: NewWorkspaceOptions = {};
  if (o.name !== undefined) {
    if (typeof o.name !== "string" || !o.name.trim()) throw new OpError("invalid_parameter", "Invalid parameter: name must be a non-empty string.", 400, "name");
    const name = o.name.trim();
    if (name.length > 100) throw new OpError("invalid_parameter", "Invalid parameter: name must be at most 100 characters.", 400, "name");
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) throw new OpError("invalid_parameter", "Invalid parameter: name can't contain control characters.", 400, "name");
    out.name = name;
  }
  if (o.seed !== undefined) {
    if (typeof o.seed !== "number" || !Number.isInteger(o.seed) || o.seed < 1 || o.seed > MAX_SEED)
      throw new OpError("invalid_parameter", `Invalid parameter: seed must be an integer from 1 to ${MAX_SEED}.`, 400, "seed");
    out.seed = o.seed;
  }
  if (o.start !== undefined) {
    if (typeof o.start !== "string" || !ISO_DATETIME.test(o.start) || Number.isNaN(Date.parse(o.start)))
      throw new OpError("invalid_parameter", "Invalid parameter: start must be an ISO 8601 date-time, e.g. 2026-12-01T09:00:00Z.", 400, "start");
    out.start = o.start;
  }
  if (o.id !== undefined) {
    if (typeof o.id !== "string" || !isValidWorkspaceId(o.id)) throw new OpError("invalid_parameter", "Invalid parameter: id may only contain letters, digits, _ and - (1-80 characters).", 400, "id");
    out.id = o.id;
  }
  if (o.activate !== undefined) {
    if (typeof o.activate !== "boolean") throw new OpError("invalid_parameter", "Invalid parameter: activate must be true or false.", 400, "activate");
    out.activate = o.activate;
  }
  return out;
}

/** Create a workspace. Picks a random seed when none is given (seeds are not secret). Options are
 * validated (400 invalid_parameter naming the field). */
export function createNewWorkspace(input: NewWorkspaceOptions = {}): SimState {
  const { activate = true, ...rest } = validateNewWorkspaceOptions(input);
  const seed = rest.seed ?? randomInt(1, MAX_SEED);
  return withLock(() => {
    let id = rest.id ?? `ws_${seed.toString(36)}`;
    if (!rest.id) for (let n = 2; workspaceExists(id); n++) id = `ws_${seed.toString(36)}_${n}`;
    else if (workspaceExists(id)) throw new OpError("conflict", `Workspace ${id} already exists.`, 409, "id");
    const state = createWorkspace({ ...rest, seed, id });
    saveWorkspace(state);
    if (activate) setCurrentWorkspace(state.id);
    return state;
  });
}

export function switchWorkspace(id: string): SimState {
  return withLock(() => {
    const s = isValidWorkspaceId(id) ? loadWorkspace(id) : null;
    if (!s) throw new OpError("not_found", `Workspace ${id} not found.`, 404, "id");
    setCurrentWorkspace(id);
    return s;
  });
}

export function removeWorkspace(id: string): { deleted: string; current: string | null } {
  return withLock(() => {
    if (!workspaceExists(id)) throw new OpError("not_found", `Workspace ${id} not found.`, 404, "id");
    const wasCurrent = currentWorkspaceId() === id;
    deleteWorkspace(id);
    if (wasCurrent) {
      const next = listWorkspaces()[0];
      if (next) setCurrentWorkspace(next.id);
    }
    return { deleted: id, current: currentWorkspaceId() };
  });
}

/** Structural check for imported files (shared with the web app through the engine's
 * workspaceStateProblems). Throws OpError(invalid_state, 400). */
export function validateState(x: unknown): asserts x is SimState {
  const problems = workspaceStateProblems(x);
  if (problems.length) throw new OpError("invalid_state", `Not a Paperbid workspace: ${problems.join("; ")}.`);
}

export type ImportConflict = "rename" | "overwrite" | "error";

export interface ImportOptions {
  activate?: boolean;
  /** Import under this id instead of the one in the file. */
  newId?: string;
  /** What to do when a workspace with the same id exists. Default "rename": import under a fresh
   * id (like the web app), so importing a classmate's export never replaces your own workspace. */
  onConflict?: ImportConflict;
  /** Legacy alias for onConflict: "error". */
  noOverwrite?: boolean;
}

/** A free id derived from `base` (`base_<suffix>`), always a valid id of at most 80 chars. */
export function freshWorkspaceId(base: string): string {
  for (;;) {
    const id = deriveWorkspaceId(base, randomInt(36 ** 5, 36 ** 6).toString(36));
    if (!workspaceExists(id)) return id;
  }
}

/** Unwrap an export envelope {paperbid:"workspace", state} (bare states pass through). */
export const unwrapExport = engineUnwrapExport;

/** Import a workspace export (envelope or bare state). Returns the saved state; when the id was
 * taken and onConflict is "rename", the state carries its new id and an "(imported)" name. */
export function importWorkspace(input: unknown, opts: ImportOptions = {}): SimState {
  let state: SimState;
  try {
    // Unwrap, unpack, validate, copy, sanitize the log and rewrite third-party media URLs.
    state = readWorkspaceExport(input);
  } catch (e) {
    if (e instanceof SimFailure) throw new OpError("invalid_state", e.error.message);
    throw e;
  }
  if (opts.newId !== undefined) {
    if (!isValidWorkspaceId(opts.newId)) throw new OpError("invalid_parameter", "Invalid parameter: newId may only contain letters, digits, _ and - (1-80 characters).", 400, "newId");
    state.id = opts.newId;
  }
  const onConflict: ImportConflict = opts.onConflict ?? (opts.noOverwrite ? "error" : "rename");
  return withLock(() => {
    if (workspaceExists(state.id)) {
      if (onConflict === "error" || (opts.newId !== undefined && onConflict !== "overwrite"))
        throw new OpError("conflict", `Workspace ${state.id} already exists. Import with a new id, or choose to overwrite it.`, 409, "id");
      if (onConflict === "rename") {
        state.id = freshWorkspaceId(state.id);
        state.name = importedName(state.name);
      }
    }
    saveWorkspace(state);
    if (opts.activate ?? true) setCurrentWorkspace(state.id);
    return state;
  });
}

/** Export envelope {paperbid:"workspace", exportedAt, state}: the portable JSON file written by
 * `paperbid export`, GET /api/v1/workspaces/{id} and the MCP export_workspace tool. Every importer
 * (CLI, REST PUT /workspaces, MCP import_workspace) also accepts a bare SimState. */
export function exportWorkspace(opts?: OpOptions): { paperbid: "workspace"; exportedAt: string; state: SimState } {
  return makeExport(resolve(opts), new Date().toISOString());
}

// ---------------------------------------------------------------- engine operations

/** Apply one command to the target workspace and save. Rejections are returned (ok:false),
 * never thrown: they are logged in the workspace like on the real platforms' activity history. */
export function runCommand<T = unknown>(cmd: Command, opts: OpOptions = {}): CommandResult<T> {
  if (!cmd || typeof cmd.type !== "string" || !cmd.type) throw new OpError("invalid_parameter", "Command needs a type, e.g. {\"type\":\"account.create\",\"payload\":{...}}", 400, "type");
  const actor: Actor = toExternalActor(opts.actor ?? cmd.actor, "api");
  let result: CommandResult<T> | null = null;
  update((s) => {
    result = apply<T>(s, { type: cmd.type, payload: cmd.payload ?? {}, actor });
    return result.state;
  }, targetId(opts));
  return result!;
}

export interface BatchItemResult {
  index: number;
  type: string;
  ok: boolean;
  data?: unknown;
  error?: SimError;
  /** True when the command was not attempted (atomic batch stopped earlier). */
  skipped?: boolean;
}

export interface BatchResult {
  ok: boolean;
  atomic: boolean;
  applied: number;
  failed: number;
  results: BatchItemResult[];
  /** Whether the workspace was saved (false when an atomic batch rolled back). */
  committed: boolean;
  state: SimState;
}

export const MAX_BATCH = 500;

/** Apply several commands in order under one lock. atomic=true is all-or-nothing: the first
 * rejection stops the batch and nothing is saved. Otherwise every command is attempted. */
export function runBatch(cmds: Command[], opts: OpOptions & { atomic?: boolean } = {}): BatchResult {
  if (!Array.isArray(cmds) || cmds.length === 0) throw new OpError("invalid_parameter", "commands must be a non-empty array.", 400, "commands");
  if (cmds.length > MAX_BATCH) throw new OpError("invalid_parameter", `A batch can hold at most ${MAX_BATCH} commands.`, 400, "commands");
  const atomic = opts.atomic ?? false;
  return withLock(() => {
    const original = resolve(opts);
    let state = original;
    const results: BatchItemResult[] = [];
    let stopped = false;
    cmds.forEach((cmd, index) => {
      const type = typeof cmd?.type === "string" ? cmd.type : "";
      if (stopped) return results.push({ index, type, ok: false, skipped: true });
      if (!type) {
        results.push({ index, type, ok: false, error: { code: "invalid_parameter", field: "type", message: "Invalid parameter: type is required" } });
        if (atomic) stopped = true;
        return;
      }
      const actor = toExternalActor(opts.actor ?? cmd.actor, "api");
      const r = apply(state, { type, payload: cmd.payload ?? {}, actor });
      state = r.state;
      results.push(r.ok ? { index, type, ok: true, data: r.data } : { index, type, ok: false, error: r.error });
      if (!r.ok && atomic) stopped = true;
    });
    const failed = results.filter((r) => !r.ok && !r.skipped).length;
    const committed = !(atomic && failed > 0);
    if (committed) {
      sanitizeLogTail(state, original.log.at(-1)?.seq ?? 0);
      saveWorkspace(state);
    }
    return {
      ok: failed === 0,
      atomic,
      applied: results.filter((r) => r.ok).length,
      failed,
      results,
      committed,
      state: committed ? state : original,
    };
  });
}

/** Run a read-only engine query. Throws SimFailure for unknown query / invalid params. */
export function runQuery<T = unknown>(name: string, params: unknown = {}, opts: OpOptions = {}): T {
  return query<T>(resolve(opts), name, params ?? {});
}

export interface AdvanceResult {
  state: SimState;
  hours: number;
  from: string;
  to: string;
  /** Notifications raised while the clock moved (newest first). */
  notifications: Notification[];
}

/** Fast-forward the sim clock. `duration` is hours or "6h" / "1d" / "1w" / "2d12h". */
export function advanceTime(duration: string | number, opts: OpOptions = {}): AdvanceResult {
  let hours: number;
  try {
    hours = parseDuration(duration);
  } catch (e) {
    throw new OpError("invalid_duration", (e as Error).message, 400, "hours");
  }
  if (hours < 1) throw new OpError("invalid_duration", "Advance by at least 1 hour.", 400, "hours");
  if (hours > MAX_ADVANCE_HOURS) throw new OpError("invalid_duration", `You can fast-forward at most ${MAX_ADVANCE_HOURS / 24} days at a time.`, 400, "hours");
  let from = "";
  let before = new Set<string>();
  const state = update((s) => {
    from = s.now;
    before = new Set(s.notifications.map((n) => n.id));
    // One simulated day at a time (the engine moves in 1-hour steps either way, so the result is
    // identical), refreshing the lock between slices so a long fast-forward is never mistaken
    // for a crashed holder.
    let cur = s;
    for (let left = hours; left > 0; left -= 24) {
      cur = advance(cur, Math.min(24, left));
      keepLockAlive();
    }
    return cur;
  }, targetId(opts));
  return { state, hours, from, to: state.now, notifications: state.notifications.filter((n) => !before.has(n.id)) };
}

export function getNotifications(opts: OpOptions & { unreadOnly?: boolean; limit?: number; platform?: string } = {}): Notification[] {
  const s = resolve(opts);
  return s.notifications
    .filter((n) => (!opts.unreadOnly || !n.read) && (!opts.platform || n.platform === opts.platform))
    .slice(0, Math.max(1, Math.min(300, opts.limit ?? 50)));
}

// ---------------------------------------------------------------- catalog

export interface CatalogFilter {
  search?: string;
  kind?: "command" | "query";
  system?: string;
  /** Prefix match on the name, e.g. "meta." or "google.keyword". */
  prefix?: string;
}

/** Filter + rank the engine catalog. Search matches every word against name, description and
 * system; name hits rank higher. */
export function searchCatalog(f: CatalogFilter = {}): CatalogEntry[] {
  let list = catalogEntries();
  if (f.kind) list = list.filter((e) => e.kind === f.kind);
  if (f.system) list = list.filter((e) => e.system === f.system);
  if (f.prefix) list = list.filter((e) => e.name.startsWith(f.prefix!));
  const words = (f.search ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (!words.length) return list;
  const scored = list
    .map((e) => {
      const name = e.name.toLowerCase();
      const desc = e.description.toLowerCase();
      const segments = name.split(/[._]/);
      let score = 0;
      for (const w of words) {
        if (name === w) score += 100;
        else if (segments.includes(w)) score += 20;
        else if (name.includes(w)) score += 10;
        else if (desc.includes(w)) score += 3;
        else if (e.system.toLowerCase().includes(w)) score += 1;
        else return { e, score: -1 };
      }
      return { e, score };
    })
    .filter((x) => x.score > 0);
  // Ties: shorter (more general) names first, e.g. workspace.rename before meta.entities.rename.
  const depth = (n: string) => n.split(".").length;
  scored.sort((a, b) => b.score - a.score || depth(a.e.name) - depth(b.e.name) || a.e.name.localeCompare(b.e.name));
  return scored.map((x) => x.e);
}

export function describeCatalogEntry(name: string): CatalogEntry | null {
  return catalogEntries().find((e) => e.name === name) ?? null;
}

/** Closest names, for "did you mean" hints. */
export function suggestNames(name: string, kind?: "command" | "query", max = 5): string[] {
  const parts = name.toLowerCase().split(/[._\s-]+/).filter(Boolean);
  return catalogEntries()
    .filter((e) => !kind || e.kind === kind)
    .map((e) => ({ n: e.name, s: parts.filter((p) => e.name.toLowerCase().includes(p)).length }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.n.localeCompare(b.n))
    .slice(0, max)
    .map((x) => x.n);
}
