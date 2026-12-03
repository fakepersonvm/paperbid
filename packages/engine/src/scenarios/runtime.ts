// OWNER: scenarios team.
// A small world runner used to build scenario worlds: the same semantics as core/engine.ts apply()/advance()
// (zod-validated commands, logged, hourly ticks in system order) over the platform systems, without the
// scenarios system itself. It imports the systems directly instead of core/engine.ts so the scenarios
// module never forms an import cycle with systems.ts.
//
// Commands run in place on one mutable state (no clone per call), which keeps building 30+ days of history
// fast enough for the browser.

import { createRng, hash } from "../core/rng.ts";
import { addHours, hourOf, type ISODateTime } from "../core/time.ts";
import { SimFailure, type Actor, type CommandDef, type Ctx, type QueryDef, type SimError, type SimState, type SimSystem } from "../core/types.ts";
import { workspaceSystem } from "../core/workspace.ts";
import { SCHEMA_VERSION } from "../core/migrate.ts";
import { marketSystem } from "../market/index.ts";
import { chaosSystem } from "../chaos/index.ts";
import { metaSystem } from "../meta/index.ts";
import { googleSystem } from "../google/index.ts";

/** Systems that make up a scenario world, in tick order (same as systems.ts minus scenarios). */
export const WORLD_SYSTEMS: SimSystem[] = [workspaceSystem, marketSystem, chaosSystem, metaSystem, googleSystem];

const MAX_NOTIFICATIONS = 300;

let index: { commands: Map<string, CommandDef>; queries: Map<string, QueryDef> } | null = null;
function idx() {
  if (index) return index;
  const commands = new Map<string, CommandDef>();
  const queries = new Map<string, QueryDef>();
  for (const sys of WORLD_SYSTEMS) {
    for (const c of sys.commands ?? []) commands.set(c.type, c);
    for (const q of sys.queries ?? []) queries.set(q.name, q);
  }
  index = { commands, queries };
  return index;
}

export function worldCtx(draft: SimState, actor: Actor, streamKey: string | number, refs?: string[]): Ctx {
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

/** A blank world (same shape as createWorkspace) with every world system initialised. */
export function blankWorld(opts: { id: string; name: string; seed: number; start: ISODateTime; settings: SimState["settings"] }): SimState {
  const start = new Date(opts.start);
  start.setUTCMinutes(0, 0, 0);
  const now = start.toISOString();
  const state: SimState = {
    schemaVersion: SCHEMA_VERSION,
    id: opts.id,
    name: opts.name,
    seed: opts.seed,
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
    settings: { ...opts.settings },
    counters: {},
  };
  for (const sys of WORLD_SYSTEMS) sys.init?.(state, worldCtx(state, "system", `init:${sys.id}`));
  return state;
}

export interface WorldCommandResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: SimError;
}

/** Run a command in place (like apply(), but mutating `state`). Logged with `actor`. */
export function worldCommand<T = unknown>(state: SimState, type: string, payload: unknown, actor: Actor = "scenario"): WorldCommandResult<T> {
  const seq = (state.log.at(-1)?.seq ?? 0) + 1;
  const def = idx().commands.get(type);
  const log = (ok: boolean, p: unknown, error?: SimError, refs?: string[]) => state.log.push({ seq, at: state.now, actor, type, payload: p, ok, ...(error ? { error } : {}), ...(refs ? { refs } : {}) });
  if (!def) {
    const error = { code: "unknown_command", message: `Unknown command: ${type}` };
    log(false, payload, error);
    return { ok: false, error };
  }
  const parsed = def.schema.safeParse(payload ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join(".") || undefined;
    const error: SimError = { code: "invalid_parameter", title: "Invalid parameter", message: `Invalid parameter: ${field ? field + ": " : ""}${issue?.message ?? "unknown"}`, field };
    log(false, payload, error);
    return { ok: false, error };
  }
  // Run on a clone so a failing handler leaves no half-applied changes (same guarantee as apply()).
  const draft = structuredClone(state);
  const refs: string[] = [];
  try {
    const data = def.handler(draft, parsed.data, worldCtx(draft, actor, `cmd:${seq}`, refs)) as T;
    Object.assign(state, draft);
    log(true, parsed.data, undefined, refs);
    return { ok: true, data };
  } catch (e) {
    const error: SimError = e instanceof SimFailure ? e.error : { code: "internal", message: `An unexpected error occurred. (${(e as Error).message})` };
    log(false, parsed.data, error);
    return { ok: false, error };
  }
}

/** Advance the clock in place, ticking every world system hour by hour. */
export function worldAdvance(state: SimState, hours: number): void {
  const n = Math.max(0, Math.floor(hours));
  for (let i = 0; i < n; i++) {
    const from = state.now;
    const to = addHours(from, 1);
    const window = { from, to, dayStart: hourOf(from) === 0 };
    for (const sys of WORLD_SYSTEMS) sys.tick?.(state, worldCtx(state, "system", `tick:${sys.id}:${from}`), window);
    state.now = to;
  }
}

/** Run a world query (pure). Throws SimFailure on bad params. */
export function worldQuery<T = unknown>(state: SimState, name: string, params: unknown = {}): T {
  const def = idx().queries.get(name);
  if (!def) throw new SimFailure({ code: "unknown_query", message: `Unknown query: ${name}` });
  const parsed = def.schema.safeParse(params ?? {});
  if (!parsed.success) throw new SimFailure({ code: "invalid_parameter", message: `Invalid parameter: ${parsed.error.issues[0]?.message ?? "unknown"}` });
  return def.handler(state, parsed.data) as T;
}
